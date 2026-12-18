/**
 * Shared DSH LLM plumbing for host features that call the "breakdown model":
 * AI storyboard breakdown (M1) and automatic duration estimation (M1.5).
 *
 * Owns route resolution (`settings.model` first, then `agentDefaultModel`),
 * streaming one completion through `ctx.llm.stream()`, consistent error
 * mapping for config/provider/timeout/abort failures, and the one-shot JSON
 * repair prompt. Feature labels keep user-facing messages specific without
 * forking the control flow.
 */
import { ApiError, providerError, unprocessable } from './common.js';

export const LLM_TIMEOUT_MS = 180 * 1000;

const CONFIG_FAILURE_CODES = new Set(['NO_ADAPTER', 'MISSING_CREDENTIAL', 'INVALID_CREDENTIAL', 'AUTH', 'UNAUTHORIZED']);

function formatTimeout(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '180 秒';
  return value >= 1000 ? `${Math.round(value / 1000)} 秒` : `${Math.round(value)} 毫秒`;
}

/* ── JSON extraction (fences/explanations tolerated) ─────────────────── */

/** Extract the first balanced JSON object from model text (fences/explanations tolerated). */
export function extractJsonObject(text) {
  const raw = typeof text === 'string' ? text : '';
  if (!raw.trim()) return { ok: false, error: 'AI 返回内容为空' };
  const candidates = [];
  // Prefer fenced content when present.
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  if (fence && fence[1]) candidates.push(fence[1].trim());
  candidates.push(raw.trim());
  for (const candidate of candidates) {
    const direct = tryParse(candidate);
    if (direct.ok) return direct;
    const scanned = scanBalancedObject(candidate);
    if (scanned) {
      const parsed = tryParse(scanned);
      if (parsed.ok) return parsed;
    }
    const single = /^[^{]*(\{[\s\S]*\})[^}]*$/.exec(candidate);
    if (single) {
      const parsed = tryParse(single[1]);
      if (parsed.ok) return parsed;
    }
  }
  return { ok: false, error: '无法从返回内容中解析出 JSON 对象' };
}

