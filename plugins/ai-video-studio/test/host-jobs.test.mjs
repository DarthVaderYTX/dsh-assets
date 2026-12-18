/** Async generation jobs, versions, stale detection, cancel/retry, and restart recovery (contract 4.5/4.6/5.2/9.1). */
import { promises as fs } from 'node:fs';
import path from 'node:path';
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
import { ProviderCallError } from '../src/host/minimax.js';
import { computeInputFingerprint } from '../src/host/compiler.js';

const { createTestHost, tempWorkspace, removeWorkspace, waitUntil } = F;

function imageResult() {
  return { buffer: F.validPng(1024, 576), ext: 'png', mime: 'image/png', width: 1024, height: 576, size: '1024x576', revisedPrompt: '', outputFormat: 'png' };
}

function videoResult(args) {
  return { buffer: F.validMp4(), ext: 'mp4', mime: 'video/mp4', width: 0, height: 0, durationSec: args.plannedDurationSec, taskId: args.taskId };
}

async function withJobApp(options, fn) {
  const { fetch, provider, credentials, timing, llm, defaultModel } = options || {};
  const creds = credentials || F.createFakeCredentials({ initial: CRED_KEY });
  return withApp(
    { credentials: creds.service, fetch, provider, llm, defaultModel, timing: { ...FAST_TIMING, ...(timing || {}) } },
    (ctx) => fn({ ...ctx, creds }),
  );
}

async function previewOf(api, pid, shotId) {
  const response = await api('POST', `/projects/${pid}/shots/${shotId}/prompt-preview`, { json: {} });
  assert.equal(response.status, 200, response.text);
  return response.data;
}

/* ── end-to-end H3 wire flow ─────────────────────────────────────────── */

test('jobs: H3 keyframe→video end-to-end sends previewed prompts and records immutable files', async () => {
  const fake = F.createFakeMiniMaxFetch({ queryStatuses: ['running', 'succeeded'], taskId: 'task_h3_1', imageSize: '1024x576' });
  await withJobApp({ fetch: fake.fetch }, async ({ api, host, baseUrl, workspace }) => {
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const { pid, project, shot } = await createProjectWithShots(api, [
      simpleShot({
        id: 'sht_e2e',
        characterIds: [char.id],
        dialogue: [{ id: 'dlg_e2e', speakerId: char.id, text: '都结束了。', delivery: '低声' }],
        referenceMediaIds: [charMedia[0].id],
      }),
    ]);
    const preview = await previewOf(api, pid, shot.id);
    assert.equal(preview.validator.canGenerate, true, JSON.stringify(preview.validator.errors));
    assert.equal(preview.compiled.references.length, 1);
    const compiled = preview.compiled;

    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(started.status, 202, started.text);
    assert.equal(started.data.jobs.length, 1);
    const initialJob = started.data.jobs[0];
    assert.equal(initialJob.projectId, pid);
    assert.equal(initialJob.mode, 'keyframe');
    assert.equal(initialJob.status, 'queued');
    assert.equal(initialJob.stage, 'keyframe');
    assert.equal(initialJob.model, 'MiniMax-H3');
    for (const hidden of ['providerTaskId', 'cancelRequested', 'compiled', 'engineSnapshot', 'shotSnapshot', 'inputFingerprint', 'aspectRatio', 'queueOrder']) {
      assert.ok(!(hidden in initialJob), `JobView must hide ${hidden}`);
    }
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    // Exact provider call sequence and request bodies.
    const calls = fake.state.calls;
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        'POST https://api.minimax.cn/v1/images/edits',
        'GET https://cdn.example/keyframe.png',
        'POST https://api.minimax.cn/v2/video_generation',
        'GET https://api.minimax.cn/v2/query/video_generation/task_h3_1',
        'GET https://api.minimax.cn/v2/query/video_generation/task_h3_1',
        'GET https://cdn.example/clip.mp4',
      ],
    );
    const imageCall = calls[0];
    assert.equal(imageCall.body.prompt, compiled.prompts.image, 'actual image prompt equals the preview prompt');
    assert.equal(imageCall.body.model, 'MiniMax-H3-Image');
    assert.equal(imageCall.body.aspect_ratio, '16:9');
    assert.equal(imageCall.body.area, '2K');
    assert.equal(imageCall.body.n, 1);
    assert.equal(imageCall.body.response_format, 'url');
    assert.equal(imageCall.body.output_format, 'png');
    assert.equal(imageCall.body.images.length, 1);
    assert.equal(imageCall.body.images[0].image_url, `data:image/png;base64,${F.validPng(64, 36).toString('base64')}`);

    const videoCall = calls[2];
    assert.equal(videoCall.body.model, 'MiniMax-H3');
    assert.equal(videoCall.body.duration, 6);
    assert.equal(videoCall.body.resolution, '768P');
    assert.equal(videoCall.body.ratio, 'adaptive');
    assert.equal(videoCall.body.generate_audio, false);
    assert.equal(videoCall.body.content[0].text, compiled.prompts.video, 'actual video prompt equals the preview prompt');
    assert.equal(videoCall.body.content[1].role, 'first_frame');
    assert.equal(videoCall.body.content[1].image_url.url, `data:image/png;base64,${F.validPng(1024, 576).toString('base64')}`);

    // The API key goes only to the MiniMax API, never to the CDN or into stored data.
    for (const call of calls) {
      if (call.url.startsWith(F.CDN)) assert.equal(call.headers.authorization, undefined);
      else assert.equal(call.headers.authorization, `Bearer ${CRED_KEY}`);
    }

    const statusResponse = await api('GET', `/projects/${pid}/status`);
    assert.equal(statusResponse.status, 200, statusResponse.text);
    const status = statusResponse.data;
    assert.equal(status.projectRevision, project.revision, 'generation never bumps the project revision');
    assert.equal(status.jobs.length, 1);
    const job = status.jobs[0];
    assert.equal(job.id, initialJob.id);
    assert.equal(job.status, 'succeeded');
    assert.equal(job.stage, 'done');
    assert.equal(job.error, null);
    assert.ok(job.startedAt && job.finishedAt);
    assert.ok(job.keyframeGenerationId);
    assert.ok(job.videoGenerationId);
    assert.equal(job.providerTaskId, undefined);
    assert.equal(job.cancelRequested, undefined);

    const gens = status.generations[shot.id];
    assert.equal(gens.length, 2);
    const keyframeGen = gens.find((gen) => gen.kind === 'keyframe');
    const videoGen = gens.find((gen) => gen.kind === 'video');
    assert.equal(keyframeGen.active, true);
    assert.equal(videoGen.active, true);
    assert.equal(keyframeGen.stale, false);
    assert.equal(videoGen.stale, false);
    assert.equal(keyframeGen.prompt, compiled.prompts.image);
    assert.equal(videoGen.prompt, compiled.prompts.video);
    assert.equal(keyframeGen.inputFingerprint, compiled.inputFingerprint);
    assert.equal(videoGen.inputFingerprint, compiled.inputFingerprint);
    assert.equal(keyframeGen.model, 'MiniMax-H3-Image');
    assert.equal(videoGen.model, 'MiniMax-H3');
    assert.equal(videoGen.mode, 'keyframe');
    assert.equal(keyframeGen.mode, 'keyframe');
    assert.equal(videoGen.parentId, keyframeGen.id);
    assert.equal(keyframeGen.parentId, null);
    assert.equal(videoGen.params.durationSec, 6);
    assert.equal(videoGen.params.resolution, '768P');
    assert.equal(videoGen.params.aspectRatio, '16:9');
    assert.equal(videoGen.params.generateAudio, false);
    assert.equal(keyframeGen.params.area, '2K');
    assert.equal(keyframeGen.params.durationSec, 6);
    assert.equal(keyframeGen.params.generateAudio, false);
    assert.equal(status.currentFingerprints[shot.id], compiled.inputFingerprint);

    // GenerationView files / URLs / poster.
    const imageFile = keyframeGen.files[0];
    assert.equal(imageFile.kind, 'image');
    assert.equal(imageFile.filename, 'keyframe.png');
    assert.equal(imageFile.mime, 'image/png');
    assert.equal(imageFile.bytes, F.validPng(1024, 576).length);
    assert.equal(imageFile.width, 1024);
    assert.equal(imageFile.height, 576);
    assert.equal(imageFile.durationSec, 0);
    assert.equal(imageFile.url, `/ai-video-api/media/generation/${pid}/${shot.id}/${keyframeGen.id}/keyframe.png`);
    const videoFile = videoGen.files[0];
    assert.equal(videoFile.kind, 'video');
    assert.equal(videoFile.filename, 'clip.mp4');
    assert.equal(videoFile.mime, 'video/mp4');
    assert.equal(videoFile.bytes, F.validMp4().length);
    assert.equal(videoFile.durationSec, 6);
    assert.equal(videoFile.url, `/ai-video-api/media/generation/${pid}/${shot.id}/${videoGen.id}/clip.mp4`);
    assert.equal(videoGen.posterUrl, `/ai-video-api/media/generation/${pid}/${shot.id}/${keyframeGen.id}/keyframe.png`);
    assert.equal(keyframeGen.posterUrl, null);

    // Disk: files and meta with the compiled snapshot; no absolute paths or keys in meta.
    const genBase = path.join(workspace, 'projects', pid, 'generations', shot.id);
    await fs.stat(path.join(genBase, keyframeGen.id, 'keyframe.png'));
    await fs.stat(path.join(genBase, videoGen.id, 'clip.mp4'));
    const videoMeta = await readWorkspaceJson(workspace, `projects/${pid}/generations/${shot.id}/${videoGen.id}/meta.json`);
    assert.equal(videoMeta.prompt, compiled.prompts.video);
    assert.equal(videoMeta.compiled.prompts.image, compiled.prompts.image);
    assert.equal(videoMeta.compiled.prompts.video, compiled.prompts.video);
    assert.equal(videoMeta.compiled.inputFingerprint, compiled.inputFingerprint);
    assert.equal(videoMeta.parentId, keyframeGen.id);
    assert.equal(videoMeta.files[0].file, 'clip.mp4');
    assert.equal(videoMeta.providerTaskId, undefined);
    assert.ok(!JSON.stringify(videoMeta).includes(CRED_KEY));
    assert.ok(!JSON.stringify(videoMeta).includes(workspace.replace(/\\/g, '/')), 'meta stores no absolute paths');
    const keyframeMeta = await readWorkspaceJson(workspace, `projects/${pid}/generations/${shot.id}/${keyframeGen.id}/meta.json`);
    assert.equal(keyframeMeta.compiled.prompts.video, compiled.prompts.video);
    assert.equal(keyframeMeta.compiled.inputFingerprint, compiled.inputFingerprint);

    // Generation media route: full, Range, poster, and only registered filenames.
    const clip = await rawRequest(baseUrl, 'GET', videoFile.url, { raw: true });
    assert.equal(clip.status, 200);
    assert.equal(clip.headers['content-type'], 'video/mp4');
    assert.equal(clip.headers['accept-ranges'], 'bytes');
    assert.deepEqual(clip.body, F.validMp4());
    const clipRange = await rawRequest(baseUrl, 'GET', videoFile.url, { raw: true, headers: { range: 'bytes=0-7' } });
    assert.equal(clipRange.status, 206);
    assert.equal(clipRange.headers['content-range'], `bytes 0-7/${F.validMp4().length}`);
    assert.deepEqual(clipRange.body, F.validMp4().subarray(0, 8));
    const poster = await rawRequest(baseUrl, 'GET', videoGen.posterUrl, { raw: true });
    assert.equal(poster.status, 200);
    assert.equal(poster.headers['content-type'], 'image/png');
    assert.deepEqual(poster.body, F.validPng(1024, 576));
    const unregistered = await rawRequest(baseUrl, 'GET', `/ai-video-api/media/generation/${pid}/${shot.id}/${videoGen.id}/meta.json`);
    assert.equal(unregistered.status, 404);
    assert.equal(unregistered.data.error.code, 'generation-file-not-found');
    const wrongShot = await rawRequest(baseUrl, 'GET', `/ai-video-api/media/generation/${pid}/sht_other/${videoGen.id}/clip.mp4`);
    assert.equal(wrongShot.status, 404);

    // Overview counts, project state, and job history.
    const overview = await api('GET', '/overview');
    const summary = overview.data.projects.find((entry) => entry.id === pid);
    assert.equal(summary.shotCount, 1);
    assert.equal(summary.generatedCount, 1);
    const state = await api('GET', `/projects/${pid}`);
    assert.equal(state.data.project.revision, project.revision);
    assert.equal(state.data.generations[shot.id].length, 2);
    assert.equal(state.data.jobs.length, 1);
    assert.equal(state.data.backup, null);
    assert.ok(!state.text.includes(CRED_KEY));

    // Generating again creates a new job (old one is terminal) and supersedes active records.
    const second = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(second.status, 202, second.text);
    assert.notEqual(second.data.jobs[0].id, job.id);
    assert.equal(second.data.jobs[0].status, 'queued');
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const after = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(after.jobs.length, 2);
    assert.equal(after.jobs.find((entry) => entry.id === job.id).status, 'succeeded');
    assert.equal(after.jobs.find((entry) => entry.id === second.data.jobs[0].id).status, 'succeeded');
    const gensAfter = after.generations[shot.id];
    assert.equal(gensAfter.filter((gen) => gen.kind === 'keyframe').length, 2);
    assert.equal(gensAfter.filter((gen) => gen.kind === 'video').length, 2);
    assert.equal(gensAfter.filter((gen) => gen.kind === 'video' && gen.active).length, 1);
    assert.equal(gensAfter.filter((gen) => gen.kind === 'keyframe' && gen.active).length, 1);
    assert.notEqual(gensAfter.find((gen) => gen.kind === 'video' && gen.active).id, videoGen.id);
    assert.equal(gensAfter.find((gen) => gen.kind === 'video' && gen.id === videoGen.id).active, false);
  });
});

