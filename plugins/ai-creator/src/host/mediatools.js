/**
 * Agent tools for automated media generation.
 *
 * `media_agent` starts a child agent on the per-kind LLM route configured in
 * the Config Center. The child reasons about the creative brief and calls one
 * of the engine tools (`generate_image` / `generate_audio` / `generate_video`),
 * which talk to MiniMax and — when a project artifact is given — copy the
 * result into the project as a registered version.
 */
import path from 'node:path';
import { MediaError, MEDIA_KINDS, assertSelectableModel, buildMediaAgentPrompt, defaultAgentSelection, defaultOutputDirectory, credentialStatus, generateAudio, generateImage, generateVideo, listModelCatalog, mediaAgentSelection, registerGenerated } from './media.js';
import { resolveProjectDirectory } from './projects.js';
import { projectsRoot } from './paths.js';

const KIND_LABELS = { image: '图片', audio: '音频', video: '视频' };
const ROUTE_FIELDS = {
  image: { provider: 'mediaImageAgentProvider', model: 'mediaImageAgentModel' },
  audio: { provider: 'mediaAudioAgentProvider', model: 'mediaAudioAgentModel' },
  video: { provider: 'mediaVideoAgentProvider', model: 'mediaVideoAgentModel' },
};

function requireString(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new MediaError(`${field} 不能为空。`);
  return value.trim();
}

function optionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function outputDirOf(args, settings, kind) {
  const raw = optionalString(args.outputDir);
  if (!raw) return defaultOutputDirectory(settings, kind);
  if (!path.isAbsolute(raw)) throw new MediaError('outputDir 必须是绝对路径。');
  return raw;
}

function resolveProject(args) {
  if (!optionalString(args.project)) return '';
  return resolveProjectDirectory(projectsRoot(), args.project);
}

function projectFields(args) {
  return {
    projectDir: resolveProject(args),
    artifact: optionalString(args.artifact),
    mode: optionalString(args.mode),
  };
}

function summarize(result) {
  const lines = [`generated ${result.kind}: ${result.files.map((file) => file.path).join(', ')}`];
  lines.push(`engine: ${result.model} · params: ${JSON.stringify(result.params)}`);
  if (result.requestId) lines.push(`request: ${result.requestId}`);
  return lines.join('\n');
}

function summarizeWithProject(result, project) {
  const lines = [summarize(result)];
  if (project) {
    lines.push(
      `project copy: ${project.files.join(', ')} (${project.kind} v${project.version}.r${project.revision})`,
    );
  }
  return lines.join('\n');
}

/**
 * Build the plain tool definitions registered through `ctx.tools.register`.
 * @param {any} ctx plugin context with tools/llm/credentials/subagents access.
 * @param {() => any} settingsReader current settings reader.
 * @param {{skillDirectory: string, projectRoot: () => string}} environment paths.
 */
