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
  DEFAULT_CONFIG_ID,
  extensionOf,
  isId,
  isPlainObject,
  notFound,
  nowIso,
  revisionConflict,
  newId,
} from './common.js';
import {
  effectiveDefaultReferenceImageMediaIds,
  effectiveVariantReferenceImageMediaIds,
  imageMediaIdSet,
  isDefaultReferenceManual,
  resolveFacetValues,
  variantUsageView,
} from './assetconfig.js';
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

/** Normalize one tag: trim, collapse internal whitespace, drop empties (case preserved). */
export function normalizeTag(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function parseTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('tags 必须是字符串数组。', { field: 'tags' });
  const seen = new Set();
  const tags = [];
  for (const raw of value) {
    if (typeof raw !== 'string') throw badRequest('tags 必须是字符串数组。', { field: 'tags' });
    const text = normalizeTag(raw);
    if (!text) continue;
    if (text.length > LIMITS.assetTag) throw badRequest(`tag 超过长度上限（最多 ${LIMITS.assetTag} 字符）。`, { field: 'tags' });
    // Case-insensitive de-dupe; the first display casing wins.
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(text);
  }
  if (tags.length > LIMITS.assetTags) throw badRequest(`tags 最多 ${LIMITS.assetTags} 项。`, { field: 'tags' });
  return tags;
}

/** Derive the global tag directory (all assets, archived included) from raw assets. */
export function buildTagDirectory(assets) {
  const byKey = new Map();
  for (const asset of Array.isArray(assets) ? assets : []) {
    const seenKeys = new Set();
    for (const raw of Array.isArray(asset?.tags) ? asset.tags : []) {
      const display = normalizeTag(raw);
      if (!display) continue;
      const key = display.toLowerCase();
      if (seenKeys.has(key)) continue; // one asset counts once per normalized tag
      seenKeys.add(key);
      let entry = byKey.get(key);
      if (!entry) {
        entry = { count: 0, displays: new Map() };
        byKey.set(key, entry);
      }
      entry.count += 1;
      entry.displays.set(display, (entry.displays.get(display) || 0) + 1);
    }
  }
  const tags = [];
  for (const entry of byKey.values()) {
    // Display casing = the most frequent spelling; tie → code-point smaller.
    let name = '';
    let best = -1;
    for (const [display, count] of entry.displays) {
      if (count > best || (count === best && display < name)) {
        best = count;
        name = display;
      }
    }
    tags.push({ name, count: entry.count });
  }
  tags.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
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

/* ── M1.6: reference sets & named variants ───────────────────────────── */

function parseImageMediaIdList(value, { field, asset }) {
  if (!Array.isArray(value)) {
    throw badRequest(`${field} 必须是图片媒体 ID 数组。`, { field });
  }
  const valid = imageMediaIdSet(asset);
  const seen = new Set();
  const out = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw) {
      throw badRequest(`${field} 必须是字符串数组。`, { field });
    }
    if (!valid.has(raw)) {
      throw badRequest(`${field} 中的媒体 ${raw} 不是该资产的现有图片素材。`, { field, mediaId: raw });
    }
    if (seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

/**
 * Parse `defaultReferenceImageMediaIds`:
 *   undefined → field absent (keep current state; on create = legacy fallback)
 *   null      → clear manual fixation (delete stored field, fall back to primary)
 *   array     → manual fixed set (validated against existing image media)
 */
function parseDefaultReferenceInput(value, asset) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Array.isArray(value)) {
    throw badRequest('defaultReferenceImageMediaIds 必须为图片媒体 ID 数组或 null。', {
      field: 'defaultReferenceImageMediaIds',
    });
  }
  return parseImageMediaIdList(value, { field: 'defaultReferenceImageMediaIds', asset });
}

/**
 * Build a complete facet-value object for one variant against the shared
 * facets: missing keys get the facet default, unknown keys are dropped.
 * Strict for submitted variants; tolerant for existing/corrupt data
 * (non-string values fall back to the default instead of throwing).
 */
