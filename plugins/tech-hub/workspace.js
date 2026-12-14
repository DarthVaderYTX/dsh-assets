/**
 * Workspace layout and file materialization for TechHub.
 *
 * Everything here works on an explicit `workspace` directory so callers (and
 * tests) can switch workspaces freely. The catalogue (manifest) remains the
 * source of truth; folders are materialized copies for inspection/export.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { MAX_RUNS } from './constants.js';
import { normalizeRun } from './model.js';
import { isPathInside, text } from './util.js';

export function safeFilePart(value) {
  return String(value || '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/^[. ]+|[. ]+$/g, '')
    .slice(0, 80) || 'item';
}

/** Compare two resolved paths, treating case-insensitively on case-insensitive platforms. */
export function samePath(left, right) {
  const a = path.resolve(left);
  const b = path.resolve(right);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Atomic write through a unique sibling temp file (safe under concurrent saves). */
export async function writeFileAtomic(target, data, encoding) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, data, encoding);
    await fs.rename(temporary, target);
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

async function writeTextIfChanged(target, content) {
  const existing = await fs.readFile(target, 'utf8').catch(() => null);
  if (existing === content) return;
  await fs.writeFile(target, content, 'utf8');
}

export function datasetDirectory(workspace, dataset) {
  return path.join(workspace, 'datasets', `${safeFilePart(dataset.name)}__${safeFilePart(dataset.id)}`);
}

export function stageLibraryDirectory(workspace, stage) {
  return path.join(workspace, 'stages', `${safeFilePart(stage.name)}__${safeFilePart(stage.id)}`);
}

export function templateDirectory(workspace, template) {
  return path.join(workspace, 'templates', `${safeFilePart(template.name)}__${safeFilePart(template.id)}`);
}

export function stageAssetStagingDirectory(workspace, stageId) {
  return path.join(workspace, 'stages', '.uploads', safeFilePart(stageId));
}

export function stageAssetDirectory(workspace, stage) {
  return path.join(stageLibraryDirectory(workspace, stage), 'files');
}

