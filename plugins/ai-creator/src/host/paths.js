/**
 * Path anchors for the ai-creator plugin.
 *
 * The skill ships inside this package, so every runtime path derives from the
 * plugin directory instead of a machine-specific absolute path.
 */
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  dshHome as sharedDshHome,
  effectiveProjectsRoot,
  readSettings,
} from '../../skills/ai-creator/scripts/lib/settings.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)); // <plugin>/src/host

export const PLUGIN_ROOT = path.resolve(here, '..', '..');
export const SKILL_DIRECTORY = path.join(PLUGIN_ROOT, 'skills', 'ai-creator');
export const SCRIPTS_DIRECTORY = path.join(SKILL_DIRECTORY, 'scripts');
export const DATA_DIRECTORY = path.join(SKILL_DIRECTORY, 'data', 'images');
export const SKILL_FILE = path.join(SKILL_DIRECTORY, 'SKILL.md');

export function dshHome() {
  return sharedDshHome();
}

/** Studio projects live outside the plugin so the package stays read-only. */
export function projectsRoot() {
  return effectiveProjectsRoot(readSettings().settings);
}

/** Thumbnail cache for the reference browser. */
export function cacheDirectory() {
  return path.join(dshHome(), 'ai-creator', 'thumbs');
}

/** The panel's "current project" pointer, read by the skill's context.mjs. */
export function activeProjectFile() {
  return path.join(dshHome(), 'ai-creator', 'active-project.json');
}

/** True when `candidate` is `root` itself or a descendant of it. */
export function isInsideRoot(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  if (relative === '') return true;
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Restrict a user-supplied relative path to an existing directory tree. */
export function resolveWithin(root, relativePath) {
  const target = path.resolve(root, relativePath);
  if (!isInsideRoot(root, target) || path.resolve(root) === target) return null;
  return target;
}
