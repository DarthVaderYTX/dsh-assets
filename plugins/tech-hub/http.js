/** HTTP helpers shared by the TechHub API routes. */
import path from 'node:path';

import { MAX_BODY_BYTES } from './constants.js';

export function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(body);
}

export function sendError(res, status, message, details) {
  sendJson(res, status, { error: { status, message, ...(details === undefined ? {} : { details }) } });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      // Drain what is left instead of destroying the socket so the caller can
      // still deliver a JSON error response (413); the connection closes after it.
      req.resume();
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        fail(Object.assign(new Error('Request body is too large.'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => fail(error));
    req.on('aborted', () => fail(Object.assign(new Error('Request aborted.'), { status: 400 })));
    req.on('close', () => {
      if (!settled && req.complete === false) {
        fail(Object.assign(new Error('Request aborted.'), { status: 400 }));
      }
    });
  });
}

export async function readJsonBody(req, limit = MAX_BODY_BYTES) {
  const buffer = await readBody(req, limit);
  if (buffer.length === 0) return {};
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 });
  }
}

export function readBinaryBody(req, limit) {
  return readBody(req, limit);
}

export function stripSkillFrontmatter(markdown) {
  const text = String(markdown || '');
  if (!text.startsWith('---')) return text;
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!match) return text;
  // Only treat it as frontmatter when the block looks like YAML metadata; a
  // leading `---` horizontal rule followed by prose is part of the document.
  if (!/^[A-Za-z0-9_-]+:\s/m.test(match[1])) return text;
  return text.slice(match[0].length);
}

const CONTENT_TYPES = {
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonl': 'application/x-ndjson; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'text/plain; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.sh': 'text/x-shellscript; charset=utf-8',
  '.ps1': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  // HTML/HTM are previewable as text, never served as active documents: the
  // endpoint shares the DSH web origin, so inline HTML would execute scripts.
  '.html': 'text/plain; charset=utf-8',
  '.htm': 'text/plain; charset=utf-8',
  '.svg': 'text/plain; charset=utf-8',
};

export function contentTypeForFile(fileName) {
  const extension = path.extname(fileName).toLowerCase();
  return CONTENT_TYPES[extension] || 'application/octet-stream';
}