/* ── failure, retry and keyframe reuse ───────────────────────────────── */

test('jobs: video failure then retry reuses the current keyframe and activates the new video', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) {
        throw new ProviderCallError('视频生成失败：内容审核未通过（任务 task_1）', { code: 'provider', taskId: 'task_1' });
      }
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_retry' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(started.status, 202, started.text);
    const jobId = started.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    let status = (await api('GET', `/projects/${pid}/status`)).data;
    let job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.stage, 'video');
    assert.equal(job.error, '视频生成失败：内容审核未通过（任务 task_1）');
    assert.ok(job.finishedAt);
    const keyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframe, 'the keyframe survives the video failure');
    assert.equal(keyframe.active, true);
    assert.equal(keyframe.stale, false);
    assert.equal(job.keyframeGenerationId, keyframe.id);
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video').length, 0);
    assert.equal(fake.state.imageCalls.length, 1);
    assert.equal(fake.state.startCalls.length, 1);
    assert.equal(fake.state.waitCalls.length, 1);
    assert.equal(status.projectRevision, project.revision);

    // Retry: stage becomes video, the matching keyframe is reused (no new image call).
    const retry = await api('POST', `/jobs/${jobId}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.status, 'queued');
    assert.equal(retry.data.job.stage, 'video');
    assert.equal(retry.data.job.keyframeGenerationId, keyframe.id);
    assert.equal(retry.data.job.error, null);
    assert.equal(retry.data.job.providerTaskId, undefined);
    assert.equal(retry.data.job.cancelRequested, undefined);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    status = (await api('GET', `/projects/${pid}/status`)).data;
    job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'succeeded');
    assert.equal(job.stage, 'done');
    assert.equal(job.error, null);
    assert.equal(fake.state.imageCalls.length, 1, 'keyframe was reused, not regenerated');
    assert.equal(fake.state.startCalls.length, 2);
    assert.equal(fake.state.waitCalls.length, 2);
    const video = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(video.active, true);
    assert.equal(video.parentId, keyframe.id);
    assert.equal(video.stale, false);
    assert.equal(video.mode, 'keyframe');
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'keyframe').length, 1);
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video').length, 1);
    const videoMeta = await readWorkspaceJson(workspace, `projects/${pid}/generations/${shot.id}/${video.id}/meta.json`);
    assert.equal(videoMeta.parentId, keyframe.id);
    assert.equal(videoMeta.compiled.prompts.image, (await previewOf(api, pid, shot.id)).compiled.prompts.image);
  });
});

test('jobs: keyframe failure marks stage keyframe; retry regenerates the keyframe', async () => {
  const fake = F.createFakeProvider({
    generateImage: async (args, state) => {
      if (state.imageCalls.length === 1) throw new ProviderCallError('图片生成失败：blocked by policy', { code: 'provider' });
      return imageResult();
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_kf_fail' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    let status = (await api('GET', `/projects/${pid}/status`)).data;
    let job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.stage, 'keyframe');
    assert.ok(job.error.includes('blocked by policy'));
    assert.equal(job.keyframeGenerationId, null);
    assert.deepEqual(status.generations[shot.id], []);
    assert.equal(fake.state.imageCalls.length, 1);
    assert.equal(fake.state.startCalls.length, 0);
    assert.equal(fake.state.waitCalls.length, 0);

    const retry = await api('POST', `/jobs/${jobId}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.stage, 'keyframe');
    assert.equal(retry.data.job.keyframeGenerationId, null);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    status = (await api('GET', `/projects/${pid}/status`)).data;
    job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'succeeded');
    assert.equal(job.stage, 'done');
    assert.equal(fake.state.imageCalls.length, 2);
    assert.equal(fake.state.startCalls.length, 1);
    const keyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    const video = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(video.parentId, keyframe.id);
    assert.equal(video.active, true);
    assert.equal(keyframe.active, true);
  });
});

test('jobs: direct mode creates only a video, passing references and no first frame', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const { pid, shot } = await createProjectWithShots(api, [
      simpleShot({ id: 'sht_direct', generationMode: 'direct', characterIds: [char.id], referenceMediaIds: [charMedia[0].id] }),
    ]);
    const preview = await previewOf(api, pid, shot.id);
    assert.equal(preview.compiled.mode, 'direct');
    assert.equal(preview.compiled.references.length, 1);
    assert.equal(preview.validator.canGenerate, true, JSON.stringify(preview.validator.errors));

    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(started.status, 202, started.text);
    assert.equal(started.data.jobs[0].mode, 'direct');
    assert.equal(started.data.jobs[0].stage, 'video');
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    assert.equal(fake.state.imageCalls.length, 0, 'direct mode does not call the image model');
    assert.equal(fake.state.startCalls.length, 1);
    const startArgs = fake.state.startCalls[0];
    assert.equal(startArgs.mode, 'direct');
    assert.ok(!startArgs.firstFrame, 'direct mode sends no first frame');
    assert.equal(startArgs.references.length, 1);
    assert.equal(startArgs.prompt, preview.compiled.prompts.video);
    assert.equal(startArgs.aspectRatio, '16:9');
    assert.equal(startArgs.durationSec, 6);

    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const job = status.jobs[0];
    assert.equal(job.status, 'succeeded');
    assert.equal(job.mode, 'direct');
    assert.equal(job.stage, 'done');
    assert.equal(status.generations[shot.id].length, 1, 'no keyframe record in direct mode');
    const video = status.generations[shot.id][0];
    assert.equal(video.kind, 'video');
    assert.equal(video.mode, 'direct');
    assert.equal(video.parentId, null);
    assert.equal(video.posterUrl, null);
    assert.equal(video.active, true);
    assert.equal(video.stale, false);
    assert.equal(video.prompt, preview.compiled.prompts.video);
    assert.equal(job.videoGenerationId, video.id);
    assert.equal(job.keyframeGenerationId, null);
  });
});

/* ── duplicate requests and request validation ───────────────────────── */

test('jobs: duplicate generation request reuses the active job', async () => {
  const gate = F.deferred();
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args) => {
      await gate.promise;
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_dup' })]);
    const first = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(first.status, 202, first.text);
    const jobId = first.data.jobs[0].id;
    await waitUntil(() => fake.state.waitCalls.length === 1, { label: 'first job reaching video poll' });

    // While running, a second request returns the same job and creates nothing new.
    const second = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(second.status, 202, second.text);
    assert.equal(second.data.jobs.length, 1);
    assert.equal(second.data.jobs[0].id, jobId);
    const statusDuring = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(statusDuring.jobs.length, 1);
    assert.equal(statusDuring.jobs[0].status, 'running');
    assert.equal(fake.state.imageCalls.length, 1);
    assert.equal(fake.state.startCalls.length, 1);

    gate.resolve();
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.jobs.length, 1);
    assert.equal(status.jobs[0].status, 'succeeded');
    assert.equal(fake.state.imageCalls.length, 1);
    assert.equal(fake.state.startCalls.length, 1);
  });
});

test('jobs: generation request validation is atomic and returns structured details', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const good = simpleShot({ id: 'sht_good' });
    const emptyDesc = simpleShot({ id: 'sht_empty_desc', description: '   ' });
    const tooLong = simpleShot({ id: 'sht_long', plannedDurationSec: 20 });
    const { pid } = await createProjectWithShots(api, [good, emptyDesc, tooLong]);

    const post = (shotIds) => api('POST', `/projects/${pid}/generations`, { json: { shotIds } });

    // Malformed inputs → 400.
    for (const [label, value] of [
      ['missing', undefined],
      ['non-array', 'sht_good'],
      ['empty', []],
      ['invalid id', ['not-a-shot']],
      ['unknown shot', ['sht_missing']],
      ['mixed unknown', ['sht_good', 'sht_missing']],
    ]) {
      // eslint-disable-next-line no-await-in-loop
      const response = await api('POST', `/projects/${pid}/generations`, { json: value === undefined ? {} : { shotIds: value } });
      assert.equal(response.status, 400, `${label}: ${response.text}`);
    }

    // Validator failure → 422 with `details: [{ shotId, errors }]`; nothing is enqueued.
    const emptyResult = await post([emptyDesc.id]);
    assert.equal(emptyResult.status, 422, emptyResult.text);
    assert.equal(emptyResult.data.error.code, 'generation-unavailable');
    assert.equal(emptyResult.data.error.details.length, 1);
    assert.equal(emptyResult.data.error.details[0].shotId, emptyDesc.id);
    assert.ok(emptyResult.data.error.details[0].errors.some((error) => error.includes('分镜描述为空')));

    const longResult = await post([tooLong.id]);
    assert.equal(longResult.status, 422, longResult.text);
    assert.ok(longResult.data.error.details[0].errors.some((error) => error.includes('仅支持')));

    // A batch fails atomically: the valid shot gets no job when another shot is invalid.
    const batch = await post([good.id, emptyDesc.id]);
    assert.equal(batch.status, 422, batch.text);
    assert.deepEqual(batch.data.error.details.map((entry) => entry.shotId), [emptyDesc.id]);
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs.length, 0);
    assert.equal(fake.state.imageCalls.length + fake.state.startCalls.length, 0);

    // Duplicate shotIds are deduplicated to one job; the batch now only contains the valid shot.
    const deduped = await post([good.id, good.id, good.id]);
    assert.equal(deduped.status, 202, deduped.text);
    assert.equal(deduped.data.jobs.length, 1);
    assert.equal(deduped.data.jobs[0].shotId, good.id);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs.length, 1);

    // Unknown project → 404.
    const missingProject = await api('POST', '/projects/prj_missing/generations', { json: { shotIds: [good.id] } });
    assert.equal(missingProject.status, 404);

    // Direct with legacy video model and reference images → 422 from the validator.
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const directShot = simpleShot({ id: 'sht_direct_ref', generationMode: 'direct', characterIds: [char.id], referenceMediaIds: [charMedia[0].id] });
    const { pid: pid2 } = await createProjectWithShots(api, [directShot]);
    const enginePatch = await api('PATCH', '/engine', { json: { engine: { videoModel: 'MiniMax-Hailuo-02' } } });
    assert.equal(enginePatch.status, 200, enginePatch.text);
    const legacy = await api('POST', `/projects/${pid2}/generations`, { json: { shotIds: [directShot.id] } });
    assert.equal(legacy.status, 422, legacy.text);
    assert.ok(legacy.data.error.details[0].errors.some((error) => error.includes('不支持参考图直出')));
    assert.equal((await api('GET', `/projects/${pid2}/status`)).data.jobs.length, 0);
  });

  // Missing API key → 422 mentioning the key; no job is created.
  const keyless = F.createFakeCredentials({ initial: null });
  await withJobApp({ provider: F.createFakeProvider().provider, credentials: keyless }, async ({ api }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_nokey' })]);
    const response = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(response.status, 422, response.text);
    assert.ok(response.data.error.details[0].errors.some((error) => error.includes('API Key')));
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs.length, 0);
  });
});

/* ── cancel / retry conflicts ────────────────────────────────────────── */

