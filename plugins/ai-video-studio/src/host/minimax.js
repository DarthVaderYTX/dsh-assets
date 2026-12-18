/**
 * MiniMax adapter for ai-video-studio.
 *
 * Two wire families are supported (contract 6.4):
 *   - H3: video `POST /v2/video_generation`, query `GET /v2/query/video_generation/{task}`,
 *     cancel `DELETE /v2/video_generation/{task}`; images `/v1/images/generations`
 *     (text) and `/v1/images/edits` (reference images).
 *   - Legacy: `POST /v1/video_generation`, `GET /v1/query/video_generation`,
 *     `GET /v1/files/retrieve`, `POST /v1/image_generation`.
 *
 * HTTP is injectable (`fetch`) so tests never call the paid provider. Model
 * creation POSTs are never retried automatically; polling, file retrieval and
 * downloads retry transient failures with 1s/2s/4s backoff (contract 6.4).
 */
import {
  ASPECT_RATIOS,
  IMAGE_AREAS,
  LEGACY_DURATIONS,
  MAX_IMAGE_REFERENCES,
  MAX_VIDEO_REFERENCES,
  MIME_BY_EXT,
  extensionOf,
  sleep as defaultSleep,
} from './common.js';

export const MAX_REQUEST_BODY_BYTES = 64 * 1024 * 1024;

export const DEFAULT_TIMING = Object.freeze({
  imageTimeoutMs: 600 * 1000,
  videoCreateTimeoutMs: 60 * 1000,
  videoQueryTimeoutMs: 60 * 1000,
  downloadTimeoutMs: 300 * 1000,
  cancelTimeoutMs: 10 * 1000,
  pollIntervalMs: 5 * 1000,
  maxWaitMs: 20 * 60 * 1000,
  retryDelaysMs: [1000, 2000, 4000],
});

/* ── model capability derivation ─────────────────────────────────────── */

export function isH3Video(model) {
  return /^MiniMax-H3/i.test(String(model ?? '').trim());
}

export function isH3Image(model) {
  return /^MiniMax-H3-Image/i.test(String(model ?? '').trim());
}

export function isH3VideoMax(model) {
  return /^MiniMax-H3[-_]?Max/i.test(String(model ?? '').trim());
}

/** Duration/resolution support for a video model (contract 5.1 / 6.4). */
export function videoSpec(model) {
  if (isH3Video(model)) {
    const min = isH3VideoMax(model) ? 5 : 4;
    const allowedDurations = [];
    for (let value = min; value <= 15; value += 1) allowedDurations.push(value);
    return { minDuration: min, maxDuration: 15, allowedDurations, resolutions: ['768P', '2K'] };
  }
  return { minDuration: 6, maxDuration: 10, allowedDurations: [...LEGACY_DURATIONS], resolutions: ['768P', '1080P'] };
}

export function imageSpec(model) {
  const h3 = isH3Image(model);
  return { referenceImages: h3, maxReferences: h3 ? MAX_IMAGE_REFERENCES : 0, areas: h3 ? [...IMAGE_AREAS] : [] };
}

/** `capabilities` block returned by GET /engine (contract 5.1). */
export function deriveCapabilities(engine = {}) {
  const image = imageSpec(engine.imageModel);
  const video = videoSpec(engine.videoModel);
  return {
    image: { referenceImages: image.referenceImages, areas: image.areas },
    video: {
      referenceImages: isH3Video(engine.videoModel),
      firstFrame: true,
      nativeAudio: isH3Video(engine.videoModel),
      minDuration: video.minDuration,
      maxDuration: video.maxDuration,
      allowedDurations: video.allowedDurations,
      resolutions: video.resolutions,
    },
    aspectRatios: [...ASPECT_RATIOS],
  };
}

export function maxImageReferences(engine = {}) {
  return imageSpec(engine.imageModel).maxReferences;
}

export function maxVideoReferences(engine = {}) {
  return isH3Video(engine.videoModel) ? MAX_VIDEO_REFERENCES : 0;
}

/* ── errors ──────────────────────────────────────────────────────────── */

