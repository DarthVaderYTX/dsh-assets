/** AI storyboard breakdown: parsing/normalization units and service flow (contract 7 / 9.1). */
import {
  test,
  assert,
  F,
  withApp,
  createProjectWithShots,
  simpleShot,
  makeSettings,
  makeAsset,
  makeProject,
  CRED_KEY,
  FAST_TIMING,
} from './host-harness.mjs';
import {
  extractJsonObject,
  checkBreakdownShape,
  buildBreakdownPlan,
  buildBreakdownUserPrompt,
  BREAKDOWN_SYSTEM_PROMPT,
} from '../src/host/breakdown.js';
import { DEFAULT_FACETS, normalizeName } from '../src/host/common.js';

const FIXED_NOW = () => new Date('2026-02-02T08:00:00.000Z');

function planFor({ value, project, assets = [], engine = {}, now = FIXED_NOW }) {
  return buildBreakdownPlan({
    value,
    project: project || makeProject({ script: '雨夜，林夏在天台撕信。', defaultDurationSec: 6 }),
    assets,
    settings: makeSettings(engine),
    now,
  });
}

function makeExistingAssets() {
  const linxia = makeAsset({
    id: 'ast_linxia',
    kind: 'character',
    name: '林夏',
    aliases: ['夏夏'],
    summary: '短发红衣女孩',
    description: '既有角色描述（不应被拆镜改写）',
    revision: 2,
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
  const roof = makeAsset({
    id: 'ast_roof',
    kind: 'scene',
    name: '雨夜天台',
    summary: '霓虹雨夜的天台',
    description: '既有场景描述',
    revision: 1,
    updatedAt: '2026-01-02T00:00:00.000Z',
  });
  const archived = makeAsset({
    id: 'ast_archived',
    kind: 'character',
    name: '旧角色',
    status: 'archived',
    description: '已归档角色',
  });
  const styleAsset = makeAsset({
    id: 'ast_style',
    kind: 'style',
    name: '霓虹风格',
    status: 'archived',
    description: '归档风格资产不应进入资产摘要',
  });
  return [linxia, roof, archived, styleAsset];
}

/* ── extraction & shape ──────────────────────────────────────────────── */

test('breakdown: JSON extraction tolerates fences and surrounding prose', () => {
  const value = { shots: [{ description: '镜头描述', text: '}{"nested":"braces"}' }], style: '冷色' };
  const raw = JSON.stringify(value);

  const direct = extractJsonObject(raw);
  assert.equal(direct.ok, true);
  assert.deepEqual(direct.value, value);

  const fenced = extractJsonObject(`好的，下面是结果：\n\`\`\`json\n${raw}\n\`\`\`\n希望有帮助。`);
  assert.equal(fenced.ok, true);
  assert.deepEqual(fenced.value, value);

  const prose = extractJsonObject(`拆镜结果如下：${raw} 以上。`);
  assert.equal(prose.ok, true);
  assert.deepEqual(prose.value, value);

  // Braces inside strings must not confuse the balanced scanner.
  const brace = extractJsonObject('前言 {"a":"}{","b":{"c":"x}"}} 后记');
  assert.equal(brace.ok, true);
  assert.equal(brace.value.a, '}{');
  assert.equal(brace.value.b.c, 'x}');

  assert.equal(extractJsonObject('').ok, false);
  assert.equal(extractJsonObject('这不是 JSON，也没有大括号。').ok, false);
  assert.equal(extractJsonObject('{broken json').ok, false);
});

test('breakdown: shape validation flags repairable problems', () => {
  const sample = F.sampleBreakdownValue();
  assert.deepEqual(checkBreakdownShape(sample), []);

  assert.ok(checkBreakdownShape(null).length > 0);
  assert.ok(checkBreakdownShape([]).length > 0);
  assert.ok(checkBreakdownShape({ shots: [] }).some((error) => error.includes('shots 不能为空')));
  assert.ok(checkBreakdownShape({ shots: 'x' }).some((error) => error.includes('shots 必须是非空数组')));
  assert.ok(
    checkBreakdownShape({ shots: [{ title: 'a', description: '   ' }] }).some((error) => error.includes('description')),
  );
  assert.ok(checkBreakdownShape({ shots: [{ description: 'ok' }], characters: 'x' }).some((error) => error.includes('characters 必须是数组')));
  assert.ok(
    checkBreakdownShape({ shots: [{ description: 'ok', characters: 'x', props: 1, dialogue: 'no' }] }).some((error) => error.includes('characters 必须是数组')),
  );
  assert.ok(checkBreakdownShape({ shots: [{ description: 'ok', scene: 3 }] }).some((error) => error.includes('scene')));
  assert.ok(checkBreakdownShape({ shots: [{ description: 'ok', durationSec: 'abc' }] }).some((error) => error.includes('durationSec')));
  assert.ok(checkBreakdownShape({ shots: ['not-object'] }).some((error) => error.includes('shots[0] 必须是对象')));
  // One usable shot among empty ones is acceptable (empty ones are dropped with warnings).
  assert.deepEqual(
    checkBreakdownShape({ shots: [{ description: '有描述' }, { description: ' ' }] }),
    [],
  );
});

test('breakdown: system prompt requires detailed video-ready descriptions that override presets', () => {
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('只输出一个 JSON 对象'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('description 必须详细、具体、可直接作为 AI 视频提示词使用'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('description 是最高创作优先级'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('必须在 description 中明确写出这些变化'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('覆盖资产预设'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('优先复用“现有资产”列表中的精确名称或别名'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('不要混入画面 description'));
  assert.ok(BREAKDOWN_SYSTEM_PROMPT.includes('不要输出 JSON 以外的任何内容'));
});

test('breakdown: user prompt includes script, constraints, style and up to 200 asset summaries', () => {
  const assets = makeExistingAssets();
  for (let index = 0; index < 205; index += 1) {
    assets.push(
      makeAsset({
        id: `ast_bulk_${index}`,
        kind: 'prop',
        name: `道具${index}`,
        updatedAt: `2026-01-${String((index % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
      }),
    );
  }
  const project = makeProject({ script: '雨夜，林夏在天台撕碎旧信。', style: '冷色电影感', defaultDurationSec: 6 });
  const prompt = buildBreakdownUserPrompt({ project, assets, settings: makeSettings() });
  assert.ok(prompt.includes('雨夜，林夏在天台撕碎旧信。'));
  assert.ok(prompt.includes('画面比例：16:9'));
  assert.ok(prompt.includes('可用单镜时长（秒）：4、5、6、7、8、9、10、11、12、13、14、15'));
  assert.ok(prompt.includes('项目默认时长：6 秒'));
  assert.ok(prompt.includes('项目风格：冷色电影感'));
  assert.ok(prompt.includes('- [character] 林夏｜别名：夏夏｜概要：短发红衣女孩'));
  assert.ok(prompt.includes('- [scene] 雨夜天台｜概要：霓虹雨夜的天台'));
  assert.ok(!prompt.includes('[character] 旧角色'), 'archived assets are not offered for reuse');
  assert.ok(!prompt.includes('霓虹风格'), 'archived assets are not offered for reuse');
  const assetLines = prompt.split('\n').filter((line) => line.startsWith('- ['));
  assert.equal(assetLines.length, 200, 'at most 200 existing assets are listed');
  assert.ok(prompt.includes('仅列出最近更新的 200 项'));

  // Without a project style the prompt marks it unspecified, and legacy durations are listed.
  const legacy = buildBreakdownUserPrompt({
    project: { ...project, style: '' },
    assets: [],
    settings: makeSettings({ videoModel: 'MiniMax-Hailuo-02' }),
  });
  assert.ok(legacy.includes('项目风格：（未指定，可在 style 中给出建议）'));
  assert.ok(legacy.includes('可用单镜时长（秒）：6、10'));
  assert.ok(legacy.includes('当前资产库为空'));
});

/* ── normalization plan ──────────────────────────────────────────────── */

test('breakdown plan: existing matching, candidate drafts, shot mappings, speakers, warnings', () => {
  const assets = makeExistingAssets();
  const value = {
    title: 'AI 建议标题（不覆盖项目标题）',
    style: '冷色电影感，胶片颗粒',
    characters: [
      { name: '林夏', summary: 'AI 改写概要', description: 'AI 改写描述' },
      { name: '新角色', summary: '新角色概要', description: '新角色详细设定' },
      { name: ' 新角色 ', summary: '', description: '重复候选的补充描述' },
      { name: '旧角色', summary: '', description: '归档同名不应匹配，应新建' },
    ],
    scenes: [
      { name: '雨夜天台', summary: 'x', description: 'y' },
      { name: '新场景', summary: '新场景概要', description: '新场景描述' },
    ],
    props: [
      { name: '旧信', summary: '', description: '' },
      { name: '', summary: '无名称', description: '应被忽略' },
    ],
    shots: [
      {
        title: '镜头一',
        description: '第一镜详细描述。',
        camera: '中景',
        durationSec: 6,
        characters: ['夏夏', '路人甲'],
        scene: '雨夜天台',
        props: ['旧信'],
        dialogue: [
          { speaker: '新角色', text: '你好。', delivery: '平静' },
          { speaker: null, text: '旁白一句。', delivery: '' },
          { speaker: '新角色', text: '   ', delivery: '' },
        ],
      },
      {
        title: '镜头二',
        description: '第二镜详细描述。',
        durationSec: 6,
        characters: ['林夏'],
        scene: '不存在的场景',
        props: ['新道具'],
        dialogue: [{ speaker: '幽灵', text: '喂？', delivery: '疑惑' }],
      },
      { title: '空镜头', description: '   ', durationSec: 6 },
    ],
  };
  const project = makeProject({ title: '我的项目标题', script: '剧本', style: '', defaultDurationSec: 6 });
  const plan = planFor({ value, project, assets });

  assert.equal(plan.ok, true, plan.errors.join('; '));
  assert.equal(plan.shots.length, 2);
  assert.ok(plan.style.includes('冷色电影感'));
  assert.notEqual(plan.style, '');

  // Existing assets are matched, never rewritten; unmatched candidates become draft assets.
  const newNames = plan.newAssets.map((asset) => `${asset.kind}:${asset.name}`);
  assert.ok(!newNames.includes('character:林夏'), 'existing character is not recreated');
  assert.ok(!newNames.includes('scene:雨夜天台'), 'existing scene is not recreated');
  assert.ok(newNames.includes('character:新角色'));
  assert.ok(newNames.includes('scene:新场景'));
  assert.ok(newNames.includes('prop:旧信'));
  assert.ok(newNames.includes('character:路人甲'), 'unknown shot reference becomes an empty draft');
  assert.ok(newNames.includes('scene:不存在的场景'));
  assert.ok(newNames.includes('prop:新道具'));
  assert.ok(newNames.includes('character:旧角色'), 'archived assets are not matched; a new draft is created');
  assert.ok(!newNames.includes('prop:'), 'candidates without a name are ignored');
  // Duplicate candidate → one draft, first non-empty description wins.
  const newChar = plan.newAssets.filter((asset) => asset.name === '新角色');
  assert.equal(newChar.length, 1);
  assert.equal(newChar[0].description, '新角色详细设定');
  assert.equal(newChar[0].summary, '新角色概要');
  for (const asset of plan.newAssets) {
    assert.equal(asset.status, 'draft');
    assert.equal(asset.revision, 1);
    assert.deepEqual(asset.aliases, []);
    assert.deepEqual(asset.tags, []);
    assert.equal(asset.id.startsWith('ast_'), true);
    const expectedFacets = DEFAULT_FACETS[asset.kind] || [];
    assert.deepEqual(asset.facets, expectedFacets, `default facets for ${asset.kind}`);
  }
  const emptyDraft = plan.newAssets.find((asset) => asset.name === '路人甲');
  assert.equal(emptyDraft.description, '');
  assert.equal(emptyDraft.summary, '');

  // Asset lookup indexes for shots.
  const byKindName = new Map(plan.newAssets.map((asset) => [`${asset.kind}:${asset.name}`, asset]));
  const shot1 = plan.shots[0];
  const shot2 = plan.shots[1];
  assert.ok(shot1.id.startsWith('sht_'));
  assert.equal(shot1.generationMode, 'keyframe');
  assert.equal(shot1.durationMode, 'auto', 'AI breakdown produces auto-duration shots (M1.5)');
  assert.equal(shot2.durationMode, 'auto');
  assert.deepEqual(shot1.assetVariants, {}, 'AI breakdown uses the default config for every asset (M1.6)');
  assert.deepEqual(shot2.assetVariants, {});
  assert.deepEqual(shot1.extraAssetIds, []);
  assert.equal(shot1.referenceMediaIds, null);
  assert.equal(shot1.createdAt, '2026-02-02T08:00:00.000Z');
  // Shot 1: alias match 夏夏 → existing 林夏, unknown 路人甲 → draft, scene/prop mapped.
  assert.equal(shot1.characterIds[0], 'ast_linxia');
  assert.equal(shot1.characterIds[1], byKindName.get('character:路人甲').id);
  // Speaker 新角色 is not in shot characters → appended to characterIds.
  assert.equal(shot1.characterIds[2], byKindName.get('character:新角色').id);
  assert.equal(shot1.characterIds.length, 3);
  assert.equal(shot1.sceneId, 'ast_roof');
  assert.equal(shot1.propIds[0], byKindName.get('prop:旧信').id);
  assert.equal(shot1.title, '镜头一');
  assert.equal(shot1.description, '第一镜详细描述。');
  assert.equal(shot1.camera, '中景');
  assert.equal(shot1.dialogue.length, 2, 'blank dialogue text is filtered out');
  assert.match(shot1.dialogue[0].id, /^dlg_/);
  assert.equal(shot1.dialogue[0].speakerId, byKindName.get('character:新角色').id);
  assert.equal(shot1.dialogue[0].text, '你好。');
  assert.equal(shot1.dialogue[0].delivery, '平静');
  assert.equal(shot1.dialogue[1].speakerId, null, 'null speaker stays narration');
  assert.equal(shot1.dialogue[1].text, '旁白一句。');
  // Shot 2: unknown scene/prop drafts, unknown speaker → narration + warning, no appended character.
  assert.equal(shot2.characterIds.length, 1);
  assert.equal(shot2.characterIds[0], 'ast_linxia');
  assert.equal(shot2.sceneId, byKindName.get('scene:不存在的场景').id);
  assert.equal(shot2.propIds[0], byKindName.get('prop:新道具').id);
  assert.equal(shot2.dialogue[0].speakerId, null);
  assert.equal(shot2.dialogue[0].text, '喂？');

  // Warnings cover drafts, dropped empty shots, and unresolved speakers (strings in the API).
  const warnings = plan.warnings.join('\n');
  assert.ok(warnings.includes('已丢弃 1 个描述为空或格式无效的分镜'));
  assert.ok(warnings.includes('未匹配的character') || warnings.includes('未匹配的角色资产「新角色」'));
  assert.ok(warnings.includes('以空描述创建为草稿资产'));
  assert.ok(warnings.includes('无法关联到角色'));
  assert.ok(warnings.includes('「幽灵」'));
  assert.ok(!warnings.includes('新角色」无法关联'));
});

test('breakdown plan: name/alias matching normalizes whitespace, case, and punctuation', () => {
  assert.equal(normalizeName('  Lin Xia!  '), 'linxia');
  assert.equal(normalizeName('林 夏，'), '林夏');
  const assets = [
    makeAsset({ id: 'ast_lx', kind: 'character', name: 'Lin Xia', aliases: ['林 夏'] }),
    makeAsset({ id: 'ast_roof', kind: 'scene', name: '雨夜·天台' }),
  ];
  const value = {
    characters: [{ name: 'LIN XIA!!', summary: '', description: 'x' }],
    scenes: [{ name: '雨夜 天台', summary: '', description: 'y' }],
    shots: [
      {
        title: '匹配',
        description: '测试匹配。',
        durationSec: 6,
        characters: ['lin xia'],
        scene: '雨夜·天台',
        props: [],
        dialogue: [{ speaker: '林 夏', text: '嗯。' }],
      },
    ],
  };
  const plan = planFor({ value, assets });
  assert.equal(plan.ok, true, plan.errors.join('; '));
  assert.equal(plan.newAssets.length, 0, 'candidates matched existing assets via normalized names/aliases');
  assert.deepEqual(plan.shots[0].characterIds, ['ast_lx']);
  assert.equal(plan.shots[0].sceneId, 'ast_roof');
  assert.equal(plan.shots[0].dialogue[0].speakerId, 'ast_lx');
  assert.ok(!plan.warnings.some((warning) => warning.includes('无法关联')));
});

test('breakdown plan: durations normalize against the current video model', () => {
  const shot = (title, durationSec) => ({ title, description: '描述', durationSec, characters: [], scene: null, props: [], dialogue: [] });
  const value = { shots: [shot('六秒', 6), shot('二十秒', 20), shot('八秒', 8), shot('小数', 5.5), shot('非法', 'abc'), shot('缺省', undefined)] };

  // H3: 4–15s, default 6.
  const h3 = planFor({ value, project: makeProject({ defaultDurationSec: 6 }) });
  assert.deepEqual(h3.shots.map((item) => item.plannedDurationSec), [6, 6, 8, 6, 6, 6]);
  assert.ok(h3.warnings.some((warning) => warning.includes('二十秒') && warning.includes('20') && warning.includes('6')));
  assert.ok(h3.warnings.some((warning) => warning.includes('小数') && warning.includes('5.5')));
  assert.ok(!h3.warnings.some((warning) => warning.includes('缺省')));
  assert.ok(!h3.warnings.some((warning) => warning.includes('六秒')));

  // Legacy video: only 6/10s; project default 8 is not supported → first allowed (6).
  const legacyValue = { shots: [shot('八秒', 8), shot('十秒', 10), shot('六秒', 6), shot('十二秒', 12)] };
  const legacy = planFor({
    value: legacyValue,
    project: makeProject({ defaultDurationSec: 8 }),
    engine: { videoModel: 'MiniMax-Hailuo-02' },
  });
  assert.deepEqual(legacy.shots.map((item) => item.plannedDurationSec), [6, 10, 6, 6]);
  assert.ok(legacy.warnings.some((warning) => warning.includes('八秒') && warning.includes('8') && warning.includes('6')));
  assert.ok(legacy.warnings.some((warning) => warning.includes('十二秒') && warning.includes('12')));
  assert.ok(!legacy.warnings.some((warning) => warning.includes('十秒')));
  assert.ok(!legacy.warnings.some((warning) => warning.includes('六秒')));

  // H3-Max starts at 5s.
  const maxPlan = planFor({
    value: { shots: [shot('四秒', 4), shot('五秒', 5)] },
    project: makeProject({ defaultDurationSec: 6 }),
    engine: { videoModel: 'MiniMax-H3-Max' },
  });
  assert.deepEqual(maxPlan.shots.map((item) => item.plannedDurationSec), [6, 5]);
  assert.ok(maxPlan.warnings.some((warning) => warning.includes('四秒')));
});

test('breakdown plan: shot cap, empty descriptions, style fallback, fatal empty output', () => {
  const many = Array.from({ length: 101 }, (_, index) => ({
    title: `镜${index + 1}`,
    description: `第 ${index + 1} 个镜头的详细描述。`,
    durationSec: 6,
    characters: [],
    scene: null,
    props: [],
    dialogue: [],
  }));
  const capped = planFor({ value: { shots: many }, project: makeProject({ defaultDurationSec: 6 }) });
  assert.equal(capped.ok, true);
  assert.equal(capped.shots.length, 100);
  assert.ok(capped.warnings.some((warning) => warning.includes('101') && warning.includes('100')));

  const allEmpty = planFor({
    value: { shots: [{ title: 'a', description: ' ' }, { title: 'b' }] },
    project: makeProject({ defaultDurationSec: 6 }),
  });
  assert.equal(allEmpty.ok, false);
  assert.ok(allEmpty.errors.some((error) => error.includes('description')));

  // Style fallback only when the project style is empty; existing style wins.
  const withStyle = planFor({
    value: { style: 'AI 风格', shots: [{ description: '描述', durationSec: 6 }] },
    project: makeProject({ defaultDurationSec: 6, style: '用户已有风格' }),
  });
  assert.equal(withStyle.style, '用户已有风格');
  const withoutStyle = planFor({
    value: { style: 'AI 风格', shots: [{ description: '描述', durationSec: 6 }] },
    project: makeProject({ defaultDurationSec: 6, style: '   ' }),
  });
  assert.equal(withoutStyle.style, 'AI 风格');
  // Long AI style is clipped to 3000 chars with a warning.
  const longStyle = planFor({
    value: { style: '风'.repeat(3100), shots: [{ description: '描述', durationSec: 6 }] },
    project: makeProject({ defaultDurationSec: 6, style: '' }),
  });
  assert.equal(longStyle.style.length, 3000);
  assert.ok(longStyle.warnings.some((warning) => warning.includes('风格') && warning.includes('截断')));
});

/* ── service flow through the API ────────────────────────────────────── */

async function withBreakdownApp(options, fn) {
  const { responses = [], defaultSelection = { provider: 'deepseek-official', model: 'deepseek-v4' }, timing = {}, onCall } = options || {};
  const llmFake = F.createFakeLlm({ responses, defaultSelection, onCall });
  const creds = F.createFakeCredentials({ initial: CRED_KEY });
  return withApp(
    { llm: llmFake.llm, defaultModel: llmFake.defaultModel, credentials: creds.service, timing: { ...FAST_TIMING, ...timing } },
    (ctx) => fn({ ...ctx, llmFake, creds }),
  );
}

test('breakdown API: success replaces shots, backs up old shots, creates drafts, and is repeatable', async () => {
  const sample = F.sampleBreakdownValue();
  await withBreakdownApp({ responses: [JSON.stringify(sample)] }, async ({ api, host, llmFake }) => {
    const oldShot = simpleShot({ id: 'sht_old_shot', title: '旧分镜', description: '旧分镜描述，不应在新版本出现。' });
    const { pid } = await createProjectWithShots(api, [oldShot], { title: '保留的项目标题', style: '' });

    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 200, run.text);
    const state = run.data;
    assert.ok(Array.isArray(state.warnings));
    assert.equal(state.project.id, pid);
    assert.equal(state.project.title, '保留的项目标题', 'project.title is never changed by breakdown');
    assert.equal(state.project.revision, 3, 'PATCH made revision 2, breakdown makes revision 3');
    assert.equal(state.project.shots.length, 2);
    assert.ok(state.project.shots.every((shot) => shot.id !== 'sht_old_shot'));
    assert.ok(state.project.shots.every((shot) => /^sht_/.test(shot.id)));
    assert.ok(state.project.shots.every((shot) => shot.durationMode === 'auto'), 'breakdown shots default to auto duration');
    assert.ok(state.project.shots.every((shot) => JSON.stringify(shot.assetVariants) === '{}'), 'breakdown shots use default configs');
    assert.ok(state.project.style.includes('冷色电影感'), 'style filled when project style was empty');
    assert.equal(state.project.aspectRatio, '16:9');
    assert.equal(state.project.defaultDurationSec, 6);

    // Backup holds the old storyboard.
    assert.equal(state.backup.available, true);
    assert.equal(state.backup.shotCount, 1);
    const backup = await host.store.readLatestBackup(pid);
    assert.equal(backup.shots[0].id, 'sht_old_shot');
    assert.equal(backup.shots[0].description, oldShot.description);
    // Backup file exists on disk under backups/.
    const backupNames = await host.store.listBackupFiles(pid);
    assert.equal(backupNames.length, 1);
    assert.match(backupNames[0], /^storyboard-.*\.json$/);

    // Full library returned; drafts created with default facets.
    assert.ok(state.assets.length >= 4);
    const draft = state.assets.find((asset) => asset.name === '林夏');
    assert.ok(draft, '林夏 draft asset should exist');
    assert.equal(draft.status, 'draft');
    assert.equal(draft.kind, 'character');
    assert.ok(draft.description.length > 0);
    assert.deepEqual(draft.facets.map((facet) => facet.key), ['appearance', 'costume', 'personality', 'features', 'voice']);
    assert.ok(Array.isArray(draft.usage));
    assert.ok(draft.usage.length >= 1);
    assert.ok(state.generations[state.project.shots[0].id].length === 0);
    assert.ok(state.generations[state.project.shots[1].id].length === 0);
    assert.deepEqual(state.jobs, []);
    assert.ok(state.currentFingerprints[state.project.shots[0].id]);

    // Shot 1 mapped to assets and dialogue speaker.
    const first = state.project.shots[0];
    assert.equal(first.title, '雨夜天台');
    assert.equal(first.plannedDurationSec, 6);
    assert.equal(first.characterIds.length, 1);
    assert.equal(first.characterIds[0], draft.id);
    assert.ok(first.sceneId);
    assert.ok(first.propIds.length === 1);
    assert.equal(first.dialogue.length, 1);
    assert.equal(first.dialogue[0].speakerId, draft.id);
    assert.equal(first.dialogue[0].text, '都结束了。');
    // Shot 2 is 8s on H3 → valid.
    assert.equal(state.project.shots[1].plannedDurationSec, 8);

    // LLM was called once with the resolved default model and the system prompt.
    assert.equal(llmFake.calls.length, 1);
    const call = llmFake.calls[0];
    assert.equal(call.provider, 'deepseek-official');
    assert.equal(call.model, 'deepseek-v4');
    assert.equal(call.system, BREAKDOWN_SYSTEM_PROMPT);
    assert.equal(call.messages.length, 1);
    assert.equal(call.messages[0].role, 'user');
    assert.ok(call.messages[0].content[0].text.includes('雨夜，林夏在天台把信撕碎。'));
    assert.ok(call.signal, 'abort signal is passed to ctx.llm.stream');
    assert.ok(!JSON.stringify(call).includes(CRED_KEY), 'LLM request never carries the MiniMax key');

    // Re-run: existing drafts are matched by name, not duplicated; latest backup has 2 shots.
    const rerun = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(rerun.status, 200, rerun.text);
    assert.equal(rerun.data.assets.length, state.assets.length, 'draft assets are matched by name/alias on re-breakdown');
    assert.equal(rerun.data.project.shots.length, 2);
    assert.equal(rerun.data.backup.shotCount, 2);
    assert.equal(rerun.data.project.revision, 4);
    assert.notEqual(rerun.data.project.shots[0].id, first.id, 'new shot ids are allocated on each breakdown');

    // Restore uses the latest backup (the previous breakdown's shots) and keeps the backup file.
    const restored = await api('POST', `/projects/${pid}/restore-storyboard`, { json: {} });
    assert.equal(restored.status, 200, restored.text);
    assert.deepEqual(restored.data.project.shots.map((shot) => shot.id), state.project.shots.map((shot) => shot.id));
    assert.equal(restored.data.project.shots[0].title, '雨夜天台');
    assert.ok(restored.data.project.shots.every((shot) => shot.durationMode === 'auto'), 'restore keeps auto from the breakdown backup');
    assert.equal(restored.data.project.revision, 5);
    assert.equal(restored.data.backup.available, true);
    assert.equal(restored.data.backup.shotCount, 2);
    assert.equal(restored.data.project.title, '保留的项目标题');
    assert.equal(restored.data.project.style, state.project.style, 'restore does not change project style');
  });
});

test('breakdown API: explicit engine model setting takes precedence over the DSH default', async () => {
  await withBreakdownApp({ responses: [JSON.stringify(F.sampleBreakdownValue())] }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    // Configure a non-default DSH model on the engine page first.
    const engine = await api('PATCH', '/engine', { json: { model: { provider: 'other-provider', model: 'other-1' } } });
    assert.equal(engine.status, 200, engine.text);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 200, run.text);
    assert.equal(llmFake.calls.length, 1);
    assert.equal(llmFake.calls[0].provider, 'other-provider');
    assert.equal(llmFake.calls[0].model, 'other-1');
  });
});

test('breakdown API: invalid JSON triggers exactly one repair call and succeeds when repaired', async () => {
  const valid = JSON.stringify(F.sampleBreakdownValue());
  await withBreakdownApp({ responses: ['这不是 JSON，只是一段解释。', valid] }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 200, run.text);
    assert.equal(llmFake.calls.length, 2, 'one repair call');
    const repair = llmFake.calls[1];
    assert.equal(repair.system, BREAKDOWN_SYSTEM_PROMPT);
    const repairText = repair.messages[0].content[0].text;
    assert.ok(repairText.includes('上一次输出无法通过校验'));
    assert.ok(repairText.includes('校验错误'));
    assert.ok(repairText.includes('这不是 JSON，只是一段解释。'));
    assert.equal(run.data.project.shots.length, 2);
    assert.equal(run.data.backup.shotCount, 1);
  });
});

test('breakdown API: shape errors trigger repair; double failure leaves data untouched', async () => {
  // First response parses but has only empty descriptions → repair; second is valid.
  const badShape = JSON.stringify({ shots: [{ title: '空', description: ' ' }] });
  const valid = JSON.stringify(F.sampleBreakdownValue());
  await withBreakdownApp({ responses: [badShape, valid] }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 200, run.text);
    assert.equal(llmFake.calls.length, 2);
    assert.ok(llmFake.calls[1].messages[0].content[0].text.includes('description'));
  });

  // Both attempts invalid → 502, project and assets unchanged.
  await withBreakdownApp({ responses: ['not json at all', 'still not json'] }, async ({ api, host }) => {
    const oldShot = simpleShot({ id: 'sht_keep', description: '保留描述' });
    const { pid, project } = await createProjectWithShots(api, [oldShot]);
    const beforeAssets = (await api('GET', '/assets')).data.assets.length;
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'invalid-llm-output');
    const state = await api('GET', `/projects/${pid}`);
    assert.equal(state.status, 200);
    assert.equal(state.data.project.revision, project.revision);
    assert.deepEqual(state.data.project.shots.map((shot) => shot.id), ['sht_keep']);
    assert.equal(state.data.project.shots[0].description, '保留描述');
    assert.equal(state.data.backup, null);
    assert.equal((await api('GET', '/assets')).data.assets.length, beforeAssets);
    assert.equal((await host.store.listBackupFiles(pid)).length, 0);
  });

  // Repaired output still has an empty description → 502 without writes.
  await withBreakdownApp({ responses: [badShape, badShape] }, async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const before = await api('GET', `/projects/${pid}`);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'invalid-llm-output');
    const after = await api('GET', `/projects/${pid}`);
    assert.equal(after.data.project.revision, before.data.project.revision);
    assert.equal(after.data.project.shots.length, 1);
    assert.equal((await api('GET', '/assets')).data.assets.length, 0);
  });
});

test('breakdown API: configuration and script errors are reported without touching data', async () => {
  // No default model and no explicit engine model → 422.
  await withBreakdownApp({ responses: [JSON.stringify(F.sampleBreakdownValue())], defaultSelection: null }, async ({ api, llmFake }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 422, run.text);
    assert.equal(run.data.error.code, 'llm-model-missing');
    assert.equal(llmFake.calls.length, 0);
    const state = await api('GET', `/projects/${pid}`);
    assert.equal(state.data.project.shots.length, 1);
  });

  // Empty script → 400; oversized script → 400.
  await withBreakdownApp({ responses: [JSON.stringify(F.sampleBreakdownValue())] }, async ({ api }) => {
    const created = await api('POST', '/projects', { json: { title: '空剧本', script: '' } });
    const empty = await api('POST', `/projects/${created.data.project.id}/breakdown`, { json: {} });
    assert.equal(empty.status, 400, empty.text);
    assert.ok(empty.data.error.message.includes('剧本为空'));
    const big = await api('POST', '/projects', { json: { title: '长剧本', script: '剧'.repeat(12001) } });
    const tooLong = await api('POST', `/projects/${big.data.project.id}/breakdown`, { json: {} });
    assert.equal(tooLong.status, 400, tooLong.text);
    assert.ok(tooLong.data.error.message.includes('12000'));
  });

  // Provider configuration failure → 422; transient/provider failure → 502.
  await withBreakdownApp({ responses: [{ failure: { code: 'NO_ADAPTER', message: 'no adapter' } }] }, async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 422, run.text);
    assert.equal(run.data.error.code, 'llm-unavailable');
    assert.ok(run.data.error.message.includes('no adapter'));
  });
  await withBreakdownApp({ responses: [{ failure: { code: 'RATE_LIMIT', message: 'too many requests' } }] }, async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 502, run.text);
    assert.equal(run.data.error.code, 'llm-failed');
    assert.ok(run.data.error.message.includes('too many requests'));
  });
  await withBreakdownApp({ responses: [{ failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'too long' } }] }, async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 422, run.text);
    assert.equal(run.data.error.code, 'llm-context-exceeded');
  });
});

test('breakdown API: LLM timeout → 504 and no data writes', async () => {
  const onCall = async ({ request }) => {
    await new Promise((resolve) => {
      if (request.signal.aborted) resolve();
      else request.signal.addEventListener('abort', resolve, { once: true });
    });
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  await withBreakdownApp({ onCall, timing: { llmTimeoutMs: 80 } }, async ({ api }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    const before = await api('GET', `/projects/${pid}`);
    const run = await api('POST', `/projects/${pid}/breakdown`, { json: {} });
    assert.equal(run.status, 504, run.text);
    assert.equal(run.data.error.code, 'llm-timeout');
    const after = await api('GET', `/projects/${pid}`);
    assert.equal(after.data.project.revision, before.data.project.revision);
    assert.equal(after.data.project.shots.length, 1);
    assert.equal((await api('GET', '/assets')).data.assets.length, 0);
  });
});

test('breakdown API: a script edit during breakdown yields 409 script-changed with no writes', async () => {
  let patched = false;
  let apiRef = null;
  let pidRef = null;
  const onCall = async ({ request }) => {
    if (!patched) {
      patched = true;
      const patch = await apiRef('PATCH', `/projects/${pidRef}`, { json: { baseRevision: 1, script: '拆镜期间被修改的新剧本' } });
      assert.equal(patch.status, 200, patch.text);
    }
    return JSON.stringify(F.sampleBreakdownValue());
  };
  await withBreakdownApp({ onCall }, async ({ api }) => {
    apiRef = api;
    const created = await api('POST', '/projects', { json: { title: '并发剧本', script: '原始剧本内容' } });
    pidRef = created.data.project.id;
    const run = await api('POST', `/projects/${pidRef}/breakdown`, { json: {} });
    assert.equal(run.status, 409, run.text);
    assert.equal(run.data.error.code, 'script-changed');
    const state = await api('GET', `/projects/${pidRef}`);
    assert.equal(state.data.project.script, '拆镜期间被修改的新剧本');
    assert.equal(state.data.project.revision, 2);
    assert.equal(state.data.project.shots.length, 0);
    assert.equal((await api('GET', '/assets')).data.assets.length, 0);
    assert.equal((await api('GET', `/projects/${pidRef}/status`)).data.backup, null);
  });
});

test('restore API: cleans vanished asset/media references and preserves shot IDs', async () => {
  await withApp({ credentials: F.createFakeCredentials({ initial: CRED_KEY }).service }, async ({ api, host }) => {
    const created = await api('POST', '/assets', { json: { kind: 'character', name: '林夏', description: '角色' } });
    const char = created.data.asset;
    const upload = await api('POST', `/assets/${char.id}/media?mediaKind=image&filename=a.png&role=${encodeURIComponent('定妆照')}`, {
      body: F.validPng(32, 18),
      headers: { 'content-type': 'image/png' },
    });
    assert.equal(upload.status, 201, upload.text);
    const mediaId = upload.data.media.id;
    const { pid } = await createProjectWithShots(api, [simpleShot()]);
    // Hand-written backup referencing a live asset/media, a gone asset/media, and an invalid speaker.
    const keepId = 'sht_keep_me';
    const backupShots = [
      {
        id: keepId,
        title: '保留镜头',
        description: '保留描述',
        camera: '中景',
        plannedDurationSec: 6,
        sceneId: 'ast_gone_scene',
        characterIds: [char.id, 'ast_gone_char'],
        propIds: ['ast_gone_prop'],
        extraAssetIds: ['ast_gone_extra'],
        dialogue: [
          { id: 'dlg_keep', speakerId: char.id, text: '保留台词', delivery: '' },
          { id: 'dlg_gone', speakerId: 'ast_gone_char', text: '失效说话人', delivery: '' },
        ],
        generationMode: 'direct',
        referenceMediaIds: [mediaId, 'med_gone'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        // M1.5 backup shot with an explicit auto mode (kept across restore).
        id: 'sht_keep_auto',
        title: '自动时长镜头',
        description: '自动时长描述',
        camera: '',
        plannedDurationSec: 8,
        durationMode: 'auto',
        sceneId: null,
        characterIds: [],
        propIds: [],
        extraAssetIds: [],
        dialogue: [],
        generationMode: 'keyframe',
        referenceMediaIds: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    await host.store.writeBackup(pid, backupShots, new Date('2026-02-01T00:00:00.000Z'));

    const restored = await api('POST', `/projects/${pid}/restore-storyboard`, { json: {} });
    assert.equal(restored.status, 200, restored.text);
    const shot = restored.data.project.shots[0];
    assert.equal(shot.id, keepId, 'restored shots keep their original IDs');
    assert.deepEqual(shot.characterIds, [char.id]);
    assert.equal(shot.sceneId, null);
    assert.deepEqual(shot.propIds, []);
    assert.deepEqual(shot.extraAssetIds, []);
    assert.deepEqual(shot.referenceMediaIds, [mediaId]);
    assert.equal(shot.dialogue[0].speakerId, char.id);
    assert.equal(shot.dialogue[1].speakerId, null);
    assert.equal(shot.generationMode, 'direct');
    assert.equal(shot.durationMode, 'fixed', 'legacy backups without durationMode restore as fixed');
    assert.equal(restored.data.project.shots[1].durationMode, 'auto', 'auto duration mode survives backup/restore');
    assert.equal(restored.data.project.revision, 3);
    assert.equal(restored.data.backup.available, true);
    assert.equal(restored.data.backup.shotCount, 2);
    // restore without any backup → 404 no-backup.
    const fresh = await api('POST', '/projects', { json: { title: '无备份' } });
    const none = await api('POST', `/projects/${fresh.data.project.id}/restore-storyboard`, { json: {} });
    assert.equal(none.status, 404, none.text);
    assert.equal(none.data.error.code, 'no-backup');
  });
});

test('restore: assetVariants are preserved when valid and dangling selections are cleaned', async () => {
  await withApp(async ({ host, api }) => {
    const char = (await host.createAsset({ kind: 'character', name: '林夏' })).asset;
    const variantPatch = await host.patchAsset(char.id, {
      baseRevision: char.revision,
      variants: [{ id: 'var_rain00000001', name: '雨夜红雨衣', description: '红色雨衣', facetValues: {}, referenceImageMediaIds: [] }],
    });
    assert.equal(variantPatch.asset.variants.length, 1);
    const prop = (await host.createAsset({ kind: 'prop', name: '旧信' })).asset;
    const { pid } = await createProjectWithShots(api, [
      simpleShot({ id: 'sht_restore_v', characterIds: [char.id], propIds: [prop.id] }),
    ]);
    const backupShots = [
      {
        id: 'sht_bk_v1',
        title: '有效选择',
        description: '描述一',
        camera: '',
        plannedDurationSec: 6,
        durationMode: 'fixed',
        characterIds: [char.id],
        propIds: [prop.id],
        extraAssetIds: [],
        // var_rain is valid for char; var_missing is dangling for prop; ast_unbound is not bound.
        assetVariants: { [char.id]: 'var_rain00000001', [prop.id]: 'var_missing000', ast_unbound: 'var_x' },
        dialogue: [],
        generationMode: 'keyframe',
        referenceMediaIds: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        // Legacy backup shot without assetVariants → reads as default configs.
        id: 'sht_bk_v2',
        title: '旧数据',
        description: '描述二',
        camera: '',
        plannedDurationSec: 6,
        characterIds: [char.id],
        propIds: [],
        extraAssetIds: [],
        dialogue: [],
        generationMode: 'keyframe',
        referenceMediaIds: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        // Selection whose variant no longer exists → dropped silently on restore.
        id: 'sht_bk_v3',
        title: '被删配置',
        description: '描述三',
        camera: '',
        plannedDurationSec: 6,
        characterIds: [char.id],
        propIds: [],
        extraAssetIds: [],
        assetVariants: { [char.id]: 'var_deleted0000' },
        dialogue: [],
        generationMode: 'keyframe',
        referenceMediaIds: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    await host.store.writeBackup(pid, backupShots, new Date('2026-02-01T00:00:00.000Z'));
    const restored = await api('POST', `/projects/${pid}/restore-storyboard`, { json: {} });
    assert.equal(restored.status, 200, restored.text);
    const shots = restored.data.project.shots;
    assert.equal(shots.length, 3);
    assert.deepEqual(shots[0].assetVariants, { [char.id]: 'var_rain00000001' });
    assert.deepEqual(Object.keys(shots[0].assetVariants), [char.id], 'unbound and dangling keys are cleaned; binding order kept');
    assert.deepEqual(shots[1].assetVariants, {}, 'legacy backup shots default to the default config');
    assert.deepEqual(shots[2].assetVariants, {}, 'a selection whose variant disappeared is dropped on restore');
    // The restored valid selection is honored by the compiler/preview.
    const preview = await api('POST', `/projects/${pid}/shots/sht_bk_v1/prompt-preview`, { json: {} });
    assert.equal(preview.status, 200, preview.text);
    assert.equal(preview.data.assetSelections.find((entry) => entry.assetId === char.id).variantId, 'var_rain00000001');
    assert.ok(!preview.data.compiled.warnings.some((warning) => warning.code === 'variant-missing'));
    // Restore writes assetVariants for every shot; a later plain save keeps them.
    for (const shot of shots) {
      assert.equal(typeof shot.assetVariants, 'object');
      assert.ok(!Array.isArray(shot.assetVariants));
    }
  });
});

test('storage: only the newest five storyboard backups are retained', async () => {
  await withApp(async ({ host }) => {
    const project = await host.createProject({ title: '备份保留' });
    for (let index = 0; index < 7; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      await host.store.writeBackup(
        project.id,
        [{ id: `sht_backup_${index}`, title: `备份 ${index}` }],
        new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      );
    }
    const files = await host.store.listBackupFiles(project.id);
    assert.equal(files.length, 5, 'only the latest 5 backups are kept');
    const latest = await host.store.readLatestBackup(project.id);
    assert.equal(latest.shots[0].id, 'sht_backup_6');
    assert.equal(latest.createdAt, '2026-01-01T00:00:06.000Z');
    // Restore uses the newest backup and keeps the backup file in place.
    const restored = await host.restoreStoryboard(project.id);
    assert.equal(restored.project.shots[0].id, 'sht_backup_6');
    assert.equal(restored.backup.available, true);
    assert.equal(restored.backup.shotCount, 1);
    assert.equal((await host.store.listBackupFiles(project.id)).length, 5);
  });
});

test('breakdown service: caller abort stops the LLM call without writes', async () => {
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const onCall = async ({ request }) => {
    markStarted();
    await new Promise((resolve) => {
      if (request.signal.aborted) resolve();
      else request.signal.addEventListener('abort', resolve, { once: true });
    });
    const error = new Error('aborted');
    error.name = 'AbortError';
    throw error;
  };
  await withBreakdownApp({ onCall }, async ({ host }) => {
    const project = await host.createProject({ title: '中止测试', script: '雨夜，林夏在天台撕信。' });
    const controller = new AbortController();
    const pending = host.breakdownProject(project.id, { signal: controller.signal });
    await started;
    controller.abort();
    await assert.rejects(pending, (error) => error.status === 499 && error.code === 'client-aborted');
    const state = await host.getProjectState(project.id);
    assert.equal(state.project.revision, 1);
    assert.equal(state.project.shots.length, 0);
    assert.equal(state.backup, null);
    assert.equal((await host.listAssets()).assets.length, 0);
  });
});
