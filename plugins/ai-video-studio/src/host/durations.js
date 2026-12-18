/**
 * Automatic duration estimation (M1.5 §2): `POST /projects/:id/durations/plan`.
 *
 * Selects `durationMode: 'auto'` targets (fixed shots are ignored), compiles
 * each target's creative layers (L1/L2/L3 + reference mapping, never the L0
 * output spec / old duration), asks the same DSH LLM used by AI breakdown for
 * one batch of allowed durations, normalizes the result against the current
 * video model's allowed set, and writes only changed `plannedDurationSec`
 * values. No writes happen on LLM/parse failures, revision conflicts, or
 * skipped active-job shots; revision only bumps when a duration changed.
 */
import {
  ACTIVE_JOB_STATUSES,
  ApiError,
  badRequest,
  cloneJson,
  isId,
  isPlainObject,
  notFound,
  nowIso,
  providerError,
  revisionConflict,
} from './common.js';
import { buildDurationCreativeText, compileShot } from './compiler.js';
import { buildRepairPrompt, callLlmStream, extractJsonObject, LLM_TIMEOUT_MS, resolveLlmRoute } from './llm.js';
import { videoSpec } from './minimax.js';

export const DURATION_ESTIMATE_SYSTEM_PROMPT = `你是「AI 视频工坊」的自动时长估算助手。用户会给出若干分镜的创作层提示词（镜头要求、绑定资产预设、参考图对应、项目风格；不含输出规格与旧时长），请为每个分镜估算最合适的视频生成时长（秒）。

## 输出格式
只输出一个 JSON 对象，不要 Markdown 代码围栏，不要任何解释、前言或后记：
{"plans":[{"index":1,"durationSec":6,"reason":"短句对白，动作集中"}]}

## 规则
1. index 为输入分镜的 1-based 序号；必须为每个分镜恰好给出一项，不要遗漏或重复。
2. durationSec 必须是整数，且必须属于用户给出的“允许的单镜时长”列表；不要输出列表之外的数值。
3. 依据分镜描述（镜头要求）的动作量与节奏、对白长度（台词越长通常需要更多时长）、镜头语言（景别/运镜/节奏）和画面信息量判断：动作集中/短对白取较短时长，长动作/多信息/慢运镜取较长时长。
4. 镜头要求是最高优先级的内容依据；资产预设与项目风格只作背景，不要据此改变时长判断。
5. reason 用简短文字说明估算依据，可为空字符串。
6. 不要输出 JSON 以外的任何内容。`;

/** Validate the model output's top-level shape; returns repairable errors. */
export function checkDurationPlansShape(value) {
  const errors = [];
  if (!isPlainObject(value)) {
    errors.push('返回值必须是 JSON 对象');
    return errors;
  }
  if (!Array.isArray(value.plans)) {
    errors.push('plans 必须是非空数组');
    return errors;
  }
  if (value.plans.length === 0) {
    errors.push('plans 不能为空');
    return errors;
  }
  const usable = value.plans.filter((item) => {
    if (!isPlainObject(item)) return false;
    const rawIndex = item.index;
    const index =
      typeof rawIndex === 'number'
        ? rawIndex
        : typeof rawIndex === 'string' && rawIndex.trim() !== ''
          ? Number(rawIndex)
          : NaN;
    return Number.isInteger(index) && index >= 1;
  });
  if (usable.length === 0) errors.push('plans 中至少需要一项包含有效 index 的条目');
  return errors;
}

/**
 * Closest allowed duration for a numeric estimate. Ties prefer the smaller
 * allowed value so the result is deterministic (e.g. legacy 8 → 6).
 */
