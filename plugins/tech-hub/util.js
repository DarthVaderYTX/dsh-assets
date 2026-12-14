/** Pure helpers shared by the TechHub host half. */
import path from 'node:path';

import { MAX_LOG_CHARS } from './constants.js';

export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function text(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

export function stringArray(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

export function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** A flag that defaults to `true`; tolerates the string/number spellings APIs sometimes send. */
export function flag(value, fallback = true) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  }
  return Boolean(value);
}

/** True when `target` is `root` itself or a path below it (both should be resolved). */
export function isPathInside(root, target) {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

/** Validate a submitted file path and return it as a relative OS path, or '' when invalid. */
export function safeAssetRelativePath(raw) {
  const normalized = String(raw || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized === '' || normalized.length > 300) return '';
  const parts = normalized.split('/').filter((part) => part !== '');
  if (parts.length === 0) return '';
  if (parts.some((part) => part === '.' || part === '..' || part.includes(':'))) return '';
  return parts.join(path.sep);
}

export function truncateLog(value) {
  return value.length > MAX_LOG_CHARS ? value.slice(-MAX_LOG_CHARS) : value;
}

export function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Single-pass token replacement; `pattern(alternatives)` returns the full regex source. */
function replaceTokens(value, pattern, lookup, convert) {
  if (typeof value !== 'string' || value === '') return value;
  if (lookup.size === 0) return value;
  const alternatives = [...lookup.keys()]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp)
    .join('|');
  const regex = new RegExp(pattern(alternatives), 'g');
  return value.replace(regex, (match, key) => (lookup.has(key) ? convert(lookup.get(key)) : match));
}

/** Fill `{{KEY}}` template global parameters. Unknown keys survive untouched. */
export function applyParameters(value, parameters) {
  const lookup = new Map(
    (Array.isArray(parameters) ? parameters : []).map((parameter) => [parameter.key, parameter.value]),
  );
  return replaceTokens(value, (alternatives) => `\\{\\{\\s*(${alternatives})\\s*\\}\\}`, lookup, (entry) => entry);
}

/** Legacy `{{key}}` input references (kept for task snapshots created before bindings). */
export function applyInputReferences(value, references) {
  const lookup = new Map(Object.entries(references || {}));
  return replaceTokens(
    value,
    (alternatives) => `\\{\\{\\s*(${alternatives})\\s*\\}\\}`,
    lookup,
    (filePath) => String(filePath).replace(/\\/g, '/'),
  );
}

/** Replace `@@name@@` with the stage's resolved input/parameter/output values. */
export function applyStageValues(value, values) {
  const lookup = new Map(Object.entries(values || {}));
  return replaceTokens(
    value,
    (alternatives) => `@@\\s*(${alternatives})\\s*@@`,
    lookup,
    (entry) => String(entry).replace(/\\/g, '/'),
  );
}
