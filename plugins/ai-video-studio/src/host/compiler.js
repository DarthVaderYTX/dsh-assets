/**
 * Deterministic layered prompt compiler, input fingerprint, and generation
 * validator (contract section 6).
 *
 * `compileShot()` is a pure function of (project, shot, bound assets, engine):
 * the same result drives the preview endpoint, the job validation, the text
 * actually sent to MiniMax, and the snapshot saved on the generation record.
 */
import { createHash } from 'node:crypto';
import {
  ASSET_KIND_LABELS,
  IMAGE_PROMPT_MAX,
  MAX_IMAGE_REFERENCES,
  MAX_VIDEO_REFERENCES,
  RESOLVED_FINGERPRINT_SCHEME,
  VIDEO_PROMPT_MAX,
  stableStringify,
} from './common.js';
import { resolveAssetConfig } from './assetconfig.js';
export { resolveAssetConfig };
import {
  imageSpec,
  isH3Video,
  maxImageReferences,
  maxVideoReferences,
  videoSpec,
} from './minimax.js';

export const DECLARATION_SHOT_OVER_ASSETS =
  '镜头要求为最高优先级；角色、场景、道具、风格等预设仅作默认补充，若与镜头要求冲突，以镜头要求为准。';
export const DECLARATION_REFERENCES =
  '参考图用于保持角色身份、场景与道具特征；分镜要求中明确改变的内容以分镜要求为准。';
export const FIRST_FRAME_INSTRUCTION =
  '以首帧图作为画面起点，保持角色/场景/道具一致性；镜头要求为最高优先级。';
export const DIALOGUE_HEADER = '对白｜仅作表演与情境参考，本次不生成配音';

export const TITLES = Object.freeze({
  shot: '镜头要求｜最高优先级',
  assets: '绑定资产预设｜默认；若与镜头要求冲突，以镜头要求为准',
  style: '项目风格｜默认',
  spec: '输出规格',
  references: '参考图对应',
  firstFrame: '首帧生视频',
});

/** M1.6 resolved content fingerprint scheme (persisted on generation meta). */
export const FINGERPRINT_SCHEME = RESOLVED_FINGERPRINT_SCHEME;

export function assetMap(assetsById) {
  if (assetsById instanceof Map) return assetsById;
  return new Map(Object.entries(assetsById || {}));
}

export function getAsset(assetsById, assetId) {
  if (!assetId) return null;
  if (assetsById instanceof Map) return assetsById.get(assetId) || null;
  return assetsById?.[assetId] || null;
}

/**
 * Bound assets in reference/priority order: characters → scene → props → extra.
 * Each entry keeps the slot so missing assets still contribute to the fingerprint.
 */
export function boundAssetEntries(shot, assetsById) {
  const map = assetMap(assetsById);
  const entries = [];
  const variants =
    shot?.assetVariants && typeof shot.assetVariants === 'object' && !Array.isArray(shot.assetVariants)
      ? shot.assetVariants
      : {};
  const add = (slot, id) => {
    if (typeof id !== 'string' || !id) return;
    const asset = map.get(id) || null;
    const requestedVariantId =
      typeof variants[id] === 'string' && variants[id] && variants[id] !== 'default' ? variants[id] : null;
    const config = asset ? resolveAssetConfig(asset, requestedVariantId) : null;
    entries.push({ slot, id, asset, requestedVariantId, config });
  };
  for (const id of Array.isArray(shot.characterIds) ? shot.characterIds : []) add('character', id);
  add('scene', shot.sceneId);
  for (const id of Array.isArray(shot.propIds) ? shot.propIds : []) add('prop', id);
  for (const id of Array.isArray(shot.extraAssetIds) ? shot.extraAssetIds : []) add('extra', id);
  return entries;
}

/* ── reference selection ─────────────────────────────────────────────── */

function referenceFrom(asset, media) {
  return {
    mediaId: media.id,
    assetId: asset.id,
    assetName: typeof asset.name === 'string' && asset.name ? asset.name : asset.id,
    assetKind: asset.kind,
    role: typeof media.role === 'string' ? media.role : '',
    caption: typeof media.caption === 'string' ? media.caption : '',
    url: `/ai-video-api/media/asset/${asset.id}/${media.id}`,
  };
}

