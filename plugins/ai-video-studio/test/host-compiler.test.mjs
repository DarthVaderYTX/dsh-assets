/** Prompt compiler, fingerprint, and validator unit tests (contract 6 / 9.1). */
import {
  test,
  assert,
  makeSettings,
  makeShot,
  makeAsset,
  makeProject,
  makeImageMedia,
  makeCompilerFixture,
} from './host-harness.mjs';
import {
  compileShot,
  computeInputFingerprint,
  computeResolvedInputFingerprint,
  FINGERPRINT_SCHEME,
  validateGeneration,
  buildDurationCreativeText,
  DURATION_CREATIVE_MAX_CHARS,
  DECLARATION_SHOT_OVER_ASSETS,
  DECLARATION_REFERENCES,
  FIRST_FRAME_INSTRUCTION,
  DIALOGUE_HEADER,
} from '../src/host/compiler.js';

/* ── compile: layering, priority, references ─────────────────────────── */

test('compiler: layers, priority order, from属 declarations and asset order', () => {
  const { project, shot, assetsById, settings, char } = makeCompilerFixture();
  const compiled = compileShot({ project, shot, assetsById, settings });

  assert.deepEqual(compiled.layers.map((layer) => layer.id), ['shot', 'assets', 'style', 'spec']);
  const [shotLayer, assetsLayer, styleLayer, specLayer] = compiled.layers;
  assert.ok(shotLayer.priority > assetsLayer.priority);
  assert.ok(assetsLayer.priority > styleLayer.priority);
  assert.ok(styleLayer.priority > specLayer.priority);
  assert.equal(shotLayer.title, '镜头要求｜最高优先级');
  assert.ok(shotLayer.content.includes(shot.description));
  assert.ok(shotLayer.content.includes('镜头语言：中景，缓慢推近'));
  assert.ok(shotLayer.content.includes(`[${DIALOGUE_HEADER}]`));
  assert.ok(shotLayer.content.includes('- 林夏：都结束了。（低声）'));
  assert.deepEqual(shotLayer.sources, ['shot.description', 'shot.camera', 'shot.dialogue']);

  assert.ok(assetsLayer.content.startsWith(DECLARATION_SHOT_OVER_ASSETS));
  assert.ok(assetsLayer.content.includes('【角色】林夏'));
  assert.ok(assetsLayer.content.includes('描述：25 岁，黑色长发，蓝色风衣'));
  assert.ok(assetsLayer.content.includes('外貌：黑色长发'));
  assert.ok(assetsLayer.content.includes('服装：蓝色风衣'));
  assert.ok(!assetsLayer.content.includes('说话方式'), 'empty facet values must not enter the prompt');
  // characters → scene → props → extra (style, other)
  const order = ['【角色】林夏', '【场景】雨夜天台', '【道具】旧信', '【风格】霓虹电影感', '【其他】透明雨伞'];
  const positions = order.map((label) => assetsLayer.content.indexOf(label));
  assert.ok(positions.every((position) => position >= 0), `missing asset block: ${positions}`);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.ok(assetsLayer.sources.includes(`asset:${char.id}@3`));

  assert.equal(styleLayer.content, project.style);
  assert.deepEqual(styleLayer.sources, ['project.style']);

  assert.ok(specLayer.content.includes('画面比例：16:9'));
  assert.ok(specLayer.content.includes('目标时长：6 秒'));
  assert.ok(specLayer.content.includes('生成方式：首帧驱动（keyframe）'));
  assert.ok(specLayer.content.includes('原生音频：禁用'));
  assert.equal(compiled.mode, 'keyframe');
  assert.equal(compiled.durationSec, 6);
  assert.equal(compiled.limits.imagePromptMax, 32000);
  assert.equal(compiled.limits.videoPromptMax, 7000);
  assert.equal(compiled.limits.maxImageReferences, 16);
  assert.equal(compiled.limits.maxVideoReferences, 9);
});

