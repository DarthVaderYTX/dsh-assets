/** Project / asset / engine HTTP API and media/security tests (contract 5 / 9.1). */
import {
  test,
  assert,
  F,
  withApp,
  createProjectWithShots,
  createAssetWithImages,
  simpleShot,
  CRED_KEY,
  FAST_TIMING,
  readWorkspaceJson,
  rawRequest,
  randomUUID,
} from './host-harness.mjs';
import { DEFAULT_ENGINE, DEFAULT_FACETS, MEDIA_MAX_BYTES } from '../src/host/common.js';
import { validateMediaFile, detectSignature } from '../src/host/assets.js';
import { parseRange } from '../src/host/media.js';
import { createHost } from '../src/host/host.js';
import { createApiHandler as createHandler } from '../src/host/api.js';
import {
  DURATION_ESTIMATE_SYSTEM_PROMPT,
  checkDurationPlansShape,
  nearestAllowedDuration,
  normalizeDurationPlan,
} from '../src/host/durations.js';
import { videoSpec } from '../src/host/minimax.js';

function defaultOptions(overrides = {}) {
  const llmFake = F.createFakeLlm({ defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' } });
  const creds = F.createFakeCredentials({ initial: CRED_KEY });
  return {
    llmFake,
    creds,
    options: {
      llm: llmFake.llm,
      defaultModel: llmFake.defaultModel,
      credentials: creds.service,
      timing: { ...FAST_TIMING },
      ...overrides,
    },
  };
}

async function withApiApp(fn, overrides = {}) {
  const { llmFake, creds, options } = defaultOptions(overrides);
  return withApp(options, (ctx) => fn({ ...ctx, llmFake, creds }));
}

/** App with a custom fake LLM (scripted responses / onCall / defaultSelection). */
async function withLlmApp(llmOptions, fn, extra = {}) {
  const llmFake = F.createFakeLlm({
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' },
    ...llmOptions,
  });
  const creds = extra.credentials || F.createFakeCredentials({ initial: CRED_KEY });
  const { timing, ...rest } = extra;
  return withApp(
    {
      llm: llmFake.llm,
      defaultModel: llmFake.defaultModel,
      credentials: creds.service,
      timing: { ...FAST_TIMING, ...(timing || {}) },
      ...rest,
    },
    (ctx) => fn({ ...ctx, llmFake, creds }),
  );
}

function uploadMedia(api, assetId, { mediaKind = 'image', filename = 'ref.png', bytes, role = '参考图', caption = '', primary = false, contentType } = {}) {
  const params = new URLSearchParams({ mediaKind, filename });
  if (role !== null) params.set('role', role);
  if (caption) params.set('caption', caption);
  if (primary) params.set('primary', '1');
  const body = bytes ?? (mediaKind === 'audio' ? F.validMp3() : F.validPng(32, 18));
  return api('POST', `/assets/${assetId}/media?${params.toString()}`, {
    body,
    headers: { 'content-type': contentType || (mediaKind === 'audio' ? 'audio/mpeg' : 'image/png') },
  });
}

async function createSimpleAsset(api, kind, name, extra = {}) {
  const response = await api('POST', '/assets', { json: { kind, name, ...extra } });
  assert.equal(response.status, 201, response.text);
  return response.data.asset;
}

/* ── projects ────────────────────────────────────────────────────────── */

test('projects: create defaults, field validation, overview and state shapes', async () => {
  await withApiApp(async ({ api, workspace }) => {
    const overview = await api('GET', '/overview');
    assert.equal(overview.status, 200);
    assert.equal(overview.data.version, '1.0.0');
    assert.ok(overview.data.workspace.includes('avs-host-test-'));
    assert.ok(!overview.data.workspace.includes('\\'), 'workspace is displayed with forward slashes');
    assert.equal(overview.data.assetCount, 0);
    assert.deepEqual(overview.data.projects, []);

    const created = await api('POST', '/projects', { json: {} });
    assert.equal(created.status, 201, created.text);
    const project = created.data.project;
    assert.match(project.id, /^prj_/);
    assert.equal(project.title, '未命名项目');
    assert.equal(project.script, '');
    assert.equal(project.aspectRatio, '16:9');
    assert.equal(project.style, '');
    assert.equal(project.defaultDurationSec, 6);
    assert.deepEqual(project.shots, []);
    assert.equal(project.revision, 1);
    assert.ok(project.createdAt && project.updatedAt);

    const blankTitle = await api('POST', '/projects', { json: { title: '   ' } });
    assert.equal(blankTitle.data.project.title, '未命名项目');

    // Field validation → 400, no project created.
    const invalid = [
      { aspectRatio: '4:3' },
      { title: 'x'.repeat(121) },
      { defaultDurationSec: 31 },
      { defaultDurationSec: 0 },
      { defaultDurationSec: 6.5 },
      { script: 's'.repeat(30001) },
      { style: 's'.repeat(3001) },
      { title: 123 },
    ];
    for (const body of invalid) {
      const response = await api('POST', '/projects', { json: body });
      assert.equal(response.status, 400, `${JSON.stringify(body).slice(0, 80)} → ${response.text}`);
    }

    const second = await api('POST', '/projects', {
      json: { title: ' 长夜 ', script: '第一行\n\n  第二行', aspectRatio: '9:16', style: '冷色', defaultDurationSec: 8 },
    });
    assert.equal(second.status, 201);
    assert.equal(second.data.project.title, '长夜');
    assert.equal(second.data.project.aspectRatio, '9:16');
    assert.equal(second.data.project.defaultDurationSec, 8);

    const list = await api('GET', '/overview');
    assert.equal(list.data.projects.length, 3);
    const summary = list.data.projects.find((entry) => entry.id === second.data.project.id);
    assert.deepEqual(
      { title: summary.title, scriptPreview: summary.scriptPreview, shotCount: summary.shotCount, generatedCount: summary.generatedCount, aspectRatio: summary.aspectRatio },
      { title: '长夜', scriptPreview: '第一行 第二行', shotCount: 0, generatedCount: 0, aspectRatio: '9:16' },
    );

    const state = await api('GET', `/projects/${second.data.project.id}`);
    assert.equal(state.status, 200);
    assert.deepEqual(Object.keys(state.data).sort(), ['assets', 'backup', 'currentFingerprints', 'generations', 'jobs', 'project']);
    assert.deepEqual(state.data.assets, []);
    assert.deepEqual(state.data.generations, {});
    assert.deepEqual(state.data.jobs, []);
    assert.equal(state.data.backup, null);
    assert.deepEqual(state.data.currentFingerprints, {});

    const status = await api('GET', `/projects/${second.data.project.id}/status`);
    assert.equal(status.status, 200);
    assert.deepEqual(Object.keys(status.data).sort(), ['backup', 'currentFingerprints', 'generations', 'jobs', 'projectRevision']);
    assert.equal(status.data.projectRevision, 1);
    assert.equal(status.data.backup, null);

    // IDs and missing resources.
    assert.equal((await api('GET', '/projects/prj_missing')).status, 404);
    assert.equal((await api('GET', '/projects/not-an-id')).status, 400);
    assert.equal((await api('GET', '/projects/prj_bad%20id')).status, 400);
    assert.equal((await api('DELETE', '/projects/prj_missing')).status, 404);
  });
});

test('projects: PATCH revision checks, response shape, and fields', async () => {
  await withApiApp(async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [], { title: '初始', script: '剧本', style: '风格' });
    const state = await api('GET', `/projects/${pid}`);
    const rev = state.data.project.revision;
    assert.equal(rev, 2);

    // baseRevision is required and must match.
    const missing = await api('PATCH', `/projects/${pid}`, { json: { title: 'x' } });
    assert.equal(missing.status, 400, missing.text);
    assert.ok(missing.data.error.message.includes('baseRevision'));
    const wrongType = await api('PATCH', `/projects/${pid}`, { json: { title: 'x', baseRevision: '2' } });
    assert.equal(wrongType.status, 400);

    const conflict = await api('PATCH', `/projects/${pid}`, { json: { title: 'x', baseRevision: 1 } });
    assert.equal(conflict.status, 409, conflict.text);
    assert.equal(conflict.data.error.code, 'revision-conflict');
    assert.equal(conflict.data.error.details.currentRevision, 2);
    assert.equal(conflict.data.error.details.current.id, pid);
    assert.equal(conflict.data.error.details.current.title, '初始');

    const patched = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: 2, title: '新标题', script: '新剧本', aspectRatio: '1:1', style: '新风格', defaultDurationSec: 9 },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.deepEqual(Object.keys(patched.data).sort(), ['generations', 'jobs', 'project']);
    assert.deepEqual(patched.data.generations, {});
    assert.deepEqual(patched.data.jobs, []);
    assert.equal(patched.data.project.revision, 3);
    assert.equal(patched.data.project.title, '新标题');
    assert.equal(patched.data.project.script, '新剧本');
    assert.equal(patched.data.project.aspectRatio, '1:1');
    assert.equal(patched.data.project.style, '新风格');
    assert.equal(patched.data.project.defaultDurationSec, 9);

    // Invalid field → 400 and revision unchanged.
    const bad = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 3, aspectRatio: '2:1' } });
    assert.equal(bad.status, 400);
    const after = await api('GET', `/projects/${pid}`);
    assert.equal(after.data.project.revision, 3);
    assert.equal(after.data.project.aspectRatio, '1:1');

    // Unknown fields are ignored.
    const ignored = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 3, notAField: 'x' } });
    assert.equal(ignored.status, 200, ignored.text);
    assert.equal(ignored.data.project.id, pid);
    assert.equal(ignored.data.project.notAField, undefined);
    assert.equal(ignored.data.project.revision, 4);
  });
});

test('projects: shot validation, normalization, IDs and timestamps', async () => {
  await withApiApp(async ({ api, workspace }) => {
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 2 });
    const prop = await createSimpleAsset(api, 'prop', '旧信');
    const scene = await createSimpleAsset(api, 'scene', '雨夜天台');
    const styleAsset = await createSimpleAsset(api, 'style', '霓虹风格');
    const other = await createSimpleAsset(api, 'other', '透明雨伞');
    const audioRes = await uploadMedia(api, char.id, { mediaKind: 'audio', filename: 'voice.mp3', bytes: F.validMp3(), role: '参考音频', contentType: 'audio/mpeg' });
    assert.equal(audioRes.status, 201, audioRes.text);
    const audioId = audioRes.data.media.id;

    const { pid, project: initialProject } = await createProjectWithShots(api, [], { defaultDurationSec: 7 });
    assert.equal(initialProject.revision, 2);
    const clientShotId = `sht_${randomUUID()}`;
    const dialogueId = `dlg_${randomUUID()}`;
    const validShot = {
      id: clientShotId,
      title: '雨夜撕信',
      description: '林夏剪短头发，穿红色雨衣，把信撕碎。',
      camera: '中景',
      plannedDurationSec: 6,
      sceneId: scene.id,
      characterIds: [char.id],
      propIds: [prop.id],
      extraAssetIds: [styleAsset.id, other.id],
      dialogue: [{ id: dialogueId, speakerId: char.id, text: '都结束了。', delivery: '低声' }],
      generationMode: 'direct',
      referenceMediaIds: [charMedia[1].id, charMedia[0].id],
      unknownField: 'stripped',
    };
    const first = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 2, shots: [validShot] } });
    assert.equal(first.status, 200, first.text);
    assert.equal(first.data.project.revision, 3);
    assert.equal(first.data.generations[clientShotId].length, 0);
    assert.deepEqual(first.data.jobs, []);
    const shot = first.data.project.shots[0];
    assert.equal(shot.id, clientShotId, 'client-generated shot IDs are accepted');
    assert.equal(shot.unknownField, undefined);
    assert.equal(shot.dialogue[0].id, dialogueId, 'client-generated dialogue IDs are accepted');
    assert.deepEqual(shot.characterIds, [char.id]);
    assert.deepEqual(shot.extraAssetIds, [styleAsset.id, other.id]);
    assert.deepEqual(shot.referenceMediaIds, [charMedia[1].id, charMedia[0].id], 'explicit reference order is preserved');
    assert.equal(shot.generationMode, 'direct');
    assert.equal(shot.plannedDurationSec, 6);
    assert.ok(shot.createdAt && shot.updatedAt);

    // A new shot without an ID gets a server-generated one; defaults fill in.
    const added = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: 3, shots: [shot, { title: '新镜', description: '新镜描述', characterIds: [], dialogue: [] }] },
    });
    assert.equal(added.status, 200, added.text);
    assert.equal(added.data.project.shots.length, 2);
    assert.match(added.data.project.shots[1].id, /^sht_/);
    assert.equal(added.data.project.shots[1].plannedDurationSec, 7, 'new shots default to the project default duration');
    assert.equal(added.data.project.shots[1].generationMode, 'keyframe');
    assert.equal(added.data.project.shots[1].sceneId, null);
    assert.equal(added.data.project.shots[1].referenceMediaIds, null);
    assert.equal(added.data.project.shots[0].createdAt, shot.createdAt, 'existing shot createdAt is preserved');
    assert.equal(added.data.project.shots[0].updatedAt, shot.updatedAt, 'unchanged shot updatedAt is preserved');

    // Editing one shot bumps its updatedAt while keeping createdAt; editing only the project title does not touch shots.
    await new Promise((resolve) => setTimeout(resolve, 8));
    const shot2 = added.data.project.shots[1];
    const edited = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: 4, shots: [shot, { ...shot2, description: '改过的描述' }] },
    });
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.data.project.shots[1].createdAt, shot2.createdAt);
    assert.notEqual(edited.data.project.shots[1].updatedAt, shot2.updatedAt);
    assert.equal(edited.data.project.shots[0].updatedAt, shot.updatedAt);
    const savedShot = edited.data.project.shots[1];

    await new Promise((resolve) => setTimeout(resolve, 8));
    const titleOnly = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 5, title: '只改标题' } });
    assert.equal(titleOnly.status, 200, titleOnly.text);
    assert.equal(titleOnly.data.project.shots[1].updatedAt, savedShot.updatedAt);
    assert.equal(titleOnly.data.project.shots[1].description, '改过的描述');

    // Unchanged full shots array keeps timestamps.
    const sameAgain = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 6, shots: titleOnly.data.project.shots } });
    assert.equal(sameAgain.status, 200, sameAgain.text);
    assert.equal(sameAgain.data.project.shots[1].updatedAt, savedShot.updatedAt);
    assert.equal(sameAgain.data.project.shots[0].updatedAt, shot.updatedAt);

    // Persisted project.json and revision.
    const stored = await readWorkspaceJson(workspace, `projects/${pid}/project.json`);
    assert.equal(stored.revision, 7);
    assert.equal(stored.shots.length, 2);
    assert.equal(stored.shots[1].description, '改过的描述');

    // Validation failures: each returns 400 with a field hint and changes nothing.
    const rev = 7;
    const baseShot = { ...validShot, id: `sht_${randomUUID()}`, dialogue: [{ id: `dlg_${randomUUID()}`, speakerId: char.id, text: '台词', delivery: '' }], referenceMediaIds: [] };
    const cases = [
      ['unknown character asset', { ...baseShot, characterIds: ['ast_missing'] }],
      ['wrong-kind character asset', { ...baseShot, characterIds: [prop.id], dialogue: [] }],
      ['duplicate characterIds', { ...baseShot, characterIds: [char.id, char.id] }],
      ['speaker not in shot characters', { ...baseShot, characterIds: [char.id], dialogue: [{ id: `dlg_${randomUUID()}`, speakerId: other.id, text: 'x', delivery: '' }] }],
      ['speaker not a character asset', { ...baseShot, characterIds: [char.id], dialogue: [{ id: `dlg_${randomUUID()}`, speakerId: prop.id, text: 'x', delivery: '' }] }],
      ['unknown scene asset', { ...baseShot, sceneId: 'ast_missing', dialogue: [] }],
      ['wrong-kind scene asset', { ...baseShot, sceneId: char.id, dialogue: [] }],
      ['unknown prop asset', { ...baseShot, propIds: ['ast_missing'], dialogue: [] }],
      ['wrong-kind prop asset', { ...baseShot, propIds: [char.id], dialogue: [] }],
      ['wrong-kind extra asset', { ...baseShot, extraAssetIds: [char.id], dialogue: [] }],
      ['unknown reference media', { ...baseShot, characterIds: [char.id], referenceMediaIds: ['med_missing'], dialogue: [] }],
      ['non-image reference media', { ...baseShot, characterIds: [char.id], referenceMediaIds: [audioId], dialogue: [] }],
      ['duplicate shot ids', 'DUPLICATE'],
      ['invalid shot id', { ...baseShot, id: 'sht_bad id' }],
      ['bad generation mode', { ...baseShot, generationMode: 'auto', dialogue: [] }],
      ['duration too long', { ...baseShot, plannedDurationSec: 31, dialogue: [] }],
      ['duration not integer', { ...baseShot, plannedDurationSec: 6.5, dialogue: [] }],
      ['description too long', { ...baseShot, description: 'd'.repeat(4001), dialogue: [] }],
      ['title too long', { ...baseShot, title: 't'.repeat(121), dialogue: [] }],
      ['camera too long', { ...baseShot, camera: 'c'.repeat(501), dialogue: [] }],
      ['too many dialogue lines', { ...baseShot, characterIds: [char.id], dialogue: Array.from({ length: 21 }, (_, i) => ({ id: `dlg_${i}`, speakerId: null, text: 'x', delivery: '' })) }],
      ['dialogue text too long', { ...baseShot, dialogue: [{ id: `dlg_${randomUUID()}`, speakerId: null, text: 'x'.repeat(1001), delivery: '' }] }],
      ['dialogue delivery too long', { ...baseShot, dialogue: [{ id: `dlg_${randomUUID()}`, speakerId: null, text: 'x', delivery: 'd'.repeat(201) }] }],
      ['characterIds not an array', { ...baseShot, characterIds: char.id, dialogue: [] }],
      ['referenceMediaIds not array/null', { ...baseShot, characterIds: [char.id], referenceMediaIds: 'med_x', dialogue: [] }],
      ['scenes not validated as assets', { ...baseShot, sceneId: 5, dialogue: [] }],
    ];
    for (const [label, shotValue] of cases) {
      const shots = label === 'duplicate shot ids' ? [baseShot, { ...baseShot }] : [shotValue];
      // eslint-disable-next-line no-await-in-loop
      const response = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots } });
      assert.equal(response.status, 400, `${label} should be 400, got ${response.status}: ${response.text}`);
      assert.ok(response.data.error.message, `${label} has a message`);
      assert.equal(response.data.error.code, 'bad-request');
    }
    const unchanged = await api('GET', `/projects/${pid}`);
    assert.equal(unchanged.data.project.revision, rev);
    assert.equal(unchanged.data.project.shots.length, 2);
    assert.equal(unchanged.data.project.shots[1].description, '改过的描述');

    // Archived assets may still be bound; explicit referenceMediaIds survives.
    const archived = await api('PATCH', `/assets/${char.id}`, { json: { status: 'archived' } });
    assert.equal(archived.status, 200, archived.text);
    const archivedShot = { ...baseShot, characterIds: [char.id], referenceMediaIds: [charMedia[0].id], dialogue: [] };
    const bindArchived = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [archivedShot] } });
    assert.equal(bindArchived.status, 200, bindArchived.text);
    assert.deepEqual(bindArchived.data.project.shots[0].characterIds, [char.id]);
    assert.equal(bindArchived.data.project.revision, 8);

    // sceneId '' normalizes to null.
    const cleared = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 8, shots: [{ ...baseShot, sceneId: '', dialogue: [], characterIds: [char.id], referenceMediaIds: [] }] } });
    assert.equal(cleared.status, 200, cleared.text);
    assert.equal(cleared.data.project.shots[0].sceneId, null);
  });
});

/* ── assets ──────────────────────────────────────────────────────────── */

