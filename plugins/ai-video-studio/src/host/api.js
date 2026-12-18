/**
 * HTTP routing for `/ai-video-api` (contract section 5).
 *
 * The handler is a plain `(req, res)` function so it can be registered with
 * the DSH web server or mounted in a local Node HTTP server for tests.
 */
import {
  API_PREFIX,
  JSON_BODY_MAX_BYTES,
  MEDIA_MAX_BYTES,
  ApiError,
  assertId,
  badRequest,
  toApiError,
} from './common.js';
import { sendFileResponse } from './media.js';

function sendJson(res, status, value) {
  if (res.writableEnded) return;
  const body = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(body);
}

function sendError(res, status, code, message, details) {
  if (res.writableEnded || res.headersSent) {
    try {
      res.end();
    } catch {
      /* ignore */
    }
    return;
  }
  const error = { code: code || 'error', message: message || '请求失败。' };
  if (details !== undefined) error.details = details;
  sendJson(res, status, { error });
}

function methodNotAllowed() {
  return new ApiError(405, 'method-not-allowed', '不支持的请求方法。');
}

function readJsonBody(req, { maxBytes = JSON_BODY_MAX_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const declared = Number(req.headers?.['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.resume?.();
      fail(badRequest('请求体过大。', { maxBytes }, 'payload-too-large'));
      return;
    }
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        fail(badRequest('请求体过大。', { maxBytes }, 'payload-too-large'));
        req.resume?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(badRequest('请求体必须是合法 JSON。', undefined, 'invalid-json'));
      }
    });
    req.on('error', (error) => fail(error));
    req.on('aborted', () => fail(badRequest('请求已中断。', undefined, 'request-aborted')));
  });
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    let timer = null;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(error);
    };
    const declared = Number(req.headers?.['content-length']);
    if (Number.isFinite(declared) && declared > maxBytes) {
      req.resume?.();
      fail(badRequest('媒体文件过大。', { maxBytes }, 'media-too-large'));
      return;
    }
    timer = setTimeout(() => {
      fail(badRequest('上传超时，请重试。', undefined, 'upload-timeout'));
      req.resume?.();
    }, 120 * 1000);
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        fail(badRequest('媒体文件过大。', { maxBytes }, 'media-too-large'));
        req.resume?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => fail(error));
    req.on('aborted', () => fail(badRequest('上传已中断。', undefined, 'upload-aborted')));
  });
}

/** Abort an in-flight LLM call when the browser disconnects. */
function bindClientAbort(req, res) {
  const controller = new AbortController();
  const onAborted = () => controller.abort();
  const onClose = () => {
    if (!res.writableEnded) controller.abort();
  };
  req.on('aborted', onAborted);
  res.on('close', onClose);
  return {
    signal: controller.signal,
    cleanup() {
      req.removeListener('aborted', onAborted);
      res.removeListener('close', onClose);
    },
  };
}