test('jobs: cancel queued/running (incl. provider DELETE), retry cancelled, idempotent cancel', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    startVideoTask: async (args) => ({ taskId: 'task_cancel_1', provider: 'minimax' }),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) {
        await F.abortableWait(args.signal);
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const shotA = simpleShot({ id: 'sht_cancel_a' });
    const shotB = simpleShot({ id: 'sht_cancel_b' });
    const { pid } = await createProjectWithShots(api, [shotA, shotB]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shotA.id, shotB.id] } });
    assert.equal(started.status, 202, started.text);
    assert.equal(started.data.jobs.length, 2);
    const [jobA, jobB] = started.data.jobs;
    assert.equal(jobA.status, 'queued');
    assert.equal(jobB.status, 'queued');

    // Wait until A is running at the provider poll; B is still queued.
    await waitUntil(
      async () => {
        const disk = await host.store.readJob(jobA.id);
        return disk && disk.status === 'running' && disk.providerTaskId === 'task_cancel_1' && fake.state.waitCalls.length === 1;
      },
      { label: 'job A running with provider task id' },
    );

    // Cancel queued B: cancelled immediately, no provider call.
    const cancelB = await api('POST', `/jobs/${jobB.id}/cancel`, { json: {} });
    assert.equal(cancelB.status, 200, cancelB.text);
    assert.equal(cancelB.data.job.status, 'cancelled');
    assert.equal(cancelB.data.job.stage, 'keyframe');
    assert.ok(cancelB.data.job.finishedAt);
    assert.equal(fake.state.cancelCalls.length, 0);
    assert.equal(cancelB.data.job.providerTaskId, undefined);
    assert.equal(cancelB.data.job.cancelRequested, undefined);

    // Cancel running A: marks cancelled, aborts the fetch, and best-effort deletes the H3 task.
    const cancelA = await api('POST', `/jobs/${jobA.id}/cancel`, { json: {} });
    assert.equal(cancelA.status, 200, cancelA.text);
    assert.equal(cancelA.data.job.status, 'cancelled');
    assert.ok(cancelA.data.job.finishedAt);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal(fake.state.cancelCalls.length, 1, 'H3 provider task delete attempted');
    assert.equal(fake.state.cancelCalls[0].taskId, 'task_cancel_1');

    let status = (await api('GET', `/projects/${pid}/status`)).data;
    let savedA = status.jobs.find((entry) => entry.id === jobA.id);
    const savedB = status.jobs.find((entry) => entry.id === jobB.id);
    assert.equal(savedA.status, 'cancelled', 'abort was not mis-recorded as failed');
    assert.equal(savedA.error, null);
    assert.equal(savedA.stage, 'video');
    assert.equal(savedB.status, 'cancelled');
    // The keyframe A already produced stays as an active keyframe; no video was recorded.
    const keyframeA = status.generations[shotA.id].find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframeA && keyframeA.active);
    assert.equal(savedA.keyframeGenerationId, keyframeA.id);
    assert.equal(status.generations[shotA.id].filter((gen) => gen.kind === 'video').length, 0);
    assert.deepEqual(status.generations[shotB.id], []);

    // Cancel is idempotent for terminal jobs.
    const cancelAgain = await api('POST', `/jobs/${jobA.id}/cancel`, { json: {} });
    assert.equal(cancelAgain.status, 200, cancelAgain.text);
    assert.equal(cancelAgain.data.job.status, 'cancelled');
    assert.equal((await api('POST', '/jobs/job_missing/cancel', { json: {} })).status, 404);
    assert.equal((await api('POST', '/jobs/not-an-id/cancel', { json: {} })).status, 400);

    // Retry B (cancelled before its keyframe): redoes the keyframe, then video.
    const retryB = await api('POST', `/jobs/${jobB.id}/retry`, { json: {} });
    assert.equal(retryB.status, 200, retryB.text);
    assert.equal(retryB.data.job.status, 'queued');
    assert.equal(retryB.data.job.stage, 'keyframe');
    assert.equal(retryB.data.job.keyframeGenerationId, null);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.jobs.find((entry) => entry.id === jobB.id).status, 'succeeded');
    assert.equal(status.generations[shotB.id].length, 2);

    // Retry A (cancelled during video, keyframe still matches): reuses its keyframe.
    const imageCallsBefore = fake.state.imageCalls.length;
    const retryA = await api('POST', `/jobs/${jobA.id}/retry`, { json: {} });
    assert.equal(retryA.status, 200, retryA.text);
    assert.equal(retryA.data.job.stage, 'video');
    assert.equal(retryA.data.job.keyframeGenerationId, keyframeA.id);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    const doneA = status.jobs.find((entry) => entry.id === jobA.id);
    assert.equal(doneA.status, 'succeeded');
    assert.equal(fake.state.imageCalls.length, imageCallsBefore, 'keyframe reused on retry after cancel');
    const videoA = status.generations[shotA.id].find((gen) => gen.kind === 'video');
    assert.equal(videoA.parentId, keyframeA.id);
    assert.equal(videoA.active, true);
    // The first keyframe attempt was cancelled before video; JOB B's retry generated one new keyframe.
    assert.equal(status.generations[shotA.id].filter((gen) => gen.kind === 'keyframe').length, 1);
  });
});

test('jobs: cancel during keyframe generation aborts without recording anything', async () => {
  const fake = F.createFakeProvider({
    generateImage: async (args) => {
      await F.abortableWait(args.signal);
      return imageResult();
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_cancel_kf' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await waitUntil(() => fake.state.imageCalls.length === 1, { label: 'keyframe call started' });
    const cancel = await api('POST', `/jobs/${jobId}/cancel`, { json: {} });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal(cancel.data.job.status, 'cancelled');
    assert.equal(cancel.data.job.stage, 'keyframe');
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'cancelled');
    assert.equal(job.error, null);
    assert.equal(job.keyframeGenerationId, null);
    assert.deepEqual(status.generations[shot.id], []);
    assert.equal(fake.state.cancelCalls.length, 0, 'no provider task existed yet');
    assert.equal(fake.state.startCalls.length, 0);
  });
});

test('jobs: retry rejects non-retryable/conflicting jobs and missing shots', async () => {
  const gate = F.deferred();
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) throw new ProviderCallError('视频生成失败：首轮失败', { code: 'provider' });
      if (state.waitCalls.length === 2) {
        await gate.promise;
        return videoResult(args);
      }
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_conflict' })]);
    const first = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const job1 = first.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs.find((entry) => entry.id === job1).status, 'failed');

    // A new generation for the same shot becomes active while job1 is failed.
    const second = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const job2 = second.data.jobs[0].id;
    assert.notEqual(job2, job1);
    await waitUntil(() => fake.state.waitCalls.length === 2, { label: 'second job running' });

    // Retrying job1 while job2 is active → 409 conflict with details.
    const conflict = await api('POST', `/jobs/${job1}/retry`, { json: {} });
    assert.equal(conflict.status, 409, conflict.text);
    assert.equal(conflict.data.error.code, 'job-conflict');
    assert.equal(conflict.data.error.details.jobId, job2);

    gate.resolve();
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.jobs.find((entry) => entry.id === job2).status, 'succeeded');

    // Retry of a succeeded job → 409 job-not-retryable.
    const notRetryable = await api('POST', `/jobs/${job2}/retry`, { json: {} });
    assert.equal(notRetryable.status, 409, notRetryable.text);
    assert.equal(notRetryable.data.error.code, 'job-not-retryable');
    assert.equal(notRetryable.data.error.details.status, 'succeeded');

    // With no active job, retrying job1 is allowed; its earlier keyframe is reused.
    const retry = await api('POST', `/jobs/${job1}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.stage, 'video');
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.jobs.find((entry) => entry.id === job1).status, 'succeeded');
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video').length, 2);
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video' && gen.active).length, 1);

    // Missing job → 404; invalid job id → 400.
    assert.equal((await api('POST', '/jobs/job_missing/retry', { json: {} })).status, 404);
    assert.equal((await api('POST', '/jobs/not-an-id/retry', { json: {} })).status, 400);

    // Shot removed from the project (e.g. re-breakdown/replace) → 409 shot-not-found.
    const other = await createProjectWithShots(api, [simpleShot({ id: 'sht_vanishing' })]);
    const third = await api('POST', `/projects/${other.pid}/generations`, { json: { shotIds: [other.shot.id] } });
    const job3 = third.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    // Make job3 fail deterministically: cancel after enqueue? Instead simulate by direct job file rewrite.
    const diskJob = await host.store.readJob(job3);
    if (diskJob.status === 'succeeded') {
      // Force a retryable failed state with the same shot reference.
      await host.store.writeJob({ ...diskJob, status: 'failed', error: '手工失败', finishedAt: new Date().toISOString(), videoGenerationId: null });
    }
    const removed = await api('PATCH', `/projects/${other.pid}`, { json: { baseRevision: 2, shots: [] } });
    assert.equal(removed.status, 200, removed.text);
    const gone = await api('POST', `/jobs/${job3}/retry`, { json: {} });
    assert.equal(gone.status, 409, gone.text);
    assert.equal(gone.data.error.code, 'shot-not-found');
  });
});

test('jobs: retry adopts the current shot generation mode', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) throw new ProviderCallError('视频生成失败：第一轮失败', { code: 'provider' });
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_mode', generationMode: 'keyframe' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    let job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.mode, 'keyframe');
    assert.equal(job.stage, 'video');
    const keyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframe);
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video').length, 0);

    // Switch the shot to direct mode, then retry: the job follows the current shot mode.
    const patch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: project.revision, shots: project.shots.map((entry) => ({ ...entry, generationMode: 'direct', referenceMediaIds: [] })) },
    });
    assert.equal(patch.status, 200, patch.text);
    const retry = await api('POST', `/jobs/${jobId}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.mode, 'direct');
    assert.equal(retry.data.job.stage, 'video');
    assert.equal(retry.data.job.keyframeGenerationId, null, 'keyframe is not reused in direct mode');
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    status = (await api('GET', `/projects/${pid}/status`)).data;
    job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'succeeded');
    assert.equal(job.mode, 'direct');
    assert.equal(fake.state.imageCalls.length, 1, 'direct retry does not regenerate a keyframe');
    assert.equal(fake.state.startCalls.length, 2);
    assert.equal(fake.state.startCalls[1].mode, 'direct');
    assert.ok(!fake.state.startCalls[1].firstFrame);
    const video = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(video.mode, 'direct');
    assert.equal(video.parentId, null);
    assert.equal(video.active, true);
    // The old keyframe record remains, but is no longer the parent of the new direct video.
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'keyframe').length, 1);
  });
});

/* ── restart recovery ────────────────────────────────────────────────── */

test('jobs: restart resumes a running video task by polling and continues queued jobs without duplicate creation', async () => {
  const workspace = await tempWorkspace();
  const creds = F.createFakeCredentials({ initial: CRED_KEY });
  const fake1 = F.createFakeProvider({
    generateImage: async () => imageResult(),
    startVideoTask: async () => ({ taskId: 'task_resume', provider: 'minimax' }),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) {
        await F.abortableWait(args.signal);
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }
      return videoResult(args);
    },
  });
  const host1 = createTestHost({ workspace, provider: fake1.provider, credentials: creds.service, timing: FAST_TIMING });
  const server1 = await F.startServer(
    (await import('../src/host/api.js')).createApiHandler(host1),
  );
  let host2 = null;
  try {
    const api1 = (method, routePath, opts) => F.request(server1.baseUrl, method, `/ai-video-api${routePath}`, opts);
    const shotA = simpleShot({ id: 'sht_resume_a' });
    const shotB = simpleShot({ id: 'sht_resume_b' });
    const { pid } = await createProjectWithShots(api1, [shotA, shotB]);
    const started = await api1('POST', `/projects/${pid}/generations`, { json: { shotIds: [shotA.id, shotB.id] } });
    assert.equal(started.status, 202, started.text);
    const [jobA, jobB] = started.data.jobs;
    await waitUntil(
      async () => {
        const disk = await host1.store.readJob(jobA.id);
        return disk && disk.status === 'running' && disk.providerTaskId === 'task_resume' && fake1.state.waitCalls.length === 1;
      },
      { label: 'job A waiting on provider task' },
    );
    // Simulate the plugin process shutting down mid-poll: job A stays "running" with its task id on disk.
    host1.dispose();
    await waitUntil(() => host1.jobs.isIdle(), { label: 'host1 stopped' });
    const diskA = await host1.store.readJob(jobA.id);
    const diskB = await host1.store.readJob(jobB.id);
    assert.equal(diskA.status, 'running');
    assert.equal(diskA.stage, 'video');
    assert.equal(diskA.providerTaskId, 'task_resume');
    assert.ok(diskA.keyframeGenerationId);
    assert.equal(diskB.status, 'queued');

    // "Restart": a fresh host on the same workspace recovers once.
    const fake2 = F.createFakeProvider({ generateImage: async () => imageResult(), startVideoTask: async () => ({ taskId: 'task_b_new', provider: 'minimax' }), waitVideoTask: async (args) => videoResult(args) });
    host2 = createTestHost({ workspace, provider: fake2.provider, credentials: creds.service, timing: FAST_TIMING });
    await host2.recover();
    await host2.jobs.waitForIdle({ timeoutMs: 8000 });

    assert.equal(fake2.state.imageCalls.length, 1, 'only the never-started shot B needs a keyframe');
    assert.equal(fake2.state.startCalls.length, 1, 'the resumed job A must not create a second provider task');
    assert.equal(fake2.state.startCalls[0].shotId, undefined);
    const resumedWaits = fake2.state.waitCalls.filter((call) => call.taskId === 'task_resume');
    assert.equal(resumedWaits.length, 1, 'job A resumes by polling the saved task id');
    assert.equal(fake2.state.waitCalls.length, 2);

    const status = await host2.getStatus(pid);
    assert.equal(status.jobs.length, 2);
    const recoveredA = status.jobs.find((entry) => entry.id === jobA.id);
    const recoveredB = status.jobs.find((entry) => entry.id === jobB.id);
    assert.equal(recoveredA.status, 'succeeded');
    assert.equal(recoveredA.stage, 'done');
    assert.equal(recoveredA.providerTaskId, undefined);
    assert.equal(recoveredB.status, 'succeeded');
    assert.equal(recoveredB.stage, 'done');
    // Shot A: exactly one keyframe (from before the restart) and one video; video parent is that keyframe.
    const gensA = status.generations[shotA.id];
    assert.equal(gensA.filter((gen) => gen.kind === 'keyframe').length, 1);
    assert.equal(gensA.filter((gen) => gen.kind === 'video').length, 1);
    const keyframeA = gensA.find((gen) => gen.kind === 'keyframe');
    const videoA = gensA.find((gen) => gen.kind === 'video');
    assert.equal(videoA.parentId, keyframeA.id);
    assert.equal(videoA.active, true);
    assert.equal(keyframeA.active, true);
    assert.equal(recoveredA.keyframeGenerationId, keyframeA.id);
    assert.equal(recoveredA.videoGenerationId, videoA.id);
    // Shot B ran normally after recovery.
    const gensB = status.generations[shotB.id];
    assert.equal(gensB.length, 2);
    assert.equal(gensB.find((gen) => gen.kind === 'video').active, true);
    // The generation sent the snapshot captured before the restart, identical to the current preview.
    const preview = await host2.promptPreview(pid, shotA.id);
    assert.equal(videoA.prompt, preview.compiled.prompts.video);
    assert.equal(videoA.inputFingerprint, preview.compiled.inputFingerprint);

    // A second recover() call is a no-op for already terminal jobs.
    await host2.recover();
    await host2.jobs.waitForIdle({ timeoutMs: 3000 });
    assert.equal(fake2.state.startCalls.length, 1);
    assert.equal(fake2.state.waitCalls.length, 2);
  } finally {
    host1.dispose();
    host2?.dispose();
    await server1.close().catch(() => {});
    await removeWorkspace(workspace);
  }
});

