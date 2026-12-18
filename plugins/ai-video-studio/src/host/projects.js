/**
 * Project & shot validation, revisions, backups, and restore (contract 4.3,
 * 4.4, 5.2). All mutating methods are lock-free; the host wraps them in the
 * workspace mutex so revision checks and writes are atomic.
 */
import {
  ASPECT_RATIOS,
  DIALOGUE_ID_PREFIX,
  DURATION_MODES,
  GENERATION_MODES,
  LIMITS,
  SHOT_ID_PREFIX,
  badRequest,
  cloneJson,
  isId,
  isPlainObject,
  newId,
  notFound,
  nowIso,
  revisionConflict,
} from './common.js';
import { findVariant } from './assetconfig.js';

const MAX_SHOTS = 1000;

/* ── project fields ──────────────────────────────────────────────────── */

function parseProjectTitle(value) {
  if (typeof value !== 'string') throw badRequest('title 必须是字符串。', { field: 'title' });
  const text = value.trim();
  if (!text) return '未命名项目';
  if (text.length > LIMITS.projectTitle) {
    throw badRequest(`项目标题超过长度上限（最多 ${LIMITS.projectTitle} 字符）。`, { field: 'title' });
  }
  return text;
}

function parseScript(value) {
  if (typeof value !== 'string') throw badRequest('script 必须是字符串。', { field: 'script' });
  if (value.length > LIMITS.projectScript) {
    throw badRequest(`剧本超过长度上限（最多 ${LIMITS.projectScript} 字符）。`, { field: 'script', max: LIMITS.projectScript });
  }
  return value;
}

function parseAspectRatio(value) {
  if (typeof value !== 'string' || !ASPECT_RATIOS.includes(value)) {
    throw badRequest(`aspectRatio 只能为 ${ASPECT_RATIOS.join(' / ')}。`, { field: 'aspectRatio' });
  }
  return value;
}

function parseStyle(value) {
  if (typeof value !== 'string') throw badRequest('style 必须是字符串。', { field: 'style' });
  if (value.length > LIMITS.projectStyle) {
    throw badRequest(`项目风格超过长度上限（最多 ${LIMITS.projectStyle} 字符）。`, { field: 'style', max: LIMITS.projectStyle });
  }
  return value;
}

function parseDefaultDuration(value) {
  if (!Number.isInteger(value) || value < LIMITS.minShotDuration || value > LIMITS.maxShotDuration) {
    throw badRequest(`defaultDurationSec 必须是 ${LIMITS.minShotDuration}–${LIMITS.maxShotDuration} 的整数。`, { field: 'defaultDurationSec' });
  }
  return value;
}

/* ── shot validation ─────────────────────────────────────────────────── */

function parseNameArray(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw badRequest(`${field} 必须是字符串数组。`, { field });
  const seen = new Set();
  const list = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw) throw badRequest(`${field} 必须是资产 ID 字符串数组。`, { field });
    if (seen.has(raw)) throw badRequest(`${field} 中存在重复的资产 ID：${raw}。`, { field, assetId: raw });
    seen.add(raw);
    list.push(raw);
  }
  return list;
}

function requireAsset(assetsById, assetId, field, allowedKinds, index) {
  const asset = assetsById.get(assetId);
  if (!asset) {
    throw badRequest(`分镜引用的资产不存在：${assetId}。`, { field: `shots[${index}].${field}`, assetId });
  }
  if (!allowedKinds.includes(asset.kind)) {
    throw badRequest(
      `资产「${asset.name || asset.id}」的类型为 ${asset.kind}，不能绑定到 ${field}（需要 ${allowedKinds.join(' 或 ')}）。`,
      { field: `shots[${index}].${field}`, assetId, kind: asset.kind },
    );
  }
  return asset;
}

