import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export const name = 'dsh-mobile-gateway';
export const inject = ['sessionQuery'];

const PLUGIN_NAME = 'dsh-mobile-gateway';
const PLUGIN_VERSION = '0.4.9';
const DEFAULT_PORT = 41999;
const MAX_BODY_BYTES = 64 * 1024;
const PAIRING_CODE_TTL_MS = 30 * 60 * 1000;
const PAIR_FAILURE_WINDOW_MS = 10 * 60 * 1000;
const PAIR_MAX_IP_FAILURES = 5;
const PAIR_MAX_GLOBAL_FAILURES = 30;
const SSE_KEEPALIVE_MS = 15 * 1000;
const SSE_FIRST_PAYLOAD_BYTES = 4096;
const MAX_MESSAGE_CHARS = 20000;
const MAX_REASONING_CHARS = 2000;
const MAX_STEPS = 30;
const MAX_STEP_ARGS = 300;
const MAX_STEP_RESULT = 400;
const MAX_TOOL_IMAGES = 6;
const MAX_SNAPSHOT_SESSIONS = 500;
const SEND_TIMEOUT_MS = 60 * 1000;
const LAST_REPLY_STALE_MS = 10 * 60 * 1000;
const LAST_REPLY_REFRESH_INTERVAL_MS = 60 * 1000;
const TITLE_CACHE_TTL_MS = 60 * 1000;
const RUNNING_SCAN_EVENTS = 400;
const TRANSCRIBE_TIMEOUT_MS = 120 * 1000;

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function resolveConfig(config = {}) {
  const host = typeof config.host === 'string' && config.host.trim() ? config.host.trim() : '0.0.0.0';
  const port = clamp(config.port, 0, 65535, DEFAULT_PORT);
  return {
    host,
    port,
    enabled: config.enabled !== false,
    allowSend: config.allowSend !== false,
    allowRename: config.allowRename !== false,
    allowTranscribe: config.allowTranscribe !== false,
    streamPollMs: clamp(config.streamPollMs, 200, 30000, 1000),
    transcribeMaxBytes: clamp(config.transcribeMaxBytes, 4096, Number.MAX_SAFE_INTEGER, 4 * 1024 * 1024),
    transcribeMaxSeconds: clamp(config.transcribeMaxSeconds, 1, 3600, 60),
  };
}

function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

function stateDir() {
  return path.join(dshHome(), 'storages', 'mobile-gateway');
}

function tokensPath() {
  return path.join(stateDir(), 'tokens.json');
}

function pairingPath() {
  return path.join(stateDir(), 'pairing.json');
}

