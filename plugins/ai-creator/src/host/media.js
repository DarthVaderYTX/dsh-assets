/**
 * Media generation backend: MiniMax image / speech / video APIs, file download,
 * and project registration (a real copy inside the project's stage folder).
 *
 * The child media agent runs on a DSH-selectable LLM route (configured per
 * media kind); this module only knows the generation engine and file handling.
 */
import fs from 'node:fs';
import path from 'node:path';
import { registerArtifact, loadRegistry, parseArtifactKey } from '../../skills/ai-creator/scripts/lib/artifacts.mjs';
import { stageOutputs } from '../../skills/ai-creator/scripts/lib/project.mjs';
import { dshHome } from '../../skills/ai-creator/scripts/lib/settings.mjs';

export const MEDIA_KINDS = ['image', 'audio', 'video'];
export const MEDIA_ENGINE_SUGGESTIONS = {
  image: ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed', 'image-01'],
  audio: ['speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo'],
  video: ['MiniMax-Hailuo-2.3', 'MiniMax-Hailuo-02', 'T2V-01-Director', 'T2V-01'],
};
const CREDENTIAL_REF = 'MINIMAX_API_KEY';
const VIDEO_POLL_MS = 8000;
const VIDEO_MAX_WAIT_MS = 15 * 60 * 1000;
const H3_IMAGE_TIMEOUT_MS = 10 * 60 * 1000;

export class MediaError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'MediaError';
    this.status = status;
  }
}

/* ── model catalog (DSH-selectable routes) ───────────────────────────── */

let catalogValue = null;
let catalogAt = 0;

export function normalizeCatalog(providers) {
  const list = [];
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (!provider || typeof provider.id !== 'string') continue;
    const models = [];
    for (const model of Array.isArray(provider.models) ? provider.models : []) {
      if (!model || typeof model.id !== 'string') continue;
      models.push({
        id: model.id,
        name: typeof model.name === 'string' && model.name ? model.name : model.id,
        description: typeof model.description === 'string' ? model.description : '',
        reasoningEfforts: Array.isArray(model.reasoning?.efforts)
          ? model.reasoning.efforts.map((effort) => ({ id: effort.id, name: effort.name ?? effort.id }))
          : [],
      });
    }
    list.push({ id: provider.id, name: provider.name ?? provider.id, models });
  }
  return list;
}

/** List every DSH-selectable provider/model pair; cached for a few minutes. */
export async function listModelCatalog(ctx, { force = false } = {}) {
  const now = Date.now();
  if (!force && catalogValue && now - catalogAt < 5 * 60 * 1000) return catalogValue;
  const llm = ctx.get('llm');
  if (!llm || typeof llm.listProviders !== 'function') {
    throw new MediaError('DSH 模型服务不可用，无法读取可选模型列表。', 503);
  }
  const providers = [];
  for (const provider of llm.listProviders()) {
    let models = [];
    try {
      models = typeof llm.listModels === 'function' ? await llm.listModels(provider.id) : [];
    } catch {
      models = [];
    }
    providers.push({ id: provider.id, name: provider.name ?? provider.id, models });
  }
  catalogValue = normalizeCatalog(providers);
  catalogAt = now;
  return catalogValue;
}

export async function assertSelectableModel(ctx, provider, model) {
  if (!provider && !model) return;
  const catalog = await listModelCatalog(ctx);
  const found = catalog.find((entry) => entry.id === provider);
  if (!found) throw new MediaError(`provider「${provider}」不在 DSH 可选模型中。`);
  if (!found.models.some((entry) => entry.id === model)) {
    throw new MediaError(`模型「${provider}/${model}」不在 DSH 可选模型中。`);
  }
}

export function defaultAgentSelection(ctx) {
  try {
    const service = ctx.get('agentDefaultModel');
    if (service && typeof service.currentSelection === 'function') return service.currentSelection();
  } catch {
    /* optional service */
  }
  return undefined;
}

