/**
 * Project-file access for the read-only panel: active-project pointer, path
 * containment for previews, and response streaming with byte ranges.
 */
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { activeProjectFile, isInsideRoot } from './paths.js';

export const TEXT_PREVIEW_EXTENSIONS = new Set(['md', 'txt', 'srt', 'json', 'csv', 'yaml', 'yml']);

export const FILE_MIME = new Map([
  ['md', 'text/plain; charset=utf-8'],
  ['txt', 'text/plain; charset=utf-8'],
  ['srt', 'text/plain; charset=utf-8'],
  ['json', 'application/json; charset=utf-8'],
  ['csv', 'text/csv; charset=utf-8'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['gif', 'image/gif'],
  ['mp4', 'video/mp4'],
  ['mov', 'video/quicktime'],
  ['webm', 'video/webm'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['m4a', 'audio/mp4'],
  ['ogg', 'audio/ogg'],
  ['svg', 'image/svg+xml'],
  ['pdf', 'application/pdf'],
]);

export async function readActiveProject() {
  try {
    const raw = JSON.parse(await fs.readFile(activeProjectFile(), 'utf8'));
    if (typeof raw.dir !== 'string' || !raw.dir) return null;
    const dir = path.resolve(raw.dir);
    try {
      await fs.stat(path.join(dir, 'project.json'));
      return { dir, name: typeof raw.name === 'string' ? raw.name : path.basename(dir), updated: raw.updated ?? '' };
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

export async function writeActiveProject(dir, name) {
  const target = activeProjectFile();
  await fs.mkdir(path.dirname(target), { recursive: true });
  const payload = { dir, name, updated: new Date().toISOString() };
  const staging = `${target}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(staging, JSON.stringify(payload, null, 2));
  await fs.rename(staging, target);
  return payload;
}

/** Resolve one path inside a validated project for preview/read routes. */
export function projectFilePath(projectDir, relativePath) {
  const raw = typeof relativePath === 'string' ? relativePath.trim() : '';
  if (!raw || raw.includes('\u0000')) throw Object.assign(new Error('缺少文件路径。'), { status: 400 });
  const root = path.resolve(projectDir);
  const target = path.resolve(root, raw);
  if (!isInsideRoot(root, target) || target === root) {
    throw Object.assign(new Error('文件必须位于项目目录之内。'), { status: 400 });
  }
  return { root, target, relative: path.relative(root, target).split(path.sep).join('/') };
}

function parseRange(range, total) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;
  const start = match[1] === '' ? Math.max(0, total - Number(match[2])) : Number(match[1]);
  const end = match[1] !== '' && match[2] !== '' ? Number(match[2]) : total - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
    return { invalid: true };
  }
  return { start, end: Math.min(end, total - 1) };
}

/** Stream a project file with byte-range support (video/audio seeking). */
export async function sendFileStream(res, filePath, mime, range, method = 'GET') {
  const stat = await fs.stat(filePath);
  res.setHeader('content-type', mime);
  res.setHeader('accept-ranges', 'bytes');
  res.setHeader('cache-control', 'private, max-age=60');
  res.setHeader('x-content-type-options', 'nosniff');
  if (method === 'HEAD') {
    res.statusCode = 200;
    res.setHeader('content-length', stat.size);
    res.end();
    return;
  }
  if (typeof range === 'string') {
    const parsed = parseRange(range, stat.size);
    if (parsed && parsed.invalid) {
      res.statusCode = 416;
      res.setHeader('content-range', `bytes */${stat.size}`);
      res.end();
      return;
    }
    if (parsed) {
      res.statusCode = 206;
      res.setHeader('content-range', `bytes ${parsed.start}-${parsed.end}/${stat.size}`);
      res.setHeader('content-length', parsed.end - parsed.start + 1);
      pipeline(createReadStream(filePath, { start: parsed.start, end: parsed.end }), res, () => {});
      return;
    }
  }
  res.statusCode = 200;
  res.setHeader('content-length', stat.size);
  pipeline(createReadStream(filePath), res, () => {});
}