function parseDialogue(value, { characterIds, index, existingDialogue }) {
  const field = `shots[${index}].dialogue`;
  if (value === undefined) return existingDialogue || [];
  if (!Array.isArray(value)) throw badRequest(`${field} 必须是数组。`, { field });
  if (value.length > LIMITS.dialogueCount) {
    throw badRequest(`${field} 最多 ${LIMITS.dialogueCount} 条。`, { field, max: LIMITS.dialogueCount });
  }
  const characterSet = new Set(characterIds);
  const seenIds = new Set();
  const lines = [];
  for (const raw of value) {
    if (!isPlainObject(raw)) throw badRequest(`${field} 的每一项必须是对象。`, { field });
    let id = raw.id;
    if (id === undefined || id === null || id === '') {
      id = newId(DIALOGUE_ID_PREFIX);
    } else if (!isId(DIALOGUE_ID_PREFIX, id)) {
      throw badRequest(`${field}[].id 不合法。`, { field });
    }
    if (seenIds.has(id)) throw badRequest(`${field} 中存在重复的台词 ID：${id}。`, { field });
    seenIds.add(id);
    let speakerId = raw.speakerId === undefined || raw.speakerId === null || raw.speakerId === '' ? null : raw.speakerId;
    if (speakerId !== null) {
      if (typeof speakerId !== 'string') throw badRequest(`${field}[].speakerId 必须是字符串或 null。`, { field });
      if (!characterSet.has(speakerId)) {
        throw badRequest('台词说话人必须是本镜已选角色之一，或为 null（旁白）。', {
          field: `${field}[].speakerId`,
          speakerId,
        });
      }
    }
    const text = raw.text === undefined || raw.text === null ? '' : raw.text;
    if (typeof text !== 'string') throw badRequest(`${field}[].text 必须是字符串。`, { field });
    if (text.length > LIMITS.dialogueText) {
      throw badRequest(`${field}[].text 超过长度上限（最多 ${LIMITS.dialogueText} 字符）。`, { field });
    }
    const delivery = raw.delivery === undefined || raw.delivery === null ? '' : raw.delivery;
    if (typeof delivery !== 'string') throw badRequest(`${field}[].delivery 必须是字符串。`, { field });
    if (delivery.length > LIMITS.dialogueDelivery) {
      throw badRequest(`${field}[].delivery 超过长度上限（最多 ${LIMITS.dialogueDelivery} 字符）。`, { field });
    }
    lines.push({ id, speakerId, text, delivery });
  }
  return lines;
}

function boundAssetEntriesForValidation(shot, assetsById) {
  const entries = [];
  for (const id of shot.characterIds) {
    const asset = assetsById.get(id);
    if (asset) entries.push(asset);
  }
  if (shot.sceneId) {
    const asset = assetsById.get(shot.sceneId);
    if (asset) entries.push(asset);
  }
  for (const id of shot.propIds) {
    const asset = assetsById.get(id);
    if (asset) entries.push(asset);
  }
  for (const id of shot.extraAssetIds) {
    const asset = assetsById.get(id);
    if (asset) entries.push(asset);
  }
  return entries;
}

function parseReferenceMediaIds(value, { field, boundAssets }) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!Array.isArray(value)) {
    throw badRequest(`${field} 必须为 null 或图片媒体 ID 数组。`, { field });
  }
  const seen = new Set();
  const list = [];
  for (const raw of value) {
    if (typeof raw !== 'string' || !raw) throw badRequest(`${field} 必须是字符串数组。`, { field });
    if (seen.has(raw)) continue;
    let found = false;
    for (const asset of boundAssets) {
      if ((Array.isArray(asset.media) ? asset.media : []).some((item) => item && item.id === raw && item.kind === 'image')) {
        found = true;
        break;
      }
    }
    if (!found) {
      throw badRequest(`参考图媒体 ${raw} 不属于本镜绑定资产的图片素材。`, { field, mediaId: raw });
    }
    seen.add(raw);
    list.push(raw);
  }
  return list;
}

/**
 * Parse/normalize a shot's `assetVariants` selection map (M1.6 §6.4).
 *   - undefined → keep existing selection, cleaned to current bindings/variants
 *   - null      → clear to `{}`
 *   - object    → unbound keys are ignored/cleaned; values must be an existing
 *                 named variant of a bound asset (or default/empty = default);
 *                 an invalid value for a bound asset is a 400.
 * Only non-default selections of currently bound assets are stored, in binding
 * order (characters → scene → props → extra). Old shots without the field
 * default to `{}` (default config for every asset).
 */