test('assets: create defaults, facet merge, validation, PATCH/conflict/kind/archive/delete', async () => {
  await withApiApp(async ({ api }) => {
    const created = await api('POST', '/assets', {
      json: { kind: 'character', name: ' 林夏 ', aliases: ['夏夏', ' 夏夏 ', '  '], description: '短发', tags: ['主角', '主角'], summary: '一句话' },
    });
    assert.equal(created.status, 201, created.text);
    const char = created.data.asset;
    assert.match(char.id, /^ast_/);
    assert.equal(char.name, '林夏');
    assert.equal(char.kind, 'character');
    assert.deepEqual(char.aliases, ['夏夏']);
    assert.deepEqual(char.tags, ['主角']);
    assert.equal(char.status, 'ready');
    assert.equal(char.revision, 1);
    assert.deepEqual(char.media, []);
    assert.deepEqual(char.usage, []);
    assert.deepEqual(char.facets, DEFAULT_FACETS.character.map((facet) => ({ ...facet })));

    // Custom facets keep order and defaults are appended only for missing keys.
    const custom = await api('POST', '/assets', {
      json: {
        kind: 'scene',
        name: '雨夜天台',
        status: 'draft',
        facets: [
          { key: 'environment', label: '环境', value: '潮湿天台' },
          { key: 'custom', value: '自定义值' },
        ],
      },
    });
    assert.equal(custom.status, 201, custom.text);
    assert.equal(custom.data.asset.status, 'draft');
    assert.deepEqual(custom.data.asset.facets.map((facet) => facet.key), ['environment', 'custom', 'time', 'lighting', 'atmosphere', 'composition']);
    assert.equal(custom.data.asset.facets[0].value, '潮湿天台');
    assert.equal(custom.data.asset.facets[1].label, 'custom', 'missing label falls back to the key');

    // 'other' kind has no default facets.
    const other = await api('POST', '/assets', { json: { kind: 'other', name: '自由资产' } });
    assert.deepEqual(other.data.asset.facets, []);

    // Validation → 400.
    const invalid = [
      { kind: 'monster', name: 'x' },
      { kind: 'character', name: '' },
      { kind: 'character', name: '   ' },
      { kind: 'character', name: 'x'.repeat(121) },
      { kind: 'character', name: 'x', status: 'published' },
      { kind: 'character', name: 'x', aliases: 'not-array' },
      { kind: 'character', name: 'x', aliases: Array.from({ length: 51 }, (_, i) => `a${i}`) },
      { kind: 'character', name: 'x', tags: 'not-array' },
      { kind: 'character', name: 'x', facets: 'not-array' },
      { kind: 'character', name: 'x', facets: Array.from({ length: 31 }, (_, i) => ({ key: `k${i}`, value: '' })) },
      { kind: 'character', name: 'x', facets: [{ key: '', value: 'v' }] },
      { kind: 'character', name: 'x', facets: [{ key: 'k', value: 'v'.repeat(2001) }] },
      { kind: 'character', name: 'x', facets: [{ key: 'k', value: '' }, { key: 'k', value: 'dup' }] },
      { kind: 'character', name: 'x', description: 'd'.repeat(10001) },
    ];
    for (const body of invalid) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api('POST', '/assets', { json: body });
      assert.equal(response.status, 400, `${JSON.stringify(body).slice(0, 70)} → ${response.text}`);
    }

    // PATCH revision & field updates.
    const patched = await api('PATCH', `/assets/${char.id}`, {
      json: { baseRevision: 1, name: '林夏（改）', aliases: ['夏夏', 'Lin Xia'], status: 'archived', facets: [{ key: 'appearance', label: '外貌', value: '短发' }], tags: [] },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.equal(patched.data.asset.revision, 2);
    assert.equal(patched.data.asset.name, '林夏（改）');
    assert.equal(patched.data.asset.status, 'archived');
    assert.deepEqual(patched.data.asset.facets, [{ key: 'appearance', label: '外貌', value: '短发' }]);
    assert.deepEqual(patched.data.asset.aliases, ['夏夏', 'Lin Xia']);

    const kindChange = await api('PATCH', `/assets/${char.id}`, { json: { kind: 'scene' } });
    assert.equal(kindChange.status, 400, kindChange.text);
    assert.ok(kindChange.data.error.message.includes('kind'));
    const sameKind = await api('PATCH', `/assets/${char.id}`, { json: { kind: 'character', baseRevision: 2 } });
    assert.equal(sameKind.status, 200, sameKind.text);
    assert.equal(sameKind.data.asset.revision, 3);

    const stale = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: 1, name: 'x' } });
    assert.equal(stale.status, 409, stale.text);
    assert.equal(stale.data.error.code, 'revision-conflict');
    assert.equal(stale.data.error.details.currentRevision, 3);
    assert.equal(stale.data.error.details.current.id, char.id);

    const badStatus = await api('PATCH', `/assets/${char.id}`, { json: { status: 'deleted' } });
    assert.equal(badStatus.status, 400);
    const unarchive = await api('PATCH', `/assets/${char.id}`, { json: { status: 'ready' } });
    assert.equal(unarchive.data.asset.status, 'ready');
    assert.equal(unarchive.data.asset.revision, 4);

    const list = await api('GET', '/assets');
    assert.equal(list.status, 200);
    assert.ok(list.data.assets.some((asset) => asset.id === char.id));
    assert.ok(list.data.assets.every((asset) => Array.isArray(asset.usage) && 'url' in (asset.media[0] || { url: '' })));

    const got = await api('GET', `/assets/${char.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.data.asset.id, char.id);
    assert.equal((await api('GET', '/assets/ast_missing')).status, 404);
    assert.equal((await api('GET', '/assets/bad-id')).status, 400);

    // Unreferenced asset can be deleted; media directory is removed.
    const temp = await createSimpleAsset(api, 'prop', '临时道具');
    const deleted = await api('DELETE', `/assets/${temp.id}`);
    assert.equal(deleted.status, 200, deleted.text);
    assert.deepEqual(deleted.data, { deleted: true });
    assert.equal((await api('GET', `/assets/${temp.id}`)).status, 404);
  });
});

test('assets: media bytes, Range serving, and file lifecycle', async () => {
  await withApiApp(async ({ api, baseUrl, workspace }) => {
    const asset = await createSimpleAsset(api, 'character', '林夏');
    const png = F.validPng(64, 36);
    const upload1 = await uploadMedia(api, asset.id, { filename: 'linxia.png', bytes: png, role: '定妆照' });
    assert.equal(upload1.status, 201, upload1.text);
    const media1 = upload1.data.media;
    assert.match(media1.id, /^med_/);
    assert.equal(media1.kind, 'image');
    assert.equal(media1.role, '定妆照');
    assert.equal(media1.originalName, 'linxia.png');
    assert.equal(media1.file, `${media1.id}.png`);
    assert.equal(media1.mime, 'image/png');
    assert.equal(media1.bytes, png.length);
    assert.equal(media1.primary, true, 'first image becomes primary automatically');
    assert.equal(media1.url, `/ai-video-api/media/asset/${asset.id}/${media1.id}`);
    assert.equal(upload1.data.asset.revision, 2);
    assert.equal(upload1.data.asset.media.length, 1);
    const path1 = media1.url;

    const full = await rawRequest(baseUrl, 'GET', path1, { raw: true });
    assert.equal(full.status, 200);
    assert.equal(full.headers['content-type'], 'image/png');
    assert.equal(full.headers['accept-ranges'], 'bytes');
    assert.equal(full.headers['cache-control'], 'private, max-age=3600');
    assert.equal(Number(full.headers['content-length']), png.length);
    assert.deepEqual(full.body, png);

    const range = await rawRequest(baseUrl, 'GET', path1, { raw: true, headers: { range: 'bytes=0-3' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers['content-range'], `bytes 0-3/${png.length}`);
    assert.equal(Number(range.headers['content-length']), 4);
    assert.deepEqual(range.body, png.subarray(0, 4));

    const suffix = await rawRequest(baseUrl, 'GET', path1, { raw: true, headers: { range: 'bytes=-4' } });
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers['content-range'], `bytes ${png.length - 4}-${png.length - 1}/${png.length}`);
    assert.deepEqual(suffix.body, png.subarray(png.length - 4));

    const openEnded = await rawRequest(baseUrl, 'GET', path1, { raw: true, headers: { range: 'bytes=4-' } });
    assert.equal(openEnded.status, 206);
    assert.equal(openEnded.body.length, png.length - 4);

    const invalidRange = await rawRequest(baseUrl, 'GET', path1, { raw: true, headers: { range: 'bytes=99999-' } });
    assert.equal(invalidRange.status, 416);
    assert.equal(invalidRange.headers['content-range'], `bytes */${png.length}`);

    const head = await rawRequest(baseUrl, 'HEAD', path1, { raw: true });
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers['content-length']), png.length);
    assert.equal(head.body.length, 0);

    // Second image without primary → not primary; primary=1 switches; audio primary is per-kind.
    const upload2 = await uploadMedia(api, asset.id, { filename: 'second.jpg', bytes: png, role: '表情', primary: false });
    // Signature is PNG but extension jpg → mismatch.
    assert.equal(upload2.status, 400, upload2.text);
    assert.equal(upload2.data.error.code, 'media-signature-mismatch');
    const upload2b = await uploadMedia(api, asset.id, { filename: 'second.png', bytes: F.validPng(32, 18), role: '表情' });
    assert.equal(upload2b.status, 201, upload2b.text);
    assert.equal(upload2b.data.media.primary, false);
    assert.equal(upload2b.data.asset.media.length, 2);
    assert.equal(upload2b.data.asset.media[0].primary, true);

    const audio1 = await uploadMedia(api, asset.id, { mediaKind: 'audio', filename: 'voice.mp3', bytes: F.validMp3(), role: '参考音频', contentType: 'audio/mpeg' });
    assert.equal(audio1.status, 201, audio1.text);
    assert.equal(audio1.data.media.primary, true, 'audio has its own primary flag');
    const audio2 = await uploadMedia(api, asset.id, { mediaKind: 'audio', filename: 'voice2.m4a', bytes: F.validM4a(), role: '环境声', contentType: 'audio/mp4' });
    assert.equal(audio2.status, 201, audio2.text);
    assert.equal(audio2.data.media.primary, false);
    assert.equal(audio2.data.media.mime, 'audio/mp4');

    // Audio Range support (so players can seek).
    const audioRange = await rawRequest(baseUrl, 'GET', audio1.data.media.url, { raw: true, headers: { range: 'bytes=0-2' } });
    assert.equal(audioRange.status, 206);
    assert.deepEqual(audioRange.body, F.validMp3().subarray(0, 3));

    // primary=1 on the second image clears the old primary.
    const upload3 = await uploadMedia(api, asset.id, { filename: 'third.png', bytes: F.validPng(10, 10), role: '主参考', primary: true });
    assert.equal(upload3.status, 201, upload3.text);
    const media3 = upload3.data.media;
    assert.equal(media3.primary, true);
    const primaries = upload3.data.asset.media.filter((item) => item.kind === 'image' && item.primary === true);
    assert.equal(primaries.length, 1);
    assert.equal(primaries[0].id, media3.id);

    // PATCH media: role/caption/primary; baseRevision conflict.
    const assetNow = upload3.data.asset;
    const patched = await api('PATCH', `/assets/${asset.id}/media/${media1.id}`, {
      json: { baseRevision: assetNow.revision, role: '定妆照（主）', caption: '更新说明', primary: true },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.equal(patched.data.asset.revision, assetNow.revision + 1);
    const m1 = patched.data.asset.media.find((item) => item.id === media1.id);
    assert.equal(m1.role, '定妆照（主）');
    assert.equal(m1.caption, '更新说明');
    assert.equal(m1.primary, true);
    assert.equal(patched.data.asset.media.filter((item) => item.kind === 'image' && item.primary).length, 1);

    const stale = await api('PATCH', `/assets/${asset.id}/media/${media1.id}`, { json: { baseRevision: assetNow.revision, role: 'x' } });
    assert.equal(stale.status, 409, stale.text);
    assert.equal(stale.data.error.code, 'revision-conflict');

    const unprimary = await api('PATCH', `/assets/${asset.id}/media/${media1.id}`, { json: { primary: false } });
    assert.equal(unprimary.status, 200, unprimary.text);
    assert.equal(unprimary.data.asset.media.filter((item) => item.kind === 'image' && item.primary).length, 0, 'primary=false may leave no primary');
    assert.equal((await api('PATCH', `/assets/${asset.id}/media/med_missing`, { json: { role: 'x' } })).status, 404);
    assert.equal((await api('PATCH', `/assets/${asset.id}/media/bad-id`, { json: { role: 'x' } })).status, 400);

    // DELETE primary media → next same-kind becomes primary; file is removed.
    const delAudioPrimary = await api('DELETE', `/assets/${asset.id}/media/${audio1.data.media.id}`);
    assert.equal(delAudioPrimary.status, 200, delAudioPrimary.text);
    const remainingAudio = delAudioPrimary.data.asset.media.filter((item) => item.kind === 'audio');
    assert.equal(remainingAudio.length, 1);
    assert.equal(remainingAudio[0].primary, true);
    assert.equal((await rawRequest(baseUrl, 'GET', audio1.data.media.url, { raw: true })).status, 404);

    // Make media1 primary again then delete it: the next remaining image becomes primary.
    const media2b = upload2b.data.media;
    await api('PATCH', `/assets/${asset.id}/media/${media1.id}`, { json: { primary: true } });
    const delImgPrimary = await api('DELETE', `/assets/${asset.id}/media/${media1.id}`);
    assert.equal(delImgPrimary.status, 200, delImgPrimary.text);
    const remainingImages = delImgPrimary.data.asset.media.filter((item) => item.kind === 'image');
    assert.equal(remainingImages.length, 2);
    assert.equal(remainingImages.filter((item) => item.primary).length, 1);
    assert.equal(remainingImages.find((item) => item.primary).id, media2b.id, 'the next remaining same-kind media becomes primary');

    // Unknown media / asset.
    assert.equal((await api('DELETE', `/assets/${asset.id}/media/med_missing`)).status, 404);
    assert.equal((await api('DELETE', `/assets/ast_missing/media/med_x`)).status, 404);
    assert.equal((await api('GET', `/media/asset/${asset.id}/med_missing`)).status, 404);
    assert.equal((await api('GET', `/media/asset/ast_missing/med_x`)).status, 404);
    assert.equal((await api('GET', `/media/asset/${asset.id}/bad-id`)).status, 400);

    // A media record whose file vanished from disk is a 404, not a server error.
    const { promises: fs } = await import('node:fs');
    await fs.unlink(`${workspace}/library/assets/${asset.id}/media/${audio2.data.media.file}`);
    const vanished = await rawRequest(baseUrl, 'GET', audio2.data.media.url, { raw: true });
    assert.equal(vanished.status, 404);
  });
});

test('assets: invalid uploads are rejected without touching the asset or disk', async () => {
  await withApiApp(async ({ api, workspace }) => {
    const asset = await createSimpleAsset(api, 'character', '林夏');
    const before = await api('GET', `/assets/${asset.id}`);
    const cases = [
      ['text bytes as png', { mediaKind: 'image', filename: 'fake.png', bytes: Buffer.from('not an image at all') }, 400],
      ['mp3 bytes as png', { mediaKind: 'image', filename: 'fake.png', bytes: F.validMp3() }, 400],
      ['png bytes as gif', { mediaKind: 'image', filename: 'fake.gif', bytes: F.validPng(8, 8) }, 400],
      ['unsupported image ext', { mediaKind: 'image', filename: 'a.bmp', bytes: F.validPng(8, 8) }, 400],
      ['unsupported audio ext', { mediaKind: 'audio', filename: 'a.flac', bytes: F.validMp3() }, 400],
      ['mp3 bytes as wav', { mediaKind: 'audio', filename: 'a.wav', bytes: F.validMp3() }, 400],
      ['wav bytes as m4a', { mediaKind: 'audio', filename: 'a.m4a', bytes: F.validWav() }, 400],
      ['empty file', { mediaKind: 'image', filename: 'a.png', bytes: Buffer.alloc(0) }, 400],
      ['missing filename', { mediaKind: 'image', filename: '', bytes: F.validPng(8, 8) }, 400],
      ['invalid mediaKind', { mediaKind: 'video', filename: 'a.mp4', bytes: F.validMp4() }, 400],
    ];
    for (const [label, options, expected] of cases) {
      // eslint-disable-next-line no-await-in-loop
      const response = await uploadMedia(api, asset.id, options);
      assert.equal(response.status, expected, `${label}: ${response.text}`);
    }
    // Missing mediaKind query entirely.
    const noKind = await api('POST', `/assets/${asset.id}/media?filename=a.png`, { body: F.validPng(8, 8), headers: { 'content-type': 'image/png' } });
    assert.equal(noKind.status, 400);
    // Unknown asset.
    const ghost = await uploadMedia(api, 'ast_missing', { filename: 'a.png', bytes: F.validPng(8, 8) });
    assert.equal(ghost.status, 404);

    const after = await api('GET', `/assets/${asset.id}`);
    assert.equal(after.data.asset.revision, before.data.asset.revision);
    assert.equal(after.data.asset.media.length, 0);
    const mediaDir = `${workspace}/library/assets/${asset.id}/media`;
    const { promises: fs } = await import('node:fs');
    const entries = await fs.readdir(mediaDir).catch(() => []);
    assert.deepEqual(entries, []);

    // Pure validator: accepted formats and size limits.
    assert.equal(validateMediaFile({ mediaKind: 'image', filename: 'a.png', buffer: F.validPng(8, 8) }).ext, 'png');
    assert.equal(validateMediaFile({ mediaKind: 'image', filename: 'a.JPEG', buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('jpg')]) }).mime, 'image/jpeg');
    assert.equal(validateMediaFile({ mediaKind: 'audio', filename: 'a.wav', buffer: F.validWav() }).mime, 'audio/wav');
    assert.equal(validateMediaFile({ mediaKind: 'audio', filename: 'a.m4a', buffer: F.validM4a() }).mime, 'audio/mp4');
    assert.equal(detectSignature(F.validPng(8, 8)), 'png');
    assert.equal(detectSignature(F.validWav()), 'wav');
    assert.equal(detectSignature(F.validM4a()), 'm4a');
    assert.equal(detectSignature(Buffer.from('nope')), '');
    assert.throws(
      () => validateMediaFile({ mediaKind: 'image', filename: 'big.png', buffer: Buffer.alloc(MEDIA_MAX_BYTES.image + 1) }),
      (error) => error.status === 400 && error.code === 'media-too-large',
    );
    assert.throws(
      () => validateMediaFile({ mediaKind: 'audio', filename: 'big.mp3', buffer: Buffer.alloc(MEDIA_MAX_BYTES.audio + 1) }),
      (error) => error.status === 400 && error.code === 'media-too-large',
    );
  });
});

test('assets: usage, reference protection, archive and cross-project references', async () => {
  await withApiApp(async ({ api, workspace }) => {
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const scene = await createSimpleAsset(api, 'scene', '雨夜天台');
    const prop = await createSimpleAsset(api, 'prop', '旧信');
    const { pid: pid1 } = await createProjectWithShots(api, [
      simpleShot({
        id: 'sht_p1',
        characterIds: [char.id],
        sceneId: scene.id,
        propIds: [prop.id],
        dialogue: [{ id: 'dlg_p1', speakerId: char.id, text: '台词', delivery: '' }],
        referenceMediaIds: [charMedia[0].id],
      }),
    ], { title: '项目一' });

    // Usage is computed across projects and shots; persisted asset JSON has no usage/url.
    const list = await api('GET', '/assets');
    const charView = list.data.assets.find((asset) => asset.id === char.id);
    assert.deepEqual(charView.usage, [{ projectId: pid1, projectTitle: '项目一', shotIds: ['sht_p1'] }]);
    assert.equal(charView.media[0].url, `/ai-video-api/media/asset/${char.id}/${charMedia[0].id}`);
    const stored = await readWorkspaceJson(workspace, `library/assets/${char.id}/asset.json`);
    assert.equal(stored.usage, undefined, 'usage is not persisted');
    assert.equal(stored.media[0].url, undefined, 'media url is not persisted');
    assert.equal(stored.media[0].file, charMedia[0].file);

    // Referenced asset cannot be deleted; 409 lists usage.
    const blocked = await api('DELETE', `/assets/${char.id}`);
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.data.error.code, 'asset-in-use');
    assert.deepEqual(blocked.data.error.details.usage, [{ projectId: pid1, projectTitle: '项目一', shotIds: ['sht_p1'] }]);
    assert.equal((await api('GET', `/assets/${char.id}`)).status, 200);

    // Archive is allowed and the shot may keep binding the archived asset.
    const archived = await api('PATCH', `/assets/${char.id}`, { json: { status: 'archived' } });
    assert.equal(archived.status, 200, archived.text);
    const project = (await api('GET', `/projects/${pid1}`)).data.project;
    const keep = await api('PATCH', `/projects/${pid1}`, { json: { baseRevision: project.revision, title: '项目一（改）' } });
    assert.equal(keep.status, 200, keep.text);
    assert.deepEqual(keep.data.project.shots[0].characterIds, [char.id]);
    const preview = await api('POST', `/projects/${pid1}/shots/sht_p1/prompt-preview`, { json: {} });
    assert.equal(preview.status, 200, preview.text);
    assert.equal(preview.data.validator.canGenerate, true, JSON.stringify(preview.data.validator.errors));
    assert.ok(preview.data.validator.warnings.some((warning) => warning.includes('已归档')));

    // Second project → two usage entries; deleting one project updates usage.
    const { pid: pid2 } = await createProjectWithShots(api, [simpleShot({ id: 'sht_p2', characterIds: [char.id] })], { title: '项目二' });
    const usage2 = (await api('GET', `/assets/${char.id}`)).data.asset.usage;
    assert.equal(usage2.length, 2);
    assert.deepEqual(usage2.map((entry) => entry.projectId).sort(), [pid1, pid2].sort());
    const stillBlocked = await api('DELETE', `/assets/${char.id}`);
    assert.equal(stillBlocked.status, 409);
    assert.equal(stillBlocked.data.error.details.usage.length, 2);

    // Project deletion keeps library assets; usage shrinks accordingly.
    const delProject = await api('DELETE', `/projects/${pid2}`);
    assert.equal(delProject.status, 200, delProject.text);
    assert.deepEqual(delProject.data, { deleted: true });
    assert.equal((await api('GET', `/projects/${pid2}`)).status, 404);
    assert.equal((await api('GET', '/assets')).data.assets.some((asset) => asset.id === char.id), true);
    const usageAfter = (await api('GET', `/assets/${char.id}`)).data.asset.usage;
    assert.equal(usageAfter.length, 1);
    assert.equal(usageAfter[0].projectId, pid1);

    // Remove all references from the remaining project → deletion succeeds.
    const current = (await api('GET', `/projects/${pid1}`)).data.project;
    const shot = current.shots[0];
    const cleared = await api('PATCH', `/projects/${pid1}`, {
      json: {
        baseRevision: current.revision,
        shots: [{ ...shot, characterIds: [], sceneId: null, propIds: [], dialogue: [], referenceMediaIds: null }],
      },
    });
    assert.equal(cleared.status, 200, cleared.text);
    assert.deepEqual((await api('GET', `/assets/${char.id}`)).data.asset.usage, []);
    const deleted = await api('DELETE', `/assets/${char.id}`);
    assert.equal(deleted.status, 200, deleted.text);
    assert.equal((await api('GET', `/assets/${char.id}`)).status, 404);
    // Media files of the deleted asset are removed too.
    const { promises: fs } = await import('node:fs');
    await assert.rejects(fs.stat(`${workspace}/library/assets/${char.id}`));
    // Scene/prop still exist with no usage.
    assert.deepEqual((await api('GET', `/assets/${scene.id}`)).data.asset.usage, []);
    assert.deepEqual((await api('GET', `/assets/${prop.id}`)).data.asset.usage, []);
  });
});

test('assets: deleting a media removes explicit referenceMediaIds everywhere and unblocks project saves', async () => {
  await withApiApp(async ({ api }) => {
    const { asset, media } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 3 });
    const [img1, img2, img3] = media;
    const charId = asset.id;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    // Project A: explicit references in two shots, plus an auto (null) and an explicitly-empty shot.
    const shotA1 = simpleShot({ id: 'sht_clean_1', characterIds: [charId], referenceMediaIds: [img1.id, img2.id] });
    const shotA2 = simpleShot({ id: 'sht_clean_2', characterIds: [charId], referenceMediaIds: [img1.id] });
    const shotA3 = simpleShot({ id: 'sht_clean_3', characterIds: [charId], referenceMediaIds: null });
    const shotA4 = simpleShot({ id: 'sht_clean_4', characterIds: [charId], referenceMediaIds: [] });
    const { pid: pidA, project: projectA } = await createProjectWithShots(api, [shotA1, shotA2, shotA3, shotA4], { title: '项目 A' });
    // Project B: references img2 only (not img1) → img1 deletion must not bump it.
    const shotB1 = simpleShot({ id: 'sht_clean_b1', characterIds: [charId], referenceMediaIds: [img2.id] });
    const { pid: pidB, project: projectB } = await createProjectWithShots(api, [shotB1], { title: '项目 B' });
    // Project C: unrelated project with no references to the asset at all.
    const { pid: pidC, project: projectC } = await createProjectWithShots(api, [simpleShot({ id: 'sht_clean_c1' })], { title: '项目 C' });
    // Project D: only auto (null) / explicitly-empty references → never touched by media cleanup.
    const { pid: pidD, project: projectD } = await createProjectWithShots(
      api,
      [
        simpleShot({ id: 'sht_clean_d1', characterIds: [charId], referenceMediaIds: null }),
        simpleShot({ id: 'sht_clean_d2', characterIds: [charId], referenceMediaIds: [] }),
      ],
      { title: '项目 D' },
    );

    const beforeA = (await api('GET', `/projects/${pidA}`)).data.project;
    const beforeB = (await api('GET', `/projects/${pidB}`)).data.project;
    const beforeC = (await api('GET', `/projects/${pidC}`)).data.project;
    const beforeD = (await api('GET', `/projects/${pidD}`)).data.project;
    const previewBefore = await api('POST', `/projects/${pidA}/shots/sht_clean_1/prompt-preview`, { json: {} });
    assert.equal(previewBefore.status, 200, previewBefore.text);
    assert.equal(previewBefore.data.validator.canGenerate, true, JSON.stringify(previewBefore.data.validator.errors));
    assert.deepEqual(previewBefore.data.compiled.references.map((ref) => ref.mediaId), [img1.id, img2.id]);
    const fingerprintBefore = previewBefore.data.compiled.inputFingerprint;

    await sleep(10);
    // Delete img1 (currently primary): shots with explicit referenceMediaIds=[img1,...] are cleaned.
    const deleted1 = await api('DELETE', `/assets/${charId}/media/${img1.id}`);
    assert.equal(deleted1.status, 200, deleted1.text);
    assert.ok(!deleted1.data.asset.media.some((item) => item.id === img1.id));
    assert.equal(deleted1.data.asset.media.find((item) => item.primary).id, img2.id, 'next image becomes primary');

    const afterA = (await api('GET', `/projects/${pidA}`)).data;
    assert.equal(afterA.project.revision, beforeA.revision + 1, 'project A revision bumps exactly once');
    assert.notEqual(afterA.project.updatedAt, beforeA.updatedAt);
    const shotsA = new Map(afterA.project.shots.map((shot) => [shot.id, shot]));
    assert.deepEqual(shotsA.get('sht_clean_1').referenceMediaIds, [img2.id]);
    assert.deepEqual(shotsA.get('sht_clean_2').referenceMediaIds, [], 'array becomes [] ("explicitly no reference")');
    assert.equal(shotsA.get('sht_clean_3').referenceMediaIds, null, 'null (auto primary) is left untouched');
    assert.deepEqual(shotsA.get('sht_clean_4').referenceMediaIds, []);
    // Only changed shots refresh updatedAt; untouched shots keep timestamps and all keep createdAt.
    const oldById = new Map(beforeA.shots.map((shot) => [shot.id, shot]));
    assert.notEqual(shotsA.get('sht_clean_1').updatedAt, oldById.get('sht_clean_1').updatedAt);
    assert.notEqual(shotsA.get('sht_clean_2').updatedAt, oldById.get('sht_clean_2').updatedAt);
    assert.equal(shotsA.get('sht_clean_1').createdAt, oldById.get('sht_clean_1').createdAt);
    assert.equal(shotsA.get('sht_clean_3').updatedAt, oldById.get('sht_clean_3').updatedAt);
    assert.equal(shotsA.get('sht_clean_4').updatedAt, oldById.get('sht_clean_4').updatedAt);

    // Projects that did not reference img1 keep their revision/timestamps.
    assert.equal((await api('GET', `/projects/${pidB}`)).data.project.revision, beforeB.revision);
    assert.equal((await api('GET', `/projects/${pidC}`)).data.project.revision, beforeC.revision);
    const afterD = (await api('GET', `/projects/${pidD}`)).data.project;
    assert.equal(afterD.revision, beforeD.revision, 'null/[] reference selections are untouched and do not bump revisions');
    assert.equal(afterD.shots.find((shot) => shot.id === 'sht_clean_d1').referenceMediaIds, null);
    assert.deepEqual(afterD.shots.find((shot) => shot.id === 'sht_clean_d2').referenceMediaIds, []);

    // The stale save now reports a normal revision conflict (client can reload/overwrite), not a validation 400.
    const staleSave = await api('PATCH', `/projects/${pidA}`, { json: { baseRevision: beforeA.revision, title: '旧基线' } });
    assert.equal(staleSave.status, 409, staleSave.text);
    assert.equal(staleSave.data.error.code, 'revision-conflict');
    assert.equal(staleSave.data.error.details.currentRevision, afterA.project.revision);
    // A save against the refreshed revision succeeds; full-shot saves no longer hit the strict reference validation.
    const titleSave = await api('PATCH', `/projects/${pidA}`, { json: { baseRevision: afterA.project.revision, title: '项目 A（保存已恢复）' } });
    assert.equal(titleSave.status, 200, titleSave.text);
    assert.equal(titleSave.data.project.revision, afterA.project.revision + 1);
    const shotsSave = await api('PATCH', `/projects/${pidA}`, { json: { baseRevision: titleSave.data.project.revision, shots: titleSave.data.project.shots } });
    assert.equal(shotsSave.status, 200, shotsSave.text);
    assert.equal(shotsSave.data.project.revision, titleSave.data.project.revision + 1);

    // Preview reflects the cleaned references and the changed fingerprint.
    const previewAfter = await api('POST', `/projects/${pidA}/shots/sht_clean_1/prompt-preview`, { json: {} });
    assert.equal(previewAfter.status, 200, previewAfter.text);
    assert.equal(previewAfter.data.validator.canGenerate, true, JSON.stringify(previewAfter.data.validator.errors));
    assert.deepEqual(previewAfter.data.compiled.references.map((ref) => ref.mediaId), [img2.id]);
    assert.notEqual(previewAfter.data.compiled.inputFingerprint, fingerprintBefore, 'fingerprint includes referenceMediaIds');
    const previewNoRefs = await api('POST', `/projects/${pidA}/shots/sht_clean_2/prompt-preview`, { json: {} });
    assert.equal(previewNoRefs.status, 200, previewNoRefs.text);
    assert.equal(previewNoRefs.data.compiled.references.length, 0);
    assert.ok(!previewNoRefs.data.compiled.prompts.image.includes('[参考图对应]'));

    // Deleting img2 cleans both projects that reference it.
    await sleep(10);
    const beforeA2 = (await api('GET', `/projects/${pidA}`)).data.project;
    const beforeB2 = (await api('GET', `/projects/${pidB}`)).data.project;
    const deleted2 = await api('DELETE', `/assets/${charId}/media/${img2.id}`);
    assert.equal(deleted2.status, 200, deleted2.text);
    const afterA2 = (await api('GET', `/projects/${pidA}`)).data.project;
    const afterB2 = (await api('GET', `/projects/${pidB}`)).data.project;
    assert.equal(afterA2.revision, beforeA2.revision + 1);
    assert.deepEqual(afterA2.shots.find((shot) => shot.id === 'sht_clean_1').referenceMediaIds, []);
    assert.equal(afterB2.revision, beforeB2.revision + 1, 'project B is cleaned when its referenced media is deleted');
    assert.deepEqual(afterB2.shots.find((shot) => shot.id === 'sht_clean_b1').referenceMediaIds, []);
    assert.deepEqual((await api('GET', `/projects/${pidC}`)).data.project.revision, beforeC.revision, 'unrelated project untouched');
    assert.equal((await api('GET', `/projects/${pidD}`)).data.project.revision, beforeD.revision, 'null/[] project still untouched after another media delete');
    const saveA2 = await api('PATCH', `/projects/${pidA}`, { json: { baseRevision: afterA2.revision, title: '项目 A（二次保存）' } });
    assert.equal(saveA2.status, 200, saveA2.text);
    const saveB2 = await api('PATCH', `/projects/${pidB}`, { json: { baseRevision: afterB2.revision, shots: afterB2.shots } });
    assert.equal(saveB2.status, 200, saveB2.text);

    // Deleting a media nobody references leaves all project revisions untouched.
    await sleep(10);
    const revA = (await api('GET', `/projects/${pidA}`)).data.project.revision;
    const revB = (await api('GET', `/projects/${pidB}`)).data.project.revision;
    const revC = (await api('GET', `/projects/${pidC}`)).data.project.revision;
    const revD = (await api('GET', `/projects/${pidD}`)).data.project.revision;
    const deleted3 = await api('DELETE', `/assets/${charId}/media/${img3.id}`);
    assert.equal(deleted3.status, 200, deleted3.text);
    assert.equal(deleted3.data.asset.media.length, 0);
    assert.equal((await api('GET', `/projects/${pidA}`)).data.project.revision, revA, 'unreferenced media deletion does not bump revisions');
    assert.equal((await api('GET', `/projects/${pidB}`)).data.project.revision, revB);
    assert.equal((await api('GET', `/projects/${pidC}`)).data.project.revision, revC);
    assert.equal((await api('GET', `/projects/${pidD}`)).data.project.revision, revD);

    // Missing media → 404 and no project is touched.
    const missing = await api('DELETE', `/assets/${charId}/media/med_missing`);
    assert.equal(missing.status, 404);
    assert.equal((await api('GET', `/projects/${pidA}`)).data.project.revision, revA);
  });
});

/* ── engine ──────────────────────────────────────────────────────────── */

function expectedDefaultCapabilities() {
  return {
    image: { referenceImages: true, areas: ['1K', '2K', '4K'] },
    video: {
      referenceImages: true,
      firstFrame: true,
      nativeAudio: true,
      minDuration: 4,
      maxDuration: 15,
      allowedDurations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
      resolutions: ['768P', '2K'],
    },
    aspectRatios: ['16:9', '9:16', '1:1'],
  };
}

test('engine: defaults, LLM catalog, default/effective selection, and masked credential', async () => {
  await withApiApp(async ({ api }) => {
    const response = await api('GET', '/engine');
    assert.equal(response.status, 200, response.text);
    const engine = response.data;
    assert.equal(engine.version, '1.0.0');
    assert.ok(engine.workspace.includes('avs-host-test-'));
    assert.deepEqual(engine.settings, { schemaVersion: 1, model: { provider: '', model: '' }, engine: { ...DEFAULT_ENGINE } });
    assert.deepEqual(engine.credential, { ref: 'MINIMAX_API_KEY', configured: true, source: 'file', writable: true, masked: 'sk-***' });
    assert.deepEqual(engine.llm.providers.map((provider) => provider.id), ['deepseek-official', 'other-provider']);
    assert.ok(engine.llm.models.some((model) => model.provider === 'deepseek-official' && model.id === 'deepseek-v4' && model.name === 'DeepSeek V4'));
    assert.ok(engine.llm.models.some((model) => model.provider === 'other-provider' && model.id === 'other-1'));
    assert.deepEqual(engine.llm.defaultSelection, { provider: 'deepseek-official', model: 'deepseek-v4' });
    assert.deepEqual(engine.llm.effective, { provider: 'deepseek-official', model: 'deepseek-v4' });
    assert.deepEqual(engine.capabilities, expectedDefaultCapabilities());
    assert.ok(!response.text.includes(CRED_KEY), 'full API key must never be returned');

    // Setting a model overrides the default for effective.
    const set = await api('PATCH', '/engine', { json: { model: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } } });
    assert.equal(set.status, 200, set.text);
    assert.deepEqual(set.data.settings.model, { provider: 'deepseek-official', model: 'deepseek-v4-pro' });
    assert.deepEqual(set.data.llm.defaultSelection, { provider: 'deepseek-official', model: 'deepseek-v4' });
    assert.deepEqual(set.data.llm.effective, { provider: 'deepseek-official', model: 'deepseek-v4-pro' });
    assert.ok(!set.text.includes(CRED_KEY));

    // Invalid selections are rejected without changing settings.
    const invalid = [
      { model: { provider: 'ghost', model: 'x' } },
      { model: { provider: 'deepseek-official', model: 'ghost-model' } },
      { model: { provider: 'deepseek-official', model: '' } },
      { model: { provider: '', model: 'deepseek-v4' } },
      { model: 'deepseek-v4' },
      { model: { provider: 5, model: 'x' } },
    ];
    for (const body of invalid) {
      // eslint-disable-next-line no-await-in-loop
      const bad = await api('PATCH', '/engine', { json: body });
      assert.equal(bad.status, 400, `${JSON.stringify(body)} → ${bad.text}`);
    }
    assert.deepEqual((await api('GET', '/engine')).data.settings.model, { provider: 'deepseek-official', model: 'deepseek-v4-pro' });

    // Clearing both fields falls back to the DSH default.
    const cleared = await api('PATCH', '/engine', { json: { model: { provider: '', model: '' } } });
    assert.equal(cleared.status, 200, cleared.text);
    assert.deepEqual(cleared.data.settings.model, { provider: '', model: '' });
    assert.deepEqual(cleared.data.llm.effective, { provider: 'deepseek-official', model: 'deepseek-v4' });
  });
});

test('engine: model catalog unavailability degrades validation and effective falls back to null', async () => {
  const llmFake = F.createFakeLlm({ defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' } });
  await withApp(
    { llm: llmFake.llm, defaultModel: llmFake.defaultModel, credentials: F.createFakeCredentials({ initial: CRED_KEY }).service },
    async ({ api }) => {
      assert.deepEqual((await api('GET', '/engine')).data.llm.effective, { provider: 'deepseek-official', model: 'deepseek-v4' });

      // listModels throws: unlisted model accepted (degraded), unknown provider still rejected.
      llmFake.setModelsAvailable(false);
      const degraded = await api('PATCH', '/engine', { json: { model: { provider: 'deepseek-official', model: 'unlisted-model' } } });
      assert.equal(degraded.status, 200, degraded.text);
      assert.deepEqual(degraded.data.settings.model, { provider: 'deepseek-official', model: 'unlisted-model' });
      assert.deepEqual(degraded.data.llm.models, []);
      assert.equal(degraded.data.llm.effective, null, 'no listed model can be validated → effective null');
      const badProvider = await api('PATCH', '/engine', { json: { model: { provider: 'ghost', model: 'x' } } });
      assert.equal(badProvider.status, 400, badProvider.text);

      // Without the LLM service at all: empty catalog, null effective, model write still allowed.
      const free = await withApp({ credentials: F.createFakeCredentials({ initial: CRED_KEY }).service }, async ({ api: api2 }) => {
        const state = (await api2('GET', '/engine')).data;
        assert.deepEqual(state.llm, { providers: [], models: [], defaultSelection: null, effective: null });
        const write = await api2('PATCH', '/engine', { json: { model: { provider: 'any', model: 'any-model' } } });
        assert.equal(write.status, 200, write.text);
        assert.equal(write.data.llm.effective, null);
      });
      void free;
    },
  );
});

test('engine: settings validation and capability derivation for H3-Max and legacy models', async () => {
  await withApiApp(async ({ api, workspace }) => {
    // Full valid update.
    const updated = await api('PATCH', '/engine', {
      json: {
        engine: {
          baseUrl: 'https://api.minimax.io',
          imageModel: 'MiniMax-H3-Image-Highspeed',
          imageArea: '1K',
          videoModel: 'MiniMax-H3-Max',
          videoResolution: '2K',
          videoDurationSec: 10,
          videoGenerateAudio: true,
        },
      },
    });
    assert.equal(updated.status, 200, updated.text);
    assert.equal(updated.data.settings.engine.baseUrl, 'https://api.minimax.io');
    assert.equal(updated.data.settings.engine.imageModel, 'MiniMax-H3-Image-Highspeed');
    assert.equal(updated.data.settings.engine.videoModel, 'MiniMax-H3-Max');
    assert.equal(updated.data.settings.engine.videoDurationSec, 10);
    assert.equal(updated.data.settings.engine.videoGenerateAudio, true);
    assert.equal(updated.data.settings.engine.provider, 'minimax');
    assert.deepEqual(updated.data.capabilities.image, { referenceImages: true, areas: ['1K', '2K', '4K'] });
    assert.equal(updated.data.capabilities.video.minDuration, 5);
    assert.equal(updated.data.capabilities.video.maxDuration, 15);
    assert.deepEqual(updated.data.capabilities.video.allowedDurations, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    assert.deepEqual(updated.data.capabilities.video.resolutions, ['768P', '2K']);
    assert.equal(updated.data.capabilities.video.referenceImages, true);
    assert.equal(updated.data.capabilities.video.nativeAudio, true);

    // Partial update preserves the rest.
    const partial = await api('PATCH', '/engine', { json: { engine: { imageArea: '4K' } } });
    assert.equal(partial.status, 200, partial.text);
    assert.equal(partial.data.settings.engine.imageArea, '4K');
    assert.equal(partial.data.settings.engine.baseUrl, 'https://api.minimax.io');
    assert.equal(partial.data.settings.engine.videoModel, 'MiniMax-H3-Max');
    assert.equal(partial.data.settings.model.provider, '');

    // Legacy models: no reference images, no native audio, [6,10]s, 768P/1080P.
    const legacy = await api('PATCH', '/engine', { json: { engine: { imageModel: 'image-01', videoModel: 'MiniMax-Hailuo-02' } } });
    assert.equal(legacy.status, 200, legacy.text);
    assert.deepEqual(legacy.data.capabilities.image, { referenceImages: false, areas: [] });
    assert.equal(legacy.data.capabilities.video.referenceImages, false);
    assert.equal(legacy.data.capabilities.video.nativeAudio, false);
    assert.equal(legacy.data.capabilities.video.firstFrame, true);
    assert.equal(legacy.data.capabilities.video.minDuration, 6);
    assert.equal(legacy.data.capabilities.video.maxDuration, 10);
    assert.deepEqual(legacy.data.capabilities.video.allowedDurations, [6, 10]);
    assert.deepEqual(legacy.data.capabilities.video.resolutions, ['768P', '1080P']);

    // Persisted atomically to settings.json.
    const stored = await readWorkspaceJson(workspace, 'settings.json');
    assert.equal(stored.schemaVersion, 1);
    assert.equal(stored.engine.videoModel, 'MiniMax-Hailuo-02');
    assert.equal(stored.engine.imageModel, 'image-01');
    assert.equal(stored.engine.provider, 'minimax');

    // Invalid field values → 400 and no change.
    const before = (await api('GET', '/engine')).data.settings;
    const invalid = [
      { baseUrl: 'https://api.minimax.cn/' },
      { baseUrl: 'ftp://api.minimax.cn' },
      { baseUrl: '' },
      { baseUrl: 'not a url' },
      { baseUrl: 'https://api.minimax.cn?x=1' },
      { baseUrl: 'https://api.minimax.cn/#hash' },
      { imageModel: '' },
      { imageModel: '   ' },
      { imageModel: 'm'.repeat(201) },
      { imageArea: '8K' },
      { imageArea: 2 },
      { videoModel: '' },
      { videoResolution: '4K' },
      { videoDurationSec: 3 },
      { videoDurationSec: 16 },
      { videoDurationSec: 6.5 },
      { videoDurationSec: '6' },
      { videoGenerateAudio: 'false' },
      { provider: 'other' },
    ];
    for (const enginePatch of invalid) {
      // eslint-disable-next-line no-await-in-loop
      const bad = await api('PATCH', '/engine', { json: { engine: enginePatch } });
      assert.equal(bad.status, 400, `${JSON.stringify(enginePatch)} → ${bad.text}`);
      assert.ok(bad.data.error.message, 'error message present');
    }
    const badShape = await api('PATCH', '/engine', { json: { engine: 'nope' } });
    assert.equal(badShape.status, 400);
    const after = (await api('GET', '/engine')).data.settings;
    assert.deepEqual(after, before, 'failed validation leaves settings unchanged');

    // provider: 'minimax' is accepted as a no-op.
    const providerOk = await api('PATCH', '/engine', { json: { engine: { provider: 'minimax' } } });
    assert.equal(providerOk.status, 200, providerOk.text);
    assert.equal(providerOk.data.settings.engine.provider, 'minimax');
  });
});

test('engine: API key write/remove via credentials, never echoed, rollback on failure', async () => {
  const creds = F.createFakeCredentials({ initial: 'sk-old-key-111111' });
  await withApp(
    { llm: F.createFakeLlm({ defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' } }).llm, credentials: creds.service },
    async ({ api }) => {
      const newKey = 'sk-new-secret-abcdef';
      const set = await api('PATCH', '/engine', { json: { apiKey: newKey } });
      assert.equal(set.status, 200, set.text);
      assert.ok(creds.calls.some(([action, ref]) => action === 'set' && ref === 'MINIMAX_API_KEY'));
      assert.equal(creds.value, newKey);
      assert.deepEqual(set.data.credential, { ref: 'MINIMAX_API_KEY', configured: true, source: 'file', writable: true, masked: 'sk-***' });
      assert.ok(!set.text.includes(newKey), 'api key must never be echoed');
      assert.ok(!JSON.stringify(set.data).includes(newKey));
      // Key-only PATCH does not touch settings.
      assert.deepEqual(set.data.settings.engine, { ...DEFAULT_ENGINE });

      // Whitespace/control characters are rejected; empty string is a no-op.
      const badKey = await api('PATCH', '/engine', { json: { apiKey: 'sk bad key' } });
      assert.equal(badKey.status, 400, badKey.text);
      const badType = await api('PATCH', '/engine', { json: { apiKey: 123 } });
      assert.equal(badType.status, 400);
      const setCallsBefore = creds.calls.length;
      const empty = await api('PATCH', '/engine', { json: { apiKey: '   ' } });
      assert.equal(empty.status, 200, empty.text);
      assert.equal(creds.calls.length, setCallsBefore, 'blank apiKey is a no-op');
      assert.equal(creds.value, newKey);

      // Both apiKey and removeApiKey → 400, no credential calls.
      const both = await api('PATCH', '/engine', { json: { apiKey: 'sk-other-123456', removeApiKey: true } });
      assert.equal(both.status, 400, both.text);
      assert.equal(creds.value, newKey);
      const badRemove = await api('PATCH', '/engine', { json: { removeApiKey: 'yes' } });
      assert.equal(badRemove.status, 400);

      // removeApiKey unsets and reports unconfigured.
      const removed = await api('PATCH', '/engine', { json: { removeApiKey: true } });
      assert.equal(removed.status, 200, removed.text);
      assert.ok(creds.calls.some(([action]) => action === 'unset'));
      assert.equal(creds.value, undefined);
      assert.deepEqual(removed.data.credential, { ref: 'MINIMAX_API_KEY', configured: false, source: 'none', writable: true, masked: '' });
      assert.ok(!removed.text.includes('sk-old-key-111111'));

      // Idempotent removal.
      const removedAgain = await api('PATCH', '/engine', { json: { removeApiKey: true } });
      assert.equal(removedAgain.status, 200, removedAgain.text);
      assert.equal(removedAgain.data.credential.configured, false);
    },
  );
});

test('engine: credential write failure is 422 and rolls back settings', async () => {
  const creds = F.createFakeCredentials({ initial: 'sk-old-key-111111', failSet: true });
  await withApp(
    { llm: F.createFakeLlm({ defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' } }).llm, credentials: creds.service },
    async ({ api }) => {
      const newKey = 'sk-new-secret-abcdef';
      const failed = await api('PATCH', '/engine', { json: { engine: { imageArea: '4K', videoModel: 'MiniMax-H3-Max' }, apiKey: newKey } });
      assert.equal(failed.status, 422, failed.text);
      assert.equal(failed.data.error.code, 'credential-write-failed');
      assert.ok(!failed.text.includes(newKey), 'error must not echo the submitted key');
      assert.equal(creds.value, 'sk-old-key-111111');
      const state = (await api('GET', '/engine')).data;
      assert.equal(state.settings.engine.imageArea, '2K', 'settings rolled back after credential failure');
      assert.equal(state.settings.engine.videoModel, 'MiniMax-H3');
      assert.equal(state.credential.configured, true);
    },
  );

  // Read-only store: unwritable reflection and 422 on write.
  const readOnly = F.createFakeCredentials({ initial: 'sk-old-key-111111', readOnly: true });
  await withApp({ credentials: readOnly.service }, async ({ api }) => {
    const state = (await api('GET', '/engine')).data;
    assert.equal(state.credential.writable, false);
    assert.equal(state.credential.configured, true);
    const set = await api('PATCH', '/engine', { json: { engine: { imageArea: '4K' }, apiKey: 'sk-new-123456' } });
    assert.equal(set.status, 422, set.text);
    assert.equal(set.data.error.code, 'credential-write-failed');
    assert.equal((await api('GET', '/engine')).data.settings.engine.imageArea, '2K');
    const rm = await api('PATCH', '/engine', { json: { removeApiKey: true } });
    assert.equal(rm.status, 422, rm.text);
  });
});

test('engine: missing credentials service and environment fallback', async () => {
  // No credentials service, no env key: unwritable and unconfigured; writes are rejected.
  await withApp({ credentials: null, llm: null, defaultModel: null }, async ({ api }) => {
    const state = (await api('GET', '/engine')).data;
    assert.deepEqual(state.credential, { ref: 'MINIMAX_API_KEY', configured: false, source: 'none', writable: false, masked: '' });
    assert.deepEqual(state.llm, { providers: [], models: [], defaultSelection: null, effective: null });
    const set = await api('PATCH', '/engine', { json: { engine: { imageArea: '4K' }, apiKey: 'sk-new-123456' } });
    assert.equal(set.status, 422, set.text);
    assert.equal(set.data.error.code, 'credential-unavailable');
    assert.equal((await api('GET', '/engine')).data.settings.engine.imageArea, '2K');
    const rm = await api('PATCH', '/engine', { json: { removeApiKey: true } });
    assert.equal(rm.status, 422, rm.text);
  });

  // Environment fallback when the credentials service is absent.
  const workspace = await F.tempWorkspace();
  const envKey = 'sk-env-secret-999999';
  const host = createHost({
    workspace,
    env: { DSH_HOME: workspace, MINIMAX_API_KEY: envKey },
    version: '1.0.0',
    logger: { warn() {}, error() {} },
  });
  const server = await F.startServer(createHandler(host));
  try {
    const response = await F.request(server.baseUrl, 'GET', '/ai-video-api/engine');
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.data.credential, { ref: 'MINIMAX_API_KEY', configured: true, source: 'environment', writable: false, masked: 'sk-***' });
    assert.ok(!response.text.includes(envKey));
    const patch = await F.request(server.baseUrl, 'PATCH', '/ai-video-api/engine', { json: { apiKey: 'sk-new-key-123456' } });
    assert.equal(patch.status, 422, patch.text);
  } finally {
    host.dispose();
    await server.close().catch(() => {});
    await F.removeWorkspace(workspace);
  }
});

/* ── M1.5: durationMode & durations/plan ─────────────────────────────── */

test('shots: durationMode defaults, PATCH validation, legacy reads, and inherited auto', async () => {
  await withApiApp(async ({ api, host }) => {
    const { pid } = await createProjectWithShots(api, [], { defaultDurationSec: 6 });
    let project = (await api('GET', `/projects/${pid}`)).data.project;

    // Manual new shot without durationMode → fixed.
    let patch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: project.revision, shots: [{ title: '手动', description: '手动新增', plannedDurationSec: 6 }] },
    });
    assert.equal(patch.status, 200, patch.text);
    const manual = patch.data.project.shots[0];
    assert.equal(manual.durationMode, 'fixed');

    // Explicit auto on a new shot is accepted (copy/split inherit the source mode).
    patch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: patch.data.project.revision, shots: [manual, { title: '继承', description: '复制', durationMode: 'auto' }] },
    });
    assert.equal(patch.status, 200, patch.text);
    const inherited = patch.data.project.shots[1];
    assert.equal(inherited.durationMode, 'auto');
    assert.equal(inherited.plannedDurationSec, 6);

    // Existing shot without durationMode in the payload keeps its current mode.
    const inheritedWithoutMode = { ...inherited };
    delete inheritedWithoutMode.durationMode;
    patch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: patch.data.project.revision, shots: [manual, { ...inheritedWithoutMode, description: '改描述' }] },
    });
    assert.equal(patch.status, 200, patch.text);
    assert.equal(patch.data.project.shots[1].durationMode, 'auto', 'existing shot keeps auto when the field is omitted');
    assert.equal(patch.data.project.shots[1].description, '改描述');

    // Switching auto → fixed keeps the current planned duration.
    patch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: patch.data.project.revision, shots: [manual, { ...patch.data.project.shots[1], durationMode: 'fixed' }] },
    });
    assert.equal(patch.status, 200, patch.text);
    assert.equal(patch.data.project.shots[1].durationMode, 'fixed');
    assert.equal(patch.data.project.shots[1].plannedDurationSec, 6);

    // Invalid durationMode → 400 and nothing changes.
    const rev = patch.data.project.revision;
    const bad = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: rev, shots: [{ ...patch.data.project.shots[0], durationMode: 'variable' }] },
    });
    assert.equal(bad.status, 400, bad.text);
    assert.equal(bad.data.error.code, 'bad-request');
    assert.ok(bad.data.error.message.includes('durationMode'));
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, rev);

    // Legacy project file without durationMode reads back as fixed without a revision bump.
    const raw = await host.store.readProject(pid);
    const legacyShots = raw.shots.map((shot) => {
      const copy = { ...shot };
      delete copy.durationMode;
      return copy;
    });
    await host.store.writeProject({ ...raw, shots: legacyShots });
    const legacyState = await api('GET', `/projects/${pid}`);
    assert.equal(legacyState.status, 200, legacyState.text);
    assert.deepEqual(legacyState.data.project.shots.map((shot) => shot.durationMode), ['fixed', 'fixed']);
    assert.equal(legacyState.data.project.revision, rev, 'reading legacy data does not bump the revision');
    // Saving the legacy-shaped shots back persists fixed.
    const saveLegacy = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: legacyShots } });
    assert.equal(saveLegacy.status, 200, saveLegacy.text);
    assert.deepEqual(saveLegacy.data.project.shots.map((shot) => shot.durationMode), ['fixed', 'fixed']);
  });
});

test('durations: nearest/normalize/shape helpers and the estimate prompt contract', () => {
  const h3 = videoSpec('MiniMax-H3');
  const legacy = videoSpec('MiniMax-Hailuo-02');
  assert.equal(nearestAllowedDuration(20, h3.allowedDurations), 15);
  assert.equal(nearestAllowedDuration(3, h3.allowedDurations), 4);
  assert.equal(nearestAllowedDuration(6.5, h3.allowedDurations), 6, 'tie prefers the smaller allowed value');
  assert.equal(nearestAllowedDuration(7.7, h3.allowedDurations), 8);
  assert.equal(nearestAllowedDuration(8, legacy.allowedDurations), 6, 'legacy tie prefers the smaller value');
  assert.equal(nearestAllowedDuration(9, legacy.allowedDurations), 10);
  assert.equal(nearestAllowedDuration(5, legacy.allowedDurations), 6);
  assert.equal(nearestAllowedDuration(12, legacy.allowedDurations), 10);

  const targets = [
    { index: 1, shotId: 'sht_1', title: '镜一', previousDurationSec: 6 },
    { index: 2, shotId: 'sht_2', title: '镜二', previousDurationSec: 6 },
    { index: 3, shotId: 'sht_3', title: '镜三', previousDurationSec: 6 },
    { index: 4, shotId: 'sht_4', title: '镜四', previousDurationSec: 20 },
    { index: 5, shotId: 'sht_5', title: '', previousDurationSec: 10 },
    { index: 6, shotId: 'sht_6', title: '镜六', previousDurationSec: 20 },
    { index: 7, shotId: 'sht_7', title: '镜七', previousDurationSec: 6 },
    { index: 8, shotId: 'sht_8', title: '镜八', previousDurationSec: 6 },
    { index: 9, shotId: 'sht_9', title: '镜九', previousDurationSec: 6 },
    { index: 10, shotId: 'sht_10', title: '镜十', previousDurationSec: 6 },
  ];
  const plans = [
    { index: 2, durationSec: 20, reason: '长动作' },
    { index: 1, durationSec: 8, reason: '对白较长' },
    { index: 1, durationSec: 12, reason: '重复应忽略' },
    { index: 3, durationSec: 'abc', reason: '坏数据' },
    { index: 5, durationSec: 10, reason: '合适' },
    { index: 6, durationSec: 3, reason: '太短' },
    { index: 7, durationSec: 6.5, reason: '小数' },
    { index: 8, durationSec: null, reason: 'null' },
    { index: 9, durationSec: 7.7, reason: '小数偏上' },
    { index: 10, durationSec: '9', reason: '字符串数字' },
    { index: 0, durationSec: 8 },
    { index: 99, durationSec: 8 },
    { index: 2, durationSec: 12, reason: '重复' },
    'not-an-object',
  ];
  const normalized = normalizeDurationPlan({ plans, targets, spec: h3 });
  assert.equal(normalized.entries.length, 10);
  const byId = new Map(normalized.entries.map((entry) => [entry.shotId, entry]));
  const pick = (entry) => ({
    durationSec: entry.durationSec,
    changed: entry.changed,
    reason: entry.reason,
    skipped: entry.skipped,
  });
  assert.deepEqual(pick(byId.get('sht_1')), { durationSec: 8, changed: true, reason: '对白较长', skipped: null });
  assert.deepEqual(pick(byId.get('sht_2')), { durationSec: 15, changed: true, reason: '长动作', skipped: null });
  assert.deepEqual(pick(byId.get('sht_3')), { durationSec: 6, changed: false, reason: '坏数据', skipped: null });
  assert.deepEqual(pick(byId.get('sht_4')), { durationSec: 4, changed: true, reason: '', skipped: null });
  assert.deepEqual(pick(byId.get('sht_5')), { durationSec: 10, changed: false, reason: '合适', skipped: null });
  assert.deepEqual(pick(byId.get('sht_6')), { durationSec: 4, changed: true, reason: '太短', skipped: null });
  assert.deepEqual(pick(byId.get('sht_7')), { durationSec: 6, changed: false, reason: '小数', skipped: null });
  assert.deepEqual(pick(byId.get('sht_8')), { durationSec: 6, changed: false, reason: 'null', skipped: null });
  assert.equal(byId.get('sht_9').durationSec, 8);
  assert.equal(byId.get('sht_10').durationSec, 9);
  // Warnings: out-of-range (2), invalid (3), missing+unsupported current (4), nearest (6), non-integer (7), null (8), non-integer (9).
  assert.equal(normalized.warnings.length, 7);
  const joined = normalized.warnings.join('\n');
  for (const marker of ['镜头「镜二」', '镜头「镜三」', '镜头「镜四」', '镜头「镜六」', '镜头「镜七」', '镜头「镜八」', '镜头「镜九」']) {
    assert.ok(joined.includes(marker), marker);
  }
  assert.ok(joined.includes('最接近的允许值 15 秒'));
  assert.ok(joined.includes('最小值 4 秒'));
  assert.ok(joined.includes('时长无效'));
  assert.ok(!joined.includes('镜一') && !joined.includes('镜五'), 'legal/unchanged targets get no warning');

  const legacyNorm = normalizeDurationPlan({
    plans: [{ index: 1, durationSec: 8 }, { index: 2, durationSec: 7 }, { index: 3, durationSec: 9 }],
    targets: [
      { index: 1, shotId: 'a', title: 'A', previousDurationSec: 6 },
      { index: 2, shotId: 'b', title: 'B', previousDurationSec: 6 },
      { index: 3, shotId: 'c', title: 'C', previousDurationSec: 6 },
    ],
    spec: legacy,
  });
  assert.deepEqual(legacyNorm.entries.map((entry) => entry.durationSec), [6, 6, 10]);
  assert.equal(legacyNorm.warnings.length, 3);

  assert.deepEqual(checkDurationPlansShape({ plans: [{ index: 1, durationSec: 6 }] }), []);
  assert.deepEqual(checkDurationPlansShape({ plans: [{ index: '2', durationSec: 6 }] }), []);
  assert.ok(checkDurationPlansShape(null).length > 0);
  assert.ok(checkDurationPlansShape({}).some((error) => error.includes('plans 必须是非空数组')));
  assert.ok(checkDurationPlansShape({ plans: [] }).some((error) => error.includes('plans 不能为空')));
  assert.ok(checkDurationPlansShape({ plans: [{ durationSec: 6 }] }).some((error) => error.includes('index')));
  assert.ok(checkDurationPlansShape({ plans: [{ index: 0, durationSec: 6 }] }).some((error) => error.includes('index')));
  assert.ok(checkDurationPlansShape({ plans: ['x'] }).some((error) => error.includes('index')));

  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('只输出一个 JSON 对象'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('"plans"'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('1-based'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('允许的单镜时长'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('不要输出列表之外的数值'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('镜头要求是最高优先级'));
  assert.ok(DURATION_ESTIMATE_SYSTEM_PROMPT.includes('不要输出 JSON 以外的任何内容'));
});

test('durations plan: target selection and no-op requests never call the model', async () => {
  await withApiApp(async ({ api, llmFake }) => {
    // Project with only fixed shots → omitted selection has no auto targets.
    const fixedOnly = await createProjectWithShots(api, [simpleShot({ id: 'sht_f1', durationMode: 'fixed' })], { title: '仅定长' });
    let response = await api('POST', `/projects/${fixedOnly.pid}/durations/plan`, { json: {} });
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.data.plan, []);
    assert.deepEqual(response.data.warnings, []);
    assert.equal(llmFake.calls.length, 0, 'no auto targets → no model call');
    assert.equal(response.data.project.revision, 2);
    assert.equal(response.data.project.shots[0].plannedDurationSec, 6);
    assert.deepEqual(Object.keys(response.data).sort(), [
      'assets',
      'backup',
      'currentFingerprints',
      'generations',
      'jobs',
      'plan',
      'project',
      'warnings',
    ]);

    // Mixed project: explicit fixed-only / empty selections also skip the model and touch nothing.
    const { pid } = await createProjectWithShots(
      api,
      [
        simpleShot({ id: 'sht_f2', durationMode: 'fixed' }),
        simpleShot({ id: 'sht_a1', durationMode: 'auto' }),
        simpleShot({ id: 'sht_a2', durationMode: 'auto' }),
        simpleShot({ id: 'sht_f3', durationMode: 'fixed' }),
      ],
      { title: '混合' },
    );
    for (const body of [{ shotIds: ['sht_f2'] }, { shotIds: ['sht_f3', 'sht_f2'] }, { shotIds: [] }]) {
      // eslint-disable-next-line no-await-in-loop
      const noop = await api('POST', `/projects/${pid}/durations/plan`, { json: body });
      assert.equal(noop.status, 200, noop.text);
      assert.deepEqual(noop.data.plan, [], `fixed/empty selection ${JSON.stringify(body)} → empty plan`);
      assert.deepEqual(noop.data.warnings, []);
    }
    assert.equal(llmFake.calls.length, 0);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, 2);

    // Invalid inputs → 400; unknown shot → 400; bad body → 400; unknown project → 404.
    for (const body of [
      { shotIds: 'sht_a1' },
      { shotIds: ['no-a-shot'] },
      { shotIds: ['sht_missing'] },
      { shotIds: [123] },
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const invalid = await api('POST', `/projects/${pid}/durations/plan`, { json: body });
      assert.equal(invalid.status, 400, `${JSON.stringify(body)} → ${invalid.text}`);
      assert.equal(invalid.data.error.code, 'bad-request');
    }
    const arrayBody = await api('POST', `/projects/${pid}/durations/plan`, { json: [] });
    assert.equal(arrayBody.status, 400, arrayBody.text);
    assert.equal((await api('POST', '/projects/prj_missing/durations/plan', { json: {} })).status, 404);
    assert.equal((await api('POST', '/projects/not-an-id/durations/plan', { json: {} })).status, 400);
    assert.equal((await api('GET', `/projects/${pid}/durations/plan`)).status, 405);
    assert.equal(llmFake.calls.length, 0);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, 2);
  });
});

test('durations plan: estimates, normalizes, warns, and writes back changed auto shots only', async () => {
  const firstPlan = {
    plans: [
      { index: 2, durationSec: 20, reason: '长动作' },
      { index: 1, durationSec: 8, reason: '对白较长' },
      { index: 1, durationSec: 12, reason: '重复应忽略' },
      { index: 3, durationSec: 'abc', reason: '无效' },
      { index: 5, durationSec: 10, reason: '合适' },
      { index: 6, durationSec: 3, reason: '太短' },
    ],
  };
  const secondPlan = {
    plans: [
      { index: 1, durationSec: 8 },
      { index: 2, durationSec: 15 },
      { index: 3, durationSec: 6 },
      { index: 4, durationSec: 4 },
      { index: 5, durationSec: 10 },
      { index: 6, durationSec: 4 },
    ],
  };
  await withLlmApp({ responses: [JSON.stringify(firstPlan), JSON.stringify(secondPlan)] }, async ({ api, llmFake }) => {
    const { asset: char, media } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const fixedShot = simpleShot({ id: 'sht_fixed', title: '定长镜', description: '定长描述', durationMode: 'fixed' });
    const auto = (id, title, durationSec, extra = {}) =>
      simpleShot({ id, title, description: `${title}的详细描述。`, durationMode: 'auto', plannedDurationSec: durationSec, ...extra });
    const t1 = auto('sht_a1', '镜一', 6, {
      characterIds: [char.id],
      referenceMediaIds: [media[0].id],
      dialogue: [{ id: 'dlg_a1', speakerId: char.id, text: '都结束了。', delivery: '低声' }],
    });
    const t2 = auto('sht_a2', '镜二', 6);
    const t3 = auto('sht_a3', '镜三', 6);
    const t4 = auto('sht_a4', '镜四', 20);
    const t5 = auto('sht_a5', '镜五', 10);
    const t6 = auto('sht_a6', '镜六', 20);
    const { pid, project } = await createProjectWithShots(api, [fixedShot, t1, t2, t3, t4, t5, t6], {
      title: '时长估算项目',
      style: '冷色电影感',
      defaultDurationSec: 6,
    });
    const revBefore = project.revision;
    assert.equal(revBefore, 2);
    await sleep(10);
    const fixedBefore = project.shots.find((shot) => shot.id === 'sht_fixed');
    const previewT1Before = (await api('POST', `/projects/${pid}/shots/sht_a1/prompt-preview`, { json: {} })).data.compiled;
    const previewT5Before = (await api('POST', `/projects/${pid}/shots/sht_a5/prompt-preview`, { json: {} })).data.compiled;

    // Explicit order: only auto targets, in caller order; fixed shots ignored.
    const response = await api('POST', `/projects/${pid}/durations/plan`, {
      json: { shotIds: ['sht_fixed', 'sht_a1', 'sht_a2', 'sht_a3', 'sht_a4', 'sht_a5', 'sht_a6'] },
    });
    assert.equal(response.status, 200, response.text);
    const state = response.data;
    assert.equal(llmFake.calls.length, 1);
    const call = llmFake.calls[0];
    assert.equal(call.provider, 'deepseek-official');
    assert.equal(call.model, 'deepseek-v4');
    assert.equal(call.system, DURATION_ESTIMATE_SYSTEM_PROMPT);
    const userPrompt = call.messages[0].content[0].text;
    // Allowed durations + creative layers; never the output spec / old durations / fixed shots.
    assert.ok(userPrompt.includes('允许的单镜时长（秒）：4、5、6、7、8、9、10、11、12、13、14、15'));
    assert.ok(userPrompt.includes('### 镜头 1') && userPrompt.includes('### 镜头 6'));
    assert.ok(userPrompt.includes('[镜头标题] 镜一'));
    assert.ok(userPrompt.includes('镜一的详细描述。'));
    assert.ok(userPrompt.includes('镜头语言：中景，缓慢推近'));
    assert.ok(userPrompt.includes('- 林夏：都结束了。（低声）'));
    assert.ok(userPrompt.includes('【角色】林夏'));
    assert.ok(userPrompt.includes('[参考图对应]') && userPrompt.includes('参考图 1：角色「林夏」— 参考1'));
    assert.ok(userPrompt.includes('[项目风格｜默认]') && userPrompt.includes('冷色电影感'));
    assert.ok(!userPrompt.includes('[输出规格]'));
    assert.ok(!userPrompt.includes('目标时长：'));
    assert.ok(!userPrompt.includes('视频分辨率'));
    assert.ok(!userPrompt.includes('定长镜'), 'fixed shots are not sent to the model');
    assert.ok(!userPrompt.includes('定长描述'));
    assert.ok(!JSON.stringify(call).includes(CRED_KEY), 'LLM call never carries the MiniMax key');

    // Plan order = target order; values normalized; reasons kept; warnings ordered by target.
    assert.deepEqual(state.plan.map((entry) => entry.shotId), ['sht_a1', 'sht_a2', 'sht_a3', 'sht_a4', 'sht_a5', 'sht_a6']);
    const planById = new Map(state.plan.map((entry) => [entry.shotId, entry]));
    assert.deepEqual(planById.get('sht_a1'), { shotId: 'sht_a1', title: '镜一', previousDurationSec: 6, durationSec: 8, changed: true, reason: '对白较长', skipped: null });
    assert.deepEqual(planById.get('sht_a2'), { shotId: 'sht_a2', title: '镜二', previousDurationSec: 6, durationSec: 15, changed: true, reason: '长动作', skipped: null });
    assert.deepEqual(planById.get('sht_a3'), { shotId: 'sht_a3', title: '镜三', previousDurationSec: 6, durationSec: 6, changed: false, reason: '无效', skipped: null });
    assert.deepEqual(planById.get('sht_a4'), { shotId: 'sht_a4', title: '镜四', previousDurationSec: 20, durationSec: 4, changed: true, reason: '', skipped: null });
    assert.deepEqual(planById.get('sht_a5'), { shotId: 'sht_a5', title: '镜五', previousDurationSec: 10, durationSec: 10, changed: false, reason: '合适', skipped: null });
    assert.deepEqual(planById.get('sht_a6'), { shotId: 'sht_a6', title: '镜六', previousDurationSec: 20, durationSec: 4, changed: true, reason: '太短', skipped: null });
    assert.equal(state.warnings.length, 4);
    const warningText = state.warnings.join('\n');
    assert.ok(warningText.includes('镜二') && warningText.includes('20') && warningText.includes('15'));
    assert.ok(warningText.includes('镜三') && warningText.includes('无效'));
    assert.ok(warningText.includes('镜四') && warningText.includes('最小值 4'));
    assert.ok(warningText.includes('镜六') && warningText.includes('3') && warningText.includes('4'));
    assert.ok(!warningText.includes('镜一') && !warningText.includes('镜五'));

    // Writeback: only changed targets get a new duration/updatedAt; revision bumps exactly once.
    assert.equal(state.project.revision, revBefore + 1);
    assert.notEqual(state.project.updatedAt, project.updatedAt);
    assert.equal(state.project.title, '时长估算项目');
    assert.equal(state.project.style, '冷色电影感');
    const afterShots = new Map(state.project.shots.map((shot) => [shot.id, shot]));
    const beforeShots = new Map(project.shots.map((shot) => [shot.id, shot]));
    assert.equal(afterShots.get('sht_a1').plannedDurationSec, 8);
    assert.equal(afterShots.get('sht_a2').plannedDurationSec, 15);
    assert.equal(afterShots.get('sht_a3').plannedDurationSec, 6);
    assert.equal(afterShots.get('sht_a4').plannedDurationSec, 4);
    assert.equal(afterShots.get('sht_a5').plannedDurationSec, 10);
    assert.equal(afterShots.get('sht_a6').plannedDurationSec, 4);
    for (const id of ['sht_a1', 'sht_a2', 'sht_a4', 'sht_a6']) {
      assert.equal(afterShots.get(id).durationMode, 'auto', 'durationMode is untouched');
      assert.notEqual(afterShots.get(id).updatedAt, beforeShots.get(id).updatedAt, `${id} changed → updatedAt`);
      assert.equal(afterShots.get(id).createdAt, beforeShots.get(id).createdAt);
    }
    for (const id of ['sht_a3', 'sht_a5', 'sht_fixed']) {
      assert.equal(afterShots.get(id).updatedAt, beforeShots.get(id).updatedAt, `${id} unchanged → updatedAt kept`);
    }
    assert.deepEqual(afterShots.get('sht_fixed'), fixedBefore, 'fixed shot untouched');
    assert.equal(afterShots.get('sht_fixed').plannedDurationSec, 6);

    // Response is a full ProjectState + plan + warnings.
    for (const key of ['project', 'assets', 'generations', 'jobs', 'backup', 'currentFingerprints', 'plan', 'warnings']) {
      assert.ok(key in state, `response includes ${key}`);
    }
    assert.equal(state.generations.sht_a1.length, 0);
    assert.equal(state.jobs.length, 0);
    assert.equal(state.backup, null);

    // Fingerprint/stale semantics: changed duration → new fingerprint; unchanged target keeps it.
    const previewT1After = (await api('POST', `/projects/${pid}/shots/sht_a1/prompt-preview`, { json: {} })).data.compiled;
    const previewT5After = (await api('POST', `/projects/${pid}/shots/sht_a5/prompt-preview`, { json: {} })).data.compiled;
    assert.notEqual(previewT1After.inputFingerprint, previewT1Before.inputFingerprint);
    assert.equal(previewT1After.inputFingerprint, state.currentFingerprints.sht_a1);
    assert.ok(previewT1After.prompts.video.includes('目标时长：8 秒'));
    assert.notEqual(state.currentFingerprints.sht_a1, previewT1Before.inputFingerprint);
    assert.equal(previewT5After.inputFingerprint, previewT5Before.inputFingerprint);
    assert.equal(previewT5After.inputFingerprint, state.currentFingerprints.sht_a5);
    assert.ok(!previewT1After.prompts.video.includes('durationMode'));

    // Second run with identical estimates → no changes, no revision bump, no updatedAt churn.
    await sleep(10);
    const beforeSecond = (await api('GET', `/projects/${pid}`)).data.project;
    const second = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(second.status, 200, second.text);
    assert.equal(llmFake.calls.length, 2);
    assert.ok(second.data.plan.every((entry) => entry.changed === false));
    assert.deepEqual(second.data.warnings, []);
    assert.equal(second.data.project.revision, beforeSecond.revision, 'no duration changed → revision unchanged');
    assert.equal(second.data.project.updatedAt, beforeSecond.updatedAt);
    for (const shotBefore of beforeSecond.shots) {
      assert.equal(
        second.data.project.shots.find((shot) => shot.id === shotBefore.id).updatedAt,
        shotBefore.updatedAt,
        `${shotBefore.id} updatedAt unchanged when nothing changed`,
      );
    }
  });
});

test('durations plan: one repair retry then 502; failures never write', async () => {
  const valid = JSON.stringify({ plans: [{ index: 1, durationSec: 9, reason: '对白长' }] });

  // Garbage first, valid repair → 200; repair prompt carries the raw output + errors.
  await withLlmApp({ responses: ['这不是 JSON', valid] }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_repair', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: { shotIds: ['sht_repair'] } });
    assert.equal(run.status, 200, run.text);
    assert.equal(llmFake.calls.length, 2, 'one repair call');
    const repairPrompt = llmFake.calls[1].messages[0].content[0].text;
    assert.ok(repairPrompt.includes('上一次输出无法通过校验'));
    assert.ok(repairPrompt.includes('校验错误'));
    assert.ok(repairPrompt.includes('这不是 JSON'));
    assert.equal(llmFake.calls[1].system, DURATION_ESTIMATE_SYSTEM_PROMPT);
    assert.equal(run.data.plan[0].durationSec, 9);
    assert.equal(run.data.project.shots[0].plannedDurationSec, 9);
    assert.equal(run.data.project.revision, 3);
  });

  // Bad JSON twice → 502, no writes, two calls.
  await withLlmApp({ responses: ['bad one', 'bad two'] }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_badjson', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'invalid-llm-output');
    assert.equal(llmFake.calls.length, 2);
    const state = (await api('GET', `/projects/${pid}`)).data;
    assert.equal(state.project.revision, project.revision);
    assert.equal(state.project.shots[0].plannedDurationSec, 6);
  });

  // Bad shape twice ({foo:1} then {plans:[]}) → repair, then 502, no writes.
  await withLlmApp({ responses: [JSON.stringify({ foo: 1 }), JSON.stringify({ plans: [] })] }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_badshape', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'invalid-llm-output');
    assert.equal(llmFake.calls.length, 2);
    assert.ok(llmFake.calls[1].messages[0].content[0].text.includes('plans 必须是非空数组'));
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, project.revision);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.shots[0].plannedDurationSec, 6);
  });

  // Provider failure (no repair call) → 502; config failure → 422.
  await withLlmApp({ responses: [{ failure: { code: 'RATE_LIMIT', message: 'too many requests' } }] }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_rate', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'llm-failed');
    assert.ok(run.data.error.message.includes('too many requests'));
    assert.equal(llmFake.calls.length, 1);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.shots[0].plannedDurationSec, 6);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, project.revision);
  });
  await withLlmApp({ responses: [{ failure: { code: 'NO_ADAPTER', message: 'no adapter' } }] }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_noadapter', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 422, run.text);
    assert.equal(run.data.error.code, 'llm-unavailable');
    assert.ok(run.data.error.message.includes('no adapter'));
    assert.equal(llmFake.calls.length, 1);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, project.revision);
  });

  // No model configured (no engine model, no DSH default) → 422, zero calls, no writes.
  await withLlmApp({ defaultSelection: null, responses: [valid] }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_nomodel', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 422, run.text);
    assert.equal(run.data.error.code, 'llm-model-missing');
    assert.equal(llmFake.calls.length, 0);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, project.revision);
  });
});

test('durations plan: timeout → 502 and client abort → 499 without writes', async () => {
  const onCall = async ({ request }) => {
    await new Promise((resolve) => {
      if (request.signal.aborted) resolve();
      else request.signal.addEventListener('abort', resolve, { once: true });
    });
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  // Timeout maps to 502 per M1.5 §2.1 (breakdown keeps 504).
  await withLlmApp({ onCall }, async ({ api, llmFake }) => {
    const { pid, project } = await createProjectWithShots(api, [simpleShot({ id: 'sht_timeout', durationMode: 'auto' })]);
    const run = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'llm-timeout');
    assert.ok(run.data.error.message.includes('自动时长估算超时'));
    assert.equal(llmFake.calls.length, 1);
    const state = (await api('GET', `/projects/${pid}`)).data;
    assert.equal(state.project.revision, project.revision);
    assert.equal(state.project.shots[0].plannedDurationSec, 6);
  }, { timing: { llmTimeoutMs: 80 } });

  // Caller abort (client disconnect) → 499 client-aborted and no writes.
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const abortOnCall = async ({ request }) => {
    markStarted();
    await new Promise((resolve) => {
      if (request.signal.aborted) resolve();
      else request.signal.addEventListener('abort', resolve, { once: true });
    });
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  await withLlmApp({ onCall: abortOnCall }, async ({ host }) => {
    const project = await host.createProject({ title: '中止估算', script: '剧本' });
    await host.patchProject(project.id, {
      baseRevision: 1,
      shots: [simpleShot({ id: 'sht_abort', durationMode: 'auto' })],
    });
    const controller = new AbortController();
    const pending = host.planDurations(project.id, { shotIds: ['sht_abort'] }, { signal: controller.signal });
    await started;
    controller.abort();
    await assert.rejects(pending, (error) => error.status === 499 && error.code === 'client-aborted');
    const state = await host.getStatus(project.id);
    assert.equal(state.projectRevision, 2);
    assert.equal((await host.getProjectState(project.id)).project.shots[0].plannedDurationSec, 6);
  });
});

test('durations plan: concurrent project edit yields 409 revision-conflict and no duration writes', async () => {
  let apiRef = null;
  let pidRef = null;
  let patched = false;
  const onCall = async () => {
    if (!patched) {
      patched = true;
      const patch = await apiRef('PATCH', `/projects/${pidRef}`, { json: { baseRevision: 2, title: '并发改名' } });
      assert.equal(patch.status, 200, patch.text);
    }
    return JSON.stringify({ plans: [{ index: 1, durationSec: 9, reason: '长' }] });
  };
  await withLlmApp({ onCall }, async ({ api, llmFake }) => {
    apiRef = api;
    const { pid, project } = await createProjectWithShots(
      api,
      [simpleShot({ id: 'sht_conflict', title: '并发镜', description: '并发描述', durationMode: 'auto' })],
      { title: '并发项目' },
    );
    pidRef = pid;
    assert.equal(project.revision, 2);
    const response = await api('POST', `/projects/${pid}/durations/plan`, { json: { shotIds: ['sht_conflict'] } });
    assert.equal(response.status, 409, response.text);
    assert.equal(response.data.error.code, 'revision-conflict');
    assert.equal(response.data.error.details.currentRevision, 3);
    assert.equal(response.data.error.details.current.id, pid);
    assert.equal(response.data.error.details.current.title, '并发改名');
    assert.equal(llmFake.calls.length, 1);
    const state = (await api('GET', `/projects/${pid}`)).data;
    assert.equal(state.project.revision, 3);
    assert.equal(state.project.shots[0].plannedDurationSec, 6, 'duration is not written on conflict');
    assert.equal(state.project.title, '并发改名');
  });
});

test('durations plan: explicit shotIds define target/index order, fixed shots are ignored, duplicates deduped', async () => {
  const plan = {
    plans: [
      { index: 1, durationSec: 7, reason: '乙' },
      { index: 2, durationSec: 12, reason: '甲' },
    ],
  };
  await withLlmApp({ responses: [JSON.stringify(plan)] }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(
      api,
      [
        simpleShot({ id: 'sht_p1', title: '甲', description: '甲的描述', durationMode: 'auto', plannedDurationSec: 6 }),
        simpleShot({ id: 'sht_p2', title: '乙', description: '乙的描述', durationMode: 'auto', plannedDurationSec: 6 }),
        simpleShot({ id: 'sht_pf', title: '定长丙', description: '定长丙的描述', durationMode: 'fixed', plannedDurationSec: 6 }),
      ],
      { title: '顺序项目' },
    );
    // Reverse order + duplicate + fixed: only 乙 then 甲 are targets, indexed 1 and 2.
    const response = await api('POST', `/projects/${pid}/durations/plan`, {
      json: { shotIds: ['sht_p2', 'sht_p1', 'sht_p2', 'sht_pf'] },
    });
    assert.equal(response.status, 200, response.text);
    assert.equal(llmFake.calls.length, 1);
    const prompt = llmFake.calls[0].messages[0].content[0].text;
    const header1 = prompt.indexOf('### 镜头 1');
    const titleB = prompt.indexOf('[镜头标题] 乙');
    const header2 = prompt.indexOf('### 镜头 2');
    const titleA = prompt.indexOf('[镜头标题] 甲');
    assert.ok(header1 >= 0 && header2 >= 0 && titleB >= 0 && titleA >= 0);
    assert.ok(header1 < titleB && titleB < header2 && header2 < titleA, 'target order defines the prompt index order');
    assert.ok(!prompt.includes('定长丙'), 'fixed shots are ignored even when explicitly listed');
    assert.deepEqual(response.data.plan.map((entry) => entry.shotId), ['sht_p2', 'sht_p1']);
    assert.deepEqual(response.data.plan[0], {
      shotId: 'sht_p2',
      title: '乙',
      previousDurationSec: 6,
      durationSec: 7,
      changed: true,
      reason: '乙',
      skipped: null,
    });
    assert.deepEqual(response.data.plan[1], {
      shotId: 'sht_p1',
      title: '甲',
      previousDurationSec: 6,
      durationSec: 12,
      changed: true,
      reason: '甲',
      skipped: null,
    });
    assert.equal(response.data.project.revision, 3);
    const shots = new Map(response.data.project.shots.map((shot) => [shot.id, shot]));
    assert.equal(shots.get('sht_p1').plannedDurationSec, 12);
    assert.equal(shots.get('sht_p2').plannedDurationSec, 7);
    assert.equal(shots.get('sht_pf').plannedDurationSec, 6);
    assert.equal(response.data.warnings.length, 0);
  });
});

/* ── M1.6: tags, named configs, reference sets, assetVariants ───────── */

test('tags: normalization, case-insensitive directory (incl. archived), global removal and validation', async () => {
  await withApiApp(async ({ api, host }) => {
    const a = await createSimpleAsset(api, 'character', '角色甲');
    const b = await createSimpleAsset(api, 'scene', '场景乙');
    const c = await createSimpleAsset(api, 'prop', '道具丙');
    const d = await createSimpleAsset(api, 'other', '旧数据丁');
    // PATCH normalization: trim, collapse whitespace, drop empties, case-insensitive dedupe (first casing wins).
    let patched = await api('PATCH', `/assets/${a.id}`, {
      json: { baseRevision: a.revision, tags: [' 主角 ', 'Main', 'main', '雨夜   天台', '', '   '] },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.deepEqual(patched.data.asset.tags, ['主角', 'Main', '雨夜 天台']);
    assert.equal(patched.data.asset.revision, 2);
    const bPatch = await api('PATCH', `/assets/${b.id}`, { json: { baseRevision: b.revision, tags: ['main', '雨夜'] } });
    assert.equal(bPatch.status, 200, bPatch.text);
    const cPatch = await api('PATCH', `/assets/${c.id}`, {
      json: { baseRevision: c.revision, tags: ['MAIN', '  雨夜  '], status: 'archived' },
    });
    assert.equal(cPatch.status, 200, cPatch.text);
    assert.deepEqual(cPatch.data.asset.tags, ['MAIN', '雨夜']);
    assert.equal(cPatch.data.asset.status, 'archived');
    // Legacy raw asset: unnormalized tags stay untouched on disk until saved.
    const dRaw = await host.store.readAsset(d.id);
    await host.store.writeAsset({ ...dRaw, tags: ['  Legacy  Tag ', 'MAIN', 'main'] });

    // Directory: all assets (archived included), case-insensitive merge, count = assets containing the tag.
    let directory = await api('GET', '/tags');
    assert.equal(directory.status, 200, directory.text);
    const countOf = (name) => directory.data.tags.find((entry) => entry.name === name)?.count;
    // 'main' variants: A=Main, B=main, C=MAIN, D=MAIN+main (once in D) → 4 assets.
    // Display spelling: MAIN appears twice (C, D), main twice (B, D), Main once → tie → code-point smaller 'MAIN'.
    assert.equal(countOf('MAIN'), 4, JSON.stringify(directory.data.tags));
    assert.equal(countOf('雨夜'), 2);
    assert.equal(countOf('雨夜 天台'), 1);
    assert.equal(countOf('主角'), 1);
    assert.equal(countOf('Legacy Tag'), 1);
    assert.ok(!countOf('main') && !countOf('Main'), 'case variants merge into one directory entry');
    // Sorting: count desc, then name asc (zh locale, same comparator as the service).
    for (let index = 1; index < directory.data.tags.length; index += 1) {
      const previous = directory.data.tags[index - 1];
      const current = directory.data.tags[index];
      assert.ok(
        previous.count > current.count ||
          (previous.count === current.count && previous.name.localeCompare(current.name, 'zh-Hans-CN') <= 0),
      );
    }

    // Global removal is case-insensitive; other tags keep their stored spelling.
    const beforeRevisions = {};
    for (const assetId of [a.id, b.id, c.id, d.id]) {
      beforeRevisions[assetId] = (await host.store.readAsset(assetId)).revision;
    }
    const removed = await api('POST', '/tags/remove', { json: { name: 'mAiN' } });
    assert.equal(removed.status, 200, removed.text);
    assert.equal(removed.data.removedFrom, 4);
    assert.equal(removed.data.tag, 'MAIN');
    assert.equal(removed.data.assets.length, 4, 'response carries the full updated asset view list');
    const byId = new Map(removed.data.assets.map((asset) => [asset.id, asset]));
    assert.deepEqual(byId.get(a.id).tags, ['主角', '雨夜 天台']);
    assert.deepEqual(byId.get(b.id).tags, ['雨夜']);
    assert.deepEqual(byId.get(c.id).tags, ['雨夜']);
    assert.deepEqual(byId.get(d.id).tags, ['  Legacy  Tag '], 'other tags keep their stored spelling');
    assert.equal(byId.get(a.id).revision, beforeRevisions[a.id] + 1);
    assert.equal(byId.get(b.id).revision, beforeRevisions[b.id] + 1);
    assert.equal(byId.get(c.id).revision, beforeRevisions[c.id] + 1);
    assert.equal(byId.get(d.id).revision, beforeRevisions[d.id] + 1);
    assert.equal(byId.get(c.id).status, 'archived');
    assert.equal((await api('GET', '/assets')).data.assets.length, 4, 'assets are never deleted by tag removal');
    for (const asset of removed.data.assets) {
      assert.ok(Array.isArray(asset.variants));
      assert.ok(Array.isArray(asset.defaultReferenceImageMediaIds));
      assert.equal(typeof asset.defaultReferenceImageMediaIdsManual, 'boolean');
      assert.equal(typeof asset.variantUsage, 'object');
    }
    directory = await api('GET', '/tags');
    const after = new Map(directory.data.tags.map((entry) => [entry.name, entry.count]));
    assert.ok(!after.has('MAIN') && !after.has('main') && !after.has('Main'));
    assert.equal(after.get('雨夜'), 2);
    assert.equal(after.get('Legacy Tag'), 1);
    assert.equal(after.get('雨夜 天台'), 1);
    assert.equal(after.get('主角'), 1);

    // Unmatched removal is idempotent: 200, removedFrom 0, no revision bumps.
    const beforeUnmatched = (await api('GET', '/assets')).data.assets.map((asset) => [asset.id, asset.revision]);
    const unmatched = await api('POST', '/tags/remove', { json: { name: '  不存在的标签  ' } });
    assert.equal(unmatched.status, 200, unmatched.text);
    assert.equal(unmatched.data.removedFrom, 0);
    assert.equal(unmatched.data.tag, '不存在的标签');
    assert.deepEqual((await api('GET', '/assets')).data.assets.map((asset) => [asset.id, asset.revision]), beforeUnmatched);

    // Validation and routing.
    for (const body of [{}, { name: '  ' }, { name: 5 }, { name: 'x'.repeat(81) }, []]) {
      // eslint-disable-next-line no-await-in-loop
      const bad = await api('POST', '/tags/remove', { json: body });
      assert.equal(bad.status, 400, `${JSON.stringify(body)} → ${bad.text}`);
    }
    assert.equal((await api('GET', '/tags/remove')).status, 405);
    assert.equal((await api('POST', '/tags')).status, 405);
    assert.equal((await api('DELETE', '/tags')).status, 405);

    // Tag limits on asset PATCH.
    const aRev = byId.get(a.id).revision;
    const tooLong = await api('PATCH', `/assets/${a.id}`, { json: { baseRevision: aRev, tags: ['y'.repeat(81)] } });
    assert.equal(tooLong.status, 400, tooLong.text);
    assert.ok(tooLong.data.error.message.includes('tag'));
    const tooMany = await api('PATCH', `/assets/${a.id}`, {
      json: { baseRevision: aRev, tags: Array.from({ length: 101 }, (_, index) => `t${index}`) },
    });
    assert.equal(tooMany.status, 400, tooMany.text);
    assert.ok(tooMany.data.error.message.includes('tags'));
  });
});

test('assets: named variant CRUD, ids, validation, auto-fill and facet reconciliation', async () => {
  await withApiApp(async ({ api, host }) => {
    const { asset, media } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 3 });
    const [m0, m1, m2] = media.map((item) => item.id);
    // Fresh view: empty variants, empty variantUsage, default refs fall back to the primary image.
    assert.deepEqual(asset.variants, []);
    assert.deepEqual(asset.variantUsage, {});
    assert.deepEqual(asset.defaultReferenceImageMediaIds, [m0]);
    assert.equal(asset.defaultReferenceImageMediaIdsManual, false);
    let rev = asset.revision;

    // Create with a client-generated id; name normalized; duplicate refs deduped; order kept;
    // unknown facetValues keys dropped; missing facet keys filled with defaults.
    const rainPayload = {
      id: 'var_rain00000001',
      name: ' 雨夜  红雨衣 ',
      description: '红色雨衣',
      facetValues: { costume: '红色雨衣', unknownKey: '丢弃' },
      referenceImageMediaIds: [m1, m0, m1],
    };
    let patched = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, variants: [rainPayload] } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    let variants = patched.data.asset.variants;
    assert.equal(variants.length, 1);
    assert.equal(variants[0].id, 'var_rain00000001');
    assert.equal(variants[0].name, '雨夜 红雨衣');
    assert.equal(variants[0].description, '红色雨衣');
    assert.deepEqual(variants[0].referenceImageMediaIds, [m1, m0]);
    assert.equal(variants[0].facetValues.costume, '红色雨衣');
    assert.ok(!('unknownKey' in variants[0].facetValues), 'unknown facet keys are never stored');
    assert.equal(variants[0].facetValues.appearance, '', 'missing facet keys are auto-filled with the default value');
    assert.deepEqual(patched.data.asset.variantUsage, { var_rain00000001: { projects: 0, shots: 0 } });
    assert.deepEqual(patched.data.asset.defaultReferenceImageMediaIds, [m0], 'editing variants does not fix the default set');
    assert.equal(patched.data.asset.defaultReferenceImageMediaIdsManual, false);
    // Raw storage: referenceImageMediaIds only stored when explicit.
    let raw = await host.store.readAsset(asset.id);
    assert.deepEqual(raw.variants[0].referenceImageMediaIds, [m1, m0]);
    assert.ok(!('defaultReferenceImageMediaIds' in raw), 'default reference set stays absent (fallback) until manually fixed');

    // Fallback variant (no referenceImageMediaIds) → effective = default effective; explicit [] → none.
    const fallbackPayload = { id: 'var_fallback0001', name: '回退配置', description: '回退描述', facetValues: { appearance: '黑色长发' } };
    const nonePayload = { id: 'var_none00000001', name: '无自动参考', description: '无参考', facetValues: {}, referenceImageMediaIds: [] };
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: rev, variants: [rainPayload, fallbackPayload, nonePayload] },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    variants = patched.data.asset.variants;
    assert.deepEqual(variants.map((variant) => variant.id), ['var_rain00000001', 'var_fallback0001', 'var_none00000001'], 'array order preserved');
    assert.deepEqual(variants[1].referenceImageMediaIds, [m0], 'missing variant refs fall back to the default effective set');
    assert.deepEqual(variants[2].referenceImageMediaIds, [], 'explicit [] means no automatic references');
    assert.deepEqual(patched.data.asset.variantUsage, {
      var_rain00000001: { projects: 0, shots: 0 },
      var_fallback0001: { projects: 0, shots: 0 },
      var_none00000001: { projects: 0, shots: 0 },
    });
    raw = await host.store.readAsset(asset.id);
    assert.ok(!('referenceImageMediaIds' in raw.variants[1]), 'omitted variant refs stay absent (fallback)');
    assert.deepEqual(raw.variants[2].referenceImageMediaIds, []);

    // Missing id → server allocates a valid `var_` id for compatibility.
    const serverAssigned = { name: '服务端分配', facetValues: {} };
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: rev, variants: [rainPayload, fallbackPayload, nonePayload, serverAssigned] },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    const generatedId = patched.data.asset.variants[3].id;
    assert.match(generatedId, /^var_[A-Za-z0-9_-]{1,80}$/);
    assert.equal(patched.data.asset.variants[3].name, '服务端分配');
    const generatedPayload = { id: generatedId, name: '服务端分配', description: '', facetValues: {} };

    // Invalid submissions → 400, no write (base revision and variants unchanged).
    const badVariants = [
      'not-an-array',
      {},
    ];
    for (const bad of badVariants) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, variants: bad } });
      assert.equal(response.status, 400, `${JSON.stringify(bad)} → ${response.text}`);
    }
    const invalidItems = [
      [{ ...rainPayload }, { ...rainPayload }], // duplicate id in the submitted array
      [{ ...rainPayload, id: 'default' }],
      [{ ...rainPayload, id: 'rain-no-prefix' }],
      [{ ...rainPayload, id: 'var_bad!' }],
      [{ ...rainPayload, id: 'var_' + 'x'.repeat(81) }],
      [{ ...rainPayload, name: '' }],
      [{ ...rainPayload, name: '   ' }],
      [{ ...rainPayload, name: 5 }],
      [{ ...rainPayload, name: 'x'.repeat(81) }],
      [{ ...rainPayload, name: '默认' }],
      [{ ...rainPayload, name: 'Default' }],
      [{ id: 'var_a0000000001', name: 'Main' }, { id: 'var_a0000000002', name: 'main' }],
      [{ ...rainPayload, name: '雨夜 红雨衣' }, { id: 'var_otherdup01', name: '雨夜   红雨衣' }],
      [{ ...rainPayload, description: 5 }],
      [{ ...rainPayload, description: 'd'.repeat(10001) }],
      [{ ...rainPayload, facetValues: [] }],
      [{ ...rainPayload, facetValues: 'x' }],
      [{ ...rainPayload, facetValues: { costume: 5 } }],
      [{ ...rainPayload, facetValues: { costume: 'c'.repeat(2001) } }],
      [{ ...rainPayload, referenceImageMediaIds: 'x' }],
      [{ ...rainPayload, referenceImageMediaIds: ['med_not_exists'] }],
    ];
    for (const variantsInput of invalidItems) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, variants: variantsInput } });
      assert.equal(response.status, 400, `${JSON.stringify(variantsInput).slice(0, 120)} → ${response.text}`);
    }
    // Foreign media id and audio media are rejected as reference images.
    const other = await createAssetWithImages(api, { kind: 'scene', name: '另一资产', images: 1 });
    const foreignMediaId = other.media[0].id;
    const audioUpload = await uploadMedia(api, asset.id, { mediaKind: 'audio', filename: 'voice.mp3', bytes: F.validMp3(), role: '参考音' });
    assert.equal(audioUpload.status, 201, audioUpload.text);
    const audioId = audioUpload.data.media.id;
    rev = audioUpload.data.asset.revision;
    for (const referenceIds of [[foreignMediaId], [audioId]]) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api('PATCH', `/assets/${asset.id}`, {
        json: { baseRevision: rev, variants: [{ ...rainPayload, referenceImageMediaIds: referenceIds }] },
      });
      assert.equal(response.status, 400, `${JSON.stringify(referenceIds)} → ${response.text}`);
    }
    // More than 20 variants → 400.
    const many = Array.from({ length: 21 }, (_, index) => ({ id: `var_many${String(index).padStart(8, '0')}`, name: `配置${index}`, facetValues: {} }));
    const tooMany = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, variants: many } });
    assert.equal(tooMany.status, 400, tooMany.text);
    raw = await host.store.readAsset(asset.id);
    assert.equal(raw.revision, rev, 'failed validation never writes');
    assert.equal(raw.variants.length, 4);

    // Unknown facetValues keys are ignored, not rejected (valid save).
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: rev, variants: [{ ...rainPayload, facetValues: { costume: '红色雨衣', bogus: 'x' } }, fallbackPayload, nonePayload, generatedPayload] },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.ok(!('bogus' in patched.data.asset.variants[0].facetValues));

    // Facet table changes reconcile every stored variant (even without sending variants):
    // removed keys drop, new keys get defaults, remaining keys keep their values.
    const newFacets = [
      { key: 'costume', label: '穿着', value: '蓝色风衣' },
      { key: 'mood', label: '情绪', value: '平静' },
    ];
    patched = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, facets: newFacets } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    const byId = new Map(patched.data.asset.variants.map((variant) => [variant.id, variant]));
    // rain kept its explicit costume value; the new key got the default; old keys are gone.
    assert.deepEqual(byId.get('var_rain00000001').facetValues, { costume: '红色雨衣', mood: '平静' });
    assert.deepEqual(byId.get('var_fallback0001').facetValues, { costume: '', mood: '平静' });
    assert.deepEqual(byId.get('var_none00000001').facetValues, { costume: '', mood: '平静' });
    assert.deepEqual(byId.get('var_rain00000001').referenceImageMediaIds, [m1, m0], 'reference sets survive facet-only edits');
    assert.deepEqual(byId.get('var_fallback0001').referenceImageMediaIds, [m0]);
    assert.deepEqual(byId.get('var_none00000001').referenceImageMediaIds, []);
    assert.deepEqual(patched.data.asset.facets, newFacets);
    raw = await host.store.readAsset(asset.id);
    assert.deepEqual(raw.variants[0].facetValues, { costume: '红色雨衣', mood: '平静' });
    assert.ok(!('referenceImageMediaIds' in raw.variants[1]), 'fallback variants remain fallback across facet edits');

    // Label-only change: shared label updates, values untouched.
    const relabeled = [{ key: 'costume', label: '服装', value: '蓝色风衣' }, { key: 'mood', label: '情绪', value: '平静' }];
    patched = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, facets: relabeled } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.deepEqual(patched.data.asset.variants.find((v) => v.id === 'var_rain00000001').facetValues, { costume: '红色雨衣', mood: '平静' });

    // Key rename = delete old + add new: costume value is dropped, the new key takes the default.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: {
        baseRevision: rev,
        facets: [{ key: 'outfit', label: '服装', value: '默认服装' }, { key: 'mood', label: '情绪', value: '平静' }],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.deepEqual(patched.data.asset.variants.find((v) => v.id === 'var_rain00000001').facetValues, { outfit: '默认服装', mood: '平静' });

    // Removing an unreferenced variant is allowed; variants payload replaces the array.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: {
        baseRevision: rev,
        variants: [{
          id: 'var_rain00000001',
          name: '雨夜 红雨衣',
          description: '红色雨衣',
          facetValues: { outfit: '红色雨衣', mood: '紧张' },
          referenceImageMediaIds: [m1, m0],
        }],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.deepEqual(patched.data.asset.variants.map((variant) => variant.id), ['var_rain00000001']);
    assert.deepEqual(patched.data.asset.variantUsage, { var_rain00000001: { projects: 0, shots: 0 } });

    // POST /assets also accepts the new optional fields (no media yet → empty ref sets only).
    const createdWithConfigs = await api('POST', '/assets', {
      json: {
        kind: 'character',
        name: '带配置的新资产',
        tags: ['  新 标签  ', 'NEW', 'new'],
        defaultReferenceImageMediaIds: [],
        variants: [{
          id: 'var_create000001',
          name: '初始配置',
          description: '初始描述',
          facetValues: { costume: '红色' },
          referenceImageMediaIds: [],
        }],
      },
    });
    assert.equal(createdWithConfigs.status, 201, createdWithConfigs.text);
    const createdAsset = createdWithConfigs.data.asset;
    assert.deepEqual(createdAsset.tags, ['新 标签', 'NEW']);
    assert.equal(createdAsset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(createdAsset.defaultReferenceImageMediaIds, []);
    assert.equal(createdAsset.variants.length, 1);
    assert.equal(createdAsset.variants[0].id, 'var_create000001');
    assert.equal(createdAsset.variants[0].facetValues.costume, '红色');
    assert.deepEqual(createdAsset.variantUsage, { var_create000001: { projects: 0, shots: 0 } });
    const createdBadRefs = await api('POST', '/assets', {
      json: {
        kind: 'character',
        name: '坏参考',
        variants: [{ id: 'var_create000002', name: '无图配置', referenceImageMediaIds: ['med_missing'] }],
      },
    });
    assert.equal(createdBadRefs.status, 400, createdBadRefs.text);
    const createdBadDefaultRefs = await api('POST', '/assets', {
      json: { kind: 'character', name: '坏默认参考', defaultReferenceImageMediaIds: ['med_missing'] },
    });
    assert.equal(createdBadDefaultRefs.status, 400, createdBadDefaultRefs.text);

    // Stale baseRevision → 409 with the current view (new fields included), no write.
    const conflict = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev - 1, tags: ['x'] } });
    assert.equal(conflict.status, 409, conflict.text);
    assert.equal(conflict.data.error.code, 'revision-conflict');
    assert.equal(conflict.data.error.details.currentRevision, rev);
    assert.equal(conflict.data.error.details.current.id, asset.id);
    assert.ok(Array.isArray(conflict.data.error.details.current.variants));
    assert.ok('defaultReferenceImageMediaIdsManual' in conflict.data.error.details.current);
    assert.ok('variantUsage' in conflict.data.error.details.current);
    raw = await host.store.readAsset(asset.id);
    assert.equal(raw.revision, rev);
    // Keep media refs referenced so no unused-variable confusion in future edits.
    assert.ok(m2);
  });
});

test('assets: variantUsage and deletion protection (409 variant-in-use, atomic, baseRevision not consumed)', async () => {
  await withApiApp(async ({ api, host }) => {
    const { asset, media } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 2 });
    const [m0, m1] = media.map((item) => item.id);
    const rainPayload = { id: 'var_rain00000001', name: '雨夜红雨衣', description: '红色雨衣', facetValues: {}, referenceImageMediaIds: [m1] };
    const otherPayload = { id: 'var_other0000001', name: '常服', description: '蓝色风衣', facetValues: {}, referenceImageMediaIds: [m0] };
    const unusedPayload = { id: 'var_unused000001', name: '未选配置', description: '未选', facetValues: {}, referenceImageMediaIds: [] };
    let patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [rainPayload, otherPayload, unusedPayload] },
    });
    assert.equal(patched.status, 200, patched.text);
    const rev = patched.data.asset.revision;

    // Two projects / three shots reference the variants.
    const p1 = await createProjectWithShots(
      api,
      [
        simpleShot({ id: 'sht_v1', characterIds: [asset.id], assetVariants: { [asset.id]: 'var_rain00000001' } }),
        simpleShot({ id: 'sht_v2', characterIds: [asset.id], assetVariants: { [asset.id]: 'var_rain00000001' } }),
      ],
      { title: '项目一' },
    );
    const p2 = await createProjectWithShots(
      api,
      [simpleShot({ id: 'sht_v3', characterIds: [asset.id], assetVariants: { [asset.id]: 'var_other0000001' } })],
      { title: '项目二' },
    );
    const view = await api('GET', `/assets/${asset.id}`);
    assert.equal(view.status, 200, view.text);
    assert.deepEqual(view.data.asset.variantUsage, {
      var_rain00000001: { projects: 1, shots: 2 },
      var_other0000001: { projects: 1, shots: 1 },
      var_unused000001: { projects: 0, shots: 0 },
    });
    assert.equal(view.data.asset.usage.length, 2);
    assert.equal(view.data.asset.usage.find((entry) => entry.projectId === p1.pid).shotIds.length, 2);
    const list = await api('GET', '/assets');
    assert.deepEqual(list.data.assets.find((entry) => entry.id === asset.id).variantUsage, view.data.asset.variantUsage);

    // Removing a referenced variant → 409; whole save rejected, nothing written.
    const baseBefore = await host.store.readAsset(asset.id);
    const blocked = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: rev, variants: [otherPayload, unusedPayload] },
    });
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.data.error.code, 'variant-in-use');
    assert.equal(blocked.data.error.details.assetId, asset.id);
    assert.equal(blocked.data.error.details.assetName, '林夏');
    assert.deepEqual(blocked.data.error.details.variants.map((entry) => [entry.variantId, entry.variantName, entry.projects, entry.shots, entry.projectIds, entry.shotIds]), [
      ['var_rain00000001', '雨夜红雨衣', 1, 2, [p1.pid], ['sht_v1', 'sht_v2']],
    ]);
    assert.ok(blocked.data.error.message.includes('雨夜红雨衣') && blocked.data.error.message.includes('2 个镜头'));
    let raw = await host.store.readAsset(asset.id);
    assert.equal(raw.revision, baseBefore.revision);
    assert.deepEqual(raw.variants.map((variant) => variant.id), ['var_rain00000001', 'var_other0000001', 'var_unused000001']);
    // Removing both referenced variants reports both and still writes nothing.
    const both = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: rev, variants: [] } });
    assert.equal(both.status, 409, both.text);
    assert.deepEqual(both.data.error.details.variants.map((entry) => entry.variantId).sort(), ['var_other0000001', 'var_rain00000001']);
    // Unreferenced variant can be removed immediately at the same baseRevision.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: rev, variants: [rainPayload, otherPayload] },
    });
    assert.equal(patched.status, 200, patched.text);
    assert.deepEqual(patched.data.asset.variants.map((variant) => variant.id), ['var_rain00000001', 'var_other0000001']);
    const revAfterUnusedDelete = patched.data.asset.revision;

    // Unselect in project 1 (baseRevision 2) → rain usage becomes 0; deletion then succeeds
    // even with the old asset baseRevision (the failed 409 did not consume it).
    const p1State = (await api('GET', `/projects/${p1.pid}`)).data;
    const cleared = p1State.project.shots.map((shot) => {
      const copy = { ...shot, assetVariants: {} };
      return copy;
    });
    const p1Patch = await api('PATCH', `/projects/${p1.pid}`, { json: { baseRevision: p1State.project.revision, shots: cleared } });
    assert.equal(p1Patch.status, 200, p1Patch.text);
    assert.deepEqual(p1Patch.data.project.shots.map((shot) => shot.assetVariants), [{}, {}]);
    const afterClear = (await api('GET', `/assets/${asset.id}`)).data.asset;
    assert.deepEqual(afterClear.variantUsage, {
      var_rain00000001: { projects: 0, shots: 0 },
      var_other0000001: { projects: 1, shots: 1 },
    });
    const deleteRain = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: revAfterUnusedDelete, variants: [otherPayload] },
    });
    assert.equal(deleteRain.status, 200, deleteRain.text);
    assert.equal(deleteRain.data.asset.revision, revAfterUnusedDelete + 1, 'one revision for the unused-variant delete, one for this save');
    assert.deepEqual(deleteRain.data.asset.variants.map((variant) => variant.id), ['var_other0000001']);
    assert.deepEqual(deleteRain.data.asset.variantUsage, { var_other0000001: { projects: 1, shots: 1 } });
    assert.ok(!deleteRain.data.asset.variants.some((variant) => variant.id === 'var_rain00000001'));
    // The most recent unused delete is reflected in raw storage too.
    raw = await host.store.readAsset(asset.id);
    assert.ok(!raw.variants.some((variant) => variant.id === 'var_unused000001'));
    assert.equal(revAfterUnusedDelete, rev + 1);

    // The other variant is still referenced by project 2 → 409 until unselected there.
    const blockedOther = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: deleteRain.data.asset.revision, variants: [] } });
    assert.equal(blockedOther.status, 409, blockedOther.text);
    assert.deepEqual(blockedOther.data.error.details.variants.map((entry) => [entry.variantId, entry.projects, entry.shots, entry.projectIds, entry.shotIds]), [
      ['var_other0000001', 1, 1, [p2.pid], ['sht_v3']],
    ]);
    const p2State = (await api('GET', `/projects/${p2.pid}`)).data;
    const p2Patch = await api('PATCH', `/projects/${p2.pid}`, {
      json: { baseRevision: p2State.project.revision, shots: p2State.project.shots.map((shot) => ({ ...shot, assetVariants: {} })) },
    });
    assert.equal(p2Patch.status, 200, p2Patch.text);
    const deleteOther = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: deleteRain.data.asset.revision, variants: [] } });
    assert.equal(deleteOther.status, 200, deleteOther.text);
    assert.deepEqual(deleteOther.data.asset.variants, []);
    assert.deepEqual(deleteOther.data.asset.variantUsage, {});
    // Asset deletion protection itself is unchanged: shots still bind the asset, so it is not deletable.
    const assetDelete = await api('DELETE', `/assets/${asset.id}`);
    assert.equal(assetDelete.status, 409, assetDelete.text);
    assert.equal(assetDelete.data.error.code, 'asset-in-use');
  });
});

test('assets: default reference set manual/fallback, uploads, primary and media-delete cleanup', async () => {
  await withApiApp(async ({ api, host }) => {
    // 1) Fresh asset: no images → effective [] and not manually fixed.
    const char = await createSimpleAsset(api, 'character', '林夏');
    assert.deepEqual(char.defaultReferenceImageMediaIds, []);
    assert.equal(char.defaultReferenceImageMediaIdsManual, false);
    // First image (primary) becomes the effective default through the legacy fallback.
    let up = await uploadMedia(api, char.id, { filename: 'a.png', role: 'A', primary: true });
    assert.equal(up.status, 201, up.text);
    const a = up.data.media.id;
    let rev = up.data.asset.revision;
    assert.deepEqual(up.data.asset.defaultReferenceImageMediaIds, [a]);
    assert.equal(up.data.asset.defaultReferenceImageMediaIdsManual, false);
    // A second non-primary upload does not change the fallback.
    up = await uploadMedia(api, char.id, { filename: 'b.png', role: 'B' });
    const b = up.data.media.id;
    rev = up.data.asset.revision;
    assert.deepEqual(up.data.asset.defaultReferenceImageMediaIds, [a]);
    // Tag/description edits keep auto-follow and do NOT fix the default reference set.
    let patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, tags: ['主角'], description: '改描述' } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.equal(patched.data.asset.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(patched.data.asset.defaultReferenceImageMediaIds, [a]);
    let raw = await host.store.readAsset(char.id);
    assert.ok(!('defaultReferenceImageMediaIds' in raw), 'tag/description edits do not fix the default references');

    // 2) Manual fixation: array → manual (dedupe + order kept); [] → explicit none; null → back to fallback.
    patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: [b, a, b] } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.equal(patched.data.asset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(patched.data.asset.defaultReferenceImageMediaIds, [b, a]);
    raw = await host.store.readAsset(char.id);
    assert.deepEqual(raw.defaultReferenceImageMediaIds, [b, a]);
    // A new upload does not join a manually fixed set.
    up = await uploadMedia(api, char.id, { filename: 'c.png', role: 'C' });
    const c = up.data.media.id;
    rev = up.data.asset.revision;
    assert.equal(up.data.asset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(up.data.asset.defaultReferenceImageMediaIds, [b, a]);
    // Explicit [] (none) is preserved as manual.
    patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: [] } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.equal(patched.data.asset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(patched.data.asset.defaultReferenceImageMediaIds, []);
    raw = await host.store.readAsset(char.id);
    assert.deepEqual(raw.defaultReferenceImageMediaIds, []);
    // null clears the manual fixation → fallback to the legacy primary image.
    patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: null } });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    assert.equal(patched.data.asset.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(patched.data.asset.defaultReferenceImageMediaIds, [a]);
    raw = await host.store.readAsset(char.id);
    assert.ok(!('defaultReferenceImageMediaIds' in raw), 'null deletes the stored manual set');

    // 3) Primary change drives the fallback only when not manually fixed.
    let mediaPatch = await api('PATCH', `/assets/${char.id}/media/${b}`, { json: { baseRevision: rev, primary: true } });
    assert.equal(mediaPatch.status, 200, mediaPatch.text);
    rev = mediaPatch.data.asset.revision;
    assert.equal(mediaPatch.data.asset.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(mediaPatch.data.asset.defaultReferenceImageMediaIds, [b]);
    patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: [a, b] } });
    rev = patched.data.asset.revision;
    mediaPatch = await api('PATCH', `/assets/${char.id}/media/${c}`, { json: { baseRevision: rev, primary: true } });
    rev = mediaPatch.data.asset.revision;
    assert.equal(mediaPatch.data.asset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(mediaPatch.data.asset.defaultReferenceImageMediaIds, [a, b], 'manual set ignores primary changes');

    // Invalid sets → 400, no write.
    for (const value of ['x', [123], ['med_missing']]) {
      // eslint-disable-next-line no-await-in-loop
      const bad = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: value } });
      assert.equal(bad.status, 400, `${JSON.stringify(value)} → ${bad.text}`);
    }
    up = await uploadMedia(api, char.id, { mediaKind: 'audio', filename: 'voice.mp3', bytes: F.validMp3(), role: '参考音' });
    assert.equal(up.status, 201, up.text);
    rev = up.data.asset.revision;
    const audioId = up.data.media.id;
    const audioRef = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: [audioId] } });
    assert.equal(audioRef.status, 400, audioRef.text);
    const other = await createAssetWithImages(api, { kind: 'scene', name: '别处', images: 1 });
    const foreignRef = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: rev, defaultReferenceImageMediaIds: [other.media[0].id] } });
    assert.equal(foreignRef.status, 400, foreignRef.text);
    raw = await host.store.readAsset(char.id);
    assert.equal(raw.revision, rev, 'invalid reference sets never write');

    // 4) Media delete cleans manual default + variant arrays; absent fields stay fallback.
    const variantA = { id: 'var_clean0000001', name: '甲', description: 'A', facetValues: {}, referenceImageMediaIds: [b, c] };
    const variantB = { id: 'var_clean0000002', name: '乙', description: 'B', facetValues: {} }; // fallback
    const variantC = { id: 'var_clean0000003', name: '丙', description: 'C', facetValues: {}, referenceImageMediaIds: [] };
    patched = await api('PATCH', `/assets/${char.id}`, {
      json: { baseRevision: rev, defaultReferenceImageMediaIds: [a, b], variants: [variantA, variantB, variantC] },
    });
    assert.equal(patched.status, 200, patched.text);
    rev = patched.data.asset.revision;
    mediaPatch = await api('PATCH', `/assets/${char.id}/media/${b}`, { json: { baseRevision: rev, primary: true } });
    rev = mediaPatch.data.asset.revision;
    const deleted = await api('DELETE', `/assets/${char.id}/media/${b}`);
    assert.equal(deleted.status, 200, deleted.text);
    raw = await host.store.readAsset(char.id);
    assert.deepEqual(raw.defaultReferenceImageMediaIds, [a]);
    assert.deepEqual(raw.variants.find((variant) => variant.id === 'var_clean0000001').referenceImageMediaIds, [c]);
    assert.ok(!('referenceImageMediaIds' in raw.variants.find((variant) => variant.id === 'var_clean0000002')));
    assert.deepEqual(raw.variants.find((variant) => variant.id === 'var_clean0000003').referenceImageMediaIds, []);
    const dv = deleted.data.asset;
    assert.equal(dv.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(dv.defaultReferenceImageMediaIds, [a]);
    const dBy = new Map(dv.variants.map((variant) => [variant.id, variant]));
    assert.deepEqual(dBy.get('var_clean0000001').referenceImageMediaIds, [c]);
    assert.deepEqual(dBy.get('var_clean0000002').referenceImageMediaIds, [a], 'fallback variant follows the cleaned default set');
    assert.deepEqual(dBy.get('var_clean0000003').referenceImageMediaIds, []);
    assert.equal(dv.media.some((item) => item.id === b), false);
    assert.equal(dv.media.find((item) => item.id === a).primary, true, 'legacy primary fallback is reassigned on delete');

    // 5) Unfixed default asset follows primary reassignment on delete.
    const fallbackAsset = await createSimpleAsset(api, 'character', '回退资产');
    const f1Up = await uploadMedia(api, fallbackAsset.id, { filename: 'f1.png', role: 'F1', primary: true });
    const f1 = f1Up.data.media.id;
    const f2Up = await uploadMedia(api, fallbackAsset.id, { filename: 'f2.png', role: 'F2' });
    const f2 = f2Up.data.media.id;
    let fRev = f2Up.data.asset.revision;
    const fPatch = await api('PATCH', `/assets/${fallbackAsset.id}`, { json: { baseRevision: fRev, variants: [variantB] } });
    fRev = fPatch.data.asset.revision;
    const fDel = await api('DELETE', `/assets/${fallbackAsset.id}/media/${f1}`);
    assert.equal(fDel.status, 200, fDel.text);
    assert.equal(fDel.data.asset.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(fDel.data.asset.defaultReferenceImageMediaIds, [f2], 'unfixed default follows the new primary after delete');
    assert.deepEqual(fDel.data.asset.variants[0].referenceImageMediaIds, [f2]);

    // 6) Explicit [] stays [] after deleting its last image (default and variant).
    const noneAsset = await createSimpleAsset(api, 'character', '无参考资产');
    const nUp = await uploadMedia(api, noneAsset.id, { filename: 'n.png', role: 'N', primary: true });
    const nId = nUp.data.media.id;
    let nRev = nUp.data.asset.revision;
    const nPatch = await api('PATCH', `/assets/${noneAsset.id}`, {
      json: {
        baseRevision: nRev,
        defaultReferenceImageMediaIds: [],
        variants: [{ id: 'var_noneclean001', name: '无参考', description: '', facetValues: {}, referenceImageMediaIds: [nId] }],
      },
    });
    assert.equal(nPatch.status, 200, nPatch.text);
    nRev = nPatch.data.asset.revision;
    const nDel = await api('DELETE', `/assets/${noneAsset.id}/media/${nId}`);
    assert.equal(nDel.status, 200, nDel.text);
    assert.equal(nDel.data.asset.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(nDel.data.asset.defaultReferenceImageMediaIds, []);
    assert.deepEqual(nDel.data.asset.variants[0].referenceImageMediaIds, []);
    const nRaw = await host.store.readAsset(noneAsset.id);
    assert.deepEqual(nRaw.defaultReferenceImageMediaIds, []);
    assert.deepEqual(nRaw.variants[0].referenceImageMediaIds, []);

    // 7) Effective view arrays only include existing images (corrupt/legacy stored arrays are filtered in the view).
    const dirty = await createSimpleAsset(api, 'character', '脏数据');
    const dUp = await uploadMedia(api, dirty.id, { filename: 'd.png', role: 'D', primary: true });
    const dId = dUp.data.media.id;
    const dRaw = await host.store.readAsset(dirty.id);
    dRaw.defaultReferenceImageMediaIds = [dId, 'med_gone', dId];
    dRaw.variants = [{
      id: 'var_dirty0000001',
      name: '脏配置',
      description: '',
      facetValues: {},
      referenceImageMediaIds: ['med_gone', dId, dId],
    }];
    await host.store.writeAsset(dRaw);
    const dirtyView = (await api('GET', `/assets/${dirty.id}`)).data.asset;
    assert.equal(dirtyView.defaultReferenceImageMediaIdsManual, true);
    assert.deepEqual(dirtyView.defaultReferenceImageMediaIds, [dId], 'stored manual set is filtered to existing images, order kept');
    assert.deepEqual(dirtyView.variants[0].referenceImageMediaIds, [dId], 'explicit variant set is filtered/deduped to existing images');
  });
});

test('shots: assetVariants validation/cleanup, prompt-preview metadata, and legacy data compatibility', async () => {
  await withApiApp(async ({ api, host }) => {
    const { asset: char, media: charMedia } = await createAssetWithImages(api, {
      kind: 'character',
      name: '林夏',
      images: 2,
      description: '默认描述：蓝色风衣。',
    });
    const [m0, m1] = charMedia.map((item) => item.id);
    const rainPayload = {
      id: 'var_rain00000001',
      name: '雨夜红雨衣',
      description: '林夏穿红色雨衣。',
      facetValues: { costume: '红色雨衣' },
      referenceImageMediaIds: [m1],
    };
    const samePayload = {
      id: 'var_same00000001',
      name: '同内容配置',
      description: char.description,
      facetValues: {}, // all facet values stay at their defaults, matching the default config
      referenceImageMediaIds: [m0],
    };
    let patched = await api('PATCH', `/assets/${char.id}`, { json: { baseRevision: char.revision, variants: [rainPayload, samePayload] } });
    assert.equal(patched.status, 200, patched.text);
    const { asset: char2, media: char2Media } = await createAssetWithImages(api, { kind: 'character', name: '配角', images: 1 });
    const c2 = await api('PATCH', `/assets/${char2.id}`, {
      json: { baseRevision: char2.revision, variants: [{ id: 'var_otherchar001', name: '另一套', description: '', facetValues: {} }] },
    });
    assert.equal(c2.status, 200, c2.text);

    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_av0', characterIds: [char.id] })]);
    let state = (await api('GET', `/projects/${pid}`)).data;
    assert.deepEqual(state.project.shots[0].assetVariants, {}, 'new shots default to no non-default selections');
    const baseShot = state.project.shots[0];
    let rev = state.project.revision;

    // Valid selection: unbound keys are cleaned; binding order determines key order;
    // 'default'/''/null values are omitted.
    let shotA = {
      ...baseShot,
      id: 'sht_av1',
      characterIds: [char2.id, char.id],
      assetVariants: { [char.id]: 'var_rain00000001', ast_unbound: 'var_whatever', [char2.id]: 'var_otherchar001' },
    };
    let patch = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [shotA] } });
    assert.equal(patch.status, 200, patch.text);
    rev = patch.data.project.revision;
    assert.deepEqual(patch.data.project.shots[0].assetVariants, { [char2.id]: 'var_otherchar001', [char.id]: 'var_rain00000001' });
    assert.deepEqual(Object.keys(patch.data.project.shots[0].assetVariants), [char2.id, char.id], 'keys follow binding order');

    // Default markers clear the entry; unbound keys with arbitrary values are ignored.
    shotA = { ...shotA, assetVariants: { [char.id]: 'default', [char2.id]: '', ast_unbound: 5 } };
    patch = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [shotA] } });
    assert.equal(patch.status, 200, patch.text);
    rev = patch.data.project.revision;
    assert.deepEqual(patch.data.project.shots[0].assetVariants, {});
    shotA = { ...shotA, assetVariants: { [char.id]: null } };
    patch = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [shotA] } });
    assert.equal(patch.status, 200, patch.text);
    rev = patch.data.project.revision;
    assert.deepEqual(patch.data.project.shots[0].assetVariants, {});

    // Invalid selections → 400 and no project change.
    for (const assetVariants of [
      { [char.id]: 'var_missing0000' },
      { [char.id]: 'var_otherchar001' }, // another asset's variant id
      { [char.id]: 5 },
      [],
      'x',
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const bad = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [{ ...shotA, assetVariants }] } });
      assert.equal(bad.status, 400, `${JSON.stringify(assetVariants)} → ${bad.text}`);
      assert.equal(bad.data.error.code, 'bad-request');
    }
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, rev);

    // Set a valid selection for preview checks.
    shotA = { ...shotA, assetVariants: { [char.id]: 'var_rain00000001' } };
    patch = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: rev, shots: [shotA] } });
    assert.equal(patch.status, 200, patch.text);
    rev = patch.data.project.revision;
    assert.deepEqual(patch.data.project.shots[0].assetVariants, { [char.id]: 'var_rain00000001' });

    // Prompt preview: top-level + compiled metadata; resolved L2/references; config name absent from prompts.
    const rainPreview = await api('POST', `/projects/${pid}/shots/sht_av1/prompt-preview`, { json: {} });
    assert.equal(rainPreview.status, 200, rainPreview.text);
    assert.deepEqual(rainPreview.data.assetSelections, rainPreview.data.compiled.assetSelections);
    const selections = rainPreview.data.assetSelections;
    assert.equal(selections.length, 2);
    assert.deepEqual(selections.map((entry) => [entry.assetId, entry.slot, entry.variantId, entry.variantName, entry.isDefault]), [
      [char2.id, 'character', null, '默认', true],
      [char.id, 'character', 'var_rain00000001', '雨夜红雨衣', false],
    ]);
    const rainSelection = selections[1];
    assert.equal(rainSelection.assetName, '林夏');
    assert.equal(rainSelection.assetKind, 'character');
    assert.equal(rainSelection.description, '林夏穿红色雨衣。');
    assert.equal(rainSelection.facets.find((facet) => facet.key === 'costume').value, '红色雨衣');
    assert.deepEqual(rainSelection.referenceImageMediaIds, [m1]);
    assert.ok(rainPreview.data.compiled.prompts.image.includes('林夏穿红色雨衣。'));
    assert.ok(rainPreview.data.compiled.prompts.image.includes('服装：红色雨衣'));
    assert.ok(!rainPreview.data.compiled.prompts.image.includes(char.description), 'default description is replaced');
    assert.ok(!rainPreview.data.compiled.prompts.image.includes('雨夜红雨衣'), 'config name is metadata only');
    assert.ok(!rainPreview.data.compiled.prompts.video.includes('雨夜红雨衣'));
    // Auto references: char2 default primary + char rain's explicit set (m1), binding order.
    assert.deepEqual(rainPreview.data.compiled.references.map((ref) => ref.mediaId), [char2Media[0].id, m1]);
    assert.equal(rainPreview.data.validator.canGenerate, true, JSON.stringify(rainPreview.data.validator.errors));
    assert.equal(rainPreview.data.compiled.fingerprintScheme, 'resolved-v1');

    // Switching to a config with identical resolved content → same prompt/fingerprint as default.
    const samePatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: rev, shots: [{ ...shotA, assetVariants: { [char.id]: 'var_same00000001' } }] },
    });
    assert.equal(samePatch.status, 200, samePatch.text);
    const samePreview = await api('POST', `/projects/${pid}/shots/sht_av1/prompt-preview`, { json: {} });
    assert.equal(samePreview.status, 200, samePreview.text);
    assert.equal(samePreview.data.assetSelections.find((entry) => entry.assetId === char.id).variantId, 'var_same00000001');
    const noSelectPatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: samePatch.data.project.revision, shots: [{ ...shotA, assetVariants: {} }] },
    });
    assert.equal(noSelectPatch.status, 200, noSelectPatch.text);
    const defaultPreview = await api('POST', `/projects/${pid}/shots/sht_av1/prompt-preview`, { json: {} });
    assert.equal(defaultPreview.status, 200, defaultPreview.text);
    assert.deepEqual(samePreview.data.compiled.prompts, defaultPreview.data.compiled.prompts);
    assert.equal(samePreview.data.compiled.inputFingerprint, defaultPreview.data.compiled.inputFingerprint);
    assert.deepEqual(defaultPreview.data.assetSelections.map((entry) => [entry.variantId, entry.isDefault]), [[null, true], [null, true]]);
    assert.deepEqual(defaultPreview.data.compiled.references.map((ref) => ref.mediaId), [char2Media[0].id, m0]);
    assert.notEqual(rainPreview.data.compiled.inputFingerprint, defaultPreview.data.compiled.inputFingerprint);

    // Omitted assetVariants on an existing shot preserves the current selection; null clears it.
    const selPatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: noSelectPatch.data.project.revision, shots: [{ ...shotA, assetVariants: { [char.id]: 'var_rain00000001' } }] },
    });
    assert.equal(selPatch.status, 200, selPatch.text);
    const shotWithoutField = { ...selPatch.data.project.shots[0] };
    delete shotWithoutField.assetVariants;
    const preservePatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: selPatch.data.project.revision, shots: [{ ...shotWithoutField, description: '改描述保留配置' }] },
    });
    assert.equal(preservePatch.status, 200, preservePatch.text);
    assert.deepEqual(preservePatch.data.project.shots[0].assetVariants, { [char.id]: 'var_rain00000001' });
    const clearPatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: preservePatch.data.project.revision, shots: [{ ...preservePatch.data.project.shots[0], assetVariants: null }] },
    });
    assert.equal(clearPatch.status, 200, clearPatch.text);
    assert.deepEqual(clearPatch.data.project.shots[0].assetVariants, {});
    rev = clearPatch.data.project.revision;

    // Legacy / corrupt project data: missing assetVariants reads as {}; stale variant ids fall back
    // with a warning in preview and are cleaned on the next save.
    const currentProject = (await host.store.readProject(pid));
    const legacyShots = currentProject.shots.map((shot) => {
      const copy = { ...shot };
      delete copy.assetVariants;
      return copy;
    });
    await host.store.writeProject({ ...currentProject, shots: legacyShots });
    state = (await api('GET', `/projects/${pid}`)).data;
    assert.deepEqual(state.project.shots.map((shot) => shot.assetVariants), [{}]);
    const legacyPreview = await api('POST', `/projects/${pid}/shots/sht_av1/prompt-preview`, { json: {} });
    assert.equal(legacyPreview.status, 200, legacyPreview.text);
    assert.deepEqual(legacyPreview.data.assetSelections.map((entry) => [entry.variantId, entry.isDefault]), [[null, true], [null, true]]);
    // Corrupt in-disk selection (vanished variant): read keeps it; preview falls back + warns; PATCH cleans it.
    const corruptProject = await host.store.readProject(pid);
    corruptProject.shots[0].assetVariants = { [char.id]: 'var_vanished000' };
    await host.store.writeProject(corruptProject);
    const corruptState = (await api('GET', `/projects/${pid}`)).data;
    assert.deepEqual(corruptState.project.shots[0].assetVariants, { [char.id]: 'var_vanished000' });
    const corruptPreview = await api('POST', `/projects/${pid}/shots/sht_av1/prompt-preview`, { json: {} });
    assert.equal(corruptPreview.status, 200, corruptPreview.text);
    assert.ok(corruptPreview.data.compiled.warnings.some((warning) => warning.code === 'variant-missing'));
    assert.deepEqual(corruptPreview.data.assetSelections.map((entry) => [entry.variantId, entry.isDefault]), [[null, true], [null, true]]);
    const corruptShot = corruptState.project.shots[0];
    delete corruptShot.assetVariants;
    const cleanedPatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: corruptState.project.revision, shots: [corruptShot] },
    });
    assert.equal(cleanedPatch.status, 200, cleanedPatch.text);
    assert.deepEqual(cleanedPatch.data.project.shots[0].assetVariants, {});

    // Legacy asset: no variants/default refs on disk → view and preview fall back to primary images.
    const legacyAssetCreate = await createSimpleAsset(api, 'character', '旧资产');
    const legacyUpload = await uploadMedia(api, legacyAssetCreate.id, { filename: 'legacy.png', role: '旧图', primary: true });
    const legacyMediaId = legacyUpload.data.media.id;
    const rawLegacy = await host.store.readAsset(legacyAssetCreate.id);
    delete rawLegacy.variants;
    delete rawLegacy.defaultReferenceImageMediaIds;
    await host.store.writeAsset(rawLegacy);
    const legacyAssetView = (await api('GET', `/assets/${legacyAssetCreate.id}`)).data.asset;
    assert.deepEqual(legacyAssetView.variants, []);
    assert.deepEqual(legacyAssetView.variantUsage, {});
    assert.equal(legacyAssetView.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(legacyAssetView.defaultReferenceImageMediaIds, [legacyMediaId]);
    const legacyAssetPatch = await api('PATCH', `/assets/${legacyAssetCreate.id}`, {
      json: { baseRevision: legacyAssetView.revision, tags: ['旧标签'] },
    });
    assert.equal(legacyAssetPatch.status, 200, legacyAssetPatch.text);
    assert.deepEqual(legacyAssetPatch.data.asset.variants, []);
    assert.equal(legacyAssetPatch.data.asset.defaultReferenceImageMediaIdsManual, false);
    assert.deepEqual(legacyAssetPatch.data.asset.defaultReferenceImageMediaIds, [legacyMediaId]);
    const legacyAssetRaw = await host.store.readAsset(legacyAssetCreate.id);
    assert.ok(!('defaultReferenceImageMediaIds' in legacyAssetRaw), 'saving tags does not fix the fallback references');
  });
});

test('durations plan: creative-layer input uses the selected variant config and never the config name', async () => {
  const plan = { plans: [{ index: 1, durationSec: 8, reason: '对白较长' }] };
  await withLlmApp({ responses: [JSON.stringify(plan)] }, async ({ api, llmFake }) => {
    const { asset: char, media } = await createAssetWithImages(api, {
      kind: 'character',
      name: '林夏',
      images: 2,
      description: '默认描述。',
    });
    const [m0, m1] = media.map((item) => item.id);
    const patched = await api('PATCH', `/assets/${char.id}`, {
      json: {
        baseRevision: char.revision,
        variants: [{
          id: 'var_rain00000001',
          name: '雨夜红雨衣',
          description: '红色雨衣描述。',
          facetValues: { costume: '红色雨衣' },
          referenceImageMediaIds: [m1],
        }],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    const { pid } = await createProjectWithShots(api, [
      simpleShot({
        id: 'sht_plan_var',
        characterIds: [char.id],
        durationMode: 'auto',
        plannedDurationSec: 6,
        assetVariants: { [char.id]: 'var_rain00000001' },
      }),
    ]);
    const response = await api('POST', `/projects/${pid}/durations/plan`, { json: { shotIds: ['sht_plan_var'] } });
    assert.equal(response.status, 200, response.text);
    assert.equal(llmFake.calls.length, 1);
    const prompt = llmFake.calls[0].messages[0].content[0].text;
    assert.ok(prompt.includes('红色雨衣描述。'), 'selected variant description is used');
    assert.ok(prompt.includes('服装：红色雨衣'), 'selected variant facet values are used');
    assert.ok(prompt.includes('参考图 1：角色「林夏」— 参考2（说明2）'), 'selected variant reference set is used');
    assert.ok(!prompt.includes('默认描述。'), 'default description is not mixed in');
    assert.ok(!prompt.includes('雨夜红雨衣'), 'config name is metadata only');
    assert.ok(!prompt.includes('[输出规格]'));
    assert.ok(!prompt.includes('目标时长'));
    assert.equal(response.data.plan[0].durationSec, 8);
    assert.equal(response.data.project.shots[0].plannedDurationSec, 8);
    assert.deepEqual(response.data.project.shots[0].assetVariants, { [char.id]: 'var_rain00000001' });
    assert.ok(m0);
  });
});

test('assets: default-facet auto-fill for a new config uses the shared facet default values', async () => {
  await withApiApp(async ({ api }) => {
    const created = await api('POST', '/assets', {
      json: {
        kind: 'character',
        name: '默认值资产',
        facets: [
          { key: 'costume', label: '服装', value: '蓝色风衣' },
          { key: 'mood', label: '情绪', value: '' },
        ],
      },
    });
    assert.equal(created.status, 201, created.text);
    const asset = created.data.asset;
    const patched = await api('PATCH', `/assets/${asset.id}`, {
      json: {
        baseRevision: asset.revision,
        variants: [
          { id: 'var_defaults00001', name: '空值配置', facetValues: {} },
          { id: 'var_defaults00002', name: '部分配置', facetValues: { mood: '紧张' } },
        ],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    const byId = new Map(patched.data.asset.variants.map((variant) => [variant.id, variant]));
    // The asset kind's default facets are appended on create, so every config
    // carries the full shared facet key set (custom defaults + kind defaults).
    assert.equal(byId.get('var_defaults00001').facetValues.costume, '蓝色风衣');
    assert.equal(byId.get('var_defaults00001').facetValues.mood, '');
    assert.equal(byId.get('var_defaults00001').facetValues.appearance, '', 'kind-default facets are auto-filled too');
    assert.equal(byId.get('var_defaults00002').facetValues.costume, '蓝色风衣');
    assert.equal(byId.get('var_defaults00002').facetValues.mood, '紧张');
    assert.equal(byId.get('var_defaults00002').facetValues.voice, '');
  });
});

test('assets: variant deletion and shot selection are serialized under the workspace lock', async () => {
  await withApiApp(async ({ api }) => {
    const { asset } = await createAssetWithImages(api, { kind: 'character', name: '竞态角色', images: 1 });
    const variantId = 'var_race00000001';
    let patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [{ id: variantId, name: '竞态配置', description: '', facetValues: {}, referenceImageMediaIds: [] }] },
    });
    assert.equal(patched.status, 200, patched.text);
    const assetRev = patched.data.asset.revision;
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_race_variant', characterIds: [asset.id] })]);
    assert.equal(project.revision, 2);
    // Fire the variant deletion and the shot selection concurrently. The store
    // mutex must serialize them; only two consistent outcomes are possible.
    const [assetPatch, projectPatch] = await Promise.all([
      api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: assetRev, variants: [] } }),
      api('PATCH', `/projects/${pid}`, {
        json: {
          baseRevision: project.revision,
          shots: [{ ...shot, assetVariants: { [asset.id]: variantId } }],
        },
      }),
    ]);
    const finalAsset = (await api('GET', `/assets/${asset.id}`)).data.asset;
    const finalProject = (await api('GET', `/projects/${pid}`)).data.project;
    const variantExists = finalAsset.variants.some((variant) => variant.id === variantId);
    const selected = finalProject.shots[0].assetVariants[asset.id] === variantId;
    if (variantExists) {
      // Project save committed first → deletion was rejected with 409; no dangling.
      assert.equal(projectPatch.status, 200, projectPatch.text);
      assert.equal(assetPatch.status, 409, assetPatch.text);
      assert.equal(assetPatch.data.error.code, 'variant-in-use');
      assert.equal(selected, true);
      assert.equal(finalAsset.variantUsage[variantId].shots, 1);
    } else {
      // Variant deletion committed first → the subsequent shot save was rejected (400); no dangling.
      assert.equal(assetPatch.status, 200, assetPatch.text);
      assert.equal(projectPatch.status, 400, projectPatch.text);
      assert.equal(selected, false);
      assert.deepEqual(finalProject.shots[0].assetVariants, {});
    }
  });
});

/* ── routing, the optional requestRejection hook, and input safety ───── */

test('api: optional requestRejection hook, unknown routes, methods, bad JSON, and oversized bodies', async () => {
  let reject = true;
  await withApiApp(
    async ({ api }) => {
      // Optional legacy/test hook: when a provided connection rejects, no route body is produced.
      const blocked = await api('GET', '/overview');
      assert.equal(blocked.status, 401);
      assert.equal(blocked.body.length, 0);
      reject = false;
      const allowed = await api('GET', '/overview');
      assert.equal(allowed.status, 200);

      // Unknown routes / methods.
      assert.equal((await api('GET', '/nope')).status, 404);
      assert.equal((await api('POST', '/overview', { json: {} })).status, 405);
      assert.equal((await api('PUT', '/projects')).status, 405);
      assert.equal((await api('GET', '/jobs/job_missing')).status, 404);
      assert.equal((await api('POST', '/jobs/job_missing/cancel', { json: {} })).status, 404);
      assert.equal((await api('POST', '/jobs/not-an-id/cancel', { json: {} })).status, 400);
      assert.equal((await api('DELETE', '/engine')).status, 405);
      assert.equal((await api('GET', '/assets/ast_missing/extra')).status, 404);

      // Malformed JSON and oversized JSON bodies.
      const badJson = await api('POST', '/projects', { body: '{not json', headers: { 'content-type': 'application/json' } });
      assert.equal(badJson.status, 400);
      assert.equal(badJson.data.error.code, 'invalid-json');
      const huge = await api('POST', '/projects', { json: { title: 'x'.repeat(4 * 1024 * 1024 + 32) } });
      assert.equal(huge.status, 400, huge.text.slice(0, 200));
      assert.equal(huge.data.error.code, 'payload-too-large');
    },
    {
      connection: { requestRejection: () => (reject ? 401 : undefined) },
    },
  );
  void reject;
});

test('api: path traversal and invalid IDs are rejected; generation media only serves registered files', async () => {
  await withApiApp(async ({ api, baseUrl }) => {
    const { asset, media } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });

    // Malformed IDs in every route shape.
    const badPaths = [
      ['GET', '/projects/..%2F..%2Fetc'],
      ['GET', '/projects/prj_..%2F..%2Fetc'],
      ['GET', '/projects/prj_x/status'],
      ['GET', '/assets/..%2Fassets'],
      ['GET', '/assets/ast_..%2F..%2Fetc'],
      ['DELETE', '/assets/ast_..'],
      ['GET', '/media/asset/ast_..%2F/med_x'],
      ['GET', '/media/asset/ast_x/med_..%2F..'],
      ['GET', `/media/asset/${asset.id}/..%2Fasset.json`],
      ['POST', `/assets/${asset.id}/media/med_..%2F/..`],
    ];
    // Only path shapes where the handler is reached should be 400; unknown routes may 404.
    for (const [method, routePath] of badPaths) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api(method, routePath, method === 'POST' ? { json: {} } : undefined);
      assert.ok([400, 404].includes(response.status), `${method} ${routePath} → ${response.status} ${response.text}`);
    }

    // Valid asset media still works.
    const ok = await rawRequest(baseUrl, 'GET', media[0].url, { raw: true });
    assert.equal(ok.status, 200);

    // Build a project and a fake generation directory to exercise the generation media route.
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_media' })]);
    const genId = `gen_${randomUUID()}`;
    const parsed = new URL(baseUrl);
    void parsed;
    // Write meta manually through the host's store by starting from a real generation flow is heavier;
    // instead verify unregistered files are rejected.
    const missing = await api('GET', `/media/generation/${pid}/sht_media/${genId}/clip.mp4`);
    assert.equal(missing.status, 404, missing.text);
    assert.equal(missing.data.error.code, 'generation-not-found');
    const badName = await api('GET', `/media/generation/${pid}/sht_media/${genId}/..%2Fmeta.json`);
    assert.ok([400, 404].includes(badName.status), badName.text);
    // An invalid project/shot/gen ID shape is a 400.
    const invalidId = await api('GET', `/media/generation/prj_bad!/sht_media/${genId}/clip.mp4`);
    assert.equal(invalidId.status, 400);
  });
});

test('media: parseRange unit behaviour', () => {
  assert.deepEqual(parseRange('bytes=0-3', 100), { start: 0, end: 3 });
  assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=90-200', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 });
  assert.deepEqual(parseRange('bytes=100-', 100), { invalid: true });
  assert.deepEqual(parseRange('bytes=5-2', 100), { invalid: true });
  assert.deepEqual(parseRange('bytes=-0', 100), { invalid: true });
  assert.equal(parseRange('items=0-3', 100), null);
  assert.equal(parseRange(undefined, 100), null);
});