export class ProviderCallError extends Error {
  constructor(message, { code = 'provider', transient = false, status, taskId } = {}) {
    super(message);
    this.name = 'ProviderCallError';
    this.providerCode = code;
    this.transient = Boolean(transient);
    if (status !== undefined) this.status = status;
    if (taskId !== undefined) this.taskId = taskId;
  }
}

export function isTransientError(error) {
  return Boolean(error && error.transient === true);
}

function isAbortLike(error) {
  return error?.name === 'AbortError' || error?.name === 'TimeoutError' || error?.code === 'ABORT_ERR';
}

/* ── error / body extraction helpers ─────────────────────────────────── */

/** Pull a user-readable message out of a MiniMax error body. */
export function extractErrorMessage(body, fallback = '') {
  if (body && typeof body === 'object') {
    if (body.error !== undefined) {
      if (typeof body.error === 'string' && body.error.trim()) return body.error.trim();
      if (body.error && typeof body.error.message === 'string' && body.error.message.trim()) return body.error.message.trim();
    }
    const base = body.base_resp;
    if (base && typeof base === 'object') {
      if (typeof base.status_msg === 'string' && base.status_msg.trim()) {
        if (base.status_code === undefined || base.status_code !== 0) return base.status_msg.trim();
      }
    }
    if (body.task && body.task.error && typeof body.task.error.message === 'string' && body.task.error.message.trim()) {
      return body.task.error.message.trim();
    }
    if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
    if (typeof body.msg === 'string' && body.msg.trim()) return body.msg.trim();
  }
  if (typeof fallback === 'string' && fallback.trim()) return fallback.trim();
  return '';
}

export function toDataUri(image) {
  const buffer = image?.buffer;
  if (!Buffer.isBuffer(buffer)) throw new ProviderCallError('参考图数据缺失。', { code: 'config' });
  const mime = image.mime || MIME_BY_EXT[String(image.ext || '').toLowerCase()] || 'image/png';
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

export function assertRequestBodyFits(body, hint) {
  const serialized = JSON.stringify(body);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes > MAX_REQUEST_BODY_BYTES) {
    throw new ProviderCallError(
      `请求体过大（约 ${(bytes / (1024 * 1024)).toFixed(1)} MiB，上限 64 MiB）：${hint || '请减少参考图数量或降低图片分辨率后重试。'}`,
      { code: 'request-too-large' },
    );
  }
  return serialized;
}

/* ── image dimension sniffing (fallback when the API omits size) ─────── */

/**
 * Detect the real image format from magic bytes. The H3 image API may return
 * JPEG bytes even when `output_format: "png"` was requested, so the bytes —
 * not the request or response metadata — decide the extension and MIME used
 * for saved files, generation media, and first-frame data URIs.
 */
export function sniffImageFormat(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return '';
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.subarray(0, 6).toString('latin1') === 'GIF87a' || buffer.subarray(0, 6).toString('latin1') === 'GIF89a') return 'gif';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return '';
}

export function sniffImageSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return { width: 0, height: 0 };
  try {
    // PNG
    if (
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
    ) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    // GIF
    if (buffer.subarray(0, 3).toString('latin1') === 'GIF') {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        if (length <= 0) break;
        offset += 2 + length;
      }
      return { width: 0, height: 0 };
    }
    // WebP
    if (
      buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
      buffer.subarray(8, 12).toString('latin1') === 'WEBP'
    ) {
      const chunk = buffer.subarray(12, 16).toString('latin1');
      if (chunk === 'VP8X' && buffer.length >= 30) {
        return {
          width: 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16)),
          height: 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16)),
        };
      }
      if (chunk === 'VP8 ' && buffer.length >= 30) {
        return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === 'VP8L' && buffer.length >= 25) {
        const bits = buffer.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {
    /* fall through to unknown */
  }
  return { width: 0, height: 0 };
}

function parseSize(size) {
  const match = /^(\d+)\s*[xX*]\s*(\d+)$/.exec(String(size ?? '').trim());
  if (!match) return { width: 0, height: 0 };
  return { width: Number(match[1]), height: Number(match[2]) };
}

/* ── provider factory ────────────────────────────────────────────────── */