function parseAssetVariants(value, { boundAssets, index, existingAssetVariants }) {
  const field = `shots[${index}].assetVariants`;
  const boundById = new Map(boundAssets.map((asset) => [asset.id, asset]));
  const normalizeValue = (asset, rawVariantId, { strict }) => {
    if (rawVariantId === undefined || rawVariantId === null || rawVariantId === '' || rawVariantId === 'default') {
      return null;
    }
    if (typeof rawVariantId !== 'string') {
      if (strict) throw badRequest(`${field} 的值必须是配置 ID 字符串（或 'default'/空）。`, { field, assetId: asset.id });
      return null;
    }
    if (!findVariant(asset, rawVariantId)) {
      if (strict) {
        throw badRequest(`资产「${asset.name || asset.id}」不存在配置 ${rawVariantId}。`, {
          field,
          assetId: asset.id,
          variantId: rawVariantId,
        });
      }
      return null;
    }
    return rawVariantId;
  };
  if (value === null) return {};
  if (value === undefined) {
    const existing = isPlainObject(existingAssetVariants) ? existingAssetVariants : {};
    const cleaned = {};
    for (const asset of boundAssets) {
      const normalized = normalizeValue(asset, existing[asset.id], { strict: false });
      if (normalized) cleaned[asset.id] = normalized;
    }
    return cleaned;
  }
  if (!isPlainObject(value)) throw badRequest(`${field} 必须是对象。`, { field });
  const explicit = {};
  for (const [assetId, rawVariantId] of Object.entries(value)) {
    const asset = boundById.get(assetId);
    if (!asset) continue; // unbound keys are cleaned/ignored
    const normalized = normalizeValue(asset, rawVariantId, { strict: true });
    if (normalized) explicit[assetId] = normalized;
  }
  const ordered = {};
  for (const asset of boundAssets) {
    if (Object.prototype.hasOwnProperty.call(explicit, asset.id)) ordered[asset.id] = explicit[asset.id];
  }
  return ordered;
}

/**
 * Validate/normalize a full shots array. Existing shots keep their createdAt
 * and, when unchanged, their updatedAt; new shots get a fresh ID when omitted.
 */
