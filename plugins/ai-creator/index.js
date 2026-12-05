/**
 * AI Creator host half.
 *
 * Registers the bundled `ai-creator` skill as a runtime skill and exposes the
 * panel's JSON API over the Harness web server. The skill's deterministic
 * scripts (project scaffolding, versioned artifacts, EDL assembly, dataset
 * collection) stay on disk and are invoked by agents or copied from the panel.
 */
import { spawn } from 'node:child_process';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import {
  cacheDirectory,
  DATA_DIRECTORY,
  PLUGIN_ROOT,
  SKILL_DIRECTORY,
  projectsRoot,
} from './src/host/paths.js';
import {
  FILE_MIME,
  projectFilePath,
  readActiveProject,
  sendFileStream,
  TEXT_PREVIEW_EXTENSIONS,
  writeActiveProject,
} from './src/host/projectfiles.js';
import { projectBrief } from './skills/ai-creator/scripts/lib/brief.mjs';
import {
  SettingsError,
  effectiveDatasetDirectory,
  readSettings,
  settingsView,
  writeSettings,
} from './skills/ai-creator/scripts/lib/settings.mjs';
import { saveTextArtifact } from './src/host/artifactsave.js';
import {
  MediaError,
  assertSelectableModel,
  credentialStatus,
  listModelCatalog,
} from './src/host/media.js';
import { createMediaTools } from './src/host/mediatools.js';
import { deleteProject } from './src/host/projectdelete.js';
import { createDefaultGenerator, createThumbnailService } from './src/host/thumbs.js';
import { AI_CREATOR_SKILL } from './src/host/skill.js';
import {
  createStudioProject,
  listProjectStage,
  listProjects,
  projectSummary,
  resolveOpenableDirectory,
  resolveProjectDirectory,
} from './src/host/projects.js';
import {
  filterReferences,
  loadDataset,
  readReferenceMeta,
  resolveImage,
  summarizeDataset,
  verifyDataset,
} from './src/host/dataset.js';
import { readDocument } from './src/host/skilldocs.js';
import { TYPES } from './skills/ai-creator/scripts/lib/project.mjs';

export const name = 'ai-creator';
export const inject = ['webServer', 'skills'];

const API_PREFIX = '/ai-creator-api';
const MAX_JSON_BYTES = 64 * 1024;
const thumbnails = createThumbnailService({
  resolveImage: (id) => resolveImage(dataDirectory(), id),
  cacheDirectory,
  generate: createDefaultGenerator(),
});

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(body);
}

/** Hand a validated directory to the platform file manager. */
function openDirectory(directory) {
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const child = spawn(command, [directory], { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', (error) => {
    console.warn('[ai-creator] failed to open directory:', error instanceof Error ? error.message : error);
  });
  child.unref();
  return { opened: true };
}

function sendError(res, status, message) {
  sendJson(res, status, { error: { status, message } });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const timer = setTimeout(() => fail(Object.assign(new Error('请求体读取超时。'), { status: 408 })), 30000);
    const settle = (callback) => {
      clearTimeout(timer);
      callback();
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        fail(Object.assign(new Error('请求体过大。'), { status: 413 }));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('aborted', () => settle(() => fail(Object.assign(new Error('请求已中断。'), { status: 400 }))));
    req.on('close', () => {
      if (!settled) settle(() => fail(Object.assign(new Error('请求已中断。'), { status: 400 })));
    });
    req.on('end', () => settle(() => {
      if (settled) return;
      settled = true;
      if (size === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('请求体必须是合法 JSON。'), { status: 400 }));
      }
    }));
    req.on('error', (error) => settle(() => fail(error)));
  });
}

function currentSettings() {
  return readSettings().settings;
}

function dataDirectory() {
  return effectiveDatasetDirectory(currentSettings(), DATA_DIRECTORY);
}

function settingsPayload() {
  return settingsView({
    fallbackDatasetDirectory: DATA_DIRECTORY,
    extra: {
      pluginVersion: readPluginVersion(),
      profile: (process.env.DSH_PROFILE || '').trim(),
      skillDirectory: SKILL_DIRECTORY,
      dataDirectory: dataDirectory(),
    },
  });
}

function readPluginVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'package.json'), 'utf8')).version ?? '';
  } catch {
    return '';
  }
}

function dataset() {
  return loadDataset(dataDirectory());
}

function statePayload() {
  const projects = listProjects(projectsRoot());
  const corpus = dataset();
  return {
    projectsRoot: projects.root,
    projects: projects.projects,
    projectsError: projects.error ?? '',
    types: Object.entries(TYPES).map(([id, config]) => ({ id, label: config.label, gate: config.gate })),
    dataset: summarizeDataset(corpus.items),
    datasetError: corpus.error,
    settings: settingsPayload(),
  };
}

export function apply(ctx) {
  ctx.effect(() => {
    try {
      return ctx.skills.register({
        ...AI_CREATOR_SKILL,
        resourceBase: { kind: 'directory', path: SKILL_DIRECTORY },
      });
    } catch (error) {
      console.warn('[ai-creator] skill registration failed:', error instanceof Error ? error.message : error);
      return () => {};
    }
  }, 'ai-creator: runtime skill');

  ctx.inject(['tools', 'llm', 'credentials', 'subagents'], (mediaCtx) => {
    try {
      const { tools } = createMediaTools(mediaCtx, currentSettings, { skillDirectory: SKILL_DIRECTORY });
      for (const tool of tools) {
        ctx.effect(() => mediaCtx.tools.register(tool), `ai-creator: media tool ${tool.name}`);
      }
    } catch (error) {
      console.warn('[ai-creator] media tools registration failed:', error instanceof Error ? error.message : error);
    }
  });

  async function handleImage(req, res, id, thumb) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendError(res, 405, 'Method not allowed.');
      return;
    }
    const image =
      (thumb
        ? await thumbnails.ensure(id, { generate: req.method === 'GET', width: currentSettings().thumbnailWidth })
        : null) || resolveImage(dataDirectory(), id);
    if (!image) {
      sendError(res, 404, '原图不存在（可能未采集到本地）。');
      return;
    }
    res.setHeader('content-type', image.mime);
    res.setHeader('content-length', image.size);
    res.setHeader('cache-control', 'private, max-age=3600');
    res.setHeader('x-content-type-options', 'nosniff');
    res.statusCode = 200;
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    pipeline(createReadStream(image.file), res, () => {});
  }

  async function handle(req, res) {
    const connection = ctx.get('connection');
    if (connection && typeof connection.requestRejection === 'function') {
      const rejection = connection.requestRejection(req);
      if (rejection !== undefined) {
        res.statusCode = rejection;
        res.end();
        return;
      }
    }

    let url;
    let segments;
    try {
      url = new URL(String(req.url || '/'), 'http://ai-creator.local');
      const relative = url.pathname.slice(API_PREFIX.length).replace(/^\/+/, '');
      segments = relative === '' ? [] : relative.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      sendError(res, 400, '请求地址不合法。');
      return;
    }
    const method = req.method || 'GET';

    try {
      if (segments.length === 1 && segments[0] === 'models') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        try {
          const [providers, credential] = await Promise.all([listModelCatalog(ctx), credentialStatus(ctx)]);
          sendJson(res, 200, { providers, credential });
        } catch (error) {
          if (error instanceof MediaError) {
            sendError(res, error.status, error.message);
            return;
          }
          throw error;
        }
        return;
      }

      if (segments.length === 1 && segments[0] === 'settings') {
        if (method === 'GET') {
          sendJson(res, 200, settingsPayload());
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            sendError(res, 400, '请求体必须是 JSON 对象。');
            return;
          }
          try {
            for (const kind of ['Image', 'Audio', 'Video']) {
              const provider = typeof body[`media${kind}AgentProvider`] === 'string' ? body[`media${kind}AgentProvider`].trim() : '';
              const model = typeof body[`media${kind}AgentModel`] === 'string' ? body[`media${kind}AgentModel`].trim() : '';
              if (provider || model) await assertSelectableModel(ctx, provider, model);
            }
            writeSettings(body);
            for (const configured of [currentSettings().projectsRoot, currentSettings().datasetDirectory]) {
              if (configured) await fs.mkdir(configured, { recursive: true }).catch(() => {});
            }
          } catch (error) {
            if (error instanceof SettingsError) {
              sendError(res, error.status, error.message);
              return;
            }
            throw error;
          }
          sendJson(res, 200, settingsPayload());
          return;
        }
        sendError(res, 405, 'Method not allowed.');
        return;
      }

      if (segments.length === 1 && segments[0] === 'state') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        sendJson(res, 200, statePayload());
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects') {
        if (method === 'GET') {
          const projects = listProjects(projectsRoot());
          sendJson(res, 200, { root: projects.root, projects: projects.projects, error: projects.error ?? '' });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            sendError(res, 400, '请求体必须是 JSON 对象。');
            return;
          }
          const project = createStudioProject({
            root: projectsRoot(),
            type: body.type,
            name: body.name,
            slug: body.slug,
          });
          sendJson(res, 201, { project });
          return;
        }
        sendError(res, 405, 'Method not allowed.');
        return;
      }

      if (segments.length === 1 && segments[0] === 'active-project') {
        if (method === 'GET') {
          sendJson(res, 200, { active: await readActiveProject() });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            sendError(res, 400, '请求体必须是 JSON 对象。');
            return;
          }
          const target = resolveProjectDirectory(projectsRoot(), body.dir);
          const summary = projectSummary(target);
          if (!summary) {
            sendError(res, 404, '项目不存在。');
            return;
          }
          const active = await writeActiveProject(target, summary.name);
          sendJson(res, 200, { ok: true, active });
          return;
        }
        sendError(res, 405, 'Method not allowed.');
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-detail') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const directory = resolveProjectDirectory(projectsRoot(), url.searchParams.get('dir') || '');
        const summary = projectSummary(directory);
        if (!summary) {
          sendError(res, 404, '项目不存在。');
          return;
        }
        let changelog = '';
        try {
          const raw = await fs.readFile(path.join(directory, 'CHANGELOG.md'), 'utf8');
          changelog = raw.split('\n').filter((line) => line.trim() !== '').slice(-30).join('\n');
        } catch {
          changelog = '';
        }
        sendJson(res, 200, {
          project: summary,
          brief: projectBrief(directory),
          changelog,
          active: await readActiveProject(),
        });
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-text') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const directory = resolveProjectDirectory(projectsRoot(), url.searchParams.get('dir') || '');
        const { target, relative } = projectFilePath(directory, url.searchParams.get('path') || '');
        const extension = path.extname(target).slice(1).toLowerCase();
        if (!TEXT_PREVIEW_EXTENSIONS.has(extension)) {
          sendError(res, 400, '只支持预览 md / txt / srt / json / csv / yaml 文件。');
          return;
        }
        let stat;
        try {
          stat = await fs.stat(target);
        } catch {
          sendError(res, 404, '文件不存在。');
          return;
        }
        if (!stat.isFile()) {
          sendError(res, 400, '路径不是文件。');
          return;
        }
        if (stat.size > 512 * 1024) {
          sendError(res, 413, '文件超过 512 KB，无法在面板中预览。');
          return;
        }
        sendJson(res, 200, { path: relative, text: await fs.readFile(target, 'utf8') });
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-text-save') {
        if (method !== 'POST') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendError(res, 400, '请求体必须是 JSON 对象。');
          return;
        }
        const directory = resolveProjectDirectory(projectsRoot(), body.dir);
        const saved = saveTextArtifact({
          projectDir: directory,
          artifact: body.artifact,
          text: body.text,
          mode: body.mode,
          note: body.note,
          baseVersion: body.baseVersion,
          baseRevision: body.baseRevision,
        });
        sendJson(res, 200, saved);
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-file') {
        if (method !== 'GET' && method !== 'HEAD') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const directory = resolveProjectDirectory(projectsRoot(), url.searchParams.get('dir') || '');
        const { target } = projectFilePath(directory, url.searchParams.get('path') || '');
        let stat;
        try {
          stat = await fs.stat(target);
        } catch {
          sendError(res, 404, '文件不存在。');
          return;
        }
        if (!stat.isFile()) {
          sendError(res, 400, '路径不是文件。');
          return;
        }
        const extension = path.extname(target).slice(1).toLowerCase();
        const mime = FILE_MIME.get(extension) || 'application/octet-stream';
        await sendFileStream(res, target, mime, req.headers.range, method);
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-list') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const directory = resolveProjectDirectory(projectsRoot(), url.searchParams.get('dir') || '');
        const { target, relative } = projectFilePath(directory, url.searchParams.get('path') || '');
        let stat;
        try {
          stat = await fs.stat(target);
        } catch {
          sendError(res, 404, '目录不存在。');
          return;
        }
        if (!stat.isDirectory()) {
          sendError(res, 400, '路径不是目录。');
          return;
        }
        const entries = [];
        try {
          for (const entry of await fs.readdir(target, { withFileTypes: true })) {
            if (entries.length >= 500 || entry.name === '.DS_Store') continue;
            let size = 0;
            if (entry.isFile()) {
              try {
                size = (await fs.stat(path.join(target, entry.name))).size;
              } catch {
                size = 0;
              }
            }
            entries.push({ name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file', size });
          }
        } catch {
          sendError(res, 500, '无法读取目录。');
          return;
        }
        entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'directory' ? -1 : 1));
        sendJson(res, 200, { path: relative, entries });
        return;
      }

      if (segments.length === 1 && segments[0] === 'projects-delete') {
        if (method !== 'POST') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendError(res, 400, '请求体必须是 JSON 对象。');
          return;
        }
        const deleted = await deleteProject({
          root: projectsRoot(),
          dir: body.dir,
          confirm: body.confirm,
        });
        sendJson(res, 200, deleted);
        return;
      }

      if (segments.length === 1 && segments[0] === 'open') {
        if (method !== 'POST') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          sendError(res, 400, '请求体必须是 JSON 对象。');
          return;
        }
        const directory = resolveOpenableDirectory(projectsRoot(), body.dir);
        sendJson(res, 200, openDirectory(directory));
        return;
      }

      if (segments.length === 1 && segments[0] === 'references') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const corpus = dataset();
        if (corpus.error) {
          sendError(res, 500, corpus.error);
          return;
        }
        const result = filterReferences(corpus.items, {
          q: url.searchParams.get('q') || '',
          model: url.searchParams.get('model') || '',
          ratio: url.searchParams.get('ratio') || '',
          scene: url.searchParams.get('scene') || '',
          offset: url.searchParams.get('offset') || 0,
          limit: url.searchParams.get('limit') || 60,
        });
        sendJson(res, 200, result);
        return;
      }

      if (segments.length === 2 && segments[0] === 'references') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const corpus = dataset();
        if (corpus.error) {
          sendError(res, 500, corpus.error);
          return;
        }
        const item = corpus.items.find((entry) => entry.id === segments[1]);
        if (!item) {
          sendError(res, 404, '参考作品不存在。');
          return;
        }
        sendJson(res, 200, { item, meta: readReferenceMeta(dataDirectory(), item.id) });
        return;
      }

      if (segments.length === 2 && segments[0] === 'image') {
        await handleImage(req, res, segments[1], url.searchParams.get('thumb') === '1');
        return;
      }

      if (segments.length === 1 && segments[0] === 'verify') {
        if (method !== 'POST' && method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        const corpus = dataset();
        if (corpus.error) {
          sendJson(res, 200, {
            ok: false,
            total: 0,
            directories: 0,
            error: corpus.error,
            problems: [{ kind: 'index-error', id: '', message: corpus.error }],
            warnings: [],
          });
          return;
        }
        sendJson(res, 200, verifyDataset(dataDirectory(), corpus.items, { invalidRows: corpus.invalidRows || 0 }));
        return;
      }

      if (segments.length === 1 && segments[0] === 'doc') {
        if (method !== 'GET') {
          sendError(res, 405, 'Method not allowed.');
          return;
        }
        sendJson(res, 200, readDocument(url.searchParams.get('path') || ''));
        return;
      }

      sendError(res, 404, '未知的 AI Creator 接口。');
    } catch (error) {
      const status = error && typeof error.status === 'number' ? error.status : 500;
      if (status >= 500) console.error('[ai-creator] api failure:', error);
      if (!res.headersSent) sendError(res, status, error instanceof Error ? error.message : String(error));
      else res.end();
    }
  }

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: handle,
      }),
    'ai-creator: /ai-creator-api',
  );
}