export function createMiniMaxProvider(options = {}) {
  const timing = { ...DEFAULT_TIMING, ...(options.timing || {}) };
  if (!Array.isArray(timing.retryDelaysMs)) timing.retryDelaysMs = DEFAULT_TIMING.retryDelaysMs;
  const sleep = typeof options.sleep === 'function' ? options.sleep : defaultSleep;
  const fetchImpl =
    typeof options.fetch === 'function'
      ? options.fetch
      : (...args) => {
          if (typeof globalThis.fetch !== 'function') {
            throw new ProviderCallError('当前运行环境不支持 fetch。', { code: 'config' });
          }
          return globalThis.fetch(...args);
        };

  function buildHeaders(apiKey) {
    return {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      accept: 'application/json',
    };
  }

  async function requestJson(url, { method = 'GET', apiKey, body, signal, timeoutMs = 60000, taskId } = {}) {
    let payload;
    if (body !== undefined) payload = JSON.stringify(body);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, timeoutMs));
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await fetchImpl(url, {
        method,
        headers: buildHeaders(apiKey),
        body: payload,
        signal: controller.signal,
      });
      const text = await response.text();
      let parsed = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = null;
      }
      if (!response.ok) {
        const transient = response.status === 429 || response.status >= 500;
        const detail = extractErrorMessage(parsed, response.statusText || '');
        throw new ProviderCallError(
          `MiniMax 接口失败（HTTP ${response.status}）${detail ? `：${detail}` : ''}${taskId ? `（任务 ${taskId}）` : ''}`,
          { code: transient ? 'transient' : 'provider', transient, status: response.status, taskId },
        );
      }
      const base = parsed?.base_resp;
      if (base && typeof base === 'object' && typeof base.status_code === 'number' && base.status_code !== 0) {
        const detail = extractErrorMessage(parsed, '未知错误');
        throw new ProviderCallError(
          `MiniMax 接口失败：${detail}${taskId ? `（任务 ${taskId}）` : ''}`,
          { code: 'provider', status: response.status, taskId },
        );
      }
      return parsed;
    } catch (error) {
      if (error instanceof ProviderCallError) throw error;
      if (signal?.aborted) {
        throw new ProviderCallError('请求已取消。', { code: 'aborted', taskId });
      }
      if (timedOut) {
        throw new ProviderCallError(
          `MiniMax 请求超时（${Math.round(timeoutMs / 1000)} 秒）${taskId ? `（任务 ${taskId}）` : ''}`,
          { code: 'timeout', transient: true, taskId },
        );
      }
      if (isAbortLike(error)) {
        throw new ProviderCallError('请求已取消。', { code: 'aborted', taskId });
      }
      throw new ProviderCallError(
        `MiniMax 请求失败：${error instanceof Error ? error.message : String(error)}${taskId ? `（任务 ${taskId}）` : ''}`,
        { code: 'network', transient: true, taskId },
      );
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function downloadBinary(url, signal, { timeoutMs = timing.downloadTimeoutMs } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, timeoutMs));
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      // Download URLs are pre-signed; never send the API key to the CDN.
      const response = await fetchImpl(url, { method: 'GET', signal: controller.signal });
      if (!response.ok) {
        const transient = response.status === 429 || response.status >= 500;
        throw new ProviderCallError(`下载生成文件失败（HTTP ${response.status}）。`, {
          code: transient ? 'transient' : 'provider',
          transient,
          status: response.status,
        });
      }
      const arrayBuffer = await response.arrayBuffer();
      const contentType = String(response.headers?.get?.('content-type') ?? '').toLowerCase();
      return { buffer: Buffer.from(arrayBuffer), contentType, url };
    } catch (error) {
      if (error instanceof ProviderCallError) throw error;
      if (signal?.aborted) throw new ProviderCallError('下载已取消。', { code: 'aborted' });
      if (timedOut) throw new ProviderCallError(`下载生成文件超时（${Math.round(timeoutMs / 1000)} 秒）。`, { code: 'timeout', transient: true });
      if (isAbortLike(error)) throw new ProviderCallError('下载已取消。', { code: 'aborted' });
      throw new ProviderCallError(`下载生成文件失败：${error instanceof Error ? error.message : String(error)}`, {
        code: 'network',
        transient: true,
      });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  /** Retry GET-style operations (poll, retrieve, download) on transient errors. */
  async function withRetries(operation, { signal, label = '请求' } = {}) {
    const delays = timing.retryDelaysMs;
    let attempt = 0;
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (signal?.aborted || !isTransientError(error) || attempt >= delays.length) throw error;
        const delay = Number(delays[attempt]) || 1000;
        attempt += 1;
        await sleep(delay, signal);
        void label;
      }
    }
  }

  function pickImageExtension({ outputFormat, contentType, url, fallback = 'png' }) {
    const format = String(outputFormat ?? '').trim().toLowerCase();
    if (format === 'png' || format === 'jpeg' || format === 'jpg' || format === 'webp') return format === 'jpeg' ? 'jpg' : format;
    const type = String(contentType ?? '').toLowerCase();
    if (type.includes('png')) return 'png';
    if (type.includes('jpeg') || type.includes('jpg')) return 'jpg';
    if (type.includes('webp')) return 'webp';
    const fromUrl = extensionOf(new URL(String(url), 'http://minimax.local').pathname);
    if (fromUrl && MIME_BY_EXT[fromUrl]?.startsWith('image/')) return fromUrl === 'jpeg' ? 'jpg' : fromUrl;
    return fallback;
  }

  async function fetchImageBytes(item, { outputFormat, signal }) {
    const url = typeof item?.url === 'string' ? item.url : '';
    if (!url) {
      throw new ProviderCallError('图片生成结果缺少下载地址。', { code: 'provider' });
    }
    const downloaded = await withRetries(() => downloadBinary(url, signal), { signal, label: '下载图片' });
    // Trust the actual bytes over the requested/declared format: H3 images have
    // been observed to come back as JPEG even when output_format requested PNG.
    const sniffed = sniffImageFormat(downloaded.buffer);
    const ext = sniffed || pickImageExtension({ outputFormat, contentType: downloaded.contentType, url });
    const mime = MIME_BY_EXT[ext] || 'image/png';
    const fromSize = parseSize(item.size);
    const dimensions = fromSize.width && fromSize.height ? fromSize : sniffImageSize(downloaded.buffer);
    return {
      buffer: downloaded.buffer,
      ext,
      mime,
      width: dimensions.width,
      height: dimensions.height,
      size: typeof item.size === 'string' ? item.size : '',
      revisedPrompt: typeof item.revised_prompt === 'string' ? item.revised_prompt : '',
      outputFormat: String(outputFormat ?? ''),
    };
  }

  /* ── images ────────────────────────────────────────────────────────── */

  async function generateH3Image({ apiKey, baseUrl, engine, prompt, references, aspectRatio, signal }) {
    const refs = Array.isArray(references) ? references : [];
    if (refs.length > MAX_IMAGE_REFERENCES) {
      throw new ProviderCallError(`参考图数量超过上限（最多 ${MAX_IMAGE_REFERENCES} 张，当前 ${refs.length} 张）。`, { code: 'config' });
    }
    const body =
      refs.length === 0
        ? {
            model: engine.imageModel,
            prompt,
            aspect_ratio: aspectRatio,
            area: engine.imageArea,
            n: 1,
            response_format: 'url',
            output_format: 'png',
          }
        : {
            model: engine.imageModel,
            prompt,
            images: refs.map((item) => ({ image_url: toDataUri(item) })),
            aspect_ratio: aspectRatio,
            area: engine.imageArea,
            n: 1,
            response_format: 'url',
            output_format: 'png',
          };
    assertRequestBodyFits(body, '请减少参考图数量或降低图片面积后重试。');
    const endpoint = refs.length === 0 ? '/v1/images/generations' : '/v1/images/edits';
    const response = await requestJson(`${baseUrl}${endpoint}`, {
      method: 'POST',
      apiKey,
      body,
      signal,
      timeoutMs: timing.imageTimeoutMs,
    });
    const items = Array.isArray(response?.data) ? response.data : [];
    let firstError = '';
    for (const item of items) {
      if (item && typeof item.url === 'string' && item.url) {
        const file = await fetchImageBytes(item, { outputFormat: response?.output_format, signal });
        return { ...file, providerModel: engine.imageModel };
      }
      if (item?.error?.message && !firstError) firstError = String(item.error.message);
    }
    const detail = firstError || extractErrorMessage(response, '接口没有返回图片地址');
    throw new ProviderCallError(`图片生成失败：${detail}`, { code: 'provider' });
  }

  async function generateLegacyImage({ apiKey, baseUrl, engine, prompt, references, aspectRatio, signal }) {
    const refs = Array.isArray(references) ? references : [];
    if (refs.length > 0) {
      throw new ProviderCallError('当前图片模型不支持参考图生成，请改用 MiniMax-H3-Image 或取消参考图选择。', { code: 'config' });
    }
    const body = {
      model: engine.imageModel,
      prompt,
      aspect_ratio: aspectRatio,
      n: 1,
      response_format: 'url',
    };
    assertRequestBodyFits(body);
    const response = await requestJson(`${baseUrl}/v1/image_generation`, {
      method: 'POST',
      apiKey,
      body,
      signal,
      timeoutMs: timing.imageTimeoutMs,
    });
    const urls = [];
    let firstError = '';
    if (Array.isArray(response?.data)) {
      for (const item of response.data) {
        if (item && typeof item.url === 'string' && item.url) urls.push({ url: item.url, size: item.size, revised_prompt: item.revised_prompt });
        else if (item?.error?.message && !firstError) firstError = String(item.error.message);
        if (Array.isArray(item?.image_urls)) {
          for (const url of item.image_urls) if (typeof url === 'string' && url) urls.push({ url });
        }
      }
    }
    if (Array.isArray(response?.data?.image_urls)) {
      for (const url of response.data.image_urls) if (typeof url === 'string' && url) urls.push({ url });
    }
    if (typeof response?.data?.url === 'string' && response.data.url) urls.push({ url: response.data.url, size: response.data.size });
    if (Array.isArray(response?.image_urls)) {
      for (const url of response.image_urls) if (typeof url === 'string' && url) urls.push({ url });
    }
    if (urls.length === 0) {
      const detail = firstError || extractErrorMessage(response, '接口没有返回图片地址');
      throw new ProviderCallError(`图片生成失败：${detail}`, { code: 'provider' });
    }
    const file = await fetchImageBytes(urls[0], { outputFormat: response?.output_format, signal });
    return { ...file, providerModel: engine.imageModel };
  }

  /**
   * Generate one keyframe image. `references` is ordered as compiled and holds
   * `{buffer, mime, ext}` entries.
   */
  async function generateImage({ apiKey, baseUrl, engine, prompt, references = [], aspectRatio, signal }) {
    if (isH3Image(engine.imageModel)) {
      return generateH3Image({ apiKey, baseUrl, engine, prompt, references, aspectRatio, signal });
    }
    return generateLegacyImage({ apiKey, baseUrl, engine, prompt, references, aspectRatio, signal });
  }

  /* ── video ─────────────────────────────────────────────────────────── */

  async function startVideoTask({ apiKey, baseUrl, engine, mode, prompt, durationSec, aspectRatio, firstFrame, references = [], signal }) {
    const refs = Array.isArray(references) ? references : [];
    if (isH3Video(engine.videoModel)) {
      const content = [{ type: 'text', text: prompt }];
      let ratio;
      if (mode === 'keyframe') {
        if (!firstFrame) throw new ProviderCallError('首帧驱动缺少首帧图片，无法创建视频任务。', { code: 'config' });
        content.push({ type: 'image_url', image_url: { url: toDataUri(firstFrame) }, role: 'first_frame' });
        ratio = 'adaptive';
      } else {
        if (refs.length > MAX_VIDEO_REFERENCES) {
          throw new ProviderCallError(`参考图数量超过上限（最多 ${MAX_VIDEO_REFERENCES} 张，当前 ${refs.length} 张）。`, { code: 'config' });
        }
        for (const item of refs) {
          content.push({ type: 'image_url', image_url: { url: toDataUri(item) }, role: 'reference_image' });
        }
        ratio = ASPECT_RATIOS.includes(aspectRatio) ? aspectRatio : '16:9';
      }
      const body = {
        model: engine.videoModel,
        content,
        duration: durationSec,
        resolution: engine.videoResolution,
        ratio,
        generate_audio: Boolean(engine.videoGenerateAudio),
      };
      assertRequestBodyFits(body, '请减少参考图数量或降低首帧/参考图分辨率后重试。');
      const response = await requestJson(`${baseUrl}/v2/video_generation`, {
        method: 'POST',
        apiKey,
        body,
        signal,
        timeoutMs: timing.videoCreateTimeoutMs,
      });
      const taskId = typeof response?.task_id === 'string' ? response.task_id : '';
      if (!taskId) {
        const detail = extractErrorMessage(response, '没有返回 task_id');
        throw new ProviderCallError(`视频任务创建失败：${detail}`, { code: 'provider' });
      }
      return { taskId, provider: 'minimax' };
    }

    // Legacy video
    if (mode === 'direct' && refs.length > 0) {
      throw new ProviderCallError('当前视频模型不支持参考图直出，请改用 MiniMax-H3 视频模型或取消参考图选择。', { code: 'config' });
    }
    const body = {
      model: engine.videoModel,
      prompt,
      duration: durationSec,
      resolution: engine.videoResolution,
      prompt_optimizer: true,
      ...(mode === 'keyframe' && firstFrame ? { first_frame_image: toDataUri(firstFrame) } : {}),
    };
    assertRequestBodyFits(body, '首帧图片过大，无法创建视频任务。');
    const response = await requestJson(`${baseUrl}/v1/video_generation`, {
      method: 'POST',
      apiKey,
      body,
      signal,
      timeoutMs: timing.videoCreateTimeoutMs,
    });
    const taskId = typeof response?.task_id === 'string' ? response.task_id : '';
    if (!taskId) {
      const detail = extractErrorMessage(response, '没有返回 task_id');
      throw new ProviderCallError(`视频任务创建失败：${detail}`, { code: 'provider' });
    }
    return { taskId, provider: 'minimax' };
  }

  async function waitH3Video({ apiKey, baseUrl, taskId, plannedDurationSec, signal }) {
    const started = Date.now();
    for (;;) {
      if (signal?.aborted) throw new ProviderCallError('请求已取消。', { code: 'aborted', taskId });
      const response = await withRetries(
        () =>
          requestJson(`${baseUrl}/v2/query/video_generation/${encodeURIComponent(taskId)}`, {
            method: 'GET',
            apiKey,
            signal,
            timeoutMs: timing.videoQueryTimeoutMs,
            taskId,
          }),
        { signal, label: '查询视频任务' },
      );
      const task = response?.task && typeof response.task === 'object' ? response.task : {};
      const status = String(task.status ?? '').toLowerCase();
      if (status === 'succeeded' || status === 'success') {
        const url = typeof task.content?.url === 'string' ? task.content.url : '';
        if (!url) {
          throw new ProviderCallError(`视频任务成功但没有返回下载地址（任务 ${taskId}）。`, { code: 'provider', taskId });
        }
        const downloaded = await withRetries(() => downloadBinary(url, signal), { signal, label: '下载视频' });
        const durationValue = Number(task.duration);
        return {
          buffer: downloaded.buffer,
          ext: 'mp4',
          mime: 'video/mp4',
          width: 0,
          height: 0,
          durationSec: Number.isFinite(durationValue) && durationValue > 0 ? durationValue : plannedDurationSec,
          taskId,
          downloadUrl: url,
        };
      }
      if (status === 'failed' || status === 'fail' || status === 'error') {
        const detail = (typeof task.error?.message === 'string' && task.error.message) || extractErrorMessage(response, '任务失败');
        throw new ProviderCallError(`视频生成失败：${detail}（任务 ${taskId}）`, { code: 'provider', taskId });
      }
      if (status === 'cancelled' || status === 'canceled') {
        throw new ProviderCallError(`视频任务已取消（任务 ${taskId}）。`, { code: 'cancelled', taskId });
      }
      if (Date.now() - started > timing.maxWaitMs) {
        throw new ProviderCallError(`视频任务超时（${Math.round(timing.maxWaitMs / 60000)} 分钟）：${taskId}`, { code: 'timeout', taskId });
      }
      await sleep(timing.pollIntervalMs, signal);
    }
  }

  async function waitLegacyVideo({ apiKey, baseUrl, taskId, plannedDurationSec, signal }) {
    const started = Date.now();
    let fileId = '';
    let width = 0;
    let height = 0;
    for (;;) {
      if (signal?.aborted) throw new ProviderCallError('请求已取消。', { code: 'aborted', taskId });
      const response = await withRetries(
        () =>
          requestJson(`${baseUrl}/v1/query/video_generation?task_id=${encodeURIComponent(taskId)}`, {
            method: 'GET',
            apiKey,
            signal,
            timeoutMs: timing.videoQueryTimeoutMs,
            taskId,
          }),
        { signal, label: '查询视频任务' },
      );
      const status = String(response?.status ?? '');
      if (status === 'Success' || status === 'success' || status === 'SUCCESS') {
        fileId = typeof response?.file_id === 'string' ? response.file_id : '';
        width = Number.isFinite(Number(response?.video_width)) ? Number(response.video_width) : 0;
        height = Number.isFinite(Number(response?.video_height)) ? Number(response.video_height) : 0;
        break;
      }
      if (status === 'Fail' || status === 'Failed' || status === 'FAIL' || status === 'fail') {
        const detail =
          (typeof response?.base_resp?.status_msg === 'string' && response.base_resp.status_msg) ||
          extractErrorMessage(response, '任务失败');
        throw new ProviderCallError(`视频生成失败：${detail}（任务 ${taskId}）`, { code: 'provider', taskId });
      }
      if (status === 'Cancelled' || status === 'Canceled' || status === 'cancelled') {
        throw new ProviderCallError(`视频任务已取消（任务 ${taskId}）。`, { code: 'cancelled', taskId });
      }
      if (Date.now() - started > timing.maxWaitMs) {
        throw new ProviderCallError(`视频任务超时（${Math.round(timing.maxWaitMs / 60000)} 分钟）：${taskId}`, { code: 'timeout', taskId });
      }
      await sleep(timing.pollIntervalMs, signal);
    }
    if (!fileId) {
      throw new ProviderCallError(`视频任务成功但没有返回 file_id（任务 ${taskId}）。`, { code: 'provider', taskId });
    }
    const retrieved = await withRetries(
      () =>
        requestJson(`${baseUrl}/v1/files/retrieve?file_id=${encodeURIComponent(fileId)}`, {
          method: 'GET',
          apiKey,
          signal,
          timeoutMs: timing.videoQueryTimeoutMs,
          taskId,
        }),
      { signal, label: '获取视频文件地址' },
    );
    const file = retrieved?.file && typeof retrieved.file === 'object' ? retrieved.file : retrieved;
    const downloadUrl = typeof file?.download_url === 'string' ? file.download_url : '';
    if (!downloadUrl) {
      throw new ProviderCallError(`视频文件下载地址缺失（任务 ${taskId}）。`, { code: 'provider', taskId });
    }
    const downloaded = await withRetries(() => downloadBinary(downloadUrl, signal), { signal, label: '下载视频' });
    return {
      buffer: downloaded.buffer,
      ext: 'mp4',
      mime: 'video/mp4',
      width,
      height,
      durationSec: plannedDurationSec,
      taskId,
      downloadUrl,
    };
  }

  /**
   * Wait for a video task to finish and download the clip. When `firstFrame`
   * is provided and the model is a legacy one, this must be a keyframe stage.
   */
  async function waitVideoTask({ apiKey, baseUrl, engine, taskId, plannedDurationSec, signal }) {
    if (isH3Video(engine.videoModel)) {
      return waitH3Video({ apiKey, baseUrl, taskId, plannedDurationSec, signal });
    }
    return waitLegacyVideo({ apiKey, baseUrl, taskId, plannedDurationSec, signal });
  }

  /** Best-effort provider-side cancellation (H3 only; failures are ignored). */
  async function cancelVideoTask({ apiKey, baseUrl, engine, taskId }) {
    if (!taskId || !apiKey || !isH3Video(engine?.videoModel)) return false;
    try {
      await requestJson(`${baseUrl}/v2/video_generation/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
        apiKey,
        signal: undefined,
        timeoutMs: timing.cancelTimeoutMs,
        taskId,
      });
      return true;
    } catch {
      return false;
    }
  }

  return {
    name: 'minimax',
    timing,
    capabilities: deriveCapabilities,
    generateImage,
    startVideoTask,
    waitVideoTask,
    cancelVideoTask,
    requestJson,
    downloadBinary,
  };
}
