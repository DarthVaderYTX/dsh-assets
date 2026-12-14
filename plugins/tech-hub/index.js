/**
 * TechHub host half.
 *
 * Owns the durable evaluation catalogue (datasets, stages, templates, tasks),
 * the local run engine and the workspace file layout. The browser half talks to
 * this plugin through a small same-origin JSON API mounted at /techhub/api.
 */
import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  API_PREFIX,
  LANGUAGE_IDS,
  MAX_ASSET_BODY_BYTES,
  MAX_IMPORT_BYTES,
  MAX_STAGE_ASSET_BYTES,
  MAX_STAGE_ASSET_FILES,
  PLUGIN_NAME,
  SKILL_DESCRIPTION,
  SKILL_NAME,
  SKILL_WHEN_TO_USE,
  STORE_VERSION,
  THEME_IDS,
} from './constants.js';
import {
  collectSaveProblems,
  emptyStore,
  migrateLegacyModel,
  normalizeModel,
  normalizeLoadedStore,
  runStartProblems,
  text,
} from './model.js';
import {
  contentTypeForFile,
  readBinaryBody,
  readJsonBody,
  sendError,
  sendJson,
  stripSkillFrontmatter,
} from './http.js';
import { readZipEntries, storeZip } from './zip.js';
import {
  collectWorkspaceEntries,
  clearRunDirectories,
  datasetDirectory,
  listOutputFiles,
  loadRunsFromWorkspace,
  openDirectory,
  removeRunDirectory,
  resolveWorkspaceEntry,
  runExportFiles,
  safeFilePart,
  stageAssetStagingDirectory,
  stageLibraryDirectory,
  syncDatasetFiles,
  syncStageLibraryFiles,
  syncTemplateLibraryFiles,
  templateDirectory,
  writeFileAtomic,
} from './workspace.js';
import { createRunner, terminateChild } from './runner.js';
import { isPathInside, isRecord, safeAssetRelativePath } from './util.js';

export const name = PLUGIN_NAME;
export const inject = ['webServer', 'skills'];

const PLUGIN_ROOT = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIRECTORY = path.join(PLUGIN_ROOT, 'skills', 'tech-hub');
const SKILL_PATH = path.join(SKILL_DIRECTORY, 'SKILL.md');
const MAX_OUTPUT_PREVIEW_BYTES = 32 * 1024 * 1024;
const WORKSPACE_MANIFEST = 'techhub-workspace.json';

/** Is a parsed object a usable workspace manifest? */
function isWorkspaceManifest(value) {
  if (!isRecord(value)) return false;
  if (value.format === 'techhub-workspace') {
    return (
      Array.isArray(value.datasets) &&
      Array.isArray(value.templates) &&
      Array.isArray(value.tasks) &&
      (value.stages === undefined || Array.isArray(value.stages))
    );
  }
  // Very old manifests carried no format tag.
  return (
    Array.isArray(value.datasets) &&
    (value.templates === undefined || Array.isArray(value.templates)) &&
    (value.tasks === undefined || Array.isArray(value.tasks)) &&
    (value.stages === undefined || Array.isArray(value.stages))
  );
}

/** Does the directory already hold TechHub item folders? */
async function hasTechHubMarkers(workspace) {
  const checks = [
    ['datasets', 'dataset.json'],
    ['stages', 'stage.json'],
    ['templates', 'template.json'],
  ];
  for (const [rootName, marker] of checks) {
    const root = path.join(workspace, rootName);
    const children = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    for (const child of children) {
      if (!child.isDirectory() || child.name.startsWith('.')) continue;
      const stat = await fs.stat(path.join(root, child.name, marker)).catch(() => null);
      if (stat && stat.isFile()) return true;
    }
  }
  return false;
}

/** Directory under the workspace that holds run results (used for path guards). */
function isInsideWorkspace(workspace, target) {
  return isPathInside(path.resolve(workspace), path.resolve(target));
}