export function validateShots(rawShots, { existingShots = [], assetsById, defaultDurationSec, now }) {
  if (!Array.isArray(rawShots)) throw badRequest('shots 必须是数组。', { field: 'shots' });
  if (rawShots.length > MAX_SHOTS) throw badRequest(`分镜数量过多（最多 ${MAX_SHOTS} 个）。`, { field: 'shots' });
  const existingById = new Map();
  for (const shot of existingShots) if (shot && typeof shot.id === 'string') existingById.set(shot.id, shot);
  const seenIds = new Set();
  const shots = [];
  for (const [index, raw] of rawShots.entries()) {
    if (!isPlainObject(raw)) throw badRequest(`shots[${index}] 必须是对象。`, { field: `shots[${index}]` });
    let id = raw.id;
    if (id === undefined || id === null || id === '') {
      id = newId(SHOT_ID_PREFIX);
    } else if (typeof id !== 'string' || !isId(SHOT_ID_PREFIX, id)) {
      throw badRequest(`shots[${index}].id 不合法。`, { field: `shots[${index}].id` });
    }
    if (seenIds.has(id)) throw badRequest(`存在重复的分镜 ID：${id}。`, { field: `shots[${index}].id` });
    seenIds.add(id);
    const existing = existingById.get(id) || null;
    const base = existing || {
      title: '',
      description: '',
      camera: '',
      plannedDurationSec: defaultDurationSec,
      durationMode: 'fixed',
      sceneId: null,
      characterIds: [],
      propIds: [],
      extraAssetIds: [],
      assetVariants: {},
      dialogue: [],
      generationMode: 'keyframe',
      referenceMediaIds: null,
    };

    const readText = (key, max, fallback = '') => {
      const value = raw[key] === undefined ? base[key] : raw[key];
      if (value === undefined || value === null) return fallback;
      if (typeof value !== 'string') throw badRequest(`shots[${index}].${key} 必须是字符串。`, { field: `shots[${index}].${key}` });
      if (value.length > max) {
        throw badRequest(`shots[${index}].${key} 超过长度上限（最多 ${max} 字符）。`, { field: `shots[${index}].${key}`, max });
      }
      return value;
    };
    const title = readText('title', LIMITS.shotTitle);
    const description = readText('description', LIMITS.shotDescription);
    const camera = readText('camera', LIMITS.shotCamera);

    let plannedDurationSec = raw.plannedDurationSec === undefined ? base.plannedDurationSec : raw.plannedDurationSec;
    if (!Number.isInteger(plannedDurationSec) || plannedDurationSec < LIMITS.minShotDuration || plannedDurationSec > LIMITS.maxShotDuration) {
      throw badRequest(
        `shots[${index}].plannedDurationSec 必须是 ${LIMITS.minShotDuration}–${LIMITS.maxShotDuration} 的整数。`,
        { field: `shots[${index}].plannedDurationSec` },
      );
    }

    let durationMode;
    if (raw.durationMode === undefined) {
      durationMode = base.durationMode === 'auto' ? 'auto' : 'fixed';
    } else {
      if (!DURATION_MODES.includes(raw.durationMode)) {
        throw badRequest(`shots[${index}].durationMode 只能为 auto 或 fixed。`, { field: `shots[${index}].durationMode` });
      }
      durationMode = raw.durationMode;
    }

    const characterIds = parseNameArray(raw.characterIds, `shots[${index}].characterIds`) ?? (Array.isArray(base.characterIds) ? [...base.characterIds] : []);
    const propIds = parseNameArray(raw.propIds, `shots[${index}].propIds`) ?? (Array.isArray(base.propIds) ? [...base.propIds] : []);
    const extraAssetIds =
      parseNameArray(raw.extraAssetIds, `shots[${index}].extraAssetIds`) ?? (Array.isArray(base.extraAssetIds) ? [...base.extraAssetIds] : []);
    for (const assetId of characterIds) requireAsset(assetsById, assetId, 'characterIds', ['character'], index);
    for (const assetId of propIds) requireAsset(assetsById, assetId, 'propIds', ['prop'], index);
    for (const assetId of extraAssetIds) requireAsset(assetsById, assetId, 'extraAssetIds', ['style', 'other'], index);

    let sceneId = raw.sceneId === undefined ? (base.sceneId ?? null) : raw.sceneId;
    if (sceneId === '') sceneId = null;
    if (sceneId !== null) {
      if (typeof sceneId !== 'string') throw badRequest(`shots[${index}].sceneId 必须是资产 ID 或 null。`, { field: `shots[${index}].sceneId` });
      requireAsset(assetsById, sceneId, 'sceneId', ['scene'], index);
    }

    let generationMode = raw.generationMode === undefined ? (base.generationMode ?? 'keyframe') : raw.generationMode;
    if (!GENERATION_MODES.includes(generationMode)) {
      throw badRequest(`shots[${index}].generationMode 只能为 keyframe 或 direct。`, { field: `shots[${index}].generationMode` });
    }

    const dialogue = parseDialogue(raw.dialogue, {
      characterIds,
      index,
      existingDialogue: Array.isArray(base.dialogue) ? base.dialogue.map((line) => ({ ...line })) : [],
    });

    const boundAssets = boundAssetEntriesForValidation({ characterIds, sceneId, propIds, extraAssetIds }, assetsById);
    const referenceMediaIds = parseReferenceMediaIds(raw.referenceMediaIds, {
      field: `shots[${index}].referenceMediaIds`,
      boundAssets,
    });
    const effectiveReferenceMediaIds =
      referenceMediaIds === undefined
        ? base.referenceMediaIds === undefined
          ? null
          : base.referenceMediaIds
        : referenceMediaIds;
    const assetVariants = parseAssetVariants(raw.assetVariants, {
      boundAssets,
      index,
      existingAssetVariants: base.assetVariants,
    });

    const content = {
      title,
      description,
      camera,
      plannedDurationSec,
      durationMode,
      sceneId,
      characterIds,
      propIds,
      extraAssetIds,
      assetVariants,
      dialogue,
      generationMode,
      referenceMediaIds: effectiveReferenceMediaIds,
    };
    const at = nowIso(now);
    let createdAt = existing && typeof existing.createdAt === 'string' ? existing.createdAt : at;
    let updatedAt = at;
    if (existing) {
      const same =
        existing.title === title &&
        existing.description === description &&
        existing.camera === camera &&
        existing.plannedDurationSec === plannedDurationSec &&
        (existing.durationMode === 'auto' ? 'auto' : 'fixed') === durationMode &&
        (existing.sceneId ?? null) === sceneId &&
        JSON.stringify(existing.characterIds ?? []) === JSON.stringify(characterIds) &&
        JSON.stringify(existing.propIds ?? []) === JSON.stringify(propIds) &&
        JSON.stringify(existing.extraAssetIds ?? []) === JSON.stringify(extraAssetIds) &&
        JSON.stringify(existing.assetVariants ?? {}) === JSON.stringify(assetVariants) &&
        JSON.stringify(existing.dialogue ?? []) === JSON.stringify(dialogue) &&
        (existing.generationMode ?? 'keyframe') === generationMode &&
        JSON.stringify(existing.referenceMediaIds ?? null) === JSON.stringify(effectiveReferenceMediaIds);
      if (same && typeof existing.updatedAt === 'string') updatedAt = existing.updatedAt;
    }
    shots.push({
      id,
      ...content,
      createdAt,
      updatedAt,
    });
  }
  return shots;
}