test('jobs: restart marks interrupted keyframe work failed and allows a retry to regenerate', async () => {
  const workspace = await tempWorkspace();
  const creds = F.createFakeCredentials({ initial: CRED_KEY });
  const fake1 = F.createFakeProvider({
    generateImage: async (args) => {
      await F.abortableWait(args.signal);
      return imageResult();
    },
  });
  const host1 = createTestHost({ workspace, provider: fake1.provider, credentials: creds.service, timing: FAST_TIMING });
  const server1 = await F.startServer((await import('../src/host/api.js')).createApiHandler(host1));
  let host2 = null;
  try {
    const api1 = (method, routePath, opts) => F.request(server1.baseUrl, method, `/ai-video-api${routePath}`, opts);
    const { pid, shot } = await createProjectWithShots(api1, [simpleShot({ id: 'sht_interrupted' })]);
    const started = await api1('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await waitUntil(() => fake1.state.imageCalls.length === 1, { label: 'keyframe call started' });
    host1.dispose();
    await waitUntil(() => host1.jobs.isIdle(), { label: 'host1 stopped' });
    const disk = await host1.store.readJob(jobId);
    assert.equal(disk.status, 'running');
    assert.equal(disk.stage, 'keyframe');
    assert.equal(disk.providerTaskId, null);

    const fake2 = F.createFakeProvider({ generateImage: async () => imageResult() });
    host2 = createTestHost({ workspace, provider: fake2.provider, credentials: creds.service, timing: FAST_TIMING });
    await host2.recover();
    await host2.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = await host2.getStatus(pid);
    let job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.stage, 'keyframe');
    assert.ok(job.error.includes('服务重启导致任务中断'));
    assert.ok(job.error.includes('可重试'));
    assert.equal(job.finishedAt !== null, true);
    assert.deepEqual(status.generations[shot.id], []);
    assert.equal(fake2.state.imageCalls.length, 0);

    // The failed job can be retried and completes normally.
    const retry = await host2.retryJob(jobId);
    assert.equal(retry.job.status, 'queued');
    assert.equal(retry.job.stage, 'keyframe');
    await host2.jobs.waitForIdle({ timeoutMs: 5000 });
    status = await host2.getStatus(pid);
    job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'succeeded');
    assert.equal(fake2.state.imageCalls.length, 1);
    assert.equal(fake2.state.startCalls.length, 1);
    assert.equal(status.generations[shot.id].find((gen) => gen.kind === 'video').active, true);
  } finally {
    host1.dispose();
    host2?.dispose();
    await server1.close().catch(() => {});
    await removeWorkspace(workspace);
  }
});

test('jobs: restart marks a running video stage without a provider task id failed', async () => {
  await withJobApp({ provider: F.createFakeProvider().provider }, async ({ api, host }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_no_task' })]);
    const preview = await previewOf(api, pid, shot.id);
    const settings = await host.engine.readSettings();
    const now = new Date().toISOString();
    const jobId = `job_${randomUUID()}`;
    await host.store.writeJob({
      id: jobId,
      projectId: pid,
      shotId: shot.id,
      mode: 'keyframe',
      status: 'running',
      stage: 'video',
      error: null,
      provider: 'minimax',
      model: 'MiniMax-H3',
      providerTaskId: null,
      keyframeGenerationId: null,
      videoGenerationId: null,
      cancelRequested: false,
      createdAt: now,
      updatedAt: now,
      startedAt: now,
      finishedAt: null,
      compiled: preview.compiled,
      inputFingerprint: preview.compiled.inputFingerprint,
      engineSnapshot: { ...settings.engine },
      shotSnapshot: shot,
      aspectRatio: project.aspectRatio,
      queueOrder: 0,
    });
    await host.recover();
    await host.jobs.waitForIdle({ timeoutMs: 3000 });
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.stage, 'video', 'stage is preserved for diagnostics');
    assert.ok(job.error.includes('服务重启导致任务中断'));
    assert.ok(job.finishedAt);
    assert.deepEqual(status.generations[shot.id], []);
    // It can be retried: no keyframe exists, so the retry redoes the keyframe stage.
    const retry = await api('POST', `/jobs/${jobId}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.stage, 'keyframe');
    assert.equal(retry.data.job.keyframeGenerationId, null);
  });
});

/* ── stale, versions, activation ─────────────────────────────────────── */

test('jobs: stale detection, version activation, and fingerprint round-trip', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_versions', description: '原始分镜描述：林夏把信撕碎。' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const firstKeyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    const firstVideo = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(firstKeyframe.active, true);
    assert.equal(firstVideo.active, true);
    assert.equal(firstKeyframe.stale, false);
    assert.equal(firstVideo.stale, false);
    const originalFingerprint = status.currentFingerprints[shot.id];
    assert.equal(firstVideo.inputFingerprint, originalFingerprint);

    // Edit the shot description → project revision bumps, generations stay but become stale.
    const edited = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: project.revision, shots: [{ ...shot, description: '修改后的描述：林夏把信烧掉。' }] },
    });
    assert.equal(edited.status, 200, edited.text);
    assert.equal(edited.data.project.revision, project.revision + 1);
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.projectRevision, project.revision + 1);
    assert.equal(status.generations[shot.id].length, 2);
    assert.ok(status.generations[shot.id].every((gen) => gen.stale === true));
    assert.ok(status.generations[shot.id].every((gen) => gen.active === true), 'stale does not change active');
    assert.notEqual(status.currentFingerprints[shot.id], originalFingerprint);
    assert.equal(status.generations[shot.id].find((gen) => gen.id === firstVideo.id).prompt, firstVideo.prompt, 'old generation snapshot is immutable');
    assert.equal(status.generations[shot.id].find((gen) => gen.id === firstVideo.id).inputFingerprint, originalFingerprint);

    // Revert the description → fingerprint matches the old snapshot again, so old generations stop being stale.
    const current = (await api('GET', `/projects/${pid}`)).data.project;
    const reverted = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: current.revision, shots: current.shots.map((entry) => ({ ...entry, description: shot.description })) },
    });
    assert.equal(reverted.status, 200, reverted.text);
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints[shot.id], originalFingerprint);
    assert.ok(status.generations[shot.id].every((gen) => gen.stale === false));

    // Edit again and generate a new version: new records become active, old ones inactive + stale.
    const revisionBeforeNew = status.projectRevision;
    const changed = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: revisionBeforeNew, shots: current.shots.map((entry) => ({ ...entry, description: '第二次修改：林夏在雨中回头。' })) },
    });
    assert.equal(changed.status, 200, changed.text);
    const secondStart = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(secondStart.status, 202, secondStart.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.projectRevision, revisionBeforeNew + 1, 'generation does not change project revision');
    assert.equal(status.generations[shot.id].length, 4);
    const byKind = (kind) => status.generations[shot.id].filter((gen) => gen.kind === kind);
    assert.equal(byKind('keyframe').length, 2);
    assert.equal(byKind('video').length, 2);
    assert.equal(byKind('keyframe').filter((gen) => gen.active).length, 1);
    assert.equal(byKind('video').filter((gen) => gen.active).length, 1);
    const secondKeyframe = byKind('keyframe').find((gen) => gen.active);
    const secondVideo = byKind('video').find((gen) => gen.active);
    assert.notEqual(secondKeyframe.id, firstKeyframe.id);
    assert.notEqual(secondVideo.id, firstVideo.id);
    assert.equal(secondKeyframe.stale, false);
    assert.equal(secondVideo.stale, false);
    assert.equal(secondVideo.parentId, secondKeyframe.id);
    assert.ok(byKind('video').find((gen) => gen.id === firstVideo.id).stale === true);
    assert.ok(!byKind('video').find((gen) => gen.id === firstVideo.id).active);
    assert.ok(!byKind('keyframe').find((gen) => gen.id === firstKeyframe.id).active);

    // Switch back to the old video version; project revision is untouched.
    const activateOld = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/${firstVideo.id}/activate`, { json: {} });
    assert.equal(activateOld.status, 200, activateOld.text);
    assert.equal(activateOld.data.projectRevision, revisionBeforeNew + 1);
    assert.ok(activateOld.data.generations && activateOld.data.jobs);
    const afterVideoActivate = activateOld.data.generations[shot.id];
    assert.equal(afterVideoActivate.find((gen) => gen.id === firstVideo.id).active, true);
    assert.equal(afterVideoActivate.find((gen) => gen.id === secondVideo.id).active, false);
    assert.equal(afterVideoActivate.find((gen) => gen.id === secondKeyframe.id).active, true, 'keyframe active flag is per kind');
    assert.equal(afterVideoActivate.find((gen) => gen.id === firstKeyframe.id).active, false);
    // Old version is still stale (content differs from current), the flag is independent of active.
    assert.equal(afterVideoActivate.find((gen) => gen.id === firstVideo.id).stale, true);

    // Switch the keyframe version too, explicitly passing kind.
    const activateOldKeyframe = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/${firstKeyframe.id}/activate`, { json: { kind: 'keyframe' } });
    assert.equal(activateOldKeyframe.status, 200, activateOldKeyframe.text);
    const afterKeyframeActivate = activateOldKeyframe.data.generations[shot.id];
    assert.equal(afterKeyframeActivate.find((gen) => gen.id === firstKeyframe.id).active, true);
    assert.equal(afterKeyframeActivate.find((gen) => gen.id === secondKeyframe.id).active, false);
    assert.equal(afterKeyframeActivate.find((gen) => gen.id === firstVideo.id).active, true, 'video selection untouched');
    // The active version is what the poster/URLs point at: old video still has its old parent.
    assert.equal(afterKeyframeActivate.find((gen) => gen.id === firstVideo.id).parentId, firstKeyframe.id);

    // Invalid activation requests.
    const kindMismatch = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/${firstVideo.id}/activate`, { json: { kind: 'keyframe' } });
    assert.equal(kindMismatch.status, 400, kindMismatch.text);
    const badKind = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/${firstVideo.id}/activate`, { json: { kind: 'other' } });
    assert.equal(badKind.status, 400);
    const missingGen = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/gen_missing/activate`, { json: {} });
    assert.equal(missingGen.status, 404, missingGen.text);
    const wrongShot = await api('POST', `/projects/${pid}/shots/sht_other/generations/${firstVideo.id}/activate`, { json: {} });
    assert.equal(wrongShot.status, 404, wrongShot.text);
    const invalidGenId = await api('POST', `/projects/${pid}/shots/${shot.id}/generations/bad-id/activate`, { json: {} });
    assert.equal(invalidGenId.status, 400);
    assert.equal((await api('POST', `/projects/${pid}/shots/sht_missing/generations/${firstVideo.id}/activate`, { json: {} })).status, 404);

    // Active flags are persisted: a fresh host reads the same selection.
    const host2 = createTestHost({ workspace, provider: F.createFakeProvider().provider, credentials: F.createFakeCredentials({ initial: CRED_KEY }).service, timing: FAST_TIMING });
    const reread = await host2.getStatus(pid);
    assert.equal(reread.generations[shot.id].find((gen) => gen.id === firstVideo.id).active, true);
    assert.equal(reread.generations[shot.id].find((gen) => gen.id === secondVideo.id).active, false);
    assert.equal(reread.generations[shot.id].find((gen) => gen.id === firstKeyframe.id).active, true);
    assert.equal(reread.generations[shot.id].find((gen) => gen.id === secondKeyframe.id).active, false);
    host2.dispose();

    // Overview generatedCount counts shots with an active video.
    const overview = await api('GET', '/overview');
    assert.equal(overview.data.projects.find((entry) => entry.id === pid).generatedCount, 1);
  });
});

/* ── legacy wire flow through the job pipeline ───────────────────────── */

