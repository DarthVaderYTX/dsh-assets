/* ── core ──────────────────────────────────────────────────────────────
 * Pure helpers shared by the tabs: asset references, shot operations, the
 * timeline layout, error formatting, and the auto-save queue.
 */
const AVS_SHOT_MIN = 1;
const AVS_SHOT_MAX = 30;
const AVS_UNDO_LIMIT = 30;
const AVS_SAVE_DEBOUNCE_MS = 600;
const AVS_POLL_MS = 2000;

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function uid(prefix) {
  let body = '';
  try {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') body = crypto.randomUUID();
  } catch {
    body = '';
  }
  if (!body) {
    body = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
      const rand = (Math.random() * 16) | 0;
      const value = char === 'x' ? rand : (rand & 0x3) | 0x8;
      return value.toString(16);
    });
  }
  return prefix + body;
}

function clampNumber(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return false;
  }
  return true;
}

function errMessage(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return String(error);
}

function isConflictError(error) {
  return Boolean(error && (error.status === 409 || error.code === 'revision-conflict' || error.code === 'asset-revision-conflict'));
}

/** Readable error text that keeps server details (e.g. 422 per-shot errors). */
function formatApiError(error) {
  let message = errMessage(error);
  const details = error && error.details;
  const parts = [];
  if (details) {
    if (Array.isArray(details)) {
      for (const item of details) {
        if (item && Array.isArray(item.errors)) {
          for (const entry of item.errors) if (typeof entry === 'string' && entry) parts.push(entry);
        }
      }
    } else if (Array.isArray(details.errors)) {
      for (const entry of details.errors) if (typeof entry === 'string' && entry) parts.push(entry);
    } else if (typeof details.errors === 'string' && details.errors) {
      parts.push(details.errors);
    }
  }
  const extra = parts.filter((entry) => message.indexOf(entry) === -1);
  if (extra.length) message += ' — ' + extra.join('; ');
  return message;
}

function fmtDateTime(value) {
  const text = String(value || '').trim();
  if (!text) return '—';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.slice(0, 16);
  try {
    return date.toLocaleString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function fmtClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return String(minutes).padStart(2, '0') + ':' + String(rest).padStart(2, '0');
}

function fmtElapsed(ms) {
  const seconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return minutes + ':' + String(rest).padStart(2, '0');
}

function fmtBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

function guessMime(filename) {
  const ext = String(filename || '').toLowerCase().split('.').pop();
  const table = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
  };
  return table[ext] || 'application/octet-stream';
}

function nowIso() {
  return new Date().toISOString();
}

/* ── localized labels (all keys are literal so the smoke test can audit them) ── */
function shotStatusLabel(t, key) {
  switch (key) {
    case 'queued':
      return t('statusQueued');
    case 'keyframe':
      return t('statusKeyframe');
    case 'video':
      return t('statusVideo');
    case 'done':
      return t('statusDone');
    case 'failed':
      return t('statusFailed');
    case 'cancelled':
      return t('statusCancelled');
    case 'changed':
      return t('statusChanged');
    default:
      return t('statusNotGenerated');
  }
}

function shotStatusTone(key) {
  switch (key) {
    case 'queued':
    case 'keyframe':
    case 'video':
      return 'brand';
    case 'done':
      return 'success';
    case 'failed':
      return 'error';
    case 'changed':
      return 'warn';
    default:
      return 'idle';
  }
}

function assetKindLabel(t, kind) {
  switch (kind) {
    case 'character':
      return t('kindCharacter');
    case 'scene':
      return t('kindScene');
    case 'prop':
      return t('kindProp');
    case 'style':
      return t('kindStyle');
    default:
      return t('kindOther');
  }
}

function assetStatusLabel(t, status) {
  switch (status) {
    case 'draft':
      return t('assetStatusDraft');
    case 'archived':
      return t('assetStatusArchived');
    default:
      return t('assetStatusReady');
  }
}

function generationModeLabel(t, mode) {
  return mode === 'direct' ? t('modeDirect') : t('modeKeyframe');
}

function saveStatusLabel(t, status) {
  switch (status) {
    case 'dirty':
      return t('savePending');
    case 'saving':
      return t('saveSaving');
    case 'error':
      return t('saveFailed');
    case 'conflict':
      return t('saveConflict');
    default:
      return t('saveSaved');
  }
}

function jobStageLabel(t, job) {
  if (!job) return '';
  if (job.status === 'queued') return t('jobQueued');
  if (job.stage === 'video') return t('jobVideo');
  if (job.stage === 'done') return t('jobDone');
  return t('jobKeyframe');
}

/* ── jobs and generations ────────────────────────────────────────────── */
function isActiveJob(job) {
  return Boolean(job && (job.status === 'queued' || job.status === 'running'));
}

function jobErrorText(job) {
  if (!job || job.error === null || job.error === undefined) return '';
  if (typeof job.error === 'string') return job.error;
  if (typeof job.error.message === 'string') return job.error.message;
  return String(job.error);
}

