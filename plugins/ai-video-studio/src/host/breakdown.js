/**
 * AI storyboard breakdown (contract section 7).
 *
 * Flow: validate the saved script → resolve the DSH LLM route (engine setting
 * or DSH default) → stream one completion → extract JSON → validate/normalize
 * → on invalid output make exactly one repair call → apply atomically under
 * the workspace mutex (new draft assets, old-storyboard backup, project
 * revision + 1). Any failure leaves project, assets, and storyboard untouched.
 */
import {
  LIMITS,
  ApiError,
  badRequest,
  cloneJson,
  conflict,
  isPlainObject,
  newId,
  normalizeName,
  notFound,
  nowIso,
  providerError,
  assetKindLabel,
} from './common.js';
import { withDefaultFacets } from './assets.js';
import { videoSpec } from './minimax.js';
import {
  LLM_TIMEOUT_MS,
  buildRepairPrompt,
  callLlmStream,
  extractJsonObject,
  resolveLlmRoute,
} from './llm.js';

export { extractJsonObject };

export const BREAKDOWN_LLM_TIMEOUT_MS = LLM_TIMEOUT_MS;

export const BREAKDOWN_SYSTEM_PROMPT = `你是「AI 视频工坊」的分镜拆解助手。你的任务是把用户提供的剧本拆解成可直接用于 AI 视频生成的结构化分镜与资产候选。

## 输出格式
只输出一个 JSON 对象，不要 Markdown 代码围栏，不要任何解释、前言或后记。JSON 结构必须严格如下：
{
  "title": "可选：项目标题建议（不会覆盖用户项目标题）",
  "style": "可选：画面风格建议（仅当用户未填写项目风格时采用）",
  "characters": [{ "name": "角色名", "summary": "一句话概要", "description": "外貌/服装/性格等文字设定" }],
  "scenes": [{ "name": "场景名", "summary": "一句话概要", "description": "环境/时间/光线等文字设定" }],
  "props": [{ "name": "道具名", "summary": "一句话概要", "description": "形态/材质等文字设定" }],
  "shots": [{
    "title": "镜头标题",
    "description": "本镜画面/动作的详细描述（最高优先级文本）",
    "camera": "景别/运镜/节奏",
    "durationSec": 6,
    "characters": ["角色名"],
    "scene": "场景名或null",
    "props": ["道具名"],
    "dialogue": [{ "speaker": "角色名或null", "text": "台词", "delivery": "语气/表演" }]
  }]
}

## 分镜 description 的硬性要求（最重要）
1. description 必须详细、具体、可直接作为 AI 视频提示词使用：写清主体与动作、环境与光影、构图/景别/机位、情绪氛围、关键细节与画面中的变化过程；不要只写抽象概括或剧情梗概。
2. description 是最高创作优先级；角色、场景、道具的文字预设只是默认设定。若本镜需要改变角色的外观、服装、发型、年龄、道具状态、场景布置或时间天气，必须在 description 中明确写出这些变化（例如“剪短头发、换成红色雨衣”），以覆盖资产预设。
3. 每个镜头只描述一个连续画面或一个连续动作段落，避免把多个时空跳跃塞进一个镜头。

## 拆镜与命名规则
- 按剧情节奏拆成多个镜头，建议 3–30 个（最多 100 个）；每个镜头时长必须在用户给出的“可用单镜时长”列表中选择，默认使用项目默认时长。
- 同一角色/场景/道具在所有镜头与候选列表中必须使用完全一致的名称。
- 优先复用“现有资产”列表中的精确名称或别名，不要为同一实体另起新名；确属新实体时才写入 characters / scenes / props 候选，并在候选中给出 description。
- shots[].characters / scene / props 填写实体名称；scene 无场景时为 null；没有道具时 props 为空数组。
- 对白放在 dialogue 数组中，不要混入画面 description（必要的表演动作可写在 description 里）；speaker 填角色名，旁白填 null；text 为台词原文；delivery 写语气/表演提示。没有台词时 dialogue 为空数组。
- durationSec 必须是数字且属于可用时长列表；在镜头中时长应与动作节奏匹配。
- 不要编造与剧本冲突的情节；保持与剧本相同的语言（中文剧本用中文，英文剧本用英文）。
- 不要输出 JSON 以外的任何内容。`;

