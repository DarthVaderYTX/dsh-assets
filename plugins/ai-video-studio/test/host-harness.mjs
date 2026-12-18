/**
 * Tiny test harness shared by the ai-video-studio host test modules: a test
 * registry, workspace/app helpers, and domain fixture builders. Run through
 * `test/host.test.mjs`.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApiHandler } from '../src/host/api.js';
import * as F from './host-fixtures.mjs';

const registry = [];

export function test(name, fn) {
  registry.push({ name, fn });
}

export async function runTests() {
  let passed = 0;
  let failed = 0;
  const failures = [];
  for (const entry of registry) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await entry.fn();
      passed += 1;
      console.log(`ok ${passed + failed - failed} - ${entry.name}`);
    } catch (error) {
      failed += 1;
      failures.push({ name: entry.name, error });
      console.error(`FAIL - ${entry.name}`);
      console.error(error?.stack || String(error));
    }
  }
  console.log(`\n${passed} passed, ${failed} failed, ${registry.length} total`);
  if (failed > 0) process.exitCode = 1;
  return { passed, failed, failures };
}

export { assert, F, randomUUID, createApiHandler };

export const CRED_KEY = 'sk-test-secret-key-123456';

export const FAST_TIMING = Object.freeze({
  pollIntervalMs: 5,
  maxWaitMs: 5000,
  retryDelaysMs: [1, 1, 1],
  imageTimeoutMs: 2000,
  videoCreateTimeoutMs: 2000,
  videoQueryTimeoutMs: 2000,
  downloadTimeoutMs: 2000,
  cancelTimeoutMs: 2000,
  idlePollMs: 4,
});

/* ── pure domain fixtures ────────────────────────────────────────────── */

export function makeSettings(engineOverrides = {}) {
  return {
    schemaVersion: 1,
    model: { provider: '', model: '' },
    engine: {
      provider: 'minimax',
      baseUrl: 'https://api.minimax.cn',
      imageModel: 'MiniMax-H3-Image',
      imageArea: '2K',
      videoModel: 'MiniMax-H3',
      videoResolution: '768P',
      videoDurationSec: 6,
      videoGenerateAudio: false,
      ...engineOverrides,
    },
  };
}