function tryParse(text) {
  try {
    const value = JSON.parse(text);
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function scanBalancedObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return '';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return '';
}

/* ── error mapping ───────────────────────────────────────────────────── */

/**
 * Map a terminal LLM failure to the contract's error envelope. Config/auth
 * problems and context overflow are 422 (fix the configuration/input); every
 * other provider failure is 502.
 */
export function failureToApiError(
  failure,
  { feature = '拆镜', subject = '剧本', contextHint = '请缩短内容后重试。' } = {},
) {
  const code = typeof failure?.code === 'string' ? failure.code : '';
  const message = typeof failure?.message === 'string' && failure.message ? failure.message : '模型调用失败';
  if (code === 'CONTEXT_WINDOW_EXCEEDED') {
    return unprocessable(`${subject}超出模型上下文长度：${message}。${contextHint}`, { code }, 'llm-context-exceeded');
  }
  if (CONFIG_FAILURE_CODES.has(code)) {
    return unprocessable(
      `AI ${feature}模型不可用：${message}。请在「引擎」页选择可用模型，或在 DSH 中检查模型与凭据配置。`,
      { code },
      'llm-unavailable',
    );
  }
  return providerError(`AI ${feature}调用失败：${message}${code ? `（${code}）` : ''}`, { code }, 'llm-failed');
}

export function thrownToApiError(error, options = {}) {
  if (error instanceof ApiError) return error;
  const code = typeof error?.code === 'string' ? error.code : '';
  if (CONFIG_FAILURE_CODES.has(code) || code === 'CONTEXT_WINDOW_EXCEEDED') {
    return failureToApiError({ code, message: error?.message }, options);
  }
  return providerError(
    `AI ${options.feature || '拆镜'}调用失败：${error instanceof Error ? error.message : String(error)}`,
    undefined,
    'llm-failed',
  );
}

/* ── route resolution ────────────────────────────────────────────────── */

/**
 * Resolve the DSH LLM route used by the breakdown/duration model:
 * `settings.model` (provider+model) wins, otherwise the DSH default model.
 * Throws 422 ApiErrors when no service/route is usable or the route is absent
 * from the live catalog. A catalog read failure degrades to letting the stream
 * attempt the configured route.
 */
export async function resolveLlmRoute({ engine, service, feature = '拆镜', modelLabel = '拆镜模型' }) {
  const llm = service('llm');
  if (!llm || typeof llm.stream !== 'function') {
    throw unprocessable(
      `DSH LLM 服务不可用，无法进行 AI ${feature}。请确认 DSH 已加载模型服务。`,
      undefined,
      'llm-unavailable',
    );
  }
  const settings = await engine.readSettings();
  let route = null;
  if (settings.model.provider && settings.model.model) {
    route = { provider: settings.model.provider, model: settings.model.model };
  } else {
    try {
      const defaultModel = service('agentDefaultModel');
      if (defaultModel && typeof defaultModel.currentSelection === 'function') {
        const selection = defaultModel.currentSelection();
        if (
          selection &&
          typeof selection.provider === 'string' &&
          typeof selection.model === 'string' &&
          selection.provider &&
          selection.model
        ) {
          route = { provider: selection.provider, model: selection.model };
        }
      }
    } catch {
      route = null;
    }
  }
  if (!route) {
    throw unprocessable(
      `尚未配置可用的${modelLabel}：请在「引擎」页选择 DSH 模型，或在 DSH 中设置默认模型。`,
      undefined,
      'llm-model-missing',
    );
  }
  try {
    const catalog = await engine.listLlmCatalog();
    if (catalog.providers.length > 0) {
      const provider = catalog.providers.find((entry) => entry.id === route.provider);
      if (!provider) {
        throw unprocessable(
          `${modelLabel} provider「${route.provider}」当前不在 DSH 可选模型中，请到「引擎」页重新选择。`,
          { provider: route.provider },
          'llm-unavailable',
        );
      }
      const models = catalog.models.filter((entry) => entry.provider === route.provider);
      if (models.length > 0 && !models.some((entry) => entry.id === route.model)) {
        throw unprocessable(
          `${modelLabel}「${route.provider}/${route.model}」当前不在 DSH 可选模型中，请到「引擎」页重新选择。`,
          { provider: route.provider, model: route.model },
          'llm-unavailable',
        );
      }
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    /* catalog unavailable → let the stream decide */
  }
  return { llm, route, settings };
}

/* ── one-shot streaming call ─────────────────────────────────────────── */

/**
 * Stream one completion and concatenate its text deltas.
 *
 * @param {object} options
 * @param {object} options.llm DSH llm service
 * @param {{provider:string, model:string}} options.route
 * @param {string} options.system
 * @param {string} options.user
 * @param {AbortSignal} [options.signal] caller abort (client disconnect)
 * @param {number} options.timeoutMs total deadline for this call
 * @param {string} [options.feature] e.g. '拆镜' / '自动时长估算'
 * @param {string} [options.subject] e.g. '剧本' / '分镜内容'
 * @param {string} [options.contextHint] hint appended to context-overflow errors
 * @param {number} [options.timeoutStatus] HTTP status for timeout (504 default; M1.5 plan uses 502)
 */
export async function callLlmStream({
  llm,
  route,
  system,
  user,
  signal,
  timeoutMs,
  feature = '拆镜',
  subject = '剧本',
  contextHint = '',
  timeoutStatus = 504,
}) {
  const context = { feature, subject, contextHint };
  const timeoutError = () =>
    new ApiError(timeoutStatus, 'llm-timeout', `AI ${feature}超时（${formatTimeout(timeoutMs)}），请稍后重试。`);
  const abortedError = () => new ApiError(499, 'client-aborted', `${feature}请求已取消。`);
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
    if (signal?.aborted) throw abortedError();
    let stream;
    try {
      stream = await llm.stream({
        provider: route.provider,
        model: route.model,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: user }] }],
        signal: controller.signal,
      });
    } catch (error) {
      throw thrownToApiError(error, context);
    }
    if (!stream || typeof stream[Symbol.asyncIterator] !== 'function') {
      throw providerError(`AI ${feature}服务没有返回可读取的输出流。`, undefined, 'llm-failed');
    }
    let text = '';
    try {
      for await (const chunk of stream) {
        if (!chunk || typeof chunk !== 'object') continue;
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          text += chunk.text;
        } else if (chunk.type === 'finish') {
          const reason = chunk.reason && typeof chunk.reason === 'object' ? chunk.reason : {};
          if (reason.kind === 'error') throw failureToApiError(reason.failure || {}, context);
          if (reason.kind === 'aborted') {
            if (signal?.aborted) throw abortedError();
            if (timedOut) throw timeoutError();
            throw providerError('AI 模型调用被中断，请重试。', undefined, 'llm-failed');
          }
        }
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted || timedOut || error?.name === 'AbortError') throw error;
      throw thrownToApiError(error, context);
    }
    return text;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (signal?.aborted) throw abortedError();
    if (timedOut) throw timeoutError();
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw providerError('AI 模型调用被中断，请重试。', undefined, 'llm-failed');
    }
    throw thrownToApiError(error, context);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** Prompt for the single JSON repair attempt shared by breakdown and duration planning. */
export function buildRepairPrompt({ rawOutput, errors }) {
  const lines = [];
  lines.push('上一次输出无法通过校验，请修正后只返回一个合法 JSON 对象（不要 Markdown 代码围栏，不要解释文字）。');
  lines.push('');
  lines.push('校验错误：');
  for (const error of errors) lines.push(`- ${error}`);
  lines.push('');
  lines.push('上一次输出：');
  lines.push(String(rawOutput ?? '').slice(0, 24000));
  lines.push('');
  lines.push('请重新输出符合系统要求与上述校验约束的完整 JSON。');
  return lines.join('\n');
}
