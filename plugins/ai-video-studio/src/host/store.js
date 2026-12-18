/**
 * Workspace persistence for ai-video-studio.
 *
 * The workspace layout mirrors the contract (section 7.2 of the proposal):
 *   settings.json
 *   library/assets/<assetId>/asset.json
 *   library/assets/<assetId>/media/<mediaId>.<ext>
 *   projects/<projectId>/project.json
 *   projects/<projectId>/generations/<shotId>/<generationId>/meta.json + files
 *   projects/<projectId>/backups/storyboard-<timestamp>.json
 *   jobs/<jobId>.json
 *
 * Every JSON file is replaced atomically (temp file + rename). Mutations go
 * through one in-process mutex so concurrent requests cannot interleave a
 * read-modify-write; provider calls and LLM calls always run outside it.
 */
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ApiError,
  assertId,
  isId,
} from './common.js';

const SAFE_FILE = /^[A-Za-z0-9_.-]{1,160}$/;
const SAFE_BACKUP = /^storyboard-[A-Za-z0-9_.-]{1,120}\.json$/;

export function isSafeFileName(value) {
  return typeof value === 'string' && SAFE_FILE.test(value) && value !== '.' && value !== '..' && !value.includes('..');
}

/** Resolve the workspace root from options/env (contract 3). */
export function resolveWorkspace({ workspace, env = process.env } = {}) {
  const explicit = typeof workspace === 'string' ? workspace.trim() : '';
  if (explicit) return path.resolve(explicit);
  const configured = String(env?.AI_VIDEO_STUDIO_HOME ?? '').trim();
  if (configured) return path.resolve(configured);
  const dshHome = String(env?.DSH_HOME ?? '').trim() || path.join(os.homedir(), '.dsh');
  return path.resolve(dshHome, 'ai-video-studio');
}

export function displayPath(value) {
  return String(value ?? '').split(path.sep).join('/');
}

function isInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (relative === '') return true;
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

function backupStamp(date) {
  return (date instanceof Date ? date : new Date(date)).toISOString().replace(/[:.]/g, '-');
}

/** Normalize a persisted job record (shared with jobs.js and the store). */
export function normalizeJob(raw, jobId) {
  return {
    id: typeof raw.id === 'string' ? raw.id : jobId,
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    shotId: typeof raw.shotId === 'string' ? raw.shotId : '',
    mode: raw.mode === 'direct' ? 'direct' : 'keyframe',
    status: ['queued', 'running', 'succeeded', 'failed', 'cancelled'].includes(raw.status) ? raw.status : 'failed',
    stage: ['keyframe', 'video', 'done'].includes(raw.stage) ? raw.stage : 'keyframe',
    error: typeof raw.error === 'string' ? raw.error : null,
    provider: typeof raw.provider === 'string' ? raw.provider : 'minimax',
    model: typeof raw.model === 'string' ? raw.model : '',
    providerTaskId: typeof raw.providerTaskId === 'string' && raw.providerTaskId ? raw.providerTaskId : null,
    keyframeGenerationId: typeof raw.keyframeGenerationId === 'string' ? raw.keyframeGenerationId : null,
    videoGenerationId: typeof raw.videoGenerationId === 'string' ? raw.videoGenerationId : null,
    cancelRequested: raw.cancelRequested === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : null,
    compiled: raw.compiled && typeof raw.compiled === 'object' ? raw.compiled : null,
    inputFingerprint: typeof raw.inputFingerprint === 'string' ? raw.inputFingerprint : '',
    engineSnapshot: raw.engineSnapshot && typeof raw.engineSnapshot === 'object' ? raw.engineSnapshot : null,
    shotSnapshot: raw.shotSnapshot && typeof raw.shotSnapshot === 'object' ? raw.shotSnapshot : null,
    aspectRatio: typeof raw.aspectRatio === 'string' ? raw.aspectRatio : '16:9',
    queueOrder: Number.isFinite(raw.queueOrder) ? raw.queueOrder : 0,
  };
}