export function nearestAllowedDuration(value, allowed) {
  const candidates = Array.isArray(allowed) && allowed.length > 0 ? allowed : [0];
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return candidates[0];
  let best = candidates[0];
  let bestDiff = Math.abs(best - numeric);
  for (const candidate of candidates) {
    const diff = Math.abs(candidate - numeric);
    if (diff < bestDiff || (diff === bestDiff && candidate < best)) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * Normalize the model's per-index durations against the video model's allowed
 * set. Pure function (no I/O) shared by the service and unit tests.
 *
 * Rules (contract 2.1):
 *   - integer in allowed → adopt;
 *   - numeric but not allowed (or non-integer) → nearest allowed + warning;
 *   - missing / invalid → keep current if allowed, else allowed minimum + warning.
 */
export function normalizeDurationPlan({ plans, targets, spec }) {
  const allowed = Array.isArray(spec?.allowedDurations) ? spec.allowedDurations : [];
  const items = new Map();
  for (const item of Array.isArray(plans) ? plans : []) {
    if (!isPlainObject(item)) continue;
    const rawIndex = item.index;
    const index =
      typeof rawIndex === 'number'
        ? rawIndex
        : typeof rawIndex === 'string' && rawIndex.trim() !== ''
          ? Number(rawIndex)
          : NaN;
    if (!Number.isInteger(index) || index < 1 || index > targets.length) continue;
    if (items.has(index)) continue;
    items.set(index, item);
  }
  const entries = [];
  const warnings = [];
  for (const target of targets) {
    const previous = target.previousDurationSec;
    const label = target.title ? `镜头「${target.title}」` : `第 ${target.index} 个分镜`;
    const item = items.get(target.index);
    let durationSec = previous;
    let reason = '';
    let warning = null;
    if (!item) {
      const keep = allowed.includes(previous);
      durationSec = keep ? previous : allowed[0];
      warning = `${label}：AI 未返回有效时长，${
        keep
          ? `已保留当前计划时长 ${previous} 秒`
          : `当前计划时长 ${previous} 秒不受当前视频模型支持，已取允许最小值 ${durationSec} 秒`
      }。`;
    } else {
      reason = typeof item.reason === 'string' ? item.reason.trim().slice(0, 500) : '';
      const raw = item.durationSec;
      const numeric =
        typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
      if (typeof raw === 'boolean' || raw === null || raw === undefined || !Number.isFinite(numeric)) {
        const keep = allowed.includes(previous);
        durationSec = keep ? previous : allowed[0];
        warning = `${label}：AI 返回的时长无效，${
          keep
            ? `已保留当前计划时长 ${previous} 秒`
            : `当前计划时长 ${previous} 秒不受当前视频模型支持，已取允许最小值 ${durationSec} 秒`
        }。`;
      } else if (Number.isInteger(numeric) && allowed.includes(numeric)) {
        durationSec = numeric;
      } else {
        durationSec = nearestAllowedDuration(numeric, allowed);
        warning = `${label}：AI 估算的时长 ${raw} 秒不在当前视频模型允许范围内（${spec.minDuration}–${spec.maxDuration} 秒），已调整为最接近的允许值 ${durationSec} 秒。`;
      }
    }
    if (warning) warnings.push(warning);
    entries.push({
      shotId: target.shotId,
      title: target.title || '',
      previousDurationSec: previous,
      durationSec,
      changed: durationSec !== previous,
      reason,
      skipped: null,
      warning,
    });
  }
  return { entries, warnings };
}

/** User prompt: allowed durations + each target's creative-layer text. */
export function buildDurationUserPrompt({ targets, spec, settings }) {
  const lines = [];
  lines.push('## 任务');
  lines.push('为下面的每个分镜估算最合适的视频生成时长（秒），只返回 JSON：{"plans":[{"index":1,"durationSec":6,"reason":"..."}]}');
  lines.push('');
  lines.push('## 允许时长');
  lines.push(`- 视频模型：${settings?.engine?.videoModel || '未配置'}`);
  lines.push(`- 允许的单镜时长（秒）：${spec.allowedDurations.join('、')}`);
  lines.push(`- 允许范围：${spec.minDuration}–${spec.maxDuration} 秒；durationSec 必须是上述列表中的整数。`);
  lines.push('- index 为下方分镜的 1-based 序号；每个分镜恰好给出一项；reason 为简短估算依据（可空）。');
  lines.push(`- 分镜数量：${targets.length}`);
  lines.push('');
  lines.push('## 分镜创作层（L1 镜头要求 + L2 绑定资产 + 参考图对应 + L3 项目风格；不含输出规格与旧时长）');
  for (const target of targets) {
    lines.push('');
    lines.push(`### 镜头 ${target.index}`);
    lines.push(buildDurationCreativeText({ shot: target.shot, compiled: target.compiled }));
  }
  return lines.join('\n');
}

export function createDurationService({
  store,
  engine,
  service,
  timing = {},
  logger = console,
  buildState,
}) {
  const now = store.now || (() => new Date());
  const llmTimeoutMs = Number.isFinite(timing.llmTimeoutMs) ? timing.llmTimeoutMs : LLM_TIMEOUT_MS;

  /**
   * Estimate durations for auto shots. Returns `ProjectState + plan + warnings`
   * or throws an ApiError (400/404/409/422/499/502/504) without writing.
   */
  async function planDurations(projectId, body = {}, { signal } = {}) {
    if (body !== undefined && body !== null && !isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const payload = body || {};
    const snapshot = await store.readProject(projectId);
    if (!snapshot) throw notFound('项目不存在。', 'project-not-found');
    if (signal?.aborted) throw new ApiError(499, 'client-aborted', '自动时长估算请求已取消。');

    // 1) Target selection: omitted → all auto shots; explicit → auto shots in
    // the given order (fixed ignored; unknown/invalid ids are 400).
    let explicitIds = null;
    if (payload.shotIds !== undefined && payload.shotIds !== null) {
      if (!Array.isArray(payload.shotIds)) throw badRequest('shotIds 必须是字符串数组。', { field: 'shotIds' });
      explicitIds = [];
      for (const raw of payload.shotIds) {
        if (typeof raw !== 'string' || !isId('sht', raw)) {
          throw badRequest('shotIds 中包含不合法的分镜 ID。', { field: 'shotIds', shotId: raw });
        }
        if (!explicitIds.includes(raw)) explicitIds.push(raw);
      }
    }
    const shotById = new Map(snapshot.shots.map((shot) => [shot.id, shot]));
    let orderedShots;
    if (explicitIds === null) {
      orderedShots = snapshot.shots.filter((shot) => shot.durationMode === 'auto');
    } else {
      const invalid = explicitIds.filter((id) => !shotById.has(id));
      if (invalid.length > 0) {
        throw badRequest(`部分镜头不属于该项目：${invalid.join('、')}`, { field: 'shotIds', invalidShotIds: invalid });
      }
      orderedShots = explicitIds.map((id) => shotById.get(id)).filter((shot) => shot.durationMode === 'auto');
    }

    // 2) Shots with a queued/running job are skipped: no model input, no writes.
    const activeJobs = (await store.listJobs()).filter(
      (job) => job.projectId === projectId && ACTIVE_JOB_STATUSES.includes(job.status),
    );
    const activeShotIds = new Set(activeJobs.map((job) => job.shotId));
    const skipped = new Map();
    const targets = [];
    for (const shot of orderedShots) {
      if (!activeShotIds.has(shot.id)) {
        targets.push(shot);
        continue;
      }
      const label = shot.title ? `镜头「${shot.title}」` : `分镜 ${shot.id}`;
      skipped.set(shot.id, {
        entry: {
          shotId: shot.id,
          title: shot.title || '',
          previousDurationSec: shot.plannedDurationSec,
          durationSec: shot.plannedDurationSec,
          changed: false,
          reason: '',
          skipped: 'active-job',
        },
        warning: `${label}有进行中的任务，已跳过自动时长估算，未修改时长。`,
      });
    }

    // 3) Nothing to estimate → no model call, no revision change.
    if (targets.length === 0) {
      const state = await buildState(projectId);
      return {
        ...state,
        plan: orderedShots.map((shot) => skipped.get(shot.id).entry),
        warnings: orderedShots.map((shot) => skipped.get(shot.id).warning),
      };
    }

    // 4) Resolve the same DSH LLM route as breakdown, then compile the creative
    // layers of every target from the snapshot (settings/assets read once).
    const { llm, route, settings } = await resolveLlmRoute({
      engine,
      service,
      feature: '自动时长估算',
      modelLabel: '拆镜模型',
    });
    if (signal?.aborted) throw new ApiError(499, 'client-aborted', '自动时长估算请求已取消。');
    const [allAssets] = await Promise.all([store.listAssets()]);
    const assetsById = new Map(allAssets.map((asset) => [asset.id, asset]));
    const spec = videoSpec(settings.engine.videoModel);
    const compiledTargets = targets.map((shot, index) => ({
      index: index + 1,
      shot,
      compiled: compileShot({ project: snapshot, shot, assetsById, settings }),
    }));

    // 5) One batch LLM call + at most one JSON/shape repair call.
    const system = DURATION_ESTIMATE_SYSTEM_PROMPT;
    const user = buildDurationUserPrompt({ targets: compiledTargets, spec, settings });
    const deadline = Date.now() + llmTimeoutMs;
    const callOptions = {
      llm,
      route,
      system,
      signal,
      feature: '自动时长估算',
      subject: '分镜内容',
      contextHint: '请减少一次估算的分镜数量或精简分镜描述后重试。',
      // M1.5 §2.1: model-call failure/timeout/unparseable output → 502.
      timeoutStatus: 502,
    };
    const rawText = await callLlmStream({
      ...callOptions,
      user,
      timeoutMs: Math.max(10, deadline - Date.now()),
    });
    if (signal?.aborted) throw new ApiError(499, 'client-aborted', '自动时长估算请求已取消。');

    let plansValue = null;
    const parsed = extractJsonObject(rawText);
    let errors = parsed.ok ? checkDurationPlansShape(parsed.value) : [`返回内容不是合法 JSON：${parsed.error}`];
    if (errors.length === 0) {
      plansValue = parsed.value;
    } else {
      const repairPrompt = buildRepairPrompt({ rawOutput: rawText, errors });
      const repairedText = await callLlmStream({
        ...callOptions,
        user: repairPrompt,
        timeoutMs: Math.max(10, deadline - Date.now()),
      });
      if (signal?.aborted) throw new ApiError(499, 'client-aborted', '自动时长估算请求已取消。');
      const repaired = extractJsonObject(repairedText);
      if (!repaired.ok) {
        throw providerError(`AI 返回内容无法解析为 JSON（修复重试后仍失败）：${repaired.error}`, undefined, 'invalid-llm-output');
      }
      const repairedErrors = checkDurationPlansShape(repaired.value);
      if (repairedErrors.length > 0) {
        throw providerError(
          `AI 返回内容不符合时长估算格式（修复重试后仍失败）：${repairedErrors.join('；')}`,
          { errors: repairedErrors },
          'invalid-llm-output',
        );
      }
      plansValue = repaired.value;
    }

    // 6) Normalize the model's choices against the allowed duration set.
    const normalized = normalizeDurationPlan({
      plans: plansValue.plans,
      targets: compiledTargets.map((target) => ({
        index: target.index,
        shotId: target.shot.id,
        title: target.shot.title || '',
        previousDurationSec: target.shot.plannedDurationSec,
      })),
      spec,
    });

    // 7) Apply under the workspace mutex: revision conflict → 409 and no write;
    // re-check active jobs so a job started during the LLM call is not touched;
    // only changed durations are written and only then does revision bump.
    let result = null;
    await store.exclusive(async () => {
      const current = await store.readProject(projectId);
      if (!current) throw notFound('项目不存在。', 'project-not-found');
      if (current.revision !== snapshot.revision) {
        throw revisionConflict(current.revision, cloneJson(current), '项目');
      }
      const currentShotById = new Map(current.shots.map((shot) => [shot.id, shot]));
      const activeNow = new Set(
        (await store.listJobs())
          .filter((job) => job.projectId === projectId && ACTIVE_JOB_STATUSES.includes(job.status))
          .map((job) => job.shotId),
      );
      const decisionByShotId = new Map(normalized.entries.map((entry) => [entry.shotId, entry]));
      const at = nowIso(now);
      const plan = [];
      const warnings = [];
      const changedById = new Map();
      for (const snapshotShot of orderedShots) {
        const shot = currentShotById.get(snapshotShot.id);
        if (!shot) continue; // revision check above makes this unreachable
        const previous = shot.plannedDurationSec;
        const title = shot.title || '';
        if (skipped.has(shot.id)) {
          plan.push({ shotId: shot.id, title, previousDurationSec: previous, durationSec: previous, changed: false, reason: '', skipped: 'active-job' });
          warnings.push(skipped.get(shot.id).warning);
          continue;
        }
        if (activeNow.has(shot.id)) {
          const label = title ? `镜头「${title}」` : `分镜 ${shot.id}`;
          plan.push({ shotId: shot.id, title, previousDurationSec: previous, durationSec: previous, changed: false, reason: '', skipped: 'active-job' });
          warnings.push(`${label}有进行中的任务，已跳过自动时长估算，未修改时长。`);
          continue;
        }
        const decision = decisionByShotId.get(shot.id);
        if (!decision) {
          plan.push({ shotId: shot.id, title, previousDurationSec: previous, durationSec: previous, changed: false, reason: '', skipped: null });
          warnings.push(`镜头「${title || shot.id}」未获得估算结果，已保留当前计划时长 ${previous} 秒。`);
          continue;
        }
        const changed = decision.durationSec !== previous;
        plan.push({
          shotId: shot.id,
          title,
          previousDurationSec: previous,
          durationSec: decision.durationSec,
          changed,
          reason: decision.reason,
          skipped: null,
        });
        if (decision.warning) warnings.push(decision.warning);
        if (changed) changedById.set(shot.id, decision.durationSec);
      }
      if (changedById.size > 0) {
        await store.writeProject({
          ...current,
          shots: current.shots.map((shot) =>
            changedById.has(shot.id)
              ? { ...shot, plannedDurationSec: changedById.get(shot.id), updatedAt: at }
              : shot,
          ),
          revision: current.revision + 1,
          updatedAt: at,
        });
      }
      const state = await buildState(projectId);
      result = { ...state, plan, warnings };
    });
    return result;
  }

  return { planDurations, llmTimeoutMs };
}