/* ── restore sanitization ────────────────────────────────────────────── */

/**
 * Clean a backed-up shots array before restoring: drop references to assets
 * or media that no longer exist, null out stale dialogue speakers, keep the
 * original shot IDs when valid so old generations become visible again.
 */
export function sanitizeRestoredShots(shots, { assetsById, defaultDurationSec, now }) {
  const at = nowIso(now);
  const seenIds = new Set();
  const result = [];
  for (const raw of Array.isArray(shots) ? shots : []) {
    if (!isPlainObject(raw)) continue;
    let id = typeof raw.id === 'string' && isId(SHOT_ID_PREFIX, raw.id) && !seenIds.has(raw.id) ? raw.id : newId(SHOT_ID_PREFIX);
    seenIds.add(id);
    const assetsOfKind = (value, kinds) =>
      (Array.isArray(value) ? value : []).filter((assetId) => {
        const asset = typeof assetId === 'string' ? assetsById.get(assetId) : null;
        return Boolean(asset) && kinds.includes(asset.kind);
      });
    const characterIds = assetsOfKind(raw.characterIds, ['character']);
    const propIds = assetsOfKind(raw.propIds, ['prop']);
    const extraAssetIds = assetsOfKind(raw.extraAssetIds, ['style', 'other']);
    const sceneAsset = typeof raw.sceneId === 'string' ? assetsById.get(raw.sceneId) : null;
    const sceneId = sceneAsset && sceneAsset.kind === 'scene' ? sceneAsset.id : null;

    const characterSet = new Set(characterIds);
    const dialogue = [];
    for (const line of Array.isArray(raw.dialogue) ? raw.dialogue : []) {
      if (!isPlainObject(line)) continue;
      const text = typeof line.text === 'string' ? line.text.slice(0, LIMITS.dialogueText) : '';
      const delivery = typeof line.delivery === 'string' ? line.delivery.slice(0, LIMITS.dialogueDelivery) : '';
      let speakerId = typeof line.speakerId === 'string' && characterSet.has(line.speakerId) ? line.speakerId : null;
      dialogue.push({
        id: typeof line.id === 'string' && isId(DIALOGUE_ID_PREFIX, line.id) ? line.id : newId(DIALOGUE_ID_PREFIX),
        speakerId,
        text,
        delivery,
      });
    }
    const boundAssets = boundAssetEntriesForValidation({ characterIds, sceneId, propIds, extraAssetIds }, assetsById);
    const assetVariants = {};
    const rawVariants = isPlainObject(raw.assetVariants) ? raw.assetVariants : {};
    for (const asset of boundAssets) {
      const rawVariantId = rawVariants[asset.id];
      if (typeof rawVariantId !== 'string' || !rawVariantId || rawVariantId === 'default') continue;
      if (findVariant(asset, rawVariantId)) assetVariants[asset.id] = rawVariantId;
    }
    const mediaIds = new Set();
    for (const asset of boundAssets) {
      for (const item of Array.isArray(asset.media) ? asset.media : []) {
        if (item && item.kind === 'image' && typeof item.id === 'string') mediaIds.add(item.id);
      }
    }
    let referenceMediaIds = null;
    if (Array.isArray(raw.referenceMediaIds)) {
      const seen = new Set();
      referenceMediaIds = [];
      for (const mediaId of raw.referenceMediaIds) {
        if (typeof mediaId !== 'string' || !mediaIds.has(mediaId) || seen.has(mediaId)) continue;
        seen.add(mediaId);
        referenceMediaIds.push(mediaId);
      }
    }
    const plannedDurationSec =
      Number.isInteger(raw.plannedDurationSec) && raw.plannedDurationSec >= LIMITS.minShotDuration && raw.plannedDurationSec <= LIMITS.maxShotDuration
        ? raw.plannedDurationSec
        : defaultDurationSec;
    result.push({
      id,
      title: typeof raw.title === 'string' ? raw.title.slice(0, LIMITS.shotTitle) : '',
      description: typeof raw.description === 'string' ? raw.description.slice(0, LIMITS.shotDescription) : '',
      camera: typeof raw.camera === 'string' ? raw.camera.slice(0, LIMITS.shotCamera) : '',
      plannedDurationSec,
      durationMode: raw.durationMode === 'auto' ? 'auto' : 'fixed',
      sceneId,
      characterIds,
      propIds,
      extraAssetIds,
      assetVariants,
      dialogue,
      generationMode: GENERATION_MODES.includes(raw.generationMode) ? raw.generationMode : 'keyframe',
      referenceMediaIds,
      createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : at,
      updatedAt: at,
    });
  }
  return result;
}

