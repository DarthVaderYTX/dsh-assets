/**
 * Project deletion for the panel context menu.
 *
 * Deletion is destructive, so the Host enforces the same rules the UI offers:
 * only a real first-level project inside the projects root, with an explicit
 * `confirm: true` from the second confirmation step. Deleting the active
 * project also clears the agent-context pointer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { activeProjectFile, isInsideRoot } from './paths.js';

export class DeleteProjectError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'DeleteProjectError';
    this.status = status;
  }
}

export async function deleteProject({ root, dir, confirm }) {
  if (confirm !== true) throw new DeleteProjectError('删除项目需要二次确认。', 400);
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(String(dir ?? ''));
  if (!target) throw new DeleteProjectError('缺少项目目录。', 400);
  if (!isInsideRoot(resolvedRoot, target) || target === resolvedRoot) {
    throw new DeleteProjectError('只能删除项目根目录下的项目。', 400);
  }
  const relative = path.relative(resolvedRoot, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.includes(path.sep)) {
    throw new DeleteProjectError('只能删除项目根目录下的一级项目目录。', 400);
  }

  let stat;
  try {
    stat = await fs.promises.stat(target);
  } catch {
    throw new DeleteProjectError('项目目录不存在。', 404);
  }
  if (!stat.isDirectory()) throw new DeleteProjectError('目标不是项目目录。', 400);

  let project;
  try {
    project = JSON.parse(await fs.promises.readFile(path.join(target, 'project.json'), 'utf8'));
  } catch {
    throw new DeleteProjectError('目标不是 ai-creator 项目（缺少有效的 project.json）。', 400);
  }

  await fs.promises.rm(target, { recursive: true, force: false });

  // A deleted project must not stay as the agent's current project.
  try {
    const pointer = JSON.parse(await fs.promises.readFile(activeProjectFile(), 'utf8'));
    if (path.resolve(String(pointer.dir ?? '')) === target) {
      await fs.promises.rm(activeProjectFile(), { force: true });
    }
  } catch {
    /* no pointer, or already gone */
  }

  return {
    deleted: true,
    dir: target,
    name: typeof project.name === 'string' ? project.name : path.basename(target),
  };
}
