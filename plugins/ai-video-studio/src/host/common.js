/**
 * Shared vocabulary for the ai-video-studio host: limits, identifiers,
 * the error envelope, and small pure helpers.
 */
import { randomUUID } from 'node:crypto';

export const API_PREFIX = '/ai-video-api';
export const SCHEMA_VERSION = 1;
export const CREDENTIAL_REF = 'MINIMAX_API_KEY';
export const PROVIDER_ID = 'minimax';

export const SHOT_ID_PREFIX = 'sht';
export const JOB_ID_PREFIX = 'job';
export const DIALOGUE_ID_PREFIX = 'dlg';
export const VARIANT_ID_PREFIX = 'var';

export const ID_PATTERNS = {
  prj: /^prj_[A-Za-z0-9_-]{1,80}$/,
  sht: /^sht_[A-Za-z0-9_-]{1,80}$/,
  ast: /^ast_[A-Za-z0-9_-]{1,80}$/,
  med: /^med_[A-Za-z0-9_-]{1,80}$/,
  gen: /^gen_[A-Za-z0-9_-]{1,80}$/,
  job: /^job_[A-Za-z0-9_-]{1,80}$/,
  dlg: /^dlg_[A-Za-z0-9_-]{1,80}$/,
  var: /^var_[A-Za-z0-9_-]{1,80}$/,
};

export const ID_LABELS = {
  prj: '项目 ID',
  sht: '分镜 ID',
  ast: '资产 ID',
  med: '媒体 ID',
  gen: '生成记录 ID',
  job: '任务 ID',
  dlg: '台词 ID',
  var: '配置 ID',
};

export const ASPECT_RATIOS = ['16:9', '9:16', '1:1'];
export const IMAGE_AREAS = ['1K', '2K', '4K'];
export const VIDEO_RESOLUTIONS = ['480P', '768P', '2K', '1080P'];
export const VIDEO_DURATION_MIN = 4;
export const VIDEO_DURATION_MAX = 15;
export const LEGACY_DURATIONS = [6, 10];

export const GENERATION_MODES = ['keyframe', 'direct'];
/** Shot duration mode (M1.5): `auto` re-estimates before generation; `fixed` keeps the user value. */
export const DURATION_MODES = ['auto', 'fixed'];
export const DEFAULT_DURATION_MODE = 'fixed';
/** M1.6: default-config identity and fingerprint schemes. */
export const DEFAULT_CONFIG_ID = 'default';
export const DEFAULT_CONFIG_NAME = '默认';
export const RESOLVED_FINGERPRINT_SCHEME = 'resolved-v1';
export const LEGACY_FINGERPRINT_SCHEME = 'legacy';
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'];
export const JOB_STAGES = ['keyframe', 'video', 'done'];
export const ACTIVE_JOB_STATUSES = ['queued', 'running'];

export const DEFAULT_ENGINE = Object.freeze({
  provider: PROVIDER_ID,
  baseUrl: 'https://api.minimax.cn',
  imageModel: 'MiniMax-H3-Image',
  imageArea: '2K',
  videoModel: 'MiniMax-H3',
  videoResolution: '768P',
  videoDurationSec: 6,
  videoGenerateAudio: false,
});

export const DEFAULT_SETTINGS = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  model: Object.freeze({ provider: '', model: '' }),
  engine: DEFAULT_ENGINE,
});

export const ASSET_KINDS = ['character', 'scene', 'prop', 'style', 'other'];
export const ASSET_KIND_LABELS = {
  character: '角色',
  scene: '场景',
  prop: '道具',
  style: '风格',
  other: '其他',
};
export const ASSET_STATUSES = ['draft', 'ready', 'archived'];

export function assetKindLabel(kind) {
  return ASSET_KIND_LABELS[kind] || '资产';
}

/** Default facets per asset kind (contract 4.2). */
export const DEFAULT_FACETS = Object.freeze({
  character: [
    { key: 'appearance', label: '外貌', value: '' },
    { key: 'costume', label: '服装', value: '' },
    { key: 'personality', label: '性格', value: '' },
    { key: 'features', label: '标志特征', value: '' },
    { key: 'voice', label: '说话方式', value: '' },
  ],
  scene: [
    { key: 'environment', label: '环境', value: '' },
    { key: 'time', label: '时间/天气', value: '' },
    { key: 'lighting', label: '光线', value: '' },
    { key: 'atmosphere', label: '氛围', value: '' },
    { key: 'composition', label: '构图特征', value: '' },
  ],
  prop: [
    { key: 'form', label: '形态', value: '' },
    { key: 'material', label: '材质', value: '' },
    { key: 'scale', label: '尺度', value: '' },
    { key: 'state', label: '状态', value: '' },
    { key: 'usage', label: '使用方式', value: '' },
  ],
  style: [
    { key: 'style', label: '画风', value: '' },
    { key: 'render', label: '渲染质感', value: '' },
    { key: 'color', label: '色彩', value: '' },
    { key: 'camera', label: '镜头偏好', value: '' },
  ],
  other: [],
});