/* ── service ─────────────────────────────────────────────────────────── */

export function createProjectService({ store, assets }) {
  const now = store.now || (() => new Date());

  async function loadAssetsMap() {
    const list = await store.listAssets();
    return new Map(list.map((asset) => [asset.id, asset]));
  }

  async function createProject(body = {}) {
    if (body === undefined || body === null) body = {};
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const at = nowIso(now);
    const project = {
      id: newId('prj'),
      title: body.title === undefined ? '未命名项目' : parseProjectTitle(body.title),
      script: body.script === undefined ? '' : parseScript(body.script),
      aspectRatio: body.aspectRatio === undefined ? '16:9' : parseAspectRatio(body.aspectRatio),
      style: body.style === undefined ? '' : parseStyle(body.style),
      defaultDurationSec: body.defaultDurationSec === undefined ? 6 : parseDefaultDuration(body.defaultDurationSec),
      shots: [],
      revision: 1,
      createdAt: at,
      updatedAt: at,
    };
    await store.writeProject(project);
    return project;
  }

  async function getProject(projectId) {
    const project = await store.readProject(projectId);
    if (!project) throw notFound('项目不存在。', 'project-not-found');
    return project;
  }

  async function patchProject(projectId, body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const project = await getProject(projectId);
    if (body.baseRevision === undefined || body.baseRevision === null) {
      throw badRequest('缺少必填字段 baseRevision。', { field: 'baseRevision' });
    }
    if (!Number.isInteger(body.baseRevision)) {
      throw badRequest('baseRevision 必须是整数。', { field: 'baseRevision' });
    }
    if (body.baseRevision !== project.revision) {
      throw revisionConflict(project.revision, cloneJson(project), '项目');
    }
    const next = { ...project };
    if (body.title !== undefined) next.title = parseProjectTitle(body.title);
    if (body.script !== undefined) next.script = parseScript(body.script);
    if (body.aspectRatio !== undefined) next.aspectRatio = parseAspectRatio(body.aspectRatio);
    if (body.style !== undefined) next.style = parseStyle(body.style);
    if (body.defaultDurationSec !== undefined) next.defaultDurationSec = parseDefaultDuration(body.defaultDurationSec);
    const assetsById = body.shots !== undefined ? await loadAssetsMap() : null;
    if (body.shots !== undefined) {
      next.shots = validateShots(body.shots, {
        existingShots: project.shots,
        assetsById,
        defaultDurationSec: next.defaultDurationSec,
        now,
      });
    }
    next.revision = project.revision + 1;
    next.updatedAt = nowIso(now);
    await store.writeProject(next);
    return next;
  }

  async function deleteProject(projectId) {
    await getProject(projectId);
    await store.removeProjectDirectory(projectId);
    return { deleted: true };
  }

  async function backupInfo(projectId) {
    const latest = await store.readLatestBackup(projectId);
    if (!latest) return null;
    return { available: true, createdAt: latest.createdAt, shotCount: latest.shots.length };
  }

  /** Replace project shots from the newest backup, cleaning stale references. */
  async function restoreStoryboard(projectId, { backup = null } = {}) {
    const project = await getProject(projectId);
    const latest = backup || (await store.readLatestBackup(projectId));
    if (!latest) throw notFound('没有可恢复的分镜备份。', 'no-backup');
    const assetsById = await loadAssetsMap();
    const shots = sanitizeRestoredShots(latest.shots, {
      assetsById,
      defaultDurationSec: project.defaultDurationSec,
      now,
    });
    const next = {
      ...project,
      shots,
      revision: project.revision + 1,
      updatedAt: nowIso(now),
    };
    await store.writeProject(next);
    return next;
  }

  return {
    createProject,
    getProject,
    patchProject,
    deleteProject,
    backupInfo,
    restoreStoryboard,
    loadAssetsMap,
    validateShots,
  };
}