/** Remove marker folders whose id is no longer part of the catalogue. */
async function pruneMarkedFolders(root, configName, expected) {
  const children = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const child of children) {
    if (!child.isDirectory()) continue;
    const directory = path.join(root, child.name);
    let marker = null;
    try {
      marker = JSON.parse(await fs.readFile(path.join(directory, configName), 'utf8'));
    } catch {
      continue;
    }
    if (!marker || typeof marker.id !== 'string') continue;
    if (!expected.has(path.resolve(directory))) {
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
}

export async function syncDatasetFiles(workspace, datasets) {
  const root = path.join(workspace, 'datasets');
  await fs.mkdir(root, { recursive: true });
  const expected = new Set(datasets.map((dataset) => path.resolve(datasetDirectory(workspace, dataset))));
  await pruneMarkedFolders(root, 'dataset.json', expected);
  for (const dataset of datasets) {
    const directory = datasetDirectory(workspace, dataset);
    await fs.mkdir(directory, { recursive: true });
    const extension = dataset.format === 'csv' ? 'csv' : 'jsonl';
    const dataFile = `data.${extension}`;
    await writeTextIfChanged(path.join(directory, dataFile), dataset.raw || '');
    // Drop the other-format data file left over from a format change.
    await fs.rm(path.join(directory, dataFile === 'data.csv' ? 'data.jsonl' : 'data.csv'), { force: true }).catch(() => {});
    await writeTextIfChanged(
      path.join(directory, 'dataset.json'),
      JSON.stringify(
        {
          id: dataset.id,
          name: dataset.name,
          description: dataset.description,
          format: dataset.format,
          file: dataFile,
          columns: dataset.columns,
          rowCount: dataset.rowCount,
          sourceName: dataset.sourceName,
          updatedAt: dataset.updatedAt,
        },
        null,
        2,
      ),
    );
  }
}

/** Materialize one folder per template with its description file; stale ones are pruned. */
export async function syncTemplateLibraryFiles(workspace, templates) {
  const root = path.join(workspace, 'templates');
  await fs.mkdir(root, { recursive: true });
  const expected = new Set(templates.map((template) => path.resolve(templateDirectory(workspace, template))));
  await pruneMarkedFolders(root, 'template.json', expected);
  for (const template of templates) {
    const directory = templateDirectory(workspace, template);
    await fs.mkdir(directory, { recursive: true });
    await writeTextIfChanged(
      path.join(directory, 'template.json'),
      JSON.stringify({ format: 'techhub-template', version: 1, ...template }, null, 2),
    );
  }
}

/** Move a renamed stage folder; case-only renames go through a temp name. */
async function moveStageFolder(directory, target) {
  const resolved = path.resolve(directory);
  if (resolved === target) return;
  if (samePath(resolved, target)) {
    // Windows/macOS treat `clean__s1` and `Clean__s1` as the same directory, so
    // deleting the "target" would delete the source. Rename via a temp name.
    const temporary = `${target}.case-${process.pid}-${Date.now()}`;
    try {
      await fs.rename(directory, temporary);
      await fs.rename(temporary, target);
    } catch {
      await fs.rename(temporary, directory).catch(() => {});
    }
    return;
  }
  const existing = await fs.stat(target).catch(() => null);
  if (existing) {
    // Only replace a target folder that belongs to this same stage.
    let owner = '';
    try {
      owner = JSON.parse(await fs.readFile(path.join(target, 'stage.json'), 'utf8'))?.id || '';
    } catch {
      owner = '';
    }
    const ownId = path.basename(target);
    if (owner !== '' && !ownId.endsWith(`__${safeFilePart(owner)}`)) return;
    await fs.rm(target, { recursive: true, force: true });
  }
  try {
    await fs.rename(directory, target);
  } catch {
    await fs.cp(directory, target, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
}

/**
 * Stage folders also carry the submitted files/folder (`files/`), so renames
 * move the folder instead of recreating it; staged uploads are adopted, removed
 * assets are cleared, and the description file is rewritten.
 */
export async function syncStageLibraryFiles(workspace, stages) {
  const root = path.join(workspace, 'stages');
  await fs.mkdir(root, { recursive: true });
  const expected = new Map(stages.map((stage) => [stage.id, path.resolve(stageLibraryDirectory(workspace, stage))]));

  const children = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  for (const child of children) {
    if (!child.isDirectory() || child.name === '.uploads') continue;
    const directory = path.join(root, child.name);
    let marker = null;
    try {
      marker = JSON.parse(await fs.readFile(path.join(directory, 'stage.json'), 'utf8'));
    } catch {
      continue;
    }
    const id = marker && typeof marker.id === 'string' ? marker.id.trim() : '';
    const target = id === '' ? undefined : expected.get(id);
    if (!target) {
      await fs.rm(directory, { recursive: true, force: true });
      continue;
    }
    await moveStageFolder(directory, target);
  }

  for (const stage of stages) {
    const directory = stageLibraryDirectory(workspace, stage);
    const assets = stageAssetDirectory(workspace, stage);
    const staging = stageAssetStagingDirectory(workspace, stage.id);
    if (stage.assetKind) {
      const staged = await fs.stat(staging).catch(() => null);
      if (staged && staged.isDirectory()) {
        await fs.rm(assets, { recursive: true, force: true });
        await fs.cp(staging, assets, { recursive: true, force: true });
        await fs.rm(staging, { recursive: true, force: true });
      }
    } else {
      await fs.rm(assets, { recursive: true, force: true });
      await fs.rm(staging, { recursive: true, force: true });
    }
    await fs.mkdir(directory, { recursive: true });
    await writeTextIfChanged(
      path.join(directory, 'stage.json'),
      JSON.stringify({ format: 'techhub-stage', version: 1, ...stage }, null, 2),
    );
  }

  const stagingRoot = path.join(root, '.uploads');
  const stagedChildren = await fs.readdir(stagingRoot, { withFileTypes: true }).catch(() => []);
  const known = new Set(stages.map((stage) => safeFilePart(stage.id)));
  for (const child of stagedChildren) {
    if (!child.isDirectory()) continue;
    if (child.name.startsWith('.tmp-')) {
      // Leftover from an interrupted upload; remove it once it is clearly stale.
      const info = await fs.stat(path.join(stagingRoot, child.name)).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 60 * 60 * 1000) {
        await fs.rm(path.join(stagingRoot, child.name), { recursive: true, force: true });
      }
      continue;
    }
    if (!known.has(child.name)) {
      await fs.rm(path.join(stagingRoot, child.name), { recursive: true, force: true });
    }
  }
}

/** Copy the submitted file/folder into the stage run directory, at its root. */
export async function materializeStageAsset(stage, workDir) {
  const source = stage.assetSource;
  if (!source) return false;
  const stat = await fs.stat(source).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`阶段「${stage.name}」提交的文件不存在：${stage.assetName || source}`);
  }
  await fs.rm(workDir, { recursive: true, force: true });
  await fs.mkdir(workDir, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    await fs.cp(path.join(source, entry.name), path.join(workDir, entry.name), {
      recursive: true,
      force: true,
    });
  }
  return true;
}