export function createApiHandler(host) {
  async function handle(req, res) {
    // Authentication model: DSH's web server mounts this prefix route behind
    // its default required auth, so unauthenticated requests are rejected by
    // the host before this handler runs (DSH 0.3.0-rc.2 has no
    // `connection.requestRejection`; the route is protected by webServer auth).
    // When an older host (or a test harness) does expose the optional
    // `connection.requestRejection` hook, honor it as a legacy/pre-handler
    // compatibility check; its absence is not treated as an error.
    try {
      const connection = host.getConnection?.();
      if (connection && typeof connection.requestRejection === 'function') {
        const rejection = connection.requestRejection(req);
        if (rejection !== undefined && rejection !== null && rejection !== false) {
          res.statusCode = typeof rejection === 'number' ? rejection : 403;
          res.end();
          return;
        }
      }
    } catch {
      /* optional auth seam: never crash the route on its failure */
    }

    const method = String(req.method || 'GET').toUpperCase();
    let url;
    let segments;
    try {
      url = new URL(String(req.url || '/'), 'http://ai-video-studio.local');
      if (url.pathname !== API_PREFIX && !url.pathname.startsWith(`${API_PREFIX}/`)) {
        sendError(res, 404, 'not-found', '未知的 AI 视频工坊接口。');
        return;
      }
      const relative = url.pathname.slice(API_PREFIX.length).replace(/^\/+/, '');
      segments = relative === '' ? [] : relative.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      sendError(res, 400, 'bad-request', '请求地址不合法。');
      return;
    }

    try {
      await route(req, res, method, segments, url);
    } catch (error) {
      if (res.headersSent) {
        try {
          if (!res.writableEnded) res.end();
        } catch {
          /* ignore */
        }
        return;
      }
      const apiError = toApiError(error);
      if (apiError.status >= 500) {
        // Never log request bodies or credentials; the message is key-free.
        (host.logger || console).error(`[ai-video-studio] ${method} ${url.pathname} failed: ${apiError.message}`);
      }
      sendError(res, apiError.status, apiError.code, apiError.message, apiError.details);
    }
  }

  async function route(req, res, method, segments, url) {
    const [a, b, c, d, e, f, g] = segments;

    /* ── overview ─────────────────────────────────────────────────────── */
    if (segments.length === 1 && a === 'overview') {
      if (method !== 'GET') throw methodNotAllowed();
      sendJson(res, 200, await host.overview());
      return;
    }

    /* ── projects ─────────────────────────────────────────────────────── */
    if (a === 'projects') {
      if (segments.length === 1) {
        if (method !== 'POST') throw methodNotAllowed();
        const body = await readJsonBody(req);
        const project = await host.createProject(body);
        sendJson(res, 201, { project });
        return;
      }
      const projectId = assertId('prj', b);
      if (segments.length === 2) {
        if (method === 'GET') {
          sendJson(res, 200, await host.getProjectState(projectId));
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          sendJson(res, 200, await host.patchProject(projectId, body));
          return;
        }
        if (method === 'DELETE') {
          sendJson(res, 200, await host.deleteProject(projectId));
          return;
        }
        throw methodNotAllowed();
      }
      if (segments.length === 3) {
        if (c === 'status') {
          if (method !== 'GET') throw methodNotAllowed();
          sendJson(res, 200, await host.getStatus(projectId));
          return;
        }
        if (c === 'breakdown') {
          if (method !== 'POST') throw methodNotAllowed();
          await readJsonBody(req); // body is ignored, but must not be malformed
          const abort = bindClientAbort(req, res);
          try {
            const result = await host.breakdownProject(projectId, { signal: abort.signal });
            sendJson(res, 200, result);
          } finally {
            abort.cleanup();
          }
          return;
        }
        if (c === 'restore-storyboard') {
          if (method !== 'POST') throw methodNotAllowed();
          await readJsonBody(req);
          sendJson(res, 200, await host.restoreStoryboard(projectId));
          return;
        }
        if (c === 'generations') {
          if (method !== 'POST') throw methodNotAllowed();
          const body = await readJsonBody(req);
          sendJson(res, 202, await host.createGenerations(projectId, body));
          return;
        }
        throw methodNotAllowed();
      }
      if (segments.length === 4 && c === 'durations' && d === 'plan') {
        // M1.5: automatic duration estimation (same DSH LLM as breakdown; one
        // batch call; client abort propagates into the stream).
        if (method !== 'POST') throw methodNotAllowed();
        const body = await readJsonBody(req);
        const abort = bindClientAbort(req, res);
        try {
          const result = await host.planDurations(projectId, body, { signal: abort.signal });
          sendJson(res, 200, result);
        } finally {
          abort.cleanup();
        }
        return;
      }
      if (segments.length === 5 && c === 'shots') {
        const shotId = assertId('sht', d);
        if (e === 'prompt-preview') {
          if (method !== 'POST') throw methodNotAllowed();
          await readJsonBody(req);
          sendJson(res, 200, await host.promptPreview(projectId, shotId));
          return;
        }
        throw methodNotAllowed();
      }
      if (segments.length === 6 && c === 'shots' && e === 'generations') {
        // M1.5: permanently delete one generation version; 409 when a keyframe
        // is still used by a video or referenced by an active job.
        const shotId = assertId('sht', d);
        const generationId = assertId('gen', f);
        if (method !== 'DELETE') throw methodNotAllowed();
        sendJson(res, 200, await host.deleteGeneration(projectId, shotId, generationId));
        return;
      }
      if (segments.length === 7 && c === 'shots' && e === 'generations' && g === 'activate') {
        const shotId = assertId('sht', d);
        const generationId = assertId('gen', f);
        if (method !== 'POST') throw methodNotAllowed();
        const body = await readJsonBody(req);
        sendJson(res, 200, await host.activateGeneration(projectId, shotId, generationId, body));
        return;
      }
      throw new ApiError(404, 'not-found', '未知的 AI 视频工坊接口。');
    }

    /* ── tags (M1.6) ──────────────────────────────────────────────────── */
    if (a === 'tags') {
      if (segments.length === 1) {
        if (method === 'GET') {
          sendJson(res, 200, await host.listTags());
          return;
        }
        throw methodNotAllowed();
      }
      if (segments.length === 2 && b === 'remove') {
        if (method !== 'POST') throw methodNotAllowed();
        const body = await readJsonBody(req);
        sendJson(res, 200, await host.removeTag(body));
        return;
      }
      throw new ApiError(404, 'not-found', '未知的 AI 视频工坊接口。');
    }

    /* ── assets ───────────────────────────────────────────────────────── */
    if (a === 'assets') {
      if (segments.length === 1) {
        if (method === 'GET') {
          sendJson(res, 200, await host.listAssets());
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          sendJson(res, 201, await host.createAsset(body));
          return;
        }
        throw methodNotAllowed();
      }
      const assetId = assertId('ast', b);
      if (segments.length === 2) {
        if (method === 'GET') {
          sendJson(res, 200, await host.getAsset(assetId));
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          sendJson(res, 200, await host.patchAsset(assetId, body));
          return;
        }
        if (method === 'DELETE') {
          sendJson(res, 200, await host.deleteAsset(assetId));
          return;
        }
        throw methodNotAllowed();
      }
      if (segments.length === 3 && c === 'media') {
        if (method !== 'POST') throw methodNotAllowed();
        const mediaKind = url.searchParams.get('mediaKind') || '';
        if (mediaKind !== 'image' && mediaKind !== 'audio') {
          throw badRequest('mediaKind 必须为 image 或 audio。', { field: 'mediaKind' });
        }
        const filename = url.searchParams.get('filename') || '';
        if (!filename) throw badRequest('缺少 filename 查询参数。', { field: 'filename' });
        const role = url.searchParams.get('role') ?? '';
        const caption = url.searchParams.get('caption') ?? '';
        const primaryRaw = url.searchParams.get('primary');
        const requestedPrimary = primaryRaw === '1' || primaryRaw === 'true';
        const buffer = await readRawBody(req, MEDIA_MAX_BYTES[mediaKind]);
        const result = await host.addMedia(assetId, { mediaKind, filename, role, caption, requestedPrimary, buffer });
        sendJson(res, 201, result);
        return;
      }
      if (segments.length === 4 && c === 'media') {
        const mediaId = assertId('med', d);
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          sendJson(res, 200, await host.patchMedia(assetId, mediaId, body));
          return;
        }
        if (method === 'DELETE') {
          sendJson(res, 200, await host.deleteMedia(assetId, mediaId));
          return;
        }
        throw methodNotAllowed();
      }
      throw new ApiError(404, 'not-found', '未知的 AI 视频工坊接口。');
    }

    /* ── media serving ────────────────────────────────────────────────── */
    if (a === 'media') {
      if (method !== 'GET' && method !== 'HEAD') throw methodNotAllowed();
      if (segments.length === 4 && b === 'asset') {
        const assetId = assertId('ast', c);
        const mediaId = assertId('med', d);
        const { filePath, mime } = await host.assetMediaForServing(assetId, mediaId);
        await sendFileResponse(res, { filePath, mime, range: req.headers?.range, method, cacheControl: 'private, max-age=3600' });
        return;
      }
      if (segments.length === 6 && b === 'generation') {
        const projectId = assertId('prj', c);
        const shotId = assertId('sht', d);
        const generationId = assertId('gen', e);
        const filename = f;
        const { filePath, mime } = await host.generationMediaForServing(projectId, shotId, generationId, filename);
        await sendFileResponse(res, { filePath, mime, range: req.headers?.range, method, cacheControl: 'private, max-age=3600' });
        return;
      }
      throw new ApiError(404, 'not-found', '未知的 AI 视频工坊接口。');
    }

    /* ── engine ───────────────────────────────────────────────────────── */
    if (segments.length === 1 && a === 'engine') {
      if (method === 'GET') {
        sendJson(res, 200, await host.engineState());
        return;
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(req);
        sendJson(res, 200, await host.patchEngine(body));
        return;
      }
      throw methodNotAllowed();
    }

    /* ── jobs ─────────────────────────────────────────────────────────── */
    if (a === 'jobs' && segments.length === 3) {
      const jobId = assertId('job', b);
      if (c === 'cancel') {
        if (method !== 'POST') throw methodNotAllowed();
        await readJsonBody(req);
        sendJson(res, 200, await host.cancelJob(jobId));
        return;
      }
      if (c === 'retry') {
        if (method !== 'POST') throw methodNotAllowed();
        await readJsonBody(req);
        sendJson(res, 200, await host.retryJob(jobId));
        return;
      }
      throw methodNotAllowed();
    }

    throw new ApiError(404, 'not-found', '未知的 AI 视频工坊接口。');
  }

  return handle;
}