/** Resolve the child-agent route for one media kind. */
export function mediaAgentSelection(settings, kind, fallback) {
  const suffix = `${kind[0].toUpperCase()}${kind.slice(1)}`;
  const provider = settings[`media${suffix}AgentProvider`] || fallback?.provider || '';
  const model = settings[`media${suffix}AgentModel`] || fallback?.model || '';
  if (!provider || !model) {
    throw new MediaError(`还没有为「${kind}」配置子代理模型：请在配置中心的媒体生成里选择。`, 400);
  }
  return { provider, model };
}

/* ── output helpers ──────────────────────────────────────────────────── */

export function defaultOutputDirectory(settings, kind) {
  const base = settings.mediaOutputDir || path.join(dshHome(), 'ai-creator', 'generated');
  return path.join(base, kind);
}

function stamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function extensionFor(contentType, url, fallback) {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('png')) return 'png';
  if (type.includes('jpeg') || type.includes('jpg')) return 'jpg';
  if (type.includes('webp')) return 'webp';
  if (type.includes('mpeg') || type.includes('mp3')) return 'mp3';
  if (type.includes('wav')) return 'wav';
  if (type.includes('flac')) return 'flac';
  if (type.includes('mp4')) return 'mp4';
  try {
    const ext = path.extname(new URL(String(url)).pathname).slice(1).toLowerCase();
    if (/^[a-z0-9]{2,5}$/.test(ext)) return ext === 'jpeg' ? 'jpg' : ext;
  } catch {
    /* ignore */
  }
  return fallback;
}