function clipText(value, max) {
  const text = typeof value === 'string' ? value : '';
  if (text.length <= max) return { text, truncated: false };
  return { text: text.slice(0, max), truncated: true };
}

/* ── user prompt ─────────────────────────────────────────────────────── */

export function buildBreakdownUserPrompt({ project, assets, settings }) {
  const spec = videoSpec(settings?.engine?.videoModel);
  const allowed = spec.allowedDurations;
  const lines = [];
  lines.push('## 剧本');
  lines.push(typeof project.script === 'string' ? project.script.trim() : '');
  lines.push('');
  lines.push('## 拆解约束');
  lines.push(`- 画面比例：${project.aspectRatio || '16:9'}`);
  lines.push(`- 视频模型：${settings?.engine?.videoModel || '未配置'}`);
  lines.push(`- 可用单镜时长（秒）：${allowed.join('、')}`);
  lines.push(`- 项目默认时长：${project.defaultDurationSec} 秒`);
  lines.push(`- 建议镜头数：3–30（最多 ${LIMITS.breakdownShots} 个）`);
  lines.push(`- 项目风格：${project.style && project.style.trim() ? project.style.trim() : '（未指定，可在 style 中给出建议）'}`);
  const usable = (Array.isArray(assets) ? assets : [])
    .filter((asset) => asset && asset.status !== 'archived')
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(a.id).localeCompare(String(b.id)))
    .slice(0, LIMITS.assetContextCount);
  lines.push('');
  lines.push('## 现有资产（非归档；优先复用精确名称或别名）');
  if (usable.length === 0) {
    lines.push('（当前资产库为空，请在 characters / scenes / props 中给出新实体候选及 description）');
  } else {
    for (const asset of usable) {
      const aliases = Array.isArray(asset.aliases) && asset.aliases.length > 0 ? `｜别名：${asset.aliases.join('、')}` : '';
      const summary = asset.summary ? `｜概要：${asset.summary}` : '';
      lines.push(`- [${asset.kind}] ${asset.name}${aliases}${summary}`);
    }
    if ((Array.isArray(assets) ? assets : []).length > usable.length) {
      lines.push(`- （仅列出最近更新的 ${usable.length} 项，其余资产未列出）`);
    }
  }
  return lines.join('\n');
}

/* ── shape validation ────────────────────────────────────────────────── */

/** Validate the model output's shape; returns a list of repairable errors. */
export function checkBreakdownShape(value) {
  const errors = [];
  if (!isPlainObject(value)) {
    errors.push('返回值必须是 JSON 对象');
    return errors;
  }
  for (const key of ['characters', 'scenes', 'props']) {
    if (value[key] !== undefined && !Array.isArray(value[key])) errors.push(`${key} 必须是数组`);
  }
  if (!Array.isArray(value.shots)) {
    errors.push('shots 必须是非空数组');
    return errors;
  }
  if (value.shots.length === 0) {
    errors.push('shots 不能为空');
    return errors;
  }
  let usable = 0;
  value.shots.forEach((shot, index) => {
    if (!isPlainObject(shot)) {
      errors.push(`shots[${index}] 必须是对象`);
      return;
    }
    if (typeof shot.description === 'string' && shot.description.trim()) usable += 1;
    if (shot.characters !== undefined && !Array.isArray(shot.characters)) errors.push(`shots[${index}].characters 必须是数组`);
    if (shot.props !== undefined && !Array.isArray(shot.props)) errors.push(`shots[${index}].props 必须是数组`);
    if (shot.scene !== undefined && shot.scene !== null && typeof shot.scene !== 'string') {
      errors.push(`shots[${index}].scene 必须是字符串或 null`);
    }
    if (shot.dialogue !== undefined && !Array.isArray(shot.dialogue)) errors.push(`shots[${index}].dialogue 必须是数组`);
    if (shot.durationSec !== undefined && shot.durationSec !== null && !Number.isFinite(Number(shot.durationSec))) {
      errors.push(`shots[${index}].durationSec 必须是数字`);
    }
  });
  if (usable === 0) errors.push('至少需要一个包含非空 description 的分镜');
  return errors;
}