function sortJobsDesc(list) {
  return (Array.isArray(list) ? list : [])
    .slice()
    .sort((a, b) => String((b && b.createdAt) || '').localeCompare(String((a && a.createdAt) || '')));
}

function mergeJobs(current, incoming) {
  const map = new Map();
  for (const job of Array.isArray(current) ? current : []) if (job && job.id) map.set(job.id, job);
  for (const job of Array.isArray(incoming) ? incoming : []) if (job && job.id) map.set(job.id, job);
  return sortJobsDesc(Array.from(map.values()));
}

function activeJobForShot(jobs, shotId) {
  const matches = (Array.isArray(jobs) ? jobs : []).filter((job) => job && job.shotId === shotId && isActiveJob(job));
  if (!matches.length) return null;
  return matches.find((job) => job.status === 'running') || sortJobsDesc(matches)[0];
}

function latestJobForShot(jobs, shotId) {
  const matches = (Array.isArray(jobs) ? jobs : []).filter((job) => job && job.shotId === shotId);
  if (!matches.length) return null;
  return sortJobsDesc(matches)[0];
}

function shotGenerations(generations, shotId) {
  if (!generations || typeof generations !== 'object') return [];
  const list = generations[shotId];
  return Array.isArray(list) ? list : [];
}

function activeGeneration(generations, shotId, kind) {
  return shotGenerations(generations, shotId).find((generation) => generation && generation.kind === kind && generation.active) || null;
}

/**
 * Derive the card/panel status from jobs, generations and the stale flag:
 * active job > latest failed/cancelled job > active video (stale => changed) > none.
 */
function deriveShotStatus(shot, jobs, generations) {
  const shotId = shot && shot.id;
  const video = activeGeneration(generations, shotId, 'video');
  const keyframe = activeGeneration(generations, shotId, 'keyframe');
  const active = activeJobForShot(jobs, shotId);
  if (active) {
    let key = 'keyframe';
    if (active.status === 'queued') key = 'queued';
    else if (active.stage === 'video') key = 'video';
    return { key, job: active, video, keyframe };
  }
  const latest = latestJobForShot(jobs, shotId);
  if (latest && (latest.status === 'failed' || latest.status === 'cancelled')) {
    return { key: latest.status === 'cancelled' ? 'cancelled' : 'failed', job: latest, video, keyframe };
  }
  if (video) return { key: video.stale ? 'changed' : 'done', job: latest, video, keyframe };
  return { key: 'not_generated', job: latest, video: null, keyframe };
}

function generationVideoUrl(generation) {
  if (!generation || !Array.isArray(generation.files)) return '';
  const file = generation.files.find((entry) => entry && entry.kind === 'video') || generation.files[0];
  return file && file.url ? file.url : '';
}

function generationImageUrl(generation) {
  if (!generation || !Array.isArray(generation.files)) return '';
  const file = generation.files.find((entry) => entry && entry.kind === 'image') || generation.files[0];
  return file && file.url ? file.url : '';
}

function generationThumbUrl(generation) {
  if (!generation) return '';
  if (generation.kind === 'video') return generation.posterUrl || '';
  return generationImageUrl(generation);
}

/* ── M1.5 duration modes + effective timeline duration ───────────────── */
function shotDurationMode(shot) {
  return shot && shot.durationMode === 'auto' ? 'auto' : 'fixed';
}

function normalizeShotDurationMode(shot) {
  if (!shot) return shot;
  const mode = shotDurationMode(shot);
  return shot.durationMode === mode ? shot : Object.assign({}, shot, { durationMode: mode });
}

/** Actual duration of a video generation, from its video file metadata (seconds > 0) or null. */
function activeVideoFileDuration(generation) {
  if (!generation || generation.kind !== 'video' || !Array.isArray(generation.files)) return null;
  const file = generation.files.find((entry) => entry && entry.kind === 'video') || generation.files[0];
  if (!file) return null;
  const seconds = Number(file.durationSec);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

/**
 * Timeline duration info for a shot. The active video's actual length wins;
 * otherwise the planned (or auto-estimated) duration is used.
 * `differs` surfaces a plan/actual mismatch on the card.
 */
function shotDurationInfo(shot, generations) {
  const video = activeGeneration(generations, shot && shot.id, 'video');
  const actual = activeVideoFileDuration(video);
  const planned = clampNumber(Math.round(Number(shot && shot.plannedDurationSec) || AVS_SHOT_MIN), AVS_SHOT_MIN, AVS_SHOT_MAX);
  const effective = actual !== null ? actual : planned;
  return {
    mode: shotDurationMode(shot),
    planned,
    actual,
    effective,
    hasActiveVideo: Boolean(video),
    differs: actual !== null && Math.abs(actual - planned) > 1e-6,
    video,
  };
}

function timelineDurationSec(shot, generations) {
  return shotDurationInfo(shot, generations).effective;
}

/** Effective timeline layout: segments accumulate effective durations (may be fractional). */
function computeTimelineSegments(shots, generations) {
  const list = Array.isArray(shots) ? shots : [];
  const segments = [];
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const shot = list[index];
    const info = shotDurationInfo(shot, generations);
    const duration = Math.max(0.1, info.effective);
    segments.push({ shot, index, start, end: start + duration, duration, info });
    start += duration;
  }
  return { segments, totalDuration: start };
}