/**
 * Select reference images per contract 6.1 / M1.6 §6.3: in auto mode
 * (`referenceMediaIds` null/undefined) concatenate each bound asset's selected
 * config effective reference set in binding order, de-duplicating by media id;
 * an explicit array still overrides and may pick any image of any bound asset.
 */
export function selectReferences({ shot, bound, warnings }) {
  const refs = [];
  const seen = new Set();
  const push = (asset, media) => {
    if (!media || typeof media.id !== 'string' || !media.id) return;
    if (seen.has(media.id)) return;
    seen.add(media.id);
    refs.push(referenceFrom(asset, media));
  };
  const explicit = shot.referenceMediaIds;
  if (explicit === null || explicit === undefined) {
    for (const entry of bound) {
      if (!entry.asset || !entry.config) continue;
      const mediaList = Array.isArray(entry.asset.media) ? entry.asset.media : [];
      for (const mediaId of Array.isArray(entry.config.referenceImageMediaIds)
        ? entry.config.referenceImageMediaIds
        : []) {
        const media = mediaList.find((item) => item && item.id === mediaId && item.kind === 'image');
        if (media) push(entry.asset, media);
      }
    }
    return refs;
  }
  if (Array.isArray(explicit)) {
    for (const mediaId of explicit) {
      if (typeof mediaId !== 'string' || !mediaId) continue;
      let hit = null;
      for (const entry of bound) {
        if (!entry.asset) continue;
        const media = (Array.isArray(entry.asset.media) ? entry.asset.media : []).find(
          (item) => item && item.id === mediaId && item.kind === 'image',
        );
        if (media) {
          hit = { asset: entry.asset, media };
          break;
        }
      }
      if (!hit) {
        warnings.push({
          code: 'reference-media-invalid',
          message: `参考图媒体 ${mediaId} 不属于本镜绑定的资产图片，已在编译时跳过。`,
        });
        continue;
      }
      push(hit.asset, hit.media);
    }
    return refs;
  }
  warnings.push({ code: 'references-invalid', message: '分镜的参考图选择格式不合法，已按不使用参考图处理。' });
  return refs;
}

/* ── fingerprint ─────────────────────────────────────────────────────── */

/**
 * LEGACY (M1/M1.5) revision-based fingerprint, kept for old generation records
 * that have no `fingerprintScheme` (see M1.6 §6.5 compatibility rules). New
 * generations use `computeResolvedInputFingerprint` instead. Covers project
 * aspectRatio/style, the shot's visible content and bindings, and every bound
 * asset's id/kind/revision. Deliberately excludes titles, model names, and
 * the project revision.
 */
