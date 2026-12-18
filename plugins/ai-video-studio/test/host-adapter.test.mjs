/** MiniMax adapter tests against an injected fake fetch (contract 6.4 / 9.1). */
import { test, assert, F, makeSettings, FAST_TIMING } from './host-harness.mjs';
import {
  createMiniMaxProvider,
  ProviderCallError,
  extractErrorMessage,
  sniffImageFormat,
  sniffImageSize,
  toDataUri,
  assertRequestBodyFits,
  deriveCapabilities,
  isH3Video,
  isH3Image,
  videoSpec,
  imageSpec,
  DEFAULT_TIMING,
} from '../src/host/minimax.js';

const ENGINE = makeSettings().engine;
const KEY = 'sk-adapter-test-key';

function makeProvider(fake) {
  return createMiniMaxProvider({ fetch: fake.fetch, timing: FAST_TIMING });
}

/* ── capability derivation ───────────────────────────────────────────── */

test('adapter: model family detection and capability derivation', () => {
  // Contract 6.4 timing defaults.
  assert.equal(DEFAULT_TIMING.imageTimeoutMs, 600 * 1000);
  assert.equal(DEFAULT_TIMING.videoCreateTimeoutMs, 60 * 1000);
  assert.equal(DEFAULT_TIMING.videoQueryTimeoutMs, 60 * 1000);
  assert.equal(DEFAULT_TIMING.downloadTimeoutMs, 300 * 1000);
  assert.equal(DEFAULT_TIMING.pollIntervalMs, 5000);
  assert.equal(DEFAULT_TIMING.maxWaitMs, 20 * 60 * 1000);
  assert.deepEqual(DEFAULT_TIMING.retryDelaysMs, [1000, 2000, 4000]);

  assert.equal(isH3Video('MiniMax-H3'), true);
  assert.equal(isH3Video('MiniMax-H3-Max'), true);
  assert.equal(isH3Video('MiniMax-Hailuo-02'), false);
  assert.equal(isH3Image('MiniMax-H3-Image'), true);
  assert.equal(isH3Image('MiniMax-H3-Image-Highspeed'), true);
  assert.equal(isH3Image('image-01'), false);

  const h3 = deriveCapabilities(ENGINE);
  assert.deepEqual(h3.image, { referenceImages: true, areas: ['1K', '2K', '4K'] });
  assert.deepEqual(h3.video.allowedDurations, [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.equal(h3.video.referenceImages, true);
  assert.equal(h3.video.firstFrame, true);
  assert.equal(h3.video.nativeAudio, true);
  assert.deepEqual(h3.video.resolutions, ['768P', '2K']);
  assert.deepEqual(h3.aspectRatios, ['16:9', '9:16', '1:1']);

  const max = deriveCapabilities({ ...ENGINE, videoModel: 'MiniMax-H3-Max' });
  assert.equal(max.video.minDuration, 5);
  assert.deepEqual(max.video.allowedDurations, [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

  const legacy = deriveCapabilities({ ...ENGINE, imageModel: 'image-01', videoModel: 'MiniMax-Hailuo-02' });
  assert.deepEqual(legacy.image, { referenceImages: false, areas: [] });
  assert.equal(legacy.video.referenceImages, false);
  assert.equal(legacy.video.nativeAudio, false);
  assert.equal(legacy.video.firstFrame, true);
  assert.deepEqual(legacy.video.allowedDurations, [6, 10]);
  assert.deepEqual(legacy.video.resolutions, ['768P', '1080P']);
  assert.deepEqual(videoSpec('MiniMax-H3-Max').allowedDurations[0], 5);
  assert.deepEqual(imageSpec('MiniMax-H3-Image').areas, ['1K', '2K', '4K']);
});

test('adapter: data URI, image sniffing, error extraction, request size guard', () => {
  assert.equal(toDataUri({ buffer: Buffer.from('abc'), mime: 'image/png' }), 'data:image/png;base64,YWJj');
  assert.equal(toDataUri({ buffer: Buffer.from('abc'), ext: 'jpg' }), 'data:image/jpeg;base64,YWJj');
  assert.deepEqual(sniffImageSize(F.validPng(320, 200)), { width: 320, height: 200 });
  assert.deepEqual(sniffImageSize(F.validJpeg(320, 200)), { width: 320, height: 200 });
  assert.deepEqual(sniffImageSize(Buffer.from('not an image')), { width: 0, height: 0 });
  assert.equal(sniffImageFormat(F.validPng(8, 8)), 'png');
  assert.equal(sniffImageFormat(F.validJpeg(64, 36)), 'jpg');
  assert.equal(sniffImageFormat(F.validWav()), '');
  assert.equal(sniffImageFormat(Buffer.from('nope')), '');

  assert.equal(extractErrorMessage({ error: { message: 'H3 failure', type: 'x' } }), 'H3 failure');
  assert.equal(extractErrorMessage({ error: 'plain error' }), 'plain error');
  assert.equal(extractErrorMessage({ base_resp: { status_code: 1004, status_msg: 'invalid api key' } }), 'invalid api key');
  assert.equal(extractErrorMessage({ base_resp: { status_code: 0, status_msg: 'success' } }, 'fallback'), 'fallback');
  assert.equal(extractErrorMessage({ task: { error: { message: 'task failed' } } }), 'task failed');
  assert.equal(extractErrorMessage({ message: 'top level' }), 'top level');
  assert.equal(extractErrorMessage(null, 'status text'), 'status text');

  // Request bodies above 64 MiB are rejected with a friendly message.
  assert.throws(
    () => assertRequestBodyFits({ data: 'x'.repeat(64 * 1024 * 1024 + 16) }, '请减少参考图数量'),
    (error) => error instanceof ProviderCallError && error.providerCode === 'request-too-large' && /请求体过大/.test(error.message) && /请减少参考图数量/.test(error.message),
  );
});

/* ── image requests ──────────────────────────────────────────────────── */

test('adapter: H3 image text-to-image and reference-image edits bodies', async () => {
  const fake = F.createFakeMiniMaxFetch();
  const provider = makeProvider(fake);
  const engine = { ...ENGINE, imageArea: '4K' };

  const noRefs = await provider.generateImage({
    apiKey: KEY,
    baseUrl: engine.baseUrl,
    engine,
    prompt: '雨夜天台，中景',
    references: [],
    aspectRatio: '16:9',
  });
  const textCall = fake.state.calls[0];
  assert.equal(textCall.method, 'POST');
  assert.equal(textCall.url, 'https://api.minimax.cn/v1/images/generations');
  assert.equal(textCall.headers.authorization, `Bearer ${KEY}`);
  assert.deepEqual(textCall.body, {
    model: 'MiniMax-H3-Image',
    prompt: '雨夜天台，中景',
    aspect_ratio: '16:9',
    area: '4K',
    n: 1,
    response_format: 'url',
    output_format: 'png',
  });
  assert.equal(noRefs.ext, 'png');
  assert.equal(noRefs.mime, 'image/png');
  assert.equal(noRefs.width, 1024);
  assert.equal(noRefs.height, 576);
  assert.equal(noRefs.revisedPrompt, 'revised prompt');
  assert.equal(noRefs.size, '1024x576');
  // The image was downloaded from the CDN without the API key.
  const imageDownload = fake.state.calls.find((call) => call.url.startsWith(F.CDN));
  assert.ok(imageDownload);
  assert.equal(imageDownload.headers.authorization, undefined);

  // With references → /v1/images/edits in compiled order.
  const refs = [
    { buffer: F.validPng(10, 10), mime: 'image/png', ext: 'png' },
    { buffer: Buffer.from('jpeg-bytes'), mime: 'image/jpeg', ext: 'jpg' },
  ];
  await provider.generateImage({
    apiKey: KEY,
    baseUrl: engine.baseUrl,
    engine,
    prompt: '带参考图的首帧',
    references: refs,
    aspectRatio: '1:1',
  });
  const editCall = fake.state.calls.filter((call) => call.url.endsWith('/v1/images/edits')).at(-1);
  assert.ok(editCall, 'expected an images/edits request');
  assert.equal(editCall.url, 'https://api.minimax.cn/v1/images/edits');
  assert.equal(editCall.body.model, 'MiniMax-H3-Image');
  assert.equal(editCall.body.prompt, '带参考图的首帧');
  assert.equal(editCall.body.aspect_ratio, '1:1');
  assert.equal(editCall.body.area, '4K');
  assert.equal(editCall.body.n, 1);
  assert.equal(editCall.body.response_format, 'url');
  assert.equal(editCall.body.output_format, 'png');
  assert.equal(editCall.body.images.length, 2);
  assert.ok(editCall.body.images[0].image_url.startsWith('data:image/png;base64,'));
  assert.ok(editCall.body.images[1].image_url.startsWith('data:image/jpeg;base64,'));
  assert.equal(editCall.body.images[0].image_url, toDataUri(refs[0]));
  assert.equal(editCall.body.images[1].image_url, toDataUri(refs[1]));
  assert.equal(fake.state.imagePosts, 2);
});

test('adapter: image error extraction (item error, HTTP error, legacy base_resp)', async () => {
  // H3 item-level error: all items failed.
  const itemFake = F.createFakeMiniMaxFetch({
    imagePost: ({ jsonResponse }) => jsonResponse(200, { data: [{ error: { code: 'sensitive', message: 'blocked by policy' } }] }),
  });
  await assert.rejects(
    makeProvider(itemFake).generateImage({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, prompt: 'x', references: [], aspectRatio: '16:9' }),
    (error) => error instanceof ProviderCallError && /图片生成失败/.test(error.message) && /blocked by policy/.test(error.message),
  );
  assert.equal(itemFake.state.imagePosts, 1);

  // Non-2xx with H3 error body; creation POST must not be retried.
  const httpFake = F.createFakeMiniMaxFetch({
    imageStatus: 400,
    imageErrorBody: { error: { message: 'invalid params', type: 'bad_request', http_code: 400 } },
  });
  await assert.rejects(
    makeProvider(httpFake).generateImage({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, prompt: 'x', references: [], aspectRatio: '16:9' }),
    (error) => error instanceof ProviderCallError && /HTTP 400/.test(error.message) && /invalid params/.test(error.message) && error.transient === false,
  );
  assert.equal(httpFake.state.imagePosts, 1);

  // 5xx POST is also not auto-retried (avoid duplicate billing).
  const flakyFake = F.createFakeMiniMaxFetch({ imageStatus: 500, imageErrorBody: { error: { message: 'server busy' } } });
  await assert.rejects(
    makeProvider(flakyFake).generateImage({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, prompt: 'x', references: [], aspectRatio: '16:9' }),
    /HTTP 500/,
  );
  assert.equal(flakyFake.state.imagePosts, 1);

  // Legacy image path: /v1/image_generation with data.image_urls.
  const legacyFake = F.createFakeMiniMaxFetch({ imageSize: '' });
  const legacyEngine = { ...ENGINE, imageModel: 'image-01' };
  const legacy = await makeProvider(legacyFake).generateImage({
    apiKey: KEY,
    baseUrl: legacyEngine.baseUrl,
    engine: legacyEngine,
    prompt: 'legacy prompt',
    references: [],
    aspectRatio: '16:9',
  });
  const legacyCall = legacyFake.state.calls.find((call) => call.url.endsWith('/v1/image_generation'));
  assert.ok(legacyCall);
  assert.deepEqual(legacyCall.body, { model: 'image-01', prompt: 'legacy prompt', aspect_ratio: '16:9', n: 1, response_format: 'url' });
  assert.equal(legacy.width, 1024);
  assert.equal(legacy.height, 576);
  assert.equal(legacy.ext, 'png');

  // Legacy image + refs → explicit config error, no request.
  await assert.rejects(
    makeProvider(legacyFake).generateImage({
      apiKey: KEY,
      baseUrl: legacyEngine.baseUrl,
      engine: legacyEngine,
      prompt: 'x',
      references: [{ buffer: F.validPng(4, 4), mime: 'image/png' }],
      aspectRatio: '16:9',
    }),
    (error) => error instanceof ProviderCallError && error.providerCode === 'config' && /不支持参考图/.test(error.message),
  );
});

test('adapter: real JPEG bytes override a png output_format and Content-Type', async () => {
  const jpeg = F.validJpeg(320, 200);
  // The server claims PNG in output_format, URL suffix, and Content-Type, but sends JPEG bytes.
  const fake = F.createFakeMiniMaxFetch({
    imageBytes: jpeg,
    imageSize: '',
    download: ({ response }) => response(200, jpeg, 'image/png'),
  });
  const result = await makeProvider(fake).generateImage({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: ENGINE,
    prompt: 'jpeg 回包',
    references: [],
    aspectRatio: '16:9',
  });
  assert.equal(fake.state.calls[0].body.output_format, 'png');
  assert.equal(result.ext, 'jpg', 'actual bytes decide the extension');
  assert.equal(result.mime, 'image/jpeg');
  assert.equal(result.width, 320);
  assert.equal(result.height, 200);
  assert.deepEqual(result.buffer, jpeg);

  // And the reverse: PNG bytes with a lying JPEG Content-Type still map to PNG.
  const png = F.validPng(64, 36);
  const fake2 = F.createFakeMiniMaxFetch({
    imageBytes: png,
    imageSize: '',
    download: ({ response }) => response(200, png, 'image/jpeg'),
  });
  const result2 = await makeProvider(fake2).generateImage({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: ENGINE,
    prompt: 'png 回包',
    references: [],
    aspectRatio: '16:9',
  });
  assert.equal(result2.ext, 'png');
  assert.equal(result2.mime, 'image/png');
  assert.equal(result2.width, 64);
  assert.equal(result2.height, 36);
});
/* ── video requests ──────────────────────────────────────────────────── */

test('adapter: H3 video creation bodies (keyframe first_frame vs direct reference_image)', async () => {
  const fake = F.createFakeMiniMaxFetch({ taskId: 'task_kf' });
  const provider = makeProvider(fake);
  const firstFrame = { buffer: F.validPng(32, 18), mime: 'image/png', ext: 'png' };

  const created = await provider.startVideoTask({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: ENGINE,
    mode: 'keyframe',
    prompt: '视频提示词',
    durationSec: 6,
    aspectRatio: '16:9',
    firstFrame,
    references: [],
  });
  assert.equal(created.taskId, 'task_kf');
  const keyframeCall = fake.state.calls.at(-1);
  assert.equal(keyframeCall.method, 'POST');
  assert.equal(keyframeCall.url, 'https://api.minimax.cn/v2/video_generation');
  assert.equal(keyframeCall.headers.authorization, `Bearer ${KEY}`);
  assert.equal(keyframeCall.body.model, 'MiniMax-H3');
  assert.equal(keyframeCall.body.duration, 6);
  assert.equal(keyframeCall.body.resolution, '768P');
  assert.equal(keyframeCall.body.ratio, 'adaptive');
  assert.equal(keyframeCall.body.generate_audio, false);
  assert.equal(keyframeCall.body.content.length, 2);
  assert.deepEqual(keyframeCall.body.content[0], { type: 'text', text: '视频提示词' });
  assert.equal(keyframeCall.body.content[1].type, 'image_url');
  assert.equal(keyframeCall.body.content[1].role, 'first_frame');
  assert.equal(keyframeCall.body.content[1].image_url.url, `data:image/png;base64,${firstFrame.buffer.toString('base64')}`);

  // Direct with reference images: ratio is the project aspect ratio (not adaptive),
  // content has text + reference_image entries, and no first_frame may be mixed in.
  const refs = [
    { buffer: F.validPng(8, 8), mime: 'image/png' },
    { buffer: F.validPng(9, 9), mime: 'image/png' },
  ];
  await provider.startVideoTask({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: { ...ENGINE, videoModel: 'MiniMax-H3', videoResolution: '2K', videoGenerateAudio: true },
    mode: 'direct',
    prompt: '直出提示词',
    durationSec: 10,
    aspectRatio: '9:16',
    firstFrame: undefined,
    references: refs,
  });
  const directCall = fake.state.calls.at(-1);
  assert.equal(directCall.body.duration, 10);
  assert.equal(directCall.body.resolution, '2K');
  assert.equal(directCall.body.ratio, '9:16');
  assert.equal(directCall.body.generate_audio, true);
  assert.equal(directCall.body.content.length, 3);
  assert.deepEqual(directCall.body.content[0], { type: 'text', text: '直出提示词' });
  for (const [index, item] of directCall.body.content.slice(1).entries()) {
    assert.equal(item.role, 'reference_image');
    assert.equal(item.image_url.url, toDataUri(refs[index]));
  }
  assert.ok(!JSON.stringify(directCall.body).includes('first_frame'));

  // Direct without refs = text-only.
  await provider.startVideoTask({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: ENGINE,
    mode: 'direct',
    prompt: '纯文本直出',
    durationSec: 6,
    aspectRatio: '1:1',
    firstFrame: undefined,
    references: [],
  });
  const textOnly = fake.state.calls.at(-1);
  assert.equal(textOnly.body.content.length, 1);
  assert.equal(textOnly.body.ratio, '1:1');

  // A keyframe request without a first frame is a config error and sends nothing.
  const before = fake.state.videoCreates;
  await assert.rejects(
    provider.startVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, mode: 'keyframe', prompt: 'x', durationSec: 6, aspectRatio: '16:9', firstFrame: null }),
    (error) => error instanceof ProviderCallError && error.providerCode === 'config',
  );
  assert.equal(fake.state.videoCreates, before);
});

test('adapter: H3 polling, transient retries, failure/cancel status and cancel DELETE', async () => {
  // Two transient 500s then success → 3 queries, 1 download, duration from task.
  let queries = 0;
  const retryFake = F.createFakeMiniMaxFetch({
    query: ({ jsonResponse }) => {
      queries += 1;
      if (queries <= 2) return jsonResponse(500, { error: { message: 'busy' } });
      return jsonResponse(200, { task: { status: 'succeeded', content: { url: `${F.CDN}/clip.mp4` }, duration: 5 } });
    },
  });
  const provider = makeProvider(retryFake);
  const result = await provider.waitVideoTask({
    apiKey: KEY,
    baseUrl: ENGINE.baseUrl,
    engine: ENGINE,
    taskId: 'task_retry',
    plannedDurationSec: 8,
  });
  assert.equal(retryFake.state.videoQueries, 3);
  assert.equal(retryFake.state.retryGets, 0);
  assert.equal(result.durationSec, 5, 'task duration takes precedence over planned duration');
  assert.equal(result.ext, 'mp4');
  assert.equal(result.mime, 'video/mp4');
  assert.equal(result.buffer.length, F.validMp4().length);
  assert.equal(retryFake.state.downloads, 1);
  const cdnCall = retryFake.state.calls.find((call) => call.url.startsWith(F.CDN));
  assert.equal(cdnCall.headers.authorization, undefined, 'downloads must not send the API key');

  // Persistent transient errors: initial + 3 retries = 4 queries, then fail.
  const failingFake = F.createFakeMiniMaxFetch({
    query: ({ jsonResponse }) => jsonResponse(503, { error: { message: 'still busy' } }),
  });
  await assert.rejects(
    makeProvider(failingFake).waitVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, taskId: 'task_bad', plannedDurationSec: 6 }),
    (error) => error instanceof ProviderCallError && /HTTP 503/.test(error.message) && /task_bad/.test(error.message),
  );
  assert.equal(failingFake.state.videoQueries, 4);

  // Provider-side failure status includes the provider message and task id.
  const failedFake = F.createFakeMiniMaxFetch({ queryStatuses: ['failed'] });
  await assert.rejects(
    makeProvider(failedFake).waitVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, taskId: 'task_failed', plannedDurationSec: 6 }),
    (error) => error instanceof ProviderCallError && /content rejected/.test(error.message) && /task_failed/.test(error.message),
  );

  // Provider-side cancelled status.
  const cancelledFake = F.createFakeMiniMaxFetch({ queryStatuses: ['cancelled'] });
  await assert.rejects(
    makeProvider(cancelledFake).waitVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, taskId: 'task_cancelled', plannedDurationSec: 6 }),
    (error) => error instanceof ProviderCallError && /已取消/.test(error.message),
  );

  // Video creation failure: no auto retry.
  const createFail = F.createFakeMiniMaxFetch({ videoCreateStatus: 500, videoCreateErrorBody: { error: { message: 'create failed' } } });
  await assert.rejects(
    makeProvider(createFail).startVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, mode: 'direct', prompt: 'x', durationSec: 6, aspectRatio: '16:9', references: [] }),
    (error) => error instanceof ProviderCallError && /HTTP 500/.test(error.message) && /create failed/.test(error.message),
  );
  assert.equal(createFail.state.videoCreates, 1);
  assert.equal(createFail.state.videoQueries, 0);

  // Cancel: H3 sends DELETE; legacy is a no-op; failures are swallowed.
  const cancelFake = F.createFakeMiniMaxFetch();
  const cancelProvider = makeProvider(cancelFake);
  assert.equal(await cancelProvider.cancelVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, taskId: 'task_cancel' }), true);
  const deleteCall = cancelFake.state.calls.at(-1);
  assert.equal(deleteCall.method, 'DELETE');
  assert.equal(deleteCall.url, 'https://api.minimax.cn/v2/video_generation/task_cancel');
  assert.equal(await cancelProvider.cancelVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: { ...ENGINE, videoModel: 'MiniMax-Hailuo-02' }, taskId: 'task_cancel' }), false);
  const cancelErrorFake = F.createFakeMiniMaxFetch({ cancel: ({ jsonResponse }) => jsonResponse(500, { error: { message: 'cannot cancel' } }) });
  assert.equal(await makeProvider(cancelErrorFake).cancelVideoTask({ apiKey: KEY, baseUrl: ENGINE.baseUrl, engine: ENGINE, taskId: 'task_cancel' }), false);
});