/** Segment containing `time`: [start, end); exactly `total` maps to the last segment. */
function segmentAtTime(segments, time) {
  const list = Array.isArray(segments) ? segments : [];
  if (!list.length) return null;
  const target = Math.max(0, Number(time) || 0);
  for (const segment of list) {
    if (target < segment.end - 1e-9) return segment;
  }
  return list[list.length - 1];
}

/** First segment with an active video at/after `fromTime` (used for auto-skip + wrap-around play). */
function nextPlayableSegment(segments, generations, fromTime) {
  const list = Array.isArray(segments) ? segments : [];
  const from = Number(fromTime);
  for (const segment of list) {
    if (segment.end <= from + 1e-6) continue;
    if (!activeGeneration(generations, segment.shot.id, 'video')) continue;
    const offset = Math.max(0, from - segment.start);
    if (offset >= segment.duration - 0.02) continue;
    return { segment, offset };
  }
  return null;
}

/** Resize is only allowed for fixed-duration shots that have no active video yet. */
function canResizeShot(shot, generations) {
  if (shotDurationMode(shot) !== 'fixed') return false;
  return !activeGeneration(generations, shot && shot.id, 'video');
}

/** Compact duration label, e.g. 6s / 6.4s. */
function fmtSeconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '0s';
  const rounded = Math.round(number * 10) / 10;
  return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + 's';
}

/* ── asset library helpers ───────────────────────────────────────────── */
const AVS_ASSET_KINDS = ['character', 'scene', 'prop', 'style', 'other'];

const AVS_DEFAULT_FACETS = {
  character: [
    { key: 'appearance', labelKey: 'facetAppearance' },
    { key: 'costume', labelKey: 'facetCostume' },
    { key: 'personality', labelKey: 'facetPersonality' },
    { key: 'features', labelKey: 'facetFeatures' },
    { key: 'voice', labelKey: 'facetVoice' },
  ],
  scene: [
    { key: 'environment', labelKey: 'facetEnvironment' },
    { key: 'time', labelKey: 'facetTime' },
    { key: 'lighting', labelKey: 'facetLighting' },
    { key: 'atmosphere', labelKey: 'facetAtmosphere' },
    { key: 'composition', labelKey: 'facetComposition' },
  ],
  prop: [
    { key: 'form', labelKey: 'facetForm' },
    { key: 'material', labelKey: 'facetMaterial' },
    { key: 'scale', labelKey: 'facetScale' },
    { key: 'state', labelKey: 'facetState' },
    { key: 'usage', labelKey: 'facetUsage' },
  ],
  style: [
    { key: 'style', labelKey: 'facetStyle' },
    { key: 'render', labelKey: 'facetRender' },
    { key: 'color', labelKey: 'facetColor' },
    { key: 'camera', labelKey: 'facetCamera' },
  ],
  other: [],
};

function defaultFacetRows(t, kind) {
  const list = AVS_DEFAULT_FACETS[kind] || [];
  return list.map((entry) => ({ key: entry.key, label: t(entry.labelKey), value: '' }));
}

function indexAssets(assets) {
  const map = {};
  for (const asset of Array.isArray(assets) ? assets : []) if (asset && asset.id) map[asset.id] = asset;
  return map;
}

function assetImageList(asset) {
  if (!asset || !Array.isArray(asset.media)) return [];
  return asset.media.filter((media) => media && media.kind === 'image');
}

/* ── M1.6 tags / named variants / configurable reference sets ─────────── */
const AVS_MAX_ASSET_TAGS = 100;
const AVS_MAX_TAG_LENGTH = 80;
const AVS_MAX_VARIANTS = 20;
const AVS_MAX_VARIANT_NAME = 80;
const AVS_MAX_VARIANT_DESCRIPTION = 10000;

function normalizeTagName(raw) {
  return String(raw == null ? '' : raw)
    .trim()
    .replace(/\s+/g, ' ');
}

function tagKey(name) {
  return normalizeTagName(name).toLowerCase();
}

/** Trim/collapse whitespace, drop empties/overlong, dedupe case-insensitively (first spelling wins). */
function normalizeTagList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const name = normalizeTagName(raw);
    if (!name || name.length > AVS_MAX_TAG_LENGTH) continue;
    const key = tagKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= AVS_MAX_ASSET_TAGS) break;
  }
  return out;
}