function buildVariantFacetValues(facets, rawFacetValues, { field, tolerant = false } = {}) {
  let source = rawFacetValues;
  if (source === undefined || source === null) source = {};
  if (!isPlainObject(source)) {
    if (tolerant) source = {};
    else throw badRequest(`${field} 必须是对象。`, { field });
  }
  const values = {};
  for (const facet of facets) {
    const raw = source[facet.key];
    if (raw === undefined || raw === null) {
      values[facet.key] = facet.value;
      continue;
    }
    if (typeof raw !== 'string') {
      if (tolerant) {
        values[facet.key] = facet.value;
        continue;
      }
      throw badRequest(`${field}.${facet.key} 必须是字符串。`, { field: `${field}.${facet.key}` });
    }
    if (raw.length > LIMITS.assetFacetValue) {
      if (tolerant) {
        values[facet.key] = facet.value;
        continue;
      }
      throw badRequest(`${field}.${facet.key} 超过长度上限（最多 ${LIMITS.assetFacetValue} 字符）。`, {
        field: `${field}.${facet.key}`,
      });
    }
    values[facet.key] = raw;
  }
  return values;
}

/**
 * Parse the full submitted `variants` array. Existing ids are preserved as
 * updates; a new (valid) id creates a variant; a missing id is allocated by
 * the server for old-client compatibility. Order follows the array.
 */
function parseVariants(value, { facets, asset }) {
  if (!Array.isArray(value)) throw badRequest('variants 必须是数组。', { field: 'variants' });
  if (value.length > LIMITS.assetVariants) {
    throw badRequest(`variants 最多 ${LIMITS.assetVariants} 项。`, { field: 'variants', max: LIMITS.assetVariants });
  }
  const seenIds = new Set();
  const seenNames = new Set();
  const out = [];
  for (const [index, raw] of value.entries()) {
    const field = `variants[${index}]`;
    if (!isPlainObject(raw)) throw badRequest(`${field} 必须是对象。`, { field });
    let id;
    if (raw.id === undefined || raw.id === null || raw.id === '') {
      // Compatibility fallback for old clients; the current client always
      // carries a stable client-generated `var_...` id.
      do {
        id = newId('var');
      } while (seenIds.has(id));
    } else {
      if (typeof raw.id !== 'string' || !isId('var', raw.id)) {
        throw badRequest(`${field}.id 不合法：需为 var_ 前缀的配置 ID（字母/数字/_/-，总长不超过 83）。`, {
          field: `${field}.id`,
        });
      }
      id = raw.id;
      if (seenIds.has(id)) {
        throw badRequest(`variants 中存在重复的配置 ID：${id}。`, { field: 'variants', variantId: id });
      }
    }
    seenIds.add(id);

    if (typeof raw.name !== 'string') throw badRequest(`${field}.name 必须是字符串。`, { field: `${field}.name` });
    const name = raw.name.replace(/\s+/g, ' ').trim();
    if (!name) throw badRequest(`${field}.name 不能为空。`, { field: `${field}.name` });
    if (name.length > LIMITS.variantName) {
      throw badRequest(`${field}.name 超过长度上限（最多 ${LIMITS.variantName} 字符）。`, { field: `${field}.name` });
    }
    const nameKey = name.toLowerCase();
    if (nameKey === '默认' || nameKey === 'default') {
      throw badRequest(`${field}.name 不能与默认配置同名（「默认」/ default）。`, { field: `${field}.name` });
    }
    if (seenNames.has(nameKey)) {
      throw badRequest(`variants 中存在重复的配置名称：${name}。`, { field: 'variants', name });
    }
    seenNames.add(nameKey);

    let description = raw.description === undefined || raw.description === null ? '' : raw.description;
    if (typeof description !== 'string') {
      throw badRequest(`${field}.description 必须是字符串。`, { field: `${field}.description` });
    }
    if (description.length > LIMITS.variantDescription) {
      throw badRequest(`${field}.description 超过长度上限（最多 ${LIMITS.variantDescription} 字符）。`, {
        field: `${field}.description`,
      });
    }

    const variant = {
      id,
      name,
      description,
      facetValues: buildVariantFacetValues(facets, raw.facetValues, { field: `${field}.facetValues` }),
    };
    // Optional: absent/null → fall back to the default config's effective set;
    // an array (including []) is explicit.
    if (raw.referenceImageMediaIds !== undefined && raw.referenceImageMediaIds !== null) {
      variant.referenceImageMediaIds = parseImageMediaIdList(raw.referenceImageMediaIds, {
        field: `${field}.referenceImageMediaIds`,
        asset,
      });
    }
    out.push(variant);
  }
  return out;
}