test('jobs: legacy video model runs the keyframe→legacy pipeline and a legacy direct request is rejected', async () => {
  const fake = F.createFakeMiniMaxFetch({ legacyQueryStatuses: ['Processing', 'Success'], taskId: 'legacy_job_task' });
  await withJobApp({ fetch: fake.fetch }, async ({ api, host }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_legacy', plannedDurationSec: 6 })]);
    const engine = await api('PATCH', '/engine', { json: { engine: { videoModel: 'MiniMax-Hailuo-02' } } });
    assert.equal(engine.status, 200, engine.text);
    const preview = await previewOf(api, pid, shot.id);
    assert.equal(preview.validator.canGenerate, true, JSON.stringify(preview.validator.errors));

    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(started.status, 202, started.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const calls = fake.state.calls;
    assert.deepEqual(
      calls.map((call) => `${call.method} ${call.url}`),
      [
        'POST https://api.minimax.cn/v1/images/generations',
        'GET https://cdn.example/keyframe.png',
        'POST https://api.minimax.cn/v1/video_generation',
        'GET https://api.minimax.cn/v1/query/video_generation?task_id=legacy_job_task',
        'GET https://api.minimax.cn/v1/query/video_generation?task_id=legacy_job_task',
        'GET https://api.minimax.cn/v1/files/retrieve?file_id=file_1',
        'GET https://cdn.example/clip.mp4',
      ],
    );
    const videoCall = calls[2];
    assert.equal(videoCall.body.model, 'MiniMax-Hailuo-02');
    assert.equal(videoCall.body.duration, 6);
    assert.equal(videoCall.body.resolution, '768P');
    assert.equal(videoCall.body.prompt_optimizer, true);
    assert.equal(videoCall.body.generate_audio, undefined);
    assert.equal(videoCall.body.ratio, undefined);
    assert.equal(videoCall.body.first_frame_image, `data:image/png;base64,${F.validPng(1024, 576).toString('base64')}`);
    assert.equal(videoCall.body.prompt, preview.compiled.prompts.video);

    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const job = status.jobs[0];
    assert.equal(job.status, 'succeeded');
    assert.equal(job.model, 'MiniMax-Hailuo-02');
    const video = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(video.model, 'MiniMax-Hailuo-02');
    assert.equal(video.prompt, preview.compiled.prompts.video);
    assert.equal(video.files[0].width, 1280);
    assert.equal(video.files[0].height, 720);
    assert.equal(video.files[0].durationSec, 6);
    assert.equal(video.parentId, status.generations[shot.id].find((gen) => gen.kind === 'keyframe').id);

    // Direct + legacy + references is blocked by the validator at request time.
    const { asset: char, media: charMedia } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    const direct = simpleShot({ id: 'sht_legacy_direct', generationMode: 'direct', characterIds: [char.id], referenceMediaIds: [charMedia[0].id] });
    const other = await createProjectWithShots(api, [direct]);
    const callsBefore = fake.state.calls.length;
    const rejected = await api('POST', `/projects/${other.pid}/generations`, { json: { shotIds: [direct.id] } });
    assert.equal(rejected.status, 422, rejected.text);
    assert.ok(rejected.data.error.details[0].errors.some((error) => error.includes('不支持参考图直出')));
    assert.equal(fake.state.calls.length, callsBefore);
    assert.equal((await api('GET', `/projects/${other.pid}/status`)).data.jobs.length, 0);
  });
});

test('jobs: deleting a project aborts its active job and removes its job files', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    startVideoTask: async () => ({ taskId: 'task_deleted', provider: 'minimax' }),
    waitVideoTask: async (args) => {
      await F.abortableWait(args.signal);
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_delete_active' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await waitUntil(
      async () => {
        const disk = await host.store.readJob(jobId);
        return disk && disk.status === 'running' && disk.providerTaskId === 'task_deleted' && fake.state.waitCalls.length === 1;
      },
      { label: 'job waiting on provider before project delete' },
    );
    const deleted = await api('DELETE', `/projects/${pid}`);
    assert.equal(deleted.status, 200, deleted.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal((await api('GET', `/projects/${pid}`)).status, 404);
    assert.deepEqual(await host.store.listProjectJobs(pid, 50), []);
    const { promises: fs } = await import('node:fs');
    await assert.rejects(fs.stat(`${workspace}/projects/${pid}`));
    // The aborted job must not recreate project directories after deletion.
    await new Promise((resolve) => setTimeout(resolve, 30));
    await assert.rejects(fs.stat(`${workspace}/projects/${pid}`));
  });
});

test('jobs: JPEG keyframe bytes are stored, served, and forwarded to video as JPEG', async () => {
  const jpeg = F.validJpeg(1024, 576);
  // H3 image returns JPEG bytes even though output_format/URL/Content-Type claim PNG.
  const fake = F.createFakeMiniMaxFetch({
    imageBytes: jpeg,
    imageSize: '1024x576',
    queryStatuses: ['succeeded'],
    download: ({ call, response }) => (call.url.endsWith('.png') ? response(200, jpeg, 'image/png') : undefined),
  });
  await withJobApp({ fetch: fake.fetch }, async ({ api, host, baseUrl, workspace }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_jpeg' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    assert.equal(started.status, 202, started.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    const imageCall = fake.state.calls.find((call) => call.url.endsWith('/v1/images/generations'));
    assert.equal(imageCall.body.output_format, 'png');
    const videoCall = fake.state.calls.find((call) => call.url.endsWith('/v2/video_generation'));
    assert.equal(
      videoCall.body.content[1].image_url.url,
      `data:image/jpeg;base64,${jpeg.toString('base64')}`,
      'the first-frame data URI uses the sniffed JPEG MIME',
    );
    assert.ok(!videoCall.body.content[1].image_url.url.startsWith('data:image/png'));

    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const keyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    const video = status.generations[shot.id].find((gen) => gen.kind === 'video');
    assert.equal(keyframe.files[0].filename, 'keyframe.jpg');
    assert.equal(keyframe.files[0].mime, 'image/jpeg');
    assert.equal(keyframe.files[0].bytes, jpeg.length);
    assert.equal(keyframe.files[0].width, 1024);
    assert.equal(keyframe.files[0].height, 576);
    assert.equal(keyframe.files[0].url, `/ai-video-api/media/generation/${pid}/${shot.id}/${keyframe.id}/keyframe.jpg`);
    assert.equal(video.posterUrl, keyframe.files[0].url);

    // Served with the real Content-Type and bytes.
    const media = await rawRequest(baseUrl, 'GET', keyframe.files[0].url, { raw: true });
    assert.equal(media.status, 200);
    assert.equal(media.headers['content-type'], 'image/jpeg');
    assert.deepEqual(media.body, jpeg);

    // Disk file + meta agree on .jpg / image/jpeg.
    const meta = await readWorkspaceJson(workspace, `projects/${pid}/generations/${shot.id}/${keyframe.id}/meta.json`);
    assert.equal(meta.files[0].file, 'keyframe.jpg');
    assert.equal(meta.files[0].mime, 'image/jpeg');
    await fs.stat(path.join(workspace, 'projects', pid, 'generations', shot.id, keyframe.id, 'keyframe.jpg'));
  });
});

test('jobs: a 402 plan restriction keeps the keyframe and passes the provider message to the job error', async () => {
  const planMessage = '当前 Token Plan 套餐等级不支持该模型，请升级套餐后使用。 (2068)';
  const fake = F.createFakeMiniMaxFetch({
    imageBytes: F.validPng(1024, 576),
    videoCreateStatus: 402,
    videoCreateErrorBody: { error: { message: planMessage, type: 'insufficient_balance', http_code: 402 } },
  });
  await withJobApp({ fetch: fake.fetch }, async ({ api, host, workspace }) => {
    const { pid, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_plan_402' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shot.id] } });
    const jobId = started.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });

    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const job = status.jobs.find((entry) => entry.id === jobId);
    assert.equal(job.status, 'failed');
    assert.equal(job.stage, 'video', 'failure happened while creating the video task');
    assert.ok(job.error.includes('HTTP 402'), job.error);
    assert.ok(job.error.includes('当前 Token Plan 套餐等级不支持该模型'), job.error);
    assert.ok(job.error.includes('(2068)'), job.error);
    assert.ok(!job.error.includes(CRED_KEY), 'provider errors never include the API key');
    assert.ok(job.finishedAt);
    // The successful keyframe is kept as the active version; no video generation was recorded.
    const keyframe = status.generations[shot.id].find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframe && keyframe.active);
    assert.equal(job.keyframeGenerationId, keyframe.id);
    assert.equal(status.generations[shot.id].filter((gen) => gen.kind === 'video').length, 0);
    assert.equal(fake.state.videoCreates, 1, 'video creation POST is not auto-retried');
    assert.equal(fake.state.downloads, 1, 'only the keyframe was downloaded');
    assert.equal(status.projectRevision, 2, 'project revision is unaffected by job failure');
    const storedJob = await readWorkspaceJson(workspace, `jobs/${jobId}.json`);
    assert.ok(storedJob.error.includes('Token Plan'));
    assert.ok(!JSON.stringify(storedJob).includes(CRED_KEY));
  });
});

/* ── M1.6: resolved fingerprint, legacy compatibility, and scheme-aware reuse ── */

test('jobs: resolved-v1 generations ignore tag/unused-config edits but track selected config, references and primary fallback', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { asset: created, media } = await createAssetWithImages(api, {
      kind: 'character',
      name: '林夏',
      images: 2,
      description: '蓝色风衣。',
    });
    const [m0, m1] = media.map((item) => item.id);
    const rain = { id: 'var_rain00000001', name: '雨夜红雨衣', description: '红色雨衣。', facetValues: { costume: '红色雨衣' }, referenceImageMediaIds: [m1] };
    const same = { id: 'var_same00000001', name: '同内容配置', description: created.description, facetValues: {}, referenceImageMediaIds: [m0] };
    const unused = { id: 'var_unused000001', name: '未选配置', description: '未选描述。', facetValues: { costume: '白衬衫' }, referenceImageMediaIds: [m0] };
    let patched = await api('PATCH', `/assets/${created.id}`, { json: { baseRevision: created.revision, variants: [rain, same, unused] } });
    assert.equal(patched.status, 200, patched.text);
    let asset = patched.data.asset;
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_stale_v16', characterIds: [asset.id] })]);
    const generate = async () => {
      const start = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_stale_v16'] } });
      assert.equal(start.status, 202, start.text);
      await host.jobs.waitForIdle({ timeoutMs: 5000 });
      return (await api('GET', `/projects/${pid}/status`)).data;
    };
    const patchShot = async (changes) => {
      const project = (await api('GET', `/projects/${pid}`)).data.project;
      const response = await api('PATCH', `/projects/${pid}`, {
        json: { baseRevision: project.revision, shots: [{ ...project.shots[0], ...changes }] },
      });
      assert.equal(response.status, 200, response.text);
      return response.data.project.shots[0];
    };

    let status = await generate();
    let gens = status.generations.sht_stale_v16;
    assert.equal(gens.length, 2);
    const defaultGenIds = new Set(gens.map((gen) => gen.id));
    for (const gen of gens) {
      assert.equal(gen.fingerprintScheme, 'resolved-v1');
      assert.equal(gen.stale, false);
      assert.equal(gen.inputFingerprint, status.currentFingerprints.sht_stale_v16);
    }
    const fp0 = status.currentFingerprints.sht_stale_v16;
    const meta = await readWorkspaceJson(workspace, `projects/${pid}/generations/sht_stale_v16/${gens[0].id}/meta.json`);
    assert.equal(meta.fingerprintScheme, 'resolved-v1');
    assert.equal(meta.inputFingerprint, fp0);
    const firstPrompt = gens.find((gen) => gen.kind === 'video').prompt;
    assert.ok(firstPrompt.includes('蓝色风衣。'));
    assert.ok(!firstPrompt.includes('雨夜红雨衣'));

    // Tag/alias/summary + unused-config edits bump the asset revision, but never stale resolved records.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, tags: ['主角', '雨夜'], aliases: ['夏夏'], summary: '新概要' },
    });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === false));
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: {
        baseRevision: asset.revision,
        variants: [rain, same, { ...unused, description: '未选配置改描述', facetValues: { costume: '改成别的' }, referenceImageMediaIds: [m0] }],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === false), 'editing an unselected config does not stale resolved generations');

    // A config with identical resolved content → same fingerprint, still not stale.
    await patchShot({ assetVariants: { [asset.id]: 'var_same00000001' } });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === false));

    // Explicit reference mode resolving to the same actual list → same fingerprint.
    await patchShot({ assetVariants: {}, referenceMediaIds: [m0] });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === false));

    // Explicit reference change → stale; reverting → not stale.
    await patchShot({ referenceMediaIds: [m1] });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.notEqual(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === true));
    await patchShot({ referenceMediaIds: [m0] });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === false));

    // Selecting the rain config (different description/facets/refs) → stale; a new generation uses it.
    await patchShot({ assetVariants: { [asset.id]: 'var_rain00000001' }, referenceMediaIds: null });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    const rainFp = status.currentFingerprints.sht_stale_v16;
    assert.notEqual(rainFp, fp0);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === true));
    status = await generate();
    gens = status.generations.sht_stale_v16;
    assert.equal(gens.length, 4);
    const rainGenIds = new Set(gens.filter((gen) => gen.inputFingerprint === rainFp).map((gen) => gen.id));
    assert.equal(rainGenIds.size, 2);
    const staleOf = (group) => status.generations.sht_stale_v16.filter((gen) => group.has(gen.id));
    const newVideo = gens.find((gen) => gen.kind === 'video' && gen.active);
    const oldVideo = gens.find((gen) => gen.kind === 'video' && !gen.active);
    assert.equal(newVideo.fingerprintScheme, 'resolved-v1');
    assert.equal(newVideo.stale, false);
    assert.equal(newVideo.inputFingerprint, rainFp);
    assert.ok(newVideo.prompt.includes('描述：红色雨衣。'));
    assert.ok(newVideo.prompt.includes('服装：红色雨衣'));
    assert.ok(!newVideo.prompt.includes('雨夜红雨衣'), 'config name is not sent to the model');
    assert.ok(!newVideo.prompt.includes('蓝色风衣。'));
    assert.equal(oldVideo.stale, true);
    assert.equal(oldVideo.prompt, firstPrompt, 'old snapshot is immutable');
    assert.equal(fake.state.imageCalls.length, 2);
    assert.equal(fake.state.startCalls.length, 2);

    // Editing the selected config's description → stale; reverting → not stale.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [{ ...rain, description: '红色雨衣，改了描述。' }, same, unused] },
    });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === true));
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [rain, same, unused] },
    });
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, rainFp);
    assert.ok(staleOf(rainGenIds).every((gen) => gen.stale === false), 'reverting the selected config restores the fingerprint');
    assert.ok(staleOf(defaultGenIds).every((gen) => gen.stale === true), 'default-config generations remain stale while rain is selected');

    // Editing the selected config's reference set in auto mode → stale; reverting → not stale.
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [{ ...rain, referenceImageMediaIds: [m0, m1] }, same, unused] },
    });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.notEqual(status.currentFingerprints.sht_stale_v16, rainFp);
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === true));
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, variants: [rain, same, unused] },
    });
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, rainFp);
    assert.ok(staleOf(rainGenIds).every((gen) => gen.stale === false));
    assert.ok(staleOf(defaultGenIds).every((gen) => gen.stale === true));

    // Back to the default config: manual default refs / primary fallback semantics.
    await patchShot({ assetVariants: {}, referenceMediaIds: null });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(staleOf(defaultGenIds).every((gen) => gen.stale === false));
    assert.ok(staleOf(rainGenIds).every((gen) => gen.stale === true));
    patched = await api('PATCH', `/assets/${asset.id}`, {
      json: { baseRevision: asset.revision, defaultReferenceImageMediaIds: [m0, m1] },
    });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.notEqual(status.currentFingerprints.sht_stale_v16, fp0, 'multi-image manual default refs change automatic references');
    const manualFp = status.currentFingerprints.sht_stale_v16;
    assert.ok(status.generations.sht_stale_v16.every((gen) => gen.stale === true));
    // Primary changes are irrelevant while the default set is manually fixed.
    let mediaPatch = await api('PATCH', `/assets/${asset.id}/media/${m1}`, { json: { baseRevision: asset.revision, primary: true } });
    assert.equal(mediaPatch.status, 200, mediaPatch.text);
    asset = mediaPatch.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, manualFp, 'primary is irrelevant while the default set is manually fixed');
    // Clearing manual fixation falls back to the current primary (m1) → different from fp0.
    patched = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: asset.revision, defaultReferenceImageMediaIds: null } });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.notEqual(status.currentFingerprints.sht_stale_v16, fp0, 'clearing manual fixation falls back to the new primary');
    // Restore primary m0 → back to fp0 and old generations stop being stale.
    mediaPatch = await api('PATCH', `/assets/${asset.id}/media/${m0}`, { json: { baseRevision: asset.revision, primary: true } });
    assert.equal(mediaPatch.status, 200, mediaPatch.text);
    asset = mediaPatch.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.currentFingerprints.sht_stale_v16, fp0);
    assert.ok(staleOf(defaultGenIds).every((gen) => gen.stale === false));
    assert.ok(staleOf(rainGenIds).every((gen) => gen.stale === true));
    assert.ok(asset);
  });
});

