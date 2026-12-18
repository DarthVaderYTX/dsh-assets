/**
 * Byte-range file streaming for asset media and generated files. Video seeking
 * and audio playback rely on `Accept-Ranges` / `206 Partial Content`.
 */
import { createReadStream, promises as fs } from 'node:fs';
import { pipeline } from 'node:stream';

/** Parse a single `bytes=` range. Returns null (ignore), `{invalid:true}`, or `{start,end}`. */
export function parseRange(range, total) {
  if (typeof range !== 'string') return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;
  if (match[1] === '' && match[2] === '') return { invalid: true };
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    if (total === 0) return { invalid: true };
    const start = Math.max(0, total - suffix);
    return { start, end: total - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === '' ? total - 1 : Number(match[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
    return { invalid: true };
  }
  return { start, end: Math.min(end, total - 1) };
}

function pipeToResponse(stream, res) {
  return new Promise((resolve) => {
    pipeline(stream, res, () => resolve());
  });
}

/**
 * Stream a file with Range support. `cacheControl` defaults to private 1h
 * (contract 5.3). HEAD is supported for completeness.
 */
export async function sendFileResponse(
  res,
  { filePath, mime, range, method = 'GET', cacheControl = 'private, max-age=3600' },
) {
  const stat = await fs.stat(filePath);
  res.setHeader('content-type', mime || 'application/octet-stream');
  res.setHeader('accept-ranges', 'bytes');
  res.setHeader('cache-control', cacheControl);
  res.setHeader('x-content-type-options', 'nosniff');
  if (method === 'HEAD') {
    res.statusCode = 200;
    res.setHeader('content-length', stat.size);
    res.end();
    return;
  }
  if (typeof range === 'string' && range.trim()) {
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
      await pipeToResponse(createReadStream(filePath, { start: parsed.start, end: parsed.end }), res);
      return;
    }
  }
  res.statusCode = 200;
  res.setHeader('content-length', stat.size);
  await pipeToResponse(createReadStream(filePath), res);
}