function lastReplyPath() {
  return path.join(stateDir(), 'last-reply.json');
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`);
  try {
    fs.renameSync(temporary, file);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // Best effort cleanup; the original error is more important.
    }
    throw error;
  }
}

function softService(ctx, name) {
  try {
    const value = ctx.get(name);
    if (value) return value;
  } catch {
    // Optional services are absent in reduced Host compositions.
  }
  try {
    return ctx[name];
  } catch {
    return undefined;
  }
}

function warn(ctx, message, error) {
  try {
    if (ctx.logger && typeof ctx.logger.warn === 'function') {
      ctx.logger.warn(`[${PLUGIN_NAME}] ${message}`, error);
    } else {
      console.warn(`[${PLUGIN_NAME}] ${message}`, error || '');
    }
  } catch {
    // Logging must never take down the gateway or the Host.
  }
}

function clientAddress(request) {
  const cf = request.headers['cf-connecting-ip'];
  if (typeof cf === 'string' && cf.trim()) return cf.trim();
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = forwarded.split(',')[0].trim();
    if (first) return first;
  }
  const address = request.socket && request.socket.remoteAddress ? request.socket.remoteAddress : '';
  return address.replace(/^::ffff:/, '');
}

function sendJson(response, status, payload) {
  if (response.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
  });
  response.end(body);
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'payload-too-large', '请求体过大。');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseJson(buffer) {
  try {
    const value = JSON.parse(buffer.toString('utf8') || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    throw new HttpError(400, 'invalid-json', '请求体不是合法 JSON。');
  }
}

function textOfBlocks(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const texts = [];
  for (const part of content) {
    if (part && part.type === 'text' && typeof part.text === 'string') texts.push(part.text);
  }
  return texts.join('');
}

function partsOf(message) {
  if (!message) return [];
  if (Array.isArray(message.content)) return message.content;
  if (typeof message.content === 'string') return [{ type: 'text', text: message.content }];
  return [];
}

function textOfParts(parts) {
  return parts
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

function reasoningOfParts(parts) {
  return parts
    .filter((part) => part && part.type === 'reasoning' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n');
}

function imagesOfParts(parts, seen) {
  const images = [];
  for (const part of parts) {
    if (!part || part.type !== 'image' || !part.attachment) continue;
    const attachment = part.attachment;
    if (!attachment.attachmentId) continue;
    const id = String(attachment.attachmentId);
    if (seen && seen.has(id)) continue;
    if (seen) seen.add(id);
    images.push({
      attachmentId: id,
      mediaType: attachment.mediaType || 'image/png',
      width: Number.isFinite(attachment.width) ? attachment.width : null,
      height: Number.isFinite(attachment.height) ? attachment.height : null,
      bytes: Number.isFinite(attachment.bytes) ? attachment.bytes : null,
    });
  }
  return images;
}

function toolCallsOfParts(parts) {
  const calls = [];
  for (const part of parts) {
    if (!part || part.type !== 'tool-call') continue;
    calls.push({
      callId: part.id ? String(part.id) : '',
      name: typeof part.name === 'string' && part.name ? part.name : '工具',
      arguments: typeof part.arguments === 'string' ? part.arguments : '',
    });
  }
  return calls;
}

function truncateText(text, limit) {
  if (text.length <= limit) return { text, truncated: false };
  return {
    text: `${text.slice(0, limit)}…（本条过长，已截断）`,
    truncated: true,
  };
}

function toolCallsSummary(steps) {
  const counts = new Map();
  for (const step of steps) {
    const key = step.name || '工具';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].map(([toolName, count]) => ({ name: toolName, count }));
}

function addStep(pending, info) {
  const callId = info.callId || '';
  if (callId) {
    const existing = pending.steps.find((step) => step.callId === callId);
    if (existing) {
      if (existing.name === '工具' && info.name) existing.name = info.name;
      if (!existing.args && info.args) existing.args = info.args;
      if (info.startedAt != null && existing.startedAt == null) existing.startedAt = info.startedAt;
      return existing;
    }
  }
  const step = {
    name: info.name || '工具',
    args: info.args || '',
    callId,
    status: 'running',
    startedAt: info.startedAt ?? null,
    ms: null,
    result: '',
  };
  pending.steps.push(step);
  return step;
}

function textOfMessageContent(message) {
  return textOfParts(partsOf(message));
}

function imagesOfMessage(message, seen) {
  return imagesOfParts(partsOf(message), seen);
}

function normalizePath(value) {
  if (typeof value !== 'string' || !value) return '';
  return value.replace(/\\/g, '/').replace(/\/+$/, '');
}

function pathKey(value) {
  return normalizePath(value).toLowerCase();
}

function archivedIdsOf(registry) {
  try {
    const value = registry && registry.archivedSessionIds;
    if (Array.isArray(value)) return value.map(String);
    if (value && typeof value[Symbol.iterator] === 'function') return [...value].map(String);
  } catch {
    // Archived sets are optional when the registry is not ready.
  }
  return [];
}

function lastAssistantTime(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].type === 'assistant/message') return events[index].time;
  }
  return null;
}

function runningOf(events) {
  const start = Math.max(0, events.length - RUNNING_SCAN_EVENTS);
  for (let index = events.length - 1; index >= start; index -= 1) {
    if (events[index].type === 'turn/end') return false;
    if (events[index].type === 'turn/start') return true;
  }
  const last = events[events.length - 1];
  if (!last) return false;
  return [
    'step/start',
    'step/end',
    'assistant/message',
    'assistant/attempt',
    'tool/call',
    'tool/result',
  ].includes(last.type);
}

function projectEvents(events, options = {}) {
  const details = options.details === true || options.reasoning === true;
  const messages = [];
  let pending = null;

  function flush() {
    if (!pending) return;
    const rawText = pending.texts.join('\n').trim();
    const truncated = truncateText(rawText, MAX_MESSAGE_CHARS);
    const hasBody = truncated.text || pending.steps.length > 0 || pending.images.length > 0;
    if (hasBody) {
      const message = {
        seq: pending.seq,
        seqTo: pending.seqTo,
        time: pending.time,
        role: 'assistant',
        text: truncated.text,
        images: pending.images,
      };
      if (pending.steps.length > 0) message.toolCalls = toolCallsSummary(pending.steps);
      if (truncated.truncated) message.truncated = true;
      if (details) {
        const reasoning = pending.reasoning.join('\n').trim();
        if (reasoning) message.reasoning = reasoning.slice(0, MAX_REASONING_CHARS);
        if (pending.steps.length > 0) {
          message.steps = pending.steps.slice(-MAX_STEPS).map((step) => ({
            name: step.name,
            args: (step.args || '').slice(0, MAX_STEP_ARGS),
            status: step.status,
            ms: step.ms,
            result: (step.result || '').slice(0, MAX_STEP_RESULT),
          }));
        }
      }
      messages.push(message);
    }
    pending = null;
  }

  function ensurePending(turn, event) {
    if (!pending) {
      pending = {
        turn,
        seq: event.seq,
        seqTo: event.seq,
        time: event.time,
        texts: [],
        reasoning: [],
        steps: [],
        images: [],
        toolImageIds: new Set(),
        imageIds: new Set(),
      };
    } else if (pending.turn !== turn) {
      flush();
      pending = {
        turn,
        seq: event.seq,
        seqTo: event.seq,
        time: event.time,
        texts: [],
        reasoning: [],
        steps: [],
        images: [],
        toolImageIds: new Set(),
        imageIds: new Set(),
      };
    } else if (event.seq > pending.seqTo) {
      pending.seqTo = event.seq;
    }
    return pending;
  }

  for (const event of events) {
    if (!event || typeof event.type !== 'string') continue;
    const data = event.data || {};
    if (event.type === 'user/message') {
      flush();
      const sourceKind = data.source && typeof data.source.kind === 'string' ? data.source.kind : undefined;
      if (sourceKind && sourceKind !== 'user' && sourceKind !== 'user-approval') continue;
      const parts = partsOf(data);
      const text = textOfParts(parts);
      const images = imagesOfParts(parts, new Set());
      if (!text && images.length === 0) continue;
      messages.push({
        seq: event.seq,
        seqTo: event.seq,
        time: event.time,
        role: 'user',
        text,
        images,
      });
      continue;
    }
    if (event.type === 'assistant/message') {
      const turn = data.turn ?? null;
      const current = ensurePending(turn, event);
      const message = data.message || {};
      const parts = partsOf(message);
      const text = textOfParts(parts).trim();
      if (text) current.texts.push(text);
      const reasoning = reasoningOfParts(parts).trim();
      if (reasoning) current.reasoning.push(reasoning);
      for (const call of toolCallsOfParts(parts)) {
        addStep(current, {
          callId: call.callId,
          name: call.name,
          args: call.arguments,
          startedAt: event.time,
        });
      }
      for (const image of imagesOfParts(parts, current.imageIds)) current.images.push(image);
      continue;
    }
    if (event.type === 'tool/call') {
      const current = ensurePending(data.turn ?? null, event);
      addStep(current, {
        callId: data.callId ? String(data.callId) : '',
        name: data.name,
        args: typeof data.arguments === 'string' ? data.arguments : '',
        startedAt: event.time,
      });
      continue;
    }
    if (event.type === 'tool/result') {
      const message = data.message || {};
      const callId = message.toolCallId ? String(message.toolCallId) : '';
      const current = pending;
      if (!current) continue;
      const step = callId
        ? current.steps.find((item) => item.callId === callId)
        : undefined;
      if (step) {
        step.status = message.isError === true || data.error ? 'error' : 'done';
        step.result = textOfMessageContent(message);
        if (step.startedAt != null) step.ms = Math.max(0, event.time - step.startedAt);
      }
      for (const image of imagesOfParts(partsOf(message), current.toolImageIds)) {
        if (current.toolImageIds.size > MAX_TOOL_IMAGES) break;
        current.imageIds.add(image.attachmentId);
        current.images.push(image);
      }
      if (event.seq > current.seqTo) current.seqTo = event.seq;
      continue;
    }
    if (event.type === 'turn/end') {
      if (pending && event.seq > pending.seqTo) pending.seqTo = event.seq;
      flush();
    }
  }
  flush();
  return messages;
}

function mapQueueItem(item) {
  return {
    id: String(item.id ?? ''),
    text: textOfBlocks(item.content),
    mode: item.placement === 'steering' ? 'steer' : 'queue',
  };
}

function queueSignature(queued) {
  try {
    return sha256(JSON.stringify(queued || [])).slice(0, 16);
  } catch {
    return '';
  }
}

function inspectWave(buffer) {
  if (buffer.length < 44) throw new Error('wave-too-short');
  if (buffer.toString('ascii', 0, 4) !== 'RIFF') throw new Error('wave-riff');
  if (buffer.toString('ascii', 8, 12) !== 'WAVE') throw new Error('wave-format');
  if (buffer.toString('ascii', 12, 16) !== 'fmt ') throw new Error('wave-fmt-missing');
  const fmtLength = buffer.readUInt32LE(16);
  if (fmtLength !== 16) throw new Error('wave-fmt-length');
  const audioFormat = buffer.readUInt16LE(20);
  const channels = buffer.readUInt16LE(22);
  const sampleRate = buffer.readUInt32LE(24);
  const byteRate = buffer.readUInt32LE(28);
  const blockAlign = buffer.readUInt16LE(32);
  const bitsPerSample = buffer.readUInt16LE(34);
  if (audioFormat !== 1) throw new Error('wave-not-pcm');
  if (channels !== 1) throw new Error('wave-not-mono');
  if (sampleRate !== 16000) throw new Error('wave-sample-rate');
  if (bitsPerSample !== 16) throw new Error('wave-bit-depth');
  if (blockAlign !== 2 || byteRate !== 32000) throw new Error('wave-align');
  if (buffer.toString('ascii', 36, 40) !== 'data') throw new Error('wave-data-missing');
  const dataBytes = buffer.readUInt32LE(40);
  if (dataBytes === 0 || 44 + dataBytes > buffer.length) throw new Error('wave-data-size');
  if (dataBytes % 2 !== 0) throw new Error('wave-data-odd');
  return {
    dataOffset: 44,
    dataBytes,
    durationSeconds: dataBytes / 32000,
  };
}

function normalizeBase64(value) {
  let text = String(value || '').trim();
  const comma = text.indexOf(',');
  if (text.startsWith('data:') && comma >= 0) text = text.slice(comma + 1);
  return text;
}

function statusForError(error) {
  const code = String(error && (error.code || error.name) || '');
  const message = String(error && error.message || '操作失败。');
  if (/not-found|not_found|no-such-session/i.test(code)) return { status: 404, code: code || 'not-found', message };
  if (/agent-busy|model-unavailable|conflict|active|running/i.test(code) || /WorkspaceActiveSession/.test(String(error && error.name))) {
    return { status: 409, code: code || 'conflict', message };
  }
  if (/bad-request/i.test(code)) return { status: 400, code, message };
  return { status: 502, code: code || 'gateway-error', message };
}

function findImageRefIn(value, attachmentId, depth = 0) {
  if (!value || depth > 12) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findImageRefIn(item, attachmentId, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value !== 'object') return null;
  if (value.type === 'image' && value.attachment && String(value.attachment.attachmentId) === attachmentId) {
    return value.attachment;
  }
  if (value.attachment && String(value.attachment.attachmentId) === attachmentId && value.attachment.mediaType) {
    return value.attachment;
  }
  for (const key of Object.keys(value)) {
    const found = findImageRefIn(value[key], attachmentId, depth + 1);
    if (found) return found;
  }
  return null;
}

function newPairingCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function apply(ctx, config = {}) {
  const settings = resolveConfig(config);
  if (!settings.enabled) return;
  ctx.effect(() => {
    const gateway = createGateway(ctx, settings);
    gateway.start().catch((error) => {
      warn(ctx, 'gateway failed to start', error);
    });
    return () => {
      gateway.stop().catch((error) => {
        warn(ctx, 'gateway failed to stop cleanly', error);
      });
    };
  }, 'mobile-gateway.server');
}

function createGateway(ctx, settings) {
  let server = null;
  let stopping = false;
  let tokens = readJson(tokensPath(), []);
  if (!Array.isArray(tokens)) tokens = [];
  tokens = tokens.filter((token) => token && typeof token.hash === 'string');

  let pairing = readJson(pairingPath(), null);
  let pairingTimer = null;
  let lastReplySaveTimer = null;
  let tokenSaveTimer = null;
  let lastReplyRefreshAt = 0;
  let lastReplyDirty = false;

  const titleCache = new Map();
  const lastReplyCache = new Map();
  const lastReplyFile = readJson(lastReplyPath(), {});
  if (lastReplyFile && typeof lastReplyFile === 'object') {
    for (const [id, entry] of Object.entries(lastReplyFile)) {
      if (entry && typeof entry === 'object') {
        lastReplyCache.set(id, {
          time: Number.isFinite(entry.time) ? entry.time : null,
          at: Number.isFinite(entry.at) ? entry.at : 0,
        });
      }
    }
  }

  const pairFailures = { global: [], byIp: new Map() };
  const sseConnections = new Set();

  function persistTokens() {
    try {
      writeJsonAtomic(tokensPath(), tokens);
    } catch (error) {
      warn(ctx, 'could not persist pairing tokens', error);
    }
  }

  function scheduleTokenSave() {
    if (tokenSaveTimer) return;
    tokenSaveTimer = setTimeout(() => {
      tokenSaveTimer = null;
      persistTokens();
    }, 2000);
    tokenSaveTimer.unref?.();
  }

  function persistLastReplies() {
    if (!lastReplyDirty) return;
    lastReplyDirty = false;
    try {
      const object = {};
      for (const [id, entry] of lastReplyCache) object[id] = entry;
      writeJsonAtomic(lastReplyPath(), object);
    } catch (error) {
      warn(ctx, 'could not persist last-reply cache', error);
    }
  }

  function scheduleLastReplySave() {
    lastReplyDirty = true;
    if (lastReplySaveTimer) return;
    lastReplySaveTimer = setTimeout(() => {
      lastReplySaveTimer = null;
      persistLastReplies();
    }, 5000);
    lastReplySaveTimer.unref?.();
  }

  function pairingIsValid(value) {
    return Boolean(
      value
      && typeof value.code === 'string'
      && /^\d{6}$/.test(value.code)
      && Number.isFinite(value.expiresAt)
      && value.expiresAt > Date.now(),
    );
  }

  function schedulePairingRotation() {
    if (pairingTimer) clearTimeout(pairingTimer);
    pairingTimer = null;
    if (!pairing) return;
    const delay = Math.max(1000, pairing.expiresAt - Date.now());
    pairingTimer = setTimeout(() => {
      pairingTimer = null;
      try {
        rotatePairing();
      } catch (error) {
        warn(ctx, 'could not rotate the pairing code', error);
      }
    }, delay);
    pairingTimer.unref?.();
  }

  function rotatePairing() {
    const now = Date.now();
    pairing = {
      code: newPairingCode(),
      createdAt: now,
      expiresAt: now + PAIRING_CODE_TTL_MS,
    };
    writeJsonAtomic(pairingPath(), pairing);
    schedulePairingRotation();
    return pairing;
  }

  function ensurePairing() {
    if (!pairingIsValid(pairing)) rotatePairing();
    else schedulePairingRotation();
  }

  function prunePairFailures() {
    const now = Date.now();
    pairFailures.global = pairFailures.global.filter((time) => now - time < PAIR_FAILURE_WINDOW_MS);
    for (const [ip, times] of pairFailures.byIp) {
      const kept = times.filter((time) => now - time < PAIR_FAILURE_WINDOW_MS);
      if (kept.length) pairFailures.byIp.set(ip, kept);
      else pairFailures.byIp.delete(ip);
    }
  }

  function pairRateLimited(ip) {
    prunePairFailures();
    const perIp = pairFailures.byIp.get(ip) || [];
    return perIp.length >= PAIR_MAX_IP_FAILURES || pairFailures.global.length >= PAIR_MAX_GLOBAL_FAILURES;
  }

  function recordPairFailure(ip) {
    prunePairFailures();
    const now = Date.now();
    pairFailures.global.push(now);
    const list = pairFailures.byIp.get(ip) || [];
    list.push(now);
    pairFailures.byIp.set(ip, list);
  }

  function clearPairFailures(ip) {
    pairFailures.byIp.delete(ip);
  }

  function authorize(request) {
    const header = request.headers.authorization;
    if (typeof header !== 'string') return null;
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) return null;
    const candidate = Buffer.from(sha256(match[1].trim()), 'hex');
    for (const token of tokens) {
      const stored = Buffer.from(token.hash, 'hex');
      if (stored.length !== candidate.length) continue;
      if (!timingSafeEqual(stored, candidate)) continue;
      const now = Date.now();
      if (!token.lastSeenAt || now - token.lastSeenAt > 60 * 1000) {
        token.lastSeenAt = now;
        scheduleTokenSave();
      }
      return token;
    }
    return null;
  }

  async function titlesFor(ids) {
    const unique = [...new Set(ids.map(String))];
    const now = Date.now();
    const stale = unique.filter((id) => {
      const entry = titleCache.get(id);
      return !entry || now - entry.at > TITLE_CACHE_TTL_MS;
    });
    if (stale.length) {
      try {
        const results = await ctx.sessionQuery.readTitleSnapshots(stale, AbortSignal.timeout(10000));
        for (const result of results || []) {
          if (result.status === 'fulfilled') {
            const title = result.value && result.value.title && result.value.title.title;
            titleCache.set(String(result.sessionId), {
              title: typeof title === 'string' ? title : null,
              at: now,
            });
          } else {
            titleCache.set(String(result.sessionId), { title: null, at: now });
          }
        }
      } catch {
        for (const id of stale) {
          if (!titleCache.has(id)) titleCache.set(id, { title: null, at: now });
        }
      }
    }
    return (id) => {
      const entry = titleCache.get(String(id));
      return entry ? entry.title : null;
    };
  }

  async function refreshLastReplies(ids) {
    const now = Date.now();
    if (now - lastReplyRefreshAt < LAST_REPLY_REFRESH_INTERVAL_MS) return;
    lastReplyRefreshAt = now;
    const unique = [...new Set(ids.map(String))];
    const stale = unique.filter((id) => {
      const entry = lastReplyCache.get(id);
      return !entry || now - entry.at > LAST_REPLY_STALE_MS;
    });
    if (!stale.length) return;
    const batch = stale.slice(0, 30);
    const liveSessions = softService(ctx, 'sessions');
    for (let index = 0; index < batch.length; index += 1) {
      const id = batch[index];
      let time = null;
      try {
        const live = liveSessions && typeof liveSessions.get === 'function' ? liveSessions.get(id) : undefined;
        const events = live && typeof live.snapshotEvents === 'function'
          ? live.snapshotEvents()
          : (await ctx.sessionQuery.readSession(id)).events;
        time = lastAssistantTime(events);
      } catch {
        time = null;
      }
      lastReplyCache.set(id, { time, at: Date.now() });
      if ((index + 1) % 5 === 0) await sleep(30);
    }
    scheduleLastReplySave();
  }

  async function listBaseSessions() {
    let records = [];
    try {
      records = await ctx.sessionQuery.listSessions();
    } catch {
      records = [];
    }
    const recordsById = new Map();
    for (const record of records || []) {
      if (record && record.header) recordsById.set(String(record.header.id), record);
    }
    const controller = softService(ctx, 'sessionController');
    let items = [];
    if (controller && typeof controller.list === 'function') {
      try {
        const value = await controller.list({}, AbortSignal.timeout(15000));
        items = value && Array.isArray(value.items) ? value.items : [];
      } catch {
        items = [];
      }
    }
    if (items.length === 0) {
      items = (records || []).map((record) => ({
        sessionId: String(record.header.id),
        updatedAt: record.header.createdAt,
        running: false,
        blank: false,
        parentSessionId: record.header.parentSession,
        origin: record.header.origin,
        cwd: record.header.cwd,
        agentAvailable: record.live === true,
      }));
    }
    const sessionsService = softService(ctx, 'sessions');
    const result = [];
    for (const item of items) {
      if (!item || item.sessionId == null) continue;
      const id = String(item.sessionId);
      const record = recordsById.get(id);
      const header = record ? record.header : null;
      if (item.origin === 'subagent' || (header && header.origin === 'subagent')) continue;
      if (header && Number(header.delegationDepth || 0) > 0) continue;
      let live = item.agentAvailable === true || (record && record.live === true);
      if (!live && sessionsService && typeof sessionsService.get === 'function') {
        try {
          live = Boolean(sessionsService.get(id));
        } catch {
          live = false;
        }
      }
      let lastSeq = null;
      if (live && sessionsService && typeof sessionsService.get === 'function') {
        try {
          const liveSession = sessionsService.get(id);
          if (liveSession && typeof liveSession.seq === 'number') lastSeq = liveSession.seq - 1;
        } catch {
          lastSeq = null;
        }
      }
      result.push({
        id,
        cwd: item.cwd ?? (header ? header.cwd : null) ?? null,
        createdAt: header ? header.createdAt ?? null : null,
        updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : (header ? header.createdAt : 0) || 0,
        running: item.running === true,
        live: live === true,
        lastSeq,
      });
    }
    result.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
    return result;
  }

  function summaryOf(base, title, lastReplyAt) {
    return {
      id: base.id,
      title: title ?? null,
      cwd: base.cwd ?? null,
      createdAt: base.createdAt ?? null,
      live: base.live === true,
      running: base.running === true,
      lastSeq: base.lastSeq ?? null,
      lastActivityAt: base.updatedAt ?? null,
      lastReplyAt: lastReplyAt ?? null,
    };
  }

  async function groupedSnapshot() {
    const bases = await listBaseSessions();
    const registry = softService(ctx, 'workspaceRegistry');
    let archived = [];
    let workspacesRaw = [];
    try {
      archived = archivedIdsOf(registry);
    } catch {
      archived = [];
    }
    try {
      if (registry && typeof registry.list === 'function') workspacesRaw = registry.list() || [];
    } catch {
      workspacesRaw = [];
    }
    const archivedSet = new Set(archived.map(String));
    const titleOf = await titlesFor(bases.map((base) => base.id));
    await refreshLastReplies(bases.map((base) => base.id));
    const activeAll = bases.filter((base) => !archivedSet.has(base.id));
    const archivedAll = bases.filter((base) => archivedSet.has(base.id)).sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
    const truncated = activeAll.length > MAX_SNAPSHOT_SESSIONS;
    const active = activeAll.slice(0, MAX_SNAPSHOT_SESSIONS);
    const activeById = new Map(active.map((base) => [base.id, base]));
    const groups = (workspacesRaw || []).map((workspace) => ({
      id: String(workspace.id),
      title: typeof workspace.title === 'string' && workspace.title ? workspace.title : String(workspace.path || ''),
      path: workspace.path,
      sessionIds: [],
    }));
    const groupById = new Map(groups.map((group) => [group.id, group]));
    const claimed = new Set();
    for (const workspace of workspacesRaw || []) {
      const group = groupById.get(String(workspace.id));
      const members = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [];
      for (const member of members) {
        const id = String(member);
        if (!activeById.has(id) || claimed.has(id)) continue;
        group.sessionIds.push(id);
        claimed.add(id);
      }
    }
    for (const base of active) {
      if (claimed.has(base.id)) continue;
      const cwd = pathKey(base.cwd);
      if (!cwd) continue;
      let best = null;
      let bestLength = -1;
      for (const group of groups) {
        const root = pathKey(group.path);
        if (!root) continue;
        if (cwd === root || cwd.startsWith(root.endsWith('/') ? root : `${root}/`)) {
          if (root.length > bestLength) {
            best = group;
            bestLength = root.length;
          }
        }
      }
      if (best) {
        best.sessionIds.push(base.id);
        claimed.add(base.id);
      }
    }
    const sessions = active.map((base) => summaryOf(base, titleOf(base.id), lastReplyCache.get(base.id)?.time ?? null));
    const archivedSessions = archivedAll
      .slice(0, MAX_SNAPSHOT_SESSIONS)
      .map((base) => summaryOf(base, titleOf(base.id), lastReplyCache.get(base.id)?.time ?? null));
    return {
      available: Boolean(registry),
      workspaces: groups
        .filter((group) => group.sessionIds.length > 0)
        .map((group) => ({ id: group.id, title: group.title, sessionIds: group.sessionIds })),
      ungroupedSessionIds: active.filter((base) => !claimed.has(base.id)).map((base) => base.id),
      archivedSessionIds: [...archivedSet],
      archivedSessions,
      sessions,
      total: activeAll.length,
      truncated,
    };
  }

  async function readSessionSnapshot(sessionId) {
    try {
      return await ctx.sessionQuery.readSession(sessionId);
    } catch (error) {
      const sessionsService = softService(ctx, 'sessions');
      const live = sessionsService && typeof sessionsService.get === 'function' ? sessionsService.get(sessionId) : undefined;
      if (live && live.header) {
        return {
          session: live.header,
          events: typeof live.snapshotEvents === 'function' ? live.snapshotEvents() : [],
        };
      }
      throw error;
    }
  }

  async function queuedOf(sessionId) {
    const controller = softService(ctx, 'sessionController');
    if (controller && typeof controller.state === 'function') {
      try {
        const state = await controller.state({ sessionId }, AbortSignal.timeout(5000));
        return state && Array.isArray(state.queue) ? state.queue.map(mapQueueItem) : [];
      } catch {
        return [];
      }
    }
    return [];
  }

  async function sessionDetail(sessionId, options = {}) {
    const snapshot = await readSessionSnapshot(sessionId);
    const events = Array.isArray(snapshot.events) ? snapshot.events : [];
    const header = snapshot.session || {};
    const messages = projectEvents(events, { details: options.details });
    const since = Number.isFinite(options.since) ? options.since : null;
    const filtered = since == null ? messages : messages.filter((message) => message.seqTo > since);
    const titleOf = await titlesFor([sessionId]);
    const lastSeq = events.length ? events[events.length - 1].seq : null;
    const lastReply = lastAssistantTime(events);
    if (lastReply != null) {
      lastReplyCache.set(String(sessionId), { time: lastReply, at: Date.now() });
      scheduleLastReplySave();
    }
    const liveSessions = softService(ctx, 'sessions');
    let live = false;
    try {
      live = Boolean(liveSessions && typeof liveSessions.get === 'function' && liveSessions.get(sessionId));
    } catch {
      live = false;
    }
    const queued = await queuedOf(sessionId);
    return {
      session: {
        id: String(sessionId),
        title: titleOf(sessionId),
        cwd: header.cwd ?? null,
        createdAt: header.createdAt ?? null,
        live,
        running: runningOf(events),
        lastSeq,
        lastActivityAt: events.length ? events[events.length - 1].time : header.createdAt ?? null,
        lastReplyAt: lastReply ?? lastReplyCache.get(String(sessionId))?.time ?? null,
      },
      running: runningOf(events),
      lastSeq,
      queued,
      messages: filtered,
    };
  }

  function writeSseStart(response) {
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const padding = Math.max(0, SSE_FIRST_PAYLOAD_BYTES - 4);
    response.write(`:${' '.repeat(padding)}\n\n`);
  }

  function writeSseEvent(response, event, data) {
    if (response.writableEnded) return;
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  function openStream(request, response, sessionId, query) {
    writeSseStart(response);
    const details = query.get('details') === '1' || query.get('reasoning') === '1';
    const sinceParam = query.get('since');
    const sinceValue = sinceParam == null ? Number.NaN : Number(sinceParam);
    const since = Number.isFinite(sinceValue) && sinceValue >= 0 ? sinceValue : null;
    let closed = false;
    let timer = null;
    let keepalive = null;
    const connection = {
      close() {
        closed = true;
        if (timer) clearTimeout(timer);
        if (keepalive) clearInterval(keepalive);
        try {
          if (!response.writableEnded) response.end();
        } catch {
          // The peer may already be gone.
        }
      },
    };
    sseConnections.add(connection);
    const cleanup = () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (keepalive) clearInterval(keepalive);
      sseConnections.delete(connection);
    };
    request.on('close', cleanup);
    response.on('close', cleanup);
    keepalive = setInterval(() => {
      if (closed || response.writableEnded) return;
      response.write(': keepalive\n\n');
    }, SSE_KEEPALIVE_MS);
    keepalive.unref?.();

    (async () => {
      try {
        const initial = await sessionDetail(sessionId, { details, since });
        let lastSeq = initial.lastSeq;
        writeSseEvent(response, 'ready', { lastSeq });
        writeSseEvent(response, 'messages', {
          messages: initial.messages,
          lastSeq,
          running: initial.running,
        });
        let running = initial.running;
        let queued = initial.queued || [];
        let signature = queueSignature(queued);
        writeSseEvent(response, 'state', { running, queued, queueSignature: signature });
        const tick = async () => {
          if (closed) return;
          try {
            const detail = await sessionDetail(sessionId, { details });
            const newMessages = detail.messages.filter((message) => message.seqTo > (lastSeq ?? -1));
            if (newMessages.length > 0 || (detail.lastSeq != null && detail.lastSeq !== lastSeq)) {
              if (newMessages.length > 0) {
                writeSseEvent(response, 'messages', {
                  messages: newMessages,
                  lastSeq: detail.lastSeq,
                  running: detail.running,
                });
              }
              lastSeq = detail.lastSeq;
            }
            const nextQueued = detail.queued || [];
            const nextSignature = queueSignature(nextQueued);
            if (detail.running !== running || nextSignature !== signature) {
              running = detail.running;
              queued = nextQueued;
              signature = nextSignature;
              writeSseEvent(response, 'state', { running, queued, queueSignature: signature });
            }
          } catch (error) {
            writeSseEvent(response, 'error', {
              error: String(error && error.code || 'stream-failed'),
              message: String(error && error.message || '会话流读取失败。'),
            });
          }
          if (!closed) timer = setTimeout(tick, settings.streamPollMs);
        };
        timer = setTimeout(tick, settings.streamPollMs);
      } catch (error) {
        writeSseEvent(response, 'error', {
          error: String(error && error.code || 'stream-failed'),
          message: String(error && error.message || '会话不存在或无法读取。'),
        });
        connection.close();
      }
    })();
  }

  function openSessionListStream(request, response) {
    writeSseStart(response);
    let closed = false;
    let timer = null;
    let keepalive = null;
    const connection = {
      close() {
        closed = true;
        if (timer) clearTimeout(timer);
        if (keepalive) clearInterval(keepalive);
        try {
          if (!response.writableEnded) response.end();
        } catch {
          // The peer may already be gone.
        }
      },
    };
    sseConnections.add(connection);
    const cleanup = () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (keepalive) clearInterval(keepalive);
      sseConnections.delete(connection);
    };
    request.on('close', cleanup);
    response.on('close', cleanup);
    keepalive = setInterval(() => {
      if (closed || response.writableEnded) return;
      response.write(': keepalive\n\n');
    }, SSE_KEEPALIVE_MS);
    keepalive.unref?.();

    let signature = null;
    const tick = async () => {
      if (closed) return;
      try {
        const snapshot = await groupedSnapshot();
        const nextSignature = sha256(JSON.stringify(snapshot));
        if (nextSignature !== signature) {
          signature = nextSignature;
          writeSseEvent(response, 'sessions', snapshot);
        }
      } catch (error) {
        writeSseEvent(response, 'error', {
          error: String(error && error.code || 'stream-failed'),
          message: String(error && error.message || '会话列表读取失败。'),
        });
      }
      if (!closed) timer = setTimeout(tick, settings.streamPollMs);
    };
    tick();
  }

  async function readRequestBody(request, limit) {
    try {
      return await readBody(request, limit);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(400, 'invalid-body', '无法读取请求体。');
    }
  }

  async function route(request, response) {
    const url = new URL(request.url || '/', 'http://localhost');
    let segments;
    try {
      segments = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      throw new HttpError(400, 'invalid-path', '路径编码不合法。');
    }
    const method = request.method || 'GET';
    const pathText = `/${segments.join('/')}`;

    if (method === 'GET' && pathText === '/health') {
      const sessionsService = softService(ctx, 'sessions');
      const speechService = softService(ctx, 'speechToText');
      const attachmentService = softService(ctx, 'attachments');
      const controller = softService(ctx, 'sessionController');
      const registry = softService(ctx, 'workspaceRegistry');
      sendJson(response, 200, {
        name: PLUGIN_NAME,
        version: PLUGIN_VERSION,
        host: os.hostname(),
        paired: tokens.length > 0,
        capabilities: {
          sessions: true,
          messages: true,
          stream: true,
          send: settings.allowSend && Boolean(controller && typeof controller.prompt === 'function'),
          transcribe: settings.allowTranscribe && Boolean(speechService && typeof speechService.transcribe === 'function'),
          rename: settings.allowRename && Boolean(controller && typeof controller.rename === 'function'),
          images: Boolean(attachmentService && typeof attachmentService.readImage === 'function'),
          files: false,
          archive: Boolean(registry && typeof registry.archiveSession === 'function'),
          queue: Boolean(controller && typeof controller.state === 'function'),
          speech: Boolean(speechService),
        },
      });
      return;
    }

    if (method === 'POST' && pathText === '/pair') {
      const ip = clientAddress(request);
      if (pairRateLimited(ip)) {
        sendJson(response, 429, {
          error: 'pair-rate-limited',
          message: '尝试过于频繁，请稍后再试。',
        });
        return;
      }
      const body = parseJson(await readRequestBody(request, MAX_BODY_BYTES));
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!pairingIsValid(pairing)) {
        try {
          rotatePairing();
        } catch (error) {
          warn(ctx, 'could not rotate expired pairing code', error);
        }
        sendJson(response, 410, {
          error: 'pairing-code-expired',
          message: '配对码已过期，已生成新码。',
        });
        return;
      }
      if (code !== pairing.code) {
        recordPairFailure(ip);
        sendJson(response, 401, {
          error: 'pairing-code-invalid',
          message: '配对码不正确。',
        });
        return;
      }
      clearPairFailures(ip);
      const token = randomBytes(32).toString('hex');
      const record = {
        id: randomUUID(),
        hash: sha256(token),
        label: typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 120) : '未命名设备',
        createdAt: Date.now(),
        lastSeenAt: null,
      };
      tokens.push(record);
      persistTokens();
      try {
        rotatePairing();
      } catch (error) {
        warn(ctx, 'could not rotate pairing code after success', error);
      }
      sendJson(response, 200, {
        token,
        gateway: {
          name: PLUGIN_NAME,
          version: PLUGIN_VERSION,
          host: os.hostname(),
        },
      });
      return;
    }

    const publicRoute = false;
    if (!publicRoute) {
      const token = authorize(request);
      if (!token) {
        sendJson(response, 401, { error: 'unauthorized', message: '需要配对令牌。' });
        return;
      }
    }

    if (method === 'GET' && pathText === '/sessions') {
      const bases = await listBaseSessions();
      const registry = softService(ctx, 'workspaceRegistry');
      const archived = archivedIdsOf(registry);
      const archivedSet = new Set(archived.map(String));
      const limitParam = url.searchParams.get('limit');
      const limitValue = limitParam == null ? Number.NaN : Number(limitParam);
      const limit = Number.isFinite(limitValue) ? Math.min(1000, Math.max(1, Math.trunc(limitValue))) : 500;
      const visible = bases.filter((base) => !archivedSet.has(base.id)).slice(0, limit);
      const titleOf = await titlesFor(visible.map((base) => base.id));
      await refreshLastReplies(visible.map((base) => base.id));
      sendJson(response, 200, {
        sessions: visible.map((base) => summaryOf(base, titleOf(base.id), lastReplyCache.get(base.id)?.time ?? null)),
        total: bases.filter((base) => !archivedSet.has(base.id)).length,
      });
      return;
    }

    if (method === 'GET' && pathText === '/workspaces') {
      sendJson(response, 200, await groupedSnapshot());
      return;
    }

    if (method === 'GET' && pathText === '/speech') {
      const speechService = softService(ctx, 'speechToText');
      if (!speechService || typeof speechService.snapshot !== 'function') {
        sendJson(response, 501, {
          error: 'speech-unavailable',
          message: '当前宿主没有可用的语音服务。',
        });
        return;
      }
      try {
        const snapshot = speechService.snapshot();
        sendJson(response, 200, { available: true, ...snapshot });
      } catch (error) {
        throw new HttpError(502, 'speech-failed', String(error && error.message || '无法读取语音能力。'));
      }
      return;
    }

    if (method === 'POST' && pathText === '/transcribe') {
      if (!settings.allowTranscribe) {
        sendJson(response, 403, { error: 'transcribe-disabled', message: '语音转写已关闭。' });
        return;
      }
      const speechService = softService(ctx, 'speechToText');
      if (!speechService || typeof speechService.resolve !== 'function' || typeof speechService.transcribe !== 'function') {
        sendJson(response, 501, { error: 'speech-unavailable', message: '当前宿主没有可用的语音服务。' });
        return;
      }
      const bodyLimit = Math.ceil(settings.transcribeMaxBytes * 4 / 3) + 4096;
      const body = parseJson(await readRequestBody(request, bodyLimit));
      const base64 = normalizeBase64(body.audioBase64);
      if (!base64) throw new HttpError(400, 'invalid-audio', '缺少音频数据。');
      let audio;
      try {
        audio = Buffer.from(base64, 'base64');
      } catch {
        throw new HttpError(400, 'invalid-audio', '音频不是合法的 base64。');
      }
      if (audio.length === 0) throw new HttpError(400, 'invalid-audio', '音频为空。');
      if (audio.length > settings.transcribeMaxBytes) {
        throw new HttpError(413, 'audio-too-large', '音频过大。');
      }
      let wave;
      try {
        wave = inspectWave(audio);
      } catch (error) {
        throw new HttpError(400, 'invalid-audio', `不是规范 WAV：${String(error && error.message || error)}`);
      }
      if (wave.durationSeconds > settings.transcribeMaxSeconds) {
        throw new HttpError(400, 'audio-too-long', '音频超过时长上限。');
      }
      const language = typeof body.language === 'string' && body.language ? body.language : undefined;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TRANSCRIBE_TIMEOUT_MS);
      try {
        const spec = speechService.resolve({
          audio: new Uint8Array(audio),
          ...(language ? { language } : {}),
        });
        const transcript = await speechService.transcribe(spec, controller.signal);
        sendJson(response, 200, {
          text: transcript && typeof transcript.text === 'string' ? transcript.text : '',
          audioSeconds: transcript && Number.isFinite(transcript.audioSeconds) ? transcript.audioSeconds : wave.durationSeconds,
          inferenceSeconds: transcript && Number.isFinite(transcript.inferenceSeconds) ? transcript.inferenceSeconds : 0,
          provider: spec && spec.provider && spec.provider.info ? spec.provider.info.id : null,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          sendJson(response, 504, { error: 'transcribe-timeout', message: '语音转写超时。' });
          return;
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    if (method === 'GET' && segments.length === 2 && segments[0] === 'sessions' && segments[1] === 'stream') {
      openSessionListStream(request, response);
      return;
    }

    if (segments[0] !== 'sessions' || segments.length < 2) {
      throw new HttpError(404, 'not-found', '路由不存在。');
    }
    const sessionId = segments[1];

    if (segments.length === 2 && method === 'GET') {
      const details = url.searchParams.get('details') === '1' || url.searchParams.get('reasoning') === '1';
      const sinceValue = Number(url.searchParams.get('since'));
      const since = url.searchParams.has('since') && Number.isFinite(sinceValue) && sinceValue >= 0 ? sinceValue : null;
      sendJson(response, 200, await sessionDetail(sessionId, { details, since }));
      return;
    }

    if (segments.length === 3 && segments[2] === 'messages' && method === 'GET') {
      const details = url.searchParams.get('details') === '1' || url.searchParams.get('reasoning') === '1';
      const sinceValue = Number(url.searchParams.get('since'));
      const since = url.searchParams.has('since') && Number.isFinite(sinceValue) && sinceValue >= 0 ? sinceValue : null;
      const detail = await sessionDetail(sessionId, { details, since });
      sendJson(response, 200, {
        messages: detail.messages,
        lastSeq: detail.lastSeq,
        running: detail.running,
      });
      return;
    }

    if (segments.length === 3 && segments[2] === 'stream' && method === 'GET') {
      openStream(request, response, sessionId, url.searchParams);
      return;
    }

    if (segments.length === 3 && segments[2] === 'messages' && method === 'POST') {
      if (!settings.allowSend) {
        sendJson(response, 403, { error: 'send-disabled', message: '发送已关闭。' });
        return;
      }
      const controller = softService(ctx, 'sessionController');
      if (!controller || typeof controller.prompt !== 'function') {
        sendJson(response, 501, { error: 'send-unavailable', message: '当前宿主不支持发送消息。' });
        return;
      }
      const body = parseJson(await readRequestBody(request, MAX_BODY_BYTES));
      const text = typeof body.text === 'string' ? body.text : '';
      if (!text.trim()) throw new HttpError(400, 'empty-message', '消息不能为空。');
      if (text.length > MAX_MESSAGE_CHARS) throw new HttpError(400, 'message-too-long', '消息过长。');
      const mode = body.mode === 'steer' ? 'steer' : 'queue';
      const requestId = randomUUID();
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), SEND_TIMEOUT_MS);
      try {
        const result = await controller.prompt({
          sessionId,
          requestId,
          mode,
          content: [{ type: 'text', text }],
        }, abort.signal);
        sendJson(response, 200, {
          accepted: result ? result.accepted !== false : true,
          requestId,
          mode,
        });
      } catch (error) {
        if (abort.signal.aborted) {
          sendJson(response, 504, { error: 'send-timeout', message: '发送超时，桌面端可能仍在处理。' });
          return;
        }
        const mapped = statusForError(error);
        sendJson(response, mapped.status, {
          error: mapped.code,
          message: mapped.message,
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    if (segments.length === 3 && segments[2] === 'cancel' && method === 'POST') {
      const controller = softService(ctx, 'sessionController');
      if (!controller || typeof controller.cancel !== 'function') {
        sendJson(response, 501, { error: 'cancel-unavailable', message: '当前宿主不支持停止轮次。' });
        return;
      }
      try {
        const result = await controller.cancel({ sessionId });
        sendJson(response, 200, { accepted: result ? result.accepted !== false : true });
      } catch (error) {
        const mapped = statusForError(error);
        sendJson(response, mapped.status, { error: mapped.code, message: mapped.message });
      }
      return;
    }

    if (segments.length === 3 && segments[2] === 'rename' && method === 'POST') {
      if (!settings.allowRename) {
        sendJson(response, 403, { error: 'rename-disabled', message: '重命名已关闭。' });
        return;
      }
      const controller = softService(ctx, 'sessionController');
      if (!controller || typeof controller.rename !== 'function') {
        sendJson(response, 501, { error: 'rename-unavailable', message: '当前宿主不支持重命名。' });
        return;
      }
      const body = parseJson(await readRequestBody(request, MAX_BODY_BYTES));
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      if (!title) throw new HttpError(400, 'empty-title', '标题不能为空。');
      try {
        const result = await controller.rename({ sessionId, title: title.slice(0, 200) });
        sendJson(response, 200, result && typeof result === 'object' ? result : { title });
      } catch (error) {
        const mapped = statusForError(error);
        sendJson(response, mapped.status, { error: mapped.code, message: mapped.message });
      }
      return;
    }

    if (segments.length === 3 && segments[2] === 'queue' && method === 'GET') {
      sendJson(response, 200, { queued: await queuedOf(sessionId) });
      return;
    }

    if (segments.length === 4 && segments[2] === 'queue' && method === 'POST') {
      const controller = softService(ctx, 'sessionController');
      if (!controller || typeof controller.updateQueue !== 'function') {
        sendJson(response, 501, { error: 'queue-unavailable', message: '当前宿主不支持排队消息操作。' });
        return;
      }
      const itemId = segments[3];
      const body = parseJson(await readRequestBody(request, MAX_BODY_BYTES));
      const actionName = typeof body.action === 'string' ? body.action : (typeof body.mode === 'string' ? body.mode : '');
      let action;
      if (actionName === 'remove' || actionName === 'delete') {
        action = { kind: 'remove' };
      } else if (actionName === 'steer') {
        action = { kind: 'steer' };
      } else if (actionName === 'edit') {
        const text = typeof body.text === 'string' ? body.text : '';
        if (!text.trim()) throw new HttpError(400, 'empty-message', '消息不能为空。');
        action = { kind: 'edit', content: [{ type: 'text', text }] };
      } else {
        throw new HttpError(400, 'invalid-action', '未知的排队操作。');
      }
      try {
        await controller.updateQueue({ sessionId, itemId, action });
        sendJson(response, 200, { accepted: true, queued: await queuedOf(sessionId) });
      } catch (error) {
        const mapped = statusForError(error);
        sendJson(response, mapped.status, { error: mapped.code, message: mapped.message });
      }
      return;
    }

    if (segments.length === 3 && segments[2] === 'archive' && method === 'POST') {
      const registry = softService(ctx, 'workspaceRegistry');
      if (!registry || typeof registry.archiveSession !== 'function') {
        sendJson(response, 501, { error: 'archive-unavailable', message: '当前宿主不支持归档。' });
        return;
      }
      const body = parseJson(await readRequestBody(request, MAX_BODY_BYTES));
      try {
        await registry.archiveSession(sessionId, body.stopActivity === true ? { stopActivity: true } : {});
        sendJson(response, 200, {
          archived: true,
          archivedSessionIds: archivedIdsOf(registry),
        });
      } catch (error) {
        const mapped = statusForError(error);
        sendJson(response, mapped.status, {
          error: mapped.status === 409 ? 'session-running' : mapped.code,
          message: mapped.status === 409 ? '会话正在运行，请先停止再归档。' : mapped.message,
        });
      }
      return;
    }

    if (segments.length === 3 && segments[2] === 'unarchive' && method === 'POST') {
      const registry = softService(ctx, 'workspaceRegistry');
      if (!registry || typeof registry.unarchiveSession !== 'function') {
        sendJson(response, 501, { error: 'archive-unavailable', message: '当前宿主不支持归档。' });
        return;
      }
      try {
        await registry.unarchiveSession(sessionId);
        sendJson(response, 200, {
          archived: false,
          archivedSessionIds: archivedIdsOf(registry),
        });
      } catch (error) {
        const mapped = statusForError(error);
        sendJson(response, mapped.status, { error: mapped.code, message: mapped.message });
      }
      return;
    }

    if (segments.length === 4 && segments[2] === 'images' && method === 'GET') {
      const attachmentId = segments[3];
      const attachmentService = softService(ctx, 'attachments');
      if (!attachmentService || typeof attachmentService.readImage !== 'function') {
        sendJson(response, 501, { error: 'images-unavailable', message: '当前宿主不支持图片服务。' });
        return;
      }
      let ref = null;
      try {
        const snapshot = await readSessionSnapshot(sessionId);
        ref = findImageRefIn(snapshot.events, attachmentId);
      } catch {
        ref = null;
      }
      if (!ref) {
        sendJson(response, 404, { error: 'image-not-found', message: '会话里找不到这张图片。' });
        return;
      }
      try {
        const stored = await attachmentService.readImage(ref, AbortSignal.timeout(15000));
        const bytes = stored && stored.data ? Buffer.from(stored.data) : null;
        if (!bytes) throw new Error('image-empty');
        response.writeHead(200, {
          'content-type': (stored.ref && stored.ref.mediaType) || ref.mediaType || 'application/octet-stream',
          'content-length': bytes.length,
          'cache-control': 'private, max-age=86400',
        });
        response.end(bytes);
      } catch (error) {
        if (String(error && error.code || '').includes('not-found')) {
          sendJson(response, 404, { error: 'image-not-found', message: '图片不存在。' });
        } else {
          sendJson(response, 502, { error: 'image-failed', message: '图片读取失败。' });
        }
      }
      return;
    }

    throw new HttpError(404, 'not-found', '路由不存在。');
  }

  async function start() {
    if (stopping) return;
    ensurePairing();
    ensureStateDirForStart();
    server = http.createServer((request, response) => {
      route(request, response).catch((error) => {
        if (error instanceof HttpError) {
          sendJson(response, error.status, { error: error.code, message: error.message });
          return;
        }
        warn(ctx, 'unhandled gateway route error', error);
        if (!response.writableEnded) {
          const mapped = statusForError(error);
          sendJson(response, mapped.status, { error: mapped.code, message: mapped.message });
        }
      });
    });
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server?.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server?.off('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(settings.port, settings.host);
    });
    const address = server.address();
    if (ctx.logger && typeof ctx.logger.info === 'function') {
      ctx.logger.info(`[${PLUGIN_NAME}] listening on ${address && address.address ? address.address : settings.host}:${address && address.port ? address.port : settings.port}`);
    }
  }

  function ensureStateDirForStart() {
    try {
      fs.mkdirSync(stateDir(), { recursive: true });
    } catch (error) {
      throw new Error(`无法创建网关状态目录 ${stateDir()}: ${String(error && error.message || error)}`);
    }
  }

  async function stop() {
    stopping = true;
    if (pairingTimer) clearTimeout(pairingTimer);
    if (tokenSaveTimer) clearTimeout(tokenSaveTimer);
    if (lastReplySaveTimer) clearTimeout(lastReplySaveTimer);
    persistTokens();
    persistLastReplies();
    for (const connection of sseConnections) {
      try {
        connection.close();
      } catch {
        // Ignore peers that already disappeared.
      }
    }
    sseConnections.clear();
    if (!server) return;
    const current = server;
    server = null;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2000);
      current.close(() => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  return { start, stop };
}