export function computeInputFingerprint({ project, shot, assetsById }) {
  const bound = boundAssetEntries(shot, assetsById);
  const payload = {
    aspectRatio: project?.aspectRatio ?? '16:9',
    style: project?.style ?? '',
    shot: {
      description: shot?.description ?? '',
      camera: shot?.camera ?? '',
      plannedDurationSec: shot?.plannedDurationSec ?? 0,
      sceneId: shot?.sceneId ?? null,
      characterIds: Array.isArray(shot?.characterIds) ? [...shot.characterIds] : [],
      propIds: Array.isArray(shot?.propIds) ? [...shot.propIds] : [],
      extraAssetIds: Array.isArray(shot?.extraAssetIds) ? [...shot.extraAssetIds] : [],
      dialogue: (Array.isArray(shot?.dialogue) ? shot.dialogue : []).map((item) => ({
        speakerId: item?.speakerId ?? null,
        text: item?.text ?? '',
        delivery: item?.delivery ?? '',
      })),
      generationMode: shot?.generationMode === 'direct' ? 'direct' : 'keyframe',
      referenceMediaIds:
        Array.isArray(shot?.referenceMediaIds) ? [...shot.referenceMediaIds] : null,
    },
    assets: bound.map((entry) =>
      entry.asset
        ? { id: entry.asset.id, kind: entry.asset.kind, revision: entry.asset.revision }
        : { id: entry.id, kind: null, revision: null },
    ),
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

/** Explicit alias for the legacy revision fingerprint (M1.6 compatibility). */
export const computeLegacyInputFingerprint = computeInputFingerprint;

/**
 * M1.6 `resolved-v1` content fingerprint: SHA-256 over only the content that
 * actually reaches the prompt.
 *
 * Included: project aspect/style (trimmed), shot description/camera (trimmed),
 * planned duration, generation mode, resolved dialogue lines (speaker display
 * name/text/delivery), bound assets in binding order (slot, id/kind/name,
 * resolved non-empty description, resolved non-empty key/label/value facets),
 * and the actual resolved reference list (media id, asset identity, role,
 * caption, order).
 *
 * Excluded on purpose: tags, aliases, summary, status, asset revision,
 * variant/config names, variant ids, unselected variants, raw
 * `referenceMediaIds` selection mode, `assetVariants` raw map, raw binding id
 * arrays (captured through the resolved asset list), empty facet values and
 * whitespace-only descriptions that the prompt never prints.
 */
export function computeResolvedInputFingerprint({ project, shot, assetsById }) {
  const bound = boundAssetEntries(shot, assetsById);
  const warnings = [];
  const references = selectReferences({ shot, bound, warnings });

  const characterNames = new Map();
  for (const entry of bound) {
    if (entry.slot === 'character' && entry.asset) {
      characterNames.set(
        entry.asset.id,
        typeof entry.asset.name === 'string' && entry.asset.name ? entry.asset.name : entry.asset.id,
      );
    }
  }
  const dialogue = [];
  for (const item of Array.isArray(shot?.dialogue) ? shot.dialogue : []) {
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const speakerId = typeof item?.speakerId === 'string' && item.speakerId ? item.speakerId : null;
    let speaker = '旁白';
    if (speakerId) speaker = characterNames.get(speakerId) || '未知角色';
    const delivery = typeof item?.delivery === 'string' ? item.delivery.trim() : '';
    dialogue.push({ speaker, text, delivery });
  }

  const assets = [];
  for (const entry of bound) {
    if (!entry.asset) {
      assets.push({ slot: entry.slot, id: entry.id, missing: true });
      continue;
    }
    const asset = entry.asset;
    const config = entry.config;
    const description = typeof config?.description === 'string' ? config.description.trim() : '';
    const facets = [];
    for (const facet of Array.isArray(config?.facets) ? config.facets : []) {
      const value = typeof facet?.value === 'string' ? facet.value.trim() : '';
      if (!value) continue;
      facets.push({ key: facet.key, label: facet.label || facet.key, value });
    }
    assets.push({
      slot: entry.slot,
      id: asset.id,
      kind: asset.kind,
      name: typeof asset.name === 'string' && asset.name ? asset.name : asset.id,
      description,
      facets,
    });
  }

  const payload = {
    scheme: RESOLVED_FINGERPRINT_SCHEME,
    aspectRatio: project?.aspectRatio ?? '16:9',
    style: typeof project?.style === 'string' ? project.style.trim() : '',
    shot: {
      description: typeof shot?.description === 'string' ? shot.description.trim() : '',
      camera: typeof shot?.camera === 'string' ? shot.camera.trim() : '',
      // Same fallback as the L0 spec/prompt: a malformed duration prints as 6.
      plannedDurationSec: Number.isInteger(shot?.plannedDurationSec) ? shot.plannedDurationSec : 6,
      generationMode: shot?.generationMode === 'direct' ? 'direct' : 'keyframe',
      dialogue,
      references: references.map((ref) => ({
        mediaId: ref.mediaId,
        assetId: ref.assetId,
        assetKind: ref.assetKind,
        assetName: ref.assetName,
        role: ref.role,
        caption: ref.caption,
      })),
    },
    assets,
  };
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

/* ── layer text ──────────────────────────────────────────────────────── */

function buildShotLayer({ shot, bound, warnings }) {
  const characterNames = new Map();
  for (const entry of bound) {
    if (entry.slot === 'character' && entry.asset) {
      characterNames.set(entry.asset.id, typeof entry.asset.name === 'string' && entry.asset.name ? entry.asset.name : entry.asset.id);
    }
  }
  const description = typeof shot.description === 'string' ? shot.description.trim() : '';
  const camera = typeof shot.camera === 'string' ? shot.camera.trim() : '';
  const lines = [description || '（未填写镜头描述）'];
  if (camera) lines.push(`镜头语言：${camera}`);
  const dialogueLines = [];
  for (const item of Array.isArray(shot.dialogue) ? shot.dialogue : []) {
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    const speakerId = typeof item?.speakerId === 'string' && item.speakerId ? item.speakerId : null;
    let speaker = '旁白';
    if (speakerId) {
      const known = characterNames.get(speakerId);
      if (known) {
        speaker = known;
      } else {
        speaker = '未知角色';
        warnings.push({
          code: 'dialogue-speaker-unknown',
          message: `台词说话人 ${speakerId} 不在本镜绑定的角色中，已按未知角色输出。`,
        });
      }
    }
    const delivery = typeof item?.delivery === 'string' ? item.delivery.trim() : '';
    dialogueLines.push(`- ${speaker}：${text}${delivery ? `（${delivery}）` : ''}`);
  }
  if (dialogueLines.length > 0) {
    lines.push(`[${DIALOGUE_HEADER}]`, ...dialogueLines);
  }
  return {
    id: 'shot',
    priority: 100,
    title: TITLES.shot,
    content: lines.join('\n'),
    sources: [
      'shot.description',
      ...(camera ? ['shot.camera'] : []),
      ...(dialogueLines.length > 0 ? ['shot.dialogue'] : []),
    ],
  };
}

function buildAssetsLayer({ bound }) {
  const lines = [DECLARATION_SHOT_OVER_ASSETS];
  const sources = [];
  for (const entry of bound) {
    if (!entry.asset) continue;
    const asset = entry.asset;
    const config = entry.config;
    const label = ASSET_KIND_LABELS[asset.kind] || '资产';
    lines.push('', `【${label}】${typeof asset.name === 'string' && asset.name ? asset.name : asset.id}`);
    sources.push(`asset:${asset.id}@${asset.revision}${config && !config.isDefault ? `#${config.id}` : ''}`);
    const description = typeof config?.description === 'string' ? config.description.trim() : '';
    if (description) lines.push(`描述：${description}`);
    for (const facet of Array.isArray(config?.facets) ? config.facets : []) {
      if (!facet || typeof facet !== 'object') continue;
      const value = typeof facet.value === 'string' ? facet.value.trim() : '';
      if (!value) continue;
      const title = (typeof facet.label === 'string' && facet.label.trim()) || facet.key || '设定';
      lines.push(`${title}：${value}`);
    }
  }
  return {
    id: 'assets',
    priority: 60,
    title: TITLES.assets,
    content: lines.join('\n'),
    sources,
  };
}

function buildStyleLayer({ project }) {
  const style = typeof project?.style === 'string' ? project.style.trim() : '';
  if (!style) return null;
  return {
    id: 'style',
    priority: 30,
    title: TITLES.style,
    content: style,
    sources: ['project.style'],
  };
}

function buildSpecLayer({ project, shot, engine, mode }) {
  const allowed = videoSpec(engine.videoModel).allowedDurations;
  const duration = Number.isInteger(shot.plannedDurationSec) ? shot.plannedDurationSec : 6;
  const lines = [
    `画面比例：${project?.aspectRatio ?? '16:9'}`,
    `目标时长：${duration} 秒`,
    `生成方式：${mode === 'direct' ? '直出视频（direct）' : '首帧驱动（keyframe）'}`,
    `视频分辨率：${engine.videoResolution || '768P'}`,
    `原生音频：${engine.videoGenerateAudio ? '启用（由视频模型直接生成）' : '禁用（M1 不生成配音）'}`,
  ];
  if (!allowed.includes(duration)) {
    lines.push('（当前计划时长不在该视频模型支持范围内，生成前会被校验拦截）');
  }
  return {
    id: 'spec',
    priority: 10,
    title: TITLES.spec,
    content: lines.join('\n'),
    sources: ['project.aspectRatio', 'shot.plannedDurationSec', 'shot.generationMode', 'settings.engine'],
  };
}

function buildReferenceBlock(references) {
  const lines = [DECLARATION_REFERENCES];
  for (const ref of references) {
    const label = ASSET_KIND_LABELS[ref.assetKind] || '资产';
    const role = ref.role ? ref.role : '参考图';
    const caption = ref.caption ? `（${ref.caption}）` : '';
    lines.push(`参考图 ${ref.index}：${label}「${ref.assetName}」— ${role}${caption}`);
  }
  return `[${TITLES.references}]\n${lines.join('\n')}`;
}

/* ── truncation & assembly ───────────────────────────────────────────── */

/**
 * Join prompt segments and, when over `max`, truncate from the lowest creative
 * priority upward (spec → style → assets → references → first-frame → L1).
 * L1 is only cut when it alone exceeds the limit.
 */
export function assemblePrompt(segments, max, warnings, promptName) {
  const SEP = '\n\n';
  const parts = segments
    .filter((segment) => segment && segment.text)
    .map((segment, index) => ({ id: segment.id, priority: segment.priority, index, text: segment.text }));
  const join = () => parts.filter((part) => part.text).map((part) => part.text).join(SEP);
  let truncated = false;
  let shotTruncated = false;
  let guard = 0;
  while (join().length > max && guard < 500) {
    guard += 1;
    const active = parts.filter((part) => part.text);
    if (active.length === 0) break;
    const target = [...active].sort((a, b) => a.priority - b.priority || b.index - a.index)[0];
    if (!target) break;
    const excess = join().length - max;
    if (target.id === 'shot') {
      // L1 alone is too long: truncate it directly and record a dedicated warning.
      target.text = target.text.slice(0, Math.max(0, target.text.length - excess));
      shotTruncated = true;
      truncated = true;
      break;
    }
    if (target.text.length <= excess) {
      target.text = '';
    } else {
      target.text = target.text.slice(0, target.text.length - excess);
    }
    truncated = true;
  }
  if (truncated) {
    warnings.push({
      code: 'prompt-truncated',
      message: `${
        promptName === 'image' ? '图片提示词' : '视频提示词'
      }超过 ${max} 字符上限，已从低优先级内容尾部截断。`,
    });
  }
  if (shotTruncated) {
    warnings.push({
      code: 'shot-truncated',
      message: '镜头要求本身超过提示词上限，已截断；请精简分镜描述。',
    });
  }
  return join();
}

/* ── compile ─────────────────────────────────────────────────────────── */

/**
 * Compile one shot into layered prompts.
 *
 * @param {object} input
 * @param {object} input.project
 * @param {object} input.shot
 * @param {Map<string,object>|object} input.assetsById
 * @param {object} [input.settings] full settings (uses `engine`)
 */
export function compileShot({ project, shot, assetsById, settings }) {
  const engine = settings?.engine || {};
  const map = assetMap(assetsById);
  const warnings = [];
  const mode = shot.generationMode === 'direct' ? 'direct' : 'keyframe';
  const durationSec = Number.isInteger(shot.plannedDurationSec) ? shot.plannedDurationSec : 6;

  const bound = boundAssetEntries(shot, map);
  for (const entry of bound) {
    if (!entry.asset) {
      warnings.push({
        code: 'missing-asset',
        message: `分镜引用的资产不存在：${entry.id}（${entry.slot}）。`,
      });
    } else if (entry.asset.status === 'archived') {
      warnings.push({
        code: 'archived-asset',
        message: `资产「${entry.asset.name || entry.asset.id}」已归档，仍可用于生成。`,
      });
    }
    if (entry.asset && entry.config?.variantMissing) {
      warnings.push({
        code: 'variant-missing',
        message: `资产「${entry.asset.name || entry.asset.id}」所选配置 ${entry.requestedVariantId} 不存在，已回退默认配置。`,
      });
    }
  }

  const assetSelections = [];
  for (const entry of bound) {
    if (!entry.asset || !entry.config) continue;
    const config = entry.config;
    assetSelections.push({
      assetId: entry.asset.id,
      assetName: typeof entry.asset.name === 'string' && entry.asset.name ? entry.asset.name : entry.asset.id,
      assetKind: entry.asset.kind,
      slot: entry.slot,
      variantId: config.isDefault ? null : config.id,
      variantName: config.name,
      isDefault: config.isDefault,
      description: config.description,
      facets: config.facets.map((facet) => ({ key: facet.key, label: facet.label, value: facet.value })),
      referenceImageMediaIds: [...config.referenceImageMediaIds],
    });
  }

  const references = selectReferences({ shot, bound, warnings });
  const image = imageSpec(engine.imageModel);
  const videoSupportsRefs = isH3Video(engine.videoModel);
  if (mode === 'keyframe') {
    if (references.length > 0 && !image.referenceImages) {
      warnings.push({
        code: 'references-unsupported-image',
        message: '当前首帧图片模型不支持参考图，参考图无法送入图片阶段；请改用 MiniMax-H3-Image 或取消参考图选择。',
      });
    } else if (image.referenceImages && references.length > image.maxReferences) {
      warnings.push({
        code: 'reference-limit',
        message: `参考图数量（${references.length} 张）超过图片模型上限（${image.maxReferences} 张）。`,
      });
    }
  } else if (references.length > 0) {
    if (!videoSupportsRefs) {
      warnings.push({
        code: 'references-unsupported-video',
        message: '当前视频模型不支持参考图直出；请改用 MiniMax-H3 视频模型或取消参考图选择。',
      });
    } else if (references.length > MAX_VIDEO_REFERENCES) {
      warnings.push({
        code: 'reference-limit',
        message: `参考图数量（${references.length} 张）超过视频模型直出上限（${MAX_VIDEO_REFERENCES} 张）。`,
      });
    }
  }

  const indexedRefs = references.map((ref, index) => ({ index: index + 1, ...ref }));
  const shotLayer = buildShotLayer({ shot, bound, warnings });
  const assetsLayer = buildAssetsLayer({ bound });
  const styleLayer = buildStyleLayer({ project });
  const specLayer = buildSpecLayer({ project, shot, engine, mode });
  const layers = [shotLayer, assetsLayer, ...(styleLayer ? [styleLayer] : []), specLayer];

  const referenceBlock = indexedRefs.length > 0 ? buildReferenceBlock(indexedRefs) : '';
  const firstFrameBlock = `[${TITLES.firstFrame}]\n${FIRST_FRAME_INSTRUCTION}`;

  const common = [
    { id: 'shot', priority: 100, text: `[${shotLayer.title}]\n${shotLayer.content}` },
    { id: 'assets', priority: 60, text: `[${assetsLayer.title}]\n${assetsLayer.content}` },
    styleLayer ? { id: 'style', priority: 30, text: `[${styleLayer.title}]\n${styleLayer.content}` } : null,
    { id: 'spec', priority: 10, text: `[${specLayer.title}]\n${specLayer.content}` },
  ].filter(Boolean);

  // Image prompt: L1 + L2 + reference block + L3 + spec (no first-frame block).
  const imageSegments = [
    common.find((s) => s.id === 'shot'),
    common.find((s) => s.id === 'assets'),
    referenceBlock ? { id: 'refs', priority: 80, text: referenceBlock } : null,
    common.find((s) => s.id === 'style'),
    common.find((s) => s.id === 'spec'),
  ].filter(Boolean);
  const imagePrompt = assemblePrompt(imageSegments, IMAGE_PROMPT_MAX, warnings, 'image');

  // Video prompt:
  //   keyframe: L1 + L2 + first-frame instruction + L3 + spec (no reference block)
  //   direct:   L1 + L2 + reference block + L3 + spec
  const videoSegments = [
    common.find((s) => s.id === 'shot'),
    common.find((s) => s.id === 'assets'),
    mode === 'keyframe'
      ? { id: 'firstFrame', priority: 90, text: firstFrameBlock }
      : referenceBlock
        ? { id: 'refs', priority: 80, text: referenceBlock }
        : null,
    common.find((s) => s.id === 'style'),
    common.find((s) => s.id === 'spec'),
  ].filter(Boolean);
  const videoPrompt = assemblePrompt(videoSegments, VIDEO_PROMPT_MAX, warnings, 'video');

  return {
    inputFingerprint: computeResolvedInputFingerprint({ project, shot, assetsById: map }),
    fingerprintScheme: RESOLVED_FINGERPRINT_SCHEME,
    layers,
    prompts: { image: imagePrompt, video: videoPrompt },
    references: indexedRefs,
    assetSelections,
    warnings,
    limits: {
      imagePromptMax: IMAGE_PROMPT_MAX,
      videoPromptMax: VIDEO_PROMPT_MAX,
      maxImageReferences: maxImageReferences(engine),
      maxVideoReferences: maxVideoReferences(engine),
    },
    mode,
    durationSec,
  };
}

/** Compile, returning null instead of throwing (used for stale detection). */
export function safeCompileShot(input) {
  try {
    return compileShot(input);
  } catch {
    return null;
  }
}

/* ── creative-layer text for duration estimation (M1.5) ──────────────── */

export const DURATION_CREATIVE_MAX_CHARS = 1800;

/**
 * Build the creative-layer text used by automatic duration estimation:
 * L1 shot requirements (description + camera + dialogue), L2 bound assets,
 * the reference-image mapping, and L3 project style — everything except the
 * L0 output spec, so the old `plannedDurationSec` / aspect / resolution are
 * never fed back to the model as a hint.
 *
 * The shot title and L1 content come first; overlong input is cut from the
 * tail (~1800 chars per shot by default), so the title and shot requirements
 * survive while lower-priority style/asset detail is dropped first.
 */
export function buildDurationCreativeText({ shot, compiled, maxChars = DURATION_CREATIVE_MAX_CHARS }) {
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : DURATION_CREATIVE_MAX_CHARS;
  const parts = [];
  const title = typeof shot?.title === 'string' ? shot.title.trim() : '';
  if (title) parts.push(`[镜头标题] ${title}`);
  for (const layer of Array.isArray(compiled?.layers) ? compiled.layers : []) {
    if (!layer || layer.id === 'spec') continue;
    parts.push(`[${layer.title}]\n${layer.content}`);
  }
  const refs = Array.isArray(compiled?.references) ? compiled.references : [];
  if (refs.length > 0) {
    const lines = [DECLARATION_REFERENCES];
    for (const ref of refs) {
      const label = ASSET_KIND_LABELS[ref.assetKind] || '资产';
      const role = ref.role || '参考图';
      const caption = ref.caption ? `（${ref.caption}）` : '';
      lines.push(`参考图 ${ref.index}：${label}「${ref.assetName}」— ${role}${caption}`);
    }
    parts.push(`[${TITLES.references}]\n${lines.join('\n')}`);
  }
  const full = parts.join('\n\n');
  if (full.length <= limit) return full;
  return `${full.slice(0, Math.max(0, limit - 1)).replace(/\s+$/, '')}…`;
}

/* ── validator ───────────────────────────────────────────────────────── */

/**
 * Assess whether a shot can be generated with the given engine snapshot and
 * credential availability. Returns `{ canGenerate, errors, warnings }` with
 * user-readable strings (contract 6.3).
 *
 * `preview: true` is used by `prompt-preview` only: an `auto` shot whose
 * current estimate is outside the model's allowed durations is NOT blocked
 * there (it will be re-estimated before generation); it gets an
 * `autoDurationPending` warning instead. `fixed` shots and every strict
 * (creation/execution) validation keep the hard duration error.
 */
export function validateGeneration({ shot, compiled, engine, hasApiKey, preview = false }) {
  const errors = [];
  const warnings = [];
  const pushWarning = (value) => {
    const message = typeof value === 'string' ? value : value?.message;
    if (message && !warnings.includes(message)) warnings.push(message);
  };
  const pushError = (message) => {
    if (message && !errors.includes(message)) errors.push(message);
  };

  for (const warning of Array.isArray(compiled?.warnings) ? compiled.warnings : []) {
    if (warning?.code === 'missing-asset') pushError(warning.message);
    else pushWarning(warning);
  }

  if (!hasApiKey) {
    pushError('未配置 MiniMax API Key：请在「引擎」页保存 API Key（写入 DSH 凭据 MINIMAX_API_KEY），或设置同名环境变量。');
  }
  const provider = engine?.provider || 'minimax';
  if (provider !== 'minimax') {
    pushError(`生成引擎 provider 必须为 minimax（当前：${provider}）。`);
  }
  if (!engine?.imageModel || !String(engine.imageModel).trim()) {
    pushError('未配置图片模型，请在「引擎」页填写（例如 MiniMax-H3-Image）。');
  }
  if (!engine?.videoModel || !String(engine.videoModel).trim()) {
    pushError('未配置视频模型，请在「引擎」页填写（例如 MiniMax-H3）。');
  }

  const description = typeof shot?.description === 'string' ? shot.description.trim() : '';
  if (!description) {
    pushError('分镜描述为空，请先填写本镜的画面与动作描述。');
  }

  const mode = shot?.generationMode === 'direct' ? 'direct' : 'keyframe';
  const duration = Number.isInteger(shot?.plannedDurationSec) ? shot.plannedDurationSec : 0;
  const durationMode = shot?.durationMode === 'auto' ? 'auto' : 'fixed';
  const spec = videoSpec(engine?.videoModel);
  if (!spec.allowedDurations.includes(duration)) {
    if (durationMode === 'auto' && preview) {
      pushWarning(
        `自动时长待重新估算（autoDurationPending）：当前估算 ${duration} 秒不在当前视频模型（${engine?.videoModel || '未配置'}）支持范围内（${spec.minDuration}–${spec.maxDuration} 秒），生成前会先自动重新估算。`,
      );
    } else if (durationMode === 'auto') {
      pushError(
        `当前视频模型（${engine?.videoModel || '未配置'}）仅支持 ${spec.minDuration}–${spec.maxDuration} 秒（可用：${spec.allowedDurations.join('、')} 秒），自动时长当前估算为 ${duration} 秒，请先重新估算自动时长后再生成。`,
      );
    } else {
      pushError(
        `当前视频模型（${engine?.videoModel || '未配置'}）仅支持 ${spec.minDuration}–${spec.maxDuration} 秒（可用：${spec.allowedDurations.join('、')} 秒），当前计划时长为 ${duration} 秒，请调整分镜时长。`,
      );
    }
  }

  const references = Array.isArray(compiled?.references) ? compiled.references : [];
  if (mode === 'keyframe') {
    const image = imageSpec(engine?.imageModel);
    if (references.length > 0) {
      if (!image.referenceImages) {
        pushError('当前图片模型不支持参考图生成，请改用 MiniMax-H3-Image 或取消参考图选择。');
      } else if (references.length > image.maxReferences) {
        pushError(`参考图数量超过图片模型上限（最多 ${image.maxReferences} 张，当前 ${references.length} 张），请减少参考图选择。`);
      }
    }
  } else if (references.length > 0) {
    if (!isH3Video(engine?.videoModel)) {
      pushError('当前视频模型不支持参考图直出，请改用 MiniMax-H3 视频模型或取消参考图选择。');
    } else if (references.length > MAX_VIDEO_REFERENCES) {
      pushError(`参考图数量超过视频模型直出上限（最多 ${MAX_VIDEO_REFERENCES} 张，当前 ${references.length} 张），请减少参考图选择。`);
    }
  }

  if (compiled && compiled.mode !== mode) {
    pushError('生成方式与当前分镜设置不一致，请重新预览后再生成。');
  }

  if (engine?.videoGenerateAudio && !isH3Video(engine?.videoModel)) {
    pushWarning('当前视频模型不支持原生音频，生成时将忽略「原生音频」开关（不发送 generate_audio）。');
  }

  return { canGenerate: errors.length === 0, errors, warnings };
}

export { IMAGE_PROMPT_MAX, VIDEO_PROMPT_MAX };
