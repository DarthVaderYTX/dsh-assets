/**
 * Global digital asset library: validation, CRUD, media uploads, reference
 * protection, and usage computation (contract 4.2 / 5.3).
 */
import { promises as fs } from 'node:fs';
import {
  ASSET_KINDS,
  ASSET_STATUSES,
  AUDIO_MEDIA_TYPES,
  DEFAULT_FACETS,
  IMAGE_MEDIA_TYPES,
  LIMITS,
  MEDIA_KINDS,
  MEDIA_MAX_BYTES,
  MIME_BY_EXT,
  badRequest,
  baseName,
  cloneJson,
  conflict,
  extensionOf,
  isPlainObject,
  notFound,
  nowIso,
  revisionConflict,
  newId,
} from './common.js';
import { isSafeFileName } from './store.js';

const IMAGE_EXTENSIONS = new Set(Object.keys(IMAGE_MEDIA_TYPES));
const AUDIO_EXTENSIONS = new Set(Object.keys(AUDIO_MEDIA_TYPES));

/* ── media signature checks ──────────────────────────────────────────── */

function startsWith(buffer, bytes, offset = 0) {
  if (buffer.length < offset + bytes.length) return false;
  for (let index = 0; index < bytes.length; index += 1) {
    if (buffer[offset + index] !== bytes[index]) return false;
  }
  return true;
}

function ascii(buffer, offset, length) {
  if (buffer.length < offset + length) return '';
  return buffer.subarray(offset, offset + length).toString('latin1');
}

/** Detect the real content family from magic bytes. */
export function detectSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return '';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (ascii(buffer, 0, 6) === 'GIF87a' || ascii(buffer, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WEBP') return 'webp';
  if (ascii(buffer, 0, 3) === 'ID3') return 'mp3';
  if (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'mp3';
  if (ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 4) === 'WAVE') return 'wav';
  if (ascii(buffer, 4, 4) === 'ftyp') return 'm4a';
  return '';
}

function extensionMatchesSignature(ext, signature) {
  if (signature === 'png') return ext === 'png';
  if (signature === 'jpeg') return ext === 'jpg' || ext === 'jpeg';
  if (signature === 'gif') return ext === 'gif';
  if (signature === 'webp') return ext === 'webp';
  if (signature === 'mp3') return ext === 'mp3';
  if (signature === 'wav') return ext === 'wav';
  if (signature === 'm4a') return ext === 'm4a';
  return false;
}

/**
 * Validate an uploaded media file: kind, extension, size, and magic bytes.
 * Returns `{ kind, ext, mime }`.
 */
export function validateMediaFile({ mediaKind, filename, buffer }) {
  if (!MEDIA_KINDS.includes(mediaKind)) {
    throw badRequest('mediaKind 只能为 image 或 audio。', undefined, 'invalid-media-kind');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw badRequest('上传内容为空。', undefined, 'empty-media');
  }
  const cleanName = baseName(filename);
  if (!cleanName) throw badRequest('缺少媒体文件名。', undefined, 'invalid-filename');
  if (cleanName.length > 255) throw badRequest('媒体文件名过长（最多 255 字符）。', undefined, 'invalid-filename');
  const ext = extensionOf(cleanName);
  if (mediaKind === 'image') {
    if (!IMAGE_EXTENSIONS.has(ext)) {
      throw badRequest('图片仅支持 png / jpg / jpeg / webp / gif 格式。', undefined, 'unsupported-media');
    }
  } else if (!AUDIO_EXTENSIONS.has(ext)) {
    throw badRequest('音频仅支持 mp3 / wav / m4a 格式。', undefined, 'unsupported-media');
  }
  const maxBytes = MEDIA_MAX_BYTES[mediaKind];
  if (buffer.length > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    throw badRequest(`${mediaKind === 'image' ? '图片' : '音频'}文件过大：上限 ${limitMb} MiB。`, undefined, 'media-too-large');
  }
  const signature = detectSignature(buffer);
  if (!signature || !extensionMatchesSignature(ext, signature)) {
    throw badRequest('文件内容与扩展名不匹配，或不是受支持的媒体格式。', undefined, 'media-signature-mismatch');
  }
  const mime = mediaKind === 'image' ? IMAGE_MEDIA_TYPES[ext] : AUDIO_MEDIA_TYPES[ext];
  return { kind: mediaKind, ext, mime, originalName: cleanName };
}

/* ── asset field validation ──────────────────────────────────────────── */

function checkString(value, field, { max, required = false, trim = false } = {}) {
  if (value === undefined || value === null) {
    if (required) throw badRequest(`缺少字段 ${field}。`, { field });
    return '';
  }
  if (typeof value !== 'string') throw badRequest(`${field} 必须是字符串。`, { field });
  const text = trim ? value.trim() : value;
  if (required && text.trim() === '') throw badRequest(`${field} 不能为空。`, { field });
  if (max !== undefined && text.length > max) {
    throw badRequest(`${field} 超过长度上限（最多 ${max} 字符）。`, { field, max, length: text.length });
  }
  return text;
}

function parseAliases(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('aliases 必须是字符串数组。', { field: 'aliases' });
  const seen = new Set();
  const aliases = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw badRequest('aliases 必须是字符串数组。', { field: 'aliases' });
    const text = raw.trim();
    if (!text || seen.has(text)) continue;
    if (text.length > LIMITS.assetAlias) throw badRequest(`alias 超过长度上限（最多 ${LIMITS.assetAlias} 字符）。`, { field: 'aliases' });
    seen.add(text);
    aliases.push(text);
  }
  if (aliases.length > LIMITS.assetAliases) throw badRequest(`aliases 最多 ${LIMITS.assetAliases} 项。`, { field: 'aliases' });
  return aliases;
}

function parseTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('tags 必须是字符串数组。', { field: 'tags' });
  const seen = new Set();
  const tags = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw badRequest('tags 必须是字符串数组。', { field: 'tags' });
    const text = raw.trim();
    if (!text || seen.has(text)) continue;
    if (text.length > LIMITS.assetTag) throw badRequest(`tag 超过长度上限（最多 ${LIMITS.assetTag} 字符）。`, { field: 'tags' });
    seen.add(text);
    tags.push(text);
  }
  if (tags.length > LIMITS.assetTags) throw badRequest(`tags 最多 ${LIMITS.assetTags} 项。`, { field: 'tags' });
  return tags;
}

function parseFacets(value) {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw badRequest('facets 必须是数组。', { field: 'facets' });
  if (value.length > LIMITS.assetFacets) throw badRequest(`facets 最多 ${LIMITS.assetFacets} 项。`, { field: 'facets' });
  const seen = new Set();
  const facets = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) throw badRequest('facets 的每一项必须是对象。', { field: 'facets' });
    const key = typeof raw.key === 'string' ? raw.key.trim() : '';
    if (!key) throw badRequest('facets[].key 不能为空。', { field: 'facets' });
    if (key.length > LIMITS.assetFacetKey) throw badRequest(`facets[].key 超过长度上限（最多 ${LIMITS.assetFacetKey} 字符）。`, { field: 'facets' });
    if (seen.has(key)) throw badRequest(`facets 中存在重复 key：${key}。`, { field: 'facets', key });
    seen.add(key);
    const label = raw.label === undefined || raw.label === null ? key : raw.label;
    if (typeof label !== 'string') throw badRequest('facets[].label 必须是字符串。', { field: 'facets' });
    const valueText = raw.value === undefined || raw.value === null ? '' : raw.value;
    if (typeof valueText !== 'string') throw badRequest('facets[].value 必须是字符串。', { field: 'facets' });
    if (label.length > LIMITS.assetFacetLabel) throw badRequest(`facets[].label 超过长度上限（最多 ${LIMITS.assetFacetLabel} 字符）。`, { field: 'facets' });
    if (valueText.length > LIMITS.assetFacetValue) throw badRequest(`facets[].value 超过长度上限（最多 ${LIMITS.assetFacetValue} 字符）。`, { field: 'facets' });
    facets.push({ key, label: label.trim() || key, value: valueText });
  }
  return facets;
}

function parseStatus(value, { required = false, fallback = '' } = {}) {
  if (value === undefined || value === null) {
    if (required) throw badRequest('status 不能为空。', { field: 'status' });
    return fallback;
  }
  if (typeof value !== 'string' || !ASSET_STATUSES.includes(value)) {
    throw badRequest('status 只能为 draft / ready / archived。', { field: 'status' });
  }
  return value;
}

/** Fill missing default facets for the asset kind (create only). */
export function withDefaultFacets(kind, facets) {
  const defaults = DEFAULT_FACETS[kind] || [];
  if (facets === undefined) return cloneJson(defaults);
  const present = new Set(facets.map((facet) => facet.key));
  const merged = facets.map((facet) => ({ ...facet }));
  for (const facet of defaults) {
    if (!present.has(facet.key)) merged.push({ ...facet });
  }
  return merged;
}