/** Each group runs its template against that template's dataset copy. */
export async function materializeGroupDataset(datasets, group) {
  const datasetId = text(group.datasetId).trim();
  if (datasetId === '') return {};
  const dataset = datasets.find((item) => item.id === datasetId);
  if (!dataset) {
    throw new Error(`数据集不存在：${group.datasetName || datasetId}`);
  }
  const directory = group.resultsDir;
  if (!directory) return {};
  await fs.mkdir(directory, { recursive: true });
  const extension = dataset.format === 'csv' ? 'csv' : 'jsonl';
  const file = path.join(directory, `dataset.${extension}`);
  await fs.writeFile(file, dataset.raw, 'utf8');
  return {
    TECHHUB_DATASET_PATH: file,
    TECHHUB_DATASET_FORMAT: dataset.format,
    TECHHUB_DATASET_ID: dataset.id,
    TECHHUB_DATASET_NAME: dataset.name,
  };
}

export function groupFolderName(group, groupIndex) {
  return `${String(groupIndex + 1).padStart(2, '0')}-${safeFilePart(group.name)}`;
}

export function stageFolderName(stage, stageIndex) {
  return `${String(stageIndex + 1).padStart(2, '0')}-${safeFilePart(stage.name)}`;
}

/** Stage logs live inside the stage folder: `stages/<NN-stage>/stdout.log`. */
export function stageLogBase(run, group, stage) {
  if (stage.resultsDir) return stage.resultsDir;
  const groupIndex = run.groups.indexOf(group);
  const stageIndex = group.stages.indexOf(stage);
  return path.join(
    run.resultsDir,
    'groups',
    groupFolderName(group, groupIndex),
    'stages',
    stageFolderName(stage, stageIndex),
  );
}

export async function writeStageLogFiles(directory, stdout, stderr) {
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(path.join(directory, 'stdout.log'), stdout || '', 'utf8');
  await fs.writeFile(path.join(directory, 'stderr.log'), stderr || '', 'utf8');
}

export async function writeRunSnapshot(run) {
  if (!run.resultsDir) return;
  await fs.mkdir(run.resultsDir, { recursive: true });
  await fs.writeFile(path.join(run.resultsDir, 'run.json'), JSON.stringify(run, null, 2), 'utf8');
}

export async function writeRunArtifacts(run) {
  if (!run.resultsDir) return;
  await fs.mkdir(run.resultsDir, { recursive: true });
  for (const group of run.groups) {
    for (const stage of group.stages) {
      await writeStageLogFiles(stageLogBase(run, group, stage), stage.stdout, stage.stderr);
    }
  }
  await writeRunSnapshot(run);
}

