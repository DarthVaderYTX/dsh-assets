/**
 * Studio project registry for the ai-creator plugin.
 *
 * Reads the same `project.json` format the bundled CLI maintains; creation
 * delegates to the skill's shared scaffolder so the panel and `new-project.mjs`
 * cannot drift apart.
 */
import fs from 'node:fs';
import path from 'node:path';
import { STAGES, TYPES } from '../../skills/ai-creator/scripts/lib/project.mjs';
import { createProject, ScaffoldError } from '../../skills/ai-creator/scripts/lib/scaffold.mjs';
import { isInsideRoot } from './paths.js';

const SLUG_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeName(value, fallback) {
  const cleaned = String(value ?? '')
    .replace(/[\r\n\t\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

function validSlug(value) {
  return SLUG_PATTERN.test(value) && !WINDOWS_RESERVED.test(value) && !/[.\s]$/.test(value);
}

function deriveSlug(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+/, '')
    .replace(/[-._]+$/, '')
    .slice(0, 48);
}

export class ProjectError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ProjectError';
    this.status = status;
  }
}

function httpError(message, status) {
  return new ProjectError(message, status);
}

export function projectSummary(directory) {
  let project;
  try {
    project = JSON.parse(fs.readFileSync(path.join(directory, 'project.json'), 'utf8'));
  } catch {
    return null;
  }
  if (!project || typeof project !== 'object' || Array.isArray(project)) return null;

  const config = TYPES[project.type];
  const known = STAGES.indexOf(project.stage);
  const stageIndex = known >= 0 ? known : 0;
  const artifactIndex = new Map();
  for (const [key, item] of Object.entries(project.artifacts ?? {})) {
    if (item && typeof item === 'object') artifactIndex.set(key, item);
  }
  const stageDefs = config?.stages ?? STAGES.map((dir) => ({ dir, title: '', outputs: [] }));
  const stages = stageDefs.map((stage) => ({
    dir: stage.dir,
    label: stage.title ?? '',
    outputs: (stage.outputs ?? []).map((output) => {
      const artifact = artifactIndex.get(`${stage.dir}/${output.id}`) ?? null;
      return {
        id: output.id,
        title: output.title,
        kind: output.kind,
        required: output.required !== false,
        template: output.template ?? null,
        registered: artifact
          ? {
              version: Number(artifact.version) || 0,
              revision: Number(artifact.revision) || 0,
              file: typeof artifact.file === 'string' ? artifact.file : '',
              updated: typeof artifact.updated === 'string' ? artifact.updated : '',
              kind: typeof artifact.kind === 'string' ? artifact.kind : 'generated',
              ext: typeof artifact.ext === 'string' ? artifact.ext : '',
              origin: typeof artifact.origin === 'string' ? artifact.origin : '',
              collection: typeof artifact.collection === 'string' ? artifact.collection : '',
              count: Number(artifact.count) || 0,
            }
          : null,
      };
    }),
  }));

  const artifacts = Object.entries(project.artifacts ?? {})
    .filter(([, item]) => item && typeof item === 'object')
    .map(([key, item]) => ({
      key,
      file: typeof item.file === 'string' ? item.file : '',
      version: Number(item.version) || 0,
      revision: Number(item.revision) || 0,
      updated: typeof item.updated === 'string' ? item.updated : '',
    }))
    .sort((a, b) => b.updated.localeCompare(a.updated));

  const history = Array.isArray(project.history)
    ? project.history
        .filter((entry) => entry && typeof entry === 'object')
        .slice(-10)
        .reverse()
        .map((entry) => ({
          from: typeof entry.from === 'string' ? entry.from : '',
          to: typeof entry.to === 'string' ? entry.to : '',
          toIndex: Number(entry.toIndex) || 0,
          note: typeof entry.note === 'string' ? entry.note : '',
          at: typeof entry.at === 'string' ? entry.at : '',
        }))
    : [];

  return {
    dir: directory,
    name: typeof project.name === 'string' && project.name ? project.name : path.basename(directory),
    type: typeof project.type === 'string' ? project.type : 'unknown',
    typeLabel: config?.label ?? (typeof project.type_label === 'string' ? project.type_label : ''),
    stage: typeof project.stage === 'string' ? project.stage : STAGES[0],
    stageIndex,
    stageLabel: stages[stageIndex]?.label ?? '',
    stages,
    gate: typeof project.gate === 'string' ? project.gate : (config?.gate ?? ''),
    created: typeof project.created === 'string' ? project.created : '',
    updated: typeof project.updated === 'string' ? project.updated : '',
    artifacts,
    history,
  };
}