test('compiler: L1 is first and beats L2 presets; reference labels/order/URLs', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();
  const compiled = compileShot({ project, shot, assetsById, settings });

  // H3 refs: character primary → scene primary → style primary → other primary.
  assert.deepEqual(
    compiled.references.map((ref) => [ref.index, ref.mediaId, ref.assetKind]),
    [
      [1, 'med_char_primary', 'character'],
      [2, 'med_scene_primary', 'scene'],
      [3, 'med_style_primary', 'style'],
      [4, 'med_other_primary', 'other'],
    ],
  );
  assert.equal(compiled.references[0].assetName, '林夏');
  assert.equal(compiled.references[0].role, '定妆照');
  assert.equal(compiled.references[0].url, '/ai-video-api/media/asset/ast_char_linxia/med_char_primary');
  assert.equal(compiled.references[1].url, '/ai-video-api/media/asset/ast_scene_roof/med_scene_primary');

  const prompt = compiled.prompts.image;
  assert.ok(prompt.startsWith('[镜头要求｜最高优先级]'));
  assert.ok(prompt.includes(DECLARATION_SHOT_OVER_ASSETS));
  assert.ok(prompt.includes(DECLARATION_REFERENCES));
  assert.ok(prompt.includes('[参考图对应]'));
  assert.ok(prompt.includes('参考图 1：角色「林夏」— 定妆照'));
  assert.ok(prompt.includes('参考图 2：场景「雨夜天台」— 全景'));
  assert.ok(prompt.includes('参考图 3：风格「霓虹电影感」— 风格参考'));
  assert.ok(prompt.includes('参考图 4：其他「透明雨伞」— 参考图'));

  // Order: L1 → L2 → reference block → L3 → L0 spec.
  const order = [
    prompt.indexOf('[镜头要求｜最高优先级]'),
    prompt.indexOf('[绑定资产预设'),
    prompt.indexOf('[参考图对应]'),
    prompt.indexOf('[项目风格｜默认]'),
    prompt.indexOf('[输出规格]'),
  ];
  assert.ok(order.every((position) => position >= 0), `missing prompt section: ${order}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // L1 description precedes the conflicting preset description; reference block follows L2.
  assert.ok(prompt.indexOf('剪短了头发') < prompt.indexOf('黑色长发'));
  assert.ok(prompt.indexOf('[绑定资产预设') < prompt.indexOf('[参考图对应]'));
  assert.ok(prompt.indexOf('[参考图对应]') < prompt.indexOf('[项目风格｜默认]'));
  assert.ok(prompt.includes('画面比例：16:9'));
});

test('compiler: keyframe vs direct prompt composition', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();
  const keyframe = compileShot({ project, shot, assetsById, settings });
  assert.ok(keyframe.prompts.image.includes('[参考图对应]'));
  assert.ok(!keyframe.prompts.image.includes('[首帧生视频]'));
  assert.ok(!keyframe.prompts.video.includes('[参考图对应]'));
  assert.ok(keyframe.prompts.video.includes('[首帧生视频]'));
  assert.ok(keyframe.prompts.video.includes(FIRST_FRAME_INSTRUCTION));
  // Both prompts keep the full L1/L2/L3 text (no reference block in video).
  for (const prompt of [keyframe.prompts.image, keyframe.prompts.video]) {
    assert.ok(prompt.includes(shot.description));
    assert.ok(prompt.includes('【角色】林夏'));
    assert.ok(prompt.includes(project.style));
    assert.ok(prompt.includes('[输出规格]'));
  }
  assert.ok(keyframe.prompts.image.trimEnd().endsWith('原生音频：禁用（M1 不生成配音）'));
  assert.ok(keyframe.prompts.video.trimEnd().endsWith('原生音频：禁用（M1 不生成配音）'));

  const direct = compileShot({ project, shot: { ...shot, generationMode: 'direct' }, assetsById, settings });
  assert.equal(direct.mode, 'direct');
  assert.ok(direct.prompts.video.startsWith('[镜头要求｜最高优先级]'));
  assert.ok(direct.prompts.video.includes('[参考图对应]'));
  assert.ok(direct.prompts.video.includes('参考图 1：角色「林夏」— 定妆照'));
  assert.ok(!direct.prompts.video.includes('[首帧生视频]'));
  assert.ok(!direct.prompts.image.includes('[首帧生视频]'));
  assert.ok(direct.prompts.image.includes('[参考图对应]'));
  assert.ok(direct.prompts.image.includes(DECLARATION_SHOT_OVER_ASSETS));
  assert.ok(direct.prompts.image.includes(project.style));
  assert.equal(direct.durationSec, 6);
});

test('compiler: reference selection auto/explicit/empty and invalid media handling', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();

  // Auto (null) picks only primary images; a non-primary image is never auto-selected.
  const auto = compileShot({ project, shot, assetsById, settings });
  assert.ok(!auto.references.some((ref) => ref.mediaId === 'med_char_secondary'));
  assert.deepEqual(auto.warnings, []);

  // Explicit order is preserved and indexes are assigned in send order.
  const ordered = compileShot({
    project,
    shot: { ...shot, referenceMediaIds: ['med_scene_primary', 'med_char_secondary', 'med_other_primary'] },
    assetsById,
    settings,
  });
  assert.deepEqual(ordered.references.map((ref) => ref.mediaId), ['med_scene_primary', 'med_char_secondary', 'med_other_primary']);
  assert.deepEqual(ordered.references.map((ref) => ref.index), [1, 2, 3]);
  assert.equal(ordered.references[1].role, '表情参考');
  assert.equal(ordered.references[1].caption, '侧脸');
  assert.ok(ordered.prompts.image.includes('参考图 1：场景「雨夜天台」— 全景'));
  assert.ok(ordered.prompts.image.includes('参考图 2：角色「林夏」— 表情参考（侧脸）'));
  assert.ok(ordered.prompts.image.includes('参考图 3：其他「透明雨伞」— 参考图'));

  // Empty array = explicitly no reference images.
  const none = compileShot({ project, shot: { ...shot, referenceMediaIds: [] }, assetsById, settings });
  assert.equal(none.references.length, 0);
  assert.ok(!none.prompts.image.includes('[参考图对应]'));
  assert.ok(!none.prompts.video.includes('[参考图对应]'));
  assert.deepEqual(none.warnings, []);

  // Direct with empty references must not include the reference block in video either.
  const directNone = compileShot({
    project,
    shot: { ...shot, generationMode: 'direct', referenceMediaIds: [] },
    assetsById,
    settings,
  });
  assert.ok(!directNone.prompts.video.includes('[参考图对应]'));
  assert.ok(directNone.prompts.video.includes('[首帧生视频]') === false);

  // A media id not belonging to a bound asset is skipped with a compiler warning.
  const invalid = compileShot({
    project,
    shot: { ...shot, referenceMediaIds: ['med_nope', 'med_scene_primary'] },
    assetsById,
    settings,
  });
  assert.deepEqual(invalid.references.map((ref) => ref.mediaId), ['med_scene_primary']);
  assert.ok(invalid.warnings.some((warning) => warning.code === 'reference-media-invalid'));
});

test('compiler: missing and archived assets and dialogue speaker handling', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();

  const missing = compileShot({ project, shot: { ...shot, characterIds: ['ast_missing'] }, assetsById, settings });
  assert.ok(missing.warnings.some((warning) => warning.code === 'missing-asset' && warning.message.includes('ast_missing')));
  // Missing character does not break other references.
  assert.deepEqual(missing.references.map((ref) => ref.mediaId), ['med_scene_primary', 'med_style_primary', 'med_other_primary']);

  const archivedAssets = new Map(assetsById);
  archivedAssets.set('ast_char_linxia', { ...assetsById.get('ast_char_linxia'), status: 'archived' });
  const archived = compileShot({ project, shot, assetsById: archivedAssets, settings });
  assert.ok(archived.warnings.some((warning) => warning.code === 'archived-asset'));
  assert.ok(archived.prompts.image.includes('【角色】林夏'));
  assert.ok(archived.references.some((ref) => ref.mediaId === 'med_char_primary'));

  const unknownSpeaker = compileShot({
    project,
    shot: { ...shot, dialogue: [{ id: 'dlg_x', speakerId: 'ast_missing', text: '喂？', delivery: '' }] },
    assetsById,
    settings,
  });
  assert.ok(unknownSpeaker.warnings.some((warning) => warning.code === 'dialogue-speaker-unknown'));
  assert.ok(unknownSpeaker.prompts.image.includes('- 未知角色：喂？'));

  const narration = compileShot({
    project,
    shot: {
      ...shot,
      dialogue: [
        { id: 'dlg_n', speakerId: null, text: '那一夜雨很大。', delivery: '' },
        { id: 'dlg_e', speakerId: null, text: '   ', delivery: '' },
      ],
    },
    assetsById,
    settings,
  });
  assert.ok(narration.prompts.image.includes('- 旁白：那一夜雨很大。'));
  assert.ok(!narration.prompts.image.includes('旁白：   '), 'blank dialogue text is skipped');
});

/* ── fingerprint ─────────────────────────────────────────────────────── */

test('compiler: legacy revision fingerprint compatibility (computeInputFingerprint)', () => {
  const { project, shot, assetsById, settings, char, styleAsset } = makeCompilerFixture();
  const compiled = compileShot({ project, shot, assetsById, settings });
  // Legacy function is unchanged; it is kept for old generation records that
  // have no fingerprintScheme (and for compatibility checks).
  const legacy = computeInputFingerprint({ project, shot, assetsById });
  assert.match(legacy, /^[0-9a-f]{64}$/);
  assert.notEqual(legacy, compiled.inputFingerprint, 'new compilations use the resolved-v1 fingerprint');

  const fpWith = ({ project: p = project, shot: s = shot, assets: a = assetsById } = {}) =>
    computeInputFingerprint({ project: p, shot: s, assetsById: a });
  const changed = (overrides) => fpWith({ shot: { ...shot, ...overrides } });

  // Insensitive: title, project revision, model/settings, dialogue ids, shot timestamps.
  assert.equal(fpWith({ project: { ...project, title: '完全不同的标题' } }), legacy);
  assert.equal(fpWith({ project: { ...project, revision: 42, updatedAt: '2030-01-01T00:00:00.000Z' } }), legacy);
  assert.equal(fpWith({ shot: { ...shot, title: '改标题', createdAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z' } }), legacy);
  assert.equal(fpWith({ shot: { ...shot, dialogue: [{ id: 'dlg_other', speakerId: char.id, text: '都结束了。', delivery: '低声' }] } }), legacy);
  assert.equal(
    computeInputFingerprint({ project, shot, assetsById, settings: makeSettings({ videoModel: 'MiniMax-H3-Max', imageModel: 'image-01' }) }),
    legacy,
  );

  // Sensitive: shot content, bindings, dialogue, mode, reference selection.
  assert.notEqual(changed({ description: '林夏剪短头发，穿红色雨衣，把信点燃。' }), legacy);
  assert.notEqual(changed({ camera: '特写' }), legacy);
  assert.notEqual(changed({ plannedDurationSec: 8 }), legacy);
  assert.notEqual(changed({ generationMode: 'direct' }), legacy);
  assert.notEqual(changed({ referenceMediaIds: [] }), legacy);
  assert.notEqual(changed({ referenceMediaIds: ['med_scene_primary'] }), legacy);
  assert.notEqual(changed({ sceneId: null }), legacy);
  assert.notEqual(changed({ propIds: [] }), legacy);
  assert.notEqual(changed({ extraAssetIds: [styleAsset.id] }), legacy);
  assert.notEqual(changed({ characterIds: [] }), legacy);
  assert.notEqual(changed({ dialogue: [{ id: 'dlg_1', speakerId: char.id, text: '换一句台词。', delivery: '低声' }] }), legacy);
  assert.notEqual(changed({ dialogue: [{ id: 'dlg_1', speakerId: null, text: '都结束了。', delivery: '低声' }] }), legacy);
  assert.equal(changed({ durationMode: 'auto' }), legacy, 'durationMode was never part of the legacy fingerprint');

  // Legacy semantics: project aspect/style and the bound asset revision both
  // affect the old fingerprint (tags/config edits bump the revision).
  assert.notEqual(fpWith({ project: { ...project, aspectRatio: '9:16' } }), legacy);
  assert.notEqual(fpWith({ project: { ...project, style: '暖色胶片感' } }), legacy);
  const bumped = new Map(assetsById);
  bumped.set(char.id, { ...char, revision: char.revision + 1 });
  assert.notEqual(fpWith({ assets: bumped }), legacy);
  const retagged = new Map(assetsById);
  retagged.set(char.id, { ...char, tags: ['新标签'] });
  assert.equal(fpWith({ assets: retagged }), legacy, 'legacy fingerprint only sees the asset revision, not tags directly');
  const rekinded = new Map(assetsById);
  rekinded.set(char.id, { ...char, kind: 'other' });
  assert.notEqual(fpWith({ assets: rekinded }), legacy);
  const missing = new Map(assetsById);
  missing.delete(char.id);
  assert.notEqual(fpWith({ assets: missing }), legacy);
});

test('compiler: resolved content fingerprint (resolved-v1) covers only prompt content', () => {
  const { project, shot, assetsById, settings, char, styleAsset } = makeCompilerFixture();
  const compiled = compileShot({ project, shot, assetsById, settings });
  assert.equal(FINGERPRINT_SCHEME, 'resolved-v1');
  assert.equal(compiled.fingerprintScheme, 'resolved-v1');
  const fp = compiled.inputFingerprint;
  assert.match(fp, /^[0-9a-f]{64}$/);
  assert.equal(computeResolvedInputFingerprint({ project, shot, assetsById }), fp);

  const fpWith = ({ project: p = project, shot: s = shot, assets: a = assetsById } = {}) =>
    computeResolvedInputFingerprint({ project: p, shot: s, assetsById: a });
  const changed = (overrides) => fpWith({ shot: { ...shot, ...overrides } });
  const charWith = (overrides) => {
    const map = new Map(assetsById);
    map.set(char.id, { ...char, ...overrides });
    return map;
  };

  // Insensitive: titles, revisions, timestamps, model/settings, dialogue ids, durationMode.
  assert.equal(fpWith({ project: { ...project, title: '完全不同的标题', revision: 42, updatedAt: '2030-01-01T00:00:00.000Z' } }), fp);
  assert.equal(fpWith({ shot: { ...shot, title: '改标题', createdAt: '2030-01-01T00:00:00.000Z', updatedAt: '2030-01-01T00:00:00.000Z' } }), fp);
  assert.equal(fpWith({ shot: { ...shot, dialogue: [{ id: 'dlg_other', speakerId: char.id, text: '都结束了。', delivery: '低声' }] } }), fp);
  const otherSettings = makeSettings({ videoModel: 'MiniMax-H3-Max', imageModel: 'image-01' });
  assert.equal(compileShot({ project, shot, assetsById, settings: otherSettings }).inputFingerprint, fp, 'model/settings are not content');
  assert.equal(changed({ durationMode: 'auto' }), fp);

  // Insensitive: tags, aliases, summary, status, asset revision/updatedAt — none
  // of them reach the prompt.
  assert.equal(
    fpWith({ assets: charWith({ tags: ['主角', '雨夜'], aliases: ['新别名'], summary: '新概要', status: 'archived', revision: 99, updatedAt: '2030-01-01T00:00:00.000Z' }) }),
    fp,
  );
  // Insensitive: unselected variants (added or edited) and selected config's name.
  const rainVariant = {
    id: 'var_rain',
    name: '雨夜红雨衣',
    description: '林夏剪短头发，穿红色雨衣。',
    facetValues: { appearance: '黑色短发', costume: '红色雨衣', voice: '' },
    referenceImageMediaIds: ['med_char_secondary'],
  };
  const unusedVariant = {
    id: 'var_unused',
    name: '未选配置',
    description: '完全不同的未选配置描述',
    facetValues: { appearance: '金色长发', costume: '白色衬衫', voice: '高亢' },
    referenceImageMediaIds: ['med_char_secondary'],
  };
  assert.equal(fpWith({ assets: charWith({ variants: [unusedVariant] }) }), fp, 'adding an unselected variant does not change content');
  const withRain = charWith({ variants: [rainVariant] });
  const rainShot = { ...shot, assetVariants: { [char.id]: 'var_rain' } };
  const rainFp = fpWith({ shot: rainShot, assets: withRain });
  assert.notEqual(rainFp, fp, 'selecting a config with different resolved content changes the fingerprint');
  assert.equal(fpWith({ assets: charWith({ variants: [rainVariant, unusedVariant] }) }), fp, 'editing an unselected variant stays insensitive');
  assert.equal(fpWith({ shot: rainShot, assets: charWith({ variants: [rainVariant, { ...unusedVariant, description: '又改了一次' }] }) }), rainFp);
  assert.equal(
    fpWith({ shot: rainShot, assets: charWith({ variants: [{ ...rainVariant, name: '完全不同的配置名' }] }) }),
    rainFp,
    'config name is metadata, not prompt content',
  );
  // Insensitive: non-referenced media metadata; insensitive: trailing whitespace trimmed by the prompt.
  assert.equal(
    fpWith({
      assets: charWith({
        media: char.media.map((item) => (item.id === 'med_char_secondary' ? { ...item, role: '换角色', caption: '换说明' } : item)),
      }),
    }),
    fp,
    'unreferenced image metadata is not prompt content',
  );
  assert.equal(changed({ description: `${shot.description}   ` }), fp, 'prompt trims description');
  const noDialogue = { ...shot, dialogue: [] };
  assert.equal(
    fpWith({ shot: { ...noDialogue, dialogue: [{ id: 'dlg_x', speakerId: char.id, text: '   ', delivery: '低声' }] } }),
    fpWith({ shot: noDialogue }),
    'blank dialogue text is not printed into the prompt',
  );
  // Insensitive: empty facet values/labels are not printed.
  assert.equal(
    fpWith({ assets: charWith({ facets: char.facets.map((f) => (f.key === 'voice' ? { ...f, label: '语气', value: '   ' } : f)) }) }),
    fp,
    'empty facet values are not prompt content',
  );
  // Insensitive: a config with identical resolved content under a different id/name.
  const sameAsDefault = {
    id: 'var_same',
    name: '另一个名字',
    description: char.description,
    facetValues: { appearance: '黑色长发', costume: '蓝色风衣', voice: '' },
    referenceImageMediaIds: ['med_char_primary'],
  };
  assert.equal(
    fpWith({ shot: { ...shot, assetVariants: { [char.id]: 'var_same' } }, assets: charWith({ variants: [sameAsDefault] }) }),
    fp,
    'two configs with identical resolved content produce the same fingerprint',
  );
  // Insensitive: explicit vs auto reference mode producing the same actual list.
  const autoRefIds = compiled.references.map((ref) => ref.mediaId);
  assert.deepEqual(autoRefIds, ['med_char_primary', 'med_scene_primary', 'med_style_primary', 'med_other_primary']);
  assert.equal(fpWith({ shot: { ...shot, referenceMediaIds: autoRefIds } }), fp, 'raw reference selection mode is not part of the fingerprint');
  // Insensitive: config reference sets when explicit references override them.
  const explicitShot = { ...shot, referenceMediaIds: ['med_char_secondary'] };
  const explicitFp = fpWith({ shot: explicitShot, assets: withRain });
  assert.equal(
    fpWith({ shot: explicitShot, assets: charWith({ variants: [{ ...rainVariant, referenceImageMediaIds: [] }] }) }),
    explicitFp,
    'explicit reference selection overrides config reference sets',
  );

  // Sensitive: prompt content — L1, duration, mode, bindings, dialogue speakers/text, project aspect/style.
  assert.notEqual(changed({ description: '林夏剪短头发，穿红色雨衣，把信点燃。' }), fp);
  assert.notEqual(changed({ camera: '特写' }), fp);
  assert.notEqual(changed({ plannedDurationSec: 8 }), fp);
  assert.notEqual(changed({ generationMode: 'direct' }), fp);
  assert.notEqual(fpWith({ project: { ...project, aspectRatio: '9:16' } }), fp);
  assert.notEqual(fpWith({ project: { ...project, style: '暖色胶片感' } }), fp);
  assert.notEqual(changed({ sceneId: null }), fp);
  assert.notEqual(changed({ propIds: [] }), fp);
  assert.notEqual(changed({ extraAssetIds: [styleAsset.id] }), fp);
  assert.notEqual(changed({ characterIds: [] }), fp);
  assert.notEqual(changed({ dialogue: [{ id: 'dlg_1', speakerId: char.id, text: '换一句台词。', delivery: '低声' }] }), fp);
  assert.notEqual(changed({ dialogue: [{ id: 'dlg_1', speakerId: null, text: '都结束了。', delivery: '低声' }] }), fp, 'narration vs character speaker changes the prompt');
  // Sensitive: binding order (L2 order and automatic reference order).
  assert.notEqual(changed({ extraAssetIds: ['ast_other_umbrella', styleAsset.id] }), fp);
  // Sensitive: explicit reference list/order; referenced media role/caption.
  assert.notEqual(changed({ referenceMediaIds: [] }), fp);
  assert.notEqual(changed({ referenceMediaIds: ['med_scene_primary'] }), fp);
  assert.notEqual(changed({ referenceMediaIds: ['med_scene_primary', 'med_char_primary', 'med_style_primary', 'med_other_primary'] }), fp, 'reference order matters');
  assert.notEqual(
    fpWith({ assets: charWith({ media: char.media.map((item) => (item.id === 'med_char_primary' ? { ...item, role: '新角色', caption: '新说明' } : item)) }) }),
    fp,
    'referenced media role/caption are prompt content',
  );
  // Sensitive: resolved asset description, non-empty facet label/value, references.
  const withLabel = charWith({ facets: char.facets.map((f) => (f.key === 'costume' ? { ...f, label: '穿着' } : f)) });
  assert.notEqual(fpWith({ assets: withLabel }), fp, 'facet label for a non-empty value is prompt content');
  const withDesc = charWith({ description: '换一段描述' });
  assert.notEqual(fpWith({ assets: withDesc }), fp);
  const withDefaultRefs = charWith({ defaultReferenceImageMediaIds: ['med_char_secondary'] });
  const autoRefsFp = fpWith({ assets: withDefaultRefs });
  assert.notEqual(autoRefsFp, fp, 'default config reference set changes automatic references');
  const withManualSameRefs = charWith({ defaultReferenceImageMediaIds: ['med_char_primary'] });
  assert.equal(fpWith({ assets: withManualSameRefs }), fp, 'manual fixation with the same effective reference is equivalent');
  // Missing bound asset still changes the fingerprint (slot/id placeholder).
  const missing = new Map(assetsById);
  missing.delete(char.id);
  assert.notEqual(fpWith({ assets: missing }), fp);
});

test('compiler: named configs resolve L2, multi-image auto references, explicit overrides, metadata, and fallbacks', () => {
  const { project, shot, assetsById, settings, char, scene, prop, styleAsset, otherAsset } = makeCompilerFixture();
  const rainVariant = {
    id: 'var_rain',
    name: '雨夜红雨衣',
    description: '林夏剪短头发，穿红色雨衣，站在雨夜天台。',
    facetValues: { appearance: '黑色短发', costume: '红色雨衣', voice: '' },
    // Duplicate raw ids must be de-duplicated by effective-set resolution.
    referenceImageMediaIds: ['med_char_secondary', 'med_char_secondary'],
  };
  const fallbackVariant = {
    id: 'var_fallback',
    name: '回退默认参考',
    description: '回退描述',
    facetValues: { appearance: '黑色长发', costume: '蓝色风衣', voice: '' },
    // no referenceImageMediaIds → falls back to the default config effective set
  };
  const noneVariant = {
    id: 'var_none',
    name: '无自动参考',
    description: '无自动参考描述',
    facetValues: { appearance: '黑色长发', costume: '蓝色风衣', voice: '' },
    referenceImageMediaIds: [],
  };
  const assets = new Map(assetsById);
  assets.set(char.id, { ...char, variants: [rainVariant, fallbackVariant, noneVariant] });
  const select = (assetVariants, extra = {}) => ({ ...shot, assetVariants, ...extra });

  // Default config (no selection) still uses primary-image fallback references.
  const defaults = compileShot({ project, shot, assetsById: assets, settings });
  assert.deepEqual(defaults.references.map((r) => r.mediaId), [
    'med_char_primary',
    'med_scene_primary',
    'med_style_primary',
    'med_other_primary',
  ]);
  assert.deepEqual(
    defaults.assetSelections.map((entry) => [entry.slot, entry.assetId, entry.variantId, entry.variantName, entry.isDefault]),
    [
      ['character', char.id, null, '默认', true],
      ['scene', scene.id, null, '默认', true],
      ['prop', prop.id, null, '默认', true],
      ['extra', styleAsset.id, null, '默认', true],
      ['extra', otherAsset.id, null, '默认', true],
    ],
  );
  assert.deepEqual(defaults.assetSelections[0].referenceImageMediaIds, ['med_char_primary']);
  assert.equal(defaults.assetSelections[0].description, char.description);

  // Selected variant: L2 uses resolved description/facets, not the defaults.
  const rain = compileShot({ project, shot: select({ [char.id]: 'var_rain' }), assetsById: assets, settings });
  const rainAssetsLayer = rain.layers.find((layer) => layer.id === 'assets');
  assert.ok(rainAssetsLayer.content.includes('【角色】林夏'));
  assert.ok(rainAssetsLayer.content.includes('描述：林夏剪短头发，穿红色雨衣，站在雨夜天台。'));
  assert.ok(rainAssetsLayer.content.includes('外貌：黑色短发'));
  assert.ok(rainAssetsLayer.content.includes('服装：红色雨衣'));
  assert.ok(!rainAssetsLayer.content.includes('蓝色风衣'), 'default description/facet values are not mixed in');
  assert.ok(!rainAssetsLayer.content.includes('25 岁'), 'default description is replaced');
  // Config name is metadata only: never in layers/prompts, present in assetSelections.
  assert.ok(!rain.prompts.image.includes('雨夜红雨衣'));
  assert.ok(!rain.prompts.video.includes('雨夜红雨衣'));
  assert.ok(!rain.layers.map((layer) => layer.content).join('\n').includes('雨夜红雨衣'));
  assert.equal(rain.assetSelections[0].variantName, '雨夜红雨衣');
  // L1 remains first/highest priority; dialogue still uses the asset name.
  assert.ok(rain.prompts.image.indexOf(shot.description) < rain.prompts.image.indexOf('【角色】林夏'));
  assert.ok(rain.prompts.image.includes('- 林夏：都结束了。（低声）'));
  assert.deepEqual(rain.references.map((r) => r.mediaId), [
    'med_char_secondary',
    'med_scene_primary',
    'med_style_primary',
    'med_other_primary',
  ]);
  assert.equal(rain.references[0].assetName, '林夏');
  assert.equal(rain.references[0].role, '表情参考');
  assert.equal(rain.references[0].caption, '侧脸');
  assert.deepEqual(rain.assetSelections.map((entry) => [entry.slot, entry.assetId, entry.variantId, entry.isDefault]), [
    ['character', char.id, 'var_rain', false],
    ['scene', scene.id, null, true],
    ['prop', prop.id, null, true],
    ['extra', styleAsset.id, null, true],
    ['extra', otherAsset.id, null, true],
  ]);
  assert.deepEqual(rain.assetSelections[0].referenceImageMediaIds, ['med_char_secondary'], 'effective config set is deduped');
  assert.equal(rain.assetSelections[1].variantName, '默认');
  assert.equal(rain.assetSelections[1].referenceImageMediaIds[0], 'med_scene_primary');
  assert.equal(rain.assetSelections[1].description, scene.description);

  // Fallback variant (no referenceImageMediaIds) → default effective set (manual or primary).
  const fallback = compileShot({ project, shot: select({ [char.id]: 'var_fallback' }), assetsById: assets, settings });
  assert.equal(fallback.references[0].mediaId, 'med_char_primary');
  assert.deepEqual(fallback.assetSelections[0].referenceImageMediaIds, ['med_char_primary']);
  assert.equal(fallback.assetSelections[0].description, '回退描述');
  assert.equal(fallback.assetSelections[0].variantId, 'var_fallback');

  // Explicit empty set: this asset contributes no automatic references.
  const none = compileShot({ project, shot: select({ [char.id]: 'var_none' }), assetsById: assets, settings });
  assert.deepEqual(none.references.map((r) => r.mediaId), ['med_scene_primary', 'med_style_primary', 'med_other_primary']);
  assert.deepEqual(none.assetSelections[0].referenceImageMediaIds, []);

  // Manual default reference set (multi-image, in array order) is the fallback for variants without refs.
  const manualAssets = new Map(assets);
  manualAssets.set(char.id, {
    ...char,
    defaultReferenceImageMediaIds: ['med_char_secondary', 'med_char_primary'],
    variants: [rainVariant, fallbackVariant],
  });
  const fallbackManual = compileShot({ project, shot: select({ [char.id]: 'var_fallback' }), assetsById: manualAssets, settings });
  assert.deepEqual(
    fallbackManual.references.slice(0, 2).map((r) => r.mediaId),
    ['med_char_secondary', 'med_char_primary'],
    'variant fallback follows the default effective set (manual, order kept)',
  );
  const defaultManual = compileShot({ project, shot, assetsById: manualAssets, settings });
  assert.deepEqual(defaultManual.references.slice(0, 2).map((r) => r.mediaId), ['med_char_secondary', 'med_char_primary']);
  assert.deepEqual(defaultManual.assetSelections[0].referenceImageMediaIds, ['med_char_secondary', 'med_char_primary']);

  // Explicit referenceMediaIds override the config sets and may pick any bound-asset image.
  const explicit = compileShot({
    project,
    shot: select({ [char.id]: 'var_rain' }, { referenceMediaIds: ['med_char_primary', 'med_scene_primary'] }),
    assetsById: assets,
    settings,
  });
  assert.deepEqual(explicit.references.map((r) => r.mediaId), ['med_char_primary', 'med_scene_primary']);
  assert.ok(explicit.prompts.image.includes('描述：林夏剪短头发，穿红色雨衣'), 'L2 still uses the selected config');
  // Config reference set is still reported as metadata, even though explicit refs override it.
  assert.deepEqual(explicit.assetSelections[0].referenceImageMediaIds, ['med_char_secondary']);
  const explicitEmpty = compileShot({
    project,
    shot: select({ [char.id]: 'var_rain' }, { referenceMediaIds: [] }),
    assetsById: assets,
    settings,
  });
  assert.deepEqual(explicitEmpty.references, []);
  assert.ok(explicitEmpty.prompts.image.includes('参考图对应') === false);

  // Missing selected variant → fallback to default + warning; metadata reflects actual default.
  const missingVariant = compileShot({ project, shot: select({ [char.id]: 'var_gone' }), assetsById: assets, settings });
  const warning = missingVariant.warnings.find((entry) => entry.code === 'variant-missing');
  assert.ok(warning);
  assert.ok(warning.message.includes('林夏') && warning.message.includes('var_gone'));
  assert.deepEqual(missingVariant.assetSelections[0].variantId, null);
  assert.equal(missingVariant.assetSelections[0].isDefault, true);
  assert.equal(missingVariant.assetSelections[0].description, char.description);
  assert.deepEqual(missingVariant.references.map((r) => r.mediaId), defaults.references.map((r) => r.mediaId));
  const missingShot = select({ [char.id]: 'var_gone' });
  assert.equal(
    validateGeneration({ shot: missingShot, compiled: missingVariant, engine: settings.engine, hasApiKey: true }).canGenerate,
    true,
    'a missing variant falls back to default and is only a warning',
  );

  // assetVariants entries for unbound assets are ignored (no warning, no effect).
  const unbound = compileShot({
    project,
    shot: select({ ast_unbound: 'var_rain' }),
    assetsById: assets,
    settings,
  });
  assert.deepEqual(unbound.references.map((r) => r.mediaId), defaults.references.map((r) => r.mediaId));
  assert.ok(!unbound.warnings.some((entry) => entry.code === 'variant-missing'));
  assert.deepEqual(unbound.assetSelections.map((entry) => entry.variantId), defaults.assetSelections.map((entry) => entry.variantId));

  // Auto-duration creative text uses the resolved creative layers and references,
  // and never includes the config name or the L0 spec.
  const creative = buildDurationCreativeText({ shot: select({ [char.id]: 'var_rain' }), compiled: rain });
  assert.ok(creative.includes('林夏剪短头发，穿红色雨衣'));
  assert.ok(creative.includes('外貌：黑色短发'));
  assert.ok(creative.includes('参考图 1：角色「林夏」— 表情参考（侧脸）'));
  assert.ok(!creative.includes('雨夜红雨衣'));
  assert.ok(!creative.includes('[输出规格]'));
  assert.ok(!creative.includes('目标时长'));
});

test('compiler/validator: multi-image config reference sets count toward reference limits', () => {
  const media = Array.from({ length: 17 }, (_, index) =>
    makeImageMedia(`med_many_${String(index).padStart(2, '0')}`, { role: `参考${index + 1}`, primary: index === 0, caption: '' }),
  );
  const char = makeAsset({
    id: 'ast_many_images',
    kind: 'character',
    name: '多图角色',
    description: '多图描述',
    facets: [],
    media,
    variants: [
      {
        id: 'var_many_refs001',
        name: '全图配置',
        description: '全图描述',
        facetValues: {},
        referenceImageMediaIds: media.map((item) => item.id),
      },
      {
        id: 'var_few_refs0001',
        name: '少图配置',
        description: '少图描述',
        facetValues: {},
        referenceImageMediaIds: [media[0].id, media[1].id],
      },
    ],
  });
  const assetsById = new Map([[char.id, char]]);
  const project = makeProject({ aspectRatio: '16:9' });
  const settings = makeSettings();
  const manyShot = makeShot({ description: '镜头', characterIds: [char.id], assetVariants: { [char.id]: 'var_many_refs001' } });
  const many = compileShot({ project, shot: manyShot, assetsById, settings });
  assert.equal(many.references.length, 17, 'all effective config images are auto-selected in order');
  assert.deepEqual(many.references.map((ref) => ref.mediaId), media.map((item) => item.id));
  assert.ok(many.warnings.some((warning) => warning.code === 'reference-limit'));
  const keyframeValidation = validateGeneration({ shot: manyShot, compiled: many, engine: settings.engine, hasApiKey: true });
  assert.equal(keyframeValidation.canGenerate, false);
  assert.ok(keyframeValidation.errors.some((error) => error.includes('最多 16 张') && error.includes('17 张')));
  // Direct video: H3 video supports at most 9 references.
  const directShot = { ...manyShot, generationMode: 'direct' };
  const direct = compileShot({ project, shot: directShot, assetsById, settings });
  const directValidation = validateGeneration({ shot: directShot, compiled: direct, engine: settings.engine, hasApiKey: true });
  assert.equal(directValidation.canGenerate, false);
  assert.ok(directValidation.errors.some((error) => error.includes('最多 9 张') && error.includes('17 张')));
  // A subset config passes the keyframe reference limit.
  const fewShot = { ...manyShot, assetVariants: { [char.id]: 'var_few_refs0001' } };
  const few = compileShot({ project, shot: fewShot, assetsById, settings });
  assert.deepEqual(few.references.map((ref) => ref.mediaId), [media[0].id, media[1].id]);
  assert.ok(!few.warnings.some((warning) => warning.code === 'reference-limit'));
  assert.equal(validateGeneration({ shot: fewShot, compiled: few, engine: settings.engine, hasApiKey: true }).canGenerate, true);
});

/* ── truncation ──────────────────────────────────────────────────────── */

test('compiler: overlong prompts truncate from low priority, L1 last', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();
  const longStyle = '风格'.repeat(4000); // 8000 chars → video prompt overflow
  const withStyle = compileShot({ project: { ...project, style: longStyle }, shot, assetsById, settings });
  assert.ok(withStyle.prompts.video.length <= 7000);
  assert.ok(withStyle.prompts.image.length <= 32000);
  assert.ok(withStyle.warnings.some((warning) => warning.code === 'prompt-truncated'));
  assert.ok(!withStyle.warnings.some((warning) => warning.code === 'shot-truncated'));
  // L1 and L2 survive; the lowest-priority spec block and the style tail are cut.
  assert.ok(withStyle.prompts.video.includes(shot.description));
  assert.ok(withStyle.prompts.video.includes('【角色】林夏'));
  assert.ok(withStyle.prompts.video.includes('[首帧生视频]'));
  assert.ok(!withStyle.prompts.video.includes('[输出规格]'));
  assert.ok(!withStyle.prompts.video.includes(longStyle));
  // The image prompt still fits the full style.
  assert.ok(withStyle.prompts.image.includes(longStyle));
  assert.ok(withStyle.prompts.image.includes('[输出规格]'));

  // L1 alone overflow: shot is truncated last, everything lower is dropped, warning recorded.
  const longDescription = '林夏在雨夜天台把信撕碎。'.repeat(700); // 8400 chars
  const withDesc = compileShot({
    project: { ...project, style: '' },
    shot: { ...shot, description: longDescription, camera: '', dialogue: [] },
    assetsById,
    settings,
  });
  assert.ok(withDesc.prompts.video.length <= 7000);
  assert.ok(withDesc.prompts.video.startsWith('[镜头要求｜最高优先级]'));
  assert.ok(withDesc.prompts.video.includes('林夏在雨夜天台把信撕碎。'));
  assert.ok(withDesc.warnings.some((warning) => warning.code === 'prompt-truncated'));
  assert.ok(withDesc.warnings.some((warning) => warning.code === 'shot-truncated'));
  assert.ok(withDesc.prompts.image.length <= 32000);
  assert.ok(withDesc.prompts.image.includes(longDescription), 'L1 fits the bigger image budget');

  // Image prompt overflow (style > 32K) truncates the style before L1.
  const hugeStyle = '风'.repeat(33000);
  const huge = compileShot({ project: { ...project, style: hugeStyle }, shot, assetsById, settings });
  assert.ok(huge.prompts.image.length <= 32000);
  assert.ok(huge.prompts.video.length <= 7000);
  assert.ok(huge.warnings.some((warning) => warning.code === 'prompt-truncated'));
  assert.ok(huge.prompts.image.includes(shot.description));
  assert.ok(huge.prompts.image.includes('【角色】林夏'));
  assert.ok(!huge.prompts.image.includes('[输出规格]'));
});

/* ── validator ───────────────────────────────────────────────────────── */

function runValidator({ shot = null, settings = null, assetsById = null, hasApiKey = true } = {}) {
  const fixture = makeCompilerFixture();
  const useShot = shot || fixture.shot;
  const useSettings = settings || fixture.settings;
  const useAssets = assetsById || fixture.assetsById;
  const compiled = compileShot({ project: fixture.project, shot: useShot, assetsById: useAssets, settings: useSettings });
  const validator = validateGeneration({ shot: useShot, compiled, engine: useSettings.engine, hasApiKey });
  return { compiled, validator, fixture };
}

test('validator: key, description, duration, and model checks', () => {
  const ok = runValidator();
  assert.equal(ok.validator.canGenerate, true, JSON.stringify(ok.validator.errors));
  assert.deepEqual(ok.validator.errors, []);
  assert.deepEqual(ok.validator.warnings, []);

  const noKey = runValidator({ hasApiKey: false });
  assert.equal(noKey.validator.canGenerate, false);
  assert.ok(noKey.validator.errors.some((error) => error.includes('API Key')));

  const noDescription = runValidator({ shot: { ...makeCompilerFixture().shot, description: '   ' } });
  assert.equal(noDescription.validator.canGenerate, false);
  assert.ok(noDescription.validator.errors.some((error) => error.includes('分镜描述为空')));

  // H3 supports 4–15s.
  const tooLong = runValidator({ shot: { ...makeCompilerFixture().shot, plannedDurationSec: 20 } });
  assert.equal(tooLong.validator.canGenerate, false);
  assert.ok(tooLong.validator.errors.some((error) => error.includes('仅支持') && error.includes('4–15') && error.includes('20')));

  // Legacy video only supports 6/10s; keyframe mode still allows H3 image refs.
  const legacyVideo = makeSettings({ videoModel: 'MiniMax-Hailuo-02' });
  const legacy8 = runValidator({ settings: legacyVideo, shot: { ...makeCompilerFixture().shot, plannedDurationSec: 8 } });
  assert.equal(legacy8.validator.canGenerate, false);
  assert.ok(legacy8.validator.errors.some((error) => error.includes('6–10') && error.includes('8')));
  const legacy6 = runValidator({ settings: legacyVideo, shot: { ...makeCompilerFixture().shot, plannedDurationSec: 6 } });
  assert.equal(legacy6.validator.canGenerate, true, JSON.stringify(legacy6.validator.errors));

  // H3-Max starts at 5s.
  const maxVideo = makeSettings({ videoModel: 'MiniMax-H3-Max' });
  const max4 = runValidator({ settings: maxVideo, shot: { ...makeCompilerFixture().shot, plannedDurationSec: 4 } });
  assert.equal(max4.validator.canGenerate, false);
  assert.ok(max4.validator.errors.some((error) => error.includes('5–15')));
  const max5 = runValidator({ settings: maxVideo, shot: { ...makeCompilerFixture().shot, plannedDurationSec: 5 } });
  assert.equal(max5.validator.canGenerate, true, JSON.stringify(max5.validator.errors));

  // Empty models are configuration errors.
  const noModels = runValidator({ settings: makeSettings({ imageModel: '', videoModel: '' }) });
  assert.equal(noModels.validator.canGenerate, false);
  assert.ok(noModels.validator.errors.some((error) => error.includes('图片模型')));
  assert.ok(noModels.validator.errors.some((error) => error.includes('视频模型')));
});

test('validator: reference-image support and count limits', () => {
  const fixture = makeCompilerFixture();
  const legacyImage = makeSettings({ imageModel: 'image-01' });
  const legacyVideo = makeSettings({ videoModel: 'MiniMax-Hailuo-02' });

  // Keyframe + H3 image refs + legacy video is allowed (refs only in the image stage).
  const keyframeLegacyVideo = runValidator({ settings: legacyVideo });
  assert.equal(keyframeLegacyVideo.validator.canGenerate, true, JSON.stringify(keyframeLegacyVideo.validator.errors));

  // Keyframe + legacy image + refs → blocked.
  const keyframeLegacyImage = runValidator({ settings: legacyImage });
  assert.equal(keyframeLegacyImage.validator.canGenerate, false);
  assert.ok(keyframeLegacyImage.validator.errors.some((error) => error.includes('当前图片模型不支持参考图')));

  // ...but with references disabled it works.
  const keyframeLegacyImageNoRefs = runValidator({
    settings: legacyImage,
    shot: { ...fixture.shot, referenceMediaIds: [] },
  });
  assert.equal(keyframeLegacyImageNoRefs.validator.canGenerate, true, JSON.stringify(keyframeLegacyImageNoRefs.validator.errors));

  // Direct + legacy video + refs → blocked; without refs → allowed.
  const directLegacyVideo = runValidator({
    settings: legacyVideo,
    shot: { ...fixture.shot, generationMode: 'direct' },
  });
  assert.equal(directLegacyVideo.validator.canGenerate, false);
  assert.ok(directLegacyVideo.validator.errors.some((error) => error.includes('当前视频模型不支持参考图直出')));
  const directLegacyNoRefs = runValidator({
    settings: legacyVideo,
    shot: { ...fixture.shot, generationMode: 'direct', referenceMediaIds: [] },
  });
  assert.equal(directLegacyNoRefs.validator.canGenerate, true, JSON.stringify(directLegacyNoRefs.validator.errors));

  // Build one character asset with many images to exercise the count caps.
  const makeMulti = (count) => {
    const media = Array.from({ length: count }, (_, index) =>
      makeImageMedia(`med_multi_${index}`, { primary: index === 0, role: `参考${index + 1}` }),
    );
    const asset = makeAsset({ id: 'ast_multi', kind: 'character', name: '多图角色', media });
    const assets = new Map(fixture.assetsById);
    assets.set(asset.id, asset);
    const shot = makeShot({
      id: 'sht_multi',
      title: '多图镜头',
      description: '多图角色站在雨夜天台。',
      plannedDurationSec: 6,
      characterIds: [asset.id],
      referenceMediaIds: media.map((item) => item.id),
    });
    return { assets, shot };
  };

  // Direct video allows at most 9 reference images.
  const ten = makeMulti(10);
  const direct10 = runValidator({ settings: fixture.settings, assetsById: ten.assets, shot: { ...ten.shot, generationMode: 'direct' } });
  assert.equal(direct10.validator.canGenerate, false);
  assert.ok(direct10.validator.errors.some((error) => error.includes('最多 9 张') && error.includes('10')));
  assert.ok(direct10.compiled.warnings.some((warning) => warning.code === 'reference-limit'));

  // Keyframe image allows 16; 10 is fine, 17 is over.
  const keyframe10 = runValidator({ settings: fixture.settings, assetsById: ten.assets, shot: ten.shot });
  assert.equal(keyframe10.validator.canGenerate, true, JSON.stringify(keyframe10.validator.errors));
  const seventeen = makeMulti(17);
  const keyframe17 = runValidator({ settings: fixture.settings, assetsById: seventeen.assets, shot: seventeen.shot });
  assert.equal(keyframe17.validator.canGenerate, false);
  assert.ok(keyframe17.validator.errors.some((error) => error.includes('最多 16 张') && error.includes('17')));
  assert.ok(keyframe17.compiled.warnings.some((warning) => warning.code === 'reference-limit'));
});

test('validator: missing/archived assets, native-audio hint, truncation warnings', () => {
  const fixture = makeCompilerFixture();

  // Missing asset → error; archived → allowed with warning.
  const missingAssets = new Map(fixture.assetsById);
  missingAssets.delete(fixture.char.id);
  const missing = runValidator({
    assetsById: missingAssets,
    shot: { ...fixture.shot, referenceMediaIds: [] },
  });
  assert.equal(missing.validator.canGenerate, false);
  assert.ok(missing.validator.errors.some((error) => error.includes('分镜引用的资产不存在')));
  assert.equal(missing.compiled.references.length, 0);

  const archivedAssets = new Map(fixture.assetsById);
  archivedAssets.set(fixture.char.id, { ...fixture.char, status: 'archived' });
  const archived = runValidator({ assetsById: archivedAssets });
  assert.equal(archived.validator.canGenerate, true, JSON.stringify(archived.validator.errors));
  assert.ok(archived.validator.warnings.some((warning) => warning.includes('已归档')));

  // Native audio switch on a legacy video model is a warning only.
  const legacyAudio = runValidator({
    settings: makeSettings({ videoModel: 'MiniMax-Hailuo-02', videoGenerateAudio: true }),
    shot: { ...fixture.shot, referenceMediaIds: [] },
  });
  assert.equal(legacyAudio.validator.canGenerate, true);
  assert.ok(legacyAudio.validator.warnings.some((warning) => warning.includes('原生音频')));
  // H3 supports native audio: no warning.
  const h3Audio = runValidator({ settings: makeSettings({ videoGenerateAudio: true }) });
  assert.equal(h3Audio.validator.canGenerate, true);
  assert.ok(!h3Audio.validator.warnings.some((warning) => warning.includes('原生音频')));

  // Compiler truncation is a warning, not a generation error.
  // Trigger truncation directly (runValidator uses the fixture's empty-ish style).
  const project = { ...fixture.project, style: '风'.repeat(40000) };
  const compiled = compileShot({ project, shot: fixture.shot, assetsById: fixture.assetsById, settings: fixture.settings });
  const validator = validateGeneration({
    shot: fixture.shot,
    compiled,
    engine: fixture.settings.engine,
    hasApiKey: true,
  });
  assert.ok(compiled.warnings.some((warning) => warning.code === 'prompt-truncated'));
  assert.equal(validator.canGenerate, true, JSON.stringify(validator.errors));
  assert.ok(validator.warnings.some((warning) => warning.includes('截断')));
});

/* ── M1.5: durationMode validation & creative text ───────────────────── */

test('validator: auto duration is warning-only in preview and strict for creation', () => {
  const fixture = makeCompilerFixture();
  const autoShot = (overrides = {}) => ({ ...fixture.shot, durationMode: 'auto', ...overrides });
  const check = (shot, { preview = false, settings = fixture.settings } = {}) => {
    const compiled = compileShot({ project: fixture.project, shot, assetsById: fixture.assetsById, settings });
    return validateGeneration({ shot, compiled, engine: settings.engine, hasApiKey: true, preview });
  };

  // Preview: out-of-range current estimate is NOT blocking; warning carries the marker.
  const previewOver = check(autoShot({ plannedDurationSec: 20 }), { preview: true });
  assert.equal(previewOver.canGenerate, true, JSON.stringify(previewOver.errors));
  assert.deepEqual(previewOver.errors, []);
  assert.ok(previewOver.warnings.some((warning) => warning.includes('autoDurationPending')));
  assert.ok(previewOver.warnings.some((warning) => warning.includes('20') && warning.includes('重新估算')));
  assert.ok(previewOver.warnings.some((warning) => warning.includes('4–15')));

  // Creation/execution: same auto shot is strictly rejected with a re-estimate hint.
  const strictOver = check(autoShot({ plannedDurationSec: 20 }));
  assert.equal(strictOver.canGenerate, false);
  assert.deepEqual(strictOver.warnings, []);
  assert.equal(strictOver.errors.length, 1);
  assert.ok(strictOver.errors[0].includes('仅支持') && strictOver.errors[0].includes('4–15'));
  assert.ok(strictOver.errors[0].includes('自动时长') && strictOver.errors[0].includes('重新估算'));

  // Auto estimate inside the allowed range: no duration warning/error in either mode.
  for (const preview of [true, false]) {
    const okAuto = check(autoShot({ plannedDurationSec: 6 }), { preview });
    assert.equal(okAuto.canGenerate, true, JSON.stringify(okAuto.errors));
    assert.ok(!okAuto.warnings.some((warning) => warning.includes('autoDurationPending')));
  }

  // Fixed shots keep the strict error even in preview.
  const fixedPreview = check({ ...fixture.shot, durationMode: 'fixed', plannedDurationSec: 20 }, { preview: true });
  assert.equal(fixedPreview.canGenerate, false);
  assert.ok(fixedPreview.errors.some((error) => error.includes('仅支持') && error.includes('计划时长')));
  assert.ok(!fixedPreview.warnings.some((warning) => warning.includes('autoDurationPending')));

  // Legacy video (6/10s): auto 8s is warning-only in preview, strict at creation.
  const legacy = makeSettings({ videoModel: 'MiniMax-Hailuo-02' });
  const legacyPreview = check(autoShot({ plannedDurationSec: 8, referenceMediaIds: [] }), { preview: true, settings: legacy });
  assert.equal(legacyPreview.canGenerate, true, JSON.stringify(legacyPreview.errors));
  assert.ok(legacyPreview.warnings.some((warning) => warning.includes('autoDurationPending') && warning.includes('8')));
  const legacyStrict = check(autoShot({ plannedDurationSec: 8, referenceMediaIds: [] }), { settings: legacy });
  assert.equal(legacyStrict.canGenerate, false);
  assert.ok(legacyStrict.errors.some((error) => error.includes('6–10') && error.includes('重新估算')));

  // Preview relaxation only affects the duration check: other errors still block.
  const otherErrors = check(autoShot({ plannedDurationSec: 20, description: '   ' }), { preview: true });
  assert.equal(otherErrors.canGenerate, false);
  assert.ok(otherErrors.errors.some((error) => error.includes('分镜描述为空')));
  assert.ok(otherErrors.warnings.some((warning) => warning.includes('autoDurationPending')));
});

test('compiler: duration creative text uses L1/L2/references/L3, excludes output spec, and truncates from the tail', () => {
  const { project, shot, assetsById, settings } = makeCompilerFixture();
  const compiled = compileShot({ project, shot, assetsById, settings });
  const text = buildDurationCreativeText({ shot, compiled });

  assert.ok(text.includes('[镜头标题] 雨夜撕信'));
  assert.ok(text.includes('[镜头要求｜最高优先级]'));
  assert.ok(text.includes(shot.description));
  assert.ok(text.includes('镜头语言：中景，缓慢推近'));
  assert.ok(text.includes('- 林夏：都结束了。（低声）'));
  assert.ok(text.includes('【角色】林夏'));
  assert.ok(text.includes('【场景】雨夜天台'));
  assert.ok(text.includes('[参考图对应]'));
  assert.ok(text.includes('参考图 1：角色「林夏」— 定妆照'));
  assert.ok(text.includes('[项目风格｜默认]'));
  assert.ok(text.includes(project.style));
  // The L0 output spec (old duration/aspect/resolution/mode) must never be fed back.
  assert.ok(!text.includes('[输出规格]'));
  assert.ok(!text.includes('目标时长'));
  assert.ok(!text.includes('视频分辨率'));
  assert.ok(!text.includes('生成方式'));
  assert.ok(!text.includes('画面比例'));

  // A shot with no references omits the reference block.
  const noRefs = compileShot({ project, shot: { ...shot, referenceMediaIds: [] }, assetsById, settings });
  assert.ok(!buildDurationCreativeText({ shot, compiled: noRefs }).includes('[参考图对应]'));

  // Overlong input is cut from the tail: title + L1 survive, total stays ~1800.
  const longStyle = '风格'.repeat(3000);
  const longCompiled = compileShot({ project: { ...project, style: longStyle }, shot, assetsById, settings });
  const longText = buildDurationCreativeText({ shot, compiled: longCompiled });
  assert.ok(longText.length <= DURATION_CREATIVE_MAX_CHARS, `length ${longText.length}`);
  assert.ok(longText.includes('[镜头标题] 雨夜撕信'));
  assert.ok(longText.includes(shot.description));
  assert.ok(longText.includes('[镜头要求｜最高优先级]'));
  assert.ok(longText.includes('- 林夏：都结束了。（低声）'));
  assert.ok(!longText.includes(longStyle), 'style tail is truncated first');
  assert.ok(!longText.includes('[输出规格]'));
  assert.ok(longText.endsWith('…'));

  // Custom limit and a shot whose own L1 is huge: title + shot content stay first.
  const small = buildDurationCreativeText({ shot, compiled, maxChars: 260 });
  assert.ok(small.length <= 260);
  assert.ok(small.includes('[镜头标题] 雨夜撕信'));
  assert.ok(small.includes('[镜头要求｜最高优先级]'));
});