/* ── pure normalization plan ─────────────────────────────────────────── */

/**
 * Turn validated model output into the concrete apply plan: draft assets to
 * create and normalized shots. Pure (only ID/timestamp generation); the
 * service re-runs it under the mutex against fresh state.
 *
 * @returns {{ok: boolean, errors: string[], warnings: string[], newAssets: object[], shots: object[], style: string}}
 */
export function buildBreakdownPlan({ value, project, assets, settings, now = () => new Date() }) {
  const at = nowIso(now);
  const warnings = [];
  const warn = (message) => {
    if (message && !warnings.includes(message)) warnings.push(message);
  };
  const allAssets = Array.isArray(assets) ? assets : [];
  const nonArchived = allAssets
    .filter((asset) => asset && asset.status !== 'archived')
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || String(a.id).localeCompare(String(b.id)));
  const nameIndex = new Map();
  const aliasIndex = new Map();
  for (const asset of nonArchived) {
    const nameKey = `${asset.kind}:${normalizeName(asset.name)}`;
    if (nameKey !== `${asset.kind}:` && !nameIndex.has(nameKey)) nameIndex.set(nameKey, asset);
    for (const alias of Array.isArray(asset.aliases) ? asset.aliases : []) {
      const aliasKey = `${asset.kind}:${normalizeName(alias)}`;
      if (aliasKey !== `${asset.kind}:` && !aliasIndex.has(aliasKey)) aliasIndex.set(aliasKey, asset);
    }
  }
  const resolved = new Map(); // `${kind}:${norm}` → asset (existing matched, candidate, or new draft)
  const newAssets = [];
  const newDraftsByKey = new Map();

  const resolveExisting = (kind, name) => {
    const norm = normalizeName(name);
    if (!norm) return null;
    return nameIndex.get(`${kind}:${norm}`) || aliasIndex.get(`${kind}:${norm}`) || null;
  };
  const remember = (asset) => {
    const keys = [asset.name, ...(Array.isArray(asset.aliases) ? asset.aliases : [])];
    for (const key of keys) {
      const norm = normalizeName(key);
      if (norm) resolved.set(`${asset.kind}:${norm}`, asset);
    }
  };
  const makeDraft = (kind, name, summary, description) => {
    const clippedName = clipText(name, LIMITS.assetName);
    const clippedSummary = clipText(summary, LIMITS.breakdownSummary);
    const clippedDescription = clipText(description, LIMITS.breakdownDescription);
    if (clippedSummary.truncated) warn(`候选${assetKindLabel(kind)}「${clippedName.text}」的概要超过 ${LIMITS.breakdownSummary} 字符，已截断。`);
    if (clippedDescription.truncated) warn(`候选${assetKindLabel(kind)}「${clippedName.text}」的描述超过 ${LIMITS.breakdownDescription} 字符，已截断。`);
    const draft = {
      id: newId('ast'),
      kind,
      name: clippedName.text,
      aliases: [],
      summary: clippedSummary.text,
      description: clippedDescription.text,
      facets: withDefaultFacets(kind, undefined),
      media: [],
      tags: [],
      status: 'draft',
      revision: 1,
      createdAt: at,
      updatedAt: at,
    };
    newAssets.push(draft);
    newDraftsByKey.set(`${kind}:${normalizeName(draft.name)}`, draft);
    remember(draft);
    return draft;
  };

  // 1) Candidates: match existing non-archived assets first, else create drafts.
  const candidateGroups = [
    ['character', Array.isArray(value.characters) ? value.characters : []],
    ['scene', Array.isArray(value.scenes) ? value.scenes : []],
    ['prop', Array.isArray(value.props) ? value.props : []],
  ];
  for (const [kind, list] of candidateGroups) {
    const seen = new Set();
    for (const raw of list) {
      if (!isPlainObject(raw)) {
        warn('已忽略缺少名称的候选资产条目。');
        continue;
      }
      const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
      if (!rawName) {
        warn('已忽略缺少名称的候选资产条目。');
        continue;
      }
      const name = clipText(rawName, LIMITS.assetName).text;
      const norm = normalizeName(name);
      if (!norm) {
        warn(`已忽略无法识别的候选资产名称「${rawName}」。`);
        continue;
      }
      const key = `${kind}:${norm}`;
      const summary = typeof raw.summary === 'string' ? raw.summary : '';
      const description = typeof raw.description === 'string' ? raw.description : '';
      if (seen.has(key)) {
        // Merge missing candidate details into a draft created earlier; existing assets stay untouched.
        const draft = newDraftsByKey.get(key);
        if (draft) {
          if (!draft.summary && summary) draft.summary = clipText(summary.trim(), LIMITS.breakdownSummary).text;
          if (!draft.description && description) draft.description = clipText(description.trim(), LIMITS.breakdownDescription).text;
        }
        continue;
      }
      seen.add(key);
      const existing = resolveExisting(kind, name);
      if (existing) {
        resolved.set(key, existing);
        continue;
      }
      const draft = makeDraft(kind, name, summary.trim(), description.trim());
      if (description.trim()) {
        warn(`未匹配的${assetKindLabel(kind)}资产「${name}」已按 AI 候选描述创建为草稿资产。`);
      } else {
        warn(`未匹配的${assetKindLabel(kind)}资产「${name}」以空描述创建为草稿资产，请到资产库补充设定。`);
      }
    }
  }

  /** Resolve a reference, optionally creating an empty draft. */
  const resolveReference = (kind, rawName, { createOnMissing }) => {
    const rawText = typeof rawName === 'string' ? rawName.trim() : '';
    if (!rawText) return { asset: null, created: false };
    const name = clipText(rawText, LIMITS.assetName).text;
    const norm = normalizeName(name);
    if (!norm) return { asset: null, created: false };
    const key = `${kind}:${norm}`;
    if (resolved.has(key)) return { asset: resolved.get(key), created: false };
    const existing = resolveExisting(kind, name);
    if (existing) {
      resolved.set(key, existing);
      return { asset: existing, created: false };
    }
    if (!createOnMissing) return { asset: null, created: false };
    const draft = makeDraft(kind, name, '', '');
    return { asset: draft, created: true };
  };

  // 2) Shots
  const allowed = videoSpec(settings?.engine?.videoModel).allowedDurations;
  const defaultDuration = Number.isInteger(project.defaultDurationSec) ? project.defaultDurationSec : allowed[0];
  const rawShots = Array.isArray(value.shots) ? value.shots : [];
  let considered = rawShots;
  if (rawShots.length > LIMITS.breakdownShots) {
    warn(`AI 返回了 ${rawShots.length} 个分镜，超过上限 ${LIMITS.breakdownShots}，已截断保留前 ${LIMITS.breakdownShots} 个。`);
    considered = rawShots.slice(0, LIMITS.breakdownShots);
  }
  const shots = [];
  let droppedEmpty = 0;
  for (const [index, raw] of considered.entries()) {
    if (!isPlainObject(raw)) {
      droppedEmpty += 1;
      continue;
    }
    const descriptionClipped = clipText(typeof raw.description === 'string' ? raw.description.trim() : '', LIMITS.shotDescription);
    if (!descriptionClipped.text) {
      droppedEmpty += 1;
      continue;
    }
    const titleClipped = clipText(typeof raw.title === 'string' ? raw.title.trim() : '', LIMITS.shotTitle);
    const cameraClipped = clipText(typeof raw.camera === 'string' ? raw.camera.trim() : '', LIMITS.shotCamera);
    const shotLabel = titleClipped.text || `#${index + 1}`;
    if (descriptionClipped.truncated) warn(`镜头「${shotLabel}」的描述超过 ${LIMITS.shotDescription} 字符，已截断。`);

    // Duration normalization against the current video model.
    const rawNumber = Number(raw.durationSec);
    const requested = Number.isFinite(rawNumber) && rawNumber > 0 ? rawNumber : defaultDuration;
    let plannedDurationSec;
    if (Number.isInteger(requested) && allowed.includes(requested)) {
      plannedDurationSec = requested;
    } else {
      plannedDurationSec = allowed.includes(defaultDuration) ? defaultDuration : allowed[0];
    }
    if (plannedDurationSec !== requested) {
      warn(`镜头「${shotLabel}」的时长 ${raw.durationSec ?? requested} 秒不受当前视频模型支持，已调整为 ${plannedDurationSec} 秒。`);
    }

    const characterIds = [];
    const characterSeen = new Set();
    const rawCharacters = Array.isArray(raw.characters) ? raw.characters : [];
    for (const rawName of rawCharacters) {
      if (typeof rawName !== 'string') continue;
      const { asset, created } = resolveReference('character', rawName, { createOnMissing: true });
      if (!asset) continue;
      if (created) {
        warn(`镜头引用的角色「${asset.name}」未匹配现有资产或 AI 候选，已创建空描述草稿资产。`);
      }
      if (!characterSeen.has(asset.id)) {
        characterSeen.add(asset.id);
        characterIds.push(asset.id);
      }
    }

    let sceneId = null;
    if (typeof raw.scene === 'string' && raw.scene.trim()) {
      const { asset, created } = resolveReference('scene', raw.scene, { createOnMissing: true });
      if (asset) {
        sceneId = asset.id;
        if (created) warn(`镜头引用的场景「${asset.name}」未匹配现有资产或 AI 候选，已创建空描述草稿资产。`);
      }
    }

    const propIds = [];
    const propSeen = new Set();
    const rawProps = Array.isArray(raw.props) ? raw.props : [];
    for (const rawName of rawProps) {
      if (typeof rawName !== 'string') continue;
      const { asset, created } = resolveReference('prop', rawName, { createOnMissing: true });
      if (!asset) continue;
      if (created) {
        warn(`镜头引用的道具「${asset.name}」未匹配现有资产或 AI 候选，已创建空描述草稿资产。`);
      }
      if (!propSeen.has(asset.id)) {
        propSeen.add(asset.id);
        propIds.push(asset.id);
      }
    }

    // Dialogue: map speakers to character assets; append to characterIds when needed.
    const dialogue = [];
    const rawDialogue = Array.isArray(raw.dialogue) ? raw.dialogue : [];
    for (const line of rawDialogue) {
      if (!isPlainObject(line)) continue;
      const text = clipText(typeof line.text === 'string' ? line.text.trim() : '', LIMITS.dialogueText);
      if (!text.text) continue;
      if (text.truncated) warn(`镜头「${shotLabel}」的台词超过 ${LIMITS.dialogueText} 字符，已截断。`);
      const delivery = clipText(typeof line.delivery === 'string' ? line.delivery.trim() : '', LIMITS.dialogueDelivery);
      let speakerId = null;
      const speakerName = typeof line.speaker === 'string' ? line.speaker.trim() : '';
      if (speakerName) {
        const { asset } = resolveReference('character', speakerName, { createOnMissing: false });
        if (asset) {
          speakerId = asset.id;
          if (!characterSeen.has(asset.id)) {
            characterSeen.add(asset.id);
            characterIds.push(asset.id);
            remember(asset);
          }
        } else {
          warn(`镜头「${shotLabel}」的台词说话人「${speakerName}」无法关联到角色，已设为旁白。`);
        }
      }
      dialogue.push({ id: newId('dlg'), speakerId, text: text.text, delivery: delivery.text });
    }

    shots.push({
      id: newId('sht'),
      title: titleClipped.text,
      description: descriptionClipped.text,
      camera: cameraClipped.text,
      plannedDurationSec,
      sceneId,
      characterIds,
      propIds,
      extraAssetIds: [],
      assetVariants: {},
      dialogue,
      generationMode: 'keyframe',
      durationMode: 'auto',
      referenceMediaIds: null,
      createdAt: at,
      updatedAt: at,
    });
  }
  if (droppedEmpty > 0) warn(`已丢弃 ${droppedEmpty} 个描述为空或格式无效的分镜。`);

  // 3) Project style fallback (only when currently empty).
  let style = typeof project.style === 'string' ? project.style : '';
  if (!style.trim() && typeof value.style === 'string' && value.style.trim()) {
    const clipped = clipText(value.style.trim(), LIMITS.projectStyle);
    style = clipped.text;
    if (clipped.truncated) warn(`AI 建议的项目风格超过 ${LIMITS.projectStyle} 字符，已截断。`);
  }

  if (shots.length === 0) {
    return {
      ok: false,
      errors: ['没有可用分镜：所有分镜的 description 均为空或格式无效'],
      warnings,
      newAssets,
      shots,
      style,
    };
  }
  return { ok: true, errors: [], warnings, newAssets, shots, style };
}

