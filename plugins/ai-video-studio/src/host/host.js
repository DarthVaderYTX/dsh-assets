/**
 * Wires the ai-video-studio host services together. `createApiHandler()` (in
 * api.js) maps HTTP routes onto these methods; tests may exercise this object
 * directly or through a local HTTP server with an injected fake provider.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import {
  LIMITS,
  MIME_BY_EXT,
  badRequest,
  extensionOf,
  isPlainObject,
  nowIso,
  notFound,
} from './common.js';
import { createStore, displayPath, isSafeFileName } from './store.js';
import { createAssetService } from './assets.js';
import { createProjectService } from './projects.js';
import { createEngineService } from './engine.js';
import { createJobManager } from './jobs.js';
import { createBreakdownService } from './breakdown.js';
import { createMiniMaxProvider } from './minimax.js';
import { compileShot, safeCompileShot, validateGeneration } from './compiler.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(here, '..', '..');

export function readPluginVersion() {
  try {
    // Synchronous read is fine here: this runs once at plugin load.
    const raw = readFileSync(path.join(PLUGIN_ROOT, 'package.json'), 'utf8');
    const parsed = JSON.parse(raw);
    return typeof parsed.version === 'string' ? parsed.version : '';
  } catch {
    return '';
  }
}

export function createHost(options = {}) {
  const env = options.env || process.env;
  const now = typeof options.now === 'function' ? options.now : () => new Date();
  const logger = options.logger || console;
  const version = options.version ?? readPluginVersion();
  const service = (name) => {
    const explicit = options[name];
    if (explicit !== undefined && explicit !== null) return explicit;
    if (typeof options.getService === 'function') {
      try {
        return options.getService(name);
      } catch {
        return null;
      }
    }
    return null;
  };

  const store = createStore({ workspace: options.workspace, env, now });
  const provider =
    options.provider ||
    createMiniMaxProvider({ fetch: options.fetch, timing: options.timing, sleep: options.sleep });
  const assets = createAssetService({ store });
  const projects = createProjectService({ store, assets });
  const engine = createEngineService({ store, service, env, version });
  const jobs = createJobManager({ store, assets, engine, provider, timing: options.timing || {}, logger });
  const breakdownService = createBreakdownService({ store, engine, service, timing: options.timing || {}, logger });

  /* ── generation / status views ─────────────────────────────────────── */

  function generationMediaUrl(projectId, shotId, generationId, file) {
    return `/ai-video-api/media/generation/${projectId}/${shotId}/${generationId}/${file}`;
  }

  function toGenerationView(projectId, record, currentFingerprint, byId, active) {
    const files = record.files.map((file) => ({
      kind: file.kind,
      url: generationMediaUrl(projectId, record.shotId, record.id, file.file),
      mime: file.mime,
      bytes: file.bytes,
      width: file.width,
      height: file.height,
      durationSec: file.durationSec,
      filename: file.file,
    }));
    let posterUrl = null;
    if (record.kind === 'video' && record.parentId) {
      const parent = byId.get(record.parentId);
      if (parent) {
        const frame = parent.files.find((file) => file.kind === 'image');
        if (frame) posterUrl = generationMediaUrl(projectId, record.shotId, parent.id, frame.file);
      }
    }
    const stale = !currentFingerprint || record.inputFingerprint !== currentFingerprint;
    return {
      id: record.id,
      shotId: record.shotId,
      kind: record.kind,
      active: Boolean(active),
      stale,
      mode: record.mode,
      parentId: record.parentId ?? null,
      createdAt: record.createdAt,
      provider: record.provider,
      model: record.model,
      params: record.params,
      prompt: record.prompt,
      inputFingerprint: record.inputFingerprint,
      files,
      posterUrl,
    };
  }

  async function buildGenerations(project, assetsById, settings) {
    const generations = {};
    const currentFingerprints = {};
    for (const shot of project.shots) {
      let current = null;
      try {
        const compiled = safeCompileShot({ project, shot, assetsById, settings });
        current = compiled ? compiled.inputFingerprint : null;
      } catch {
        current = null;
      }
      currentFingerprints[shot.id] = current;
      let records = [];
      try {
        records = await store.listShotGenerations(project.id, shot.id);
      } catch {
        records = [];
      }
      const byId = new Map(records.map((record) => [record.id, record]));
      const seenActive = new Set();
      const views = [];
      for (const record of records) {
        let active = record.active === true;
        if (active && seenActive.has(record.kind)) active = false;
        if (active) seenActive.add(record.kind);
        views.push(toGenerationView(project.id, record, current, byId, active));
      }
      generations[shot.id] = views;
    }
    return { generations, currentFingerprints };
  }

  async function readStatus(projectId) {
    const project = await store.readProject(projectId);
    if (!project) throw notFound('项目不存在。', 'project-not-found');
    const settings = await engine.readSettings();
    const rawAssets = await store.listAssets();
    const assetsById = new Map(rawAssets.map((asset) => [asset.id, asset]));
    const [generationData, jobViews, backup] = await Promise.all([
      buildGenerations(project, assetsById, settings),
      jobs.listProjectJobViews(projectId),
      projects.backupInfo(projectId),
    ]);
    return {
      projectRevision: project.revision,
      generations: generationData.generations,
      jobs: jobViews,
      backup,
      currentFingerprints: generationData.currentFingerprints,
    };
  }

  async function getProjectState(projectId) {
    const project = await store.readProject(projectId);
    if (!project) throw notFound('项目不存在。', 'project-not-found');
    const settings = await engine.readSettings();
    const [rawAssets, assetViews, jobViews, backup] = await Promise.all([
      store.listAssets(),
      assets.listViews(),
      jobs.listProjectJobViews(projectId),
      projects.backupInfo(projectId),
    ]);
    const assetsById = new Map(rawAssets.map((asset) => [asset.id, asset]));
    const generationData = await buildGenerations(project, assetsById, settings);
    return {
      project,
      assets: assetViews,
      generations: generationData.generations,
      jobs: jobViews,
      backup,
      currentFingerprints: generationData.currentFingerprints,
    };
  }

  async function overview() {
    const [projectList, assetIds] = await Promise.all([store.listProjects(), store.listAssetIds()]);
    const summaries = [];
    for (const project of projectList) {
      let generatedCount = 0;
      for (const shot of project.shots) {
        let records = [];
        try {
          records = await store.listShotGenerations(project.id, shot.id);
        } catch {
          records = [];
        }
        if (records.some((record) => record.kind === 'video' && record.active === true)) generatedCount += 1;
      }
      const scriptPreview = typeof project.script === 'string' ? project.script.replace(/\s+/g, ' ').trim().slice(0, 120) : '';
      summaries.push({
        id: project.id,
        title: project.title,
        scriptPreview,
        shotCount: project.shots.length,
        generatedCount,
        aspectRatio: project.aspectRatio,
        updatedAt: project.updatedAt,
      });
    }
    return { version, workspace: displayPath(store.root), assetCount: assetIds.length, projects: summaries };
  }

  /* ── projects ──────────────────────────────────────────────────────── */

  async function createProject(body) {
    return store.exclusive(() => projects.createProject(body));
  }

  async function patchProject(projectId, body) {
    return store.exclusive(async () => {
      const project = await projects.patchProject(projectId, body);
      const settings = await engine.readSettings();
      const rawAssets = await store.listAssets();
      const assetsById = new Map(rawAssets.map((asset) => [asset.id, asset]));
      const [generationData, jobViews] = await Promise.all([
        buildGenerations(project, assetsById, settings),
        jobs.listProjectJobViews(projectId),
      ]);
      return { project, generations: generationData.generations, jobs: jobViews };
    });
  }

  async function deleteProject(projectId) {
    return store.exclusive(async () => {
      const project = await store.readProject(projectId);
      if (!project) throw notFound('项目不存在。', 'project-not-found');
      const allJobs = await store.listJobs();
      for (const job of allJobs) {
        if (job.projectId !== projectId) continue;
        if (job.status === 'queued' || job.status === 'running') jobs.abortActive(job.id);
        await store.deleteJob(job.id);
      }
      await store.removeProjectDirectory(projectId);
      return { deleted: true };
    });
  }

  async function restoreStoryboard(projectId) {
    await store.exclusive(() => projects.restoreStoryboard(projectId));
    return getProjectState(projectId);
  }

  async function breakdownProject(projectId, { signal } = {}) {
    const { warnings } = await breakdownService.breakdown(projectId, { signal });
    const state = await getProjectState(projectId);
    return { ...state, warnings };
  }

  /* ── generation / preview / versions ───────────────────────────────── */

  async function createGenerations(projectId, body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const jobViews = await jobs.createGenerationJobs(projectId, body.shotIds);
    return { jobs: jobViews };
  }

  async function promptPreview(projectId, shotId) {
    const project = await store.readProject(projectId);
    if (!project) throw notFound('项目不存在。', 'project-not-found');
    const shot = project.shots.find((entry) => entry.id === shotId);
    if (!shot) throw notFound('分镜不存在。', 'shot-not-found');
    const settings = await engine.readSettings();
    const rawAssets = await store.listAssets();
    const assetsById = new Map(rawAssets.map((asset) => [asset.id, asset]));
    const compiled = compileShot({ project, shot, assetsById, settings });
    const hasApiKey = await engine.hasApiKey();
    const validator = validateGeneration({ shot, compiled, engine: settings.engine, hasApiKey });
    return { compiled, validator };
  }

  async function activateGeneration(projectId, shotId, generationId, body = {}) {
    if (body !== undefined && body !== null && !isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const requestedKind = body?.kind;
    if (requestedKind !== undefined && requestedKind !== null && requestedKind !== '') {
      if (requestedKind !== 'keyframe' && requestedKind !== 'video') {
        throw badRequest('kind 只能为 keyframe 或 video。', { field: 'kind' });
      }
    }
    await store.exclusive(async () => {
      const project = await store.readProject(projectId);
      if (!project) throw notFound('项目不存在。', 'project-not-found');
      const shot = project.shots.find((entry) => entry.id === shotId);
      if (!shot) throw notFound('分镜不存在。', 'shot-not-found');
      const meta = await store.readGeneration(projectId, shotId, generationId);
      if (!meta) throw notFound('生成记录不存在。', 'generation-not-found');
      const targetKind = requestedKind || meta.kind;
      if (meta.kind !== targetKind) {
        throw badRequest(`生成记录类型为 ${meta.kind}，与指定的 kind（${targetKind}）不一致。`, { field: 'kind' });
      }
      const records = await store.listShotGenerations(projectId, shotId);
      for (const record of records) {
        if (record.kind !== targetKind) continue;
        const active = record.id === generationId;
        if (record.active !== active) {
          await store.writeGenerationMeta(projectId, shotId, record.id, { ...record, active });
        }
      }
    });
    return readStatus(projectId);
  }

  /* ── assets ────────────────────────────────────────────────────────── */

  async function listAssets() {
    return { assets: await assets.listViews() };
  }

  async function getAsset(assetId) {
    const asset = await assets.getRaw(assetId);
    const usage = await assets.buildUsageIndex();
    return { asset: assets.view(asset, assets.usageOf(usage, assetId)) };
  }

  async function createAsset(body) {
    return store.exclusive(async () => {
      const asset = await assets.createAsset(body);
      const usage = await assets.buildUsageIndex();
      return { asset: assets.view(asset, assets.usageOf(usage, asset.id)) };
    });
  }

  async function patchAsset(assetId, body) {
    return store.exclusive(async () => {
      const asset = await assets.patchAsset(assetId, body);
      const usage = await assets.buildUsageIndex();
      return { asset: assets.view(asset, assets.usageOf(usage, asset.id)) };
    });
  }

  async function deleteAsset(assetId) {
    return store.exclusive(() => assets.deleteAsset(assetId));
  }

  async function addMedia(assetId, { mediaKind, filename, role, caption, requestedPrimary, buffer }) {
    return store.exclusive(async () => {
      const result = await assets.addMedia(assetId, { mediaKind, filename, role, caption, requestedPrimary, buffer });
      const usage = await assets.buildUsageIndex();
      const assetView = assets.view(result.asset, assets.usageOf(usage, assetId));
      const mediaView = assetView.media.find((item) => item.id === result.media.id) || { ...result.media };
      return { asset: assetView, media: mediaView };
    });
  }

  async function patchMedia(assetId, mediaId, body) {
    return store.exclusive(async () => {
      const asset = await assets.patchMedia(assetId, mediaId, body);
      const usage = await assets.buildUsageIndex();
      return { asset: assets.view(asset, assets.usageOf(usage, assetId)) };
    });
  }

  async function deleteMedia(assetId, mediaId) {
    return store.exclusive(async () => {
      // Validate that the media record exists before touching any project.
      await assets.mediaForServing(assetId, mediaId);
      // Removing a media record must not leave shots with dangling
      // `referenceMediaIds`: strict shot validation would reject every later
      // project save (400). Clean all projects in the same critical section,
      // before the media record disappears, so no project can ever point at a
      // deleted media id. Only projects/shots whose content actually changes
      // get a new revision/timestamp.
      const previousProjects = await pruneReferenceMedia(mediaId);
      let asset;
      try {
        asset = await assets.deleteMedia(assetId, mediaId);
      } catch (error) {
        // Transaction-like rollback: the media still exists if the delete failed,
        // so restore the project references we just removed.
        for (const previous of previousProjects) {
          try {
            await store.writeProject(previous);
          } catch {
            /* best-effort rollback */
          }
        }
        throw error;
      }
      const usage = await assets.buildUsageIndex();
      return { asset: assets.view(asset, assets.usageOf(usage, assetId)) };
    });
  }

  /**
   * Remove one media id from every shot's explicit `referenceMediaIds` array
   * across all projects. `null` (auto primary selection) is left untouched; an
   * array that becomes empty stays `[]` ("explicitly no reference images").
   * Returns the previous values of the projects whose revision/timestamp were
   * bumped (in write order) so a failed media delete can roll them back.
   */
  async function pruneReferenceMedia(mediaId) {
    const at = nowIso(now);
    const planned = [];
    const allProjects = await store.listProjects();
    for (const project of allProjects) {
      let projectChanged = false;
      const shots = [];
      for (const shot of Array.isArray(project.shots) ? project.shots : []) {
        if (
          shot &&
          Array.isArray(shot.referenceMediaIds) &&
          shot.referenceMediaIds.includes(mediaId)
        ) {
          projectChanged = true;
          shots.push({
            ...shot,
            referenceMediaIds: shot.referenceMediaIds.filter((id) => id !== mediaId),
            updatedAt: at,
          });
        } else {
          shots.push(shot);
        }
      }
      if (!projectChanged) continue;
      const next = {
        ...project,
        shots,
        revision: project.revision + 1,
        updatedAt: at,
      };
      planned.push({ previous: project, next });
    }
    const previousProjects = [];
    for (const entry of planned) {
      try {
        await store.writeProject(entry.next);
        previousProjects.push(entry.previous);
      } catch (error) {
        // Roll back projects already written in this run; the media itself has
        // not been deleted yet, so references remain valid.
        for (const previous of previousProjects) {
          try {
            await store.writeProject(previous);
          } catch {
            /* best-effort rollback */
          }
        }
        throw error;
      }
    }
    return previousProjects;
  }

  async function assetMediaForServing(assetId, mediaId) {
    const resolved = await assets.mediaForServing(assetId, mediaId);
    try {
      await fs.stat(resolved.filePath);
    } catch {
      throw notFound('媒体文件不存在。', 'media-file-not-found');
    }
    return resolved;
  }

  async function generationMediaForServing(projectId, shotId, generationId, filename) {
    if (!isSafeFileName(filename)) throw badRequest('生成文件名不合法。', undefined, 'invalid-filename');
    const meta = await store.readGeneration(projectId, shotId, generationId);
    if (!meta) throw notFound('生成记录不存在。', 'generation-not-found');
    const file = meta.files.find((entry) => entry.file === filename);
    if (!file) throw notFound('生成文件不存在。', 'generation-file-not-found');
    const filePath = store.generationFile(projectId, shotId, generationId, filename);
    const mime =
      file.kind === 'video'
        ? 'video/mp4'
        : MIME_BY_EXT[extensionOf(filename)] || file.mime || 'application/octet-stream';
    try {
      await fs.stat(filePath);
    } catch {
      throw notFound('生成文件不存在。', 'generation-file-not-found');
    }
    return { filePath, mime, file };
  }

  /* ── engine ────────────────────────────────────────────────────────── */

  async function engineState() {
    return engine.engineState();
  }

  async function patchEngine(body) {
    return store.exclusive(() => engine.patchEngine(body));
  }

  /* ── jobs ──────────────────────────────────────────────────────────── */

  async function cancelJob(jobId) {
    return { job: await jobs.cancelJob(jobId) };
  }

  async function retryJob(jobId) {
    return { job: await jobs.retryJob(jobId) };
  }

  function jobStatus(jobId) {
    return jobs.getJobView(jobId);
  }

  return {
    version,
    workspace: store.root,
    logger,
    // internals (for tests / diagnostics)
    store,
    provider,
    assets,
    projects,
    engine,
    jobs,
    breakdown: breakdownService,
    compileShot,
    validateGeneration,
    // API surface
    // Optional legacy/test auth hook (`connection.requestRejection`). DSH
    // 0.3.0-rc.2 protects webServer routes with default required auth instead,
    // so this may be absent; the API handler treats that as "protected by the
    // web server" and does not reject requests on its own.
    getConnection: () => service('connection'),
    recover: () => jobs.recover(),
    dispose: () => jobs.dispose(),
    overview,
    getProjectState,
    getStatus: readStatus,
    createProject,
    patchProject,
    deleteProject,
    restoreStoryboard,
    breakdownProject,
    createGenerations,
    promptPreview,
    activateGeneration,
    listAssets,
    getAsset,
    createAsset,
    patchAsset,
    deleteAsset,
    addMedia,
    patchMedia,
    deleteMedia,
    assetMediaForServing,
    generationMediaForServing,
    engineState,
    patchEngine,
    cancelJob,
    retryJob,
    jobStatus,
    LIMITS,
  };
}
