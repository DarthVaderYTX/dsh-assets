/**
 * Asynchronous generation jobs: serial queue, keyframe→video pipeline, direct
 * video, cancellation, retry (reusing a matching keyframe), duplicate-request
 * reuse, restart recovery, and immutable generation records (contract 4.5/4.6).
 *
 * Queue semantics:
 *   - concurrency 1; each shot has at most one queued/running job;
 *   - provider mutations (POST) are never retried automatically;
 *   - job files keep a snapshot (`compiled`, `engineSnapshot`, `shotSnapshot`)
 *     captured at enqueue/retry so the text actually sent matches the preview
 *     and survives a restart; these extra fields stay hidden from JobView.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {
  ACTIVE_JOB_STATUSES,
  JOB_ID_PREFIX,
  MIME_BY_EXT,
  badRequest,
  cloneJson,
  conflict,
  extensionOf,
  isId,
  newId,
  notFound,
  nowIso,
  sleep,
  unprocessable,
} from './common.js';
import { compileShot, validateGeneration } from './compiler.js';
import { isH3Video, ProviderCallError } from './minimax.js';
import { normalizeJob } from './store.js';

export function jobView(job) {
  if (!job) return null;
  return {
    id: job.id,
    projectId: job.projectId,
    shotId: job.shotId,
    mode: job.mode,
    status: job.status,
    stage: job.stage,
    error: job.error ?? null,
    provider: job.provider || 'minimax',
    model: job.model || '',
    keyframeGenerationId: job.keyframeGenerationId ?? null,
    videoGenerationId: job.videoGenerationId ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt ?? null,
    finishedAt: job.finishedAt ?? null,
  };
}

function compareQueued(a, b) {
  return (
    String(a.createdAt).localeCompare(String(b.createdAt)) ||
    (Number(a.queueOrder) || 0) - (Number(b.queueOrder) || 0) ||
    String(a.id).localeCompare(String(b.id))
  );
}

function errorMessage(error) {
  if (error instanceof ProviderCallError || error instanceof Error) {
    const message = String(error.message || '').trim();
    return message || '生成失败。';
  }
  return String(error ?? '生成失败。');
}

export function createJobManager({
  store,
  assets,
  engine,
  provider,
  timing = {},
  logger = console,
}) {
  const now = store.now || (() => new Date());
  const pollMs = Number.isFinite(timing.idlePollMs) ? timing.idlePollMs : 10;
  const controllers = new Map();
  const sideEffects = new Set();
  let pumping = false;
  let pumpPromise = null;
  let disposed = false;
  let recovered = false;

  function trackSideEffect(promise) {
    const tracked = Promise.resolve(promise).catch(() => {}).finally(() => sideEffects.delete(tracked));
    sideEffects.add(tracked);
    return tracked;
  }

  /* ── helpers ───────────────────────────────────────────────────────── */

  async function loadAssetsMap() {
    const list = await store.listAssets();
    return new Map(list.map((asset) => [asset.id, asset]));
  }

  async function findReusableKeyframe(projectId, shotId, fingerprint, scheme = 'resolved-v1') {
    let records = [];
    try {
      records = await store.listShotGenerations(projectId, shotId);
    } catch {
      return null;
    }
    const candidates = [];
    for (const record of records) {
      if (record.kind !== 'keyframe') continue;
      // M1.6: only reuse a keyframe produced by the same fingerprint scheme;
      // legacy (revision-fingerprint) keyframes are never reused by new jobs.
      if ((record.fingerprintScheme || 'legacy') !== scheme) continue;
      if (!fingerprint || record.inputFingerprint !== fingerprint) continue;
      const file = record.files.find((entry) => entry.kind === 'image');
      if (!file) continue;
      try {
        await fs.stat(store.generationFile(projectId, shotId, record.id, file.file));
      } catch {
        continue;
      }
      candidates.push(record);
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return store.compareGenerationDesc(a, b);
    });
    return candidates[0];
  }

  /* ── generation records ────────────────────────────────────────────── */

  async function recordGeneration({
    projectId,
    shotId,
    kind,
    mode,
    parentId,
    compiled,
    prompt,
    engineSnapshot,
    aspectRatio,
    plannedDurationSec,
    imageResult,
    videoResult,
  }) {
    // File writes and the active-flag swap run under the workspace mutex, and
    // the project must still exist: a concurrent project deletion must not be
    // resurrected by a late generation write.
    return store.exclusive(async () => {
      const project = await store.readProject(projectId);
      if (!project) throw new Error('项目已不存在，生成记录未保存。');
      const generationId = newId('gen');
      const directory = store.generationDir(projectId, shotId, generationId);
      await store.ensureDir(directory);
      const at = nowIso(now);
      let files;
      let params;
      let model;
      if (kind === 'keyframe') {
        const ext = imageResult.ext || 'png';
        const file = `keyframe.${ext}`;
        await store.atomicWriteFile(path.join(directory, file), imageResult.buffer);
        files = [
          {
            kind: 'image',
            file,
            mime: imageResult.mime || MIME_BY_EXT[ext] || 'image/png',
            bytes: imageResult.buffer.length,
            width: Number.isFinite(imageResult.width) ? imageResult.width : 0,
            height: Number.isFinite(imageResult.height) ? imageResult.height : 0,
            durationSec: 0,
          },
        ];
        params = {
          durationSec: plannedDurationSec,
          resolution: engineSnapshot.videoResolution,
          aspectRatio,
          generateAudio: false,
          area: engineSnapshot.imageArea,
        };
        model = engineSnapshot.imageModel;
      } else {
        const file = 'clip.mp4';
        await store.atomicWriteFile(path.join(directory, file), videoResult.buffer);
        files = [
          {
            kind: 'video',
            file,
            mime: 'video/mp4',
            bytes: videoResult.buffer.length,
            width: Number.isFinite(videoResult.width) ? videoResult.width : 0,
            height: Number.isFinite(videoResult.height) ? videoResult.height : 0,
            durationSec: Number.isFinite(videoResult.durationSec) ? videoResult.durationSec : plannedDurationSec,
          },
        ];
        params = {
          durationSec: plannedDurationSec,
          resolution: engineSnapshot.videoResolution,
          aspectRatio,
          generateAudio: Boolean(engineSnapshot.videoGenerateAudio) && isH3Video(engineSnapshot.videoModel),
        };
        model = engineSnapshot.videoModel;
      }
      const meta = {
        id: generationId,
        shotId,
        kind,
        mode,
        active: true,
        inputFingerprint: compiled.inputFingerprint,
        // New compilations carry `resolved-v1`; a job snapshot queued before
        // M1.6 has no scheme and its fingerprint is the legacy revision one, so
        // finish it as a legacy record (M1.6 §6.5 in-flight compatibility).
        fingerprintScheme: compiled.fingerprintScheme || 'legacy',
        provider: 'minimax',
        model,
        params,
        parentId: parentId || null,
        prompt,
        files,
        createdAt: at,
        compiled,
        error: null,
      };
      // New successful record becomes active; older records of the same kind
      // are deactivated in the same critical section.
      const existing = await store.listShotGenerations(projectId, shotId);
      for (const old of existing) {
        if (old.kind === kind && old.active === true) {
          await store.writeGenerationMeta(projectId, shotId, old.id, { ...old, active: false });
        }
      }
      await store.writeGenerationMeta(projectId, shotId, generationId, meta);
      return meta;
    });
  }

  /* ── job state helpers ─────────────────────────────────────────────── */

  async function isCancelledOrGone(jobId) {
    const job = await store.readJob(jobId);
    if (!job) return true;
    return job.status !== 'running' || job.cancelRequested === true;
  }

  async function updateJob(jobId, patch) {
    return store.exclusive(async () => {
      const job = await store.readJob(jobId);
      if (!job || job.status !== 'running') return null;
      const next = { ...job, ...patch, updatedAt: nowIso(now) };
      await store.writeJob(next);
      return next;
    });
  }

  async function failJob(jobId, message) {
    const text = String(message ?? '生成失败。').slice(0, 2000);
    await store.exclusive(async () => {
      const job = await store.readJob(jobId);
      if (!job || job.status !== 'running') return;
      const at = nowIso(now);
      const next = { ...job, status: 'failed', error: text, finishedAt: at, updatedAt: at };
      await store.writeJob(next);
    });
  }

  async function succeedJob(jobId, patch) {
    return store.exclusive(async () => {
      const job = await store.readJob(jobId);
      if (!job || job.status !== 'running') return null;
      const at = nowIso(now);
      const next = {
        ...job,
        ...patch,
        status: 'succeeded',
        stage: 'done',
        error: null,
        finishedAt: at,
        updatedAt: at,
      };
      await store.writeJob(next);
      return next;
    });
  }

  async function loadReferenceImages(references) {
    const list = [];
    for (const ref of Array.isArray(references) ? references : []) {
      let item;
      try {
        item = await assets.readMediaBuffer(ref.assetId, ref.mediaId);
      } catch {
        throw new Error(`参考图「${ref.assetName || ref.mediaId}」的媒体文件不可用，请重新上传或调整参考图选择后重试。`);
      }
      list.push({ buffer: item.buffer, mime: item.mime, ext: item.ext });
    }
    return list;
  }

  /* ── executor ──────────────────────────────────────────────────────── */

  async function executeJob(jobId) {
    const controller = new AbortController();
    controllers.set(jobId, controller);
    const signal = controller.signal;
    try {
      let job = await store.readJob(jobId);
      if (!job || job.status !== 'running') return;
      const project = await store.readProject(job.projectId);
      if (!project) {
        await failJob(jobId, '项目不存在，无法执行任务。');
        return;
      }
      const shot = project.shots.find((entry) => entry.id === job.shotId);
      if (!shot) {
        await failJob(jobId, '分镜已不存在，无法执行任务；请重新选择分镜。');
        return;
      }
      const engineSnapshot = job.engineSnapshot;
      const compiled = job.compiled;
      const shotSnapshot = job.shotSnapshot;
      if (!engineSnapshot || !compiled || !shotSnapshot) {
        await failJob(jobId, '任务快照缺失，请重新生成。');
        return;
      }
      const apiKey = await engine.resolveApiKey();
      const validation = validateGeneration({
        shot: shotSnapshot,
        compiled,
        engine: engineSnapshot,
        hasApiKey: Boolean(apiKey),
      });
      if (!validation.canGenerate) {
        await failJob(jobId, validation.errors.join('；'));
        return;
      }
      if (disposed) return;

      const baseUrl = engineSnapshot.baseUrl;
      const mode = job.mode === 'direct' ? 'direct' : 'keyframe';
      const aspectRatio = job.aspectRatio || project.aspectRatio || '16:9';
      const plannedDurationSec = compiled.durationSec;
      let keyframeGen = null;

      if (mode === 'keyframe') {
        let keyframeGenerationId = job.keyframeGenerationId || null;
        const stillNeedKeyframe = job.stage === 'keyframe' || (!keyframeGenerationId && !job.providerTaskId);
        if (stillNeedKeyframe) {
          if (await isCancelledOrGone(jobId)) return;
          const references = await loadReferenceImages(compiled.references);
          if (await isCancelledOrGone(jobId)) return;
          const imageResult = await provider.generateImage({
            apiKey,
            baseUrl,
            engine: engineSnapshot,
            prompt: compiled.prompts.image,
            references,
            aspectRatio,
            signal,
          });
          if (await isCancelledOrGone(jobId)) return;
          const gen = await recordGeneration({
            projectId: job.projectId,
            shotId: job.shotId,
            kind: 'keyframe',
            mode: 'keyframe',
            parentId: null,
            compiled,
            prompt: compiled.prompts.image,
            engineSnapshot,
            aspectRatio,
            plannedDurationSec,
            imageResult,
          });
          // Persist the keyframe reference and stage BEFORE creating the video task,
          // so a restart after the POST can resume polling without a new keyframe.
          const updated = await updateJob(jobId, { stage: 'video', keyframeGenerationId: gen.id });
          if (!updated) return;
          job = updated;
          keyframeGenerationId = gen.id;
        }
        keyframeGen = keyframeGenerationId
          ? await store.readGeneration(job.projectId, job.shotId, keyframeGenerationId)
          : null;
      }

      // ── video stage ──
      let taskId = job.providerTaskId || '';
      if (!taskId) {
        if (await isCancelledOrGone(jobId)) return;
        let firstFrame = null;
        if (mode === 'keyframe') {
          if (!keyframeGen) {
            await failJob(jobId, '首帧记录缺失，无法生成视频；请重试。');
            return;
          }
          const file = keyframeGen.files.find((entry) => entry.kind === 'image');
          if (!file) {
            await failJob(jobId, '首帧文件缺失，无法生成视频；请重试。');
            return;
          }
          try {
            const buffer = await fs.readFile(store.generationFile(job.projectId, job.shotId, keyframeGen.id, file.file));
            firstFrame = { buffer, mime: file.mime || MIME_BY_EXT[extensionOf(file.file)] || 'image/png', ext: extensionOf(file.file) };
          } catch {
            await failJob(jobId, '首帧文件无法读取，请重新生成首帧。');
            return;
          }
        }
        const references = mode === 'direct' ? await loadReferenceImages(compiled.references) : [];
        if (await isCancelledOrGone(jobId)) return;
        const created = await provider.startVideoTask({
          apiKey,
          baseUrl,
          engine: engineSnapshot,
          mode,
          prompt: compiled.prompts.video,
          durationSec: plannedDurationSec,
          aspectRatio,
          firstFrame,
          references,
          signal,
        });
        taskId = created.taskId;
        // Persist the provider task id immediately so a restart can resume polling.
        const updated = await updateJob(jobId, { providerTaskId: taskId, videoGenerationId: null });
        if (!updated) {
          // Cancelled/deleted while the create POST was in flight: best-effort cancel.
          trackSideEffect(
            provider
              .cancelVideoTask({ apiKey, baseUrl, engine: engineSnapshot, taskId })
              .catch(() => false),
          );
          return;
        }
        job = updated;
      }

      if (await isCancelledOrGone(jobId)) return;
      const videoResult = await provider.waitVideoTask({
        apiKey,
        baseUrl,
        engine: engineSnapshot,
        taskId,
        plannedDurationSec,
        signal,
      });
      if (await isCancelledOrGone(jobId)) return;
      const videoGen = await recordGeneration({
        projectId: job.projectId,
        shotId: job.shotId,
        kind: 'video',
        mode,
        parentId: mode === 'keyframe' && keyframeGen ? keyframeGen.id : null,
        compiled,
        prompt: compiled.prompts.video,
        engineSnapshot,
        aspectRatio,
        plannedDurationSec,
        videoResult,
      });
      await succeedJob(jobId, { videoGenerationId: videoGen.id });
    } catch (error) {
      if (disposed) return; // leave the job "running" so the next load can recover it
      let cancelled = false;
      try {
        cancelled = await isCancelledOrGone(jobId);
      } catch {
        cancelled = true;
      }
      if (cancelled) return;
      if (signal.aborted) {
        // A cancel request marks the job cancelled before aborting; if it was
        // not marked (e.g. project deletion removed the file), nothing to write.
        await failJob(jobId, '任务已中断，可重试。');
        return;
      }
      const message = errorMessage(error);
      if (!(error instanceof ProviderCallError)) {
        logger?.warn?.(`[ai-video-studio] job ${jobId} failed: ${message}`);
      }
      await failJob(jobId, message);
    } finally {
      controllers.delete(jobId);
    }
  }

  /* ── queue pump ────────────────────────────────────────────────────── */

  function kick() {
    if (disposed || pumping) return;
    pumping = true;
    pumpPromise = (async () => {
      try {
        for (;;) {
          if (disposed) break;
          let nextJob = null;
          await store.exclusive(async () => {
            const jobs = await store.listJobs();
            const queued = jobs.filter((job) => job.status === 'queued').sort(compareQueued);
            if (queued.length === 0) return;
            const job = queued[0];
            const at = nowIso(now);
            nextJob = { ...job, status: 'running', startedAt: at, updatedAt: at };
            await store.writeJob(nextJob);
          });
          if (!nextJob) break;
          await executeJob(nextJob.id);
        }
      } catch (error) {
        logger?.warn?.(`[ai-video-studio] job pump error: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        pumping = false;
        pumpPromise = null;
        if (!disposed) {
          let pending = false;
          try {
            await store.exclusive(async () => {
              const jobs = await store.listJobs();
              pending = jobs.some((job) => job.status === 'queued');
            });
          } catch {
            pending = false;
          }
          if (pending) kick();
        }
      }
    })();
  }

  /* ── public operations ─────────────────────────────────────────────── */

  async function createGenerationJobs(projectId, rawShotIds) {
    if (!Array.isArray(rawShotIds)) throw badRequest('shotIds 必须是字符串数组。', { field: 'shotIds' });
    if (rawShotIds.length === 0) throw badRequest('shotIds 不能为空，请至少选择一个分镜。', { field: 'shotIds' });
    const shotIds = [];
    for (const raw of rawShotIds) {
      if (typeof raw !== 'string' || !isId('sht', raw)) throw badRequest('shotIds 中包含不合法的分镜 ID。', { field: 'shotIds', shotId: raw });
      if (!shotIds.includes(raw)) shotIds.push(raw);
    }
    let views = null;
    await store.exclusive(async () => {
      const project = await store.readProject(projectId);
      if (!project) throw notFound('项目不存在。', 'project-not-found');
      const shotById = new Map(project.shots.map((shot) => [shot.id, shot]));
      const invalid = shotIds.filter((id) => !shotById.has(id));
      if (invalid.length > 0) {
        throw badRequest(`部分镜头不属于该项目：${invalid.join('、')}`, { field: 'shotIds', invalidShotIds: invalid });
      }
      const [assetsById, settings, apiKey] = await Promise.all([
        loadAssetsMap(),
        engine.readSettings(),
        engine.resolveApiKey(),
      ]);
      const hasApiKey = Boolean(apiKey);
      const compiledById = new Map();
      const failures = [];
      for (const shotId of shotIds) {
        const shot = shotById.get(shotId);
        const compiled = compileShot({ project, shot, assetsById, settings });
        compiledById.set(shotId, compiled);
        const validation = validateGeneration({ shot, compiled, engine: settings.engine, hasApiKey });
        if (!validation.canGenerate) failures.push({ shotId, errors: validation.errors });
      }
      if (failures.length > 0) {
        throw unprocessable('所选镜头暂时无法生成，请根据提示调整后再试。', failures, 'generation-unavailable');
      }
      const existingJobs = await store.listJobs();
      const activeByShot = new Map();
      for (const job of existingJobs) {
        if (job.projectId !== projectId || !ACTIVE_JOB_STATUSES.includes(job.status)) continue;
        if (!activeByShot.has(job.shotId)) activeByShot.set(job.shotId, job);
      }
      const at = nowIso(now);
      const baseOrder = Date.now() * 1000;
      const result = [];
      for (const [index, shotId] of shotIds.entries()) {
        const active = activeByShot.get(shotId);
        if (active) {
          result.push(active);
          continue;
        }
        const shot = shotById.get(shotId);
        const compiled = compiledById.get(shotId);
        const mode = compiled.mode;
        const job = {
          id: newId(JOB_ID_PREFIX),
          projectId,
          shotId,
          mode,
          status: 'queued',
          stage: mode === 'keyframe' ? 'keyframe' : 'video',
          error: null,
          provider: 'minimax',
          model: settings.engine.videoModel,
          providerTaskId: null,
          keyframeGenerationId: null,
          videoGenerationId: null,
          cancelRequested: false,
          createdAt: at,
          updatedAt: at,
          startedAt: null,
          finishedAt: null,
          compiled,
          inputFingerprint: compiled.inputFingerprint,
          engineSnapshot: { ...settings.engine },
          shotSnapshot: cloneJson(shot),
          aspectRatio: project.aspectRatio,
          queueOrder: baseOrder + index,
        };
        await store.writeJob(job);
        activeByShot.set(shotId, job);
        result.push(job);
      }
      views = result.map(jobView);
    });
    kick();
    return views;
  }

  async function retryJob(jobId) {
    let result = null;
    await store.exclusive(async () => {
      const job = await store.readJob(jobId);
      if (!job) throw notFound('任务不存在。', 'job-not-found');
      if (job.status !== 'failed' && job.status !== 'cancelled') {
        throw conflict('只有失败或已取消的任务可以重试。', { status: job.status }, 'job-not-retryable');
      }
      const jobs = await store.listJobs();
      const other = jobs.find(
        (entry) => entry.id !== job.id && entry.shotId === job.shotId && ACTIVE_JOB_STATUSES.includes(entry.status),
      );
      if (other) {
        throw conflict('该镜头已有其他活动任务，请等待完成或先取消后再重试。', { jobId: other.id }, 'job-conflict');
      }
      const project = await store.readProject(job.projectId);
      if (!project) throw conflict('项目已不存在，无法重试该任务。', { projectId: job.projectId }, 'project-not-found');
      const shot = project.shots.find((entry) => entry.id === job.shotId);
      if (!shot) {
        throw conflict('分镜已不存在（可能已重新拆镜），无法重试该任务。', { shotId: job.shotId }, 'shot-not-found');
      }
      const assetsById = await loadAssetsMap();
      const settings = await engine.readSettings();
      const compiled = compileShot({ project, shot, assetsById, settings });
      const mode = compiled.mode;
      let stage = mode === 'keyframe' ? 'keyframe' : 'video';
      let keyframeGenerationId = null;
      if (mode === 'keyframe') {
        const reusable = await findReusableKeyframe(
          job.projectId,
          job.shotId,
          compiled.inputFingerprint,
          compiled.fingerprintScheme || 'resolved-v1',
        );
        if (reusable) {
          stage = 'video';
          keyframeGenerationId = reusable.id;
        }
      }
      const at = nowIso(now);
      const next = {
        ...job,
        mode,
        status: 'queued',
        stage,
        error: null,
        provider: 'minimax',
        model: settings.engine.videoModel,
        providerTaskId: null,
        keyframeGenerationId,
        videoGenerationId: null,
        cancelRequested: false,
        startedAt: null,
        finishedAt: null,
        updatedAt: at,
        compiled,
        inputFingerprint: compiled.inputFingerprint,
        engineSnapshot: { ...settings.engine },
        shotSnapshot: cloneJson(shot),
        aspectRatio: project.aspectRatio,
        queueOrder: Date.now() * 1000,
      };
      await store.writeJob(next);
      result = next;
    });
    kick();
    return jobView(result);
  }

  async function cancelJob(jobId) {
    let job = null;
    let wasRunning = false;
    let providerTaskId = null;
    let engineSnapshot = null;
    await store.exclusive(async () => {
      const current = await store.readJob(jobId);
      if (!current) throw notFound('任务不存在。', 'job-not-found');
      if (current.status === 'succeeded' || current.status === 'failed' || current.status === 'cancelled') {
        job = current; // idempotent: already terminal
        return;
      }
      const at = nowIso(now);
      if (current.status === 'queued') {
        job = { ...current, status: 'cancelled', finishedAt: at, updatedAt: at };
        await store.writeJob(job);
        return;
      }
      // running
      wasRunning = true;
      providerTaskId = current.providerTaskId || null;
      engineSnapshot = current.engineSnapshot || null;
      job = { ...current, status: 'cancelled', cancelRequested: true, finishedAt: at, updatedAt: at };
      await store.writeJob(job);
    });
    if (wasRunning) {
      const controller = controllers.get(jobId);
      if (controller) {
        try {
          controller.abort();
        } catch {
          /* ignore */
        }
      }
      if (providerTaskId && engineSnapshot && isH3Video(engineSnapshot.videoModel)) {
        trackSideEffect(
          (async () => {
            try {
              const apiKey = await engine.resolveApiKey();
              if (!apiKey) return false;
              return await provider.cancelVideoTask({
                apiKey,
                baseUrl: engineSnapshot.baseUrl,
                engine: engineSnapshot,
                taskId: providerTaskId,
              });
            } catch {
              return false;
            }
          })(),
        );
      }
    }
    return jobView(job);
  }

  async function getJobView(jobId) {
    const job = await store.readJob(jobId);
    if (!job) throw notFound('任务不存在。', 'job-not-found');
    return jobView(job);
  }

  async function listProjectJobViews(projectId) {
    const jobs = await store.listProjectJobs(projectId, 50);
    return jobs.map(jobView);
  }

  /** Recover state after a plugin restart; runs once per load (contract 4.6). */
  async function recover() {
    if (disposed) return;
    if (recovered) {
      kick();
      return;
    }
    recovered = true;
    await store.exclusive(async () => {
      const jobs = await store.listJobs();
      for (const job of jobs) {
        if (job.status !== 'running') continue;
        const at = nowIso(now);
        if (job.stage === 'video' && job.providerTaskId) {
          // Resume polling the existing provider task; never create a new one.
          const next = {
            ...job,
            status: 'queued',
            cancelRequested: false,
            error: null,
            startedAt: null,
            finishedAt: null,
            updatedAt: at,
          };
          await store.writeJob(next);
        } else {
          const next = {
            ...job,
            status: 'failed',
            error: '服务重启导致任务中断，可重试。',
            finishedAt: at,
            updatedAt: at,
          };
          await store.writeJob(next);
        }
      }
    });
    kick();
  }

  async function waitForIdle({ timeoutMs = 15000, pollMs: waitPollMs = pollMs } = {}) {
    const started = Date.now();
    for (;;) {
      if (sideEffects.size > 0) {
        await Promise.allSettled([...sideEffects]);
        continue;
      }
      if (!pumping && !pumpPromise) {
        let active = false;
        try {
          const jobs = await store.listJobs();
          active = jobs.some((job) => job.status === 'queued' || job.status === 'running');
        } catch {
          active = false;
        }
        if (!active) return;
      }
      if (Date.now() - started > timeoutMs) throw new Error('等待任务队列空闲超时。');
      await sleep(waitPollMs);
    }
  }

  function dispose() {
    disposed = true;
    for (const controller of controllers.values()) {
      try {
        controller.abort();
      } catch {
        /* ignore */
      }
    }
    controllers.clear();
  }

  /** Abort the in-flight provider call of one running job (used on project deletion). */
  function abortActive(jobId) {
    const controller = controllers.get(jobId);
    if (!controller) return;
    try {
      controller.abort();
    } catch {
      /* ignore */
    }
  }

  return {
    createGenerationJobs,
    retryJob,
    cancelJob,
    getJobView,
    listProjectJobViews,
    recover,
    kick,
    waitForIdle,
    dispose,
    abortActive,
    isIdle: () => !pumping && controllers.size === 0,
    recordGeneration,
    findReusableKeyframe,
    jobView,
  };
}

export { normalizeJob };
