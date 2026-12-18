/**
 * Engine settings, DSH credential bridge, and DSH LLM model catalog
 * (contract 4.1, 5.1, 5.4). Secrets never leave the host: the API only ever
 * sees `configured / source / writable / masked`.
 */
import {
  CREDENTIAL_REF,
  DEFAULT_ENGINE,
  IMAGE_AREAS,
  PROVIDER_ID,
  SCHEMA_VERSION,
  VIDEO_DURATION_MAX,
  VIDEO_DURATION_MIN,
  VIDEO_RESOLUTIONS,
  badRequest,
  isPlainObject,
  maskSecret,
  unprocessable,
} from './common.js';
import { deriveCapabilities } from './minimax.js';
import { displayPath } from './store.js';

const ENGINE_FIELDS = [
  'provider',
  'baseUrl',
  'imageModel',
  'imageArea',
  'videoModel',
  'videoResolution',
  'videoDurationSec',
  'videoGenerateAudio',
];

function normalizeSettings(raw) {
  const engineRaw = raw && typeof raw.engine === 'object' && raw.engine ? raw.engine : {};
  const modelRaw = raw && typeof raw.model === 'object' && raw.model ? raw.model : {};
  const pickString = (value, fallback) => (typeof value === 'string' && value.trim() ? value : fallback);
  const engine = {
    provider: PROVIDER_ID,
    baseUrl: pickString(engineRaw.baseUrl, DEFAULT_ENGINE.baseUrl),
    imageModel: pickString(engineRaw.imageModel, DEFAULT_ENGINE.imageModel),
    imageArea: IMAGE_AREAS.includes(engineRaw.imageArea) ? engineRaw.imageArea : DEFAULT_ENGINE.imageArea,
    videoModel: pickString(engineRaw.videoModel, DEFAULT_ENGINE.videoModel),
    videoResolution: VIDEO_RESOLUTIONS.includes(engineRaw.videoResolution) ? engineRaw.videoResolution : DEFAULT_ENGINE.videoResolution,
    videoDurationSec:
      Number.isInteger(engineRaw.videoDurationSec) &&
      engineRaw.videoDurationSec >= VIDEO_DURATION_MIN &&
      engineRaw.videoDurationSec <= VIDEO_DURATION_MAX
        ? engineRaw.videoDurationSec
        : DEFAULT_ENGINE.videoDurationSec,
    videoGenerateAudio: typeof engineRaw.videoGenerateAudio === 'boolean' ? engineRaw.videoGenerateAudio : DEFAULT_ENGINE.videoGenerateAudio,
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    model: {
      provider: typeof modelRaw.provider === 'string' ? modelRaw.provider.trim() : '',
      model: typeof modelRaw.model === 'string' ? modelRaw.model.trim() : '',
    },
    engine,
  };
}

function parseBaseUrl(value) {
  if (typeof value !== 'string') throw badRequest('baseUrl 必须是字符串。', { field: 'engine.baseUrl' });
  const url = value.trim();
  if (!url) throw badRequest('baseUrl 不能为空。', { field: 'engine.baseUrl' });
  if (url.endsWith('/')) throw badRequest('baseUrl 不能以 / 结尾（例如 https://api.minimax.cn）。', { field: 'engine.baseUrl' });
  if (/\s/.test(url)) throw badRequest('baseUrl 不能包含空白字符。', { field: 'engine.baseUrl' });
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw badRequest('baseUrl 不是合法的 URL。', { field: 'engine.baseUrl' });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badRequest('baseUrl 必须使用 http 或 https 协议。', { field: 'engine.baseUrl' });
  }
  if (parsed.search || parsed.hash) throw badRequest('baseUrl 不能包含查询参数或锚点。', { field: 'engine.baseUrl' });
  return url;
}

function parseModelName(value, field) {
  if (typeof value !== 'string') throw badRequest(`${field} 必须是字符串。`, { field: `engine.${field}` });
  const text = value.trim();
  if (!text) throw badRequest(`${field} 不能为空。`, { field: `engine.${field}` });
  if (text.length > 200) throw badRequest(`${field} 过长（最多 200 字符）。`, { field: `engine.${field}` });
  return text;
}

