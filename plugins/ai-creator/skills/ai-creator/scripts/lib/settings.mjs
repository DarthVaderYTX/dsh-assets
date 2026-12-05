/**
 * Global ai-creator settings shared by the skill scripts and the plugin Host.
 *
 * Stored outside the plugin package (so reinstalling keeps them):
 *   $DSH_HOME/ai-creator/settings.json
 *
 * Environment variables always win:
 *   AI_CREATOR_PROJECTS_ROOT, AI_CREATOR_DATA_DIR
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SETTINGS_VERSION = 1;

export const DEFAULTS = {
  projectsRoot: '',
  datasetDirectory: '',
  thumbnailWidth: 480,
  referencePageSize: 18,
  defaultTextSaveMode: 'update',
  // Media generation: per-kind child-agent LLM routes and engine models.
  mediaEnabled: true,
  mediaBaseURL: 'https://api.minimax.cn',
  mediaImageAgentProvider: '',
  mediaImageAgentModel: '',
  mediaAudioAgentProvider: '',
  mediaAudioAgentModel: '',
  mediaVideoAgentProvider: '',
  mediaVideoAgentModel: '',
  mediaImageEngine: 'MiniMax-H3-Image',
  mediaAudioEngine: 'speech-2.6-hd',
  mediaVideoEngine: 'MiniMax-Hailuo-2.3',
  mediaImageAspect: '1:1',
  mediaAudioVoice: 'Chinese (Mandarin)_Lyrical_Voice',
  mediaVideoDuration: 6,
  mediaVideoResolution: '768P',
  mediaOutputDir: '',
};

export class SettingsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SettingsError';
    this.status = status;
  }
}

export function dshHome() {
  const configured = (process.env.DSH_HOME || '').trim();
  return configured || path.join(os.homedir(), '.dsh');
}

export function settingsFile() {
  return path.join(dshHome(), 'ai-creator', 'settings.json');
}

export function defaultProjectsRoot() {
  return path.join(dshHome(), 'ai-creator', 'projects');
}

function normalizeDirectory(value, field) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string') throw new SettingsError(`${field} 必须是字符串路径。`);
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (!path.isAbsolute(trimmed)) throw new SettingsError(`${field} 必须是绝对路径。`);
  return path.resolve(trimmed);
}

export function normalizeSettings(input = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const thumbnailWidth = Number(source.thumbnailWidth ?? DEFAULTS.thumbnailWidth);
  if (!Number.isInteger(thumbnailWidth) || thumbnailWidth < 160 || thumbnailWidth > 1280) {
    throw new SettingsError('缩略图宽度必须是 160–1280 之间的整数。');
  }
  const referencePageSize = Number(source.referencePageSize ?? DEFAULTS.referencePageSize);
  if (!Number.isInteger(referencePageSize) || referencePageSize < 6 || referencePageSize > 60) {
    throw new SettingsError('参考作品每页数量必须是 6–60 之间的整数。');
  }
  const defaultTextSaveMode = String(source.defaultTextSaveMode ?? DEFAULTS.defaultTextSaveMode);
  if (!['update', 'new'].includes(defaultTextSaveMode)) {
    throw new SettingsError('文本保存默认方式只能是 update 或 new。');
  }
  const mediaEnabled = source.mediaEnabled === undefined ? DEFAULTS.mediaEnabled : source.mediaEnabled !== false;
  const mediaBaseURL = normalizeBaseURL(source.mediaBaseURL ?? DEFAULTS.mediaBaseURL);
  const route = (kind) => {
    const provider = readText(source[`media${kind}AgentProvider`], `${kind} 子代理 provider`, 200);
    const model = readText(source[`media${kind}AgentModel`], `${kind} 子代理模型`, 200);
    if ((provider && !model) || (!provider && model)) {
      throw new SettingsError(`${kind} 子代理模型必须同时设置 provider 和 model。`);
    }
    return { provider, model };
  };
  const imageRoute = route('Image');
  const audioRoute = route('Audio');
  const videoRoute = route('Video');
  const mediaImageEngine = readText(source.mediaImageEngine ?? DEFAULTS.mediaImageEngine, '图片引擎模型', 200);
  const mediaAudioEngine = readText(source.mediaAudioEngine ?? DEFAULTS.mediaAudioEngine, '音频引擎模型', 200);
  const mediaVideoEngine = readText(source.mediaVideoEngine ?? DEFAULTS.mediaVideoEngine, '视频引擎模型', 200);
  if (!mediaImageEngine || !mediaAudioEngine || !mediaVideoEngine) {
    throw new SettingsError('图片/音频/视频引擎模型不能为空。');
  }
  const mediaImageAspect = String(source.mediaImageAspect ?? DEFAULTS.mediaImageAspect);
  if (mediaImageAspect !== 'auto' && !/^\d{1,3}:\d{1,3}$/.test(mediaImageAspect)) {
    throw new SettingsError('图片默认比例必须是 auto 或 X:Y 形式，例如 16:9。');
  }
  const mediaAudioVoice = readText(source.mediaAudioVoice ?? DEFAULTS.mediaAudioVoice, '默认音色', 200);
  const mediaVideoDuration = Number(source.mediaVideoDuration ?? DEFAULTS.mediaVideoDuration);
  if (![6, 10].includes(mediaVideoDuration)) throw new SettingsError('视频默认时长只能是 6 或 10 秒。');
  const mediaVideoResolution = String(source.mediaVideoResolution ?? DEFAULTS.mediaVideoResolution);
  if (!['720P', '768P', '1080P'].includes(mediaVideoResolution)) {
    throw new SettingsError('视频默认分辨率只能是 720P、768P 或 1080P。');
  }

  return {
    version: SETTINGS_VERSION,
    projectsRoot: normalizeDirectory(source.projectsRoot, '项目目录'),
    datasetDirectory: normalizeDirectory(source.datasetDirectory, '参考作品数据目录'),
    thumbnailWidth,
    referencePageSize,
    defaultTextSaveMode,
    mediaEnabled,
    mediaBaseURL,
    mediaImageAgentProvider: imageRoute.provider,
    mediaImageAgentModel: imageRoute.model,
    mediaAudioAgentProvider: audioRoute.provider,
    mediaAudioAgentModel: audioRoute.model,
    mediaVideoAgentProvider: videoRoute.provider,
    mediaVideoAgentModel: videoRoute.model,
    mediaImageEngine,
    mediaAudioEngine,
    mediaVideoEngine,
    mediaImageAspect,
    mediaAudioVoice,
    mediaVideoDuration,
    mediaVideoResolution,
    mediaOutputDir: normalizeDirectory(source.mediaOutputDir, '默认输出目录'),
  };
}

function readText(value, field, maxLength) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new SettingsError(`${field} 必须是字符串。`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) throw new SettingsError(`${field} 不能超过 ${maxLength} 个字符。`);
  return trimmed;
}

function normalizeBaseURL(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return DEFAULTS.mediaBaseURL;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new SettingsError('媒体 API 地址不是合法 URL。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SettingsError('媒体 API 地址必须是 http(s) URL。');
  }
  return raw.replace(/\/+$/, '');
}

export function readSettings(file = settingsFile()) {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = null;
  }
  let settings;
  try {
    settings = normalizeSettings(raw ?? {});
  } catch {
    settings = { ...DEFAULTS, version: SETTINGS_VERSION };
  }
  return { settings, raw, file, exists: raw !== null };
}

export function writeSettings(input, file = settingsFile()) {
  const settings = normalizeSettings(input);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const staging = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(staging, `${JSON.stringify(settings, null, 2)}\n`);
  fs.renameSync(staging, file);
  return settings;
}

/** Effective projects root: environment wins over the stored setting. */
export function effectiveProjectsRoot(settings) {
  const fromEnv = (process.env.AI_CREATOR_PROJECTS_ROOT || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const configured = settings?.projectsRoot;
  return configured ? path.resolve(configured) : defaultProjectsRoot();
}

/** Effective reference dataset directory: environment wins over the stored setting. */
export function effectiveDatasetDirectory(settings, fallback) {
  const fromEnv = (process.env.AI_CREATOR_DATA_DIR || '').trim();
  if (fromEnv) return path.resolve(fromEnv);
  const configured = settings?.datasetDirectory;
  return configured ? path.resolve(configured) : path.resolve(fallback);
}

export function settingsView({ fallbackDatasetDirectory, extra = {} } = {}) {
  const { settings, file, exists } = readSettings();
  return {
    values: settings,
    defaults: {
      ...DEFAULTS,
      projectsRoot: defaultProjectsRoot(),
      datasetDirectory: fallbackDatasetDirectory ? path.resolve(fallbackDatasetDirectory) : '',
      mediaOutputDir: path.join(dshHome(), 'ai-creator', 'generated'),
    },
    effective: {
      projectsRoot: effectiveProjectsRoot(settings),
      datasetDirectory: effectiveDatasetDirectory(settings, fallbackDatasetDirectory),
    },
    env: {
      projectsRoot: (process.env.AI_CREATOR_PROJECTS_ROOT || '').trim(),
      datasetDirectory: (process.env.AI_CREATOR_DATA_DIR || '').trim(),
    },
    file,
    exists,
    ...extra,
  };
}