/**
 * Reconcile stored variants with the current shared facets when the caller
 * did not submit `variants` (e.g. only facets/description/tags changed):
 * new keys get defaults, removed keys drop, unknown keys drop; explicit
 * reference arrays stay explicit (filtered to existing images) and absent
 * arrays stay absent (fallback).
 */
function reconcileVariants(existingVariants, facets, asset) {
  const out = [];
  for (const raw of Array.isArray(existingVariants) ? existingVariants : []) {
    if (!isPlainObject(raw) || typeof raw.id !== 'string' || !isId('var', raw.id)) continue;
    const variant = {
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : raw.id,
      description: typeof raw.description === 'string' ? raw.description : '',
      facetValues: buildVariantFacetValues(facets, isPlainObject(raw.facetValues) ? raw.facetValues : {}, {
        field: `variants.${raw.id}.facetValues`,
        tolerant: true,
      }),
    };
    if (Array.isArray(raw.referenceImageMediaIds)) {
      variant.referenceImageMediaIds = effectiveFilterExistingImages(asset, raw.referenceImageMediaIds);
    }
    out.push(variant);
  }
  return out;
}

function effectiveFilterExistingImages(asset, value) {
  const valid = imageMediaIdSet(asset);
  const seen = new Set();
  const out = [];
  for (const raw of Array.isArray(value) ? value : []) {
    if (typeof raw !== 'string' || !valid.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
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
  // New assets have no media yet: reference sets can only be empty arrays
  // (or absent). `null` for the default set is equivalent to absent (fallback).
  const emptyAsset = { media: [] };
  const defaultRefs = parseDefaultReferenceInput(body.defaultReferenceImageMediaIds, emptyAsset);
  const variants = body.variants === undefined ? [] : parseVariants(body.variants, { facets, asset: emptyAsset });
  const fields = { kind, name, aliases, summary, description, facets, tags, status, variants };
  if (Array.isArray(defaultRefs)) fields.defaultReferenceImageMediaIds = defaultRefs;
  return fields;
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

  /**
   * Build the API view: strips persisted-only fields, adds url/usage and the
   * M1.6 effective config/reference fields.
   *
   * - `defaultReferenceImageMediaIds` is always the EFFECTIVE set: manual array
   *   when stored (even `[]`), otherwise legacy image `media[].primary` fallback.
   * - `defaultReferenceImageMediaIdsManual` says whether it is manually fixed.
   * - each variant's `referenceImageMediaIds` is its effective set (explicit
   *   array or fallback to the default effective set) and `facetValues` is
   *   completed against the current shared facets.
   * - `variantUsage` is `{[variantId]: {projects, shots}}` for every variant.
   */
  function view(asset, usage = [], variantUsage = null) {
    if (!asset) return null;
    const variants = (Array.isArray(asset.variants) ? asset.variants : [])
      .filter((variant) => variant && typeof variant === 'object' && typeof variant.id === 'string' && variant.id)
      .map((variant) => ({
        id: variant.id,
        name: typeof variant.name === 'string' ? variant.name : variant.id,
        description: typeof variant.description === 'string' ? variant.description : '',
        facetValues: resolveFacetValues(asset, variant),
        referenceImageMediaIds: effectiveVariantReferenceImageMediaIds(asset, variant),
      }));
    const usageMap = variantUsage && typeof variantUsage === 'object' && !Array.isArray(variantUsage) ? variantUsage : null;
    const completeVariantUsage = {};
    for (const variant of variants) {
      const entry = usageMap ? usageMap[variant.id] : null;
      completeVariantUsage[variant.id] = {
        projects: Number.isInteger(entry?.projects) ? entry.projects : 0,
        shots: Number.isInteger(entry?.shots) ? entry.shots : 0,
      };
    }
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
      defaultReferenceImageMediaIds: effectiveDefaultReferenceImageMediaIds(asset),
      defaultReferenceImageMediaIdsManual: isDefaultReferenceManual(asset),
      variants,
      variantUsage: completeVariantUsage,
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

  /**
   * Build both usage indexes in one scan:
   *   assetUsage:   assetId → [{projectId, projectTitle, shotIds}]
   *   variantUsage: assetId → Map(variantId → [{projectId, projectTitle, shotIds}])
   */
  async function buildUsageIndexes() {
    const assetIndex = new Map();
    const variantIndex = new Map();
    const projects = await store.listProjects();
    for (const project of projects) {
      const perAsset = new Map();
      const perVariant = new Map(); // assetId → Map(variantId → shotIds)
      for (const shot of Array.isArray(project.shots) ? project.shots : []) {
        for (const assetId of shotAssetIds(shot)) {
          if (!perAsset.has(assetId)) perAsset.set(assetId, []);
          const list = perAsset.get(assetId);
          if (!list.includes(shot.id)) list.push(shot.id);
        }
        const selected = shot?.assetVariants && isPlainObject(shot.assetVariants) ? shot.assetVariants : {};
        for (const [assetId, variantId] of Object.entries(selected)) {
          if (typeof variantId !== 'string' || !variantId || variantId === DEFAULT_CONFIG_ID) continue;
          if (!perVariant.has(assetId)) perVariant.set(assetId, new Map());
          const byVariant = perVariant.get(assetId);
          if (!byVariant.has(variantId)) byVariant.set(variantId, []);
          const shotIds = byVariant.get(variantId);
          if (!shotIds.includes(shot.id)) shotIds.push(shot.id);
        }
      }
      for (const [assetId, shotIds] of perAsset) {
        if (!assetIndex.has(assetId)) assetIndex.set(assetId, []);
        assetIndex.get(assetId).push({ projectId: project.id, projectTitle: project.title, shotIds });
      }
      for (const [assetId, byVariant] of perVariant) {
        if (!variantIndex.has(assetId)) variantIndex.set(assetId, new Map());
        const target = variantIndex.get(assetId);
        for (const [variantId, shotIds] of byVariant) {
          if (!target.has(variantId)) target.set(variantId, []);
          target.get(variantId).push({ projectId: project.id, projectTitle: project.title, shotIds });
        }
      }
    }
    return { assetIndex, variantIndex };
  }

  /** assetId → [{projectId, projectTitle, shotIds}] over every current project. */
  async function buildUsageIndex() {
    return (await buildUsageIndexes()).assetIndex;
  }

  /** assetId → Map(variantId → [{projectId, projectTitle, shotIds}]). */
  async function buildVariantUsageIndex() {
    return (await buildUsageIndexes()).variantIndex;
  }

  function usageOf(index, assetId) {
    return index.get(assetId) || [];
  }

  function variantUsageFor(asset, variantIndex) {
    const perAsset = variantIndex instanceof Map ? variantIndex.get(asset.id) : null;
    return variantUsageView(asset, perAsset || new Map());
  }

  async function viewFor(asset) {
    const { assetIndex, variantIndex } = await buildUsageIndexes();
    return view(asset, usageOf(assetIndex, asset.id), variantUsageFor(asset, variantIndex));
  }

  async function listViews() {
    const [assets, indexes] = await Promise.all([store.listAssets(), buildUsageIndexes()]);
    assets.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(a.id).localeCompare(String(b.id)));
    return assets.map((asset) =>
      view(asset, usageOf(indexes.assetIndex, asset.id), variantUsageFor(asset, indexes.variantIndex)),
    );
  }

  async function getView(assetId, usageIndex) {
    const asset = await store.readAsset(assetId);
    if (!asset) throw notFound('资产不存在。', 'asset-not-found');
    if (usageIndex && !(usageIndex instanceof Map)) {
      return view(asset, usageOf(usageIndex, asset.id));
    }
    return viewFor(asset);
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
      variants: [],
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
        throw revisionConflict(asset.revision, await viewFor(asset), '资产');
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
    let effectiveFacets = Array.isArray(asset.facets) ? asset.facets.map((facet) => ({ ...facet })) : [];
    if (body.facets !== undefined) {
      const parsed = parseFacets(body.facets);
      effectiveFacets = parsed === undefined ? [] : parsed;
    }
    next.facets = effectiveFacets;
    if (body.tags !== undefined) next.tags = parseTags(body.tags);
    if (body.status !== undefined) next.status = parseStatus(body.status, { required: true });

    // Default config reference set (M1.6): array → manual fixed; null → clear
    // manual fixation (fallback to legacy primary); omitted → keep state.
    const defaultRefs = parseDefaultReferenceInput(body.defaultReferenceImageMediaIds, asset);
    if (defaultRefs === null) {
      delete next.defaultReferenceImageMediaIds;
    } else if (defaultRefs !== undefined) {
      next.defaultReferenceImageMediaIds = defaultRefs;
    }

    // Named configs (full replacement array). Removing a variant that is still
    // selected by any shot is rejected atomically (409 variant-in-use) before
    // any write; `baseRevision` is not consumed on failure.
    let nextVariants;
    if (body.variants !== undefined) {
      nextVariants = parseVariants(body.variants, { facets: effectiveFacets, asset });
      const existingVariants = (Array.isArray(asset.variants) ? asset.variants : []).filter(
        (variant) => variant && typeof variant === 'object' && typeof variant.id === 'string',
      );
      const nextIds = new Set(nextVariants.map((variant) => variant.id));
      const removed = existingVariants.filter((variant) => !nextIds.has(variant.id));
      if (removed.length > 0) {
        const usageIndex = await buildVariantUsageIndex();
        const perAsset = usageIndex.get(asset.id) || new Map();
        const blocked = [];
        for (const variant of removed) {
          const references = perAsset.get(variant.id) || [];
          if (references.length === 0) continue;
          const projectIds = [];
          const shotIds = [];
          for (const reference of references) {
            if (!projectIds.includes(reference.projectId)) projectIds.push(reference.projectId);
            for (const shotId of reference.shotIds) if (!shotIds.includes(shotId)) shotIds.push(shotId);
          }
          blocked.push({
            variantId: variant.id,
            variantName: typeof variant.name === 'string' && variant.name ? variant.name : variant.id,
            projects: references.length,
            shots: shotIds.length,
            projectIds,
            shotIds,
          });
        }
        if (blocked.length > 0) {
          const names = blocked.map((entry) => `「${entry.variantName}」`).join('、');
          const projectCount = new Set(blocked.flatMap((entry) => entry.projectIds)).size;
          const shotCount = new Set(blocked.flatMap((entry) => entry.shotIds)).size;
          const projectIds = [];
          const shotIds = [];
          for (const entry of blocked) {
            for (const projectId of entry.projectIds) if (!projectIds.includes(projectId)) projectIds.push(projectId);
            for (const shotId of entry.shotIds) if (!shotIds.includes(shotId)) shotIds.push(shotId);
          }
          const details = { assetId: asset.id, assetName: asset.name || asset.id, variants: blocked, projectIds, shotIds };
          if (blocked.length === 1) {
            details.variantId = blocked[0].variantId;
            details.variantName = blocked[0].variantName;
          }
          throw conflict(
            `无法删除配置：配置${names}正被 ${projectCount} 个项目的 ${shotCount} 个镜头使用；请先在分镜中改选默认或其他配置。`,
            details,
            'variant-in-use',
          );
        }
      }
    } else {
      // Facets may have changed: reconcile every stored variant's values
      // (new keys → default; removed keys dropped; unknown keys dropped).
      nextVariants = reconcileVariants(asset.variants, effectiveFacets, asset);
    }
    next.variants = nextVariants;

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
        throw revisionConflict(asset.revision, await viewFor(asset), '资产');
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
    // M1.6: remove the deleted media id from manual default/variant reference
    // sets. Absent (fallback) fields stay absent so legacy primary fallback
    // keeps working; explicit arrays that become empty stay `[]` ("none").
    if (Array.isArray(asset.defaultReferenceImageMediaIds)) {
      next.defaultReferenceImageMediaIds = asset.defaultReferenceImageMediaIds.filter((id) => id !== mediaId);
    }
    if (Array.isArray(asset.variants)) {
      next.variants = asset.variants.map((variant) => {
        if (!variant || typeof variant !== 'object' || !Array.isArray(variant.referenceImageMediaIds)) return variant;
        return { ...variant, referenceImageMediaIds: variant.referenceImageMediaIds.filter((id) => id !== mediaId) };
      });
    }
    await store.writeAsset(next);
    if (isSafeFileName(media.file)) {
      await fs.rm(store.assetMediaFile(assetId, media.file), { force: true }).catch(() => {});
    }
    return next;
  }

  /* ── M1.6: tags directory & global tag removal ─────────────────────── */

  async function listTags() {
    const assets = await store.listAssets();
    return { tags: buildTagDirectory(assets) };
  }

  /**
   * Remove one tag from every asset (case-insensitive, normalized match).
   * Only matching tags are removed; other tags keep their stored spelling.
   * Affected assets get revision+1/updatedAt; assets themselves are never
   * deleted. Returns `{ tag, removedFrom, assets }` where `assets` is the
   * full updated asset view list. Caller holds the workspace mutex.
   */
  async function removeTag(body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const display = normalizeTag(body.name);
    if (!display) throw badRequest('name 不能为空。', { field: 'name' });
    if (display.length > LIMITS.assetTag) {
      throw badRequest(`name 超过长度上限（最多 ${LIMITS.assetTag} 字符）。`, { field: 'name' });
    }
    const key = display.toLowerCase();
    const assets = await store.listAssets();
    const at = timestamp();
    const planned = [];
    const removedDisplays = new Map();
    for (const asset of assets) {
      const tags = Array.isArray(asset.tags) ? asset.tags : [];
      const remaining = [];
      let changed = false;
      for (const raw of tags) {
        const normalized = normalizeTag(raw);
        if (normalized && normalized.toLowerCase() === key) {
          removedDisplays.set(normalized, (removedDisplays.get(normalized) || 0) + 1);
          changed = true;
        } else {
          remaining.push(raw);
        }
      }
      if (!changed) continue;
      planned.push({
        previous: asset,
        next: { ...asset, tags: remaining, revision: asset.revision + 1, updatedAt: at },
      });
    }
    // Display name of the removed tag: most frequent removed spelling, tie →
    // code-point smaller; falls back to the normalized request when unmatched.
    let tagName = display;
    let best = -1;
    for (const [name, count] of removedDisplays) {
      if (count > best || (count === best && name < tagName)) {
        best = count;
        tagName = name;
      }
    }
    const written = [];
    try {
      for (const entry of planned) {
        await store.writeAsset(entry.next);
        written.push(entry.previous);
      }
    } catch (error) {
      for (const previous of written) {
        try {
          await store.writeAsset(previous);
        } catch {
          /* best-effort rollback */
        }
      }
      throw error;
    }
    return { tag: tagName, removedFrom: planned.length, assets: await listViews() };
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
    viewFor,
    listViews,
    getView,
    getRaw,
    buildUsageIndex,
    buildUsageIndexes,
    buildVariantUsageIndex,
    usageOf,
    variantUsageFor,
    listTags,
    removeTag,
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
