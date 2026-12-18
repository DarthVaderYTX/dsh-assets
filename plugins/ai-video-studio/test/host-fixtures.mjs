/**
 * Test fixtures for the ai-video-studio host tests: tiny media byte blobs,
 * a fake MiniMax fetch, fake DSH LLM / credentials / provider, and a local
 * HTTP harness. Nothing here touches the network or the real workspace.
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHost } from '../src/host/host.js';

/* ── media bytes ─────────────────────────────────────────────────────── */

export function validPng(width = 64, height = 36) {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  header.writeUInt8(8, 24);
  header.writeUInt8(6, 25);
  return Buffer.concat([header, Buffer.from('fake-png-payload')]);
}

/** Minimal JPEG whose APP0/SOF0 segments are parseable by `sniffImageSize`. */
export function validJpeg(width = 320, height = 200) {
  const app0 = Buffer.from([
    0xff, 0xe0, 0x00, 0x10, // APP0 marker + length 16
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  ]);
  const sof0 = Buffer.from([
    0xff, 0xc0, 0x00, 0x11, 0x08, 0, 0, 0, 0, // SOF0, length 17, precision 8, H, W
    0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]);
  const buffer = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app0,
    sof0,
    Buffer.from('fake-jpeg-payload', 'latin1'),
    Buffer.from([0xff, 0xd9]),
  ]);
  buffer.writeUInt16BE(height, 2 + app0.length + 5);
  buffer.writeUInt16BE(width, 2 + app0.length + 7);
  return buffer;
}

export function validWav() {
  const head = Buffer.alloc(44);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(36, 4);
  head.write('WAVEfmt ', 8, 'latin1');
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write('data', 36, 'latin1');
  head.writeUInt32LE(8, 40);
  return Buffer.concat([head, Buffer.from([1, 2, 3, 4, 5, 6, 7, 8])]);
}

export function validMp3() {
  return Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]), Buffer.from('fake-mp3-audio-payload')]);
}

export function validM4a() {
  return Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypM4A ', 'latin1'), Buffer.from('fake-m4a-payload')]);
}

export function validMp4() {
  return Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.from('fake-mp4-video-payload')]);
}

/* ── fake fetch (MiniMax wire) ───────────────────────────────────────── */

export const CDN = 'https://cdn.example';

function makeResponse(status, buffer, contentType) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(String(buffer));
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: new Headers({ 'content-type': contentType || 'application/json' }),
    text: async () => buf.toString('utf8'),
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
}

function jsonResponse(status, value) {
  return makeResponse(status, JSON.stringify(value), 'application/json');
}

/**
 * Fake MiniMax endpoint. Handles the H3 image/video flow, legacy flow, CDN
 * downloads, and provider cancellation; `state.calls` records every request
 * (method, url, headers, parsed body) for assertions.
 */