test('jobs: legacy records keep the revision fingerprint and become stale when a non-default config is selected', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { asset: created } = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 1 });
    let patched = await api('PATCH', `/assets/${created.id}`, {
      json: {
        baseRevision: created.revision,
        variants: [{ id: 'var_rain00000001', name: '雨夜红雨衣', description: '红色雨衣', facetValues: {}, referenceImageMediaIds: [] }],
      },
    });
    assert.equal(patched.status, 200, patched.text);
    let asset = patched.data.asset;
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_legacy_a', characterIds: [asset.id] })]);
    const start = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_legacy_a'] } });
    assert.equal(start.status, 202, start.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const projectA = (await api('GET', `/projects/${pid}`)).data.project;
    const assetsById = new Map((await host.store.listAssets()).map((entry) => [entry.id, entry]));
    const legacyFp = computeInputFingerprint({ project: projectA, shot: projectA.shots[0], assetsById });
    let gens = status.generations.sht_legacy_a;
    assert.equal(gens.length, 2);
    assert.ok(gens.every((gen) => gen.fingerprintScheme === 'resolved-v1'));
    assert.notEqual(legacyFp, status.currentFingerprints.sht_legacy_a, 'legacy and resolved fingerprints differ');
    // Downgrade the real records to legacy (no scheme) carrying the current legacy revision fingerprint.
    for (const gen of gens) {
      // eslint-disable-next-line no-await-in-loop
      const meta = await host.store.readGeneration(pid, 'sht_legacy_a', gen.id);
      delete meta.fingerprintScheme;
      meta.inputFingerprint = legacyFp;
      // eslint-disable-next-line no-await-in-loop
      await host.store.writeGenerationMeta(pid, 'sht_legacy_a', gen.id, meta);
    }
    status = (await api('GET', `/projects/${pid}/status`)).data;
    gens = status.generations.sht_legacy_a;
    assert.ok(gens.every((gen) => gen.fingerprintScheme === 'legacy'));
    assert.ok(gens.every((gen) => gen.stale === false), 'upgrading does not stale legacy records by itself');
    // Old revision rule: a tag edit bumps the asset revision → legacy records stale.
    patched = await api('PATCH', `/assets/${asset.id}`, { json: { baseRevision: asset.revision, tags: ['新标签'] } });
    assert.equal(patched.status, 200, patched.text);
    asset = patched.data.asset;
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.ok(
      status.generations.sht_legacy_a.every((gen) => gen.fingerprintScheme === 'legacy' && gen.stale === true),
      'legacy records still follow revision-based staleness',
    );
    // A new generation is resolved-v1 and current; legacy records stay stale and inactive.
    const startNew = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_legacy_a'] } });
    assert.equal(startNew.status, 202, startNew.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    const resolvedGens = status.generations.sht_legacy_a.filter((gen) => gen.fingerprintScheme === 'resolved-v1');
    assert.equal(resolvedGens.length, 2);
    assert.ok(resolvedGens.every((gen) => gen.active === true && gen.stale === false));
    assert.ok(status.generations.sht_legacy_a.filter((gen) => gen.fingerprintScheme === 'legacy').every((gen) => gen.active === false && gen.stale === true));

    // Fresh project with legacy records matching the current legacy fingerprint: selecting a
    // non-default config forces stale even though legacy fingerprints ignore assetVariants.
    const { pid: pid2 } = await createProjectWithShots(api, [simpleShot({ id: 'sht_legacy_b', characterIds: [asset.id] })]);
    const startB = await api('POST', `/projects/${pid2}/generations`, { json: { shotIds: ['sht_legacy_b'] } });
    assert.equal(startB.status, 202, startB.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const projectB = (await api('GET', `/projects/${pid2}`)).data.project;
    const assets2 = new Map((await host.store.listAssets()).map((entry) => [entry.id, entry]));
    const legacyB = computeInputFingerprint({ project: projectB, shot: projectB.shots[0], assetsById: assets2 });
    for (const gen of (await api('GET', `/projects/${pid2}/status`)).data.generations.sht_legacy_b) {
      // eslint-disable-next-line no-await-in-loop
      const meta = await host.store.readGeneration(pid2, 'sht_legacy_b', gen.id);
      delete meta.fingerprintScheme;
      meta.inputFingerprint = legacyB;
      // eslint-disable-next-line no-await-in-loop
      await host.store.writeGenerationMeta(pid2, 'sht_legacy_b', gen.id, meta);
    }
    status = (await api('GET', `/projects/${pid2}/status`)).data;
    assert.ok(status.generations.sht_legacy_b.every((gen) => gen.fingerprintScheme === 'legacy' && gen.stale === false));
    const selectVariant = await api('PATCH', `/projects/${pid2}`, {
      json: { baseRevision: projectB.revision, shots: [{ ...projectB.shots[0], assetVariants: { [asset.id]: 'var_rain00000001' } }] },
    });
    assert.equal(selectVariant.status, 200, selectVariant.text);
    const projectBSelected = (await api('GET', `/projects/${pid2}`)).data.project;
    const legacyBAfter = computeInputFingerprint({ project: projectBSelected, shot: projectBSelected.shots[0], assetsById: assets2 });
    assert.equal(legacyBAfter, legacyB, 'legacy fingerprint ignores assetVariants');
    status = (await api('GET', `/projects/${pid2}/status`)).data;
    assert.ok(status.generations.sht_legacy_b.every((gen) => gen.stale === true), 'selecting a non-default config forces legacy records stale');
    const unselect = await api('PATCH', `/projects/${pid2}`, {
      json: { baseRevision: projectBSelected.revision, shots: [{ ...projectBSelected.shots[0], assetVariants: {} }] },
    });
    assert.equal(unselect.status, 200, unselect.text);
    status = (await api('GET', `/projects/${pid2}/status`)).data;
    assert.ok(status.generations.sht_legacy_b.every((gen) => gen.stale === false), 'clearing the selection restores the legacy match');
  });
});

test('jobs: keyframe reuse only matches the same fingerprint scheme; legacy keyframes are regenerated', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) throw new ProviderCallError('视频生成失败：first', { code: 'provider' });
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_scheme_gate' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_scheme_gate'] } });
    assert.equal(started.status, 202, started.text);
    const jobId = started.data.jobs[0].id;
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const keyframe = status.generations.sht_scheme_gate.find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframe);
    assert.equal(keyframe.fingerprintScheme, 'resolved-v1');
    assert.equal(keyframe.stale, false);
    // Downgrade to a legacy keyframe while keeping the SAME inputFingerprint as the current resolved one.
    const meta = await host.store.readGeneration(pid, 'sht_scheme_gate', keyframe.id);
    delete meta.fingerprintScheme;
    await host.store.writeGenerationMeta(pid, 'sht_scheme_gate', keyframe.id, meta);
    // Retry: the resolved-v1 job must not reuse a legacy keyframe even with a matching fingerprint.
    const retry = await api('POST', `/jobs/${jobId}/retry`, { json: {} });
    assert.equal(retry.status, 200, retry.text);
    assert.equal(retry.data.job.stage, 'keyframe', 'legacy keyframe is not reused');
    assert.equal(retry.data.job.keyframeGenerationId, null);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(fake.state.imageCalls.length, 2, 'a new keyframe was generated instead of reusing the legacy one');
    const keyframes = status.generations.sht_scheme_gate.filter((gen) => gen.kind === 'keyframe');
    assert.equal(keyframes.length, 2);
    const newKeyframe = keyframes.find((gen) => gen.fingerprintScheme === 'resolved-v1');
    assert.ok(newKeyframe);
    assert.notEqual(newKeyframe.id, keyframe.id);
    assert.equal(newKeyframe.active, true);
    assert.equal(newKeyframe.stale, false);
    const oldKeyframe = keyframes.find((gen) => gen.id === keyframe.id);
    assert.equal(oldKeyframe.fingerprintScheme, 'legacy');
    assert.equal(oldKeyframe.active, false);
    const video = status.generations.sht_scheme_gate.find((gen) => gen.kind === 'video');
    assert.equal(video.parentId, newKeyframe.id);
    assert.equal(video.fingerprintScheme, 'resolved-v1');
    assert.equal(video.stale, false);
    assert.equal(status.jobs.find((job) => job.id === jobId).status, 'succeeded');
  });
});

test('jobs: a pre-M1.6 job snapshot without a scheme finishes as a legacy record', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_inflight_legacy' })]);
    const project = (await api('GET', `/projects/${pid}`)).data.project;
    const assetsById = new Map((await host.store.listAssets()).map((entry) => [entry.id, entry]));
    const legacyFp = computeInputFingerprint({ project, shot: project.shots[0], assetsById });
    // Simulate an in-flight pre-upgrade job: its compiled snapshot has no scheme
    // and carries only the legacy revision fingerprint.
    const meta = await host.jobs.recordGeneration({
      projectId: pid,
      shotId: 'sht_inflight_legacy',
      kind: 'keyframe',
      mode: 'keyframe',
      parentId: null,
      compiled: { inputFingerprint: legacyFp, mode: 'keyframe', prompts: {}, layers: [], references: [], assetSelections: [] },
      prompt: 'legacy prompt',
      engineSnapshot: { imageModel: 'MiniMax-H3-Image', videoResolution: '768P', imageArea: '2K' },
      aspectRatio: '16:9',
      plannedDurationSec: 6,
      imageResult: imageResult(),
    });
    assert.equal(meta.fingerprintScheme, 'legacy');
    assert.equal(meta.inputFingerprint, legacyFp);
    const raw = await readWorkspaceJson(workspace, `projects/${pid}/generations/sht_inflight_legacy/${meta.id}/meta.json`);
    assert.equal(raw.fingerprintScheme, 'legacy');
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const view = status.generations.sht_inflight_legacy.find((gen) => gen.id === meta.id);
    assert.equal(view.fingerprintScheme, 'legacy');
    assert.equal(view.stale, false, 'legacy comparison matches the current legacy fingerprint');
    // Including a non-default selection forces it stale (it was generated before that config could apply).
    const current = status.generations.sht_inflight_legacy;
    assert.equal(current.length, 1);
  });
});

/* ── M1.5: auto duration validation, plan skip/stale, and generation deletion ── */