export function apply(ctx) {
  const profileDirectory =
    process.env.DSH_PROFILE_DIR ||
    path.join(os.homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop');
  const dataDirectory = path.join(profileDirectory, 'techhub');
  const guideOverrideFile = path.join(dataDirectory, 'AGENT_GUIDE.md');
  const storeFile = path.join(dataDirectory, 'store.json');
  const configFile = path.join(dataDirectory, 'config.json');
  const defaultWorkspace = path.join(dataDirectory, 'workspace');
  const settings = { workspace: '', theme: 'default', language: 'auto' };

  const store = emptyStore();
  let loaded = false;
  let loading;
  let disposed = false;
  let saveChain = Promise.resolve();
  let configChain = Promise.resolve();
  let lastSaveError = null;
  let fileLock = Promise.resolve();

  /**
   * Serialize every operation that reads or rewrites workspace folders. Upload
   * adoption, folder syncs and imports must not interleave with each other or
   * with a save's materialization pass.
   */
  function withFileLock(task) {
    const result = fileLock.then(task, task);
    fileLock = result.then(() => undefined, () => undefined);
    return result;
  }

  const skills = ctx.get('skills');
  let skillDispose = null;

  function readSkillMarkdown() {
    try {
      const override = readFileSync(guideOverrideFile, 'utf8');
      // An empty override falls back to the bundled guide instead of removing the skill.
      if (override.trim() !== '') return stripSkillFrontmatter(override);
    } catch (error) {
      if (!error || error.code !== 'ENOENT') console.error('[techhub] failed to read skill override:', error);
    }
    try {
      return stripSkillFrontmatter(readFileSync(SKILL_PATH, 'utf8'));
    } catch (error) {
      console.error('[techhub] failed to read bundled skill:', error);
      return '';
    }
  }

  function registerAgentSkill() {
    if (!skills || typeof skills.register !== 'function') return;
    if (skillDispose) {
      skillDispose();
      skillDispose = null;
    }
    const content = readSkillMarkdown();
    if (!content.trim()) {
      console.warn('[techhub] skill content is empty; skipping skill registration');
      return;
    }
    try {
      skillDispose = skills.register({
        name: SKILL_NAME,
        description: SKILL_DESCRIPTION,
        whenToUse: SKILL_WHEN_TO_USE,
        source: 'runtime',
        content,
        resourceBase: {
          kind: 'directory',
          path: SKILL_DIRECTORY,
        },
        metadata: { plugin: 'tech-hub' },
      });
    } catch (error) {
      console.error('[techhub] failed to register agent skill:', error);
      skillDispose = null;
    }
  }

  function refreshAgentSkill() {
    registerAgentSkill();
  }

  ctx.effect(
    () => {
      registerAgentSkill();
      return () => {
        if (skillDispose) {
          skillDispose();
          skillDispose = null;
        }
      };
    },
    'tech-hub: agent skill',
  );

  function workspacePath() {
    return settings.workspace || defaultWorkspace;
  }

  function workspaceInfo() {
    return {
      workspace: workspacePath(),
      defaultWorkspace,
      configured: settings.workspace,
      theme: settings.theme,
      language: settings.language,
    };
  }

  async function ensureWorkspace() {
    const directory = workspacePath();
    await fs.mkdir(directory, { recursive: true });
    const stat = await fs.stat(directory);
    if (!stat.isDirectory()) throw new Error('Workspace path is not a directory.');
    return directory;
  }

  function workspaceManifest(includeTasks = true) {
    return {
      format: 'techhub-workspace',
      version: STORE_VERSION,
      updatedAt: Date.now(),
      includeTasks,
      datasets: store.datasets,
      stages: store.stages,
      templates: store.templates,
      tasks: includeTasks ? store.tasks : [],
    };
  }


  /**
   * Persist the catalogue. Captures the target workspace and catalogue arrays at
   * call time, so a save queued before a workspace switch lands in the old
   * workspace instead of leaking into the new one.
   */
  function persist() {
    const workspace = workspacePath();
    const snapshot = { datasets: store.datasets, stages: store.stages, templates: store.templates };
    const payload = JSON.stringify(store, null, 2);
    const manifestPayload = JSON.stringify(workspaceManifest(true), null, 2);
    saveChain = saveChain
      .then(async () => {
        if (disposed) return;
        await fs.mkdir(dataDirectory, { recursive: true });
        await writeFileAtomic(storeFile, payload, 'utf8');
        await withFileLock(async () => {
          await fs.mkdir(workspace, { recursive: true });
          await writeFileAtomic(path.join(workspace, WORKSPACE_MANIFEST), manifestPayload, 'utf8');
          await syncDatasetFiles(workspace, snapshot.datasets);
          await syncStageLibraryFiles(workspace, snapshot.stages);
          await syncTemplateLibraryFiles(workspace, snapshot.templates);
        });
        lastSaveError = null;
      })
      .catch((error) => {
        lastSaveError = error instanceof Error ? error.message : String(error);
        console.error('[techhub] failed to save store:', error);
      });
    return saveChain;
  }

  function scheduleSave() {
    if (disposed) return;
    void persist();
  }

  function persistConfig() {
    const payload = JSON.stringify(
      { version: 1, workspace: settings.workspace, theme: settings.theme, language: settings.language },
      null,
      2,
    );
    const next = configChain.then(() => writeFileAtomic(configFile, payload, 'utf8'));
    configChain = next.catch(() => undefined);
    return next;
  }

  /** Read a JSON file, returning `{ status: 'missing' | 'ok' | 'invalid', value, error }`. */
  async function readJsonFile(file) {
    let raw;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return { status: 'missing' };
      return { status: 'invalid', error };
    }
    try {
      return { status: 'ok', value: JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) };
    } catch (error) {
      return { status: 'invalid', error };
    }
  }

  async function ensureLoaded() {
    if (loaded) return;
    if (loading) return loading;
    loading = (async () => {
      await fs.mkdir(dataDirectory, { recursive: true });
      const config = await readJsonFile(configFile);
      if (config.status === 'ok' && isRecord(config.value)) {
        settings.workspace = typeof config.value.workspace === 'string' ? config.value.workspace.trim() : '';
        settings.theme = THEME_IDS.has(config.value.theme) ? config.value.theme : 'default';
        settings.language = LANGUAGE_IDS.has(config.value.language) ? config.value.language : 'auto';
      } else if (config.status === 'invalid') {
        console.error('[techhub] failed to load config:', config.error);
      }

      const workspace = workspacePath();
      const manifestPath = path.join(workspace, WORKSPACE_MANIFEST);
      let workspaceModel = null;
      let manifestStatus = 'missing';
      const manifest = await readJsonFile(manifestPath);
      if (manifest.status === 'ok') {
        if (isWorkspaceManifest(manifest.value)) {
          workspaceModel = normalizeModel(migrateLegacyModel(manifest.value));
          manifestStatus = 'ok';
        } else {
          manifestStatus = 'invalid';
        }
      } else if (manifest.status === 'invalid') {
        manifestStatus = 'invalid';
      }
      if (manifestStatus === 'invalid') {
        // Keep the workspace intact: back up the unreadable manifest and do not
        // prune folders or overwrite it from an unverified profile cache.
        const backup = `${manifestPath}.corrupt-${Date.now()}`;
        await fs.rename(manifestPath, backup).catch((error) => {
          console.error('[techhub] failed to back up corrupt workspace manifest:', error);
        });
        console.error(`[techhub] workspace manifest is invalid; backed up to ${backup}`);
      }

      const cached = await readJsonFile(storeFile);
      let cachedModel = null;
      if (cached.status === 'ok') {
        cachedModel = normalizeLoadedStore(cached.value);
      } else if (cached.status === 'invalid') {
        await fs.rename(storeFile, `${storeFile}.corrupt-${Date.now()}`).catch(() => {});
        console.error('[techhub] failed to load store; starting empty:', cached.error);
      }

      if (workspaceModel) {
        store.datasets = workspaceModel.datasets;
        store.stages = workspaceModel.stages;
        store.templates = workspaceModel.templates;
        store.tasks = workspaceModel.tasks;
        // The workspace is the project root: its runs directory is authoritative
        // when present; otherwise fall back to the profile cache (legacy layouts).
        const workspaceRuns = await loadRunsFromWorkspace(workspace).catch((error) => {
          console.error('[techhub] failed to load runs from workspace:', error);
          return null;
        });
        const runsDirectory = await fs.stat(path.join(workspace, 'runs')).catch(() => null);
        if (workspaceRuns !== null && runsDirectory && runsDirectory.isDirectory()) {
          store.runs = workspaceRuns;
        } else {
          store.runs = cachedModel ? cachedModel.runs : workspaceRuns || [];
        }
      } else if (cachedModel) {
        store.datasets = cachedModel.datasets;
        store.stages = cachedModel.stages;
        store.templates = cachedModel.templates;
        store.tasks = cachedModel.tasks;
        store.runs = cachedModel.runs;
      }
      loaded = true;

      if (manifestStatus === 'invalid') {
        // Preserve everything on disk; the next explicit save repairs the layout.
        return;
      }
      if (!workspaceModel) {
        await persist();
        return;
      }
      // The catalogue is the source of truth; materialize one folder per
      // dataset, stage and template so the workspace stays browsable.
      await withFileLock(async () => {
        await syncDatasetFiles(workspace, store.datasets).catch((error) => {
          console.error('[techhub] failed to sync dataset files:', error);
        });
        await syncStageLibraryFiles(workspace, store.stages).catch((error) => {
          console.error('[techhub] failed to sync stage folders:', error);
        });
        await syncTemplateLibraryFiles(workspace, store.templates).catch((error) => {
          console.error('[techhub] failed to sync template folders:', error);
        });
      });
    })();
    try {
      await loading;
    } finally {
      loading = undefined;
    }
  }

  function defaultCwd() {
    const working = ctx.get('workingDirectory');
    if (working && typeof working.defaultDirectory === 'string') return working.defaultDirectory;
    return process.cwd();
  }

  const runner = createRunner({
    store,
    workspacePath,
    defaultCwd,
    save: scheduleSave,
    syncStageLibraries: () => withFileLock(() => syncStageLibraryFiles(workspacePath(), store.stages)),
  });

  function stateResponse() {
    return {
      version: store.version,
      datasets: store.datasets,
      stages: store.stages,
      templates: store.templates,
      tasks: store.tasks,
      runs: store.runs,
      settings: workspaceInfo(),
      saveError: lastSaveError,
    };
  }

  async function readBody(req, limit) {
    return readJsonBody(req, limit);
  }

  async function ensureFolder(target, message) {
    try {
      const stat = await fs.stat(target);
      if (!stat.isDirectory()) throw new Error('Target is not a directory.');
    } catch (error) {
      throw Object.assign(
        new Error(`${message}: ${error instanceof Error ? error.message : String(error)}`),
        { status: 404 },
      );
    }
  }

  async function handleStageAssetUpload(req, res) {
    const body = await readBody(req, MAX_ASSET_BODY_BYTES);
    const record = isRecord(body) ? body : {};
    const stageId = text(record.stageId).trim();
    if (stageId === '') {
      sendError(res, 400, 'A stageId is required.');
      return;
    }
    const kind = record.kind === 'directory' ? 'directory' : 'file';
    const name = text(record.name).trim().slice(0, 200) || (kind === 'file' ? 'file' : 'directory');
    const files = Array.isArray(record.files) ? record.files : [];
    if (files.length === 0) {
      sendError(res, 400, 'Submit at least one file.');
      return;
    }
    if (files.length > MAX_STAGE_ASSET_FILES) {
      sendError(res, 400, `A stage can submit at most ${MAX_STAGE_ASSET_FILES} files.`);
      return;
    }
    const decoded = [];
    const seen = new Set();
    let total = 0;
    for (const file of files) {
      if (!isRecord(file)) continue;
      const relative = safeAssetRelativePath(file.path);
      if (relative === '') {
        sendError(res, 400, `Invalid file path: ${text(file.path)}`);
        return;
      }
      if (seen.has(relative)) {
        sendError(res, 400, `Duplicate file path: ${text(file.path)}`);
        return;
      }
      seen.add(relative);
      if (kind === 'file' && (relative.includes(path.sep) || relative.includes('/'))) {
        sendError(res, 400, 'A single-file submission must be a file name at the root, without folders.');
        return;
      }
      const raw = typeof file.data === 'string' ? file.data : '';
      const compact = raw.replace(/\s+/g, '');
      if (compact !== '' && (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1)) {
        sendError(res, 400, `Invalid base64 file content: ${relative}`);
        return;
      }
      const buffer = compact === '' ? Buffer.alloc(0) : Buffer.from(compact, 'base64');
      total += buffer.length;
      if (total > MAX_STAGE_ASSET_BYTES) {
        sendError(res, 413, `A stage can submit at most ${Math.round(MAX_STAGE_ASSET_BYTES / 1024 / 1024)} MB.`);
        return;
      }
      decoded.push({ relative, buffer });
    }
    if (decoded.length === 0) {
      sendError(res, 400, 'Submit at least one file.');
      return;
    }
    if (kind === 'file' && decoded.length !== 1) {
      sendError(res, 400, 'A single-file submission can only contain one file.');
      return;
    }
    const workspace = workspacePath();
    await withFileLock(async () => {
      const stagingRoot = path.join(workspace, 'stages', '.uploads');
      await fs.mkdir(stagingRoot, { recursive: true });
      const temporary = path.join(stagingRoot, `.tmp-${randomUUID()}`);
      const target = stageAssetStagingDirectory(workspace, stageId);
      try {
        const root = path.resolve(temporary);
        for (const item of decoded) {
          const filePath = path.resolve(root, item.relative);
          if (!isPathInside(root, filePath)) {
            throw Object.assign(new Error('Asset path escapes the staging directory.'), { status: 400 });
          }
          await fs.mkdir(path.dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, item.buffer);
        }
        await fs.rm(target, { recursive: true, force: true });
        await fs.rename(temporary, target);
      } catch (error) {
        await fs.rm(temporary, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
    });
    sendJson(res, 200, {
      assetKind: kind,
      assetName: name,
      assetFileCount: decoded.length,
      assetSize: total,
    });
  }

  async function handleOpenFolder(req, res) {
    const body = await readBody(req);
    const record = isRecord(body) ? body : {};
    const datasetId = text(record.datasetId).trim();
    const templateId = text(record.templateId).trim();
    const libraryStageId = text(record.libraryStageId).trim();
    const runId = text(record.runId).trim();
    const groupId = text(record.groupId).trim();
    const stageId = text(record.stageId).trim();
    const workspace = workspacePath();

    if (datasetId) {
      const dataset = store.datasets.find((item) => item.id === datasetId);
      if (!dataset) {
        sendError(res, 404, 'Dataset not found.');
        return;
      }
      await withFileLock(() => syncDatasetFiles(workspace, store.datasets));
      const target = datasetDirectory(workspace, dataset);
      await ensureFolder(target, 'Dataset directory is unavailable');
      await openDirectory(target);
      sendJson(res, 200, { opened: true, path: target });
      return;
    }
    if (libraryStageId) {
      const stageItem = store.stages.find((item) => item.id === libraryStageId);
      if (!stageItem) {
        sendError(res, 404, 'Stage not found.');
        return;
      }
      await withFileLock(() => syncStageLibraryFiles(workspace, store.stages));
      const target = stageLibraryDirectory(workspace, stageItem);
      await ensureFolder(target, 'Stage folder is unavailable');
      await openDirectory(target);
      sendJson(res, 200, { opened: true, path: target });
      return;
    }
    if (templateId) {
      const templateItem = store.templates.find((item) => item.id === templateId);
      if (!templateItem) {
        sendError(res, 404, 'Template not found.');
        return;
      }
      await withFileLock(() => syncTemplateLibraryFiles(workspace, store.templates));
      const target = templateDirectory(workspace, templateItem);
      await ensureFolder(target, 'Template folder is unavailable');
      await openDirectory(target);
      sendJson(res, 200, { opened: true, path: target });
      return;
    }

    const run = store.runs.find((item) => item.id === runId);
    if (!run) {
      sendError(res, 404, 'Run not found.');
      return;
    }
    let group;
    if (groupId) {
      group = run.groups.find((item) => item.id === groupId);
      if (!group) {
        sendError(res, 404, 'Group not found.');
        return;
      }
    }
    let stage;
    if (stageId) {
      if (group) stage = group.stages.find((item) => item.id === stageId);
      else {
        for (const candidateGroup of run.groups) {
          const found = candidateGroup.stages.find((item) => item.id === stageId);
          if (found) {
            group = candidateGroup;
            stage = found;
            break;
          }
        }
      }
      if (!stage) {
        sendError(res, 404, 'Stage not found.');
        return;
      }
    }
    const target =
      (stage && (stage.resultsDir || (stage.outputDir ? path.dirname(stage.outputDir) : ''))) ||
      (group && (group.resultsDir || run.resultsDir)) ||
      run.resultsDir;
    if (!target) {
      sendError(res, 404, 'Results directory not found.');
      return;
    }
    if (!isInsideWorkspace(workspace, target)) {
      sendError(res, 404, 'Results directory is unavailable.');
      return;
    }
    await ensureFolder(target, 'Results directory is unavailable');
    await openDirectory(target);
    sendJson(res, 200, { opened: true, path: target });
  }

  async function handleWorkspaceImport(req, res) {
    if (runner.activeRuns.size > 0) {
      sendError(res, 409, 'Stop active runs before importing a workspace.');
      return;
    }
    const buffer = await readBinaryBody(req, MAX_IMPORT_BYTES);
    if (!buffer || buffer.length === 0) {
      sendError(res, 400, 'Workspace bundle is empty.');
      return;
    }
    let entries;
    try {
      entries = readZipEntries(buffer);
    } catch (error) {
      sendError(res, error?.status || 400, `Invalid workspace bundle: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const normalizedName = (entry) => entry.name.replace(/\\/g, '/').replace(/^\.\//, '');
    // Prefer the manifest at the archive root; a bundle may wrap everything in one folder.
    const manifestEntry = entries
      .filter((entry) => path.posix.basename(normalizedName(entry)) === WORKSPACE_MANIFEST)
      .sort((left, right) => normalizedName(left).split('/').length - normalizedName(right).split('/').length)[0];
    if (!manifestEntry) {
      sendError(res, 400, `Workspace bundle does not contain ${WORKSPACE_MANIFEST}.`);
      return;
    }
    let manifest;
    try {
      const raw = manifestEntry.data.toString('utf8');
      manifest = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
    } catch (error) {
      sendError(res, 400, `Workspace manifest is invalid: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    if (!isWorkspaceManifest(manifest)) {
      sendError(res, 400, 'Workspace manifest has an unexpected shape.');
      return;
    }
    const includeTasks =
      manifest.includeTasks === true ||
      (manifest.includeTasks === undefined && Array.isArray(manifest.tasks) && manifest.tasks.length > 0);
    const model = normalizeModel(migrateLegacyModel(manifest));
    const manifestPath = normalizedName(manifestEntry);
    const prefix = manifestPath.includes('/') ? manifestPath.slice(0, manifestPath.lastIndexOf('/') + 1) : '';
    const workspace = await ensureWorkspace();

    // Validate every target path before touching the workspace.
    const writes = [];
    const seenTargets = new Set();
    try {
      for (const entry of entries) {
        const name = normalizedName(entry);
        if (name === manifestPath) continue;
        if (prefix !== '' && !name.startsWith(prefix)) continue;
        const relative = prefix === '' ? name : name.slice(prefix.length);
        if (relative === '' || relative === WORKSPACE_MANIFEST) continue;
        if (relative === 'stages/.uploads' || relative.startsWith('stages/.uploads/')) continue;
        if (!includeTasks && (relative === 'runs' || relative.startsWith('runs/'))) continue;
        const target = resolveWorkspaceEntry(workspace, relative);
        if (seenTargets.has(target)) {
          throw new Error(`Duplicate workspace bundle entry: ${relative}`);
        }
        seenTargets.add(target);
        writes.push({ relative, target, data: entry.data });
      }
    } catch (error) {
      sendError(res, 400, error instanceof Error ? error.message : String(error));
      return;
    }

    // Stage the extraction first so a write failure cannot leave a half-import.
    const stagingRoot = path.join(workspace, `.import-${randomUUID()}`);
    try {
      for (const write of writes) {
        const staged = path.join(stagingRoot, write.relative);
        await fs.mkdir(path.dirname(staged), { recursive: true });
        await fs.writeFile(staged, write.data);
      }
    } catch (error) {
      await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
      sendError(res, 500, `Could not stage the workspace import: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    try {
      await fs.rm(path.join(workspace, 'runs'), { recursive: true, force: true });
      for (const write of writes) {
        await fs.mkdir(path.dirname(write.target), { recursive: true });
        await fs.rename(path.join(stagingRoot, write.relative), write.target);
      }
    } catch (error) {
      await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
      // Recover what we can: re-read the workspace state from disk/memory.
      await persist();
      sendError(res, 500, `Workspace import failed while writing files: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    await fs.rm(stagingRoot, { recursive: true, force: true }).catch(() => {});

    store.datasets = model.datasets;
    store.stages = model.stages;
    store.templates = model.templates;
    store.tasks = includeTasks ? model.tasks : [];
    store.runs = includeTasks ? await loadRunsFromWorkspace(workspace) : [];
    await persist();
    sendJson(res, 200, {
      ...stateResponse(),
      imported: {
        datasets: model.datasets.length,
        stages: model.stages.length,
        templates: model.templates.length,
        tasks: includeTasks ? model.tasks.length : 0,
        runs: includeTasks ? store.runs.length : 0,
        includeTasks,
      },
    });
  }

  async function handleWorkspaceSwitch(req, res) {
    const body = await readBody(req);
    let requested = text(isRecord(body) ? body.path : '').trim();
    const previous = workspacePath();
    let configured = '';
    let target = defaultWorkspace;
    if (requested !== '') {
      if (requested === '~') requested = os.homedir();
      else if (requested.startsWith('~/') || requested.startsWith('~\\')) requested = path.join(os.homedir(), requested.slice(2));
      if (!path.isAbsolute(requested)) {
        sendError(res, 400, 'Workspace path must be absolute.');
        return;
      }
      const resolved = path.resolve(requested);
      try {
        await fs.mkdir(resolved, { recursive: true });
        const stat = await fs.stat(resolved);
        if (!stat.isDirectory()) throw new Error('Path is not a directory.');
      } catch (error) {
        sendError(res, 400, `Cannot use this workspace: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      configured = resolved;
      target = resolved;
    }
    // Let queued saves finish against the previously configured workspace.
    await saveChain;
    if (loaded && previous === target) {
      settings.workspace = configured;
      await persistConfig();
      sendJson(res, 200, stateResponse());
      return;
    }
    const manifestPath = path.join(target, WORKSPACE_MANIFEST);
    const manifest = await readJsonFile(manifestPath);
    if (manifest.status === 'ok' && isWorkspaceManifest(manifest.value)) {
      // Switching to another TechHub project loads its catalogue and runs.
      const model = normalizeModel(migrateLegacyModel(manifest.value));
      store.datasets = model.datasets;
      store.stages = model.stages;
      store.templates = model.templates;
      store.tasks = model.tasks;
      store.runs = await loadRunsFromWorkspace(target).catch((error) => {
        console.error('[techhub] failed to load runs from workspace:', error);
        return [];
      });
    } else if (manifest.status === 'ok' || manifest.status === 'invalid') {
      sendError(res, 400, 'The target workspace manifest is invalid; repair or import it before switching.');
      return;
    } else if (await hasTechHubMarkers(target)) {
      sendError(res, 400, 'The target workspace contains TechHub folders but no manifest; use workspace import instead.');
      return;
    }
    settings.workspace = configured;
    await persistConfig();
    sendJson(res, 200, stateResponse());
  }

  async function handle(req, res) {
    const connection = ctx.get('connection');
    if (connection && typeof connection.requestRejection === 'function') {
      const rejection = connection.requestRejection(req);
      if (rejection !== undefined) {
        res.statusCode = rejection;
        res.end();
        return;
      }
    }

    const url = new URL(String(req.url || '/'), 'http://techhub.local');
    const relative = url.pathname.slice(API_PREFIX.length).replace(/^\/+/, '');
    const segments = relative === '' ? [] : relative.split('/').filter(Boolean);
    const method = req.method || 'GET';
    const methodNotAllowed = () => sendError(res, 405, 'Method not allowed.');
    const notFound = () => sendError(res, 404, 'Unknown TechHub API endpoint.');

    try {
      await ensureLoaded();

      if (segments.length === 1 && segments[0] === 'guide') {
        if (method === 'GET') {
          try {
            const markdown = readSkillMarkdown();
            if (!markdown.trim()) throw new Error('guide is empty');
            res.statusCode = 200;
            res.setHeader('content-type', 'text/markdown; charset=utf-8');
            res.setHeader('cache-control', 'no-store');
            res.end(markdown);
          } catch (error) {
            sendError(res, 500, `Agent guide is unavailable: ${error instanceof Error ? error.message : String(error)}`);
          }
          return;
        }
        if (method === 'PUT') {
          const body = await readBody(req);
          const markdown = isRecord(body) && typeof body.markdown === 'string' ? body.markdown : null;
          if (markdown === null) {
            sendError(res, 400, 'A markdown string is required.');
            return;
          }
          try {
            await writeFileAtomic(guideOverrideFile, markdown, 'utf8');
            refreshAgentSkill();
            sendJson(res, 200, { saved: true, length: markdown.length });
          } catch (error) {
            sendError(res, 500, `Could not save the agent guide: ${error instanceof Error ? error.message : String(error)}`);
          }
          return;
        }
        methodNotAllowed();
        return;
      }

      if (segments.length === 1 && segments[0] === 'state') {
        if (method === 'GET') {
          sendJson(res, 200, stateResponse());
          return;
        }
        if (method === 'PUT' || method === 'POST') {
          const body = await readBody(req);
          const payload = isRecord(body) ? body : {};
          // `stages` is optional: older payloads keep the current library, so a
          // client that does not know about stages cannot wipe it by omission.
          const raw = {
            datasets: payload.datasets,
            stages: payload.stages === undefined ? store.stages : payload.stages,
            templates: payload.templates,
            tasks: payload.tasks,
          };
          const model = normalizeModel(migrateLegacyModel(raw));
          const problems = collectSaveProblems(raw, store);
          if (problems.length > 0) {
            sendError(res, 400, problems[0], problems);
            return;
          }
          const taskIds = new Set(model.tasks.map((task) => task.id));
          const removedRuns = store.runs.filter((run) => !taskIds.has(run.taskId));
          for (const [runId, entry] of runner.activeRuns) {
            if (taskIds.has(entry.run.taskId)) continue;
            entry.stopped = true;
            for (const child of [...entry.children]) void terminateChild(child);
            entry.children.clear();
            entry.run.status = 'stopped';
            entry.run.endedAt = Date.now();
            runner.activeRuns.delete(runId);
          }
          store.datasets = model.datasets;
          store.stages = model.stages;
          store.templates = model.templates;
          store.tasks = model.tasks;
          store.runs = store.runs.filter((run) => taskIds.has(run.taskId));
          scheduleSave();
          await saveChain;
          await Promise.all(removedRuns.map((run) => removeRunDirectory(run)));
          sendJson(res, 200, stateResponse());
          return;
        }
        methodNotAllowed();
        return;
      }

      if (segments.length === 1 && segments[0] === 'stage-assets') {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        await handleStageAssetUpload(req, res);
        return;
      }

      if (segments.length === 1 && segments[0] === 'open-folder') {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        await handleOpenFolder(req, res);
        return;
      }

      if (segments.length === 2 && segments[0] === 'workspace') {
        if (segments[1] === 'export') {
          if (method !== 'GET') {
            methodNotAllowed();
            return;
          }
          const workspace = await ensureWorkspace();
          const includeTasks = ['1', 'true', 'yes'].includes(String(url.searchParams.get('includeTasks') || '').toLowerCase());
          const manifestPayload = JSON.stringify({ ...workspaceManifest(includeTasks), includeTasks }, null, 2);
          const runIds = includeTasks ? store.runs.map((run) => run.id) : [];
          const entries = await collectWorkspaceEntries(workspace, includeTasks, manifestPayload, runIds);
          const archive = storeZip(entries);
          const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
          res.statusCode = 200;
          res.setHeader('content-type', 'application/zip');
          res.setHeader('content-disposition', `attachment; filename="techhub-workspace-${stamp}.zip"`);
          res.setHeader('content-length', archive.length);
          res.setHeader('cache-control', 'no-store');
          res.end(archive);
          return;
        }
        if (segments[1] === 'import') {
          if (method !== 'POST') {
            methodNotAllowed();
            return;
          }
          await handleWorkspaceImport(req, res);
          return;
        }
        if (segments[1] === 'reset') {
          if (method !== 'POST') {
            methodNotAllowed();
            return;
          }
          await runner.stopAllRuns();
          store.tasks = [];
          store.runs = [];
          scheduleSave();
          await saveChain;
          let cleanupError = null;
          try {
            await withFileLock(() => clearRunDirectories(workspacePath()));
          } catch (error) {
            cleanupError = error instanceof Error ? error.message : String(error);
            console.error('[techhub] failed to clear run directories:', error);
          }
          sendJson(res, 200, { ...stateResponse(), cleanupError });
          return;
        }
        if (method === 'PUT' || method === 'POST') {
          await handleWorkspaceSwitch(req, res);
          return;
        }
        notFound();
        return;
      }

      if (segments.length === 1 && segments[0] === 'language') {
        if (method !== 'PUT' && method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const body = await readBody(req);
        const language = text(isRecord(body) ? body.language : '').trim();
        if (!LANGUAGE_IDS.has(language)) {
          sendError(res, 400, 'Unknown language.');
          return;
        }
        settings.language = language;
        await persistConfig();
        sendJson(res, 200, { settings: workspaceInfo() });
        return;
      }

      if (segments.length === 1 && segments[0] === 'theme') {
        if (method !== 'PUT' && method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const body = await readBody(req);
        const theme = text(isRecord(body) ? body.theme : '').trim();
        if (!THEME_IDS.has(theme)) {
          sendError(res, 400, 'Unknown theme.');
          return;
        }
        settings.theme = theme;
        await persistConfig();
        sendJson(res, 200, { settings: workspaceInfo() });
        return;
      }

      if (segments.length === 1 && segments[0] === 'workspace') {
        if (method !== 'PUT' && method !== 'POST') {
          methodNotAllowed();
          return;
        }
        await handleWorkspaceSwitch(req, res);
        return;
      }

      if (segments.length === 1 && segments[0] === 'runs') {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const body = await readBody(req);
        const taskId = text(isRecord(body) ? body.taskId : '').trim();
        const task = store.tasks.find((item) => item.id === taskId);
        if (!task) {
          sendError(res, 404, 'Task not found.');
          return;
        }
        const problems = runStartProblems(task);
        if (problems.length > 0) {
          sendError(res, 400, problems[0], problems);
          return;
        }
        const run = await runner.startRun(task);
        sendJson(res, 201, runner.snapshotRun(run));
        return;
      }

      if (segments.length === 2 && segments[0] === 'runs') {
        const run = store.runs.find((item) => item.id === segments[1]);
        if (!run) {
          sendError(res, 404, 'Run not found.');
          return;
        }
        if (method === 'GET') {
          sendJson(res, 200, runner.snapshotRun(run));
          return;
        }
        if (method === 'DELETE') {
          if (run.status === 'running') {
            sendError(res, 409, 'Stop the run before deleting it.');
            return;
          }
          store.runs = store.runs.filter((item) => item.id !== run.id);
          scheduleSave();
          await saveChain;
          await removeRunDirectory(run);
          sendJson(res, 200, { deleted: true, id: run.id });
          return;
        }
        methodNotAllowed();
        return;
      }

      if ((segments.length === 5 || segments.length === 6) && segments[0] === 'runs' && segments[2] === 'stages') {
        const run = store.runs.find((item) => item.id === segments[1]);
        if (!run) {
          sendError(res, 404, 'Run not found.');
          return;
        }
        let stageId;
        try {
          stageId = decodeURIComponent(segments[3] || '');
        } catch {
          sendError(res, 400, 'Invalid stage id.');
          return;
        }
        const stage = run.groups.flatMap((group) => group.stages).find((item) => item.id === stageId);
        if (!stage || !stage.outputDir) {
          sendError(res, 404, 'Stage output directory not found.');
          return;
        }
        if (segments.length === 5 && segments[4] === 'output') {
          if (method !== 'GET') {
            methodNotAllowed();
            return;
          }
          try {
            const files = await listOutputFiles(stage.outputDir);
            sendJson(res, 200, { dir: stage.outputDir, files });
          } catch (error) {
            sendError(res, 500, error instanceof Error ? error.message : String(error));
          }
          return;
        }
        if (segments.length === 6 && segments[4] === 'output' && segments[5] === 'file') {
          if (method !== 'GET') {
            methodNotAllowed();
            return;
          }
          await serveOutputFile(req, res, stage, url);
          return;
        }
        notFound();
        return;
      }

      if (segments.length === 3 && segments[0] === 'runs' && segments[2] === 'export') {
        if (method !== 'GET') {
          methodNotAllowed();
          return;
        }
        const run = store.runs.find((item) => item.id === segments[1]);
        if (!run) {
          sendError(res, 404, 'Run not found.');
          return;
        }
        const files = await runExportFiles(run);
        const archive = storeZip(files);
        const baseName = `techhub-${safeFilePart(run.taskName)}-${run.id}.zip`;
        const asciiName = baseName.replace(/[^\x20-\x7e]/g, '_');
        res.statusCode = 200;
        res.setHeader('content-type', 'application/zip');
        res.setHeader('content-length', archive.length);
        res.setHeader('cache-control', 'no-store');
        res.setHeader(
          'content-disposition',
          `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(baseName)}`,
        );
        res.end(archive);
        return;
      }

      if (segments.length === 3 && segments[0] === 'runs' && segments[2] === 'stop') {
        if (method !== 'POST') {
          methodNotAllowed();
          return;
        }
        const run = store.runs.find((item) => item.id === segments[1]);
        if (!run) {
          sendError(res, 404, 'Run not found.');
          return;
        }
        const snapshot = await runner.stopRun(run);
        sendJson(res, 200, snapshot);
        return;
      }

      notFound();
    } catch (error) {
      const status = isRecord(error) && typeof error.status === 'number' ? error.status : 500;
      if (status >= 500) console.error('[techhub] api failure:', error);
      if (status === 413) res.setHeader('connection', 'close');
      sendError(res, status, error instanceof Error ? error.message : String(error));
    }
  }

  async function serveOutputFile(req, res, stage, url) {
    const relative = url.searchParams.get('path') || '';
    if (relative === '') {
      sendError(res, 400, 'A file path is required.');
      return;
    }
    const outputRoot = path.resolve(stage.outputDir);
    const resolved = path.resolve(outputRoot, relative);
    if (!isPathInside(outputRoot, resolved)) {
      sendError(res, 400, 'File path is outside the stage output directory.');
      return;
    }
    try {
      // Resolve junctions/symlinks so an intermediate link cannot escape output/.
      const [realRoot, realTarget] = await Promise.all([fs.realpath(outputRoot), fs.realpath(resolved)]);
      if (!isPathInside(realRoot, realTarget)) {
        sendError(res, 400, 'File path is outside the stage output directory.');
        return;
      }
      const info = await fs.lstat(realTarget);
      if (!info.isFile() || info.isSymbolicLink()) {
        sendError(res, 404, 'Output file not found.');
        return;
      }
      if (info.size > MAX_OUTPUT_PREVIEW_BYTES) {
        sendError(res, 413, 'Output file is too large to preview.');
        return;
      }
      const data = await fs.readFile(realTarget);
      res.statusCode = 200;
      res.setHeader('content-type', contentTypeForFile(realTarget));
      res.setHeader('content-length', data.length);
      res.setHeader('cache-control', 'no-store');
      res.setHeader('x-content-type-options', 'nosniff');
      res.end(data);
    } catch (error) {
      if (error && error.code === 'ENOENT') sendError(res, 404, 'Output file not found.');
      else sendError(res, 500, error instanceof Error ? error.message : String(error));
    }
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: handle,
      }),
    'techhub: /techhub/api',
  );

  ctx.effect(
    () => () => {
      disposed = true;
      for (const entry of runner.activeRuns.values()) {
        entry.stopped = true;
        for (const child of [...entry.children]) void terminateChild(child);
        entry.children.clear();
      }
      runner.activeRuns.clear();
    },
    'techhub: run cleanup',
  );
}