export function listProjects(root) {
  const resolvedRoot = path.resolve(root);
  let entries;
  try {
    entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
  } catch (error) {
    const code = error && typeof error === 'object' ? error.code : undefined;
    if (code === 'ENOENT') return { root: resolvedRoot, projects: [], error: '' };
    return {
      root: resolvedRoot,
      projects: [],
      error: `无法读取项目目录：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const projects = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const summary = projectSummary(path.join(resolvedRoot, entry.name));
    if (summary) projects.push(summary);
  }
  projects.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  return { root: resolvedRoot, projects };
}

/**
 * Resolve and validate one project directory under the projects root.
 * Opening folders must never accept an arbitrary filesystem path.
 */
export function resolveProjectDirectory(root, requested) {
  const resolvedRoot = path.resolve(root);
  const raw = typeof requested === 'string' ? requested.trim() : '';
  if (!raw) throw httpError('缺少项目目录。', 400);
  const target = path.resolve(resolvedRoot, raw);
  if (!isInsideRoot(resolvedRoot, target) || target === resolvedRoot) {
    throw httpError('项目目录必须位于项目根目录之内。', 400);
  }
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw httpError('项目目录不存在。', 404);
  }
  if (!stat.isDirectory()) throw httpError('项目路径不是目录。', 400);
  if (!fs.existsSync(path.join(target, 'project.json'))) {
    throw httpError('目标不是 ai-creator 项目（缺少 project.json）。', 400);
  }
  return target;
}

/** Resolve one stage directory inside a validated project. */
export function resolveStageDirectory(root, projectDir, stageDir) {
  const project = resolveProjectDirectory(root, projectDir);
  const stage = typeof stageDir === 'string' ? stageDir.trim() : '';
  if (!STAGES.includes(stage)) throw httpError(`未知阶段：${stage}`, 400);
  const target = path.join(project, stage);
  if (!isInsideRoot(project, target) || target === project) throw httpError('阶段目录不合法。', 400);
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw httpError('阶段目录不存在。', 404);
  }
  if (!stat.isDirectory()) throw httpError('阶段路径不是目录。', 400);
  return { project, stage, directory: target };
}

/** List the top-level entries of a stage directory (read-only preview). */
export function listProjectStage(root, projectDir, stageDir, limit = 100) {
  const { directory } = resolveStageDirectory(root, projectDir, stageDir);
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    throw httpError(`无法读取阶段目录：${error instanceof Error ? error.message : String(error)}`, 500);
  }
  const rows = entries
    .filter((entry) => entry.name !== '.DS_Store')
    .map((entry) => {
      let size = 0;
      if (entry.isFile()) {
        try {
          size = fs.statSync(path.join(directory, entry.name)).size;
        } catch {
          size = 0;
        }
      }
      return { name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file', size };
    })
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
  return { directory, entries: rows.slice(0, Math.max(1, Math.min(500, limit))), total: rows.length };
}

/**
 * Resolve a directory the panel may hand to the OS file manager: a project
 * root, or one of its stage directories.
 */
export function resolveOpenableDirectory(root, requested) {
  try {
    return resolveProjectDirectory(root, requested);
  } catch (error) {
    if (!(error instanceof ProjectError) || error.status !== 400) throw error;
  }
  const resolvedRoot = path.resolve(root);
  const raw = typeof requested === 'string' ? requested.trim() : '';
  if (!raw) throw httpError('缺少目录路径。', 400);
  const target = path.resolve(resolvedRoot, raw);
  if (!isInsideRoot(resolvedRoot, target) || target === resolvedRoot) {
    throw httpError('目录必须位于项目目录之内。', 400);
  }
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    throw httpError('目录不存在。', 404);
  }
  if (!stat.isDirectory()) throw httpError('路径不是目录。', 400);
  const parent = path.dirname(target);
  if (!isInsideRoot(resolvedRoot, parent) || parent === resolvedRoot) {
    throw httpError('目录必须位于某个项目之内。', 400);
  }
  // Stage directory: <project>/<stage>/
  if (fs.existsSync(path.join(parent, 'project.json')) && STAGES.includes(path.basename(target))) {
    return target;
  }
  // Collection directory inside a stage: <project>/<stage>/<collection>/
  const grandparent = path.dirname(parent);
  if (
    isInsideRoot(resolvedRoot, grandparent) &&
    fs.existsSync(path.join(grandparent, 'project.json')) &&
    STAGES.includes(path.basename(parent))
  ) {
    return target;
  }
  throw httpError('只允许打开项目、阶段或阶段下的素材目录。', 400);
}

export function createStudioProject({ root, type, name, slug }) {
  const resolvedRoot = path.resolve(root);
  if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(TYPES, type)) {
    throw httpError(`未知项目类型：${String(type)}`, 400);
  }
  const requested = typeof slug === 'string' ? slug.trim() : '';
  if (requested && !validSlug(requested)) {
    throw httpError('项目目录名只能包含小写字母、数字、点和连字符，且不能以连字符开头，也不能使用系统保留名。', 400);
  }
  const derived = requested || deriveSlug(name);
  const directoryName = derived && validSlug(derived) ? derived : `project-${Date.now().toString(36)}`;
  const target = path.resolve(resolvedRoot, directoryName);
  if (!isInsideRoot(resolvedRoot, target) || path.resolve(resolvedRoot) === target) {
    throw httpError('项目目录必须位于工作区目录之内。', 400);
  }
  let existingTarget = null;
  try {
    existingTarget = fs.statSync(target);
  } catch {
    existingTarget = null;
  }
  if (existingTarget && !existingTarget.isDirectory()) {
    throw httpError('目标路径已被一个文件占用，请换一个目录名。', 409);
  }
  if (existingTarget && fs.existsSync(path.join(target, 'project.json'))) {
    throw httpError(`项目「${directoryName}」已存在。`, 409);
  }
  try {
    const result = createProject({
      type,
      name: sanitizeName(name, directoryName),
      target,
    });
    const summary = projectSummary(result.target);
    if (!summary) throw httpError('项目已创建，但 project.json 读取失败。', 500);
    return summary;
  } catch (error) {
    if (error instanceof ScaffoldError) {
      throw httpError(error.message, error.code === 'EEXIST' ? 409 : 400);
    }
    console.warn('[ai-creator] project creation failed:', error instanceof Error ? error.message : error);
    throw httpError('项目创建失败，请检查目录权限后重试。', 500);
  }
}