test('jobs: auto duration is warning-only in preview but strictly validated at job creation', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid } = await createProjectWithShots(api, [
      simpleShot({ id: 'sht_auto_gate', title: '自动时长镜', durationMode: 'auto', plannedDurationSec: 20 }),
    ]);
    // Preview: warning only (autoDurationPending), not blocked.
    const preview = await previewOf(api, pid, 'sht_auto_gate');
    assert.equal(preview.validator.canGenerate, true, JSON.stringify(preview.validator.errors));
    assert.ok(preview.validator.warnings.some((warning) => warning.includes('autoDurationPending')));

    // Directly creating a job with the unsupported auto estimate → 422; no job, no provider call.
    const rejected = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_auto_gate'] } });
    assert.equal(rejected.status, 422, rejected.text);
    assert.equal(rejected.data.error.code, 'generation-unavailable');
    const errors = rejected.data.error.details[0].errors.join('\n');
    assert.ok(errors.includes('仅支持') && errors.includes('自动时长') && errors.includes('重新估算'));
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs.length, 0);
    assert.equal(fake.state.imageCalls.length + fake.state.startCalls.length, 0);

    // Fixed with the same unsupported duration → still rejected (M1 fixed behavior unchanged).
    const before = (await api('GET', `/projects/${pid}`)).data.project;
    const fixedPatch = await api('PATCH', `/projects/${pid}`, {
      json: { baseRevision: before.revision, shots: [{ ...before.shots[0], durationMode: 'fixed' }] },
    });
    assert.equal(fixedPatch.status, 200, fixedPatch.text);
    const fixedRejected = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_auto_gate'] } });
    assert.equal(fixedRejected.status, 422, fixedRejected.text);
    assert.ok(fixedRejected.data.error.details[0].errors.some((error) => error.includes('仅支持') && error.includes('计划时长')));

    // Back to auto with a supported estimate (as the plan endpoint would write) → creation succeeds.
    const autoPatch = await api('PATCH', `/projects/${pid}`, {
      json: {
        baseRevision: fixedPatch.data.project.revision,
        shots: [{ ...fixedPatch.data.project.shots[0], durationMode: 'auto', plannedDurationSec: 6 }],
      },
    });
    assert.equal(autoPatch.status, 200, autoPatch.text);
    const accepted = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_auto_gate'] } });
    assert.equal(accepted.status, 202, accepted.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.jobs[0].status, 'succeeded');
  });
});

test('jobs: plan changing an auto duration marks existing generations stale and later jobs use the new duration', async () => {
  const llmFake = F.createFakeLlm({
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' },
    responses: [JSON.stringify({ plans: [{ index: 1, durationSec: 9, reason: '动作更长' }] })],
  });
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider, llm: llmFake.llm, defaultModel: llmFake.defaultModel }, async ({ api, host }) => {
    const { pid } = await createProjectWithShots(api, [
      simpleShot({ id: 'sht_auto_stale', durationMode: 'auto', plannedDurationSec: 6 }),
    ]);
    const first = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_auto_stale'] } });
    assert.equal(first.status, 202, first.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const firstGens = status.generations.sht_auto_stale;
    assert.equal(firstGens.length, 2);
    assert.ok(firstGens.every((gen) => gen.stale === false && gen.active === true));
    const firstFingerprint = status.currentFingerprints.sht_auto_stale;
    const firstPrompt = firstGens.find((gen) => gen.kind === 'video').prompt;
    assert.equal(fake.state.startCalls[0].durationSec, 6);

    // Plan changes the auto estimate 6 → 9 through the shared breakdown model.
    const plan = await api('POST', `/projects/${pid}/durations/plan`, { json: { shotIds: ['sht_auto_stale'] } });
    assert.equal(plan.status, 200, plan.text);
    assert.equal(plan.data.plan[0].durationSec, 9);
    assert.equal(plan.data.project.revision, 3);
    assert.equal(plan.data.project.shots[0].plannedDurationSec, 9);
    assert.equal(llmFake.calls.length, 1);

    // Old generations are kept and active, but stale; their snapshots are immutable.
    status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.projectRevision, 3);
    assert.notEqual(status.currentFingerprints.sht_auto_stale, firstFingerprint);
    for (const gen of status.generations.sht_auto_stale) {
      assert.equal(gen.stale, true, `${gen.kind} becomes stale after the duration change`);
      assert.equal(gen.active, true);
      assert.equal(gen.inputFingerprint, firstFingerprint, 'generation fingerprint snapshot is unchanged');
    }
    assert.equal(status.generations.sht_auto_stale.find((gen) => gen.kind === 'video').prompt, firstPrompt);
    assert.equal((await previewOf(api, pid, 'sht_auto_stale')).compiled.inputFingerprint, status.currentFingerprints.sht_auto_stale);

    // A later generation uses the new estimate (9s) and becomes active; old ones stay stale.
    const second = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_auto_stale'] } });
    assert.equal(second.status, 202, second.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal(fake.state.startCalls[1].durationSec, 9, 'new job uses the refreshed plannedDurationSec');
    status = (await api('GET', `/projects/${pid}/status`)).data;
    const gens = status.generations.sht_auto_stale;
    assert.equal(gens.length, 4);
    const activeVideo = gens.find((gen) => gen.kind === 'video' && gen.active);
    const activeKeyframe = gens.find((gen) => gen.kind === 'keyframe' && gen.active);
    assert.equal(activeVideo.stale, false);
    assert.equal(activeKeyframe.stale, false);
    assert.equal(activeVideo.params.durationSec, 9);
    assert.equal(activeKeyframe.params.durationSec, 9);
    for (const oldId of firstGens.map((gen) => gen.id)) {
      const old = gens.find((gen) => gen.id === oldId);
      assert.equal(old.active, false, 'old version is no longer active');
      assert.equal(old.stale, true);
    }
    assert.equal(status.projectRevision, 3, 'generation does not bump the project revision');
  });
});

test('jobs: duration plan skips shots with active jobs and keeps the running job snapshot intact', async () => {
  const gate = F.deferred();
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    startVideoTask: async () => ({ taskId: 'task_plan_active', provider: 'minimax' }),
    waitVideoTask: async (args) => {
      await gate.promise;
      return videoResult(args);
    },
  });
  const llmFake = F.createFakeLlm({
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' },
    responses: [JSON.stringify({ plans: [{ index: 1, durationSec: 8, reason: '估算' }] })],
  });
  await withJobApp({ provider: fake.provider, llm: llmFake.llm, defaultModel: llmFake.defaultModel }, async ({ api, host }) => {
    const shotA = simpleShot({ id: 'sht_plan_a', title: '进行中镜', description: '进行中的描述', durationMode: 'auto', plannedDurationSec: 6 });
    const shotB = simpleShot({ id: 'sht_plan_b', title: '待估算镜', description: '待估算的描述', durationMode: 'auto', plannedDurationSec: 6 });
    const { pid } = await createProjectWithShots(api, [shotA, shotB], { title: '活动任务' });
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_plan_a'] } });
    assert.equal(started.status, 202, started.text);
    const jobId = started.data.jobs[0].id;
    await waitUntil(
      async () => {
        const disk = await host.store.readJob(jobId);
        return disk && disk.status === 'running' && disk.providerTaskId === 'task_plan_active' && fake.state.waitCalls.length === 1;
      },
      { label: 'job running at provider poll' },
    );

    // All-active selection → skipped entry + warning, no model call, no revision bump.
    const onlyActive = await api('POST', `/projects/${pid}/durations/plan`, { json: { shotIds: ['sht_plan_a'] } });
    assert.equal(onlyActive.status, 200, onlyActive.text);
    assert.equal(llmFake.calls.length, 0, 'no processable target → no model call');
    assert.equal(onlyActive.data.plan.length, 1);
    assert.deepEqual(onlyActive.data.plan[0], {
      shotId: 'sht_plan_a',
      title: '进行中镜',
      previousDurationSec: 6,
      durationSec: 6,
      changed: false,
      reason: '',
      skipped: 'active-job',
    });
    assert.equal(onlyActive.data.warnings.length, 1);
    assert.ok(onlyActive.data.warnings[0].includes('进行中镜') && onlyActive.data.warnings[0].includes('跳过'));
    assert.equal(onlyActive.data.project.revision, 2);
    assert.equal(onlyActive.data.project.shots[0].plannedDurationSec, 6);

    // Omitted selection = all auto: A skipped, B estimated as index 1; only B is written.
    const mixed = await api('POST', `/projects/${pid}/durations/plan`, { json: {} });
    assert.equal(mixed.status, 200, mixed.text);
    assert.equal(llmFake.calls.length, 1);
    const prompt = llmFake.calls[0].messages[0].content[0].text;
    assert.ok(prompt.includes('待估算镜') && prompt.includes('待估算的描述'));
    assert.ok(!prompt.includes('进行中镜'), 'active-job shot is not sent to the model');
    assert.deepEqual(mixed.data.plan.map((entry) => entry.shotId), ['sht_plan_a', 'sht_plan_b']);
    assert.equal(mixed.data.plan[0].skipped, 'active-job');
    assert.equal(mixed.data.plan[0].changed, false);
    assert.deepEqual(mixed.data.plan[1], {
      shotId: 'sht_plan_b',
      title: '待估算镜',
      previousDurationSec: 6,
      durationSec: 8,
      changed: true,
      reason: '估算',
      skipped: null,
    });
    assert.equal(mixed.data.warnings.length, 1);
    assert.ok(mixed.data.warnings[0].includes('进行中镜') && mixed.data.warnings[0].includes('跳过'));
    assert.equal(mixed.data.project.revision, 3, 'only B changed → revision bumps once');
    assert.equal(mixed.data.project.shots[0].plannedDurationSec, 6, 'running shot duration untouched');
    assert.equal(mixed.data.project.shots[1].plannedDurationSec, 8);

    // The running job's snapshot still uses the original 6s duration; A stays non-stale.
    gate.resolve();
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    assert.equal(fake.state.startCalls[0].durationSec, 6);
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(status.jobs[0].status, 'succeeded');
    const gensA = status.generations.sht_plan_a;
    assert.equal(gensA.length, 2);
    assert.ok(gensA.every((gen) => gen.params.durationSec === 6));
    assert.ok(gensA.every((gen) => gen.stale === false), 'A duration untouched → its generations stay current');
    assert.equal(status.generations.sht_plan_b.length, 0, 'B was only estimated, not generated');
  });
});