export function createBreakdownService({
  store,
  engine,
  service,
  timing = {},
  logger = console,
}) {
  const now = store.now || (() => new Date());
  const llmTimeoutMs = Number.isFinite(timing.llmTimeoutMs) ? timing.llmTimeoutMs : BREAKDOWN_LLM_TIMEOUT_MS;

  /**
   * Run the breakdown. Returns `{ project, warnings }`; throws ApiError on any
   * failure without modifying project or assets.
   */
  async function breakdown(projectId, { signal } = {}) {
    const initialProject = await store.readProject(projectId);
    if (!initialProject) throw notFound('项目不存在。', 'project-not-found');
    const script = typeof initialProject.script === 'string' ? initialProject.script : '';
    if (!script.trim()) {
      throw badRequest('剧本为空：请先填写剧本并保存，再进行 AI 拆镜。', { field: 'script' });
    }
    if (script.length > LIMITS.breakdownScript) {
      throw badRequest(`剧本超过 ${LIMITS.breakdownScript} 字符的拆镜上限，请缩短或分段后再拆镜。`, {
        field: 'script',
        length: script.length,
        max: LIMITS.breakdownScript,
      });
    }
    if (signal?.aborted) throw new ApiError(499, 'client-aborted', '拆镜请求已取消。');

    const { llm, route, settings } = await resolveLlmRoute({
      engine,
      service,
      feature: '拆镜',
      modelLabel: '拆镜模型',
    });

    const assetsSnapshot = await store.listAssets();
    const userPrompt = buildBreakdownUserPrompt({ project: initialProject, assets: assetsSnapshot, settings });
    const deadline = Date.now() + llmTimeoutMs;
    const callOptions = {
      llm,
      route,
      system: BREAKDOWN_SYSTEM_PROMPT,
      signal,
      feature: '拆镜',
      subject: '剧本',
      contextHint: '请缩短剧本或拆成更短的片段后重试。',
      timeoutStatus: 504,
    };

    const rawText = await callLlmStream({
      ...callOptions,
      user: userPrompt,
      timeoutMs: Math.max(10, deadline - Date.now()),
    });
    if (signal?.aborted) throw new ApiError(499, 'client-aborted', '拆镜请求已取消。');

    let value = null;
    {
      const parsed = extractJsonObject(rawText);
      let errors = parsed.ok ? checkBreakdownShape(parsed.value) : [`返回内容不是合法 JSON：${parsed.error}`];
      let plan = null;
      if (errors.length === 0) {
        plan = buildBreakdownPlan({ value: parsed.value, project: initialProject, assets: assetsSnapshot, settings, now });
        if (!plan.ok) errors = plan.errors;
      }
      if (errors.length === 0) {
        value = parsed.value;
      } else {
        // One repair attempt: send the raw output and validation errors back.
        const repairPrompt = buildRepairPrompt({ rawOutput: rawText, errors });
        const repairedText = await callLlmStream({
          ...callOptions,
          user: repairPrompt,
          timeoutMs: Math.max(10, deadline - Date.now()),
        });
        if (signal?.aborted) throw new ApiError(499, 'client-aborted', '拆镜请求已取消。');
        const repaired = extractJsonObject(repairedText);
        if (!repaired.ok) {
          throw providerError(`AI 返回内容无法解析为 JSON（修复重试后仍失败）：${repaired.error}`, undefined, 'invalid-llm-output');
        }
        const repairedErrors = checkBreakdownShape(repaired.value);
        if (repairedErrors.length > 0) {
          throw providerError(`AI 返回内容不符合拆镜格式（修复重试后仍失败）：${repairedErrors.join('；')}`, { errors: repairedErrors }, 'invalid-llm-output');
        }
        const repairedPlan = buildBreakdownPlan({ value: repaired.value, project: initialProject, assets: assetsSnapshot, settings, now });
        if (!repairedPlan.ok) {
          throw providerError(`AI 返回内容不符合拆镜格式（修复重试后仍失败）：${repairedPlan.errors.join('；')}`, { errors: repairedPlan.errors }, 'invalid-llm-output');
        }
        value = repaired.value;
      }
    }

    let project = null;
    let warnings = [];
    await store.exclusive(async () => {
      const current = await store.readProject(projectId);
      if (!current) throw notFound('项目不存在。', 'project-not-found');
      if (current.script !== initialProject.script) {
        throw conflict('剧本在拆镜期间已被修改，本次结果未写入，请重新拆镜。', { projectRevision: current.revision }, 'script-changed');
      }
      const freshAssets = await store.listAssets();
      const plan = buildBreakdownPlan({
        value,
        project: current,
        assets: freshAssets,
        settings,
        now,
      });
      if (!plan.ok) {
        throw providerError(`AI 返回内容不符合拆镜格式：${plan.errors.join('；')}`, { errors: plan.errors }, 'invalid-llm-output');
      }
      const createdIds = [];
      try {
        for (const asset of plan.newAssets) {
          await store.writeAsset(asset);
          createdIds.push(asset.id);
        }
        if (current.shots.length > 0) {
          await store.writeBackup(projectId, cloneJson(current.shots), now());
        }
        const next = {
          ...current,
          shots: plan.shots,
          style: plan.style,
          revision: current.revision + 1,
          updatedAt: nowIso(now),
        };
        await store.writeProject(next);
        project = next;
        warnings = plan.warnings;
      } catch (error) {
        // Roll back newly created draft assets; old shots/project were not rewritten.
        for (const id of createdIds) {
          try {
            await store.deleteAssetDir(id);
          } catch {
            /* best-effort cleanup */
          }
        }
        logger?.warn?.(`[ai-video-studio] breakdown apply failed: ${error instanceof Error ? error.message : String(error)}`);
        throw error;
      }
    });
    return { project, warnings };
  }

  return { breakdown, llmTimeoutMs };
}
