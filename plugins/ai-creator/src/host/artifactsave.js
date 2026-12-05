/**
 * Panel text editing: save edited text deliverables as a NEW artifact revision.
 *
 * The panel never rewrites an existing versioned file in place. Saving goes
 * through the same registration core as the CLI, with optimistic concurrency on
 * the version the editor was opened from.
 */
import fs from 'node:fs';
import {
  ArtifactError,
  TEXT_EXTENSIONS,
  loadRegistry,
  parseArtifactKey,
  registerArtifact,
} from '../../skills/ai-creator/scripts/lib/artifacts.mjs';

const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export class SaveTextError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SaveTextError';
    this.status = status;
  }
}

export function saveTextArtifact({ projectDir, artifact, text, mode, note, baseVersion, baseRevision }) {
  if (typeof text !== 'string') throw new SaveTextError('缺少要保存的文本内容。', 400);
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
    throw new SaveTextError('文本超过 2 MB，无法在面板中保存。', 413);
  }
  let parsed;
  let registry;
  try {
    parsed = parseArtifactKey(artifact);
    registry = loadRegistry(projectDir);
  } catch (error) {
    if (error instanceof ArtifactError) throw new SaveTextError(error.message, error.status ?? 400);
    throw error;
  }
  const { stage, name, key } = parsed;
  const project = registry.project;
  const existing = project.artifacts[key];
  if (!existing) {
    throw new SaveTextError('该产出还没有版本，无法编辑；先让 agent 创建初版。', 404);
  }
  const ext = (existing.ext || 'md').toLowerCase();
  if (!TEXT_EXTENSIONS.has(ext)) {
    throw new SaveTextError('只有文本类产出可以在面板中编辑。', 400);
  }
  if (existing.kind === 'manifest') {
    throw new SaveTextError('清单文件由脚本生成，不能在面板中编辑。', 400);
  }
  if (!['new', 'update'].includes(String(mode))) {
    throw new SaveTextError('保存方式只能是 update 或 new。', 400);
  }
  if (Number(baseVersion) !== Number(existing.version) || Number(baseRevision) !== Number(existing.revision)) {
    throw new SaveTextError('内容已在其他位置更新（当前版本已变化），请刷新后重试。', 409);
  }

  try {
    const result = registerArtifact({
      projectDir,
      stage,
      name,
      mode,
      ext,
      meta: {
        kind: existing.kind ?? 'generated',
        note: typeof note === 'string' ? note.trim() : '',
      },
      label: mode === 'update' ? '面板编辑' : '面板新版本',
      createContent(target) {
        fs.writeFileSync(target, text, 'utf8');
      },
    });
    return {
      artifact: key,
      file: result.file,
      version: result.version,
      revision: result.revision,
      updated: result.entry.updated,
    };
  } catch (error) {
    if (error instanceof ArtifactError) throw new SaveTextError(error.message, error.status === 409 ? 409 : 400);
    throw error;
  }
}