test('jobs: deleting generation versions maintains active fallback, protects referenced keyframes, and leaves project revision untouched', async () => {
  const fake = F.createFakeProvider({ generateImage: async () => imageResult() });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_del_main', title: '版本删除' })]);
    const shotId = shot.id;
    for (let index = 0; index < 2; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      const start = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shotId] } });
      assert.equal(start.status, 202, start.text);
      // eslint-disable-next-line no-await-in-loop
      await host.jobs.waitForIdle({ timeoutMs: 5000 });
    }
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const gens = status.generations[shotId];
    assert.equal(gens.length, 4);
    const byKind = (kind) => gens.filter((gen) => gen.kind === kind);
    const videoActive = byKind('video').find((gen) => gen.active);
    const videoOther = byKind('video').find((gen) => !gen.active);
    const keyActive = byKind('keyframe').find((gen) => gen.active);
    const keyOther = byKind('keyframe').find((gen) => !gen.active);
    assert.equal(videoActive.parentId, keyActive.id);
    assert.equal(videoOther.parentId, keyOther.id);
    const revBefore = status.projectRevision;
    const backupBefore = status.backup;
    const jobsBefore = status.jobs.length;

    const deleteUrl = (genId) => `/projects/${pid}/shots/${shotId}/generations/${genId}`;
    const genDir = (genId) => path.join(workspace, 'projects', pid, 'generations', shotId, genId);

    // Protection: a non-active keyframe still referenced by its video → 409 regardless of active flags.
    const blocked = await api('DELETE', deleteUrl(keyOther.id));
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.data.error.code, 'generation-in-use');
    assert.deepEqual(blocked.data.error.details.videos, [{ id: videoOther.id, kind: 'video' }]);
    assert.deepEqual(blocked.data.error.details.jobs, []);
    assert.ok(blocked.data.error.message.includes(videoOther.id));
    assert.ok(blocked.data.error.message.includes('首帧'));
    await fs.stat(path.join(genDir(keyOther.id), 'meta.json'));
    assert.equal((await api('GET', `/projects/${pid}/status`)).data.generations[shotId].length, 4);

    // Delete the active video → the newest remaining same-kind video becomes active.
    const delActiveVideo = await api('DELETE', deleteUrl(videoActive.id));
    assert.equal(delActiveVideo.status, 200, delActiveVideo.text);
    assert.deepEqual(Object.keys(delActiveVideo.data).sort(), [
      'backup',
      'currentFingerprints',
      'deleted',
      'generations',
      'jobs',
      'projectRevision',
    ]);
    assert.deepEqual(delActiveVideo.data.deleted, {
      id: videoActive.id,
      kind: 'video',
      wasActive: true,
      activeReplacementId: videoOther.id,
    });
    assert.equal(delActiveVideo.data.projectRevision, revBefore);
    assert.equal(delActiveVideo.data.backup, backupBefore);
    assert.equal(delActiveVideo.data.jobs.length, jobsBefore);
    let remaining = delActiveVideo.data.generations[shotId];
    assert.equal(remaining.length, 3);
    assert.equal(remaining.find((gen) => gen.id === videoOther.id).active, true, 'remaining video becomes active');
    assert.equal(remaining.find((gen) => gen.id === keyActive.id).active, true, 'keyframe active flag untouched');
    assert.equal(remaining.filter((gen) => gen.kind === 'video' && gen.active).length, 1);
    await assert.rejects(fs.stat(genDir(videoActive.id)));

    // The old keyframe is now unreferenced (its video is gone): deleting the active keyframe promotes the other one.
    const delActiveKeyframe = await api('DELETE', deleteUrl(keyActive.id));
    assert.equal(delActiveKeyframe.status, 200, delActiveKeyframe.text);
    assert.deepEqual(delActiveKeyframe.data.deleted, {
      id: keyActive.id,
      kind: 'keyframe',
      wasActive: true,
      activeReplacementId: keyOther.id,
    });
    remaining = delActiveKeyframe.data.generations[shotId];
    assert.equal(remaining.length, 2);
    assert.equal(remaining.find((gen) => gen.id === keyOther.id).active, true, 'remaining keyframe becomes active');
    assert.equal(remaining.find((gen) => gen.id === videoOther.id).active, true);
    await assert.rejects(fs.stat(genDir(keyActive.id)));

    // Restart/list stability: a fresh host on the same workspace reads the same versions and active flags.
    const host2 = createTestHost({
      workspace,
      provider: F.createFakeProvider().provider,
      credentials: F.createFakeCredentials({ initial: CRED_KEY }).service,
      timing: FAST_TIMING,
    });
    const reread = await host2.getStatus(pid);
    assert.deepEqual(
      reread.generations[shotId].map((gen) => [gen.id, gen.active]).sort(),
      remaining.map((gen) => [gen.id, gen.active]).sort(),
    );
    assert.equal(reread.projectRevision, revBefore);
    host2.dispose();

    // Delete the last video → no active video; keyframe remains active; overview count drops.
    const delLastVideo = await api('DELETE', deleteUrl(videoOther.id));
    assert.equal(delLastVideo.status, 200, delLastVideo.text);
    assert.deepEqual(delLastVideo.data.deleted, {
      id: videoOther.id,
      kind: 'video',
      wasActive: true,
      activeReplacementId: null,
    });
    assert.equal(delLastVideo.data.generations[shotId].filter((gen) => gen.kind === 'video').length, 0);
    assert.equal(delLastVideo.data.generations[shotId].find((gen) => gen.id === keyOther.id).active, true);
    assert.equal((await api('GET', '/overview')).data.projects.find((entry) => entry.id === pid).generatedCount, 0);

    // Delete the last keyframe → shot has no versions at all.
    const delLastKeyframe = await api('DELETE', deleteUrl(keyOther.id));
    assert.equal(delLastKeyframe.status, 200, delLastKeyframe.text);
    assert.deepEqual(delLastKeyframe.data.deleted, {
      id: keyOther.id,
      kind: 'keyframe',
      wasActive: true,
      activeReplacementId: null,
    });
    assert.deepEqual(delLastKeyframe.data.generations[shotId], []);
    assert.equal(delLastKeyframe.data.projectRevision, revBefore);
    const finalState = (await api('GET', `/projects/${pid}`)).data;
    assert.equal(finalState.project.revision, project.revision, 'version deletion never changes project revision');
    assert.equal(finalState.backup, backupBefore);

    // 404s, invalid ids, and method checks.
    assert.equal((await api('DELETE', deleteUrl(keyOther.id))).status, 404, 'already deleted → 404');
    assert.equal((await api('DELETE', `/projects/${pid}/shots/${shotId}/generations/gen_missing`)).status, 404);
    assert.equal((await api('DELETE', `/projects/${pid}/shots/sht_missing/generations/${keyOther.id}`)).status, 404);
    assert.equal((await api('DELETE', `/projects/${pid}/shots/${shotId}/generations/bad-id`)).status, 400);
    assert.equal((await api('DELETE', `/projects/${pid}/shots/${shotId}/generations/${keyOther.id}/extra`)).status, 404);
    assert.equal((await api('GET', deleteUrl(keyOther.id))).status, 405, 'GET on the delete route is not allowed');
    assert.equal((await api('DELETE', `/projects/prj_missing/shots/${shotId}/generations/gen_x`)).status, 404);
  });
});

test('jobs: deleting a keyframe referenced by a queued/running job is blocked until the job is cancelled', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    startVideoTask: async () => ({ taskId: 'task_del_guard', provider: 'minimax' }),
    waitVideoTask: async (args) => {
      await F.abortableWait(args.signal);
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host, workspace }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_del_guard', title: '任务保护' })]);
    const started = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_del_guard'] } });
    const jobId = started.data.jobs[0].id;
    await waitUntil(
      async () => {
        const disk = await host.store.readJob(jobId);
        return (
          disk &&
          disk.status === 'running' &&
          disk.providerTaskId === 'task_del_guard' &&
          Boolean(disk.keyframeGenerationId) &&
          fake.state.waitCalls.length === 1
        );
      },
      { label: 'job running with keyframe reference' },
    );
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const keyframe = status.generations.sht_del_guard.find((gen) => gen.kind === 'keyframe');
    assert.ok(keyframe);
    assert.equal(status.jobs[0].keyframeGenerationId, keyframe.id);

    const blocked = await api('DELETE', `/projects/${pid}/shots/sht_del_guard/generations/${keyframe.id}`);
    assert.equal(blocked.status, 409, blocked.text);
    assert.equal(blocked.data.error.code, 'generation-in-use');
    assert.deepEqual(blocked.data.error.details.videos, []);
    assert.equal(blocked.data.error.details.jobs.length, 1);
    assert.equal(blocked.data.error.details.jobs[0].id, jobId);
    assert.equal(blocked.data.error.details.jobs[0].status, 'running');
    assert.ok(blocked.data.error.message.includes(jobId));
    await fs.stat(path.join(workspace, 'projects', pid, 'generations', 'sht_del_guard', keyframe.id, 'meta.json'));

    // Cancel the job → terminal jobs no longer block; the keyframe can now be deleted.
    const cancel = await api('POST', `/jobs/${jobId}/cancel`, { json: {} });
    assert.equal(cancel.status, 200, cancel.text);
    await host.jobs.waitForIdle({ timeoutMs: 5000 });
    const deleted = await api('DELETE', `/projects/${pid}/shots/sht_del_guard/generations/${keyframe.id}`);
    assert.equal(deleted.status, 200, deleted.text);
    assert.deepEqual(deleted.data.deleted, {
      id: keyframe.id,
      kind: 'keyframe',
      wasActive: true,
      activeReplacementId: null,
    });
    assert.deepEqual(deleted.data.generations.sht_del_guard, []);
  });
});

test('jobs: deleting non-active versions keeps the active selection and reports no replacement', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async (args, state) => {
      if (state.waitCalls.length === 1) {
        throw new ProviderCallError('视频生成失败：第一次失败', { code: 'provider' });
      }
      return videoResult(args);
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid, project, shot } = await createProjectWithShots(api, [simpleShot({ id: 'sht_del_nonactive', title: '非活动版本' })]);
    const shotId = shot.id;
    const generate = async () => {
      const start = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: [shotId] } });
      assert.equal(start.status, 202, start.text);
      await host.jobs.waitForIdle({ timeoutMs: 5000 });
    };
    // #1: keyframe succeeds, video fails → kf1 (active keyframe, no video).
    await generate();
    // #2 and #3: complete generations → kf2/v2, then kf3/v3.
    await generate();
    await generate();
    let status = (await api('GET', `/projects/${pid}/status`)).data;
    const gens = status.generations[shotId];
    assert.equal(gens.length, 5, 'three keyframes + two videos');
    const keyframes = gens.filter((gen) => gen.kind === 'keyframe');
    const videos = gens.filter((gen) => gen.kind === 'video');
    const activeKey = keyframes.find((gen) => gen.active);
    const activeVideo = videos.find((gen) => gen.active);
    const otherVideo = videos.find((gen) => !gen.active);
    assert.equal(keyframes.filter((gen) => gen.active).length, 1);
    assert.equal(videos.filter((gen) => gen.active).length, 1);
    const referencedNonActiveKey = keyframes.find((gen) => gen.id === otherVideo.parentId);
    assert.ok(referencedNonActiveKey && referencedNonActiveKey.active === false, 'the older video references a non-active keyframe');
    const revBefore = status.projectRevision;
    const deleteUrl = (genId) => `/projects/${pid}/shots/${shotId}/generations/${genId}`;

    // Non-active keyframe still referenced by a (non-active) video → 409 with the video id.
    const blocked = await api('DELETE', deleteUrl(referencedNonActiveKey.id));
    assert.equal(blocked.status, 409, blocked.text);
    assert.deepEqual(blocked.data.error.details.videos, [{ id: otherVideo.id, kind: 'video' }]);

    // Delete the non-active video → active video untouched; no replacement reported.
    const delOtherVideo = await api('DELETE', deleteUrl(otherVideo.id));
    assert.equal(delOtherVideo.status, 200, delOtherVideo.text);
    assert.deepEqual(delOtherVideo.data.deleted, {
      id: otherVideo.id,
      kind: 'video',
      wasActive: false,
      activeReplacementId: null,
    });
    assert.equal(delOtherVideo.data.generations[shotId].find((gen) => gen.id === activeVideo.id).active, true);
    assert.equal(delOtherVideo.data.generations[shotId].find((gen) => gen.id === activeKey.id).active, true);

    // Its former keyframe is now unreferenced and non-active → delete without disturbing the active keyframe.
    const delNonActiveKey = await api('DELETE', deleteUrl(referencedNonActiveKey.id));
    assert.equal(delNonActiveKey.status, 200, delNonActiveKey.text);
    assert.deepEqual(delNonActiveKey.data.deleted, {
      id: referencedNonActiveKey.id,
      kind: 'keyframe',
      wasActive: false,
      activeReplacementId: null,
    });
    assert.equal(delNonActiveKey.data.generations[shotId].find((gen) => gen.id === activeKey.id).active, true);
    // The remaining non-active keyframe (from the failed first video) can also be removed.
    const remainingNonActiveKey = keyframes.find(
      (gen) => gen.id !== activeKey.id && gen.id !== referencedNonActiveKey.id,
    );
    assert.ok(remainingNonActiveKey);
    const delOtherKey = await api('DELETE', deleteUrl(remainingNonActiveKey.id));
    assert.equal(delOtherKey.status, 200, delOtherKey.text);
    assert.deepEqual(delOtherKey.data.deleted, {
      id: remainingNonActiveKey.id,
      kind: 'keyframe',
      wasActive: false,
      activeReplacementId: null,
    });
    const after = delOtherKey.data.generations[shotId];
    assert.deepEqual(after.map((gen) => gen.id).sort(), [activeKey.id, activeVideo.id].sort());
    assert.ok(after.every((gen) => gen.active === true));
    assert.equal(delOtherKey.data.projectRevision, revBefore);
    assert.equal((await api('GET', `/projects/${pid}`)).data.project.revision, project.revision);
  });
});

test('jobs: deleting a version repairs a kind that has no active record by promoting the newest remaining', async () => {
  const fake = F.createFakeProvider({
    generateImage: async () => imageResult(),
    waitVideoTask: async () => {
      throw new ProviderCallError('视频生成失败：总是失败', { code: 'provider' });
    },
  });
  await withJobApp({ provider: fake.provider }, async ({ api, host }) => {
    const { pid } = await createProjectWithShots(api, [simpleShot({ id: 'sht_anomaly' })]);
    // Two keyframes, both videos fail → kf1/kf2 (newest active), no video records.
    for (let index = 0; index < 2; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      const start = await api('POST', `/projects/${pid}/generations`, { json: { shotIds: ['sht_anomaly'] } });
      assert.equal(start.status, 202, start.text);
      // eslint-disable-next-line no-await-in-loop
      await host.jobs.waitForIdle({ timeoutMs: 5000 });
    }
    const status = (await api('GET', `/projects/${pid}/status`)).data;
    const keyframes = status.generations.sht_anomaly.filter((gen) => gen.kind === 'keyframe');
    assert.equal(keyframes.length, 2);
    assert.equal(keyframes.filter((gen) => gen.active).length, 1);
    // Simulate legacy/corrupt data: no keyframe is marked active.
    for (const keyframe of keyframes) {
      // eslint-disable-next-line no-await-in-loop
      const meta = await host.store.readGeneration(pid, 'sht_anomaly', keyframe.id);
      // eslint-disable-next-line no-await-in-loop
      await host.store.writeGenerationMeta(pid, 'sht_anomaly', keyframe.id, { ...meta, active: false });
    }
    const before = (await api('GET', `/projects/${pid}/status`)).data;
    assert.equal(before.generations.sht_anomaly.filter((gen) => gen.kind === 'keyframe' && gen.active).length, 0);

    // Deleting a non-active keyframe promotes the newest remaining one (active invariant repaired).
    const ageOf = (gen) => `${gen.createdAt}|${gen.id}`;
    const older = [...keyframes].sort((a, b) => ageOf(a).localeCompare(ageOf(b)))[0];
    const newer = keyframes.find((gen) => gen.id !== older.id);
    const deleted = await api('DELETE', `/projects/${pid}/shots/sht_anomaly/generations/${older.id}`);
    assert.equal(deleted.status, 200, deleted.text);
    assert.deepEqual(deleted.data.deleted, {
      id: older.id,
      kind: 'keyframe',
      wasActive: false,
      activeReplacementId: null,
    });
    const remaining = deleted.data.generations.sht_anomaly.filter((gen) => gen.kind === 'keyframe');
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, newer.id);
    assert.equal(remaining[0].active, true, 'the anomalous no-active kind gets the newest remaining record as active');
    const persisted = await host.store.readGeneration(pid, 'sht_anomaly', newer.id);
    assert.equal(persisted.active, true);
    assert.equal(deleted.data.projectRevision, before.projectRevision);
  });
});
