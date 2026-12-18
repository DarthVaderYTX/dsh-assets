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