export function makeAsset(overrides = {}) {
  return {
    id: `ast_${randomUUID()}`,
    kind: 'character',
    name: '资产',
    aliases: [],
    summary: '',
    description: '',
    facets: [],
    media: [],
    tags: [],
    variants: [],
    status: 'ready',
    revision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeImageMedia(mediaId, overrides = {}) {
  return {
    id: mediaId,
    kind: 'image',
    role: '定妆照',
    file: `${mediaId}.png`,
    originalName: `${mediaId}.png`,
    caption: '',
    primary: true,
    mime: 'image/png',
    bytes: 130,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeShot(overrides = {}) {
  return {
    id: `sht_${randomUUID()}`,
    title: '镜头',
    description: '',
    camera: '',
    plannedDurationSec: 6,
    durationMode: 'fixed',
    sceneId: null,
    characterIds: [],
    propIds: [],
    extraAssetIds: [],
    assetVariants: {},
    dialogue: [],
    generationMode: 'keyframe',
    referenceMediaIds: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

export function makeProject(overrides = {}) {
  return {
    id: `prj_${randomUUID()}`,
    title: '测试项目',
    script: '',
    aspectRatio: '16:9',
    style: '',
    defaultDurationSec: 6,
    shots: [],
    revision: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Standard asset set for compiler tests (conflict example from the proposal). */
export function makeCompilerFixture() {
  const char = makeAsset({
    id: 'ast_char_linxia',
    kind: 'character',
    name: '林夏',
    aliases: ['夏夏'],
    description: '25 岁，黑色长发，蓝色风衣',
    facets: [
      { key: 'appearance', label: '外貌', value: '黑色长发' },
      { key: 'costume', label: '服装', value: '蓝色风衣' },
      { key: 'voice', label: '说话方式', value: '' },
    ],
    revision: 3,
    media: [
      makeImageMedia('med_char_primary', { role: '定妆照', primary: true }),
      makeImageMedia('med_char_secondary', { role: '表情参考', primary: false, caption: '侧脸' }),
    ],
  });
  const scene = makeAsset({
    id: 'ast_scene_roof',
    kind: 'scene',
    name: '雨夜天台',
    description: '雨夜天台，霓虹，湿地面',
    facets: [{ key: 'lighting', label: '光线', value: '霓虹冷光' }],
    revision: 2,
    media: [makeImageMedia('med_scene_primary', { role: '全景', primary: true })],
  });
  const prop = makeAsset({
    id: 'ast_prop_letter',
    kind: 'prop',
    name: '旧信',
    description: '泛黄信纸，折痕明显',
    revision: 1,
    media: [],
  });
  const styleAsset = makeAsset({
    id: 'ast_style_neon',
    kind: 'style',
    name: '霓虹电影感',
    description: '冷色调，霓虹反光，胶片颗粒',
    revision: 4,
    media: [makeImageMedia('med_style_primary', { role: '风格参考', primary: true })],
  });
  const otherAsset = makeAsset({
    id: 'ast_other_umbrella',
    kind: 'other',
    name: '透明雨伞',
    description: '透明塑料雨伞，边缘反光',
    revision: 1,
    media: [makeImageMedia('med_other_primary', { role: '参考图', primary: true })],
  });
  const assetsById = new Map([
    [char.id, char],
    [scene.id, scene],
    [prop.id, prop],
    [styleAsset.id, styleAsset],
    [otherAsset.id, otherAsset],
  ]);
  const project = makeProject({
    title: '雨夜来信',
    style: '冷色电影感，35mm 胶片颗粒',
    aspectRatio: '16:9',
  });
  const shot = makeShot({
    id: 'sht_roof_1',
    title: '雨夜撕信',
    description: '林夏剪短了头发，穿红色雨衣，在雨夜天台把信撕碎。',
    camera: '中景，缓慢推近',
    plannedDurationSec: 6,
    sceneId: scene.id,
    characterIds: [char.id],
    propIds: [prop.id],
    extraAssetIds: [styleAsset.id, otherAsset.id],
    dialogue: [{ id: 'dlg_1', speakerId: char.id, text: '都结束了。', delivery: '低声' }],
    generationMode: 'keyframe',
    referenceMediaIds: null,
  });
  return { project, shot, assetsById, char, scene, prop, styleAsset, otherAsset, settings: makeSettings() };
}

/* ── API fixtures ────────────────────────────────────────────────────── */

const API = '/ai-video-api';

/**
 * Boot a throwaway workspace + host + local HTTP server. `options` are passed
 * to createTestHost (credentials, llm, defaultModel, fetch, provider, timing).
 */
export async function withApp(options, fn) {
  let opts = options;
  let handler = fn;
  if (typeof options === 'function') {
    handler = options;
    opts = {};
  }
  const workspace = await F.tempWorkspace();
  const host = F.createTestHost({ workspace, ...opts });
  const server = await F.startServer(createApiHandler(host));
  const api = (method, routePath, requestOptions) => F.request(server.baseUrl, method, `${API}${routePath}`, requestOptions);
  try {
    return await handler({ host, api, workspace, server, baseUrl: server.baseUrl });
  } finally {
    host.dispose();
    await server.close().catch(() => {});
    await F.removeWorkspace(workspace);
  }
}

/** Raw-base request helper (for media routes outside the /ai-video-api prefix convenience). */
export function rawRequest(baseUrl, method, routePath, options) {
  return F.request(baseUrl, method, routePath, options);
}

export function simpleShot(overrides = {}) {
  return {
    id: `sht_${randomUUID()}`,
    title: '雨夜天台',
    description: '林夏剪短了头发，穿红色雨衣，站在雨夜天台边缘把信撕碎；霓虹灯光在湿地面反射，中景缓慢推近。',
    camera: '中景，缓慢推近',
    plannedDurationSec: 6,
    durationMode: 'fixed',
    sceneId: null,
    characterIds: [],
    propIds: [],
    extraAssetIds: [],
    assetVariants: {},
    dialogue: [],
    generationMode: 'keyframe',
    referenceMediaIds: null,
    ...overrides,
  };
}

/** Create a project (revision 1) then PATCH its shots in one step; returns `{ pid, project }`. */
export async function createProjectWithShots(api, shots = [simpleShot()], projectOverrides = {}) {
  const create = await api('POST', '/projects', {
    json: { title: '雨夜来信', script: '雨夜，林夏在天台把信撕碎。', ...projectOverrides },
  });
  assert.equal(create.status, 201, `create project failed: ${create.text}`);
  const pid = create.data.project.id;
  const patch = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 1, shots } });
  assert.equal(patch.status, 200, `patch shots failed: ${patch.text}`);
  return { pid, project: patch.data.project, shot: patch.data.project.shots[0] };
}

/** Create an asset with one or more uploaded images; returns `{ asset, media }`. */
export async function createAssetWithImages(api, { kind = 'character', name = '林夏', images = 1, description = '短发，红色雨衣', audio = false } = {}) {
  const created = await api('POST', '/assets', { json: { kind, name, description } });
  assert.equal(created.status, 201, `create asset failed: ${created.text}`);
  const asset = created.data.asset;
  const media = [];
  for (let index = 0; index < images; index += 1) {
    const upload = await api('POST', `/assets/${asset.id}/media?mediaKind=image&filename=ref${index}.png&role=${encodeURIComponent(`参考${index + 1}`)}&caption=${encodeURIComponent(`说明${index + 1}`)}`, {
      body: F.validPng(64, 36),
      headers: { 'content-type': 'image/png' },
    });
    assert.equal(upload.status, 201, `upload failed: ${upload.text}`);
    media.push(upload.data.media);
  }
  if (audio) {
    const upload = await api('POST', `/assets/${asset.id}/media?mediaKind=audio&filename=voice.mp3&role=${encodeURIComponent('参考音频')}`, {
      body: F.validMp3(),
      headers: { 'content-type': 'audio/mpeg' },
    });
    assert.equal(upload.status, 201, `audio upload failed: ${upload.text}`);
  }
  const refreshed = await api('GET', `/assets/${asset.id}`);
  return { asset: refreshed.data.asset, media };
}

/** Read a JSON file from the workspace and parse it. */
export async function readWorkspaceJson(workspace, relative) {
  const { promises: fs } = await import('node:fs');
  const path = await import('node:path');
  return JSON.parse(await fs.readFile(path.join(workspace, relative), 'utf8'));
}