/** Allowed reference-image count per stage (contract 6.1 / 6.4). */
export const MAX_IMAGE_REFERENCES = 16;
export const MAX_VIDEO_REFERENCES = 9;
export const IMAGE_PROMPT_MAX = 32000;
export const VIDEO_PROMPT_MAX = 7000;

export const LIMITS = Object.freeze({
  projectTitle: 120,
  projectScript: 30000,
  breakdownScript: 12000,
  projectStyle: 3000,
  minShotDuration: 1,
  maxShotDuration: 30,
  shotTitle: 120,
  shotDescription: 4000,
  shotCamera: 500,
  dialogueCount: 20,
  dialogueText: 1000,
  dialogueDelivery: 200,
  assetName: 120,
  assetAliases: 50,
  assetAlias: 120,
  assetSummary: 2000,
  assetDescription: 10000,
  assetTags: 100,
  assetTag: 80,
  assetFacets: 30,
  assetFacetKey: 200,
  assetFacetLabel: 2000,
  assetFacetValue: 2000,
  assetVariants: 20,
  variantName: 80,
  variantDescription: 10000,
  mediaRole: 200,
  mediaCaption: 1000,
  breakdownShots: 100,
  breakdownSummary: 2000,
  breakdownDescription: 10000,
  assetContextCount: 200,
  jobsListLimit: 50,
  backupKeep: 5,
});

export const IMAGE_MEDIA_TYPES = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
});
export const AUDIO_MEDIA_TYPES = Object.freeze({
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
});
export const MEDIA_KINDS = ['image', 'audio'];
export const MEDIA_MAX_BYTES = Object.freeze({
  image: 25 * 1024 * 1024,
  audio: 30 * 1024 * 1024,
});
export const MIME_BY_EXT = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
});

export const JSON_BODY_MAX_BYTES = 4 * 1024 * 1024;

/* ── errors ──────────────────────────────────────────────────────────── */

/**
 * Error carrying the contract's HTTP status and error code. The route
 * handler renders it as `{ error: { code, message, details? } }`.
 */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function badRequest(message, details, code = 'bad-request') {
  return new ApiError(400, code, message, details);
}

export function notFound(message = '资源不存在。', code = 'not-found') {
  return new ApiError(404, code, message);
}

export function conflict(message, details, code = 'conflict') {
  return new ApiError(409, code, message, details);
}

export function unprocessable(message, details, code = 'unprocessable') {
  return new ApiError(422, code, message, details);
}

export function providerError(message, details, code = 'provider-error') {
  return new ApiError(502, code, message, details);
}

export function gatewayTimeout(message, details, code = 'provider-timeout') {
  return new ApiError(504, code, message, details);
}

export function revisionConflict(currentRevision, current, what = '项目') {
  return conflict(`${what}已被其他操作修改，请刷新后重试。`, { currentRevision, current }, 'revision-conflict');
}

/** Normalize any thrown value into the API error envelope. */
export function toApiError(error) {
  if (error instanceof ApiError) return error;
  const status = typeof error?.status === 'number' && error.status >= 400 && error.status < 600 ? error.status : 500;
  const message = error instanceof Error && error.message ? error.message : String(error ?? '未知错误');
  return new ApiError(status, status === 500 ? 'internal-error' : 'bad-request', status === 500 ? '服务器内部错误。' : message);
}

/* ── ids & validation ────────────────────────────────────────────────── */

export function isId(prefix, value) {
  const pattern = ID_PATTERNS[prefix];
  return typeof value === 'string' && Boolean(pattern) && pattern.test(value);
}

export function assertId(prefix, value) {
  if (!isId(prefix, value)) {
    throw new ApiError(400, 'invalid-id', `${ID_LABELS[prefix] ?? 'ID'} 不合法。`);
  }
  return value;
}

export function newId(prefix) {
  return `${prefix}_${randomUUID()}`;
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function nowIso(now = () => new Date()) {
  const value = typeof now === 'function' ? now() : now;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

/** Stable JSON stringification used for the input fingerprint. */
export function stableStringify(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/**
 * Name key used for asset matching in AI breakdown: trim, lowercase, and
 * drop whitespace and punctuation/symbols.
 */
export function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Strip directory components from a user-supplied file name. */
export function baseName(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim();
}

export function extensionOf(name) {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name ?? ''));
  return match ? match[1].toLowerCase() : '';
}

export function maskSecret(value) {
  const text = String(value ?? '');
  if (!text) return '';
  if (text.length <= 6) return '***';
  return `${text.slice(0, 3)}***`;
}

/** Abortable sleep: rejects with an AbortError when the signal fires. */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const error = new Error('已取消。');
      error.name = 'AbortError';
      reject(error);
      return;
    }
    let timer = null;
    const finish = (callback) => {
      if (timer) clearTimeout(timer);
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      callback();
    };
    const onAbort = () => finish(() => {
      const error = new Error('已取消。');
      error.name = 'AbortError';
      reject(error);
    });
    timer = setTimeout(() => finish(resolve), Math.max(0, Number(ms) || 0));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}