async function download(url, directory, prefix, fallbackExt, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new MediaError(`下载生成文件失败：HTTP ${response.status}`, 502);
  const ext = extensionFor(response.headers.get('content-type'), url, fallbackExt);
  const stampValue = stamp();
  await fs.promises.mkdir(directory, { recursive: true });
  let index = 1;
  let target = path.join(directory, `${prefix}-${stampValue}-${index}.${ext}`);
  while (fs.existsSync(target)) {
    index += 1;
    target = path.join(directory, `${prefix}-${stampValue}-${index}.${ext}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.promises.writeFile(target, buffer);
  return { path: target, bytes: buffer.length, ext };
}

/* ── MiniMax API ─────────────────────────────────────────────────────── */

export async function resolveApiKey(ctx) {
  const credentials = ctx.get('credentials');
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const hit = await credentials.resolve(CREDENTIAL_REF);
      if (hit && typeof hit.value === 'string' && hit.value.trim()) return hit.value.trim();
    } catch {
      /* fall back to the process environment */
    }
  }
  const ambient = (process.env[CREDENTIAL_REF] || '').trim();
  if (ambient) return ambient;
  throw new MediaError(`没有找到 ${CREDENTIAL_REF}：请在 DSH 设置里保存 MiniMax API Key，或设置同名环境变量。`, 400);
}

export async function credentialStatus(ctx) {
  const credentials = ctx.get('credentials');
  if (credentials && typeof credentials.describe === 'function') {
    try {
      const info = await credentials.describe(CREDENTIAL_REF);
      return { name: CREDENTIAL_REF, configured: Boolean(info && info.configured), source: info?.source ?? '' };
    } catch {
      /* fall through */
    }
  }
  return { name: CREDENTIAL_REF, configured: Boolean((process.env[CREDENTIAL_REF] || '').trim()), source: 'environment' };
}

function errorMessage(body, statusText) {
  const base = body?.base_resp;
  if (base && typeof base.status_msg === 'string' && base.status_code !== 0) return base.status_msg;
  if (body?.error && typeof body.error.message === 'string') return body.error.message;
  return statusText || '请求失败';
}

async function callJson(url, { method = 'GET', apiKey, body, signal, timeoutMs = 120000 } = {}) {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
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
      throw new MediaError(`MiniMax 接口失败（HTTP ${response.status}）：${errorMessage(parsed, response.statusText)}`, 502);
    }
    if (parsed?.base_resp && parsed.base_resp.status_code !== 0) {
      throw new MediaError(`MiniMax 接口失败：${errorMessage(parsed, '错误')}`, 502);
    }
    return parsed;
  } catch (error) {
    if (error instanceof MediaError) throw error;
    if (error?.name === 'AbortError') {
      const reason = signal?.aborted ? '请求被取消。' : '请求超时。';
      throw new MediaError(`MiniMax 请求中断：${reason}`, 504);
    }
    throw new MediaError(`MiniMax 请求失败：${error instanceof Error ? error.message : String(error)}`, 502);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/* ── images ──────────────────────────────────────────────────────────── */

export function parseImageResponse(body) {
  const items = [];
  const data = Array.isArray(body?.data) ? body.data : [];
  for (const item of data) {
    if (!item || item.error) {
      items.push({ error: item?.error?.message ?? '生成失败' });
      continue;
    }
    if (typeof item.url === 'string' && item.url) {
      items.push({ url: item.url, size: item.size, revisedPrompt: item.revised_prompt });
    } else if (typeof item.b64_json === 'string' && item.b64_json) {
      items.push({ base64: item.b64_json, size: item.size, revisedPrompt: item.revised_prompt });
    }
  }
  if (!items.some((item) => item.url || item.base64)) {
    const legacy = Array.isArray(body?.data?.image_urls) ? body.data.image_urls : [];
    for (const url of legacy) if (typeof url === 'string' && url) items.push({ url });
  }
  return {
    items,
    requestId: body?.request_id ?? body?.id ?? '',
    model: body?.model ?? '',
    revisedPrompts: items.map((item) => item.revisedPrompt).filter(Boolean),
    successCount: items.filter((item) => !item.error).length,
  };
}

export async function generateImage(ctx, settings, { prompt, aspectRatio, n = 1, outputDir, model, signal }) {
  const apiKey = await resolveApiKey(ctx);
  const engine = model || settings.mediaImageEngine;
  const base = settings.mediaBaseURL;
  const count = Math.max(1, Math.min(10, Number(n) || 1));
  const ratio = aspectRatio || settings.mediaImageAspect || '1:1';
  const isH3 = /^MiniMax-H3-Image/i.test(engine);
  let body;
  if (isH3) {
    body = await callJson(`${base}/v1/images/generations`, {
      method: 'POST',
      apiKey,
      signal,
      timeoutMs: H3_IMAGE_TIMEOUT_MS,
      body: {
        model: engine,
        prompt,
        n: count,
        response_format: 'url',
        output_format: 'png',
        ...(ratio && ratio !== 'auto' ? { aspect_ratio: ratio } : {}),
      },
    });
  } else {
    body = await callJson(`${base}/v1/image_generation`, {
      method: 'POST',
      apiKey,
      signal,
      timeoutMs: H3_IMAGE_TIMEOUT_MS,
      body: { model: engine, prompt, n: count, response_format: 'url', ...(ratio ? { aspect_ratio: ratio } : {}) },
    });
  }
  const parsed = parseImageResponse(body);
  if (!parsed.successCount) {
    const reason = parsed.items.find((item) => item.error)?.error ?? '没有返回图片';
    throw new MediaError(`图片生成失败：${reason}`, 502);
  }
  const directory = outputDir || defaultOutputDirectory(settings, 'image');
  const files = [];
  for (const [index, item] of parsed.items.entries()) {
    if (item.error) continue;
    const prefix = `image-${index + 1}`;
    if (item.url) {
      files.push(await download(item.url, directory, prefix, 'png', signal));
    } else if (item.base64) {
      await fs.promises.mkdir(directory, { recursive: true });
      const target = path.join(directory, `${prefix}-${stamp()}.png`);
      await fs.promises.writeFile(target, Buffer.from(item.base64, 'base64'));
      files.push({ path: target, bytes: fs.statSync(target).size, ext: 'png' });
    }
  }
  return {
    kind: 'image',
    engine,
    model: parsed.model || engine,
    params: { aspectRatio: ratio, n: count },
    files,
    prompt,
    revisedPrompts: parsed.revisedPrompts,
    requestId: parsed.requestId,
    outputDir: directory,
  };
}

/* ── audio (speech synthesis) ────────────────────────────────────────── */

export function parseSpeechResponse(body) {
  const data = body?.data;
  const info = body?.extra_info ?? {};
  return {
    audio: typeof data?.audio === 'string' ? data.audio : '',
    status: data?.status,
    durationMs: Number.isFinite(info.audio_length) ? info.audio_length : undefined,
    sampleRate: info.audio_sample_rate,
    format: info.audio_format,
    traceId: body?.trace_id ?? '',
  };
}

export async function generateAudio(ctx, settings, { text, voice, outputDir, model, signal }) {
  const apiKey = await resolveApiKey(ctx);
  const engine = model || settings.mediaAudioEngine;
  const body = await callJson(`${settings.mediaBaseURL}/v1/t2a_v2`, {
    method: 'POST',
    apiKey,
    signal,
    timeoutMs: 5 * 60 * 1000,
    body: {
      model: engine,
      text,
      stream: false,
      output_format: 'url',
      voice_setting: { voice_id: voice || settings.mediaAudioVoice, speed: 1, vol: 1, pitch: 0 },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 },
      language_boost: 'auto',
    },
  });
  const parsed = parseSpeechResponse(body);
  if (!parsed.audio) throw new MediaError('语音生成失败：接口没有返回音频。', 502);
  const directory = outputDir || defaultOutputDirectory(settings, 'audio');
  const file = await download(parsed.audio, directory, 'speech', 'mp3', signal);
  return {
    kind: 'audio',
    engine,
    model: engine,
    params: { voice: voice || settings.mediaAudioVoice },
    files: [file],
    text,
    durationMs: parsed.durationMs,
    traceId: parsed.traceId,
    outputDir: directory,
  };
}

/* ── video (async task → poll → download) ────────────────────────────── */

export function parseVideoTaskResponse(body) {
  return {
    taskId: typeof body?.task_id === 'string' ? body.task_id : '',
    statusMsg: body?.base_resp?.status_msg ?? '',
  };
}

export function parseVideoQueryResponse(body) {
  return {
    taskId: typeof body?.task_id === 'string' ? body.task_id : '',
    status: typeof body?.status === 'string' ? body.status : '',
    fileId: typeof body?.file_id === 'string' ? body.file_id : '',
    width: body?.video_width,
    height: body?.video_height,
    statusMsg: body?.base_resp?.status_msg ?? '',
  };
}

export function parseFileRetrieveResponse(body) {
  const file = body?.file ?? body;
  return {
    downloadUrl: typeof file?.download_url === 'string' ? file.download_url : '',
    bytes: Number.isFinite(file?.bytes) ? file.bytes : undefined,
    filename: typeof file?.filename === 'string' ? file.filename : '',
  };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new MediaError('视频任务等待被取消。', 499));
      return;
    }
    const timer = setTimeout(resolve, ms);
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(new MediaError('视频任务等待被取消。', 499));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export async function generateVideo(ctx, settings, { prompt, duration, resolution, outputDir, model, signal }) {
  const apiKey = await resolveApiKey(ctx);
  const engine = model || settings.mediaVideoEngine;
  const seconds = [6, 10].includes(Number(duration)) ? Number(duration) : settings.mediaVideoDuration;
  const size = resolution || settings.mediaVideoResolution;
  const base = settings.mediaBaseURL;
  const created = await callJson(`${base}/v1/video_generation`, {
    method: 'POST',
    apiKey,
    signal,
    body: { model: engine, prompt, duration: seconds, resolution: size, prompt_optimizer: true },
  });
  const task = parseVideoTaskResponse(created);
  if (!task.taskId) throw new MediaError(`视频任务创建失败：${task.statusMsg || '没有返回 task_id'}`, 502);
  const started = Date.now();
  let fileId = '';
  let width;
  let height;
  for (;;) {
    if (Date.now() - started > VIDEO_MAX_WAIT_MS) {
      throw new MediaError(`视频任务超时（${Math.round(VIDEO_MAX_WAIT_MS / 60000)} 分钟）：${task.taskId}`, 504);
    }
    await sleep(VIDEO_POLL_MS, signal);
    const query = await callJson(`${base}/v1/query/video_generation?task_id=${encodeURIComponent(task.taskId)}`, {
      apiKey,
      signal,
      timeoutMs: 60000,
    });
    const status = parseVideoQueryResponse(query);
    if (status.status === 'Success') {
      fileId = status.fileId;
      width = status.width;
      height = status.height;
      break;
    }
    if (status.status === 'Fail') {
      throw new MediaError(`视频生成失败：${status.statusMsg || '任务失败'}（${task.taskId}）`, 502);
    }
  }
  if (!fileId) throw new MediaError('视频任务成功但没有返回 file_id。', 502);
  const retrieved = await callJson(`${base}/v1/files/retrieve?file_id=${encodeURIComponent(fileId)}`, {
    apiKey,
    signal,
    timeoutMs: 60000,
  });
  const fileInfo = parseFileRetrieveResponse(retrieved);
  if (!fileInfo.downloadUrl) throw new MediaError('视频文件下载地址缺失。', 502);
  const directory = outputDir || defaultOutputDirectory(settings, 'video');
  const file = await download(fileInfo.downloadUrl, directory, 'video', 'mp4', signal);
  return {
    kind: 'video',
    engine,
    model: engine,
    params: { duration: seconds, resolution: size },
    files: [file],
    prompt,
    taskId: task.taskId,
    width,
    height,
    outputDir: directory,
  };
}

/* ── project registration (copies into the project) ──────────────────── */

function uniqueCollectionName(directory, name) {
  let candidate = name;
  let index = 1;
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  while (fs.existsSync(path.join(directory, candidate))) {
    candidate = `${stem}-${index}${ext}`;
    index += 1;
  }
  return candidate;
}

export function registerGenerated({ projectDir, artifact, mode, files, note = '' }) {
  const { stage, name, key } = parseArtifactKey(artifact);
  const { project } = loadRegistry(projectDir);
  const outputs = stageOutputs(project, stage);
  const spec = outputs.find((output) => output.id === name);
  if (!spec) throw new MediaError(`「${stage}/${name}」不是该项目类型登记的产出 id。`);
  const existing = project.artifacts[key];
  const resolvedMode = mode || (existing ? '' : 'new');
  if (!resolvedMode) {
    throw new MediaError(`「${key}」当前是 v${existing.version}.r${existing.revision}：请先与用户确认用 update（r+1）还是 new（v+1）。`);
  }
  if (!['new', 'update'].includes(resolvedMode)) {
    throw new MediaError('mode 只能是 new 或 update。');
  }
  if (resolvedMode === 'update' && !existing) {
    throw new MediaError(`「${key}」还没有版本，首次登记请用 mode=new。`);
  }

  if (spec.kind === 'collection') {
    const collectionDir = path.join(projectDir, stage, name);
    fs.mkdirSync(collectionDir, { recursive: true });
    const copies = [];
    for (const file of files) {
      const target = uniqueCollectionName(collectionDir, path.basename(file.path));
      fs.copyFileSync(file.path, path.join(collectionDir, target));
      copies.push(path.relative(projectDir, path.join(collectionDir, target)).split(path.sep).join('/'));
    }
    const rows = collectManifestRows(collectionDir);
    const manifest = {
      artifact: key,
      stage,
      name,
      collection: path.relative(projectDir, collectionDir).split(path.sep).join('/'),
      generated: new Date().toISOString(),
      count: rows.length,
      files: rows,
    };
    const result = registerArtifact({
      projectDir,
      stage,
      name,
      mode: resolvedMode,
      ext: 'json',
      meta: { kind: 'manifest', note, collection: manifest.collection, count: rows.length },
      label: resolvedMode === 'update' ? '更新清单' : '媒体清单',
      createContent(target) {
        fs.writeFileSync(target, `${JSON.stringify(manifest, null, 2)}\n`);
      },
    });
    return {
      artifact: key,
      kind: 'collection',
      version: result.version,
      revision: result.revision,
      file: result.file,
      files: copies,
      collection: manifest.collection,
      count: rows.length,
    };
  }

  const file = files[0];
  if (!file) throw new MediaError('没有可登记的生成文件。');
  const ext = (file.ext || path.extname(file.path).slice(1) || 'bin').toLowerCase();
  const result = registerArtifact({
    projectDir,
    stage,
    name,
    mode: resolvedMode,
    ext,
    meta: { kind: 'external', note, origin: path.basename(file.path) },
    label: resolvedMode === 'update' ? '媒体更新' : '媒体文件',
    createContent(target) {
      fs.copyFileSync(file.path, target);
    },
  });
  return {
    artifact: key,
    kind: 'media',
    version: result.version,
    revision: result.revision,
    file: result.file,
    files: [result.file],
    count: 1,
  };
}

function collectManifestRows(directory, base = directory, depth = 0, rows = []) {
  if (depth > 6 || rows.length >= 2000) return rows;
  let entries = [];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return rows;
  }
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      collectManifestRows(target, base, depth + 1, rows);
      continue;
    }
    try {
      const stat = fs.statSync(target);
      rows.push({
        file: path.relative(base, target).split(path.sep).join('/'),
        bytes: stat.size,
        modified: stat.mtime.toISOString(),
      });
    } catch {
      /* skip */
    }
    if (rows.length >= 2000) return rows;
  }
  return rows;
}

/* ── child-agent prompt ─────────────────────────────────────────────── */

export function buildMediaAgentPrompt({ kind, request, projectDir, artifact, mode, outputDir, n, settings }) {
  const engineKeys = { image: 'mediaImageEngine', audio: 'mediaAudioEngine', video: 'mediaVideoEngine' };
  const engine = settings[engineKeys[kind]];
  const call =
    kind === 'image'
      ? 'generate_image({prompt, aspectRatio?, n?, project?, artifact?, mode?, outputDir?})'
      : kind === 'audio'
        ? 'generate_audio({text, voice?, model?, project?, artifact?, mode?, outputDir?})'
        : 'generate_video({prompt, duration?, resolution?, model?, project?, artifact?, mode?, outputDir?})';
  const lines = [
    `You are the ai-creator media agent for ${kind} generation. You run on your own model; the user is talking to another main agent.`,
    '',
    `User request: ${request}`,
    '',
    projectDir ? `Project: ${projectDir}` : 'Project: none (standalone generation)',
    artifact ? `Target artifact: ${artifact} (mode: ${mode || 'ask the main agent before updates'})` : '',
    `Engine model: ${engine}`,
    outputDir ? `Output directory: ${outputDir}` : '',
    kind === 'image' && n ? `Requested image count: ${Math.max(1, Math.min(10, n))}` : '',
    '',
    'Workflow:',
    `1. Read the working references with the file tool: <skill-dir>/references/${kind === 'audio' ? 'audio' : kind}.md; for project work also read <skill-dir>/references/stage-guides/<stage>.md when it exists. The skill directory is ${settings.skillDirectory || '<ai-creator skill directory>'}.`,
    '2. Think like a practitioner: clarify the creative goal, then write a production-grade prompt and parameters.',
    `3. Call the \`${call.split('(')[0]}\` tool with: ${call}.`,
    projectDir && artifact ? '   Pass project + artifact + mode so the tool saves a versioned copy inside the project.' : '',
    '4. If the tool fails, read the error and retry at most twice with a corrected prompt or parameters; report persistent failures.',
    '5. Do not delegate to other subagents and do not edit project files by hand.',
    '',
    'Then answer with one compact JSON summary:',
    `{"kind":"${kind}","files":["absolute paths"],"projectFiles":["project-relative paths"],"model":"<engine>","params":{},"prompt":"<final prompt>","notes":"<short>"}`,
  ];
  return lines.filter((line) => line !== '').join('\n');
}