export function createStore({ workspace, now = () => new Date(), env = process.env } = {}) {
  const root = resolveWorkspace({ workspace, env });
  let tail = Promise.resolve();

  /** Serialize one short read-modify-write section. Never nest calls. */
  function exclusive(fn) {
    const run = tail.then(() => fn());
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /* ── low-level atomic IO ───────────────────────────────────────────── */

  async function ensureDir(directory) {
    await fs.mkdir(directory, { recursive: true });
  }

  async function atomicWriteFile(file, data) {
    const directory = path.dirname(file);
    await ensureDir(directory);
    const staging = path.join(directory, `.tmp-${process.pid}-${Date.now()}-${randomUUID().slice(0, 8)}`);
    await fs.writeFile(staging, data);
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await fs.rename(staging, file);
        return;
      } catch (error) {
        lastError = error;
        if (error?.code !== 'EPERM' && error?.code !== 'EBUSY' && error?.code !== 'EACCES') break;
        await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    await fs.rm(staging, { force: true }).catch(() => {});
    throw lastError;
  }

  async function atomicWriteJson(file, value) {
    await atomicWriteFile(file, `${JSON.stringify(value, null, 2)}\n`);
  }

  async function readJson(file, fallback = null) {
    let raw;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') return fallback;
      throw error;
    }
    try {
      return JSON.parse(raw);
    } catch (error) {
      throw new ApiError(500, 'corrupt-data', `数据文件损坏，无法读取：${path.basename(file)}`, { cause: String(error?.message ?? error) });
    }
  }

  async function exists(target) {
    try {
      await fs.stat(target);
      return true;
    } catch {
      return false;
    }
  }

  async function removeDir(directory) {
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 });
  }

  /* ── layout ────────────────────────────────────────────────────────── */

  const settingsFile = path.join(root, 'settings.json');
  const jobsDirectory = path.join(root, 'jobs');
  const assetsDirectory = path.join(root, 'library', 'assets');
  const projectsDirectory = path.join(root, 'projects');

  function assetDir(assetId) {
    assertId('ast', assetId);
    return path.join(assetsDirectory, assetId);
  }
  function assetFile(assetId) {
    return path.join(assetDir(assetId), 'asset.json');
  }
  function assetMediaDir(assetId) {
    return path.join(assetDir(assetId), 'media');
  }
  function assetMediaFile(assetId, file) {
    if (!isSafeFileName(file)) throw new ApiError(400, 'invalid-filename', '媒体文件名不合法。');
    return path.join(assetMediaDir(assetId), file);
  }
  function projectDir(projectId) {
    assertId('prj', projectId);
    return path.join(projectsDirectory, projectId);
  }
  function projectFile(projectId) {
    return path.join(projectDir(projectId), 'project.json');
  }
  function generationsRoot(projectId) {
    return path.join(projectDir(projectId), 'generations');
  }
  function shotGenerationsDir(projectId, shotId) {
    assertId('sht', shotId);
    return path.join(generationsRoot(projectId), shotId);
  }
  function generationDir(projectId, shotId, generationId) {
    assertId('gen', generationId);
    return path.join(shotGenerationsDir(projectId, shotId), generationId);
  }
  function generationMetaFile(projectId, shotId, generationId) {
    return path.join(generationDir(projectId, shotId, generationId), 'meta.json');
  }
  function generationFile(projectId, shotId, generationId, file) {
    if (!isSafeFileName(file)) throw new ApiError(400, 'invalid-filename', '生成文件名不合法。');
    return path.join(generationDir(projectId, shotId, generationId), file);
  }
  function backupsDir(projectId) {
    return path.join(projectDir(projectId), 'backups');
  }
  function backupFile(projectId, name) {
    if (typeof name !== 'string' || !SAFE_BACKUP.test(name)) throw new ApiError(400, 'invalid-filename', '备份文件名不合法。');
    return path.join(backupsDir(projectId), name);
  }
  function jobFile(jobId) {
    assertId('job', jobId);
    return path.join(jobsDirectory, `${jobId}.json`);
  }

  /* ── settings ──────────────────────────────────────────────────────── */

  async function readSettingsRaw() {
    return readJson(settingsFile, null);
  }
  async function writeSettingsRaw(settings) {
    await atomicWriteJson(settingsFile, settings);
  }

  /* ── projects ──────────────────────────────────────────────────────── */

  function normalizeProject(raw, projectId) {
    if (!raw || typeof raw !== 'object') return null;
    // M1.5: legacy shots without `durationMode` read back as `fixed` so old
    // projects keep their M1 behavior without a migration write.
    // M1.6: legacy shots without `assetVariants` read back as `{}` (default
    // config for every bound asset); only non-default string selections are kept.
    const shots = Array.isArray(raw.shots)
      ? raw.shots.map((shot) =>
          shot && typeof shot === 'object' && !Array.isArray(shot)
            ? {
                ...shot,
                durationMode: shot.durationMode === 'auto' ? 'auto' : 'fixed',
                assetVariants: normalizeShotAssetVariants(shot.assetVariants),
              }
            : shot,
        )
      : [];
    return {
      id: typeof raw.id === 'string' ? raw.id : projectId,
      title: typeof raw.title === 'string' ? raw.title : '未命名项目',
      script: typeof raw.script === 'string' ? raw.script : '',
      aspectRatio: typeof raw.aspectRatio === 'string' ? raw.aspectRatio : '16:9',
      style: typeof raw.style === 'string' ? raw.style : '',
      defaultDurationSec: Number.isInteger(raw.defaultDurationSec) ? raw.defaultDurationSec : 6,
      shots,
      revision: Number.isInteger(raw.revision) ? raw.revision : 1,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
    };
  }

  function normalizeShotAssetVariants(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [assetId, variantId] of Object.entries(raw)) {
      if (typeof assetId !== 'string' || !assetId) continue;
      if (typeof variantId !== 'string' || !variantId || variantId === 'default') continue;
      out[assetId] = variantId;
    }
    return out;
  }

  async function readProject(projectId) {
    if (!isId('prj', projectId)) return null;
    const raw = await readJson(projectFile(projectId), null);
    if (!raw) return null;
    return normalizeProject(raw, projectId);
  }

  async function writeProject(project) {
    assertId('prj', project?.id);
    await atomicWriteJson(projectFile(project.id), project);
  }

  async function listProjectIds() {
    let entries = [];
    try {
      entries = await fs.readdir(projectsDirectory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isDirectory() && isId('prj', entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  async function listProjects() {
    const ids = await listProjectIds();
    const projects = [];
    for (const id of ids) {
      try {
        const project = await readProject(id);
        if (project) projects.push(project);
      } catch {
        /* skip unreadable project; it must not break the list */
      }
    }
    projects.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.id.localeCompare(b.id));
    return projects;
  }

  /* ── backups ───────────────────────────────────────────────────────── */

  async function listBackupFiles(projectId) {
    let entries = [];
    try {
      entries = await fs.readdir(backupsDir(projectId), { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isFile() && SAFE_BACKUP.test(entry.name))
      .map((entry) => entry.name)
      .sort()
      .reverse();
  }

  /** Read the newest valid storyboard backup; returns null when none. */
  async function readLatestBackup(projectId) {
    for (const name of await listBackupFiles(projectId)) {
      try {
        const raw = await readJson(backupFile(projectId, name), null);
        if (!raw || !Array.isArray(raw.shots)) continue;
        return {
          name,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
          shots: raw.shots,
        };
      } catch {
        /* try the next older backup */
      }
    }
    return null;
  }

  async function writeBackup(projectId, shots, at = now()) {
    const date = at instanceof Date ? at : new Date(at);
    let name = `storyboard-${backupStamp(date)}.json`;
    let counter = 1;
    while (await exists(backupFile(projectId, name))) {
      counter += 1;
      name = `storyboard-${backupStamp(date)}-${counter}.json`;
    }
    const payload = { createdAt: date.toISOString(), shots };
    await atomicWriteJson(backupFile(projectId, name), payload);
    // Keep only the newest backups (contract 4.4: latest 5).
    const all = await listBackupFiles(projectId);
    for (const stale of all.slice(5)) {
      await fs.rm(backupFile(projectId, stale), { force: true }).catch(() => {});
    }
    return { name, createdAt: payload.createdAt, shots };
  }

  /* ── assets ────────────────────────────────────────────────────────── */

  async function readAsset(assetId) {
    if (!isId('ast', assetId)) return null;
    const raw = await readJson(assetFile(assetId), null);
    if (!raw || typeof raw !== 'object') return null;
    return raw;
  }

  async function writeAsset(asset) {
    assertId('ast', asset?.id);
    await atomicWriteJson(assetFile(asset.id), asset);
  }

  async function deleteAssetDir(assetId) {
    await removeDir(assetDir(assetId));
  }

  async function listAssetIds() {
    let entries = [];
    try {
      entries = await fs.readdir(assetsDirectory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    return entries
      .filter((entry) => entry.isDirectory() && isId('ast', entry.name))
      .map((entry) => entry.name)
      .sort();
  }

  async function listAssets() {
    const assets = [];
    for (const id of await listAssetIds()) {
      try {
        const asset = await readAsset(id);
        if (asset) assets.push(asset);
      } catch {
        /* skip unreadable asset */
      }
    }
    return assets;
  }

  /* ── generations ───────────────────────────────────────────────────── */

  function normalizeGenerationMeta(raw, { projectId, shotId, generationId }) {
    if (!raw || typeof raw !== 'object') return null;
    const files = Array.isArray(raw.files)
      ? raw.files.filter((entry) => entry && isSafeFileName(entry.file)).map((entry) => ({
          kind: entry.kind === 'video' ? 'video' : 'image',
          file: entry.file,
          mime: typeof entry.mime === 'string' ? entry.mime : 'application/octet-stream',
          bytes: Number.isFinite(entry.bytes) ? entry.bytes : 0,
          width: Number.isFinite(entry.width) ? entry.width : 0,
          height: Number.isFinite(entry.height) ? entry.height : 0,
          durationSec: Number.isFinite(entry.durationSec) ? entry.durationSec : 0,
        }))
      : [];
    return {
      id: typeof raw.id === 'string' ? raw.id : generationId,
      shotId: typeof raw.shotId === 'string' ? raw.shotId : shotId,
      kind: raw.kind === 'video' ? 'video' : 'keyframe',
      mode: raw.mode === 'direct' ? 'direct' : 'keyframe',
      active: Boolean(raw.active),
      inputFingerprint: typeof raw.inputFingerprint === 'string' ? raw.inputFingerprint : '',
      // M1.6: records written before the resolved content fingerprint have no
      // scheme; they keep the legacy revision-based comparison.
      fingerprintScheme:
        typeof raw.fingerprintScheme === 'string' && raw.fingerprintScheme ? raw.fingerprintScheme : 'legacy',
      provider: typeof raw.provider === 'string' ? raw.provider : 'minimax',
      model: typeof raw.model === 'string' ? raw.model : '',
      params: raw.params && typeof raw.params === 'object' && !Array.isArray(raw.params) ? raw.params : {},
      parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
      prompt: typeof raw.prompt === 'string' ? raw.prompt : '',
      files,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
      compiled: raw.compiled && typeof raw.compiled === 'object' ? raw.compiled : null,
      error: typeof raw.error === 'string' ? raw.error : null,
    };
  }

  async function readGeneration(projectId, shotId, generationId) {
    if (!isId('gen', generationId)) return null;
    let raw;
    try {
      raw = await readJson(generationMetaFile(projectId, shotId, generationId), null);
    } catch {
      return null;
    }
    if (!raw) return null;
    const meta = normalizeGenerationMeta(raw, { projectId, shotId, generationId });
    if (!meta || meta.id !== generationId || meta.shotId !== shotId) return null;
    return meta;
  }

  async function writeGenerationMeta(projectId, shotId, generationId, meta) {
    assertId('gen', generationId);
    await atomicWriteJson(generationMetaFile(projectId, shotId, generationId), meta);
  }

  /** Read every generation record for one shot, newest first. */
  async function listShotGenerations(projectId, shotId) {
    if (!isId('prj', projectId) || !isId('sht', shotId)) return [];
    let entries = [];
    try {
      entries = await fs.readdir(shotGenerationsDir(projectId, shotId), { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    const records = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !isId('gen', entry.name)) continue;
      const meta = await readGeneration(projectId, shotId, entry.name);
      if (meta) records.push(meta);
    }
    records.sort(compareGenerationDesc);
    return records;
  }

  function compareGenerationDesc(a, b) {
    return (
      String(b.createdAt).localeCompare(String(a.createdAt)) ||
      String(b.id).localeCompare(String(a.id))
    );
  }

  /* ── jobs ──────────────────────────────────────────────────────────── */

  async function readJob(jobId) {
    if (!isId('job', jobId)) return null;
    let raw;
    try {
      raw = await readJson(jobFile(jobId), null);
    } catch {
      return null;
    }
    if (!raw || typeof raw !== 'object') return null;
    return normalizeJob(raw, jobId);
  }

  async function writeJob(job) {
    assertId('job', job?.id);
    await atomicWriteJson(jobFile(job.id), job);
  }

  async function deleteJob(jobId) {
    await fs.rm(jobFile(jobId), { force: true }).catch(() => {});
  }

  async function listJobs() {
    let entries = [];
    try {
      entries = await fs.readdir(jobsDirectory, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    const jobs = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const id = entry.name.slice(0, -5);
      if (!isId('job', id)) continue;
      const job = await readJob(id);
      if (job) jobs.push(job);
    }
    jobs.sort(compareJobDesc);
    return jobs;
  }

  function compareJobDesc(a, b) {
    return (
      String(b.createdAt).localeCompare(String(a.createdAt)) ||
      String(b.id).localeCompare(String(a.id))
    );
  }

  async function listProjectJobs(projectId, limit = 50) {
    const jobs = await listJobs();
    return jobs.filter((job) => job.projectId === projectId).slice(0, limit);
  }

  /* ── housekeeping ──────────────────────────────────────────────────── */

  async function removeProjectDirectory(projectId) {
    await removeDir(projectDir(projectId));
  }

  function workspacePath() {
    return root;
  }

  return {
    root,
    now,
    exclusive,
    atomicWriteFile,
    atomicWriteJson,
    readJson,
    ensureDir,
    exists,
    removeDir,
    // layout
    settingsFile,
    jobsDirectory,
    assetsDirectory,
    projectsDirectory,
    assetDir,
    assetFile,
    assetMediaDir,
    assetMediaFile,
    projectDir,
    projectFile,
    generationsRoot,
    shotGenerationsDir,
    generationDir,
    generationMetaFile,
    generationFile,
    backupsDir,
    backupFile,
    jobFile,
    // settings
    readSettingsRaw,
    writeSettingsRaw,
    // projects
    readProject,
    writeProject,
    listProjects,
    listProjectIds,
    removeProjectDirectory,
    // backups
    writeBackup,
    readLatestBackup,
    listBackupFiles,
    // assets
    readAsset,
    writeAsset,
    deleteAssetDir,
    listAssets,
    listAssetIds,
    // generations
    readGeneration,
    writeGenerationMeta,
    listShotGenerations,
    compareGenerationDesc,
    // jobs
    readJob,
    normalizeJob,
    writeJob,
    deleteJob,
    listJobs,
    listProjectJobs,
    compareJobDesc,
    workspacePath,
  };
}

export { isInside };
