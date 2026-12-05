/**
 * Artifact registration core shared by `artifact.mjs` (CLI) and the panel's
 * text editor. Keeps the "never overwrite" and version rules in one place.
 */
import fs from 'node:fs';
import path from 'node:path';
import { STAGES } from './project.mjs';

export class ArtifactError extends Error {
  constructor(message, status = 400, code = 'EINVALID') {
    super(message);
    this.name = 'ArtifactError';
    this.status = status;
    this.code = code;
  }
}

export const ARTIFACT_NAME = /^[a-z0-9][a-z0-9-]*$/i;
export const TEXT_EXTENSIONS = new Set(['md', 'txt', 'srt', 'json', 'csv', 'yaml', 'yml']);
export const EXTENSION = /^[a-z0-9]{1,8}$/i;

export function parseArtifactKey(key) {
  const raw = String(key ?? '');
  if (!raw.includes('/')) throw new ArtifactError('产出键必须是 <阶段目录>/<名称>，例如 01-development/script');
  const [stage, name, ...rest] = raw.split('/');
  if (rest.length) throw new ArtifactError('产出键只能包含一个斜杠');
  if (!STAGES.includes(stage)) throw new ArtifactError(`未知阶段：${stage}`);
  if (!ARTIFACT_NAME.test(name)) throw new ArtifactError(`产出名只能是字母、数字和连字符：${name}`);
  return { stage, name, key: `${stage}/${name}` };
}

export function loadRegistry(projectDir) {
  const file = path.join(projectDir, 'project.json');
  if (!fs.existsSync(file)) throw new ArtifactError(`不是 ai-creator 项目（缺少 project.json）：${projectDir}`, 404);
  const project = JSON.parse(fs.readFileSync(file, 'utf8'));
  project.artifacts ??= {};
  return { file, project };
}

export function saveRegistry(file, project) {
  project.updated = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(project, null, 2));
}

export function stageDirectory(projectDir, stage) {
  const dir = path.join(projectDir, stage);
  if (!fs.existsSync(dir)) throw new ArtifactError(`阶段目录不存在：${stage}`, 400);
  return dir;
}

export function computeVersion(existing, mode) {
  if (!['new', 'update'].includes(mode)) throw new ArtifactError('--mode 只能是 new 或 update');
  if (mode === 'update' && !existing) throw new ArtifactError('还没有产出，不能 update；请用 --mode new');
  if (mode === 'new' && existing) return { version: existing.version + 1, revision: 1 };
  if (mode === 'update' && existing) return { version: existing.version, revision: existing.revision + 1 };
  return { version: 1, revision: 1 };
}

/**
 * Register one artifact revision.
 *
 * `createContent(targetPath, { version, revision })` must create the file at
 * `targetPath`; it runs only after the "no overwrite" check.
 *
 * @returns {{key: string, entry: object, file: string, absolute: string, version: number, revision: number}}
 */
export function registerArtifact({ projectDir, stage, name, mode, ext, createContent, meta = {}, label, now = new Date().toISOString() }) {
  const key = `${stage}/${name}`;
  if (!EXTENSION.test(String(ext))) throw new ArtifactError(`扩展名只能是 1–8 位字母数字：${ext}`);
  const { file, project } = loadRegistry(projectDir);
  const stageDir = stageDirectory(projectDir, stage);
  const existing = project.artifacts[key];
  const { version, revision } = computeVersion(existing, mode);
  const target = path.join(stageDir, `${name}.v${version}.r${revision}.${ext}`);
  if (fs.existsSync(target)) throw new ArtifactError(`目标文件已存在，拒绝覆盖：${target}`, 409);

  createContent(target, { version, revision });

  const note = typeof meta.note === 'string' ? meta.note : '';
  const entry = existing ? { ...existing } : { history: [] };
  entry.version = version;
  entry.revision = revision;
  entry.file = path.relative(projectDir, target).split(path.sep).join('/');
  entry.ext = ext;
  entry.updated = now;
  entry.kind = meta.kind ?? existing?.kind ?? 'generated';
  if (meta.origin !== undefined) entry.origin = meta.origin;
  if (meta.collection !== undefined) entry.collection = meta.collection;
  if (meta.count !== undefined) entry.count = meta.count;
  entry.history = [...(entry.history ?? []), { file: entry.file, note, at: now }];
  project.artifacts[key] = entry;
  project.history = [...(project.history ?? []), { action: mode, artifact: key, file: entry.file, note, at: now }];
  saveRegistry(file, project);

  const changelog = path.join(projectDir, 'CHANGELOG.md');
  const kindLabel = label ?? (mode === 'update' ? '更新' : '新版本');
  fs.appendFileSync(changelog, `- ${now} ${kindLabel} ${key} → ${entry.file}${note ? `（${note}）` : ''}\n`);

  return {
    key,
    entry,
    file: entry.file,
    absolute: target,
    version,
    revision,
  };
}