/** Derive a tag catalog from assets (count = number of assets carrying the tag, case-insensitive). */
function tagCatalogFromAssets(assets) {
  const map = new Map();
  for (const asset of Array.isArray(assets) ? assets : []) {
    const seen = new Set();
    for (const tag of normalizeTagList(asset && asset.tags)) {
      const key = tagKey(tag);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!map.has(key)) map.set(key, { name: tag, count: 0 });
      map.get(key).count += 1;
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function normalizeTagCatalog(list) {
  const map = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    const name = normalizeTagName(entry && (entry.name || entry.tag));
    if (!name) continue;
    const key = tagKey(name);
    const count = Number.isFinite(Number(entry.count)) ? Number(entry.count) : 0;
    if (!map.has(key)) map.set(key, { name, count: 0 });
    map.get(key).count = Math.max(map.get(key).count, count);
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function assetImageIds(asset) {
  return assetImageList(asset)
    .filter((media) => media && media.id)
    .map((media) => media.id);
}

/** Only IDs that exist in the asset's shared image pool, deduped, original order kept. */
function filterAssetImageIds(asset, ids) {
  const known = new Set(assetImageIds(asset));
  const out = [];
  const seen = new Set();
  for (const id of Array.isArray(ids) ? ids : []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Legacy fallback for old assets: images marked primary (M1.5 semantics). */
function legacyPrimaryReferenceIds(asset) {
  return assetImageList(asset)
    .filter((media) => media && media.id && media.primary)
    .map((media) => media.id);
}

/**
 * Effective default-config reference set. An explicit array (including []) is
 * authoritative; a missing field falls back to the legacy primary images.
 */
function effectiveDefaultReferenceImageMediaIds(asset) {
  if (asset && Array.isArray(asset.defaultReferenceImageMediaIds)) return filterAssetImageIds(asset, asset.defaultReferenceImageMediaIds);
  return legacyPrimaryReferenceIds(asset);
}

/**
 * Effective named-variant reference set. An explicit array (including []) is
 * authoritative; a missing field falls back to the default config's effective set.
 */
function effectiveVariantReferenceImageMediaIds(asset, variant) {
  if (variant && Array.isArray(variant.referenceImageMediaIds)) return filterAssetImageIds(asset, variant.referenceImageMediaIds);
  return effectiveDefaultReferenceImageMediaIds(asset);
}

function assetVariantList(asset) {
  if (!asset || !Array.isArray(asset.variants)) return [];
  return asset.variants.filter((variant) => variant && typeof variant === 'object' && typeof variant.id === 'string' && variant.id);
}

function findAssetVariant(asset, variantId) {
  if (!variantId || variantId === 'default') return null;
  return assetVariantList(asset).find((variant) => variant.id === variantId) || null;
}

/** Resolve the full creative config (description/facets/auto refs) for a bound asset. */
function resolveAssetConfig(asset, variantId) {
  const source = asset || {};
  const facets = Array.isArray(source.facets) ? source.facets : [];
  const variant = findAssetVariant(source, variantId);
  if (!variant) {
    return {
      isDefault: true,
      variantId: null,
      name: '',
      description: source.description || '',
      facets: facets.map((facet) => ({ key: facet.key, label: facet.label || '', value: facet.value || '' })),
      referenceImageMediaIds: effectiveDefaultReferenceImageMediaIds(source),
    };
  }
  const values = variant.facetValues && typeof variant.facetValues === 'object' ? variant.facetValues : {};
  return {
    isDefault: false,
    variantId: variant.id,
    name: variant.name || '',
    description: variant.description || '',
    facets: facets.map((facet) => ({
      key: facet.key,
      label: facet.label || '',
      value: values[facet.key] !== undefined ? values[facet.key] : facet.value || '',
    })),
    referenceImageMediaIds: effectiveVariantReferenceImageMediaIds(source, variant),
  };
}

/** Client-side stable ID for a new named variant (server validates/persists it). */
function newVariantId() {
  let body = '';
  for (let index = 0; index < 12; index += 1) body += Math.floor(Math.random() * 16).toString(16);
  return 'var_' + body;
}

/** Keep only mappings for bound assets whose named variant still exists. */
function normalizeShotAssetVariants(shot, assetsById) {
  const map = assetsById || {};
  const bound = new Set(boundAssetsInOrder(shot, map).map((entry) => entry.asset.id));
  const raw = shot && shot.assetVariants;
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const assetId of Object.keys(raw)) {
    if (!bound.has(assetId)) continue;
    const variant = findAssetVariant(map[assetId], raw[assetId]);
    if (variant) out[assetId] = variant.id;
  }
  return out;
}

/**
 * Flexible usage lookup for the editor's delete protection/usage display.
 * Accepts `{ [id]: n }`, `{ [id]: { shots, projects } }`, or an array of
 * `{ variantId, shots, projects }`; returns zeroes when unknown.
 */
function variantUsageInfo(asset, variantId) {
  const usage = asset && asset.variantUsage;
  let entry;
  if (Array.isArray(usage)) entry = usage.find((item) => item && (item.variantId === variantId || item.id === variantId));
  else if (usage && typeof usage === 'object') entry = usage[variantId];
  if (typeof entry === 'number') return { shots: entry, projects: 0 };
  if (entry && typeof entry === 'object') {
    let shots = [entry.shots, entry.shotCount, entry.count, entry.refs].find((value) => Number.isFinite(Number(value)));
    shots = shots === undefined ? 0 : Number(shots);
    let projects = [entry.projects, entry.projectCount].find((value) => Number.isFinite(Number(value)));
    if (projects === undefined && Array.isArray(entry.projectIds)) projects = entry.projectIds.length;
    projects = projects === undefined ? 0 : Number(projects);
    return { shots, projects };
  }
  return { shots: 0, projects: 0 };
}

/** Client-side fallback metadata for prompt preview when the response omits selections. */
function shotAssetSelections(shot, assetsById) {
  const map = assetsById || {};
  const raw = shot && shot.assetVariants && typeof shot.assetVariants === 'object' && !Array.isArray(shot.assetVariants) ? shot.assetVariants : {};
  const out = [];
  const seen = new Set();
  for (const entry of boundAssetsInOrder(shot, map)) {
    if (seen.has(entry.asset.id)) continue;
    seen.add(entry.asset.id);
    const config = resolveAssetConfig(entry.asset, raw[entry.asset.id]);
    out.push({ assetId: entry.asset.id, assetName: entry.asset.name || '', variantId: config.variantId, variantName: config.name, isDefault: config.isDefault });
  }
  return out;
}

function assetCover(asset) {
  if (!asset) return null;
  const images = assetImageList(asset).filter((media) => media && media.url);
  if (!images.length) return null;
  const byId = new Map(images.map((media) => [media.id, media]));
  // Prefer the default config's effective reference set first image; fall back
  // to the legacy primary image and then the first image.
  for (const id of effectiveDefaultReferenceImageMediaIds(asset)) {
    if (byId.has(id)) return byId.get(id);
  }
  return images.find((media) => media.primary) || images[0];
}

function assetRefCount(asset) {
  if (!asset || !Array.isArray(asset.usage)) return 0;
  let count = 0;
  for (const entry of asset.usage) {
    if (entry && Array.isArray(entry.shotIds)) count += entry.shotIds.length;
  }
  return count;
}

function boundAssetsInOrder(shot, assetsById) {
  const result = [];
  const map = assetsById || {};
  const add = (id, group) => {
    const asset = id ? map[id] : null;
    if (asset) result.push({ asset, group });
  };
  if (shot) {
    for (const id of shot.characterIds || []) add(id, 'character');
    if (shot.sceneId) add(shot.sceneId, 'scene');
    for (const id of shot.propIds || []) add(id, 'prop');
    for (const id of shot.extraAssetIds || []) add(id, 'extra');
  }
  return result;
}

/** All image media of the shot's bound assets, in prompt reference order. */
function boundReferenceOptions(shot, assetsById) {
  const options = [];
  const seenAsset = new Set();
  const seenMedia = new Set();
  for (const entry of boundAssetsInOrder(shot, assetsById)) {
    const asset = entry.asset;
    if (seenAsset.has(asset.id)) continue;
    seenAsset.add(asset.id);
    for (const media of assetImageList(asset)) {
      if (!media || !media.id || seenMedia.has(media.id)) continue;
      seenMedia.add(media.id);
      options.push({
        mediaId: media.id,
        assetId: asset.id,
        assetName: asset.name || '',
        assetKind: asset.kind || '',
        role: media.role || '',
        caption: media.caption || '',
        primary: Boolean(media.primary),
        url: media.url || '',
        mime: media.mime || '',
      });
    }
  }
  return options;
}

function autoReferenceIds(shot, assetsById) {
  const map = assetsById || {};
  const raw = shot && shot.assetVariants && typeof shot.assetVariants === 'object' && !Array.isArray(shot.assetVariants) ? shot.assetVariants : {};
  const out = [];
  const seenAssets = new Set();
  const seenMedia = new Set();
  for (const entry of boundAssetsInOrder(shot, map)) {
    if (seenAssets.has(entry.asset.id)) continue;
    seenAssets.add(entry.asset.id);
    const config = resolveAssetConfig(entry.asset, raw[entry.asset.id]);
    for (const mediaId of config.referenceImageMediaIds) {
      if (seenMedia.has(mediaId)) continue;
      seenMedia.add(mediaId);
      out.push(mediaId);
    }
  }
  return out;
}

/**
 * Effective reference selection:
 *   null  -> auto (selected config's reference set per bound asset, in binding order)
 *   []    -> explicitly no reference images
 *   array -> explicit order, filtered to still-bound image media
 */
function effectiveReferenceIds(shot, assetsById) {
  const options = boundReferenceOptions(shot, assetsById);
  const auto = autoReferenceIds(shot, assetsById);
  if (shot && (shot.referenceMediaIds === null || shot.referenceMediaIds === undefined)) {
    return { mode: 'auto', ids: auto };
  }
  const raw = Array.isArray(shot && shot.referenceMediaIds) ? shot.referenceMediaIds : [];
  const known = new Set(options.map((option) => option.mediaId));
  const ids = [];
  const seen = new Set();
  for (const id of raw) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  if (!ids.length) return { mode: 'none', ids: [] };
  return { mode: 'custom', ids };
}

/** New referenceMediaIds after toggling one image; collapses back to null when it equals auto. */
function toggleReferenceId(shot, assetsById, mediaId) {
  const options = boundReferenceOptions(shot, assetsById);
  const auto = autoReferenceIds(shot, assetsById);
  const current = effectiveReferenceIds(shot, assetsById).ids;
  const nextSet = new Set(current);
  if (nextSet.has(mediaId)) nextSet.delete(mediaId);
  else nextSet.add(mediaId);
  const next = options.filter((option) => nextSet.has(option.mediaId)).map((option) => option.mediaId);
  // Only collapse to "auto" when auto actually has images. With no primary
  // images, null and [] would look the same today but mean different things
  // later (null would auto-pick images added in the future).
  return auto.length > 0 && arraysEqual(next, auto) ? null : next;
}

function allReferenceIds(shot, assetsById) {
  const options = boundReferenceOptions(shot, assetsById);
  const all = options.map((option) => option.mediaId);
  const auto = autoReferenceIds(shot, assetsById);
  return auto.length > 0 && arraysEqual(all, auto) ? null : all;
}

/**
 * Keep bindings internally valid after a change: explicit reference media IDs
 * that no longer belong to bound assets are dropped, and dialogue speakers that
 * are no longer bound characters fall back to narration. Used on every shot
 * patch and inside the undo/redo snapshots.
 */
function sanitizeShotBindings(shot, assetsById) {
  if (!shot) return shot;
  const map = assetsById || {};
  const options = boundReferenceOptions(shot, map);
  const known = new Set(options.map((option) => option.mediaId));
  let changed = false;
  // M1.6: drop assetVariants entries for unbound assets or removed variants.
  const rawVariants = shot.assetVariants;
  const variants = normalizeShotAssetVariants(shot, map);
  if (rawVariants !== undefined && rawVariants !== null) {
    if (typeof rawVariants !== 'object' || Array.isArray(rawVariants) || JSON.stringify(rawVariants) !== JSON.stringify(variants)) changed = true;
  }
  let refs = shot.referenceMediaIds;
  if (Array.isArray(refs)) {
    const filtered = [];
    const seen = new Set();
    for (const id of refs) {
      if (known.has(id) && !seen.has(id)) {
        seen.add(id);
        filtered.push(id);
      }
    }
    if (!arraysEqual(filtered, refs)) changed = true;
    // Never fold an explicit selection back into auto here: the explicit list may
    // match the current auto set only by coincidence (e.g. after a config switch
    // whose auto set happens to equal a select-all), and future config switches
    // must not rewrite it. Collapsing is a user action and stays in
    // toggleReferenceId / allReferenceIds / restore-auto only.
    refs = filtered;
  }
  const chars = new Set(shot.characterIds || []);
  const dialogue = (Array.isArray(shot.dialogue) ? shot.dialogue : []).map((entry) => {
    if (entry && entry.speakerId && !chars.has(entry.speakerId)) {
      changed = true;
      return Object.assign({}, entry, { speakerId: null });
    }
    return entry;
  });
  if (!changed) return shot;
  return Object.assign({}, shot, { referenceMediaIds: refs, dialogue, assetVariants: variants });
}

/* ── shot operations ─────────────────────────────────────────────────── */
function newDialogue() {
  return { id: uid('dlg_'), speakerId: null, text: '', delivery: '' };
}

function cloneDialogueWithNewIds(dialogue) {
  return (Array.isArray(dialogue) ? dialogue : []).map((entry) => Object.assign({}, entry, { id: uid('dlg_') }));
}

function newShot(durationSec) {
  const now = nowIso();
  return {
    id: uid('sht_'),
    title: '',
    description: '',
    camera: '',
    plannedDurationSec: clampNumber(Math.round(Number(durationSec) || 6), AVS_SHOT_MIN, AVS_SHOT_MAX),
    sceneId: null,
    characterIds: [],
    propIds: [],
    extraAssetIds: [],
    dialogue: [],
    generationMode: 'keyframe',
    referenceMediaIds: null,
    assetVariants: {},
    durationMode: 'fixed',
    createdAt: now,
    updatedAt: now,
  };
}

function duplicateShot(shot) {
  const now = nowIso();
  return Object.assign({}, clone(shot), {
    id: uid('sht_'),
    dialogue: cloneDialogueWithNewIds(shot.dialogue),
    durationMode: shotDurationMode(shot),
    createdAt: now,
    updatedAt: now,
  });
}

/** Split a shot into two copies with new IDs and durations that add up to the original. */
function splitShot(shot) {
  const duration = clampNumber(Math.round(Number(shot.plannedDurationSec) || 1), AVS_SHOT_MIN, AVS_SHOT_MAX);
  const firstDuration = Math.max(AVS_SHOT_MIN, Math.floor(duration / 2));
  const secondDuration = Math.max(AVS_SHOT_MIN, duration - firstDuration);
  const now = nowIso();
  const make = (plannedDurationSec) =>
    Object.assign({}, clone(shot), {
      id: uid('sht_'),
      plannedDurationSec,
      dialogue: cloneDialogueWithNewIds(shot.dialogue),
      durationMode: shotDurationMode(shot),
      createdAt: now,
      updatedAt: now,
    });
  return [make(firstDuration), make(secondDuration)];
}

/** HTML5 drag-drop reorder: drop `fromIndex` before/after `overIndex`. No-op returns the same array. */
function reorderByDrop(shots, fromIndex, overIndex, side) {
  const list = Array.isArray(shots) ? shots : [];
  if (!Number.isInteger(fromIndex) || !Number.isInteger(overIndex)) return list;
  if (fromIndex < 0 || fromIndex >= list.length || overIndex < 0 || overIndex >= list.length) return list;
  if (fromIndex === overIndex && side === 'before') return list;
  let insertAt = overIndex + (side === 'after' ? 1 : 0);
  const next = list.slice();
  const moved = next.splice(fromIndex, 1)[0];
  if (fromIndex < insertAt) insertAt -= 1;
  insertAt = Math.max(0, Math.min(next.length, insertAt));
  next.splice(insertAt, 0, moved);
  const same = next.every((item, index) => item === list[index]);
  return same ? list : next;
}

function pushHistoryStack(stack, snapshot) {
  const next = (Array.isArray(stack) ? stack : []).concat([clone(snapshot)]);
  return next.length > AVS_UNDO_LIMIT ? next.slice(next.length - AVS_UNDO_LIMIT) : next;
}

/* ── timeline layout ─────────────────────────────────────────────────── */
function computeLayout(shots, pxPerSec, options) {
  const opts = options || {};
  const minWidth = opts.minWidth || 64;
  const gap = opts.gap === undefined ? 6 : opts.gap;
  const durations = Array.isArray(opts.durations) ? opts.durations : null;
  const list = Array.isArray(shots) ? shots : [];
  const items = [];
  let x = 0;
  let total = 0;
  for (let index = 0; index < list.length; index += 1) {
    const shot = list[index] || {};
    // Effective durations may be fractional (actual video length) and are not
    // rounded here; planned durations are already integers 1–30.
    const raw = durations ? durations[index] : shot.plannedDurationSec;
    const numeric = Number(raw);
    const duration = Number.isFinite(numeric) && numeric > 0 ? numeric : AVS_SHOT_MIN;
    const width = Math.max(minWidth, duration * pxPerSec);
    items.push({ id: shot.id, index, start: x, width, duration, startTime: total });
    x += width + gap;
    total += duration;
  }
  return { items, totalDuration: total, contentWidth: items.length ? x - gap : 0, pxPerSec, minWidth, gap };
}

/** Map a timeline time (seconds) to an x offset. Short cards keep a minimum width, so ticks are mapped per card. */
function timeToX(layout, time) {
  if (!layout || !Array.isArray(layout.items) || !layout.items.length) return 0;
  const target = clampNumber(time, 0, layout.totalDuration);
  for (const item of layout.items) {
    if (target <= item.startTime + item.duration) {
      const local = item.duration > 0 ? (target - item.startTime) / item.duration : 0;
      return item.start + local * item.width;
    }
  }
  return layout.contentWidth;
}

/** Inverse of timeToX: map an x offset inside the track back to timeline seconds. */
function xToTime(layout, x) {
  if (!layout || !Array.isArray(layout.items) || !layout.items.length) return 0;
  const target = clampNumber(Number(x) || 0, 0, layout.contentWidth);
  for (const item of layout.items) {
    if (target <= item.start + item.width) {
      const local = item.width > 0 ? (target - item.start) / item.width : 0;
      return item.startTime + clampNumber(local, 0, 1) * item.duration;
    }
  }
  return layout.totalDuration;
}

function rulerStepFor(pxPerSec, totalDuration) {
  const steps = [1, 2, 3, 5, 10, 15, 30, 60, 120, 300];
  let step = steps[steps.length - 1];
  for (const candidate of steps) {
    if (candidate * pxPerSec >= 64) {
      step = candidate;
      break;
    }
  }
  const total = Math.max(0, Number(totalDuration) || 0);
  while (total > 0 && total / step > 240) step *= 2;
  return Math.max(1, step);
}

function computeRuler(layout) {
  const total = layout ? layout.totalDuration : 0;
  const pxPerSec = layout ? layout.pxPerSec : 40;
  const step = rulerStepFor(pxPerSec, total);
  let minor = step >= 10 ? step / 5 : 1;
  if (minor < 1) minor = 1;
  if (total / minor > 400) minor = step;
  const ticks = [];
  const seen = new Set();
  for (let time = 0; time <= total + 1e-9; time += minor) {
    const rounded = Math.round(time * 100) / 100;
    if (seen.has(rounded)) continue;
    seen.add(rounded);
    const major = Math.abs(rounded / step - Math.round(rounded / step)) < 1e-6;
    ticks.push({ time: rounded, x: timeToX(layout, rounded), major, label: major ? fmtClock(rounded) : '' });
  }
  if (total > 0) {
    const last = Math.round(total * 100) / 100;
    if (!seen.has(last)) {
      ticks.push({ time: last, x: timeToX(layout, last), major: true, label: fmtClock(last) });
    }
  }
  return { ticks, step, minor, total };
}

function minCardWidth(pxPerSec) {
  return Math.max(64, Math.round(pxPerSec * 1.6));
}

/* ── engine capability helpers ───────────────────────────────────────── */
function videoCapabilitiesOf(engineState) {
  return engineState && engineState.capabilities && engineState.capabilities.video ? engineState.capabilities.video : null;
}

function durationSupported(engineState, duration) {
  const video = videoCapabilitiesOf(engineState);
  if (!video) return true;
  if (Array.isArray(video.allowedDurations) && video.allowedDurations.length) {
    return video.allowedDurations.indexOf(Number(duration)) !== -1;
  }
  if (Number.isFinite(video.minDuration) && Number.isFinite(video.maxDuration)) {
    return Number(duration) >= video.minDuration && Number(duration) <= video.maxDuration;
  }
  return true;
}

/**
 * Maximum reference images for the current mode: the compiler's limits when a
 * preview is available, else the H3 model limits (16 image / 9 video), or -1
 * when the configured video model is a legacy model that takes no references.
 */
function maxReferenceCount(preview, mode, engineState) {
  const limits = preview && preview.compiled && preview.compiled.limits ? preview.compiled.limits : null;
  if (limits) {
    if (mode === 'direct' && Number.isFinite(limits.maxVideoReferences) && limits.maxVideoReferences > 0) return limits.maxVideoReferences;
    if (mode !== 'direct' && Number.isFinite(limits.maxImageReferences) && limits.maxImageReferences > 0) return limits.maxImageReferences;
  }
  const engine = engineState && engineState.settings && engineState.settings.engine ? engineState.settings.engine : null;
  if (engineState && engineState.capabilities && engineState.capabilities.video) {
    const isH3 = /^MiniMax-H3/i.test(String(engine && engine.videoModel ? engine.videoModel : ''));
    if (!isH3) return -1;
    return mode === 'direct' ? 9 : 16;
  }
  return mode === 'direct' ? 9 : 16;
}

/* ── auto-save queue ─────────────────────────────────────────────────── */
/**
 * Debounced save queue with an explicit flush barrier.
 *  - schedule(): mark dirty, arm the debounce timer.
 *  - flush(): cancel timer, wait for any in-flight save, then save until clean;
 *             rejects when a save fails so callers can abort preview/generate.
 *  - flushNow(): fire a pending save without waiting (used on unmount).
 *  - reset(): detach in-flight state after a full reload/breakdown/restore.
 * A 409 conflict stops automatic retries until the caller updates the base
 * revision or reloads (flush() still attempts an explicit retry).
 */
function createSaveQueue(options) {
  const opts = options || {};
  const save = opts.save;
  const debounceMs = Number.isFinite(opts.debounceMs) ? opts.debounceMs : AVS_SAVE_DEBOUNCE_MS;
  const emit = (status, extra) => {
    if (typeof opts.onStatus !== 'function') return;
    try {
      opts.onStatus(status, extra || {});
    } catch {
      /* a status listener must never break saving */
    }
  };
  let timer = null;
  let saving = null;
  let dirty = false;
  let version = 0;
  let blocked = null;
  let lastError = null;
  let epoch = 0;

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function arm(delay) {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      if (blocked || saving) return;
      run().catch(() => {});
    }, delay);
  }

  function run() {
    if (saving) return saving;
    clearTimer();
    const myEpoch = epoch;
    const startVersion = version;
    emit('saving');
    saving = (async () => {
      try {
        await save({ version: startVersion });
        if (myEpoch !== epoch) return;
        blocked = null;
        lastError = null;
        dirty = version !== startVersion;
        if (dirty) {
          emit('dirty');
          arm(debounceMs);
        } else {
          emit('saved');
        }
      } catch (error) {
        if (myEpoch !== epoch) return;
        dirty = true;
        lastError = error;
        if (isConflictError(error)) {
          blocked = error;
          emit('conflict', { error });
        } else {
          emit('error', { error });
        }
        throw error;
      } finally {
        if (myEpoch === epoch) saving = null;
      }
    })();
    return saving;
  }

  function schedule() {
    version += 1;
    dirty = true;
    if (blocked) {
      emit('conflict', { error: blocked });
      return;
    }
    emit('dirty');
    arm(debounceMs);
  }

  async function flush() {
    clearTimer();
    if (saving) {
      try {
        await saving;
      } catch {
        /* retried explicitly below */
      }
    }
    for (let guard = 0; guard < 20; guard += 1) {
      if (!dirty) return true;
      if (saving) {
        try {
          await saving;
        } catch {
          /* loop will retry while dirty */
        }
        continue;
      }
      await run();
    }
    return !dirty;
  }

  function flushNow() {
    clearTimer();
    const again = () => {
      if (dirty && !saving && !blocked) run().catch(() => {});
    };
    if (saving) {
      saving.then(again, again);
      return;
    }
    if (dirty && !blocked) run().catch(() => {});
  }

  function reset() {
    clearTimer();
    epoch += 1;
    saving = null;
    dirty = false;
    blocked = null;
    lastError = null;
    version += 1;
  }

  return {
    schedule,
    flush,
    flushNow,
    reset,
    isDirty: () => dirty,
    isSaving: () => Boolean(saving),
    isBlocked: () => Boolean(blocked),
    getError: () => lastError,
  };
}