test('adapter: HTTP 402 plan restriction is surfaced verbatim and not retried', async () => {
  const message = '当前 Token Plan 套餐等级不支持该模型，请升级套餐后使用。 (2068)';
  const fake = F.createFakeMiniMaxFetch({
    videoCreateStatus: 402,
    videoCreateErrorBody: { error: { message, type: 'insufficient_balance', http_code: 402 } },
  });
  await assert.rejects(
    makeProvider(fake).startVideoTask({
      apiKey: KEY,
      baseUrl: ENGINE.baseUrl,
      engine: ENGINE,
      mode: 'direct',
      prompt: '套餐限制',
      durationSec: 6,
      aspectRatio: '16:9',
      references: [],
    }),
    (error) =>
      error instanceof ProviderCallError &&
      /HTTP 402/.test(error.message) &&
      error.message.includes('当前 Token Plan 套餐等级不支持该模型') &&
      error.message.includes('(2068)') &&
      error.transient === false,
  );
  assert.equal(fake.state.videoCreates, 1, 'a 402 creation is not retried');
  assert.equal(fake.state.videoQueries, 0);
});

test('adapter: legacy video (create → query → retrieve → download) and legacy direct guard', async () => {
  const fake = F.createFakeMiniMaxFetch({ legacyQueryStatuses: ['Processing', 'Success'], taskId: 'legacy_task_1' });
  const provider = makeProvider(fake);
  const engine = { ...ENGINE, videoModel: 'MiniMax-Hailuo-02', videoResolution: '1080P' };
  const firstFrame = { buffer: F.validPng(32, 18), mime: 'image/png', ext: 'png' };

  const created = await provider.startVideoTask({
    apiKey: KEY,
    baseUrl: engine.baseUrl,
    engine,
    mode: 'keyframe',
    prompt: 'legacy 视频提示词',
    durationSec: 10,
    aspectRatio: '16:9',
    firstFrame,
    references: [],
  });
  assert.equal(created.taskId, 'legacy_task_1');
  const createCall = fake.state.calls.find((call) => call.url.endsWith('/v1/video_generation'));
  assert.ok(createCall);
  assert.equal(createCall.body.model, 'MiniMax-Hailuo-02');
  assert.equal(createCall.body.prompt, 'legacy 视频提示词');
  assert.equal(createCall.body.duration, 10);
  assert.equal(createCall.body.resolution, '1080P');
  assert.equal(createCall.body.prompt_optimizer, true);
  assert.equal(createCall.body.first_frame_image, toDataUri(firstFrame));
  assert.equal(createCall.body.generate_audio, undefined, 'legacy must not send generate_audio');
  assert.equal(createCall.body.ratio, undefined, 'legacy must not send ratio');

  const result = await provider.waitVideoTask({
    apiKey: KEY,
    baseUrl: engine.baseUrl,
    engine,
    taskId: created.taskId,
    plannedDurationSec: 10,
  });
  const queryCall = fake.state.calls.find((call) => call.url.includes('/v1/query/video_generation'));
  assert.ok(queryCall);
  assert.ok(queryCall.url.endsWith('/v1/query/video_generation?task_id=legacy_task_1'));
  const retrieveCall = fake.state.calls.find((call) => call.url.includes('/v1/files/retrieve'));
  assert.ok(retrieveCall);
  assert.ok(retrieveCall.url.endsWith('/v1/files/retrieve?file_id=file_1'));
  assert.equal(result.width, 1280);
  assert.equal(result.height, 720);
  assert.equal(result.durationSec, 10);
  assert.equal(result.buffer.length, F.validMp4().length);

  // Legacy query "Fail" surfaces base_resp.status_msg.
  const failFake = F.createFakeMiniMaxFetch({ legacyQueryStatuses: ['Fail'] });
  await assert.rejects(
    makeProvider(failFake).waitVideoTask({
      apiKey: KEY,
      baseUrl: engine.baseUrl,
      engine,
      taskId: 'legacy_fail',
      plannedDurationSec: 6,
    }),
    (error) => error instanceof ProviderCallError && /legacy task failed/.test(error.message) && /legacy_fail/.test(error.message),
  );

  // Legacy direct + references is rejected before any request.
  const guardFake = F.createFakeMiniMaxFetch();
  await assert.rejects(
    makeProvider(guardFake).startVideoTask({
      apiKey: KEY,
      baseUrl: engine.baseUrl,
      engine,
      mode: 'direct',
      prompt: 'x',
      durationSec: 6,
      aspectRatio: '16:9',
      firstFrame: null,
      references: [{ buffer: F.validPng(4, 4), mime: 'image/png' }],
    }),
    (error) => error instanceof ProviderCallError && error.providerCode === 'config' && /不支持参考图直出/.test(error.message),
  );
  assert.equal(guardFake.state.videoCreates, 0);

  // Legacy base_resp error during task creation.
  const baseRespFake = F.createFakeMiniMaxFetch({
    videoCreate: ({ jsonResponse }) => jsonResponse(200, { base_resp: { status_code: 1004, status_msg: 'invalid api key' } }),
  });
  await assert.rejects(
    makeProvider(baseRespFake).startVideoTask({
      apiKey: KEY,
      baseUrl: engine.baseUrl,
      engine,
      mode: 'direct',
      prompt: 'x',
      durationSec: 6,
      aspectRatio: '16:9',
      references: [],
    }),
    (error) => error instanceof ProviderCallError && /invalid api key/.test(error.message),
  );
});