export function createEngineService({ store, service, env = process.env, version = '' }) {
  const now = store.now || (() => new Date());

  async function readSettings() {
    let raw = null;
    try {
      raw = await store.readSettingsRaw();
    } catch {
      raw = null;
    }
    return normalizeSettings(raw);
  }

  async function writeSettings(settings) {
    await store.writeSettingsRaw(normalizeSettings({ ...settings, schemaVersion: SCHEMA_VERSION }));
  }

  /** Resolve the MiniMax key: DSH credentials first, then the process env. */
  async function resolveApiKey() {
    const credentials = service('credentials');
    if (credentials && typeof credentials.resolve === 'function') {
      try {
        const hit = await credentials.resolve(CREDENTIAL_REF);
        if (hit && typeof hit.value === 'string' && hit.value.trim()) return hit.value.trim();
      } catch {
        /* fall back to the environment */
      }
    }
    const ambient = String(env?.[CREDENTIAL_REF] ?? '').trim();
    return ambient;
  }

  async function hasApiKey() {
    return Boolean(await resolveApiKey());
  }

  async function credentialView() {
    const credentials = service('credentials');
    const ambient = String(env?.[CREDENTIAL_REF] ?? '').trim();
    let configured = false;
    let source = 'none';
    let writable = false;
    let masked = '';
    let describeFailed = false;
    if (credentials) {
      writable = typeof credentials.set === 'function' && typeof credentials.unset === 'function';
      if (typeof credentials.describe === 'function') {
        try {
          const info = await credentials.describe(CREDENTIAL_REF);
          if (info && typeof info === 'object') {
            configured = Boolean(info.configured);
            if (typeof info.source === 'string' && info.source) source = info.source;
            if (info.writable === false) writable = false;
            if (typeof info.masked === 'string') masked = info.masked;
          }
        } catch {
          describeFailed = true;
        }
      }
      if (!configured && typeof credentials.resolve === 'function') {
        try {
          const hit = await credentials.resolve(CREDENTIAL_REF);
          if (hit && typeof hit.value === 'string' && hit.value.trim()) {
            configured = true;
            source = typeof hit.source === 'string' && hit.source ? hit.source : 'store';
          }
        } catch {
          describeFailed = true;
        }
      }
      // Never let an unconfigured credentials store hide an ambient key.
      if (!configured && ambient) {
        configured = true;
        source = 'environment';
      }
      if (configured && !source) source = 'store';
    } else {
      configured = Boolean(ambient);
      source = configured ? 'environment' : 'none';
      writable = false;
    }
    if (!configured) {
      return { ref: CREDENTIAL_REF, configured: false, source: 'none', writable, masked: '' };
    }
    if (!masked) {
      try {
        const value = await resolveApiKey();
        if (value) masked = maskSecret(value);
      } catch {
        masked = '';
      }
    }
    void describeFailed;
    return { ref: CREDENTIAL_REF, configured, source: source || 'store', writable, masked };
  }

  /* ── DSH LLM catalog ───────────────────────────────────────────────── */

  async function listLlmCatalog({ force = false } = {}) {
    const llm = service('llm');
    const providers = [];
    const models = [];
    let defaultSelection = null;
    void force;
    if (llm && typeof llm.listProviders === 'function') {
      try {
        const rawProviders = await llm.listProviders();
        for (const provider of Array.isArray(rawProviders) ? rawProviders : []) {
          if (!provider || typeof provider.id !== 'string' || !provider.id) continue;
          const name = typeof provider.name === 'string' && provider.name ? provider.name : provider.id;
          providers.push({ id: provider.id, name });
          let list = [];
          try {
            list = typeof llm.listModels === 'function' ? await llm.listModels(provider.id) : [];
          } catch {
            list = [];
          }
          for (const model of Array.isArray(list) ? list : []) {
            if (!model || typeof model.id !== 'string' || !model.id) continue;
            models.push({
              provider: provider.id,
              id: model.id,
              name: typeof model.name === 'string' && model.name ? model.name : model.id,
              description: typeof model.description === 'string' ? model.description : '',
            });
          }
        }
      } catch {
        providers.length = 0;
        models.length = 0;
      }
    }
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
          defaultSelection = { provider: selection.provider, model: selection.model };
        }
      }
    } catch {
      defaultSelection = null;
    }
    return { providers, models, defaultSelection };
  }

  function selectionAvailable(selection, providers, models) {
    if (!selection || !selection.provider || !selection.model) return false;
    if (!providers.some((provider) => provider.id === selection.provider)) return false;
    return models.some((model) => model.provider === selection.provider && model.id === selection.model);
  }

  function effectiveSelection(settings, catalog) {
    const configured =
      settings.model.provider && settings.model.model
        ? { provider: settings.model.provider, model: settings.model.model }
        : null;
    if (selectionAvailable(configured, catalog.providers, catalog.models)) return configured;
    if (selectionAvailable(catalog.defaultSelection, catalog.providers, catalog.models)) {
      return { provider: catalog.defaultSelection.provider, model: catalog.defaultSelection.model };
    }
    return null;
  }

  async function engineState() {
    const settings = await readSettings();
    const [credential, catalog] = await Promise.all([credentialView(), listLlmCatalog()]);
    return {
      version,
      workspace: displayPath(store.root),
      settings,
      credential,
      llm: {
        providers: catalog.providers,
        models: catalog.models,
        defaultSelection: catalog.defaultSelection,
        effective: effectiveSelection(settings, catalog),
      },
      capabilities: deriveCapabilities(settings.engine),
    };
  }

  /* ── PATCH /engine ─────────────────────────────────────────────────── */

  async function validateModelPatch(model, llm, catalog) {
    if (!isPlainObject(model)) throw badRequest('model 必须是对象 { provider, model }。', { field: 'model' });
    const providerRaw = model.provider;
    const modelRaw = model.model;
    if (providerRaw !== undefined && typeof providerRaw !== 'string') throw badRequest('model.provider 必须是字符串。', { field: 'model.provider' });
    if (modelRaw !== undefined && typeof modelRaw !== 'string') throw badRequest('model.model 必须是字符串。', { field: 'model.model' });
    const provider = (providerRaw ?? '').trim();
    const name = (modelRaw ?? '').trim();
    if ((provider && !name) || (!provider && name)) {
      throw badRequest('model.provider 与 model.model 必须同时填写，或同时留空（使用 DSH 默认模型）。', { field: 'model' });
    }
    if (!provider) return { provider: '', model: '' };

    // Validate against the live DSH catalog; degrade gracefully when the
    // catalog is unavailable (contract 5.4).
    if (!llm || typeof llm.listProviders !== 'function') return { provider, model: name };
    let providers = null;
    try {
      providers = await llm.listProviders();
    } catch {
      providers = null;
    }
    if (!Array.isArray(providers)) return { provider, model: name };
    const providerEntry = providers.find((entry) => entry && entry.id === provider);
    if (!providerEntry) {
      throw badRequest(`provider「${provider}」不在 DSH 可选模型中。`, { field: 'model.provider' });
    }
    let models = null;
    try {
      models = typeof llm.listModels === 'function' ? await llm.listModels(provider) : [];
    } catch {
      models = null; // list unavailable → only the provider was validated
    }
    if (Array.isArray(models) && !models.some((entry) => entry && entry.id === name)) {
      throw badRequest(`模型「${provider}/${name}」不在 DSH 可选模型中。`, { field: 'model.model' });
    }
    void catalog;
    return { provider, model: name };
  }

  function validateEnginePatch(patch, current) {
    if (!isPlainObject(patch)) throw badRequest('engine 必须是对象。', { field: 'engine' });
    const next = { ...current };
    if (patch.provider !== undefined) {
      if (patch.provider !== PROVIDER_ID) throw badRequest('engine.provider 固定为 minimax。', { field: 'engine.provider' });
      next.provider = PROVIDER_ID;
    }
    if (patch.baseUrl !== undefined) next.baseUrl = parseBaseUrl(patch.baseUrl);
    if (patch.imageModel !== undefined) next.imageModel = parseModelName(patch.imageModel, 'imageModel');
    if (patch.imageArea !== undefined) {
      if (!IMAGE_AREAS.includes(patch.imageArea)) {
        throw badRequest(`imageArea 只能为 ${IMAGE_AREAS.join(' / ')}。`, { field: 'engine.imageArea' });
      }
      next.imageArea = patch.imageArea;
    }
    if (patch.videoModel !== undefined) next.videoModel = parseModelName(patch.videoModel, 'videoModel');
    if (patch.videoResolution !== undefined) {
      if (!VIDEO_RESOLUTIONS.includes(patch.videoResolution)) {
        throw badRequest(`videoResolution 只能为 ${VIDEO_RESOLUTIONS.join(' / ')}。`, { field: 'engine.videoResolution' });
      }
      next.videoResolution = patch.videoResolution;
    }
    if (patch.videoDurationSec !== undefined) {
      if (
        !Number.isInteger(patch.videoDurationSec) ||
        patch.videoDurationSec < VIDEO_DURATION_MIN ||
        patch.videoDurationSec > VIDEO_DURATION_MAX
      ) {
        throw badRequest(`videoDurationSec 必须是 ${VIDEO_DURATION_MIN}–${VIDEO_DURATION_MAX} 的整数。`, { field: 'engine.videoDurationSec' });
      }
      next.videoDurationSec = patch.videoDurationSec;
    }
    if (patch.videoGenerateAudio !== undefined) {
      if (typeof patch.videoGenerateAudio !== 'boolean') {
        throw badRequest('videoGenerateAudio 必须是布尔值。', { field: 'engine.videoGenerateAudio' });
      }
      next.videoGenerateAudio = patch.videoGenerateAudio;
    }
    // Unknown keys are ignored; only the known engine fields are persisted.
    const clean = {};
    for (const key of ENGINE_FIELDS) clean[key] = next[key];
    return clean;
  }

  async function patchEngine(body) {
    if (!isPlainObject(body)) throw badRequest('请求体必须是 JSON 对象。');
    const current = await readSettings();
    const next = { ...current, model: { ...current.model }, engine: { ...current.engine } };

    let modelPatched = false;
    if (body.model !== undefined) {
      const llm = service('llm');
      const catalog = body.model && typeof body.model === 'object' ? await listLlmCatalog() : { providers: [], models: [] };
      next.model = await validateModelPatch(body.model, llm, catalog);
      modelPatched = true;
    }
    const enginePatched = body.engine !== undefined;
    if (enginePatched) next.engine = validateEnginePatch(body.engine, current.engine);

    // Credential intent (validated before any write).
    let apiKey = '';
    if (body.apiKey !== undefined && body.apiKey !== null) {
      if (typeof body.apiKey !== 'string') throw badRequest('apiKey 必须是字符串。', { field: 'apiKey' });
      apiKey = body.apiKey.trim();
      if (apiKey && /[\s\u0000-\u001f\u007f]/.test(apiKey)) {
        throw badRequest('API Key 格式不合法：不能包含空白或控制字符。', { field: 'apiKey' });
      }
      if (apiKey.length > 4096) throw badRequest('API Key 过长。', { field: 'apiKey' });
    }
    if (body.removeApiKey !== undefined && typeof body.removeApiKey !== 'boolean') {
      throw badRequest('removeApiKey 必须是布尔值。', { field: 'removeApiKey' });
    }
    const removeApiKey = body.removeApiKey === true;
    if (apiKey && removeApiKey) {
      throw badRequest('不能同时提交 apiKey 与 removeApiKey。', { field: 'apiKey' });
    }
    const credentials = service('credentials');
    if (apiKey && (!credentials || typeof credentials.set !== 'function')) {
      throw unprocessable('当前环境无法写入 DSH 凭据（credentials 服务不可用或只读），未修改任何设置。', undefined, 'credential-unavailable');
    }
    if (removeApiKey && (!credentials || typeof credentials.unset !== 'function')) {
      throw unprocessable('当前环境无法移除 DSH 凭据（credentials 服务不可用或只读），未修改任何设置。', undefined, 'credential-unavailable');
    }

    // Write settings first, then credentials; a credential failure restores settings.
    const settingsTouched = modelPatched || enginePatched;
    if (settingsTouched) await writeSettings(next);
    try {
      if (apiKey) await credentials.set(CREDENTIAL_REF, apiKey);
      else if (removeApiKey) await credentials.unset(CREDENTIAL_REF);
    } catch (error) {
      if (settingsTouched) {
        try {
          await writeSettings(current);
        } catch {
          /* best-effort rollback */
        }
      }
      let detail = error instanceof Error ? error.message : String(error);
      if (apiKey) detail = detail.split(apiKey).join('***');
      throw unprocessable(`保存 MiniMax API Key 失败：${detail || '未知错误'}`, undefined, 'credential-write-failed');
    }
    return engineState();
  }

  return {
    readSettings,
    writeSettings,
    resolveApiKey,
    hasApiKey,
    credentialView,
    listLlmCatalog,
    engineState,
    patchEngine,
  };
}