export function createFakeMiniMaxFetch(options = {}) {
  const state = {
    calls: [],
    imagePosts: 0,
    videoCreates: 0,
    videoQueries: 0,
    downloads: 0,
    cancelDeletes: 0,
    retryGets: 0,
  };
  const imageBytes = options.imageBytes || validPng(1024, 576);
  const videoBytes = options.videoBytes || validMp4();
  const imageUrl = options.imageUrl || `${CDN}/keyframe.png`;
  const videoUrl = options.videoUrl || `${CDN}/clip.mp4`;
  const queryStatuses = [...(options.queryStatuses || ['running', 'succeeded'])];
  let queryIndex = 0;
  const taskId = options.taskId || 'task_video_1';

  const fetchImpl = async (url, init = {}) => {
    const target = String(url);
    const method = String(init.method || 'GET').toUpperCase();
    const call = {
      method,
      url: target,
      headers: { ...(init.headers || {}) },
      body: init.body ? JSON.parse(init.body) : undefined,
    };
    state.calls.push(call);

    if (target.startsWith(`${CDN}/`)) {
      state.downloads += 1;
      if (options.download) {
        const overridden = await options.download({ call, state, response: makeResponse });
        if (overridden) return overridden;
      }
      if (target.endsWith('.png')) return makeResponse(200, imageBytes, 'image/png');
      if (target.endsWith('.mp4')) return makeResponse(200, videoBytes, 'video/mp4');
      return makeResponse(404, 'not found', 'text/plain');
    }

    if (
      target.endsWith('/v1/images/generations') ||
      target.endsWith('/v1/images/edits') ||
      target.endsWith('/v1/image_generation')
    ) {
      state.imagePosts += 1;
      if (options.imagePost) {
        const overridden = await options.imagePost({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      if ((options.imageStatus ?? 200) !== 200) {
        return jsonResponse(options.imageStatus, options.imageErrorBody ?? { error: { message: 'image failed', type: 'error' } });
      }
      if (target.endsWith('/v1/image_generation')) {
        return jsonResponse(200, { data: { image_urls: [imageUrl] }, base_resp: { status_code: 0, status_msg: 'success' } });
      }
      return jsonResponse(200, {
        data: [
          {
            url: imageUrl,
            size: options.imageSize !== undefined ? options.imageSize : '1024x576',
            revised_prompt: 'revised prompt',
          },
        ],
        output_format: 'png',
      });
    }

    if (target.endsWith('/v2/video_generation') || target.endsWith('/v1/video_generation')) {
      state.videoCreates += 1;
      if (options.videoCreate) {
        const overridden = await options.videoCreate({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      if ((options.videoCreateStatus ?? 200) !== 200) {
        return jsonResponse(
          options.videoCreateStatus,
          options.videoCreateErrorBody ?? { error: { message: 'video create failed', type: 'error' } },
        );
      }
      if (target.endsWith('/v1/video_generation')) {
        return jsonResponse(200, { task_id: taskId, base_resp: { status_code: 0, status_msg: 'success' } });
      }
      return jsonResponse(200, { task_id: taskId });
    }

    if (target.includes('/v2/query/video_generation/')) {
      state.videoQueries += 1;
      if (options.query) {
        const overridden = await options.query({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      const status = queryStatuses[Math.min(queryIndex, queryStatuses.length - 1)];
      queryIndex += 1;
      if (status === 'succeeded') {
        return jsonResponse(200, {
          task: {
            status: 'succeeded',
            content: { url: videoUrl },
            duration: options.videoDuration ?? 6,
            resolution: '768P',
            ratio: 'adaptive',
          },
        });
      }
      if (status === 'failed') {
        return jsonResponse(200, { task: { status: 'failed', error: { message: 'content rejected', code: 'sensitive' } } });
      }
      return jsonResponse(200, { task: { status } });
    }

    if (target.includes('/v1/query/video_generation')) {
      state.videoQueries += 1;
      if (options.legacyQuery) {
        const overridden = await options.legacyQuery({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      const legacyStatuses = options.legacyQueryStatuses || ['Processing', 'Success'];
      const legacy = legacyStatuses[Math.min(state.videoQueries - 1, legacyStatuses.length - 1)];
      if (legacy === 'Success') {
        return jsonResponse(200, { status: 'Success', file_id: 'file_1', video_width: 1280, video_height: 720, base_resp: { status_code: 0, status_msg: 'success' } });
      }
      if (legacy === 'Fail') {
        return jsonResponse(200, { status: 'Fail', base_resp: { status_code: 1000, status_msg: 'legacy task failed' } });
      }
      return jsonResponse(200, { status: legacy, base_resp: { status_code: 0, status_msg: 'success' } });
    }

    if (target.includes('/v1/files/retrieve')) {
      state.retryGets += 1;
      if (options.retrieve) {
        const overridden = await options.retrieve({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      return jsonResponse(200, { file: { download_url: videoUrl, filename: 'clip.mp4', bytes: videoBytes.length }, base_resp: { status_code: 0, status_msg: 'success' } });
    }

    if (method === 'DELETE' && target.includes('/v2/video_generation/')) {
      state.cancelDeletes += 1;
      if (options.cancel) {
        const overridden = await options.cancel({ call, state, response: makeResponse, jsonResponse });
        if (overridden) return overridden;
      }
      return jsonResponse(200, { ok: true });
    }

    return jsonResponse(404, { error: { message: `unexpected request ${method} ${target}` } });
  };

  return { fetch: fetchImpl, state, imageBytes, videoBytes, taskId, imageUrl, videoUrl };
}

/* ── fake DSH LLM ────────────────────────────────────────────────────── */

/**
 * Fake `ctx.llm` service. `responses` items may be strings (text-delta +
 * finish stop), `{ text }`, `{ failure: { code, message } }`, or an Error
 * (thrown from stream()). The last response repeats.
 */
export function createFakeLlm({ responses = [], catalog, defaultSelection, onCall } = {}) {
  const calls = [];
  let index = 0;
  const providers = catalog?.providers || [
    { id: 'deepseek-official', name: 'DeepSeek' },
    { id: 'other-provider', name: 'Other' },
  ];
  const modelList = catalog?.models || [
    { provider: 'deepseek-official', id: 'deepseek-v4', name: 'DeepSeek V4', description: 'fast' },
    { provider: 'deepseek-official', id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', description: 'strong' },
    { provider: 'other-provider', id: 'other-1', name: 'Other One', description: '' },
  ];
  let modelsAvailable = true;
  const llm = {
    listProviders: () => providers,
    listModels: async (provider) => {
      if (!modelsAvailable) throw new Error('catalog unavailable');
      return modelList.filter((model) => model.provider === provider).map((model) => ({ id: model.id, name: model.name, description: model.description }));
    },
    stream: (request) => {
      calls.push(request);
      const current = index;
      index += 1;
      return (async function* run() {
        let item;
        if (typeof onCall === 'function') {
          item = await onCall({ request, calls, index: current });
        } else {
          item = responses[Math.min(current, responses.length - 1)];
        }
        if (typeof item === 'function') item = await item({ request, calls, index: current });
        if (item instanceof Error) throw item;
        if (item && item.throwText) throw new Error(item.throwText);
        if (item && item.failure) {
          yield { type: 'finish', reason: { kind: 'error', failure: item.failure } };
          return;
        }
        const text = typeof item === 'string' ? item : item?.text ?? '';
        // Stream in two deltas to exercise delta concatenation.
        if (text.length > 5) {
          yield { type: 'text-delta', index: 0, text: text.slice(0, 5) };
          yield { type: 'text-delta', index: 0, text: text.slice(5) };
        } else if (text) {
          yield { type: 'text-delta', index: 0, text };
        }
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
  return {
    llm,
    calls,
    setModelsAvailable(value) {
      modelsAvailable = value;
    },
    defaultModel: defaultSelection
      ? { currentSelection: () => defaultSelection }
      : { currentSelection: () => undefined },
  };
}

/* ── fake DSH credentials ────────────────────────────────────────────── */

export function createFakeCredentials({ initial = null, readOnly = false, failSet = false } = {}) {
  let value = initial;
  const calls = [];
  return {
    calls,
    get value() {
      return value;
    },
    service: {
      resolve: async (ref) => (value ? { value, source: 'file' } : undefined),
      describe: async () => ({
        configured: Boolean(value),
        source: value ? 'file' : undefined,
        writable: !readOnly,
        masked: value ? 'sk-***' : undefined,
      }),
      set: async (ref, next) => {
        calls.push(['set', ref]);
        if (readOnly) throw new Error('credential store is read-only');
        if (failSet) throw new Error('disk full');
        value = next;
      },
      unset: async (ref) => {
        calls.push(['unset', ref]);
        if (readOnly) throw new Error('credential store is read-only');
        value = undefined;
      },
    },
  };
}

/* ── fake provider (for job state-machine tests) ─────────────────────── */

export function createFakeProvider(overrides = {}) {
  const state = { imageCalls: [], startCalls: [], waitCalls: [], cancelCalls: [] };
  const provider = {
    name: 'minimax',
    generateImage: async (args) => {
      state.imageCalls.push(args);
      if (overrides.generateImage) return overrides.generateImage(args, state);
      return { buffer: validPng(1024, 576), ext: 'png', mime: 'image/png', width: 1024, height: 576, size: '1024x576', revisedPrompt: '', outputFormat: 'png' };
    },
    startVideoTask: async (args) => {
      state.startCalls.push(args);
      if (overrides.startVideoTask) return overrides.startVideoTask(args, state);
      return { taskId: 'task_1', provider: 'minimax' };
    },
    waitVideoTask: async (args) => {
      state.waitCalls.push(args);
      if (overrides.waitVideoTask) return overrides.waitVideoTask(args, state);
      return { buffer: validMp4(), ext: 'mp4', mime: 'video/mp4', width: 0, height: 0, durationSec: args.plannedDurationSec, taskId: args.taskId };
    },
    cancelVideoTask: async (args) => {
      state.cancelCalls.push(args);
      if (overrides.cancelVideoTask) return overrides.cancelVideoTask(args, state);
      return true;
    },
  };
  return { provider, state };
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function abortableWait(signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error('aborted');
      error.name = 'AbortError';
      reject(error);
      return;
    }
    signal?.addEventListener(
      'abort',
      () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      },
      { once: true },
    );
  });
}

export async function waitUntil(check, { timeoutMs = 5000, pollMs = 5, label = 'condition' } = {}) {
  const started = Date.now();
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const value = await check();
    if (value) return value;
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`);
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

/* ── temp workspace / host / HTTP harness ────────────────────────────── */

export async function tempWorkspace() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'avs-host-test-'));
}

export function createTestHost({
  workspace,
  llm,
  credentials,
  fetch,
  provider,
  timing,
  version = '1.0.0',
  defaultModel,
  connection,
  now,
} = {}) {
  const env = { DSH_HOME: workspace, AI_VIDEO_STUDIO_HOME: '', MINIMAX_API_KEY: '' };
  const host = createHost({
    workspace,
    env,
    version,
    llm: llm || null,
    credentials: credentials || null,
    agentDefaultModel: defaultModel || null,
    fetch,
    provider,
    timing,
    connection,
    now,
    logger: { warn() {}, error() {} },
  });
  return host;
}

export async function startServer(handler) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => {
      try {
        res.statusCode = 500;
        res.end(`server error: ${error?.message ?? error}`);
      } catch {
        /* ignore */
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    server,
    baseUrl,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

/** Minimal HTTP client returning `{ status, headers, body, text, data }`. */
export async function request(baseUrl, method, routePath, { json, body, headers = {}, raw = false } = {}) {
  const url = new URL(routePath, baseUrl);
  let payload = null;
  const finalHeaders = { ...headers };
  if (json !== undefined) {
    payload = Buffer.from(JSON.stringify(json));
    finalHeaders['content-type'] = finalHeaders['content-type'] || 'application/json';
  } else if (body !== undefined) {
    payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  }
  if (payload) finalHeaders['content-length'] = String(payload.length);
  const result = await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: finalHeaders,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
  if (raw) return result;
  const text = result.body.toString('utf8');
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { ...result, text, data };
}

export async function removeWorkspace(directory) {
  await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 });
}

/* ── sample breakdown output ─────────────────────────────────────────── */

export function sampleBreakdownValue() {
  return {
    title: '雨夜来信',
    style: '冷色电影感，35mm 胶片颗粒，霓虹反光',
    characters: [
      { name: '林夏', summary: '短发红衣的女孩', description: '二十多岁，短发，红色雨衣，神情倔强' },
      { name: '周叔', summary: '天台管理员', description: '五十岁，灰白短发，深色夹克' },
    ],
    scenes: [{ name: '雨夜天台', summary: '霓虹雨夜的天台', description: '潮湿水泥地面，霓虹灯反射，远处城市灯光' }],
    props: [{ name: '旧信', summary: '一封被雨水打湿的信', description: '泛黄信纸，折痕明显' }],
    shots: [
      {
        title: '雨夜天台',
        description: '林夏剪短了头发，穿红色雨衣，站在雨夜天台边缘，把旧信撕碎抛向风中；霓虹灯光在湿地面反射，中景缓慢推近。',
        camera: '中景，缓慢推近',
        durationSec: 6,
        characters: ['林夏'],
        scene: '雨夜天台',
        props: ['旧信'],
        dialogue: [{ speaker: '林夏', text: '都结束了。', delivery: '低声、释然' }],
      },
      {
        title: '周叔追来',
        description: '周叔推开天台铁门冲进雨中，灰色夹克被雨打湿，远处林夏的背影消失在霓虹雾气里；手持镜头轻微晃动。',
        camera: '手持中景，跟随',
        durationSec: 8,
        characters: ['周叔'],
        scene: '雨夜天台',
        props: [],
        dialogue: [{ speaker: '周叔', text: '林夏！', delivery: '焦急呼喊' }],
      },
    ],
  };
}