/** Assign the on-disk paths of a run; used for new runs and rebased imports. */
export function assignRunPaths(run, workspace) {
  run.workspace = workspace;
  run.resultsDir = path.join(workspace, 'runs', run.id);
  for (const [groupIndex, group] of (run.groups || []).entries()) {
    group.resultsDir = path.join(run.resultsDir, 'groups', groupFolderName(group, groupIndex));
    for (const [stageIndex, stage] of (group.stages || []).entries()) {
      stage.resultsDir = path.join(group.resultsDir, 'stages', stageFolderName(stage, stageIndex));
      stage.inputDir = path.join(stage.resultsDir, 'input');
      stage.outputDir = path.join(stage.resultsDir, 'output');
      stage.workDir = path.join(stage.resultsDir, 'work');
    }
  }
  return run;
}

export function rebaseRunPaths(run, workspace) {
  return assignRunPaths(run, workspace);
}

const RUN_ID_PATTERN = /^run-[A-Za-z0-9-]+$/;

export async function loadRunsFromWorkspace(workspace) {
  const root = path.join(workspace, 'runs');
  let children;
  try {
    children = await fs.readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return [];
    throw error;
  }
  const runs = [];
  for (const child of children) {
    if (!child.isDirectory() || !RUN_ID_PATTERN.test(child.name)) continue;
    try {
      const raw = await fs.readFile(path.join(root, child.name, 'run.json'), 'utf8');
      const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
      // The directory name is authoritative; a bundle may not relocate runs.
      if (!parsed || parsed.id !== child.name) continue;
      const normalized = normalizeRun(parsed);
      if (normalized) runs.push(rebaseRunPaths(normalized, workspace));
    } catch (error) {
      console.error('[techhub] failed to import run record:', child.name, error);
    }
  }
  runs.sort((left, right) => (right.startedAt || 0) - (left.startedAt || 0));
  return runs.slice(0, MAX_RUNS);
}

export async function collectFiles(directory, prefix = '') {
  const entries = [];
  const children = await fs.readdir(directory, { withFileTypes: true });
  for (const child of children) {
    const fullPath = path.join(directory, child.name);
    const relativePath = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.isDirectory()) {
      entries.push(...(await collectFiles(fullPath, relativePath)));
    } else if (child.isFile()) {
      const stat = await fs.stat(fullPath);
      entries.push({
        name: relativePath.split(path.sep).join('/'),
        data: await fs.readFile(fullPath),
        mtime: stat.mtimeMs,
      });
    }
  }
  return entries;
}

export async function listOutputFiles(directory, prefix = '', files = []) {
  if (files.length >= 2000) return files;
  let children;
  try {
    children = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') return files;
    throw error;
  }
  children.sort((left, right) => left.name.localeCompare(right.name));
  for (const child of children) {
    if (files.length >= 2000) break;
    const fullPath = path.join(directory, child.name);
    const relativePath = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.isDirectory()) {
      await listOutputFiles(fullPath, relativePath, files);
    } else if (child.isFile()) {
      const stat = await fs.stat(fullPath);
      files.push({
        path: relativePath.split(path.sep).join('/'),
        size: stat.size,
        mtime: stat.mtimeMs,
      });
    }
  }
  return files;
}

export async function runExportFiles(run) {
  if (run.resultsDir) {
    try {
      const stat = await fs.stat(run.resultsDir);
      if (stat.isDirectory()) return await collectFiles(run.resultsDir);
    } catch {
      // Fall back to synthesizing the record from the stored run.
    }
  }
  const entries = [
    {
      name: 'run.json',
      data: Buffer.from(JSON.stringify(run, null, 2), 'utf8'),
      mtime: Date.now(),
    },
  ];
  for (const [groupIndex, group] of (run.groups || []).entries()) {
    for (const [stageIndex, stage] of (group.stages || []).entries()) {
      const base = `groups/${groupFolderName(group, groupIndex)}/stages/${stageFolderName(stage, stageIndex)}`;
      entries.push({ name: `${base}/stdout.log`, data: Buffer.from(stage.stdout || '', 'utf8'), mtime: stage.endedAt || Date.now() });
      entries.push({ name: `${base}/stderr.log`, data: Buffer.from(stage.stderr || '', 'utf8'), mtime: stage.endedAt || Date.now() });
    }
  }
  return entries;
}