export function createMediaTools(ctx, settingsReader, environment) {
  const mediaContext = () => ({
    get: (name) => ctx.get(name),
  });

  async function prepareRoute(settings, kind) {
    if (!settings.mediaEnabled) throw new MediaError('媒体生成已在配置中心关闭。');
    const fallback = defaultAgentSelection(ctx);
    const route = mediaAgentSelection(settings, kind, fallback);
    await assertSelectableModel(ctx, route.provider, route.model);
    return route;
  }

  async function readSettings() {
    const settings = settingsReader();
    return { ...settings, skillDirectory: environment.skillDirectory };
  }

  const mediaAgent = {
    name: 'media_agent',
    description:
      'Delegate an image, audio, or video generation task to a dedicated media subagent that runs on the model configured for that media kind. The subagent reasons about the creative prompt and calls the matching generate tool; it returns file paths and, for project artifacts, a registered version copied inside the project. Use this instead of switching models or calling generate_* directly.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: MEDIA_KINDS, description: 'Media kind: image, audio, or video.' },
        request: { type: 'string', description: 'The complete creative request for the media subagent, including any style, aspect ratio, duration, or script constraints.' },
        project: { type: 'string', description: 'Optional absolute project directory; the generated file is registered (and copied) into this project when artifact is also given.' },
        artifact: { type: 'string', description: 'Optional target artifact id such as 02-preproduction/style or 03-production/keyframes (stage/id). Requires project.' },
        mode: { type: 'string', enum: ['new', 'update'], description: 'Version mode for registration. Omit for a first version; updates require the user to confirm.' },
        outputDir: { type: 'string', description: 'Optional absolute directory for the raw generated files.' },
        n: { type: 'number', description: 'Optional image count for image generation, 1-10.' },
      },
      required: ['kind', 'request'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          kind: { type: 'string' },
          name: { type: 'string' },
          mediaKind: { type: 'string' },
          model: { type: 'string' },
        },
        required: ['kind', 'name'],
      },
      render: (_args, value) => [
        { type: 'text', text: `started media subagent ${value.name} (${value.mediaKind}, ${value.model})` },
      ],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      if (!exec.agent) throw new MediaError('media_agent 需要一个调用它的主代理。');
      const kind = requireString(args.kind, 'kind');
      if (!MEDIA_KINDS.includes(kind)) throw new MediaError('kind 只能是 image、audio 或 video。');
      const request = requireString(args.request, 'request');
      const settings = await readSettings();
      const route = await prepareRoute(settings, kind);
      const projectDir = resolveProject(args);
      const artifact = optionalString(args.artifact);
      const mode = optionalString(args.mode);
      if (artifact && !projectDir) throw new MediaError('给了 artifact 就必须同时给 project。');
      if (projectDir && artifact) {
        // Fail early on unknown stage/output ids rather than inside the child.
        const projectLib = await import('../../skills/ai-creator/scripts/lib/project.mjs');
        const project = projectLib.loadProject(projectDir);
        const [stage, name] = artifact.split('/');
        const spec = projectLib.stageOutputs(project, stage).find((output) => output.id === name);
        if (!spec) throw new MediaError(`「${artifact}」不是该项目的产出 id。`);
        if (spec.kind !== 'media' && spec.kind !== 'collection') {
          throw new MediaError(`「${artifact}」不是媒体类产出，不能登记图片/音频/视频。`);
        }
      }
      const prompt = buildMediaAgentPrompt({
        kind,
        request,
        projectDir,
        artifact,
        mode,
        outputDir: optionalString(args.outputDir),
        n: kind === 'image' ? Number(args.n) || undefined : undefined,
        settings,
      });
      const subagents = ctx.get('subagents');
      if (!subagents) throw new MediaError('DSH 子代理服务不可用。');
      const providerName = 'spawn';
      const provider = subagents.getProvider ? subagents.getProvider(providerName) : undefined;
      if (!provider) throw new MediaError('DSH 子代理 spawn provider 不可用。');
      if (!provider.capabilities?.agentOptions) throw new MediaError('DSH 子代理 provider 不支持指定子代理模型。');
      const activation = await subagents.startActivation({
        provider: providerName,
        label: `media ${kind}`,
        prompt: [{ type: 'text', text: prompt }],
        parent: exec.agent,
        agentOptions: { provider: route.provider, model: route.model },
        maxDepth: 1,
        signal: exec.signal,
        delivery: 'parent',
      });
      return {
        kind: 'media_activation',
        name: activation.name,
        mediaKind: kind,
        model: `${route.provider}/${route.model}`,
      };
    },
  };

  const generateImageTool = {
    name: 'generate_image',
    description:
      'Generate images through the configured MiniMax image engine. Saves files to the output directory and, when project + artifact are supplied, registers a copy inside the project as a versioned artifact. Intended to be called by the media subagent; the main agent should use media_agent instead.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Production-grade image prompt.' },
        aspectRatio: { type: 'string', description: 'Aspect ratio such as 1:1, 16:9, 9:16, 4:3, 3:4, or auto.' },
        n: { type: 'number', description: 'Number of images, 1-10.' },
        model: { type: 'string', description: 'Optional engine model override, e.g. MiniMax-H3-Image or image-01.' },
        outputDir: { type: 'string', description: 'Optional absolute output directory for raw files.' },
        project: { type: 'string', description: 'Optional absolute project directory.' },
        artifact: { type: 'string', description: 'Optional target artifact id (stage/id); requires project.' },
        mode: { type: 'string', enum: ['new', 'update'], description: 'Registration version mode.' },
        note: { type: 'string', description: 'Optional registration note (model/parameters).' },
      },
      required: ['prompt'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: summarizeWithProject(value, value.project) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = await readSettings();
      if (!settings.mediaEnabled) throw new MediaError('媒体生成已在配置中心关闭。');
      const prompt = requireString(args.prompt, 'prompt');
      const { projectDir, artifact, mode } = projectFields(args);
      if (artifact && !projectDir) throw new MediaError('给了 artifact 就必须同时给 project。');
      const result = await generateImage(mediaContext(), settings, {
        prompt,
        aspectRatio: optionalString(args.aspectRatio) || settings.mediaImageAspect,
        n: Number(args.n) || 1,
        outputDir: outputDirOf(args, settings, 'image'),
        model: optionalString(args.model) || undefined,
        signal: exec.signal,
      });
      if (projectDir && artifact) {
        result.project = registerGenerated({
          projectDir,
          artifact,
          mode,
          files: result.files,
          note: optionalString(args.note) || `${result.model} ${JSON.stringify(result.params)}`,
        });
      }
      return result;
    },
  };

  const generateAudioTool = {
    name: 'generate_audio',
    description:
      'Synthesize speech (voice-over) through the configured MiniMax speech engine. Saves the audio file and optionally registers a project copy. Intended to be called by the media subagent.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to speak; supports MiniMax pause markers such as <#0.5#>.' },
        voice: { type: 'string', description: 'Optional MiniMax voice id.' },
        model: { type: 'string', description: 'Optional speech engine model override.' },
        outputDir: { type: 'string', description: 'Optional absolute output directory for raw files.' },
        project: { type: 'string', description: 'Optional absolute project directory.' },
        artifact: { type: 'string', description: 'Optional target artifact id (stage/id); requires project.' },
        mode: { type: 'string', enum: ['new', 'update'], description: 'Registration version mode.' },
        note: { type: 'string', description: 'Optional registration note.' },
      },
      required: ['text'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: summarizeWithProject(value, value.project) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = await readSettings();
      if (!settings.mediaEnabled) throw new MediaError('媒体生成已在配置中心关闭。');
      const text = requireString(args.text, 'text');
      if (text.length > 10000) throw new MediaError('语音文本不能超过 10,000 字符。');
      const { projectDir, artifact, mode } = projectFields(args);
      if (artifact && !projectDir) throw new MediaError('给了 artifact 就必须同时给 project。');
      const result = await generateAudio(mediaContext(), settings, {
        text,
        voice: optionalString(args.voice) || settings.mediaAudioVoice,
        outputDir: outputDirOf(args, settings, 'audio'),
        model: optionalString(args.model) || undefined,
        signal: exec.signal,
      });
      if (projectDir && artifact) {
        result.project = registerGenerated({
          projectDir,
          artifact,
          mode,
          files: result.files,
          note: optionalString(args.note) || `${result.model} ${JSON.stringify(result.params)}`,
        });
      }
      return result;
    },
  };

  const generateVideoTool = {
    name: 'generate_video',
    description:
      'Generate a short video through the configured MiniMax video engine (async task, may take minutes). Saves the video and optionally registers a project copy. Intended to be called by the media subagent.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Production-grade video prompt; may include camera commands in [brackets].' },
        duration: { type: 'number', description: 'Duration in seconds: 6 or 10 (model-dependent).' },
        resolution: { type: 'string', enum: ['720P', '768P', '1080P'], description: 'Output resolution.' },
        model: { type: 'string', description: 'Optional video engine model override.' },
        outputDir: { type: 'string', description: 'Optional absolute output directory for raw files.' },
        project: { type: 'string', description: 'Optional absolute project directory.' },
        artifact: { type: 'string', description: 'Optional target artifact id (stage/id); requires project.' },
        mode: { type: 'string', enum: ['new', 'update'], description: 'Registration version mode.' },
        note: { type: 'string', description: 'Optional registration note.' },
      },
      required: ['prompt'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: summarizeWithProject(value, value.project) }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const settings = await readSettings();
      if (!settings.mediaEnabled) throw new MediaError('媒体生成已在配置中心关闭。');
      const prompt = requireString(args.prompt, 'prompt');
      const { projectDir, artifact, mode } = projectFields(args);
      if (artifact && !projectDir) throw new MediaError('给了 artifact 就必须同时给 project。');
      const result = await generateVideo(mediaContext(), settings, {
        prompt,
        duration: args.duration,
        resolution: optionalString(args.resolution),
        outputDir: outputDirOf(args, settings, 'video'),
        model: optionalString(args.model) || undefined,
        signal: exec.signal,
      });
      if (projectDir && artifact) {
        result.project = registerGenerated({
          projectDir,
          artifact,
          mode,
          files: result.files,
          note: optionalString(args.note) || `${result.model} ${JSON.stringify(result.params)}`,
        });
      }
      return result;
    },
  };

  return { tools: [mediaAgent, generateImageTool, generateAudioTool, generateVideoTool] };
}

/* ── model list helpers reused by the HTTP layer ─────────────────────── */

export async function mediaModelCatalog(ctx) {
  return listModelCatalog(ctx);
}

export async function mediaCredentialStatus(ctx) {
  return credentialStatus(ctx);
}

export { ROUTE_FIELDS, KIND_LABELS };