function normalizeCreate(body) {
  if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
  if (typeof body.kind !== 'string' || !ASSET_KINDS.includes(body.kind)) {
    throw badRequest('kind 必须为 character / scene / prop / style / other 之一。', { field: 'kind' });
  }
  const kind = body.kind;
  const name = checkString(body.name, 'name', { required: true, trim: true, max: LIMITS.assetName });
  const aliases = parseAliases(body.aliases);
  const summary = checkString(body.summary, 'summary', { max: LIMITS.assetSummary });
  const description = checkString(body.description, 'description', { max: LIMITS.assetDescription });
  const facets = withDefaultFacets(kind, parseFacets(body.facets));
  const tags = parseTags(body.tags);
  const status = parseStatus(body.status, { fallback: 'ready' });
  return { kind, name, aliases, summary, description, facets, tags, status };
}

/* ── service ─────────────────────────────────────────────────────────── */

export function createAssetService({ store }) {
  const now = store.now || (() => new Date());

  function timestamp() {
    return nowIso(now);
  }

  function mediaUrl(assetId, mediaId) {
    return `/ai-video-api/media/asset/${assetId}/${mediaId}`;
  }

  /** Build the API view: strips persisted-only fields, adds url/usage. */
  function view(asset, usage = []) {
    if (!asset) return null;
    return {
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      aliases: Array.isArray(asset.aliases) ? [...asset.aliases] : [],
      summary: typeof asset.summary === 'string' ? asset.summary : '',
      description: typeof asset.description === 'string' ? asset.description : '',
      facets: Array.isArray(asset.facets) ? asset.facets.map((facet) => ({ ...facet })) : [],
      media: (Array.isArray(asset.media) ? asset.media : []).map((item) => ({
        ...item,
        url: mediaUrl(asset.id, item.id),
      })),
      tags: Array.isArray(asset.tags) ? [...asset.tags] : [],
      status: asset.status,
      revision: asset.revision,
      createdAt: asset.createdAt,
      updatedAt: asset.updatedAt,
      usage,
    };
  }

  function shotAssetIds(shot) {
    const ids = new Set();
    if (Array.isArray(shot?.characterIds)) for (const id of shot.characterIds) if (typeof id === 'string') ids.add(id);
    if (typeof shot?.sceneId === 'string' && shot.sceneId) ids.add(shot.sceneId);
    if (Array.isArray(shot?.propIds)) for (const id of shot.propIds) if (typeof id === 'string') ids.add(id);
    if (Array.isArray(shot?.extraAssetIds)) for (const id of shot.extraAssetIds) if (typeof id === 'string') ids.add(id);
    if (Array.isArray(shot?.dialogue)) {
      for (const line of shot.dialogue) if (typeof line?.speakerId === 'string' && line.speakerId) ids.add(line.speakerId);
    }
    return ids;
  }

  /** assetId → [{projectId, projectTitle, shotIds}] over every current project. */
  async function buildUsageIndex() {
    const index = new Map();
    const projects = await store.listProjects();
    for (const project of projects) {
      const perAsset = new Map();
      for (const shot of Array.isArray(project.shots) ? project.shots : []) {
        for (const assetId of shotAssetIds(shot)) {
          if (!perAsset.has(assetId)) perAsset.set(assetId, []);
          const list = perAsset.get(assetId);
          if (!list.includes(shot.id)) list.push(shot.id);
        }
      }
      for (const [assetId, shotIds] of perAsset) {
        if (!index.has(assetId)) index.set(assetId, []);
        index.get(assetId).push({ projectId: project.id, projectTitle: project.title, shotIds });
      }
    }
    return index;
  }

  function usageOf(index, assetId) {
    return index.get(assetId) || [];
  }

  async function listViews() {
    const [assets, usage] = await Promise.all([store.listAssets(), buildUsageIndex()]);
    assets.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(a.id).localeCompare(String(b.id)));
    return assets.map((asset) => view(asset, usageOf(usage, asset.id)));
  }

  async function getView(assetId, usageIndex) {
    const asset = await store.readAsset(assetId);
    if (!asset) throw notFound('资产不存在。', 'asset-not-found');
    const usage = usageIndex || (await buildUsageIndex());
    return view(asset, usageOf(usage, asset.id));
  }

  async function getRaw(assetId) {
    const asset = await store.readAsset(assetId);
    if (!asset) throw notFound('资产不存在。', 'asset-not-found');
    return asset;
  }

  /** Create an asset. Caller holds the workspace mutex (or is breakdown apply). */
  async function createAsset(body, { nowOverride } = {}) {
    const fields = normalizeCreate(body);
    const at = nowOverride || timestamp();
    const asset = {
      id: newId('ast'),
      ...fields,
      media: [],
      revision: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.writeAsset(asset);
    return asset;
  }

  /** Create an asset from AI breakdown candidates (draft, no facets defaults filled later). */
  async function createDraftFromCandidate({ kind, name, summary = '', description = '' }) {
    const at = timestamp();
    const asset = {
      id: newId('ast'),
      kind,
      name,
      aliases: [],
      summary,
      description,
      facets: withDefaultFacets(kind, undefined),
      media: [],
      tags: [],
      status: 'draft',
      revision: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.writeAsset(asset);
    return asset;
  }

  async function patchAsset(assetId, body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const asset = await getRaw(assetId);
    if (body.baseRevision !== undefined && body.baseRevision !== null) {
      if (!Number.isInteger(body.baseRevision)) throw badRequest('baseRevision 必须是整数。', { field: 'baseRevision' });
      if (body.baseRevision !== asset.revision) {
        const usage = await buildUsageIndex();
        throw revisionConflict(asset.revision, view(asset, usageOf(usage, asset.id)), '资产');
      }
    }
    if (body.kind !== undefined && body.kind !== asset.kind) {
      throw badRequest('资产类型 kind 创建后不可修改；如需更换类型请新建资产。', { field: 'kind' });
    }
    const next = { ...asset };
    if (body.name !== undefined) next.name = checkString(body.name, 'name', { required: true, trim: true, max: LIMITS.assetName });
    if (body.aliases !== undefined) next.aliases = parseAliases(body.aliases);
    if (body.summary !== undefined) next.summary = checkString(body.summary, 'summary', { max: LIMITS.assetSummary });
    if (body.description !== undefined) next.description = checkString(body.description, 'description', { max: LIMITS.assetDescription });
    if (body.facets !== undefined) {
      const parsed = parseFacets(body.facets);
      next.facets = parsed === undefined ? [] : parsed;
    }
    if (body.tags !== undefined) next.tags = parseTags(body.tags);
    if (body.status !== undefined) next.status = parseStatus(body.status, { required: true });
    next.revision = asset.revision + 1;
    next.updatedAt = timestamp();
    await store.writeAsset(next);
    return next;
  }

  async function deleteAsset(assetId) {
    const asset = await getRaw(assetId);
    const usage = await buildUsageIndex();
    const used = usageOf(usage, assetId);
    if (used.length > 0) {
      throw conflict('资产仍被项目分镜引用，无法删除；请先从分镜解除引用，或改为归档。', { usage: used }, 'asset-in-use');
    }
    await store.deleteAssetDir(asset.id);
    return { deleted: true };
  }

  /* ── media upload / update / delete ────────────────────────────────── */

  async function addMedia(assetId, { mediaKind, filename, role, caption, requestedPrimary, buffer }) {
    const asset = await getRaw(assetId);
    const validated = validateMediaFile({ mediaKind, filename, buffer });
    if (typeof role === 'string' && role.length > LIMITS.mediaRole) throw badRequest(`role 超过长度上限（最多 ${LIMITS.mediaRole} 字符）。`, { field: 'role' });
    if (typeof caption === 'string' && caption.length > LIMITS.mediaCaption) throw badRequest(`caption 超过长度上限（最多 ${LIMITS.mediaCaption} 字符）。`, { field: 'caption' });
    const mediaId = newId('med');
    const at = timestamp();
    const media = {
      id: mediaId,
      kind: validated.kind,
      role: typeof role === 'string' ? role.trim() : '',
      file: `${mediaId}.${validated.ext}`,
      originalName: validated.originalName,
      caption: typeof caption === 'string' ? caption : '',
      primary: false,
      mime: validated.mime,
      bytes: buffer.length,
      createdAt: at,
    };
    const existing = Array.isArray(asset.media) ? asset.media : [];
    const sameKind = existing.filter((item) => item.kind === validated.kind);
    if (requestedPrimary) {
      for (const item of sameKind) item.primary = false;
      media.primary = true;
    } else if (!sameKind.some((item) => item.primary === true)) {
      media.primary = true;
    }
    const next = {
      ...asset,
      media: [...existing, media],
      revision: asset.revision + 1,
      updatedAt: at,
    };
    const mediaDir = store.assetMediaDir(assetId);
    const target = store.assetMediaFile(assetId, media.file);
    await store.ensureDir(mediaDir);
    try {
      await store.atomicWriteFile(target, buffer);
      await store.writeAsset(next);
    } catch (error) {
      await fs.rm(target, { force: true }).catch(() => {});
      throw error;
    }
    return { asset: next, media };
  }

  async function patchMedia(assetId, mediaId, body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const asset = await getRaw(assetId);
    const nextMedia = (Array.isArray(asset.media) ? asset.media : []).map((item) => ({ ...item }));
    const media = nextMedia.find((item) => item.id === mediaId);
    if (!media) throw notFound('媒体不存在。', 'media-not-found');
    if (body.baseRevision !== undefined && body.baseRevision !== null) {
      if (!Number.isInteger(body.baseRevision)) throw badRequest('baseRevision 必须是整数。', { field: 'baseRevision' });
      if (body.baseRevision !== asset.revision) {
        const usage = await buildUsageIndex();
        throw revisionConflict(asset.revision, view(asset, usageOf(usage, asset.id)), '资产');
      }
    }
    if (body.role !== undefined) {
      if (typeof body.role !== 'string') throw badRequest('role 必须是字符串。', { field: 'role' });
      if (body.role.length > LIMITS.mediaRole) throw badRequest(`role 超过长度上限（最多 ${LIMITS.mediaRole} 字符）。`, { field: 'role' });
      media.role = body.role.trim();
    }
    if (body.caption !== undefined) {
      if (typeof body.caption !== 'string') throw badRequest('caption 必须是字符串。', { field: 'caption' });
      if (body.caption.length > LIMITS.mediaCaption) throw badRequest(`caption 超过长度上限（最多 ${LIMITS.mediaCaption} 字符）。`, { field: 'caption' });
      media.caption = body.caption;
    }
    if (body.primary !== undefined) {
      if (typeof body.primary !== 'boolean') throw badRequest('primary 必须是布尔值。', { field: 'primary' });
      if (body.primary) {
        for (const item of nextMedia) {
          if (item.kind === media.kind) item.primary = false;
        }
      }
      media.primary = body.primary;
    }
    const next = {
      ...asset,
      media: nextMedia,
      revision: asset.revision + 1,
      updatedAt: timestamp(),
    };
    await store.writeAsset(next);
    return next;
  }

  async function deleteMedia(assetId, mediaId) {
    const asset = await getRaw(assetId);
    const media = (Array.isArray(asset.media) ? asset.media : []).find((item) => item.id === mediaId);
    if (!media) throw notFound('媒体不存在。', 'media-not-found');
    const remaining = asset.media.filter((item) => item.id !== mediaId).map((item) => ({ ...item }));
    const wasPrimary = media.primary === true;
    if (wasPrimary) {
      const replacement = remaining.find((item) => item.kind === media.kind);
      if (replacement) replacement.primary = true;
    }
    const next = {
      ...asset,
      media: remaining,
      revision: asset.revision + 1,
      updatedAt: timestamp(),
    };
    await store.writeAsset(next);
    if (isSafeFileName(media.file)) {
      await fs.rm(store.assetMediaFile(assetId, media.file), { force: true }).catch(() => {});
    }
    return next;
  }

  /** Resolve an asset media file for HTTP serving. */
  async function mediaForServing(assetId, mediaId) {
    const asset = await store.readAsset(assetId);
    if (!asset) throw notFound('资产不存在。', 'asset-not-found');
    const media = (Array.isArray(asset.media) ? asset.media : []).find((item) => item.id === mediaId);
    if (!media || !isSafeFileName(media.file)) throw notFound('媒体不存在。', 'media-not-found');
    return { media, filePath: store.assetMediaFile(assetId, media.file), mime: media.mime || MIME_BY_EXT[extensionOf(media.file)] || 'application/octet-stream' };
  }

  /** Read bytes for reference images used by generation. */
  async function readMediaBuffer(assetId, mediaId) {
    const { media, filePath } = await mediaForServing(assetId, mediaId);
    const buffer = await fs.readFile(filePath);
    return { buffer, mime: media.mime || 'image/png', ext: extensionOf(media.file), media };
  }

  return {
    view,
    listViews,
    getView,
    getRaw,
    buildUsageIndex,
    usageOf,
    createAsset,
    createDraftFromCandidate,
    patchAsset,
    deleteAsset,
    addMedia,
    patchMedia,
    deleteMedia,
    mediaForServing,
    readMediaBuffer,
    validateMediaFile,
  };
}