export async function clearRunDirectories(workspace) {
  const root = path.join(workspace, 'runs');
  try {
    const children = await fs.readdir(root, { withFileTypes: true });
    for (const child of children) {
      if (!child.isDirectory() || !child.name.startsWith('run-')) continue;
      await fs.rm(path.join(root, child.name), { recursive: true, force: true });
    }
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error;
  }
}

export async function removeRunDirectory(run) {
  if (!run || !run.resultsDir) return;
  await fs.rm(run.resultsDir, { recursive: true, force: true }).catch(() => {});
}

/**
 * Walk the workspace for a bundle. Deleted runs are not exported: only run
 * directories that still have a record are included.
 */
export async function collectWorkspaceEntries(workspace, includeTasks, manifestPayload, runIds = []) {
  const entries = [
    {
      name: 'techhub-workspace.json',
      data: Buffer.from(manifestPayload, 'utf8'),
      mtime: Date.now(),
    },
  ];
  const manifestName = path.basename(path.join(workspace, 'techhub-workspace.json'));
  const runIdSet = new Set(runIds);
  const walk = async (directory, relative) => {
    const children = await fs.readdir(directory, { withFileTypes: true });
    for (const child of children) {
      const childRelative = relative ? `${relative}/${child.name}` : child.name;
      if (!relative && child.name.startsWith('.import-')) continue;
      if (!includeTasks && (childRelative === 'runs' || childRelative.startsWith('runs/'))) continue;
      if (includeTasks && childRelative.startsWith('runs/')) {
        const runDir = childRelative.split('/')[1] || '';
        if (!runIdSet.has(runDir)) continue;
      }
      // Staged stage uploads are transient; the adopted copy lives in the stage folder.
      if (childRelative === 'stages/.uploads' || childRelative.startsWith('stages/.uploads/')) continue;
      if (childRelative === manifestName || childRelative.endsWith('.tmp')) continue;
      const full = path.join(directory, child.name);
      if (child.isDirectory()) {
        await walk(full, childRelative);
        continue;
      }
      if (!child.isFile()) continue;
      const stat = await fs.stat(full);
      entries.push({ name: childRelative, data: await fs.readFile(full), mtime: stat.mtimeMs });
    }
  };
  await walk(workspace, '');
  return entries;
}

const INVALID_WINDOWS_SEGMENT = /[<>:"|?*\u0000-\u001f]/;
const RESERVED_WINDOWS_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function resolveWorkspaceEntry(workspace, name) {
  const normalized = String(name || '').replace(/\\/g, '/');
  if (normalized === '' || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw new Error(`Invalid workspace bundle path: ${name}`);
  }
  const root = path.resolve(workspace);
  const segments = normalized.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0) throw new Error(`Invalid workspace bundle path: ${name}`);
  for (const segment of segments) {
    if (segment === '..') continue;
    if (
      segment.endsWith('.') ||
      segment.endsWith(' ') ||
      INVALID_WINDOWS_SEGMENT.test(segment) ||
      RESERVED_WINDOWS_NAME.test(segment)
    ) {
      throw new Error(`Invalid workspace bundle path: ${name}`);
    }
  }
  const target = path.resolve(root, segments.join(path.sep));
  if (!isPathInside(root, target)) {
    throw new Error(`Workspace bundle path escapes the workspace: ${name}`);
  }
  return target;
}

export function openDirectory(target) {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  // Imported lazily so this module stays usable (and testable) without spawning.
  return import('node:child_process').then(({ spawn }) => {
    const child = spawn(command, [target], { detached: true, stdio: 'ignore', windowsHide: false });
    child.on('error', (error) => {
      console.error('[techhub] failed to open directory:', error);
    });
    child.unref();
  });
}
