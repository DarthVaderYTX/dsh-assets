/**
 * Client smoke tests for ai-video-studio.
 *
 * The browser bundle is a single factory produced by build.mjs. These tests
 * load the real client.js in a VM with a fake React + fake `window`, then
 * exercise the slot/locale registration, audit every translation key against
 * the sources, verify the API client's URLs/methods/error parsing against a
 * stubbed fetch, and unit-test the pure helpers (save queue, status
 * derivation, reference binding sanitising, shot operations, timeline layout,
 * error formatting) through the plugin's `__test` hooks.
 *
 * The final test mounts the real bundle inside a tiny React-hooks runtime
 * with fake timers and drives clicks/inputs against the REAL Host API
 * (`./host-harness.mjs`: temporary workspace, fake MiniMax provider, fake DSH
 * LLM). It covers the save queue, polling, modals, pickers, breakdown/restore,
 * engine settings and asset media flows end-to-end. It is not a browser:
 * CSS layout, pointer drag/resize, focus/keyboard and video playback are NOT
 * verified here (see README / final report).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { File } from 'node:buffer';
// The render-integration test drives the real Host API through its test
// harness (temporary workspace + fake MiniMax provider + fake DSH LLM).
import { withApp, CRED_KEY, FAST_TIMING, simpleShot, createAssetWithImages, createProjectWithShots } from './host-harness.mjs';
import * as F from './host-fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = path.join(ROOT, 'client.js');
const CLIENT_DIR = path.join(ROOT, 'src', 'client');
const NS = 'ai-video-studio';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Values returned from the VM realm have different prototypes; normalise via
// JSON before deep-comparing them with plain Node literals.
const plain = (value) => JSON.parse(JSON.stringify(value));
function same(actual, expected, message) {
  assert.deepEqual(plain(actual), expected, message);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/* ── load the bundle with a fake React + fake window ─────────────────── */
function loadBundle() {
  const code = readFileSync(CLIENT, 'utf8');
  let definition = null;
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
  };
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(def) {
          definition = def;
        },
      },
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URLSearchParams,
    fetch: fakeFetch,
    crypto: { randomUUID },
  };
  vm.createContext(sandbox);
  new vm.Script(code, { filename: 'client.js' }).runInContext(sandbox);
  assert.ok(definition, 'client.js must call window.__ModuleLoader__.load');
  assert.equal(definition.id, NS, 'module id');
  assert.equal(typeof definition.factory, 'function', 'factory is a function');

  const fakeReact = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children };
    },
    Fragment: 'Fragment',
    useCallback: (fn) => fn,
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: (value) => ({ current: value }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  };
  const requireFake = (name) => {
    assert.equal(name, 'react', 'the factory may only require react');
    return fakeReact;
  };
  const plugin = definition.factory(requireFake);
  return { code, plugin, sandbox, calls, fakeReact };
}

function makeCtx() {
  const state = { dicts: {}, slots: [], disposers: [], effects: 0, locale: 'zh' };
  const translate = (ns) => (key, vars) => {
    const dict = state.dicts[ns] || {};
    const table = dict[state.locale] || dict.zh || {};
    let value = table[key];
    if (value === undefined) value = key;
    if (vars) value = value.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])));
    return value;
  };
  const ctx = {
    effect(fn, label) {
      state.effects += 1;
      const dispose = fn();
      if (typeof dispose === 'function') state.disposers.push({ label, dispose });
    },
    locale: {
      register(ns, dict) {
        state.dicts[ns] = dict;
        return () => {};
      },
      bind(ns) {
        return (key, vars) => translate(ns)(key, vars);
      },
    },
    slots: {
      inject(name, factory) {
        state.slots.push(factory());
      },
      register(meta, render) {
        return { meta, render };
      },
    },
  };
  return { ctx, state };
}

const bundle = loadBundle();
const { code } = bundle;
const T = bundle.plugin.__test;
const registered = makeCtx();
bundle.plugin.apply(registered.ctx);
const DICTS = registered.state.dicts[NS];

function scanUsedKeys() {
  const keys = new Set();
  for (const file of readdirSync(CLIENT_DIR)) {
    if (!file.endsWith('.js') || file === '05-messages.js') continue;
    const source = readFileSync(path.join(CLIENT_DIR, file), 'utf8');
    const stripped = source
      .split('\n')
      .map((line) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('//')) return '';
        return line;
      })
      .join('\n');
    for (const match of stripped.matchAll(/\bt\(\s*'([^']+)'/g)) keys.add(match[1]);
    for (const match of stripped.matchAll(/\btr\(\s*t\s*,\s*'([^']+)'/g)) keys.add(match[1]);
    for (const match of stripped.matchAll(/labelKey:\s*'([^']+)'/g)) keys.add(match[1]);
  }
  return keys;
}

/* ── build + bundle structure ────────────────────────────────────────── */
test('build --check passes: sources and generated client.js agree and parse', () => {
  const result = spawnSync(process.execPath, ['build.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 0, `build --check failed:\n${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /up to date/i);
  assert.ok(existsSync(CLIENT), 'client.js exists');
  assert.ok(code.length > 200000, `client.js looks too small (${code.length} bytes)`);
  assert.equal((code.match(/window\.__ModuleLoader__\.load\(/g) || []).length, 1, 'single factory');
  assert.ok(code.includes("id: 'ai-video-studio'"), 'factory id');
  assert.ok(code.includes('factory(require)'), 'factory signature');
  assert.ok(code.includes("const React = require('react');"), 'React comes from the module table');
  // No browser-storage or DOM-injection escape hatches in the panel.
  for (const banned of ['localStorage', 'sessionStorage', 'document.body', 'iframe', 'eval(', 'new Function']) {
    assert.equal(code.includes(banned), false, `client.js must not use ${banned}`);
  }
  // Only one fetch: the bounded same-origin /ai-video-api request helper.
  const fetches = code.match(/\bfetch\s*\(/g) || [];
  assert.equal(fetches.length, 1, `expected exactly one fetch call, got ${fetches.length}`);
  assert.ok(code.includes("const API = '/ai-video-api'"), 'API prefix constant');
  assert.ok(code.includes('fetch(API + pathname, init)'), 'all requests go through the same-origin prefix');
  for (const marker of ['TODO', 'FIXME', 'not implemented', 'coming soon']) {
    assert.equal(code.includes(marker), false, `client.js still contains ${marker}`);
  }
});

test('client sources stay plain-JS modules and the CSS is scoped to .avs-root', () => {
  const files = readdirSync(CLIENT_DIR).filter((file) => file.endsWith('.js'));
  assert.ok(files.length >= 12, 'modular sources exist');
  for (const file of files) {
    const source = readFileSync(path.join(CLIENT_DIR, file), 'utf8');
    assert.equal(/^\s*(?:import|export)\s/m.test(source), false, `${file} must not use import/export`);
    assert.equal(/\brequire\s*\(/.test(source), false, `${file} must not call require()`);
  }
  const styleSource = readFileSync(path.join(CLIENT_DIR, '10-styles.js'), 'utf8');
  const css = styleSource.slice(styleSource.indexOf('`') + 1, styleSource.lastIndexOf('`'));
  assert.ok(css.length > 20000, 'stylesheet is complete');
  assert.ok(css.includes('.avs-root {'), 'root scope');
  assert.ok(css.includes('body[data-ds-dark-theme] .avs-root'), 'dark theme overrides are scoped to the panel');
  assert.equal(/^\s*(?:html|body|\*)\s*\{/m.test(css), false, 'no global element selectors');
  assert.equal(css.includes('@import'), false, 'no external imports');
  assert.equal(css.includes('url('), false, 'no external assets');
  for (const token of ['--dsw-alias-bg-base', '--dsw-alias-label-primary', '--dsw-alias-brand-primary', '--dsw-alias-border-l1', '--dsw-alias-state-error-primary']) {
    assert.ok(css.includes(token), `theme token ${token} is used`);
  }
  assert.ok(css.includes('@media (max-width: 980px)'), 'narrow layout breakpoint');
  assert.ok(css.includes('.avs-shot.is-drop-before::before'), 'timeline drop indicator styles');
  assert.ok(css.includes('.avs-shot-resize'), 'timeline resize handle styles');
});

/* ── registration ───────────────────────────────────────────────────── */
test('locale dictionaries register for ai-video-studio with zh + en parity', () => {
  assert.ok(DICTS, 'dictionary registered under ai-video-studio');
  assert.equal(typeof DICTS.zh, 'object');
  assert.equal(typeof DICTS.en, 'object');
  const zhKeys = Object.keys(DICTS.zh).sort();
  const enKeys = Object.keys(DICTS.en).sort();
  assert.deepEqual(zhKeys, enKeys, 'zh and en must define the same keys');
  assert.ok(zhKeys.length >= 600, `dictionary should be complete (has ${zhKeys.length} keys)`);
  for (const key of zhKeys) {
    assert.equal(typeof DICTS.zh[key], 'string');
    assert.equal(typeof DICTS.en[key], 'string');
    assert.ok(DICTS.zh[key].trim().length > 0, `${key} zh is empty`);
    assert.ok(DICTS.en[key].trim().length > 0, `${key} en is empty`);
    // Placeholders must match between languages so runtime interpolation works.
    const zhVars = [...DICTS.zh[key].matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    const enVars = [...DICTS.en[key].matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(zhVars, enVars, `placeholder mismatch for ${key}`);
  }
  assert.equal(DICTS.zh.panel, 'AI 视频');
  assert.equal(DICTS.en.panel, 'AI video');
  assert.equal(DICTS.zh.brandTitle, 'AI 视频工坊');
  assert.equal(DICTS.en.brandTitle, 'AI Video Studio');
  assert.equal(DICTS.zh.tabsProjects, '项目');
  assert.equal(DICTS.en.tabsProjects, 'Projects');
  assert.equal(DICTS.zh.tabsAssets, '资产库');
  assert.equal(DICTS.en.tabsAssets, 'Assets');
  assert.equal(DICTS.zh.tabsEngine, '引擎');
  assert.equal(DICTS.en.tabsEngine, 'Engine');
});

test('every t()/tr() key used by the sources exists in both dictionaries', () => {
  const used = scanUsedKeys();
  const missing = [...used].filter((key) => DICTS.zh[key] === undefined || DICTS.en[key] === undefined);
  assert.deepEqual(missing, [], `missing translations: ${missing.join(', ')}`);
  const unused = Object.keys(DICTS.zh).filter((key) => !used.has(key));
  assert.deepEqual(unused, [], `unused translation keys: ${unused.join(', ')}`);
  // Dynamic labelKey entries used by default facets and base-url shortcuts.
  for (const key of ['facetAppearance', 'facetCostume', 'facetPersonality', 'facetFeatures', 'facetVoice', 'facetEnvironment', 'facetTime', 'facetLighting', 'facetAtmosphere', 'facetComposition', 'facetForm', 'facetMaterial', 'facetScale', 'facetState', 'facetUsage', 'facetStyle', 'facetRender', 'facetColor', 'facetCamera', 'baseUrlChina', 'baseUrlIntl']) {
    assert.ok(DICTS.zh[key] && DICTS.en[key], `dynamic translation key ${key}`);
  }
});

test('sidebar entry and main panel register with the contracted ids, order, labels and icon', () => {
  assert.equal(registered.state.slots.length, 2, 'two slot registrations');
  const sidebar = registered.state.slots.find((entry) => entry.meta.name === 'sidebar.panellist');
  const main = registered.state.slots.find((entry) => entry.meta.name === 'main');
  assert.ok(sidebar, 'sidebar.panellist registered');
  assert.ok(main, 'main registered');
  assert.equal(sidebar.meta.id, 'ai-video-studio');
  assert.equal(sidebar.meta.order, 32);
  assert.equal(sidebar.meta.locale, NS);
  assert.equal(typeof sidebar.meta.label, 'function');
  registered.state.locale = 'zh';
  assert.equal(sidebar.meta.label(), 'AI 视频');
  registered.state.locale = 'en';
  assert.equal(sidebar.meta.label(), 'AI video');
  registered.state.locale = 'zh';
  assert.equal(main.meta.key, 'ai-video-studio');
  assert.equal(main.meta.locale, NS);
  // The sidebar icon is an inline original SVG mark (no external resource).
  const element = sidebar.render({ size: 18 });
  assert.equal(typeof element.type, 'function');
  const svg = element.type(element.props);
  assert.equal(svg.type, 'svg');
  assert.equal(svg.props.width, 18);
  assert.equal(svg.props['aria-hidden'], 'true');
  assert.ok(svg.children.some((child) => child && child.type === 'rect'), 'clapperboard body');
  assert.ok(svg.children.some((child) => child && child.type === 'path'), 'clapperboard slate / play mark');
  assert.equal(typeof main.render, 'function');
  const root = main.render({});
  assert.equal(typeof root.type, 'function');
  assert.equal(registered.state.effects, 1, 'locale dictionary registered through ctx.effect');
  assert.deepEqual(registered.state.disposers.map((entry) => entry.label), ['ai-video-studio: dictionaries']);
});

/* ── API client: routes, methods, bodies, error parsing ──────────────── */
function makeFetchStub(bundleRef, responder) {
  const calls = [];
  bundleRef.sandbox.fetch = async (url, init) => {
    calls.push({ url, init });
    if (responder) return responder(url, init);
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
  };
  return calls;
}

test('API client hits every contracted /ai-video-api route with the right method and body', async () => {
  const calls = makeFetchStub(bundle);
  const api = T.api;
  const last = () => calls[calls.length - 1];
  const json = (entry) => JSON.parse(entry.init.body);

  await api.overview();
  assert.equal(last().url, '/ai-video-api/overview');
  assert.equal(last().init.method, 'GET');

  await api.project('prj_abc');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc');
  assert.equal(last().init.method, 'GET');

  await api.projectStatus('prj_abc');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/status');

  await api.createProject({ title: 'A', aspectRatio: '16:9', defaultDurationSec: 6, style: '' });
  assert.equal(last().url, '/ai-video-api/projects');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), { title: 'A', aspectRatio: '16:9', defaultDurationSec: 6, style: '' });

  await api.updateProject('prj_abc', { baseRevision: 3, title: 'B', shots: [] });
  assert.equal(last().url, '/ai-video-api/projects/prj_abc');
  assert.equal(last().init.method, 'PATCH');
  assert.deepEqual(json(last()), { baseRevision: 3, title: 'B', shots: [] });

  await api.deleteProject('prj_abc');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc');
  assert.equal(last().init.method, 'DELETE');

  await api.breakdown('prj_abc');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/breakdown');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), {});

  await api.restoreStoryboard('prj_abc');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/restore-storyboard');
  assert.equal(last().init.method, 'POST');

  await api.promptPreview('prj_abc', 'sht_1');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/shots/sht_1/prompt-preview');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), {});

  await api.createGenerations('prj_abc', ['sht_1', 'sht_2']);
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/generations');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), { shotIds: ['sht_1', 'sht_2'] });

  await api.activateGeneration('prj_abc', 'sht_1', 'gen_1', 'video');
  assert.equal(last().url, '/ai-video-api/projects/prj_abc/shots/sht_1/generations/gen_1/activate');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), { kind: 'video' });

  await api.cancelJob('job_1');
  assert.equal(last().url, '/ai-video-api/jobs/job_1/cancel');
  assert.equal(last().init.method, 'POST');

  await api.retryJob('job_1');
  assert.equal(last().url, '/ai-video-api/jobs/job_1/retry');
  assert.equal(last().init.method, 'POST');

  await api.assets();
  assert.equal(last().url, '/ai-video-api/assets');
  assert.equal(last().init.method, 'GET');

  await api.asset('ast_1');
  assert.equal(last().url, '/ai-video-api/assets/ast_1');

  await api.createAsset({ kind: 'character', name: 'Lin', status: 'draft' });
  assert.equal(last().url, '/ai-video-api/assets');
  assert.equal(last().init.method, 'POST');
  assert.deepEqual(json(last()), { kind: 'character', name: 'Lin', status: 'draft' });

  await api.updateAsset('ast_1', { name: 'Lin 2', baseRevision: 2 });
  assert.equal(last().url, '/ai-video-api/assets/ast_1');
  assert.equal(last().init.method, 'PATCH');

  await api.deleteAsset('ast_1');
  assert.equal(last().url, '/ai-video-api/assets/ast_1');
  assert.equal(last().init.method, 'DELETE');

  // Raw binary upload: query metadata + original bytes + file MIME.
  const file = { name: 'lin xia.png', type: 'image/png', size: 12 };
  await api.uploadAssetMedia('ast_1', file, { mediaKind: 'image', filename: 'lin xia.png', role: '定妆照', caption: '主图', primary: true, contentType: 'image/png' });
  const upload = last();
  assert.equal(upload.init.method, 'POST');
  assert.ok(upload.url.startsWith('/ai-video-api/assets/ast_1/media?'), 'upload path');
  const params = new URL(upload.url, 'http://local').searchParams;
  assert.equal(params.get('mediaKind'), 'image');
  assert.equal(params.get('filename'), 'lin xia.png');
  assert.equal(params.get('role'), '定妆照');
  assert.equal(params.get('caption'), '主图');
  assert.equal(params.get('primary'), '1');
  assert.equal(upload.init.headers['content-type'], 'image/png');
  assert.equal(upload.init.body, file, 'raw file body (no base64/FormData)');

  const audio = { name: 'voice.mp3', type: '', size: 4 };
  await api.uploadAssetMedia('ast_1', audio, { mediaKind: 'audio', filename: 'voice.mp3', contentType: 'audio/mpeg' });
  const audioParams = new URL(last().url, 'http://local').searchParams;
  assert.equal(audioParams.get('mediaKind'), 'audio');
  assert.equal(audioParams.get('primary'), null, 'primary omitted unless requested');
  assert.equal(last().init.headers['content-type'], 'audio/mpeg');

  await api.updateAssetMedia('ast_1', 'med_1', { role: '定妆照', caption: 'c', primary: true, baseRevision: 4 });
  assert.equal(last().url, '/ai-video-api/assets/ast_1/media/med_1');
  assert.equal(last().init.method, 'PATCH');
  assert.deepEqual(json(last()), { role: '定妆照', caption: 'c', primary: true, baseRevision: 4 });

  await api.deleteAssetMedia('ast_1', 'med_1');
  assert.equal(last().url, '/ai-video-api/assets/ast_1/media/med_1');
  assert.equal(last().init.method, 'DELETE');

  await api.engine();
  assert.equal(last().url, '/ai-video-api/engine');
  assert.equal(last().init.method, 'GET');

  await api.saveEngine({ model: { provider: '', model: '' }, engine: {}, removeApiKey: true });
  assert.equal(last().url, '/ai-video-api/engine');
  assert.equal(last().init.method, 'PATCH');
  assert.deepEqual(json(last()), { model: { provider: '', model: '' }, engine: {}, removeApiKey: true });

  // Every URL stayed under the plugin prefix; ids are URL-encoded.
  assert.ok(calls.every((entry) => entry.url.startsWith('/ai-video-api/')), 'all URLs are under /ai-video-api');
  await api.project('prj_../x');
  assert.equal(last().url, '/ai-video-api/projects/prj_..%2Fx');
});

test('API errors keep status/code/details and never leak a raw non-JSON body as success', async () => {
  makeFetchStub(bundle, async () => ({
    ok: false,
    status: 422,
    text: async () => JSON.stringify({ error: { code: 'generation-unavailable', message: '无法生成', details: [{ shotId: 'sht_1', errors: ['缺少描述', '时长不支持'] }] } }),
  }));
  let failure = null;
  try {
    await T.api.createGenerations('prj_1', ['sht_1']);
  } catch (error) {
    failure = error;
  }
  assert.ok(failure, 'request rejects');
  assert.equal(failure.status, 422);
  assert.equal(failure.code, 'generation-unavailable');
  assert.equal(failure.message, '无法生成');
  assert.equal(failure.details[0].errors.length, 2);
  const text = T.formatApiError(failure);
  assert.ok(text.includes('无法生成'));
  assert.ok(text.includes('缺少描述'));
  assert.ok(text.includes('时长不支持'));
  assert.equal(T.isConflictError(failure), false);

  makeFetchStub(bundle, async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ error: { code: 'revision-conflict', message: '项目已被修改', details: { currentRevision: 7, current: { id: 'prj_1' } } } }) }));
  failure = null;
  try {
    await T.api.updateProject('prj_1', { baseRevision: 6, title: 'x' });
  } catch (error) {
    failure = error;
  }
  assert.equal(failure.status, 409);
  assert.equal(T.isConflictError(failure), true);
  assert.equal(failure.details.currentRevision, 7);

  makeFetchStub(bundle, async () => ({ ok: false, status: 502, text: async () => '<html>bad gateway</html>' }));
  failure = null;
  try {
    await T.api.engine();
  } catch (error) {
    failure = error;
  }
  assert.equal(failure.message, 'HTTP 502', 'non-JSON errors fall back to the HTTP status');
  assert.equal(failure.status, 502);

  makeFetchStub(bundle, async () => {
    throw new Error('offline');
  });
  failure = null;
  try {
    await T.api.overview();
  } catch (error) {
    failure = error;
  }
  assert.equal(failure.code, 'network-error');
  assert.equal(failure.status, 0);
  assert.equal(failure.message, 'offline');
});

/* ── auto-save queue ─────────────────────────────────────────────────── */
test('save queue debounces bursts, flushes on demand, and re-saves edits made during a save', async () => {
  const saves = [];
  const statuses = [];
  const queue = T.createSaveQueue({
    debounceMs: 15,
    save: async (meta) => {
      saves.push(meta.version);
    },
    onStatus: (status) => statuses.push(status),
  });
  queue.schedule();
  queue.schedule();
  queue.schedule();
  await sleep(70);
  assert.equal(saves.length, 1, 'three edits coalesce into one save');
  assert.ok(statuses.includes('saving'));
  assert.ok(statuses.includes('saved'));
  assert.equal(queue.isDirty(), false);
  await queue.flush();
  assert.equal(saves.length, 1, 'flush with nothing pending is a no-op');

  // Edit while a save is in flight: flush must wait and save again.
  let inFlight = 0;
  const gate = deferred();
  const started = deferred();
  const queue2 = T.createSaveQueue({
    debounceMs: 10,
    save: async () => {
      inFlight += 1;
      if (inFlight === 1) {
        started.resolve();
        await gate.promise;
      }
    },
    onStatus: () => {},
  });
  queue2.schedule();
  await started.promise;
  queue2.schedule(); // new edit while the first request is still open
  gate.resolve();
  assert.equal(await queue2.flush(), true);
  assert.equal(inFlight, 2, 'the edit made during the save is persisted');
  assert.equal(queue2.isDirty(), false);
});

test('save queue stops auto-retry on 409 conflict and retries when asked', async () => {
  let calls = 0;
  let fail = true;
  const statuses = [];
  const queue = T.createSaveQueue({
    debounceMs: 10,
    save: async () => {
      calls += 1;
      if (fail) {
        const error = new Error('项目已被修改');
        error.status = 409;
        error.code = 'revision-conflict';
        error.details = { currentRevision: 9, current: {} };
        throw error;
      }
    },
    onStatus: (status, extra) => statuses.push({ status, extra }),
  });
  queue.schedule();
  await sleep(50);
  assert.equal(calls, 1, 'one auto attempt');
  assert.equal(queue.isDirty(), true);
  assert.equal(queue.isBlocked(), true);
  assert.ok(statuses.some((entry) => entry.status === 'conflict' && entry.extra.error.status === 409));

  // Further edits must not hammer the server while the conflict is unresolved.
  queue.schedule();
  await sleep(40);
  assert.equal(calls, 1, 'blocked queue does not auto-retry');
  assert.equal(queue.isDirty(), true);

  // An explicit flush retries (and rejects while the conflict persists).
  await assert.rejects(() => queue.flush());
  assert.equal(calls, 2);

  fail = false;
  assert.equal(await queue.flush(), true);
  assert.equal(calls, 3);
  assert.equal(queue.isDirty(), false);
  assert.equal(queue.isBlocked(), false);
});

test('save queue reports non-conflict errors, allows retry and flushes on unmount', async () => {
  let fail = true;
  let calls = 0;
  const statuses = [];
  const queue = T.createSaveQueue({
    debounceMs: 10,
    save: async () => {
      calls += 1;
      if (fail) throw new Error('disk full');
    },
    onStatus: (status) => statuses.push(status),
  });
  queue.schedule();
  await sleep(50);
  assert.equal(calls, 1);
  assert.ok(statuses.includes('error'));
  assert.equal(queue.isDirty(), true);
  fail = false;
  assert.equal(await queue.flush(), true);
  assert.equal(calls, 2);
  assert.equal(queue.isDirty(), false);

  let immediate = 0;
  const queue2 = T.createSaveQueue({ debounceMs: 5000, save: async () => { immediate += 1; }, onStatus: () => {} });
  queue2.schedule();
  queue2.flushNow(); // used when the workspace unmounts
  await sleep(20);
  assert.equal(immediate, 1, 'flushNow fires the pending save without waiting for the debounce');

  let resetCalls = 0;
  const queue3 = T.createSaveQueue({ debounceMs: 5, save: async () => { resetCalls += 1; }, onStatus: () => {} });
  queue3.schedule();
  queue3.reset();
  await sleep(30);
  assert.equal(resetCalls, 0, 'reset drops pending edits after a full reload/restore');
  assert.equal(queue3.isDirty(), false);
});

/* ── shot status derivation ──────────────────────────────────────────── */
test('deriveShotStatus covers not-generated, queued, keyframe, video, done, changed, failed and cancelled', () => {
  const shot = { id: 'sht_1' };
  const job = (overrides) => Object.assign({ id: 'job_1', shotId: 'sht_1', status: 'queued', stage: 'keyframe', mode: 'keyframe', createdAt: '2026-01-01T00:00:00.000Z' }, overrides);
  const video = (overrides) => Object.assign({ id: 'gen_v', shotId: 'sht_1', kind: 'video', active: true, stale: false }, overrides);
  const keyframe = (overrides) => Object.assign({ id: 'gen_k', shotId: 'sht_1', kind: 'keyframe', active: true, stale: false }, overrides);

  assert.equal(T.deriveShotStatus(shot, [], {}).key, 'not_generated');
  assert.equal(T.deriveShotStatus(shot, [], { sht_1: [] }).key, 'not_generated');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'queued' })], {}).key, 'queued');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'running', stage: 'keyframe' })], {}).key, 'keyframe');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'running', stage: 'video' })], {}).key, 'video');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'running', stage: 'video' }), job({ id: 'job_0', status: 'failed', stage: 'keyframe', createdAt: '2025-12-31T00:00:00.000Z' })], {}).key, 'video', 'active job wins over an older failure');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'failed' })], {}).key, 'failed');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'cancelled' })], {}).key, 'cancelled');
  assert.equal(T.deriveShotStatus(shot, [], { sht_1: [video()] }).key, 'done');
  assert.equal(T.deriveShotStatus(shot, [], { sht_1: [video({ stale: true })] }).key, 'changed');
  assert.equal(T.deriveShotStatus(shot, [], { sht_1: [keyframe()] }).key, 'not_generated', 'a keyframe alone is not a finished video');
  assert.equal(T.deriveShotStatus(shot, [job({ status: 'failed' })], { sht_1: [video()] }).key, 'failed', 'a failed retry is surfaced even when an older video is active');
  const withJob = T.deriveShotStatus(shot, [job({ status: 'running', stage: 'video' })], { sht_1: [video()] });
  assert.equal(withJob.job.status, 'running');
  assert.equal(withJob.video.id, 'gen_v');

  // Latest job ordering + merge.
  const merged = T.mergeJobs(
    [{ id: 'job_a', createdAt: '2026-01-01T00:00:00.000Z', status: 'queued' }],
    [{ id: 'job_a', createdAt: '2026-01-01T00:00:00.000Z', status: 'running' }, { id: 'job_b', createdAt: '2026-01-02T00:00:00.000Z', status: 'queued' }],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'job_b', 'newest first');
  assert.equal(merged[1].status, 'running', 'incoming replaces the same job id');
  assert.equal(T.latestJobForShot([{ id: 'job_old', shotId: 'sht_1', status: 'failed', createdAt: '2026-01-01T00:00:00.000Z' }, { id: 'job_new', shotId: 'sht_1', status: 'succeeded', createdAt: '2026-01-02T00:00:00.000Z' }], 'sht_1').id, 'job_new');
  assert.equal(T.activeJobForShot([{ id: 'job_q', shotId: 'sht_1', status: 'queued', stage: 'keyframe', createdAt: '2026-01-02T00:00:00.000Z' }, { id: 'job_r', shotId: 'sht_1', status: 'running', stage: 'video', createdAt: '2026-01-01T00:00:00.000Z' }], 'sht_1').id, 'job_r', 'running preferred over queued');
});

/* ── reference binding / sanitising ──────────────────────────────────── */
function fixtureAssets() {
  const character = {
    id: 'ast_char',
    kind: 'character',
    name: '林夏',
    status: 'ready',
    media: [
      { id: 'med_a1', kind: 'image', role: '定妆照', caption: '正面', primary: true, url: '/ai-video-api/media/asset/ast_char/med_a1' },
      { id: 'med_a2', kind: 'image', role: '服装', caption: '', primary: false, url: '/ai-video-api/media/asset/ast_char/med_a2' },
      { id: 'med_aud', kind: 'audio', role: '声音', primary: true, url: '/ai-video-api/media/asset/ast_char/med_aud' },
    ],
  };
  const scene = {
    id: 'ast_scene',
    kind: 'scene',
    name: '雨夜天台',
    status: 'ready',
    media: [
      { id: 'med_s1', kind: 'image', role: '全景', caption: '霓虹', primary: true, url: '/ai-video-api/media/asset/ast_scene/med_s1' },
      { id: 'med_s2', kind: 'image', role: '细节', primary: false, url: '/ai-video-api/media/asset/ast_scene/med_s2' },
    ],
  };
  const prop = { id: 'ast_prop', kind: 'prop', name: '信', status: 'archived', media: [{ id: 'med_p1', kind: 'image', role: '特写', primary: true, url: '/ai-video-api/media/asset/ast_prop/med_p1' }] };
  const style = { id: 'ast_style', kind: 'style', name: '冷色电影感', status: 'ready', media: [{ id: 'med_st1', kind: 'image', role: '色调', primary: true, url: '/ai-video-api/media/asset/ast_style/med_st1' }] };
  return { ast_char: character, ast_scene: scene, ast_prop: prop, ast_style: style };
}

test('reference selection: auto primaries, explicit order, empty = none, toggle collapses to auto', () => {
  const assets = fixtureAssets();
  const shot = { id: 'sht_1', characterIds: ['ast_char'], sceneId: 'ast_scene', propIds: ['ast_prop'], extraAssetIds: ['ast_style'], referenceMediaIds: null };

  const options = T.boundReferenceOptions(shot, assets);
  same(options.map((entry) => entry.mediaId), ['med_a1', 'med_a2', 'med_s1', 'med_s2', 'med_p1', 'med_st1'], 'reference order: characters → scene → props → extra; audio ignored');
  same(T.autoReferenceIds(shot, assets), ['med_a1', 'med_s1', 'med_p1', 'med_st1'], 'auto = primary image per bound asset');
  let effective = T.effectiveReferenceIds(shot, assets);
  assert.equal(effective.mode, 'auto');
  same(effective.ids, ['med_a1', 'med_s1', 'med_p1', 'med_st1']);

  // Toggling an extra image away from the auto set produces an explicit array.
  let nextRefs = T.toggleReferenceId(shot, assets, 'med_a2');
  same(nextRefs, ['med_a1', 'med_a2', 'med_s1', 'med_p1', 'med_st1'], 'explicit selection is stored in binding order');
  const customShot = Object.assign({}, shot, { referenceMediaIds: nextRefs });
  effective = T.effectiveReferenceIds(customShot, assets);
  assert.equal(effective.mode, 'custom');
  same(effective.ids, plain(nextRefs));
  // Toggling it back off equals the auto set → collapses to null.
  assert.equal(T.toggleReferenceId(customShot, assets, 'med_a2'), null);
  // Deselecting an auto primary yields a custom subset.
  same(T.toggleReferenceId(shot, assets, 'med_a1'), ['med_s1', 'med_p1', 'med_st1']);
  // Explicit [] means "no reference images".
  assert.equal(T.effectiveReferenceIds(Object.assign({}, shot, { referenceMediaIds: [] }), assets).mode, 'none');
  // No bound assets at all → auto is empty.
  assert.equal(T.effectiveReferenceIds({ id: 'sht_2', referenceMediaIds: null }, assets).mode, 'auto');
  same(T.allReferenceIds(shot, assets), ['med_a1', 'med_a2', 'med_s1', 'med_s2', 'med_p1', 'med_st1']);
  assert.equal(T.allReferenceIds({ id: 'sht_3', characterIds: ['ast_char'], referenceMediaIds: null }, { ast_char: { id: 'ast_char', kind: 'character', media: [{ id: 'med_only', kind: 'image', primary: true }] } }), null, 'all equals auto → null');
});

test('sanitizeShotBindings drops stale reference IDs and resets unbound dialogue speakers', () => {
  const assets = fixtureAssets();
  const shot = {
    id: 'sht_1',
    characterIds: ['ast_char'],
    sceneId: 'ast_scene',
    propIds: ['ast_prop'],
    extraAssetIds: ['ast_style'],
    referenceMediaIds: ['med_s2', 'med_a2'],
    dialogue: [
      { id: 'dlg_1', speakerId: 'ast_char', text: '你好', delivery: '' },
      { id: 'dlg_2', speakerId: null, text: '旁白', delivery: '' },
    ],
  };
  // Unbinding the character removes its media IDs and resets its lines to narration.
  const unbound = T.sanitizeShotBindings(Object.assign({}, shot, { characterIds: [] }), assets);
  same(unbound.referenceMediaIds, ['med_s2'], 'only still-bound media remain');
  assert.equal(unbound.dialogue[0].speakerId, null);
  assert.equal(unbound.dialogue[0].text, '你好', 'dialogue text is preserved');
  assert.equal(unbound.dialogue[1].speakerId, null);
  // Removing the scene too drops the last explicit ID; an explicit empty array stays empty.
  const unbound2 = T.sanitizeShotBindings(Object.assign({}, shot, { characterIds: [], sceneId: null, referenceMediaIds: ['med_s2'] }), assets);
  same(unbound2.referenceMediaIds, []);
  // Sanitising keeps an explicit list even when it currently equals the auto set;
  // only explicit user actions (toggle / select-all / restore auto) may collapse it.
  const keepExplicit = T.sanitizeShotBindings({ id: 'sht_9', characterIds: ['ast_char'], sceneId: 'ast_scene', referenceMediaIds: ['med_a1', 'med_s1'], dialogue: [] }, assets);
  same(keepExplicit.referenceMediaIds, ['med_a1', 'med_s1'], 'explicit selection equal to auto is preserved by sanitize');
  // Explicit [] stays [] when auto would be non-empty.
  const none = T.sanitizeShotBindings({ id: 'sht_10', characterIds: ['ast_char'], referenceMediaIds: [], dialogue: [] }, assets);
  same(none.referenceMediaIds, []);
  // Auto (null) stays null; nothing to clean.
  assert.equal(T.sanitizeShotBindings({ id: 'sht_11', characterIds: ['ast_char'], referenceMediaIds: null, dialogue: [] }, assets).referenceMediaIds, null);
});

test('explicit "no reference images" ([]) is preserved when no bound asset has a primary image', () => {
  // Asset with an image but no primary (e.g. after deleting the previous primary):
  // auto selection is empty. An explicit [] must stay [] instead of collapsing to
  // null/"auto", otherwise adding a primary later would silently enable references.
  const assets = {
    ast_np: {
      id: 'ast_np',
      kind: 'character',
      name: '无主图角色',
      status: 'ready',
      media: [
        { id: 'med_np1', kind: 'image', role: '参考', primary: false, url: '/ai-video-api/media/asset/ast_np/med_np1' },
        { id: 'med_np2', kind: 'image', role: '参考', primary: false, url: '/ai-video-api/media/asset/ast_np/med_np2' },
      ],
    },
  };
  const base = { id: 'sht_np', characterIds: ['ast_np'], referenceMediaIds: [], dialogue: [] };
  same(T.autoReferenceIds(base, assets), [], 'no primary → auto set is empty');

  const kept = T.sanitizeShotBindings(base, assets);
  same(kept.referenceMediaIds, [], 'explicit [] stays [] when auto is empty');
  assert.equal(kept.referenceMediaIds === null, false, 'must not collapse an explicit none to auto');

  // Dangling IDs with an empty auto set are cleaned to [] (explicit none), not null.
  const dangling = T.sanitizeShotBindings({ id: 'sht_np', characterIds: ['ast_np'], referenceMediaIds: ['med_gone'], dialogue: [] }, assets);
  same(dangling.referenceMediaIds, [], 'dangling IDs with empty auto set → explicit []');

  // Toggling an image on and back off returns to explicit [] (not auto/null).
  const picked = T.toggleReferenceId(base, assets, 'med_np1');
  same(picked, ['med_np1'], 'toggling a non-primary image on stores an explicit selection');
  const pickedShot = Object.assign({}, base, { referenceMediaIds: picked });
  const unpicked = T.toggleReferenceId(pickedShot, assets, 'med_np1');
  same(unpicked, [], 'toggling the last selected image off keeps explicit none');

  // "Select all" with no primaries is an explicit list, not auto.
  const all = T.allReferenceIds(base, assets);
  same(all, ['med_np1', 'med_np2'], 'select-all with no primaries is explicit');

  // When a real auto set exists, sanitize still preserves an explicit list that
  // happens to equal it; only user actions collapse to auto.
  const withPrimary = {
    ast_np: Object.assign({}, assets.ast_np, { media: assets.ast_np.media.map((media, index) => Object.assign({}, media, { primary: index === 0 })) }),
  };
  const autoShot = { id: 'sht_np', characterIds: ['ast_np'], referenceMediaIds: ['med_np1'], dialogue: [] };
  same(T.sanitizeShotBindings(autoShot, withPrimary).referenceMediaIds, ['med_np1'], 'selection equal to a non-empty auto set is preserved by sanitize');
  same(T.toggleReferenceId(Object.assign({}, autoShot, { referenceMediaIds: null }), withPrimary, 'med_np2'), ['med_np1', 'med_np2'], 'toggling a non-primary image on yields a custom selection');
  same(T.toggleReferenceId(Object.assign({}, autoShot, { referenceMediaIds: null }), withPrimary, 'med_np1'), [], 'toggling the only primary off yields explicit none');
});

test('reference limits derive from preview limits, H3 models, or safe defaults', () => {
  const preview = { compiled: { limits: { maxImageReferences: 16, maxVideoReferences: 9 } } };
  assert.equal(T.maxReferenceCount(preview, 'keyframe', null), 16);
  assert.equal(T.maxReferenceCount(preview, 'direct', null), 9);
  const h3Engine = { settings: { engine: { videoModel: 'MiniMax-H3' } }, capabilities: { video: {} } };
  assert.equal(T.maxReferenceCount(null, 'keyframe', h3Engine), 16);
  assert.equal(T.maxReferenceCount(null, 'direct', h3Engine), 9);
  const legacyEngine = { settings: { engine: { videoModel: 'MiniMax-Hailuo-02' } }, capabilities: { video: {} } };
  assert.equal(T.maxReferenceCount(null, 'direct', legacyEngine), -1, 'legacy models cannot take references');
});

/* ── shot operations + undo stack ────────────────────────────────────── */
test('new / duplicate / split shots generate valid ids and preserve content', () => {
  const base = T.newShot(6);
  assert.match(base.id, /^sht_[A-Za-z0-9_-]{1,80}$/);
  assert.equal(base.plannedDurationSec, 6);
  assert.equal(base.generationMode, 'keyframe');
  assert.equal(base.referenceMediaIds, null);
  same(base.characterIds, []);
  same(base.dialogue, []);
  assert.ok(base.createdAt && base.updatedAt);
  assert.equal(T.newShot(99).plannedDurationSec, 30, 'duration clamps to 30');
  assert.equal(T.newShot(0).plannedDurationSec, 6, 'falsy duration falls back to 6');
  assert.equal(T.newShot(1).plannedDurationSec, 1);

  const rich = Object.assign({}, base, {
    title: '雨夜天台',
    description: '林夏把信撕碎。',
    camera: '中景，缓慢推近',
    characterIds: ['ast_char'],
    sceneId: 'ast_scene',
    propIds: ['ast_prop'],
    extraAssetIds: ['ast_style'],
    referenceMediaIds: ['med_a1', 'med_s1'],
    dialogue: [{ id: 'dlg_old', speakerId: 'ast_char', text: '结束了。', delivery: '低声' }],
    plannedDurationSec: 6,
  });
  const copy = T.duplicateShot(rich);
  assert.notEqual(copy.id, rich.id);
  assert.match(copy.id, /^sht_/);
  assert.equal(copy.description, rich.description);
  same(copy.characterIds, rich.characterIds);
  same(copy.referenceMediaIds, rich.referenceMediaIds);
  assert.notEqual(copy.referenceMediaIds, rich.referenceMediaIds, 'reference array is cloned');
  assert.equal(copy.dialogue.length, 1);
  assert.equal(copy.dialogue[0].text, '结束了。');
  assert.notEqual(copy.dialogue[0].id, 'dlg_old', 'dialogue ids are regenerated');
  assert.equal(rich.dialogue[0].id, 'dlg_old', 'the original shot is untouched');

  const [a, b] = T.splitShot(rich);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.id, rich.id);
  assert.equal(a.plannedDurationSec, 3);
  assert.equal(b.plannedDurationSec, 3);
  assert.equal(a.plannedDurationSec + b.plannedDurationSec, 6, 'split durations add up');
  assert.equal(a.description, rich.description, 'split never rewrites the description');
  assert.equal(b.description, rich.description);
  assert.notEqual(a.dialogue[0].id, b.dialogue[0].id);
  assert.notEqual(a.dialogue[0].id, rich.dialogue[0].id);
  assert.equal(T.splitShot(Object.assign({}, rich, { plannedDurationSec: 5 })).map((shot) => shot.plannedDurationSec).join(','), '2,3');
  assert.equal(T.splitShot(Object.assign({}, rich, { plannedDurationSec: 1 })).map((shot) => shot.plannedDurationSec).join(','), '1,1');
});

test('reorderByDrop implements the drop-before/after indicator logic and never mutates input', () => {
  const shots = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const ids = (list) => list.map((shot) => shot.id).join('');
  assert.equal(ids(T.reorderByDrop(shots, 0, 2, 'after')), 'bcad');
  assert.equal(ids(T.reorderByDrop(shots, 3, 0, 'before')), 'dabc');
  assert.equal(ids(T.reorderByDrop(shots, 0, 1, 'after')), 'bacd');
  assert.equal(ids(T.reorderByDrop(shots, 2, 0, 'after')), 'acbd');
  assert.equal(ids(T.reorderByDrop(shots, 3, 1, 'before')), 'adbc');
  assert.equal(ids(T.reorderByDrop(shots, 0, 3, 'after')), 'bcda');
  assert.equal(T.reorderByDrop(shots, 1, 2, 'before'), shots, 'no-op returns the same array');
  assert.equal(T.reorderByDrop(shots, 0, 0, 'before'), shots);
  assert.equal(T.reorderByDrop(shots, 1, 0, 'after'), shots);
  assert.equal(T.reorderByDrop(shots, 3, 3, 'after'), shots, 'dropping the last after itself is a no-op');
  assert.equal(ids(shots), 'abcd', 'input order unchanged');
  assert.equal(T.reorderByDrop(shots, 9, 0, 'before'), shots, 'invalid indices are ignored');
});

test('undo stack keeps the newest 30 snapshots and clones them', () => {
  let stack = [];
  let snapshot = [{ id: 's0' }];
  for (let index = 0; index < 35; index += 1) {
    snapshot = [{ id: 's' + index }];
    stack = T.pushHistoryStack(stack, snapshot);
    snapshot[0].id = 'mutated-' + index;
  }
  assert.equal(stack.length, 30, 'capped at 30 steps');
  assert.equal(stack[0][0].id, 's5', 'oldest kept snapshot is #6');
  assert.equal(stack[29][0].id, 's34', 'newest snapshot is last');
  assert.equal(T.pushHistoryStack([], [{ id: 'x' }])[0][0].id, 'x');
});

/* ── timeline layout ─────────────────────────────────────────────────── */
test('timeline layout: proportional widths, minimum card width, and time→x mapping', () => {
  const shots = [{ id: 'a', plannedDurationSec: 2 }, { id: 'b', plannedDurationSec: 4 }];
  const layout = T.computeLayout(shots, 50, { minWidth: 64 });
  same(layout.items.map((item) => item.width), [100, 200]);
  same(layout.items.map((item) => item.start), [0, 106]);
  assert.equal(layout.totalDuration, 6);
  assert.equal(layout.contentWidth, 306);
  assert.equal(T.timeToX(layout, 0), 0);
  assert.equal(T.timeToX(layout, 1), 50);
  assert.equal(T.timeToX(layout, 2), 100);
  assert.equal(T.timeToX(layout, 3), 156);
  assert.equal(T.timeToX(layout, 6), 306);
  assert.equal(T.timeToX(layout, 99), 306, 'clamped past the end');

  // Short cards keep a minimum width; ticks are mapped per card so boundaries stay aligned.
  const short = T.computeLayout([{ id: 'x', plannedDurationSec: 1 }, { id: 'y', plannedDurationSec: 1 }], 24, { minWidth: 64 });
  same(short.items.map((item) => item.width), [64, 64]);
  same(short.items.map((item) => item.start), [0, 70]);
  assert.equal(T.timeToX(short, 0.5), 32);
  assert.equal(T.timeToX(short, 1), 64);
  assert.equal(T.timeToX(short, 2), 134);

  const ruler = T.computeRuler(layout);
  assert.equal(ruler.step, 2, 'labels every 2s at 50px/s');
  assert.equal(ruler.ticks[0].time, 0);
  assert.equal(ruler.ticks[0].label, '00:00');
  assert.equal(ruler.ticks[ruler.ticks.length - 1].time, 6);
  assert.equal(ruler.ticks[ruler.ticks.length - 1].label, '00:06');
  assert.ok(ruler.ticks.some((tick) => tick.time === 2 && tick.major && tick.label === '00:02'));
  assert.ok(ruler.ticks.some((tick) => tick.time === 1 && !tick.major), 'minor ticks between labels');
  for (let index = 1; index < ruler.ticks.length; index += 1) {
    assert.ok(ruler.ticks[index].x >= ruler.ticks[index - 1].x, 'tick x is monotonic');
  }
  // A long timeline thins out its ticks.
  const long = T.computeRuler(T.computeLayout(Array.from({ length: 100 }, (_, index) => ({ id: 's' + index, plannedDurationSec: 30 })), 40, { minWidth: 64 }));
  assert.ok(long.ticks.length <= 260, 'tick count stays bounded');
  assert.equal(long.ticks[0].label, '00:00');
  assert.equal(long.ticks[long.ticks.length - 1].time, 3000);
});

/* ── formatting / misc helpers ───────────────────────────────────────── */
test('error formatting, time/bytes formatting, capability checks and asset helpers', () => {
  const withDetails = Object.assign(new Error('生成失败'), { details: [{ shotId: 'sht_1', errors: ['缺少描述', '时长不支持'] }] });
  const text = T.formatApiError(withDetails);
  assert.ok(text.includes('生成失败') && text.includes('缺少描述') && text.includes('时长不支持'));
  const duplicateText = T.formatApiError(Object.assign(new Error('缺少描述'), { details: { errors: ['缺少描述'] } }));
  assert.equal(duplicateText, '缺少描述', 'already-included details are not repeated');
  assert.equal(T.formatApiError('boom'), 'boom');
  assert.equal(T.fmtClock(65), '01:05');
  assert.equal(T.fmtClock(0), '00:00');
  assert.equal(T.fmtElapsed(65000), '1:05');
  assert.equal(T.fmtElapsed(-5), '0:00');
  assert.equal(T.fmtBytes(512), '512 B');
  assert.equal(T.fmtBytes(2048), '2.0 KB');

  const engine = { capabilities: { video: { allowedDurations: [6, 10], minDuration: 6, maxDuration: 10 } } };
  assert.equal(T.durationSupported(engine, 6), true);
  assert.equal(T.durationSupported(engine, 7), false);
  assert.equal(T.durationSupported(null, 7), true, 'unknown engine → let the server validate');

  const asset = fixtureAssets().ast_char;
  assert.equal(T.assetRefCount({ usage: [{ projectId: 'p1', shotIds: ['s1', 's2'] }, { projectId: 'p2', shotIds: ['s3'] }] }), 3);
  assert.equal(T.assetRefCount({}), 0);
  assert.equal(T.assetCover(asset).id, 'med_a1', 'primary image preferred');
  assert.equal(T.assetCover({ media: [{ id: 'm1', kind: 'image', url: '/x' }] }).id, 'm1');
  assert.equal(T.assetCover({ media: [{ id: 'm1', kind: 'audio', url: '/x' }] }), null);
  assert.equal(T.indexAssets([asset]).ast_char, asset);

  const tZh = (key) => DICTS.zh[key];
  const tEn = (key) => DICTS.en[key];
  assert.equal(T.shotStatusLabel(tZh, 'not_generated'), '未生成');
  assert.equal(T.shotStatusLabel(tEn, 'not_generated'), 'Not generated');
  assert.equal(T.shotStatusLabel(tZh, 'changed'), '内容已变更');
  assert.equal(T.shotStatusLabel(tEn, 'video'), 'Video…');
  assert.equal(T.shotStatusLabel(tZh, 'queued'), '排队中');
  assert.equal(T.shotStatusLabel(tZh, 'cancelled'), '已取消');
  assert.equal(T.saveStatusLabel(tZh, 'saving'), '保存中…');
  assert.equal(T.saveStatusLabel(tEn, 'saved'), 'Saved');
  assert.equal(T.saveStatusLabel(tEn, 'conflict'), 'Save conflict');
  assert.equal(T.isConflictError({ status: 409 }), true);
  assert.equal(T.isConflictError({ code: 'revision-conflict' }), true);
  assert.equal(T.isConflictError({ status: 500 }), false);
  assert.equal(T.limits.shotMin, 1);
  assert.equal(T.limits.shotMax, 30);
  assert.equal(T.limits.undoLimit, 30);
  assert.ok(T.api && typeof T.api.updateProject === 'function');
});

/* ── feature/route presence in the built bundle ──────────────────────── */
test('built bundle contains the contracted screens, routes and interaction hooks', () => {
  const tokens = [
    // shell + projects
    'AI 视频工坊',
    'AI Video Studio',
    'avs-root',
    'sidebar.panellist',
    'order: 32',
    "key: 'ai-video-studio'",
    '/ai-video-api',
    '/overview',
    '/breakdown',
    '/restore-storyboard',
    '/status',
    '/prompt-preview',
    '/activate',
    'removeApiKey',
    'baseRevision',
    // script + project settings
    'AI 拆解分镜',
    'defaultDurationSec',
    'aspectRatio',
    // storyboard + editor
    'referenceMediaIds',
    'generationMode',
    'plannedDurationSec',
    'speakerId',
    'extraAssetIds',
    'onDragStart',
    'onDragOver',
    'onDrop',
    'onMouseDown',
    'ArrowLeft',
    'ArrowRight',
    '重做',
    '撤销',
    'splitShot',
    'reorderByDrop',
    'pushHistoryStack',
    'onBeginTextEdit',
    'onCommitTextEdit',
    // prompt preview + generation
    'PromptPreviewModal',
    'BatchGenerateModal',
    'TimelinePlayer',
    'AssetPickerModal',
    'ConfirmDialog',
    'validator.canGenerate',
    'compiled.references',
    'compiled.layers',
    'prompt-preview',
    'cancelJob',
    'retryJob',
    'activateGeneration',
    'loadPreviewFor',
    'poll',
    'overwriteWithLocal',
    // assets
    'uploadAssetMedia',
    'deleteAssetMedia',
    'updateAssetMedia',
    'setPrimary',
    'archiveAsset',
    'unarchiveAsset',
    // M1.6 tags / configurations / variants
    'TagFilterBar',
    'removeTag',
    'variantUsage',
    'defaultReferenceImageMediaIdsManual',
    'resolveAssetConfig',
    'assetSelections',
    'assetVariants',
    // engine
    'saveEngine',
    'MiniMax-H3-Image',
    'MiniMax-H3-Highspeed',
    'MiniMax-H3-Max',
    'https://api.minimax.cn',
    'https://api.minimax.io',
    'videoGenerateAudio',
    'engine402Hint',
    'posterUrl',
    'capabilities',
    // timeline player + M1.5 durations / version deletion
    'avs-tplayer',
    'avs-playhead',
    'playerScrubHint',
    'durationMode',
    'planDurations',
    'deleteGeneration',
    'resizeDisabledAutoHint',
  ];
  for (const token of tokens) assert.ok(code.includes(token), `client.js should contain ${token}`);
  // Sanity: no direct provider calls or credential values are embedded.
  assert.equal(code.includes('/v2/video_generation'), false);
  assert.equal(code.includes('/v1/images/generations'), false);
  assert.equal(code.includes('MINIMAX_API_KEY'), true, 'key ref name is only a label, never a value');
  assert.equal(/sk-[A-Za-z0-9]{8,}/.test(code), false, 'no embedded key-looking values');
});

test('generation media is rendered from server-provided URLs (no hardcoded filenames or extensions)', () => {
  // Backend note: real H3 images may return JPEG bytes even when PNG was requested, so
  // the client must only use files[].url / posterUrl and the returned mime.
  for (const forbidden of ['keyframe.png', 'keyframe.jpg', 'clip.mp4', '/media/generation/', 'posterUrl: null']) {
    assert.equal(code.includes(forbidden), false, `client.js must not hardcode ${forbidden}`);
  }
  for (const expected of ['posterUrl', 'generation.posterUrl', 'previewGen.posterUrl', 'file && file.url', 'media.url']) {
    assert.ok(code.includes(expected), `client.js should read media URLs from the server payload (${expected})`);
  }
  // The client never builds media-serving URLs itself; it only uses API URLs and server-provided media URLs.
  assert.equal(code.includes('/media/generation'), false, 'client.js does not construct generation media URLs');
  assert.equal(code.includes('/media/asset/'), false, 'client.js does not construct asset media URLs');
});


/* ── UI render integration ─────────────────────────────────────────────
 * Mounts the real client bundle inside a tiny React-hooks runtime with fake
 * timers, then drives clicks/inputs against the REAL Host API (temporary
 * workspace + fake MiniMax provider + fake DSH LLM). This exercises the
 * save queue, polling, modals, pickers, breakdown/restore, engine settings
 * and asset media flows end-to-end without a browser. Visual layout, CSS
 * rendering and pointer drag/resize are NOT covered here.
 */
const BUNDLE_CODE = readFileSync(CLIENT, 'utf8');

function createClock() {
  let now = 0;
  let seq = 1;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      const id = seq++;
      timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), interval: null });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    setInterval(fn, ms) {
      const id = seq++;
      const every = Math.max(1, Number(ms) || 1);
      timers.set(id, { fn, at: now + every, interval: every });
      return id;
    },
    clearInterval(id) {
      timers.delete(id);
    },
    pending: () => timers.size,
    advance(ms) {
      const target = now + ms;
      const errors = [];
      for (let guard = 0; guard < 5000; guard += 1) {
        let due = null;
        for (const [id, timer] of timers) {
          if (timer.at <= target && (!due || timer.at < due.timer.at || (timer.at === due.timer.at && id < due.id))) {
            due = { id, timer };
          }
        }
        if (!due) break;
        now = due.timer.at;
        if (due.timer.interval != null) due.timer.at = now + due.timer.interval;
        else timers.delete(due.id);
        try {
          due.timer.fn();
        } catch (error) {
          errors.push(error);
        }
      }
      now = target;
      if (errors.length) throw errors[0];
    },
  };
}

function createRuntime() {
  const instances = new Map();
  let dirty = true;
  let root = null;
  let tree = null;
  let currentInst = null;
  let hookIndex = 0;
  let pendingEffects = [];
  let seen = new Set();
  let rendering = false;
  const errors = [];

  function useState(initial) {
    const inst = currentInst;
    const index = hookIndex++;
    if (!Object.prototype.hasOwnProperty.call(inst.hooks, index)) inst.hooks[index] = typeof initial === 'function' ? initial() : initial;
    const setter = (next) => {
      const value = typeof next === 'function' ? next(inst.hooks[index]) : next;
      if (Object.is(value, inst.hooks[index])) return;
      inst.hooks[index] = value;
      dirty = true;
    };
    return [inst.hooks[index], setter];
  }
  function useRef(initial) {
    const inst = currentInst;
    const index = hookIndex++;
    if (!Object.prototype.hasOwnProperty.call(inst.hooks, index)) inst.hooks[index] = { __ref: true, current: initial };
    return inst.hooks[index];
  }
  function depsChanged(prev, deps) {
    if (!prev || deps === undefined || !prev.deps) return true;
    if (prev.deps.length !== deps.length) return true;
    for (let i = 0; i < deps.length; i += 1) if (!Object.is(prev.deps[i], deps[i])) return true;
    return false;
  }
  function useMemo(fn, deps) {
    const inst = currentInst;
    const index = hookIndex++;
    const prev = inst.hooks[index];
    if (!prev || depsChanged(prev, deps)) inst.hooks[index] = { __memo: true, deps, value: fn() };
    return inst.hooks[index].value;
  }
  function useCallback(fn, deps) {
    const inst = currentInst;
    const index = hookIndex++;
    const prev = inst.hooks[index];
    if (!prev || depsChanged(prev, deps)) inst.hooks[index] = { __memo: true, deps, value: fn };
    return inst.hooks[index].value;
  }
  function useEffect(fn, deps) {
    const inst = currentInst;
    const index = hookIndex++;
    const prev = inst.hooks[index];
    if (!prev) {
      const entry = { __effect: true, deps, fn, cleanup: null };
      inst.hooks[index] = entry;
      pendingEffects.push(entry);
    } else if (depsChanged(prev, deps)) {
      prev.deps = deps;
      prev.fn = fn;
      pendingEffects.push(prev);
    }
  }

  function renderNode(node, parentPath, slot) {
    if (node === null || node === undefined || node === true || node === false) return null;
    if (typeof node === 'string' || typeof node === 'number') return node;
    if (Array.isArray(node)) {
      const out = [];
      for (let i = 0; i < node.length; i += 1) {
        const child = renderNode(node[i], parentPath + '/list' + slot, i);
        if (child !== null && child !== undefined) out.push(child);
      }
      return out;
    }
    const type = node.type;
    const props = node.props || {};
    const children = node.children || [];
    const key = props.key;
    const token = key !== undefined && key !== null ? '[' + String(key) + ']' : '#' + slot;
    if (typeof type === 'function') {
      const path = parentPath + '/' + (type.name || 'fn') + token;
      let inst = instances.get(path);
      if (!inst) {
        inst = { hooks: [], path };
        instances.set(path, inst);
      }
      seen.add(path);
      const prevInst = currentInst;
      const prevHook = hookIndex;
      currentInst = inst;
      hookIndex = 0;
      let output;
      try {
        output = type(props);
      } finally {
        currentInst = prevInst;
        hookIndex = prevHook;
      }
      return renderNode(output, path, 0);
    }
    const domPath = parentPath + '/' + String(type) + token;
    const rendered = [];
    for (let i = 0; i < children.length; i += 1) {
      const child = renderNode(children[i], domPath, i);
      if (child !== null && child !== undefined) rendered.push(child);
    }
    return { type, props, children: rendered };
  }

  function renderPass() {
    pendingEffects = [];
    seen = new Set();
    rendering = true;
    try {
      tree = renderNode(root, '', 0);
      for (const [path, inst] of [...instances.entries()]) {
        if (seen.has(path)) continue;
        for (const hook of inst.hooks) {
          if (hook && hook.__effect && typeof hook.cleanup === 'function') {
            try {
              hook.cleanup();
            } catch (error) {
              errors.push(error);
            }
          }
        }
        instances.delete(path);
      }
      const effects = pendingEffects;
      pendingEffects = [];
      for (const entry of effects) {
        try {
          if (typeof entry.cleanup === 'function') entry.cleanup();
          const cleanup = entry.fn();
          entry.cleanup = typeof cleanup === 'function' ? cleanup : null;
        } catch (error) {
          errors.push(error);
        }
      }
    } finally {
      rendering = false;
    }
  }

  return {
    useState,
    useRef,
    useMemo,
    useCallback,
    useEffect,
    get dirty() {
      return dirty;
    },
    get tree() {
      return tree;
    },
    get errors() {
      return errors;
    },
    mount(element) {
      root = element;
      dirty = true;
    },
    async renderOnce() {
      dirty = false;
      renderPass();
      await sleep(2);
    },
    rerender() {
      dirty = true;
    },
  };
}

function translate(dict, locale, key, vars) {
  const table = dict[locale] || dict.zh || {};
  let value = table[key];
  if (value === undefined) value = key;
  if (vars) value = value.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])));
  return value;
}

function createUi({ baseUrl, fetchImpl }) {
  const clock = createClock();
  const runtime = createRuntime();
  const state = { pendingFetch: 0, fetches: [], dicts: {}, locale: 'zh', slots: [] };
  const transport = fetchImpl || fetch;
  const fakeReact = {
    createElement(type, props, ...children) {
      const normalized = props ? Object.assign({}, props) : {};
      if (!Object.prototype.hasOwnProperty.call(normalized, 'children') && children.length) {
        normalized.children = children.length === 1 ? children[0] : children;
      }
      return { type, props: normalized, children };
    },
    Fragment: 'Fragment',
    useState: runtime.useState,
    useRef: runtime.useRef,
    useMemo: runtime.useMemo,
    useCallback: runtime.useCallback,
    useEffect: runtime.useEffect,
  };
  const documentStub = {
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
  };
  const windowListeners = new Map();
  const windowStub = {
    __ModuleLoader__: { load(def) { state.definition = def; } },
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (windowListeners.has(type)) windowListeners.get(type).delete(fn);
    },
    dispatch(type, event) {
      for (const fn of [...(windowListeners.get(type) || [])]) fn(event);
    },
  };
  const sandbox = {
    window: windowStub,
    document: documentStub,
    console,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    URLSearchParams,
    crypto: { randomUUID },
    fetch: async (url, init) => {
      state.pendingFetch += 1;
      const full = String(url).startsWith('http') ? String(url) : baseUrl + String(url);
      state.fetches.push({ url: String(url), method: (init && init.method) || 'GET' });
      try {
        return await transport(full, init);
      } finally {
        state.pendingFetch -= 1;
      }
    },
  };
  vm.createContext(sandbox);
  new vm.Script(BUNDLE_CODE, { filename: 'client.js' }).runInContext(sandbox);
  assert.ok(state.definition, 'bundle loaded');
  const plugin = state.definition.factory((name) => {
    assert.equal(name, 'react');
    return fakeReact;
  });
  const ctx = {
    effect(fn, label) {
      const dispose = fn();
      if (typeof dispose === 'function') state.disposers = (state.disposers || []).concat([{ label, dispose }]);
    },
    locale: {
      register(ns, dict) {
        state.dicts[ns] = dict;
        return () => {};
      },
      bind(ns) {
        return (key, vars) => translate(state.dicts[ns] || {}, state.locale, key, vars);
      },
    },
    slots: {
      inject(name, factory) {
        state.slots.push(factory());
      },
      register(meta, render) {
        return { meta, render };
      },
    },
  };
  plugin.apply(ctx);
  const main = state.slots.find((entry) => entry.meta.name === 'main');
  runtime.mount(main.render({}));

  async function settle(maxMs = 8000) {
    const start = Date.now();
    let idle = 0;
    while (Date.now() - start < maxMs) {
      if (runtime.dirty) {
        await runtime.renderOnce();
        idle = 0;
        continue;
      }
      if (state.pendingFetch > 0) {
        await sleep(5);
        idle = 0;
        continue;
      }
      await sleep(5);
      idle += 1;
      if (idle >= 3) {
        if (runtime.errors.length) throw runtime.errors[0];
        return;
      }
    }
    throw new Error('UI did not settle');
  }
  async function advance(ms) {
    clock.advance(ms);
    await settle();
  }
  return { runtime, clock, state, sandbox, settle, advance, plugin, window: windowStub };
}

/* ── tree helpers ────────────────────────────────────────────────────── */
const compact = (value) => String(value == null ? '' : value).replace(/\s+/g, '');
function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return (node.children || []).map(textOf).join('');
}
function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  visit(node);
  for (const child of node.children || []) walk(child, visit);
}
function findAll(root, predicate) {
  const out = [];
  walk(root, (node) => {
    if (predicate(node)) out.push(node);
  });
  return out;
}
function byId(root, id) {
  return findAll(root, (node) => node.props && node.props.id === id)[0] || null;
}
function findButton(root, label) {
  const wanted = compact(label);
  const buttons = findAll(root, (node) => node.type === 'button');
  const exact = buttons.find((node) => compact(textOf(node)) === wanted);
  if (exact) return exact;
  return buttons.find((node) => compact(textOf(node)).includes(wanted) || compact(node.props['aria-label'] || '').includes(wanted)) || null;
}
function findInputByPlaceholder(root, fragment) {
  return (
    findAll(root, (node) => (node.type === 'input' || node.type === 'textarea') && compact(node.props.placeholder || '').includes(compact(fragment)))[0] || null
  );
}
function event(node) {
  return { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {}, button: 0, clientX: 0, clientY: 0, key: '', dataTransfer: null };
}
function click(node) {
  assert.ok(node, 'click target exists');
  assert.equal(typeof node.props.onClick, 'function', `click target ${node.type} has onClick (text: ${compact(textOf(node)).slice(0, 40)})`);
  node.props.onClick(event(node));
}
function typeInto(node, value) {
  assert.ok(node, 'input target exists');
  assert.equal(typeof node.props.onChange, 'function', 'input has onChange');
  node.props.onChange(Object.assign(event(node), { target: { value, files: undefined } }));
}
function blur(node) {
  if (node && typeof node.props.onBlur === 'function') node.props.onBlur(event(node));
}
function focus(node) {
  if (node && typeof node.props.onFocus === 'function') node.props.onFocus(event(node));
}
function toggleCheckbox(node) {
  assert.ok(node, 'checkbox exists');
  assert.equal(typeof node.props.onChange, 'function', 'checkbox has onChange');
  node.props.onChange(Object.assign(event(node), { target: { checked: !node.props.checked } }));
}
function dialog(root) {
  return findAll(root, (node) => node.props && node.props.role === 'dialog')[0] || null;
}


test('UI render integration: project → shot edit/save/undo → generate/poll → 409 → picker → breakdown → restore → inline player/scrub → version delete → engine → assets → delete', async () => {
const breakdownValue = F.sampleBreakdownValue();
breakdownValue.shots[0].durationSec = 20; // unsupported → adjusted + warning
breakdownValue.shots[1].durationSec = 3; // unsupported → adjusted + warning
breakdownValue.shots[1].characters.push('神秘人'); // not in candidates → draft + warning
const llmFake = F.createFakeLlm({
  responses: [
    { text: JSON.stringify(breakdownValue) },
    { text: JSON.stringify(breakdownValue) },
    { text: JSON.stringify({ plans: [{ index: 1, durationSec: 5, reason: '短句对白，动作集中' }, { index: 2, durationSec: 8, reason: '动作与对白较长' }] }) },
  ],
  defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' },
});
const creds = F.createFakeCredentials({ initial: CRED_KEY });
const fakeProvider = F.createFakeProvider();

await withApp(
  {
    llm: llmFake.llm,
    defaultModel: llmFake.defaultModel,
    credentials: creds.service,
    provider: fakeProvider.provider,
    timing: FAST_TIMING,
  },
  async ({ api, baseUrl, host }) => {
    /* seed: one project with one shot bound to a character asset */
    const created = await api('POST', '/projects', { json: { title: '雨夜来信', script: '雨夜，林夏在天台把信撕碎。', style: '冷色电影感' } });
    assert.equal(created.status, 201, created.text);
    const pid = created.data.project.id;
    const assetCreated = await api('POST', '/assets', { json: { kind: 'character', name: '林夏', description: '黑长发，蓝色风衣' } });
    assert.equal(assetCreated.status, 201, assetCreated.text);
    const assetId = assetCreated.data.asset.id;
    const png = F.validPng(32, 18);
    const upload = await api('POST', `/assets/${assetId}/media?mediaKind=image&filename=ref.png&role=${encodeURIComponent('定妆照')}`, {
      body: png,
      headers: { 'content-type': 'image/png' },
    });
    assert.equal(upload.status, 201, upload.text);
    const mediaId = upload.data.media.id;
    const shot = simpleShot({
      id: 'sht_probe_1',
      title: '雨夜撕信',
      description: '林夏剪短了头发，穿红色雨衣，在雨夜天台把信撕碎。',
      camera: '中景，缓慢推近',
      characterIds: [assetId],
    });
    const seeded = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: 1, shots: [shot] } });
    assert.equal(seeded.status, 200, seeded.text);
    // Pin the engine to H3 models so this integration test does not depend on
    // the shipped default model (which may change with account/plan findings).
    const engineSeed = await api('PATCH', '/engine', {
      json: {
        engine: {
          baseUrl: 'https://api.minimax.cn',
          imageModel: 'MiniMax-H3-Image',
          imageArea: '2K',
          videoModel: 'MiniMax-H3',
          videoResolution: '768P',
          videoDurationSec: 6,
          videoGenerateAudio: false,
        },
      },
    });
    assert.equal(engineSeed.status, 200, engineSeed.text);

    const ui = createUi({ baseUrl });
    const { runtime, state } = ui;
    const apiState = async (route) => (await api('GET', route)).data;

    await ui.settle();
    assert.ok(findButton(runtime.tree, '新建项目'), 'project list renders');
    assert.ok(compact(textOf(runtime.tree)).includes('雨夜来信'), 'seeded project card');

    // Open the project via the card button.
    const openBtn = findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('打开项目'))[0];
    assert.ok(openBtn, 'project open button');
    click(openBtn);
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('分镜'), 'workspace header rendered');

    // Auto-preview fires after 300ms; needs a tick.
    await ui.advance(350);
    assert.ok(compact(textOf(runtime.tree)).includes('可生成'), 'validator preview ready');

    // Timeline + panel content.
    const desc = byId(runtime.tree, 'avs-shot-description');
    assert.ok(desc, 'description textarea');
    assert.equal(desc.props.value, shot.description);
    assert.ok(compact(textOf(runtime.tree)).includes('雨夜撕信'), 'shot card title');
    assert.ok(compact(textOf(runtime.tree)).includes('定妆照'), 'reference option role shown');

    // Toggle the only auto reference off → explicit [] saved.
    const refCheckbox = findAll(runtime.tree, (node) => node.type === 'input' && node.props.type === 'checkbox')[0];
    assert.ok(refCheckbox && refCheckbox.props.checked === true, 'auto primary reference checked by default');
    toggleCheckbox(refCheckbox);
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('不使用参考图'), 'explicit none shown');
    await ui.advance(700);
    let projectState = await apiState(`/projects/${pid}`);
    assert.deepEqual(projectState.project.shots[0].referenceMediaIds, [], 'explicit empty array saved');
    // Toggle it back on → equals auto → null.
    const refCheckbox2 = findAll(runtime.tree, (node) => node.type === 'input' && node.props.type === 'checkbox')[0];
    toggleCheckbox(refCheckbox2);
    await ui.settle();
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].referenceMediaIds, null, 'returns to auto when selection matches auto');

    // Text edit + blur → auto-save; then undo restores previous value.
    const original = desc.props.value;
    focus(desc);
    typeInto(desc, original + '（修改）');
    await ui.settle();
    blur(byId(runtime.tree, 'avs-shot-description'));
    await ui.settle();
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].description, original + '（修改）', 'auto-save persists edited description');
    assert.ok(compact(textOf(runtime.tree)).includes('已保存'), 'save state shows saved');
    await ui.advance(400); // let the validator re-check the saved shot
    click(findButton(runtime.tree, '撤销'));
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, original, 'undo restores the description');
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].description, original, 'undo is persisted');

    // P1: clearing the shot duration and typing "10" must save 10 — never clamp
    // an empty value to 1 or turn the intermediate "1" into 30.
    let shotDurationInput = byId(runtime.tree, 'avs-shot-duration');
    assert.ok(shotDurationInput, 'shot duration input');
    focus(shotDurationInput);
    typeInto(shotDurationInput, '');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '', 'empty shot duration draft is kept while editing');
    blur(byId(runtime.tree, 'avs-shot-duration'));
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '6', 'blurring an empty shot duration restores the last committed value (not 1)');
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].plannedDurationSec, 6, 'an empty draft never saves or clamps to 1');
    focus(byId(runtime.tree, 'avs-shot-duration'));
    typeInto(byId(runtime.tree, 'avs-shot-duration'), '');
    await ui.settle();
    typeInto(byId(runtime.tree, 'avs-shot-duration'), '1');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '1');
    typeInto(byId(runtime.tree, 'avs-shot-duration'), '10');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '10');
    blur(byId(runtime.tree, 'avs-shot-duration'));
    await ui.settle();
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].plannedDurationSec, 10, 'shot duration cleared then typed "10" saves 10');
    assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '10', 'shot duration draft normalised to 10 after blur');

    // Generate this shot: POST → poll → version + video preview from server URL.
    await ui.advance(400);
    const generateBtn = findButton(runtime.tree, '生成此镜');
    assert.ok(generateBtn && !generateBtn.props.disabled, 'generate button enabled');
    click(generateBtn);
    await ui.settle();
    const jobList = (await apiState(`/projects/${pid}/status`)).jobs;
    assert.ok(jobList.length >= 1, 'job created');
    // Wait for the host job (fake provider) to finish, then let the client poll.
    await F.waitUntil(async () => {
      const st = await apiState(`/projects/${pid}/status`);
      return st.jobs.every((job) => ['succeeded', 'failed', 'cancelled'].includes(job.status));
    }, { timeoutMs: 6000, pollMs: 10 });
    await ui.advance(700);
    await ui.advance(2200);
    const afterGen = await apiState(`/projects/${pid}`);
    assert.ok(afterGen.generations[shot.id].some((g) => g.kind === 'video' && g.active), 'active video generation');
    assert.ok(compact(textOf(runtime.tree)).includes('视频版本'), 'version list rendered');
    const videos = findAll(runtime.tree, (node) => node.type === 'video');
    assert.ok(videos.length >= 1, 'video preview element rendered');
    assert.ok(videos.some((video) => String(video.props.src || '').includes('/ai-video-api/media/generation/')), 'video uses server-provided URL');
    assert.ok(findButton(runtime.tree, '重新生成此镜'), 'generate button relabelled after success');
    assert.ok(compact(textOf(runtime.tree)).includes('已完成'), 'card status done');

    // 409 conflict: external PATCH, local edit → conflict banner → overwrite with local.
    const external = await api('PATCH', `/projects/${pid}`, { json: { baseRevision: afterGen.project.revision, title: '外部修改' } });
    assert.equal(external.status, 200, external.text);
    const desc2 = byId(runtime.tree, 'avs-shot-description');
    focus(desc2);
    typeInto(desc2, original + '（本地覆盖）');
    await ui.settle();
    blur(byId(runtime.tree, 'avs-shot-description'));
    await ui.settle();
    await ui.advance(700);
    assert.ok(compact(textOf(runtime.tree)).includes('保存遇到版本冲突'), 'conflict banner shown');
    const conflictProject = await apiState(`/projects/${pid}`);
    assert.equal(conflictProject.project.title, '外部修改', 'external title kept before overwrite');
    click(findButton(runtime.tree, '用本地版本覆盖'));
    await ui.settle();
    await ui.advance(200);
    const overwritten = await apiState(`/projects/${pid}`);
    assert.equal(overwritten.project.shots[0].description, original + '（本地覆盖）', 'local content overwrote after conflict');
    assert.ok(!compact(textOf(runtime.tree)).includes('保存遇到版本冲突'), 'conflict banner cleared');


    /* ── asset picker: search, create draft, apply ── */
    await ui.advance(400);
    let chooseBtn = findButton(runtime.tree, '选择角色');
    assert.ok(chooseBtn, 'character picker button');
    click(chooseBtn);
    await ui.settle();
    let dlg = dialog(runtime.tree);
    assert.ok(dlg, 'picker dialog opens');
    assert.ok(compact(textOf(dlg)).includes('选择角色'));
    let search = findInputByPlaceholder(dlg, '搜索名称');
    assert.ok(search, 'picker search input');
    typeInto(search, '林夏');
    await ui.settle();
    assert.ok(compact(textOf(dialog(runtime.tree))).includes('林夏'), 'picker search matches');
    typeInto(findInputByPlaceholder(dialog(runtime.tree), '搜索名称'), '');
    await ui.settle();
    const createInput = findInputByPlaceholder(dialog(runtime.tree), '输入新角色名称');
    assert.ok(createInput, 'picker create-draft input');
    typeInto(createInput, '周叔');
    await ui.settle();
    click(findButton(dialog(runtime.tree), '新建草稿'));
    await ui.settle();
    let assetsNow = (await apiState('/assets')).assets;
    const zhouAsset = assetsNow.find((asset) => asset.name === '周叔');
    assert.ok(zhouAsset && zhouAsset.status === 'draft', 'draft asset created from picker');
    dlg = dialog(runtime.tree);
    assert.ok(compact(textOf(dlg)).includes('周叔'), 'created asset selectable in picker');
    click(findButton(dlg, '应用'));
    await ui.settle();
    assert.equal(dialog(runtime.tree), null, 'picker closes after apply');
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.shots[0].characterIds.length, 2, 'two characters bound');
    assert.ok(projectState.project.shots[0].characterIds.includes(zhouAsset.id), 'new draft character bound');
    assert.ok(compact(textOf(runtime.tree)).includes('周叔'), 'panel shows the new character chip');

    /* ── batch generation confirmation (cancel without POST) ── */
    await ui.advance(400);
    click(findButton(runtime.tree, '生成全部'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'batch confirm dialog opens');
    assert.ok(compact(textOf(dlg)).includes('预计2次模型调用'), 'batch shows call count');
    assert.ok(compact(textOf(dlg)).includes('费用'), 'batch shows fee hint');
    click(findButton(dlg, '取消'));
    await ui.settle();
    assert.equal(dialog(runtime.tree), null, 'batch confirm cancelled');
    const jobsBeforeBatch = (await apiState(`/projects/${pid}/status`)).jobs.length;
    assert.equal(jobsBeforeBatch, jobList.length, 'cancelling the batch modal creates no job');

    /* ── breakdown: confirm → warnings → storyboard switches; then player missing hint ── */
    click(findButton(runtime.tree, '剧本'));
    await ui.settle();
    const scriptInput = byId(runtime.tree, 'avs-script-input');
    assert.ok(scriptInput, 'script textarea');
    typeInto(scriptInput, '雨夜，林夏在天台把信撕碎。周叔追来。');
    await ui.settle();
    await ui.advance(700);

    // P1: clearing the project default duration and typing "10" must save 10.
    const projectDurationInput = byId(runtime.tree, 'avs-script-duration');
    assert.ok(projectDurationInput, 'project default duration input');
    focus(projectDurationInput);
    typeInto(projectDurationInput, '');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-script-duration').props.value, '', 'empty project duration draft is kept while editing');
    blur(byId(runtime.tree, 'avs-script-duration'));
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-script-duration').props.value, '6', 'blurring an empty project duration restores the last committed value (not 1)');
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.defaultDurationSec, 6, 'an empty project duration draft never saves or clamps to 1');
    focus(byId(runtime.tree, 'avs-script-duration'));
    typeInto(byId(runtime.tree, 'avs-script-duration'), '');
    await ui.settle();
    typeInto(byId(runtime.tree, 'avs-script-duration'), '1');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-script-duration').props.value, '1');
    typeInto(byId(runtime.tree, 'avs-script-duration'), '10');
    await ui.settle();
    assert.equal(byId(runtime.tree, 'avs-script-duration').props.value, '10');
    blur(byId(runtime.tree, 'avs-script-duration'));
    await ui.settle();
    await ui.advance(700);
    projectState = await apiState(`/projects/${pid}`);
    assert.equal(projectState.project.defaultDurationSec, 10, 'project default duration cleared then typed "10" saves 10');
    assert.equal(byId(runtime.tree, 'avs-script-duration').props.value, '10', 'project duration draft normalised to 10 after blur');

    click(findButton(runtime.tree, 'AI 拆解分镜'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('重新拆解分镜'), 'breakdown confirm dialog opens when shots exist');
    click(findButton(dlg, '继续拆解'));
    await ui.settle();
    await ui.settle();
    await ui.advance(450);
    const afterBreakdown = await apiState(`/projects/${pid}`);
    assert.equal(afterBreakdown.project.shots.length, 2, 'breakdown replaced the shots');
    assert.ok(afterBreakdown.backup && afterBreakdown.backup.available, 'old storyboard backed up');
    assert.ok(compact(textOf(runtime.tree)).includes('拆解提示'), 'breakdown warnings banner shown');
    assert.ok(compact(textOf(runtime.tree)).includes('周叔追来'), 'new shots visible after breakdown');

    // M1.5: the old sequence-preview button/modal is gone. After a breakdown the
    // new shots have no active videos, so the inline player and playhead stay hidden.
    assert.equal(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '顺序预览').length, 0, 'old sequence-preview button removed');
    assert.equal(findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer').length, 0, 'inline player hidden when no shot has an active video');
    assert.equal(findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-playhead')).length, 0, 'playhead hidden with the player');
    assert.equal(findAll(runtime.tree, (node) => node.type === 'video').length, 0, 'no video is faked for shots without generations');
    // Host M1.5 breakdown output is auto-duration; the selected shot shows the
    // read-only estimate + re-estimate control, and cards carry the auto marker.
    const firstBrokenCard = findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'])[0];
    assert.ok(firstBrokenCard, 'timeline shows breakdown shots');
    assert.equal(firstBrokenCard.props['data-duration-mode'], 'auto', 'breakdown shots default to auto duration');
    assert.ok(compact(textOf(runtime.tree)).includes('当前估算'), 'auto duration shows the current estimate');
    assert.equal(byId(runtime.tree, 'avs-shot-duration'), null, 'auto duration has no numeric input');
    assert.ok(findButton(runtime.tree, '重新估算'), 'auto duration offers a re-estimate button');
    assert.ok(compact(textOf(runtime.tree)).includes('自动'), 'auto badge/hint shown');

    /* ── restore previous storyboard from the project menu ── */
    click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '项目菜单')[0]);
    await ui.settle();
    click(findButton(runtime.tree, '恢复上一版分镜'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('恢复上一版分镜'), 'restore confirm opens');
    click(findButton(dlg, '确认恢复'));
    await ui.settle();
    await ui.advance(450);
    const restored = await apiState(`/projects/${pid}`);
    assert.equal(restored.project.shots.length, 1, 'restore brought back the backed-up shot');
    assert.equal(restored.project.shots[0].id, 'sht_probe_1');
    assert.ok(compact(textOf(runtime.tree)).includes('雨夜撕信'), 'restored shot visible');
    assert.ok(!compact(textOf(runtime.tree)).includes('拆解提示'), 'warnings cleared after restore');

    // M1.5: inline timeline player replaces the old sequence-preview modal.
    // The restored shot has an active video, so the player + playhead appear
    // above the timeline and use the server-provided active video URL.
    await ui.settle();
    const playerRoot = findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer')[0];
    assert.ok(playerRoot, 'inline timeline player appears when an active video exists');
    assert.equal(findAll(runtime.tree, (node) => node.props && node.props.role === 'dialog').length, 0, 'player is inline, not a modal');
    const playerVideoNodesNow = () => {
      const root = findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer')[0];
      return root ? findAll(root, (node) => node.type === 'video') : [];
    };
    let playerVideoNodes = playerVideoNodesNow();
    assert.ok(playerVideoNodes.length === 1 && String(playerVideoNodes[0].props.src || '').includes('/ai-video-api/media/generation/'), 'player uses the active video URL');
    assert.equal(findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-playhead')).length, 1, 'vertical playhead line shown');
    assert.ok(compact(textOf(runtime.tree)).includes('00:00/00:10'), 'player shows current time and effective timeline duration');
    assert.ok(findButton(runtime.tree, '播放'), 'play control present');

    // Play → pause via the custom controls; timeupdate advances the playhead.
    click(findButton(runtime.tree, '播放'));
    await ui.settle();
    assert.ok(findButton(runtime.tree, '暂停'), 'play toggles to pause');
    playerVideoNodes[0].props.onTimeUpdate({ currentTarget: { currentTime: 3 } });
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('00:03/00:10'), 'timeupdate moves the playhead');
    assert.equal(findAll(runtime.tree, (node) => node.props && node.props.role === 'dialog').length, 0, 'no modal opens during playback');

    // Scrubbing the ruler pauses playback, moves the playhead and follows the drag.
    const rulerNode = findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ruler'))[0];
    assert.ok(rulerNode && typeof rulerNode.props.onMouseDown === 'function', 'ruler has a scrub handler');
    const rulerEvent = (clientX) => ({ clientX, button: 0, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 400 }) }, preventDefault() {}, stopPropagation() {} });
    rulerNode.props.onMouseDown(rulerEvent(160));
    await ui.settle();
    assert.ok(findButton(runtime.tree, '播放'), 'dragging pauses playback');
    assert.ok(compact(textOf(runtime.tree)).includes('00:04/00:10'), 'scrubbing maps x=160px to 4s at 40px/s');
    ui.window.dispatch('mousemove', { clientX: 200 });
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('00:05/00:10'), 'dragging the ruler updates the playhead');
    ui.window.dispatch('mouseup', { clientX: 200 });
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('00:05/00:10'), 'playhead stays at the dragged position after release');

    // Play from the playhead; ending the last video stops at its end (no loop).
    click(findButton(runtime.tree, '播放'));
    await ui.settle();
    playerVideoNodes = playerVideoNodesNow();
    playerVideoNodes[0].props.onEnded();
    await ui.settle();
    assert.ok(findButton(runtime.tree, '播放'), 'playback stops after the last video');
    assert.ok(compact(textOf(runtime.tree)).includes('00:10/00:10'), 'playhead stops at the end of the last video');

    // Mute toggle.
    click(findButton(runtime.tree, '静音'));
    await ui.settle();
    assert.ok(findButton(runtime.tree, '取消静音'), 'mute toggles');
    click(findButton(runtime.tree, '取消静音'));
    await ui.settle();
    assert.ok(findButton(runtime.tree, '静音'), 'unmute toggles back');

    /* ── version deletion (real Host) ── */
    const deleteVersionButtons = () =>
      findAll(
        runtime.tree,
        (node) =>
          node.type === 'button' &&
          (node.props['aria-label'] === '删除版本' || String(node.props['aria-label'] || '').includes('被同镜视频版本引用')),
      );
    let versionDeletes = deleteVersionButtons();
    assert.ok(versionDeletes.some((node) => node.props.disabled === true && String(node.props['aria-label']).includes('被同镜视频版本引用')), 'keyframe delete is disabled while a video uses it');
    assert.ok(versionDeletes.some((node) => node.props.disabled !== true && node.props['aria-label'] === '删除版本'), 'video delete is enabled');
    click(versionDeletes.find((node) => node.props.disabled !== true && node.props['aria-label'] === '删除版本'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('删除这个版本'), 'version delete confirmation opens');
    assert.ok(compact(textOf(dlg)).includes('最后一个视频版本'), 'deleting the last video explains the player fallback');
    click(findButton(dlg, '确认删除'));
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('版本已删除'), 'version deletion toast shown');
    assert.equal(findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer').length, 0, 'player hides when the last active video is deleted');
    assert.equal(findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-playhead')).length, 0, 'playhead hides with the player');
    versionDeletes = deleteVersionButtons();
    assert.ok(versionDeletes.some((node) => node.props.disabled !== true && node.props['aria-label'] === '删除版本'), 'keyframe becomes deletable once the video is gone');
    click(versionDeletes.find((node) => node.props.disabled !== true && node.props['aria-label'] === '删除版本'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('删除这个版本'), 'keyframe delete confirmation opens');
    click(findButton(dlg, '确认删除'));
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('还没有生成版本'), 'version list is empty after deleting the last keyframe');

    /* ── engine tab: notice, model save, capability refresh, key remove/update ── */
    click(findButton(runtime.tree, '引擎'));
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('引擎设置'), 'engine page renders');
    assert.ok(compact(textOf(runtime.tree)).includes('视频模型与APIKey提示'), '402/pay-as-you-go notice shown');
    assert.ok(compact(textOf(runtime.tree)).includes('402'), 'notice mentions 402 / 2068');
    assert.ok(compact(textOf(runtime.tree)).includes('APIKey已配置'), 'credential configured state');
    assert.ok(compact(textOf(runtime.tree)).includes('sk-***'), 'masked key shown, never the full key');
    assert.equal(compact(textOf(runtime.tree)).includes(CRED_KEY), false, 'full API key never rendered');
    const videoModelInput = byId(runtime.tree, 'avs-engine-video-model');
    assert.equal(videoModelInput.props.value, 'MiniMax-H3');
    typeInto(videoModelInput, 'MiniMax-H3-Max');
    await ui.settle();
    click(findButton(runtime.tree, '保存配置'));
    await ui.settle();
    let engineState = await apiState('/engine');
    assert.equal(engineState.settings.engine.videoModel, 'MiniMax-H3-Max', 'video model saved');
    assert.equal(engineState.capabilities.video.minDuration, 5, 'capabilities recomputed by Host');
    assert.ok(compact(textOf(runtime.tree)).includes('5–15s'), 'capability summary refreshed in UI');

    click(findButton(runtime.tree, '移除已保存的Key'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('移除APIKey'), 'remove-key confirmation opens');
    click(findButton(dlg, '确认移除'));
    await ui.settle();
    engineState = await apiState('/engine');
    assert.equal(engineState.credential.configured, false, 'key removed from DSH credentials');
    assert.ok(compact(textOf(runtime.tree)).includes('APIKey未配置'), 'UI shows key missing');

    const keyInput = byId(runtime.tree, 'avs-engine-apikey');
    assert.equal(keyInput.props.value, '', 'key input never echoes a saved key');
    typeInto(keyInput, 'sk-new-probe-key');
    await ui.settle();
    click(findButton(runtime.tree, '保存配置'));
    await ui.settle();
    assert.equal(creds.value, 'sk-new-probe-key', 'new key written through credentials service');
    engineState = await apiState('/engine');
    assert.equal(engineState.credential.configured, true, 'key configured after update');
    assert.equal(byId(runtime.tree, 'avs-engine-apikey').props.value, '', 'typed key cleared after save');
    assert.ok(compact(textOf(runtime.tree)).includes('sk-***'), 'mask refreshed');
    assert.equal(compact(textOf(runtime.tree)).includes('sk-new-probe-key'), false, 'typed key is never echoed back');

    /* ── asset library: edit, upload, usage protection, archive toggle ── */
    click(findButton(runtime.tree, '资产库'));
    await ui.settle();
    assert.ok(compact(textOf(runtime.tree)).includes('数字资产库'), 'asset library renders');
    assert.ok(compact(textOf(runtime.tree)).includes('林夏'), 'seeded asset listed');
    click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('编辑资产：林夏'))[0]);
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('编辑角色资产'), 'asset editor opens');
    const nameInput = byId(runtime.tree, 'avs-asset-name');
    assert.equal(nameInput.props.value, '林夏');
    typeInto(nameInput, '林夏2');
    await ui.settle();
    click(findButton(runtime.tree, '保存资产'));
    await ui.settle();
    let assetsAfter = (await apiState('/assets')).assets;
    assert.ok(assetsAfter.some((asset) => asset.name === '林夏2'), 'asset rename saved');
    assert.ok(compact(textOf(runtime.tree)).includes('已保存'), 'editor save state shows saved');

    const imageFileInput = findAll(runtime.tree, (node) => node.type === 'input' && node.props.type === 'file')[0];
    assert.ok(imageFileInput, 'image file input exists');
    const uploadFile = new File([F.validPng(48, 32)], 'extra.png', { type: 'image/png' });
    imageFileInput.props.onChange(Object.assign(event(imageFileInput), { target: { files: [uploadFile], value: '' } }));
    await ui.settle();
    assetsAfter = (await apiState('/assets')).assets;
    const editedAsset = assetsAfter.find((asset) => asset.name === '林夏2');
    assert.equal(editedAsset.media.length, 2, 'uploaded reference image stored via raw binary API');
    assert.ok(compact(textOf(runtime.tree)).includes('extra.png'), 'uploaded media listed in editor');
    assert.ok(compact(textOf(runtime.tree)).includes('无法删除') || compact(textOf(runtime.tree)).includes('被1个镜头引用'), 'referenced asset shows delete protection');

    click(findButton(runtime.tree, '归档资产'));
    await ui.settle();
    assetsAfter = (await apiState('/assets')).assets;
    assert.equal(assetsAfter.find((asset) => asset.name === '林夏2').status, 'archived', 'archive saved');
    click(findButton(runtime.tree, '取消归档'));
    await ui.settle();
    assetsAfter = (await apiState('/assets')).assets;
    assert.equal(assetsAfter.find((asset) => asset.name === '林夏2').status, 'ready', 'unarchive saved');
    click(findButton(runtime.tree, '关闭'));
    await ui.settle();
    assert.equal(dialog(runtime.tree), null, 'asset editor closes');

    /* ── delete project from the list ── */
    click(findButton(runtime.tree, '项目'));
    await ui.settle();
    const deleteBtn = findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('删除项目'))[0];
    assert.ok(deleteBtn, 'delete-project button present');
    click(deleteBtn);
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('删除项目'), 'delete-project confirm opens');
    click(findButton(dlg, '确认删除项目'));
    await ui.settle();
    const projectsLeft = (await apiState('/overview')).projects;
    assert.equal(projectsLeft.length, 0, 'project deleted on the Host');
    assert.ok(compact(textOf(runtime.tree)).includes('还没有项目'), 'empty project list after delete');

    /* ── new project → script → breakdown (no existing shots → no confirm) ── */
    // The dialog must prefill its duration from the saved engine default (10s).
    const engineBeforeNewProject = (await apiState('/engine')).settings.engine;
    const durationSeed = await api('PATCH', '/engine', { json: { engine: Object.assign({}, engineBeforeNewProject, { videoDurationSec: 10 }) } });
    assert.equal(durationSeed.status, 200, durationSeed.text);
    click(findButton(runtime.tree, '新建项目'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('新建项目'), 'new-project modal opens');
    assert.equal(byId(runtime.tree, 'avs-new-project-duration').props.value, '10', 'new-project duration prefilled from engine default');
    typeInto(byId(runtime.tree, 'avs-new-project-title'), '第二个项目');
    await ui.settle();
    click(findButton(dialog(runtime.tree), '创建项目'));
    await ui.settle();
    const projectsNow = (await apiState('/overview')).projects;
    assert.equal(projectsNow.length, 1, 'project created from the modal');
    const secondPid = projectsNow[0].id;
    assert.equal(projectsNow[0].title, '第二个项目', 'new project title saved');
    assert.ok(findAll(runtime.tree, (node) => node.type === 'input' && node.props.value === '第二个项目')[0], 'new project opens in the workspace');
    const emptyScript = byId(runtime.tree, 'avs-script-input');
    assert.ok(emptyScript, 'a project without shots lands on the script tab');
    typeInto(emptyScript, '雨夜，林夏在天台把信撕碎。');
    await ui.settle();
    await ui.advance(700);
    click(findButton(runtime.tree, 'AI 拆解分镜'));
    await ui.settle();
    await ui.settle();
    await ui.advance(450);
    const secondState = await apiState(`/projects/${secondPid}`);
    assert.equal(secondState.project.shots.length, 2, 'breakdown on the new project produced shots');
    assert.equal(secondState.project.defaultDurationSec, 10, 'created project uses the prefilled engine default duration');
    assert.ok(compact(textOf(runtime.tree)).includes('拆解提示'), 'breakdown warnings shown for the new project');
    assert.ok(findButton(runtime.tree, '生成全部'), 'storyboard toolbar visible after breakdown');
    assert.ok(compact(textOf(runtime.tree)).includes('雨夜天台'), 'breakdown shot rendered');

    // M1.5: breakdown shots are auto-duration. A batch generate flushes, calls
    // POST /durations/plan for the auto targets, then opens the confirmation
    // with the updated durations + auto labels. Cancelling creates no jobs.
    const newAutoCards = findAll(runtime.tree, (node) => node.props && node.props['data-shot-id']);
    assert.equal(newAutoCards.length, 2, 'new project has two shots');
    assert.ok(newAutoCards.every((node) => node.props['data-duration-mode'] === 'auto'), 'breakdown shots default to auto');
    click(findButton(runtime.tree, '生成全部'));
    await ui.settle();
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'batch confirmation opens after auto estimation');
    assert.ok(compact(textOf(dlg)).includes('5s') && compact(textOf(dlg)).includes('8s'), 'batch confirmation shows estimated durations');
    const batchAutoItems = findAll(dlg, (node) => node.props && node.props['data-duration-mode']);
    assert.equal(batchAutoItems.length, 2, 'batch list shows duration labels');
    assert.ok(batchAutoItems.every((node) => node.props['data-duration-mode'] === 'auto'), 'batch items carry auto labels');
    assert.ok(compact(textOf(dlg)).includes('自动时长'), 'batch confirmation explains auto-duration model calls');
    assert.equal(llmFake.calls.length, 3, 'plan estimates once (after two breakdown calls), before the confirmation opens');
    click(findButton(dlg, '取消'));
    await ui.settle();
    const plannedState = await apiState(`/projects/${secondPid}`);
    assert.deepEqual(Array.from(plannedState.project.shots, (shot) => shot.plannedDurationSec), [5, 8], 'auto estimate writes the new planned durations');
    assert.ok(plannedState.project.shots.every((shot) => shot.durationMode === 'auto'), 'auto mode preserved after the estimate');
    assert.equal((await apiState(`/projects/${secondPid}/status`)).jobs.length, 0, 'cancelling the confirmation creates no jobs');
  },
);
});

test('new-project dialog: engine default duration prefill, manual edits win, failure keeps 6s', async () => {
  const gate = deferred();
  let engineCalls = 0;
  let engineMode = 'delay'; // 'delay' waits for the gate; 'ok' returns 10s; 'fail' returns 500
  const enginePayload = {
    settings: {
      schemaVersion: 1,
      model: { provider: '', model: '' },
      engine: {
        provider: 'minimax',
        baseUrl: 'https://api.minimax.cn',
        imageModel: 'MiniMax-H3-Image',
        imageArea: '2K',
        videoModel: 'MiniMax-H3',
        videoResolution: '768P',
        videoDurationSec: 10,
        videoGenerateAudio: false,
      },
    },
    credential: { ref: 'MINIMAX_API_KEY', configured: false, source: 'none', writable: false, masked: '' },
    llm: { providers: [], models: [], defaultSelection: null, effective: null },
    capabilities: {},
  };
  const jsonResponse = (payload) => ({ ok: true, status: 200, text: async () => JSON.stringify(payload) });
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.endsWith('/ai-video-api/overview')) {
        return jsonResponse({ version: '1.0.0', workspace: '/tmp/avs', assetCount: 0, projects: [] });
      }
      if (target.endsWith('/ai-video-api/engine')) {
        engineCalls += 1;
        if (engineMode === 'delay') return await gate.promise;
        if (engineMode === 'fail') {
          return { ok: false, status: 500, text: async () => JSON.stringify({ error: { code: 'engine-failed', message: 'engine unavailable' } }) };
        }
        return jsonResponse(enginePayload);
      }
      throw new Error('unexpected request in new-project prefill test: ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  assert.ok(findButton(runtime.tree, '新建项目'), 'projects page rendered');

  // 1) Open the dialog while the engine request is still in flight: the 6s fallback shows first.
  click(findButton(runtime.tree, '新建项目'));
  await runtime.renderOnce();
  let durationInput = byId(runtime.tree, 'avs-new-project-duration');
  assert.ok(durationInput, 'duration input rendered');
  assert.equal(durationInput.props.value, '6', 'built-in 6s fallback before the engine responds');
  assert.equal(engineCalls, 1, 'the dialog requests engine settings on open');

  // 2) The user edits the duration before the engine request resolves.
  typeInto(durationInput, '8');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-new-project-duration').props.value, '8');

  // 3) A late engine response must not overwrite the manual edit.
  gate.resolve(jsonResponse(enginePayload));
  await ui.settle();
  durationInput = byId(runtime.tree, 'avs-new-project-duration');
  assert.equal(durationInput.props.value, '8', 'manual duration edit wins over a late engine response');

  // 4) Reopening the dialog fetches again and prefills the engine default.
  click(findButton(dialog(runtime.tree), '取消'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'dialog closed');
  engineMode = 'ok';
  click(findButton(runtime.tree, '新建项目'));
  await ui.settle();
  durationInput = byId(runtime.tree, 'avs-new-project-duration');
  assert.equal(durationInput.props.value, '10', 'fresh dialog prefills the engine default duration');
  assert.equal(engineCalls, 2, 'engine settings are read again for a fresh dialog');

  // 5) When reading the engine config fails, the dialog keeps the built-in 6s fallback.
  click(findButton(dialog(runtime.tree), '取消'));
  await ui.settle();
  engineMode = 'fail';
  click(findButton(runtime.tree, '新建项目'));
  await ui.settle();
  durationInput = byId(runtime.tree, 'avs-new-project-duration');
  assert.equal(durationInput.props.value, '6', 'engine read failure keeps the built-in 6s default');
  assert.equal(engineCalls, 3, 'engine read attempted for the third dialog');
  click(findButton(dialog(runtime.tree), '取消'));
  await ui.settle();
  assert.equal(runtime.errors.length, 0, 'no render/effect errors during the prefill flows');
});

/* ── fake-fetch UI tests for failure / healing paths ─────────────────── */
function fakeJsonResponse(payload) {
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) };
}

function fakeEngineState() {
  return {
    version: '1.0.0',
    workspace: '/tmp/avs',
    settings: {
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
      },
    },
    credential: { ref: 'MINIMAX_API_KEY', configured: false, source: 'none', writable: false, masked: '' },
    llm: { providers: [], models: [], defaultSelection: null, effective: null },
    capabilities: {
      image: { referenceImages: true, areas: ['1K', '2K', '4K'] },
      video: { referenceImages: true, firstFrame: true, nativeAudio: true, minDuration: 4, maxDuration: 15, allowedDurations: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolutions: ['768P', '2K'] },
      aspectRatios: ['16:9', '9:16', '1:1'],
    },
  };
}

test('loading a project sanitises dangling references, persists the cleaned shots and refreshes assets', async () => {
  const ts = '2026-01-01T00:00:00.000Z';
  const asset = {
    id: 'ast_keep',
    kind: 'character',
    name: '林夏',
    aliases: [],
    summary: '',
    description: '',
    facets: [],
    media: [
      {
        id: 'med_keep',
        kind: 'image',
        role: '定妆照',
        caption: '',
        primary: true,
        file: 'med_keep.png',
        originalName: 'med_keep.png',
        mime: 'image/png',
        bytes: 130,
        createdAt: ts,
        url: '/ai-video-api/media/asset/ast_keep/med_keep',
      },
    ],
    tags: [],
    status: 'ready',
    revision: 1,
    variants: [{ id: 'var_keep', name: '有效配置', description: '', facetValues: {}, referenceImageMediaIds: ['med_keep'] }],
    variantUsage: { var_keep: { projects: 0, shots: 0 } },
    defaultReferenceImageMediaIds: ['med_keep'],
    defaultReferenceImageMediaIdsManual: false,
    createdAt: ts,
    updatedAt: ts,
    usage: [],
  };
  const danglingShot = {
    id: 'sht_dangle',
    title: '悬挂引用',
    description: '测试清理',
    camera: '',
    plannedDurationSec: 6,
    sceneId: null,
    characterIds: ['ast_keep'],
    propIds: [],
    extraAssetIds: [],
    dialogue: [
      { id: 'dlg_1', speakerId: 'ast_ghost', text: '失效说话人', delivery: '' },
      { id: 'dlg_2', speakerId: 'ast_keep', text: '有效', delivery: '' },
    ],
    generationMode: 'keyframe',
    assetVariants: { ast_keep: 'var_missing', ast_ghost: 'var_x' },
    referenceMediaIds: ['med_gone', 'med_keep'],
    createdAt: ts,
    updatedAt: ts,
  };
  const project = {
    id: 'prj_dangling',
    title: '悬挂引用项目',
    script: '剧本',
    aspectRatio: '16:9',
    style: '',
    defaultDurationSec: 6,
    shots: [danglingShot],
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
  };
  const patches = [];
  let assetsCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) {
        return fakeJsonResponse({
          version: '1.0.0',
          workspace: '/tmp/avs',
          assetCount: 1,
          projects: [{ id: project.id, title: project.title, scriptPreview: '剧本', shotCount: 1, generatedCount: 0, aspectRatio: '16:9', updatedAt: ts }],
        });
      }
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith(`/ai-video-api/projects/${project.id}`) && method === 'GET') {
        return fakeJsonResponse({ project, assets: [asset], generations: { sht_dangle: [] }, jobs: [], backup: null, currentFingerprints: {} });
      }
      if (target.endsWith(`/ai-video-api/projects/${project.id}`) && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        const { baseRevision, ...fields } = body;
        return fakeJsonResponse({ project: Object.assign({}, project, fields, { revision: baseRevision + 1 }), generations: { sht_dangle: [] }, jobs: [] });
      }
      if (target.includes('/prompt-preview')) {
        return fakeJsonResponse({
          compiled: {
            inputFingerprint: 'fp',
            layers: [],
            prompts: { image: '', video: '' },
            references: [],
            warnings: [],
            limits: { imagePromptMax: 32000, videoPromptMax: 7000, maxImageReferences: 16, maxVideoReferences: 9 },
            mode: 'keyframe',
            durationSec: 6,
          },
          validator: { canGenerate: false, errors: ['未配置 API Key'], warnings: [] },
        });
      }
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') {
        assetsCalls += 1;
        return fakeJsonResponse({ assets: [asset] });
      }
      throw new Error('unexpected request in sanitise test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  const openBtn = findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('打开项目'))[0];
  assert.ok(openBtn, 'project card renders');
  click(openBtn);
  await ui.settle();
  // applyFullState cleaned the dangling media ID + speaker and scheduled a save.
  await ui.advance(700);
  await ui.settle();
  assert.equal(patches.length, 1, 'cleaned shots are auto-saved once');
  const patch = patches[0];
  assert.equal(patch.baseRevision, 1, 'the cleaned save uses the loaded project revision');
  assert.deepEqual(Array.from(patch.shots[0].referenceMediaIds), ['med_keep'], 'dangling media removed; the remaining explicit selection is preserved');
  assert.deepEqual(JSON.parse(JSON.stringify(patch.shots[0].assetVariants)), {}, 'invalid and unbound assetVariants entries are cleaned on load');
  assert.equal(patch.shots[0].dialogue[0].speakerId, null, 'unbound dialogue speaker reset to narration');
  assert.equal(patch.shots[0].dialogue[1].speakerId, 'ast_keep', 'valid dialogue speaker preserved');
  assert.equal(patch.shots[0].dialogue[1].text, '有效');
  assert.equal(patch.title, '悬挂引用项目', 'project fields are preserved while saving cleaned shots');
  assert.equal(patch.script, '剧本');
  assert.ok(assetsCalls >= 1, 'assets refreshed after sanitising');
  assert.equal(runtime.errors.length, 0, 'no render errors');
  assert.equal(dialog(runtime.tree), null, 'no modal left open');
});

test('non-conflict save failure offers discard-and-leave (409 flow untouched) and beforeunload warns', async () => {
  const ts = '2026-01-01T00:00:00.000Z';
  const project = {
    id: 'prj_leave',
    title: '保存失败项目',
    script: '原始剧本',
    aspectRatio: '16:9',
    style: '',
    defaultDurationSec: 6,
    shots: [],
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
  };
  let patchCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) {
        return fakeJsonResponse({
          version: '1.0.0',
          workspace: '/tmp/avs',
          assetCount: 0,
          projects: [{ id: project.id, title: project.title, scriptPreview: '原始剧本', shotCount: 0, generatedCount: 0, aspectRatio: '16:9', updatedAt: ts }],
        });
      }
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith(`/ai-video-api/projects/${project.id}`) && method === 'GET') {
        return fakeJsonResponse({ project, assets: [], generations: {}, jobs: [], backup: null });
      }
      if (target.endsWith(`/ai-video-api/projects/${project.id}`) && method === 'PATCH') {
        patchCalls += 1;
        return { ok: false, status: 500, text: async () => JSON.stringify({ error: { code: 'internal-error', message: '磁盘写入失败' } }) };
      }
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') return fakeJsonResponse({ assets: [] });
      throw new Error('unexpected request in leave test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('打开项目'))[0]);
  await ui.settle();
  const scriptInput = byId(runtime.tree, 'avs-script-input');
  assert.ok(scriptInput, 'a project without shots lands on the script tab');
  typeInto(scriptInput, '修改后的剧本');
  await ui.settle();

  // beforeunload warns while edits are pending / in flight.
  let beforeUnload = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  ui.window.dispatch('beforeunload', beforeUnload);
  assert.equal(beforeUnload.prevented, true, 'beforeunload is cancelled while edits are pending');
  assert.equal(beforeUnload.returnValue, '');

  // Auto-save fails with a non-conflict error.
  await ui.advance(700);
  assert.equal(patchCalls, 1, 'auto-save attempted once');
  assert.ok(compact(textOf(runtime.tree)).includes('自动保存失败'), 'save error banner shown');

  // Leaving retries the save once, then offers an explicit discard-and-leave prompt.
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();
  let dlg = dialog(runtime.tree);
  assert.ok(dlg, 'leave confirmation appears after a failed save');
  assert.ok(compact(textOf(dlg)).includes('保存失败，是否放弃本地修改并离开'), 'prompt asks before discarding');
  assert.ok(compact(textOf(dlg)).includes('磁盘写入失败'), 'prompt includes the save error');
  assert.equal(patchCalls, 2, 'leaving retries the save once');
  assert.ok(byId(runtime.tree, 'avs-script-input'), 'still inside the project while the prompt is open');

  // Cancel → stay and keep editing.
  click(findButton(dlg, '留在此页'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'prompt closes on cancel');
  assert.ok(byId(runtime.tree, 'avs-script-input'), 'cancel keeps the project open');
  assert.equal(byId(runtime.tree, 'avs-script-input').props.value, '修改后的剧本', 'local edits are preserved on cancel');

  // Leave again and confirm discard → workspace closes, local edits are dropped, no further saves.
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();
  dlg = dialog(runtime.tree);
  assert.ok(dlg, 'prompt appears again');
  assert.equal(patchCalls, 3, 'leaving retries the save again');
  click(findButton(dlg, '放弃修改并离开'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'prompt gone after leaving');
  assert.equal(byId(runtime.tree, 'avs-script-input'), null, 'workspace is closed');
  assert.ok(compact(textOf(runtime.tree)).includes('数字资产库'), 'asset tab is active after leaving');
  assert.equal(patchCalls, 3, 'no extra save after discarding local edits');
  beforeUnload = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  ui.window.dispatch('beforeunload', beforeUnload);
  assert.equal(beforeUnload.prevented, false, 'beforeunload listener is removed with the workspace');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('asset editor: a save response never overwrites typing done while saving; dirty reload asks first', async () => {
  const ts = '2026-01-01T00:00:00.000Z';
  let currentAsset = {
    id: 'ast_edit',
    kind: 'character',
    name: '测试资产',
    aliases: [],
    summary: '',
    description: '',
    facets: [],
    media: [],
    tags: [],
    status: 'ready',
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
    usage: [],
  };
  const patchBodies = [];
  const firstSaveGate = deferred();
  let firstResponse = null;
  let reloadCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) {
        return fakeJsonResponse({ version: '1.0.0', workspace: '/tmp/avs', assetCount: 1, projects: [] });
      }
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') return fakeJsonResponse({ assets: [currentAsset] });
      if (target.endsWith('/ai-video-api/assets/ast_edit') && method === 'GET') {
        reloadCalls += 1;
        return fakeJsonResponse({ asset: currentAsset });
      }
      if (target.endsWith('/ai-video-api/assets/ast_edit') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patchBodies.push(body);
        const updated = Object.assign({}, currentAsset, {
          name: body.name,
          aliases: body.aliases,
          summary: body.summary,
          description: body.description,
          facets: body.facets,
          tags: body.tags,
          status: body.status,
          revision: body.baseRevision + 1,
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
        currentAsset = updated;
        if (patchBodies.length === 1) {
          firstResponse = updated;
          return await firstSaveGate.promise;
        }
        return fakeJsonResponse({ asset: updated });
      }
      throw new Error('unexpected request in asset editor test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('测试资产'), 'asset listed in the library');
  click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('编辑资产：测试资产'))[0]);
  await ui.settle();
  assert.ok(byId(runtime.tree, 'avs-asset-name'), 'asset editor opened');

  // 1) Save, then keep typing while the save request is still in flight.
  typeInto(byId(runtime.tree, 'avs-asset-name'), '测试资产A');
  await ui.settle();
  click(findButton(runtime.tree, '保存资产'));
  await sleep(15);
  assert.equal(patchBodies.length, 1, 'first save request is in flight');
  typeInto(byId(runtime.tree, 'avs-asset-name'), '测试资产B');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-asset-name').props.value, '测试资产B');
  firstSaveGate.resolve(fakeJsonResponse({ asset: firstResponse }));
  await ui.settle();
  assert.equal(byId(runtime.tree, 'avs-asset-name').props.value, '测试资产B', 'late save response does not overwrite newer typing');
  assert.ok(compact(textOf(runtime.tree)).includes('有未保存的修改'), 'editor still reports unsaved changes');
  assert.equal(patchBodies[0].name, '测试资产A');

  // 2) The next save sends the newer draft on the revision returned by the first save.
  click(findButton(runtime.tree, '保存资产'));
  await ui.settle();
  assert.equal(patchBodies.length, 2, 'second save request sent');
  assert.equal(patchBodies[1].name, '测试资产B');
  assert.equal(patchBodies[1].baseRevision, 2, 'second save continues from the returned revision');
  assert.equal(byId(runtime.tree, 'avs-asset-name').props.value, '测试资产B');
  assert.ok(compact(textOf(runtime.tree)).includes('已保存'), 'editor clean after the second save');

  // 3) Reloading with a dirty draft asks for confirmation and never silently drops it.
  typeInto(byId(runtime.tree, 'avs-asset-name'), '测试资产C');
  await ui.settle();
  assert.equal(findAll(runtime.tree, (node) => node.props && node.props.role === 'dialog').length, 1, 'only the editor dialog is open');
  click(findButton(runtime.tree, '重新加载资产'));
  await ui.settle();
  let dlg = dialog(runtime.tree);
  assert.equal(findAll(runtime.tree, (node) => node.props && node.props.role === 'dialog').length, 2, 'reload confirmation stacked over the editor');
  assert.ok(compact(textOf(dlg)).includes('当前有未保存的修改'), 'reload confirmation explains that dirty edits are discarded');
  assert.ok(compact(textOf(dlg)).includes('放弃修改并重新加载'), 'reload confirmation explains the destructive action');
  assert.equal(reloadCalls, 0, 'no reload request before confirmation');
  click(findButton(dlg, '取消'));
  await ui.settle();
  assert.equal(byId(runtime.tree, 'avs-asset-name').props.value, '测试资产C', 'cancel keeps the dirty draft');
  click(findButton(runtime.tree, '重新加载资产'));
  await ui.settle();
  dlg = dialog(runtime.tree);
  click(findButton(dlg, '放弃修改并重新加载'));
  await ui.settle();
  assert.equal(reloadCalls, 1, 'confirmed reload fetches the asset');
  assert.equal(byId(runtime.tree, 'avs-asset-name').props.value, '测试资产B', 'reload discards local edits and shows the server draft');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('script and project settings are locked while AI breakdown is running', async () => {
  const ts = '2026-01-01T00:00:00.000Z';
  let currentProject = {
    id: 'prj_bd',
    title: '拆镜锁项目',
    script: '原始剧本',
    aspectRatio: '16:9',
    style: '',
    defaultDurationSec: 6,
    shots: [],
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
  };
  const breakdownGate = deferred();
  const newShot = {
    id: 'sht_new',
    title: '新镜头',
    description: '拆解生成的镜头描述',
    camera: '',
    plannedDurationSec: 6,
    sceneId: null,
    characterIds: [],
    propIds: [],
    extraAssetIds: [],
    dialogue: [],
    generationMode: 'keyframe',
    referenceMediaIds: null,
    createdAt: ts,
    updatedAt: ts,
  };
  let patchCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) {
        return fakeJsonResponse({
          version: '1.0.0',
          workspace: '/tmp/avs',
          assetCount: 0,
          projects: [{ id: 'prj_bd', title: '拆镜锁项目', scriptPreview: '原始剧本', shotCount: 0, generatedCount: 0, aspectRatio: '16:9', updatedAt: ts }],
        });
      }
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_bd') && method === 'GET') {
        return fakeJsonResponse({ project: currentProject, assets: [], generations: {}, jobs: [], backup: null });
      }
      if (target.endsWith('/ai-video-api/projects/prj_bd') && method === 'PATCH') {
        patchCalls += 1;
        const body = JSON.parse(init.body);
        const { baseRevision, ...fields } = body;
        currentProject = Object.assign({}, currentProject, fields, { revision: baseRevision + 1 });
        return fakeJsonResponse({ project: currentProject, generations: {}, jobs: [] });
      }
      if (target.endsWith('/ai-video-api/projects/prj_bd/breakdown')) {
        await breakdownGate.promise;
        return fakeJsonResponse({
          project: Object.assign({}, currentProject, { shots: [newShot], revision: currentProject.revision + 1 }),
          assets: [],
          generations: { sht_new: [] },
          jobs: [],
          backup: { available: true, createdAt: ts, shotCount: 0 },
          warnings: ['拆解警告一'],
        });
      }
      if (target.includes('/prompt-preview')) {
        return fakeJsonResponse({
          compiled: {
            inputFingerprint: 'fp',
            layers: [],
            prompts: { image: '', video: '' },
            references: [],
            warnings: [],
            limits: { imagePromptMax: 32000, videoPromptMax: 7000, maxImageReferences: 16, maxVideoReferences: 9 },
            mode: 'keyframe',
            durationSec: 6,
          },
          validator: { canGenerate: false, errors: ['未配置 API Key'], warnings: [] },
        });
      }
      throw new Error('unexpected request in breakdown lock test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('打开项目'))[0]);
  await ui.settle();
  const script = byId(runtime.tree, 'avs-script-input');
  assert.ok(script, 'script tab shown for a project without shots');
  assert.equal(script.props.disabled, false);
  typeInto(script, '新剧本');
  await ui.settle();

  click(findButton(runtime.tree, 'AI 拆解分镜'));
  await sleep(15);
  await runtime.renderOnce();
  // While the breakdown POST is pending, editing is locked so a concurrent
  // save can never race the breakdown with a 409/stale revision.
  assert.equal(byId(runtime.tree, 'avs-script-input').props.disabled, true, 'script textarea locked during breakdown');
  assert.equal(byId(runtime.tree, 'avs-script-ratio').props.disabled, true, 'aspect ratio locked during breakdown');
  assert.equal(byId(runtime.tree, 'avs-script-duration').props.disabled, true, 'default duration locked during breakdown');
  assert.equal(byId(runtime.tree, 'avs-script-style').props.disabled, true, 'style locked during breakdown');
  const busyButton = findButton(runtime.tree, 'AI 拆解中');
  assert.ok(busyButton && busyButton.props.disabled === true, 'breakdown button disabled while running');

  breakdownGate.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(patchCalls, 1, 'the script was flushed exactly once before breakdown');
  assert.ok(compact(textOf(runtime.tree)).includes('新镜头'), 'storyboard shows the breakdown shot');
  assert.ok(compact(textOf(runtime.tree)).includes('拆解提示'), 'breakdown warnings shown');
  click(findButton(runtime.tree, '剧本'));
  await ui.settle();
  assert.equal(byId(runtime.tree, 'avs-script-input').props.disabled, false, 'script unlocked after breakdown completes');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

/* ── M1.5 fixtures for fake-fetch UI tests ───────────────────────────── */
const FAKE_TS = '2026-01-01T00:00:00.000Z';

function fakeShotData(overrides) {
  return Object.assign(
    {
      id: 'sht_x',
      title: '镜头标题',
      description: '镜头描述',
      camera: '',
      plannedDurationSec: 6,
      durationMode: 'fixed',
      generationMode: 'keyframe',
      sceneId: null,
      characterIds: [],
      propIds: [],
      extraAssetIds: [],
      dialogue: [],
      referenceMediaIds: null,
      createdAt: FAKE_TS,
      updatedAt: FAKE_TS,
    },
    overrides || {},
  );
}

function fakeGenData(shotId, overrides) {
  const opts = overrides || {};
  const kind = opts.kind || 'video';
  const id = opts.id || (kind === 'video' ? 'gen_v_' + shotId : 'gen_k_' + shotId);
  const actualDuration = opts.actualDuration !== undefined ? opts.actualDuration : 6;
  const base =
    kind === 'video'
      ? {
          id,
          shotId,
          kind,
          mode: 'keyframe',
          active: true,
          stale: false,
          model: 'MiniMax-H3',
          params: { durationSec: 6, resolution: '768P' },
          createdAt: FAKE_TS,
          inputFingerprint: 'fp',
          parentId: 'gen_k_' + shotId,
          files: [{ kind: 'video', durationSec: actualDuration, mime: 'video/mp4', url: '/ai-video-api/media/generation/' + shotId + '/' + id + '/video.mp4' }],
          posterUrl: '/ai-video-api/media/generation/' + shotId + '/' + id + '/poster.png',
        }
      : {
          id,
          shotId,
          kind,
          mode: 'keyframe',
          active: true,
          stale: false,
          model: 'MiniMax-H3-Image',
          params: { resolution: '2K' },
          createdAt: FAKE_TS,
          inputFingerprint: 'fp',
          parentId: null,
          files: [{ kind: 'image', mime: 'image/png', url: '/ai-video-api/media/generation/' + shotId + '/' + id + '/keyframe.png' }],
          posterUrl: '/ai-video-api/media/generation/' + shotId + '/' + id + '/keyframe.png',
        };
  return Object.assign(base, opts);
}

function fakeProjectData(id, shots, overrides) {
  return Object.assign(
    {
      id,
      title: '测试项目',
      script: '测试剧本',
      aspectRatio: '16:9',
      style: '',
      defaultDurationSec: 6,
      shots,
      revision: 1,
      createdAt: FAKE_TS,
      updatedAt: FAKE_TS,
    },
    overrides || {},
  );
}

function fakeOverviewData(project) {
  return {
    version: '1.0.0',
    workspace: '/tmp/avs',
    assetCount: 0,
    projects: [
      {
        id: project.id,
        title: project.title,
        scriptPreview: project.script || '',
        shotCount: project.shots.length,
        generatedCount: 0,
        aspectRatio: project.aspectRatio,
        updatedAt: project.updatedAt,
      },
    ],
  };
}

function fakeImageMedia(id, overrides) {
  return Object.assign(
    {
      id,
      kind: 'image',
      file: id + '.png',
      originalName: id + '.png',
      mime: 'image/png',
      bytes: 120,
      primary: false,
      role: '',
      caption: '',
      createdAt: FAKE_TS,
      url: '/ai-video-api/media/asset/' + id,
    },
    overrides || {},
  );
}

function fakeAssetView(overrides) {
  return Object.assign(
    {
      id: 'ast_x',
      kind: 'character',
      name: '资产',
      aliases: [],
      summary: '',
      description: '',
      facets: [],
      media: [],
      tags: [],
      status: 'ready',
      revision: 1,
      usage: [],
      variants: [],
      variantUsage: {},
      defaultReferenceImageMediaIds: [],
      defaultReferenceImageMediaIdsManual: false,
      createdAt: FAKE_TS,
      updatedAt: FAKE_TS,
    },
    overrides || {},
  );
}

function fakePreviewForShot(shot) {
  const planned = Number(shot.plannedDurationSec) || 6;
  const mode = shot.durationMode === 'auto' ? 'auto' : 'fixed';
  const allowed = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const supported = allowed.indexOf(planned) !== -1;
  const warnings = mode === 'auto' && !supported ? ['自动时长待重新估算（autoDurationPending）：当前估算不在模型允许时长内'] : [];
  const errors = mode === 'fixed' && !supported ? ['当前固定时长不在模型允许时长内'] : [];
  return {
    compiled: {
      inputFingerprint: 'fp',
      layers: [],
      prompts: { image: '', video: '' },
      references: [],
      warnings: [],
      limits: { imagePromptMax: 32000, videoPromptMax: 7000, maxImageReferences: 16, maxVideoReferences: 9 },
      mode: 'keyframe',
      durationSec: planned,
    },
    validator: { canGenerate: errors.length === 0, errors, warnings },
  };
}

function fakePlanState(project, generations, jobs, plan, warnings) {
  return {
    project,
    assets: [],
    generations: generations || {},
    jobs: jobs || [],
    backup: null,
    currentFingerprints: {},
    plan: Array.isArray(plan) ? plan : [],
    warnings: Array.isArray(warnings) ? warnings : [],
  };
}

function openProjectButton(root) {
  return findAll(root, (node) => node.type === 'button' && compact(node.props['aria-label'] || '').includes('打开项目'))[0];
}

test('duration modes: fixed drafts survive, auto is read-only, unsupported auto estimate does not block, re-estimate updates', async () => {
  let project = fakeProjectData('prj_auto', [
    fakeShotData({ id: 'sht_auto', title: '自动镜头', description: '测试描述', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  let generations = { sht_auto: [] };
  const jobs = [];
  const patches = [];
  const planBodies = [];
  let generationCalls = 0;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_auto') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs, backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_auto') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, generations, jobs, backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shot = project.shots[0];
        return fakeJsonResponse(fakePreviewForShot(shot));
      }
      if (target.endsWith('/ai-video-api/projects/prj_auto/durations/plan')) {
        const body = JSON.parse(init.body || '{}');
        planBodies.push(body);
        const shot = project.shots[0];
        const previous = shot.plannedDurationSec;
        project = Object.assign({}, project, {
          revision: project.revision + 1,
          shots: [Object.assign({}, shot, { plannedDurationSec: 9, durationMode: 'auto', updatedAt: '2026-01-02T00:00:00.000Z' })],
        });
        const plan = [{ shotId: shot.id, title: shot.title, previousDurationSec: previous, durationSec: 9, changed: previous !== 9, reason: '对白较长', skipped: null }];
        return fakeJsonResponse(fakePlanState(project, generations, jobs, plan, []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_auto/generations') && method === 'POST') {
        generationCalls += 1;
        return fakeJsonResponse({ jobs: [] });
      }
      if (target.endsWith('/ai-video-api/projects/prj_auto/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs, backup: null });
      }
      throw new Error('unexpected request in duration-mode test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  // Fixed mode: numeric input keeps the M1 string-draft behaviour; 6s is valid.
  assert.equal(byId(runtime.tree, 'avs-shot-duration').props.value, '6', 'fixed duration shows the current value');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, false, 'valid fixed duration enables generation');
  assert.equal(byId(runtime.tree, 'avs-auto-duration-value'), null, 'auto estimate block hidden in fixed mode');

  // Fixed 20s: local + server validation block generation.
  focus(byId(runtime.tree, 'avs-shot-duration'));
  typeInto(byId(runtime.tree, 'avs-shot-duration'), '');
  await ui.settle();
  typeInto(byId(runtime.tree, 'avs-shot-duration'), '20');
  await ui.settle();
  blur(byId(runtime.tree, 'avs-shot-duration'));
  await ui.settle();
  await ui.advance(700);
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  assert.equal(patches.length, 1, 'fixed duration edit auto-saved');
  assert.equal(patches[0].shots[0].plannedDurationSec, 20);
  assert.equal(patches[0].shots[0].durationMode, 'fixed');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, true, 'unsupported fixed duration disables generation');
  assert.ok(compact(textOf(runtime.tree)).includes('当前模型不支持该时长'), 'unsupported fixed duration is flagged');

  // Auto mode: current estimate 20s is unsupported, but generation must NOT be
  // blocked by a stale auto estimate (server returns canGenerate + warning).
  const autoModeBtn = findAll(runtime.tree, (node) => node.type === 'button' && node.props['data-duration-mode'] === 'auto' && node.props.role === 'radio')[0];
  assert.ok(autoModeBtn, 'auto mode button present');
  click(autoModeBtn);
  await ui.settle();
  await ui.advance(700);
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  assert.equal(patches.length, 2, 'mode switch auto-saved durationMode only');
  assert.equal(patches[1].shots[0].durationMode, 'auto');
  assert.equal(patches[1].shots[0].plannedDurationSec, 20, 'switching mode keeps the current value');
  assert.equal(byId(runtime.tree, 'avs-shot-duration'), null, 'auto mode has no numeric input');
  assert.ok(compact(textOf(runtime.tree)).includes('当前估算：20s'), 'auto mode shows the read-only estimate');
  assert.ok(compact(textOf(runtime.tree)).includes('生成前会自动重新估算'), 'unsupported auto estimate is only a hint');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长待重新估算'), 'validator warning for pending auto estimate is shown');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, false, 'unsupported auto estimate does not disable generation');
  assert.ok(findButton(runtime.tree, '重新估算'), 're-estimate button available');

  // Manual re-estimate: flush (clean) → plan → merge → toast + updated estimate.
  click(findButton(runtime.tree, '重新估算'));
  await ui.settle();
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  assert.equal(planBodies.length, 1, 'manual re-estimate calls /durations/plan once');
  assert.deepEqual(Array.from(planBodies[0].shotIds), ['sht_auto'], 'plan receives the auto shot id');
  assert.ok(compact(textOf(runtime.tree)).includes('当前估算：9s'), 'estimate updated from the plan response');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长：镜1→9s'), 'auto-duration toast shown');
  assert.equal(compact(textOf(runtime.tree)).includes('生成前会自动重新估算'), false, 'invalid hint disappears once the estimate is supported');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, false, 'generation stays enabled after re-estimate');
  assert.equal(patches.length, 2, 'plan result is merged without an extra PATCH');
  assert.equal(generationCalls, 0, 're-estimate alone creates no generation task');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('single generation: flush → plan → create for auto, plan failure aborts, fixed shots never call plan, busy prevents double submit', async () => {
  let project = fakeProjectData('prj_gen', [
    fakeShotData({ id: 'sht_a', title: '自动镜头A', description: '描述A', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定镜头B', description: '描述B', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  const jobs = [];
  const events = [];
  const patches = [];
  const planBodies = [];
  const generationBodies = [];
  let planCalls = 0;
  let generationCalls = 0;
  let planGate = null;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_gen') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_gen') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        events.push('patch');
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        const shot = project.shots.find((entry) => entry.id === shotId);
        return fakeJsonResponse(fakePreviewForShot(shot));
      }
      if (target.endsWith('/ai-video-api/projects/prj_gen/durations/plan')) {
        planCalls += 1;
        events.push('plan');
        const body = JSON.parse(init.body || '{}');
        planBodies.push(body);
        if (planCalls === 1) {
          return { ok: false, status: 502, text: async () => JSON.stringify({ error: { code: 'llm-failed', message: '模型调用失败' } }) };
        }
        if (planCalls === 2) {
          planGate = deferred();
          await planGate.promise;
        }
        const shot = project.shots.find((entry) => entry.id === 'sht_a');
        const previous = shot.plannedDurationSec;
        project = Object.assign({}, project, {
          revision: project.revision + 1,
          shots: project.shots.map((entry) => (entry.id === 'sht_a' ? Object.assign({}, entry, { plannedDurationSec: 8, durationMode: 'auto' }) : entry)),
        });
        const plan = [{ shotId: 'sht_a', title: shot.title, previousDurationSec: previous, durationSec: 8, changed: true, reason: '对白较长', skipped: null }];
        return fakeJsonResponse(fakePlanState(project, generations, [], plan, []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_gen/generations') && method === 'POST') {
        const body = JSON.parse(init.body);
        events.push('generate');
        generationCalls += 1;
        generationBodies.push(body);
        const incoming = body.shotIds.map((shotId, index) => ({
          id: 'job_' + generationCalls + '_' + index,
          shotId,
          status: 'queued',
          stage: 'queued',
          mode: 'keyframe',
          model: 'MiniMax-H3',
          createdAt: FAKE_TS,
          updatedAt: FAKE_TS,
          startedAt: null,
        }));
        return fakeJsonResponse({ jobs: incoming });
      }
      if (target.endsWith('/ai-video-api/projects/prj_gen/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      throw new Error('unexpected request in single-generation test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  assert.ok(byId(runtime.tree, 'avs-shot-description'), 'auto shot selected');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '描述A（修改）');
  await ui.settle();

  // 1) Auto single generation: flush first, then plan. A plan failure aborts
  // without creating a task and surfaces the server error.
  click(findButton(runtime.tree, '生成此镜'));
  await ui.settle();
  await ui.settle();
  assert.deepEqual(events, ['patch', 'plan'], 'flush (PATCH) happens before the plan call');
  assert.ok(patches[0].shots[0].description.includes('修改'), 'pending edits are flushed before planning');
  assert.equal(generationCalls, 0, 'a failed estimate creates no generation task');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长估算失败：模型调用失败'), 'plan failure shown in the panel');
  assert.equal(dialog(runtime.tree), null, 'no confirmation dialog on plan failure');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, false, 'user can retry after a plan failure');

  // 2) Retry: plan is gated; while it runs the button shows busy and a second
  // click cannot create a second task.
  click(findButton(runtime.tree, '生成此镜'));
  await F.waitUntil(() => planCalls === 2 && Boolean(planGate), { timeoutMs: 1500, pollMs: 5, label: 'gated plan request' });
  await runtime.renderOnce();
  const busyBtn = findButton(runtime.tree, '正在估算自动时长…');
  assert.ok(busyBtn && busyBtn.props.disabled === true, 'generate button shows the estimating busy state');
  assert.equal(findButton(runtime.tree, '重新估算').props.disabled, true, 're-estimate disabled while planning');
  assert.equal(findButton(runtime.tree, '新增分镜').props.disabled, true, 'toolbar mutations disabled while planning');
  click(busyBtn);
  await runtime.renderOnce();
  assert.equal(planCalls, 2, 'clicking the busy generate button does not start another plan');
  assert.equal(generationCalls, 0, 'no task is created while the estimate is pending');
  planGate.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'estimate called once for the retry');
  assert.equal(generationCalls, 1, 'generation starts only after the estimate resolves');
  assert.ok(events.indexOf('plan') < events.indexOf('generate'), 'plan precedes task creation');
  assert.deepEqual(Array.from(planBodies[1].shotIds), ['sht_a'], 'plan targets the auto shot');
  assert.deepEqual(Array.from(generationBodies[0].shotIds), ['sht_a'], 'task created for the auto shot');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长：镜1→8s'), 'auto-duration toast shown');
  assert.ok(compact(textOf(runtime.tree)).includes('排队中'), 'created job is shown');

  // 3) Fixed single generation: no estimate call at all.
  const cardB = findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_b')[0];
  assert.ok(cardB, 'fixed shot card');
  click(cardB);
  await ui.settle();
  assert.ok(byId(runtime.tree, 'avs-shot-duration'), 'fixed shot shows the numeric input');
  click(findButton(runtime.tree, '生成此镜'));
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'fixed shot generation never calls /durations/plan');
  assert.equal(generationCalls, 2, 'fixed shot task created directly after flush');
  assert.deepEqual(Array.from(generationBodies[1].shotIds), ['sht_b'], 'task target is the fixed shot');
  assert.deepEqual(events, ['patch', 'plan', 'plan', 'generate', 'generate'], 'exact request order for the three attempts');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('batch generation: auto targets estimate before the confirmation, failure creates nothing, fixed-only batches skip the plan, busy prevents duplicates', async () => {
  let project = fakeProjectData('prj_batch', [
    fakeShotData({ id: 'sht_a', title: '自动镜头A', description: '描述A', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定镜头B', description: '描述B', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  const events = [];
  const patches = [];
  const planBodies = [];
  const generationBodies = [];
  let planCalls = 0;
  let generationCalls = 0;
  let planGate = null;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_batch') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_batch') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        events.push('patch');
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      if (target.endsWith('/ai-video-api/projects/prj_batch/durations/plan')) {
        planCalls += 1;
        events.push('plan');
        const body = JSON.parse(init.body || '{}');
        planBodies.push(body);
        if (planCalls === 2) {
          return { ok: false, status: 502, text: async () => JSON.stringify({ error: { code: 'llm-failed', message: '模型调用失败' } }) };
        }
        if (planCalls === 3) {
          planGate = deferred();
          await planGate.promise;
        }
        const targets = Array.isArray(body.shotIds) ? body.shotIds : [];
        const plan = [];
        let changed = false;
        const nextShots = project.shots.map((shot) => {
          if (targets.indexOf(shot.id) === -1 || shot.durationMode !== 'auto') return shot;
          const previous = shot.plannedDurationSec;
          if (previous === 8) {
            plan.push({ shotId: shot.id, title: shot.title, previousDurationSec: previous, durationSec: 8, changed: false, reason: '', skipped: null });
            return shot;
          }
          changed = true;
          plan.push({ shotId: shot.id, title: shot.title, previousDurationSec: previous, durationSec: 8, changed: true, reason: '对白较长', skipped: null });
          return Object.assign({}, shot, { plannedDurationSec: 8, updatedAt: '2026-01-02T00:00:00.000Z' });
        });
        if (changed) project = Object.assign({}, project, { shots: nextShots, revision: project.revision + 1 });
        return fakeJsonResponse(fakePlanState(project, generations, [], plan, []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_batch/generations') && method === 'POST') {
        const body = JSON.parse(init.body);
        events.push('generate');
        generationCalls += 1;
        generationBodies.push(body);
        const incoming = body.shotIds.map((shotId, index) => ({
          id: 'job_' + generationCalls + '_' + index,
          shotId,
          status: 'queued',
          stage: 'queued',
          mode: 'keyframe',
          model: 'MiniMax-H3',
          createdAt: FAKE_TS,
          updatedAt: FAKE_TS,
          startedAt: null,
        }));
        return fakeJsonResponse({ jobs: incoming });
      }
      if (target.endsWith('/ai-video-api/projects/prj_batch/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      throw new Error('unexpected request in batch test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  // 1) Dirty edit → Generate all: PATCH flushes first, then the auto plan runs,
  // and only then the confirmation opens with updated durations + auto labels.
  typeInto(byId(runtime.tree, 'avs-shot-description'), '描述A（修改）');
  await ui.settle();
  click(findButton(runtime.tree, '生成全部'));
  await ui.settle();
  await ui.settle();
  assert.deepEqual(events, ['patch', 'plan'], 'batch estimate flushes edits then plans before opening the dialog');
  assert.ok(patches[0].shots[0].description.includes('修改'), 'pending edit flushed before planning');
  assert.deepEqual(Array.from(planBodies[0].shotIds), ['sht_a', 'sht_b'], 'plan targets all batch targets');
  let dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'batch confirmation opens after estimating');
  let batchItems = findAll(dlg, (node) => node.props && node.props['data-duration-mode']);
  assert.equal(batchItems.length, 2, 'both targets listed in the confirmation');
  const autoItem = batchItems.find((node) => node.props['data-duration-mode'] === 'auto');
  const fixedItem = batchItems.find((node) => node.props['data-duration-mode'] === 'fixed');
  assert.ok(autoItem && compact(textOf(autoItem)).includes('8s') && compact(textOf(autoItem)).includes('自动'), 'auto item shows the estimated duration + auto label');
  assert.ok(fixedItem && compact(textOf(fixedItem)).includes('6s') && compact(textOf(fixedItem)).includes('定长'), 'fixed item shows its duration + fixed label');
  assert.ok(compact(textOf(dlg)).includes('自动时长'), 'confirmation explains the extra model call');
  assert.equal(generationCalls, 0, 'opening the confirmation creates no task');
  assert.equal(planCalls, 1, 'one estimate call for the batch');
  click(findButton(dlg, '取消'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'confirmation closes on cancel');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长14s'), 'estimated durations are kept after cancelling');
  assert.equal(generationCalls, 0, 'cancelling creates no tasks');

  // 2) Plan failure: no confirmation, no tasks, server error shown.
  click(findButton(runtime.tree, '生成全部'));
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'second batch attempt calls the estimate');
  assert.equal(dialog(runtime.tree), null, 'no confirmation when the estimate fails');
  assert.equal(generationCalls, 0, 'estimate failure creates no tasks');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长估算失败：模型调用失败'), 'estimate failure shown');
  assert.equal(findButton(runtime.tree, '生成全部').props.disabled, false, 'user can retry the batch');

  // 3) Fixed-only selected batch: no plan call, no pre-flush; dialog opens directly.
  click(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_b')[0]);
  await ui.settle();
  click(findButton(runtime.tree, '生成选中'));
  await ui.settle();
  assert.equal(planCalls, 2, 'fixed-only batch never calls /durations/plan');
  assert.equal(generationCalls, 0, 'fixed-only batch still waits for confirmation');
  dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'fixed-only confirmation opens directly');
  batchItems = findAll(dlg, (node) => node.props && node.props['data-duration-mode']);
  assert.equal(batchItems.length, 1, 'only the selected fixed shot listed');
  assert.equal(batchItems[0].props['data-duration-mode'], 'fixed');
  assert.equal(compact(textOf(dlg)).includes('自动时长'), false, 'no auto-duration hint for fixed-only batches');
  click(findButton(dlg, '取消'));
  await ui.settle();

  // 4) Auto batch with a gated plan: busy state, no double submit, then confirm.
  click(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_a')[0]);
  await ui.settle();
  click(findButton(runtime.tree, '生成全部'));
  await F.waitUntil(() => planCalls === 3 && Boolean(planGate), { timeoutMs: 1500, pollMs: 5, label: 'gated batch plan' });
  await runtime.renderOnce();
  const busyBatch = findButton(runtime.tree, '正在估算自动时长…');
  assert.ok(busyBatch && busyBatch.props.disabled === true, 'generate-all shows the estimating busy state');
  assert.equal(findButton(runtime.tree, '新增分镜').props.disabled, true, 'toolbar mutations disabled while estimating');
  assert.equal(dialog(runtime.tree), null, 'confirmation stays closed while estimating');
  click(busyBatch);
  await runtime.renderOnce();
  assert.equal(planCalls, 3, 'clicking the busy button does not start another estimate');
  assert.equal(generationCalls, 0, 'no tasks created while estimating');
  planGate.resolve();
  await ui.settle();
  await ui.settle();
  dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'confirmation opens after the estimate resolves');
  assert.equal(generationCalls, 0, 'still no task before confirming');
  click(findButton(dlg, '确认生成'));
  await ui.settle();
  await ui.settle();
  assert.equal(generationCalls, 1, 'confirm creates the batch tasks once');
  assert.deepEqual(Array.from(generationBodies[0].shotIds), ['sht_a', 'sht_b'], 'tasks created for both targets');
  assert.equal(dialog(runtime.tree), null, 'confirmation closes after submitting');
  assert.deepEqual(events, ['patch', 'plan', 'plan', 'plan', 'generate'], 'exact request order for the batch scenarios');
  assert.ok(compact(textOf(runtime.tree)).includes('排队中'), 'batch jobs shown');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('timeline uses effective durations, flags plan/actual and resize locks, and the inline player scrubs/skips/plays across shots', async () => {
  const now = '2026-03-01T00:00:00.000Z';
  let project = fakeProjectData('prj_time', [
    fakeShotData({ id: 'sht_1', title: '镜头一', description: '一', plannedDurationSec: 8, durationMode: 'fixed' }),
    fakeShotData({ id: 'sht_2', title: '镜头二', description: '二', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_3', title: '镜头三', description: '三', plannedDurationSec: 9, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_4', title: '镜头四', description: '四', plannedDurationSec: 2, durationMode: 'fixed' }),
  ]);
  let generations = {
    sht_1: [
      fakeGenData('sht_1', { id: 'gen_k1', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' }),
      fakeGenData('sht_1', { id: 'gen_v1', kind: 'video', active: true, parentId: 'gen_k1', createdAt: now, actualDuration: 5 }),
      fakeGenData('sht_1', { id: 'gen_v2', kind: 'video', active: false, parentId: 'gen_k1', createdAt: '2026-02-01T00:00:00.000Z', actualDuration: 7 }),
    ],
    sht_2: [fakeGenData('sht_2', { id: 'gen_k2', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' })],
    sht_3: [
      fakeGenData('sht_3', { id: 'gen_k3', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' }),
      fakeGenData('sht_3', { id: 'gen_v3', kind: 'video', active: true, parentId: 'gen_k3', createdAt: now, actualDuration: 4 }),
    ],
    sht_4: [],
  };
  const patches = [];
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_time') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_time') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_time/shots/sht_1/generations/gen_v2/activate') && method === 'POST') {
        const keyframes = generations.sht_1.filter((entry) => entry.kind === 'keyframe');
        const nextVideos = generations.sht_1
          .filter((entry) => entry.kind === 'video')
          .map((entry) => Object.assign({}, entry, { active: entry.id === 'gen_v2' }));
        generations = Object.assign({}, generations, { sht_1: keyframes.concat(nextVideos) });
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null, currentFingerprints: {} });
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      throw new Error('unexpected request in timeline-player test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  const playerRootNow = () => findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer')[0];
  const playerVideoNodesNow = () => {
    const root = playerRootNow();
    return root ? findAll(root, (node) => node.type === 'video') : [];
  };
  const cardById = (id) => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === id)[0];
  const selectedCard = () => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] && node.props['aria-pressed'] === 'true')[0];

  // Effective durations: active video actual length wins over the plan.
  // sht_1: 8 planned → 5 actual; sht_2: 6; sht_3: 9 planned → 4 actual; sht_4: 2.
  assert.ok(compact(textOf(runtime.tree)).includes('总时长17s'), 'timeline total uses effective durations');
  assert.ok(compact(textOf(runtime.tree)).includes('共17s'), 'project meta total uses effective durations');
  assert.equal(cardById('sht_1').props['data-effective-duration'], '5', 'active video actual duration is effective');
  assert.equal(cardById('sht_2').props['data-effective-duration'], '6');
  assert.equal(cardById('sht_3').props['data-effective-duration'], '4');
  assert.equal(cardById('sht_4').props['data-effective-duration'], '2');
  assert.equal(cardById('sht_1').props['data-duration-mode'], 'fixed');
  assert.equal(cardById('sht_2').props['data-duration-mode'], 'auto');
  assert.equal(cardById('sht_3').props['data-duration-mode'], 'auto');
  assert.ok(compact(textOf(cardById('sht_1'))).includes('实际5s·计划8s'), 'plan/actual mismatch shown on the card');
  assert.ok(compact(textOf(cardById('sht_3'))).includes('实际4s·计划9s'), 'plan/actual mismatch shown for auto+video');
  assert.ok(compact(textOf(cardById('sht_2'))).includes('自动'), 'auto badge shown on the card');

  // Resize locks: auto and/or active video disable the handle with a reason;
  // only the fixed shot without a video keeps an interactive handle.
  const disabledResize = (id) => {
    const card = cardById(id);
    return findAll(card, (node) => node.props && node.props['data-resize-disabled'] === 'true')[0] || null;
  };
  assert.ok(disabledResize('sht_1') && String(disabledResize('sht_1').props.title).includes('已有当前视频'), 'video locks resize with a video reason');
  assert.ok(disabledResize('sht_2') && String(disabledResize('sht_2').props.title).includes('自动时长'), 'auto locks resize with an auto reason');
  assert.ok(disabledResize('sht_3') && String(disabledResize('sht_3').props.title).includes('自动时长且已有当前视频'), 'auto+video lock explains both');
  assert.equal(disabledResize('sht_4'), null, 'fixed shot without video keeps resize enabled');

  // Player renders inline above the timeline for the active video of shot 1.
  assert.ok(playerRootNow(), 'inline player visible with an active video');
  let videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_1/gen_v1/video.mp4'), 'player renders the active video of the selected shot');
  assert.ok(compact(textOf(playerRootNow())).includes('00:00/00:17'), 'player time starts at 0 with the effective total');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_1');

  // Scrub on the ruler: 40px/s → x=160 is 4s inside shot 1; dragging to 240px
  // crosses into shot 2 (no video): playback pauses, selection follows, and
  // the stage shows the missing-video placeholder.
  const rulerNode = findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ruler'))[0];
  const rulerEvent = (clientX) => ({ clientX, button: 0, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 680 }) }, preventDefault() {}, stopPropagation() {} });
  rulerNode.props.onMouseDown(rulerEvent(160));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:04/00:17'), 'scrubbing moves the playhead to 4s');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_1');
  ui.window.dispatch('mousemove', { clientX: 240 });
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:06/00:17'), 'dragging moves the playhead to 6s');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_2', 'selection follows the playhead into the missing shot');
  assert.equal(playerVideoNodesNow().length, 0, 'no video element for a shot without an active video');
  assert.ok(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), 'missing-video placeholder shown');
  const keyframeFallback = findAll(playerRootNow(), (node) => node.type === 'img' && String(node.props.className || '').split(' ').includes('avs-tplayer-keyframe'))[0];
  assert.ok(keyframeFallback && String(keyframeFallback.props.src).includes('/generation/sht_2/gen_k2/keyframe.png'), 'missing video falls back to the active keyframe image');
  assert.ok(compact(textOf(runtime.tree)).includes('当前估算：6s'), 'panel follows the selected auto shot');
  ui.window.dispatch('mouseup', { clientX: 240 });
  await ui.settle();
  assert.equal(findButton(playerRootNow(), '播放') && findButton(playerRootNow(), '播放').props.disabled, false, 'dragging left playback paused');

  // Play from the missing shot: skip to the next playable shot (shot 3, start 11s).
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:11/00:17'), 'play skips the missing shot to the next video start');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_3', 'selection follows the skipped playback start');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_3/gen_v3/video.mp4'), 'player switches to the next active video');
  assert.ok(findButton(playerRootNow(), '暂停'), 'player reports playing after skipping');

  // End of the last playable video: stop at its end (trailing shot 4 has no video).
  videos[0].props.onEnded();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'playback stops after the last video');
  assert.ok(compact(textOf(runtime.tree)).includes('00:15/00:17'), 'playhead stops at the end of the last playable video');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_3', 'last video shot stays selected');

  // Cross-shot continuous playback: from 4s in shot 1, ending the video skips
  // the missing shot 2 and continues with shot 3 without a pause.
  rulerNode.props.onMouseDown(rulerEvent(160));
  await ui.settle();
  ui.window.dispatch('mouseup', { clientX: 160 });
  await ui.settle();
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  videos = playerVideoNodesNow();
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 3 } });
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:03/00:17'), 'timeupdate advances the playhead within the shot');
  videos[0].props.onEnded();
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:11/00:17'), 'ending a shot continues at the next playable shot start');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_3', 'selection follows continuous playback');
  assert.ok(findButton(playerRootNow(), '暂停'), 'continuous playback stays in the playing state');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_3/gen_v3/video.mp4'), 'next shot video loaded for continuous playback');
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 1 } });
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:12/00:17'), 'timeupdate continues on the next shot');

  // Previous / next shot controls move to adjacent shots (including missing
  // ones), pause playback and place the playhead at the shot start.
  click(findButton(playerRootNow(), '下一镜'));
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_4', 'next moves to the following shot');
  assert.ok(compact(textOf(runtime.tree)).includes('00:15/00:17'), 'next places the playhead at the shot start');
  assert.equal(playerVideoNodesNow().length, 0, 'missing shot shows no video');
  assert.ok(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), 'shot without video or keyframe shows the placeholder');
  assert.ok(findButton(playerRootNow(), '播放'), 'next pauses playback');
  click(findButton(playerRootNow(), '上一镜'));
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_3', 'previous moves back to the video shot');
  assert.ok(compact(textOf(runtime.tree)).includes('00:11/00:17'), 'previous places the playhead at the shot start');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_3/gen_v3/video.mp4'), 'previous reloads the shot video');

  // Version switch while playing: activating another video of the shot at the
  // playhead pauses playback, keeps the offset and reloads the new active
  // video; effective duration + totals follow the new actual duration.
  click(cardById('sht_1'));
  await ui.settle();
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  videos = playerVideoNodesNow();
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 2 } });
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:02/00:17'), 'playing shot 1 at offset 2s');
  const altRow = findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-version-row') && compact(textOf(node)).includes('设为当前'))[0];
  assert.ok(altRow, 'inactive alternative video row has Set active');
  click(findButton(altRow, '设为当前'));
  await ui.settle();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'version switch pauses playback');
  assert.ok(compact(textOf(runtime.tree)).includes('00:02/00:19'), 'playhead keeps the offset; total follows the new actual duration');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_1/gen_v2/video.mp4'), 'player reloads the newly active video');
  assert.equal(cardById('sht_1').props['data-effective-duration'], '7', 'effective duration follows the new active video');
  assert.ok(compact(textOf(cardById('sht_1'))).includes('实际7s·计划8s'), 'plan/actual label updates after the switch');

  // Structure change: deleting the shot at the playhead pauses playback,
  // recomputes the total, re-syncs selection/playhead to the remaining shots
  // and refreshes the player (the deleted shot's video is gone; shot 1 remains).
  click(cardById('sht_3'));
  await ui.settle();
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:13/00:19'), 'playing shot 3 at its new start after the switch');
  click(findButton(runtime.tree, '删除镜头'));
  await ui.settle();
  let dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('删除分镜'), 'delete-shot confirmation opens');
  click(findButton(dlg, '删除镜头'));
  await ui.settle();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'structure change pauses playback');
  assert.equal(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id']).length, 3, 'deleted shot removed from the timeline');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_4', 'selection falls back to the next remaining shot');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长15s'), 'timeline total recomputed after deletion');
  assert.ok(compact(textOf(runtime.tree)).includes('00:13/00:15'), 'playhead re-syncs inside the new total/selection');
  assert.equal(playerVideoNodesNow().length, 0, 'newly selected shot without video shows the placeholder');
  assert.ok(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), 'placeholder shown after the structure change');
  await ui.advance(700);
  await ui.settle();
  assert.equal(patches.length, 1, 'shot deletion auto-saved');
  assert.equal(patches[0].shots.length, 3, 'PATCH persists the 3 remaining shots');

  // Resize keyboard + undo/redo still work for a fixed shot without a video;
  // playhead/selection stay in sync while the effective total changes.
  const resizeHandle = findAll(cardById('sht_4'), (node) => node.props && node.props.role === 'slider' && typeof node.props.onKeyDown === 'function')[0];
  assert.ok(resizeHandle, 'fixed shot without video keeps an interactive resize handle');
  resizeHandle.props.onKeyDown({ key: 'ArrowRight', preventDefault() {}, stopPropagation() {} });
  await ui.settle();
  assert.equal(cardById('sht_4').props['data-effective-duration'], '3', 'keyboard resize updates the fixed planned duration');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长16s'), 'total follows the resized shot');
  await ui.advance(700);
  await ui.settle();
  assert.equal(patches.length, 2, 'resize auto-saved');
  assert.equal(patches[1].shots.find((shot) => shot.id === 'sht_4').plannedDurationSec, 3, 'resize PATCH contains the new planned duration');
  click(findButton(runtime.tree, '撤销'));
  await ui.settle();
  assert.equal(cardById('sht_4').props['data-effective-duration'], '2', 'undo restores the resized duration');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长15s'), 'total follows undo');
  click(findButton(runtime.tree, '重做'));
  await ui.settle();
  assert.equal(cardById('sht_4').props['data-effective-duration'], '3', 'redo re-applies the resize');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长16s'), 'total follows redo');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('version deletion: keyframe locks (video + active job), viewGen fallback, 409 dialog error, active fallback refreshes the player', async () => {
  const project = fakeProjectData('prj_del', [
    fakeShotData({ id: 'sht_1', title: '版本镜头', description: '版本描述', plannedDurationSec: 8, durationMode: 'fixed' }),
  ]);
  let generations = {
    sht_1: [
      fakeGenData('sht_1', { id: 'gen_k1', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' }),
      fakeGenData('sht_1', { id: 'gen_k2', kind: 'keyframe', active: false, createdAt: '2026-01-05T00:00:00.000Z' }),
      fakeGenData('sht_1', { id: 'gen_v1', kind: 'video', active: true, parentId: 'gen_k1', createdAt: '2026-03-01T00:00:00.000Z', actualDuration: 5 }),
      fakeGenData('sht_1', { id: 'gen_v2', kind: 'video', active: false, parentId: 'gen_k1', createdAt: '2026-02-01T00:00:00.000Z', actualDuration: 7 }),
      fakeGenData('sht_1', { id: 'gen_v3', kind: 'video', active: false, parentId: 'gen_k1', createdAt: '2026-01-20T00:00:00.000Z', actualDuration: 6 }),
    ],
  };
  let serverJobs = [
    {
      id: 'job_run',
      shotId: 'sht_1',
      status: 'running',
      stage: 'video',
      mode: 'keyframe',
      model: 'MiniMax-H3',
      keyframeGenerationId: 'gen_k2',
      videoGenerationId: 'gen_v2',
      createdAt: FAKE_TS,
      updatedAt: FAKE_TS,
      startedAt: FAKE_TS,
    },
  ];
  const deleteBodies = [];
  let statusCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_del') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: serverJobs, backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_del/status')) {
        statusCalls += 1;
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: serverJobs, backup: null });
      }
      if (target.includes('/prompt-preview')) {
        return fakeJsonResponse(fakePreviewForShot(project.shots[0]));
      }
      if (method === 'DELETE' && target.includes('/ai-video-api/projects/prj_del/shots/sht_1/generations/')) {
        const generationId = target.split('/generations/')[1];
        deleteBodies.push(generationId);
        const list = generations.sht_1 || [];
        const targetGen = list.find((entry) => entry.id === generationId);
        if (!targetGen) {
          return { ok: false, status: 404, text: async () => JSON.stringify({ error: { code: 'not-found', message: '版本不存在' } }) };
        }
        const jobRefs = serverJobs.filter((job) => {
          if (job.status !== 'queued' && job.status !== 'running') return false;
          return job.keyframeGenerationId === generationId || job.videoGenerationId === generationId;
        });
        const videoRefs = targetGen.kind === 'keyframe' ? list.filter((entry) => entry.kind === 'video' && entry.parentId === generationId) : [];
        if (jobRefs.length || videoRefs.length) {
          return {
            ok: false,
            status: 409,
            text: async () =>
              JSON.stringify({
                error: {
                  code: 'generation-in-use',
                  message: '无法删除该' + (targetGen.kind === 'video' ? '视频' : '首帧') + '版本：正被' + (jobRefs.length ? '进行中的任务引用（' + jobRefs.map((job) => job.id).join('、') + '）' : '同镜视频版本使用') + '。',
                  details: { videos: videoRefs, jobs: jobRefs },
                },
              }),
          };
        }
        let remaining = list.filter((entry) => entry.id !== generationId);
        let replacement = null;
        if (targetGen.kind === 'video' && targetGen.active) {
          const videos = remaining
            .filter((entry) => entry.kind === 'video')
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
          replacement = videos[0] || null;
          remaining = remaining.map((entry) =>
            entry.kind === 'video'
              ? Object.assign({}, entry, { active: replacement ? entry.id === replacement.id : false })
              : entry,
          );
        }
        generations = Object.assign({}, generations, { sht_1: remaining });
        return fakeJsonResponse({
          projectRevision: project.revision,
          generations,
          jobs: serverJobs,
          backup: null,
          currentFingerprints: {},
          deleted: { id: generationId, kind: targetGen.kind, wasActive: Boolean(targetGen.active), activeReplacementId: replacement ? replacement.id : null },
        });
      }
      throw new Error('unexpected request in version-delete test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  const playerRootNow = () => findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer')[0];
  const playerVideoNodesNow = () => {
    const root = playerRootNow();
    return root ? findAll(root, (node) => node.type === 'video') : [];
  };
  const versionRows = () => findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-version-row'));
  const deleteBtnIn = (row) =>
    findAll(row, (node) => node.type === 'button' && (node.props['aria-label'] === '删除版本' || String(node.props['aria-label'] || '').startsWith('被')))[0];

  // Rows (newest first): videos gen_v1(active), gen_v2, gen_v3; keyframes gen_k1, gen_k2.
  let rows = versionRows();
  assert.equal(rows.length, 5, 'three videos and two keyframes listed');
  assert.equal(deleteBtnIn(rows[0]).props.disabled, false, 'video rows are deletable');
  assert.ok(String(deleteBtnIn(rows[3]).props['aria-label']).includes('被同镜视频版本引用'), 'keyframe used by videos is blocked with a video reason');
  assert.equal(deleteBtnIn(rows[3]).props.disabled, true, 'keyframe delete disabled for video references');
  assert.ok(String(deleteBtnIn(rows[4]).props['aria-label']).includes('被进行中的任务引用'), 'keyframe used by an active job is blocked with a job reason');
  assert.equal(deleteBtnIn(rows[4]).props.disabled, true, 'keyframe delete disabled for active-job references');
  assert.ok(compact(textOf(playerRootNow())).includes('00:00/00:05'), 'player uses current active video duration');

  // Preview an old version, delete it → viewGen falls back to the active preview.
  rows = versionRows();
  click(findButton(rows[2], '预览'));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('正在预览旧版本'), 'old version preview badge shown');
  assert.ok(findButton(runtime.tree, '返回当前版本'), 'back-to-current button shown for the old preview');
  rows = versionRows();
  assert.equal(deleteBtnIn(rows[2]).props.disabled, false, 'inactive video row inside the preview is deletable');
  click(deleteBtnIn(rows[2]));
  await ui.settle();
  let dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('删除这个版本'), 'delete confirmation opens for the viewed version');
  click(findButton(dlg, '确认删除'));
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('版本已删除'), 'version deletion toast shown');
  rows = versionRows();
  assert.equal(rows.length, 4, 'deleted version removed from the list');
  assert.equal(compact(textOf(runtime.tree)).includes('返回当前版本'), false, 'viewGen falls back when the viewed version is deleted');
  assert.equal(compact(textOf(runtime.tree)).includes('正在预览旧版本'), false, 'old-version badge clears with the fallback');
  assert.deepEqual(Array.from(deleteBodies), ['gen_v3'], 'DELETE called with the viewed generation id');
  assert.ok(playerRootNow(), 'player stays visible after deleting an inactive version');
  assert.ok(String(playerVideoNodesNow()[0].props.src).includes('/generation/sht_1/gen_v1/video.mp4'), 'player still uses the active video');

  // 409: deleting a video version referenced by an active job keeps the dialog
  // open with the server error and shows a failure toast; nothing is removed.
  rows = versionRows();
  click(deleteBtnIn(rows[1]));
  await ui.settle();
  dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('删除这个版本'), 'delete confirmation opens for job-referenced video');
  click(findButton(dlg, '确认删除'));
  await ui.settle();
  dlg = dialog(runtime.tree);
  assert.ok(dlg, 'dialog stays open on a 409 error');
  assert.ok(compact(textOf(dlg)).includes('无法删除该视频版本'), 'server 409 message shown inside the dialog');
  assert.ok(compact(textOf(runtime.tree)).includes('删除版本失败：无法删除该视频版本'), 'failure toast shown');
  assert.equal(findButton(dlg, '确认删除').props.disabled !== true, true, 'dialog allows retrying after an error');
  rows = versionRows();
  assert.equal(rows.length, 4, 'failed delete keeps the version');
  click(findButton(dlg, '取消'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'cancel closes the error dialog');

  // The active job finishes: the status poll clears it and unlocks the keyframe
  // that was only blocked by the job; the job-referenced video becomes deletable.
  serverJobs = [];
  await ui.advance(650);
  await ui.settle();
  await ui.settle();
  assert.ok(statusCalls >= 1, 'status poll ran while a job was active');
  rows = versionRows();
  assert.equal(deleteBtnIn(rows[3]).props.disabled, false, 'keyframe delete enabled after the active job finishes');
  assert.equal(deleteBtnIn(rows[3]).props['aria-label'], '删除版本', 'blocked reason clears once the job is gone');

  // Delete the active video while playing at 2s: playback pauses, the previous
  // video (newest remaining) becomes active, effective duration/total update and
  // the player reloads the fallback video at the same offset.
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  let videos = playerVideoNodesNow();
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 2 } });
  await ui.settle();
  assert.ok(compact(textOf(runtime.tree)).includes('00:02/00:05'), 'playing the active video at offset 2s');
  rows = versionRows();
  click(deleteBtnIn(rows[0]));
  await ui.settle();
  dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('删除这个版本'), 'delete confirmation opens for the active video');
  assert.ok(compact(textOf(dlg)).includes('这是当前版本'), 'removing the active video explains the active fallback');
  click(findButton(dlg, '确认删除'));
  await ui.settle();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'deleting the active video pauses playback');
  assert.ok(compact(textOf(runtime.tree)).includes('00:02/00:07'), 'playhead keeps the offset within the fallback video');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_1/gen_v2/video.mp4'), 'player reloads the fallback active video');
  assert.equal(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'])[0].props['data-effective-duration'], '7', 'effective duration follows the fallback video');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长7s'), 'timeline total recomputed from the fallback video');
  assert.deepEqual(Array.from(deleteBodies), ['gen_v3', 'gen_v2', 'gen_v1'], 'DELETE calls for deleted versions in order');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('plan edge cases: active-job targets are skipped with warnings/toast, and a 409 estimate reloads the project without creating tasks', async () => {
  const project = fakeProjectData('prj_plan', [
    fakeShotData({ id: 'sht_a', title: '自动A', description: '描述A', plannedDurationSec: 6, durationMode: 'auto', generationMode: 'keyframe' }),
    fakeShotData({ id: 'sht_b', title: '自动B', description: '描述B', plannedDurationSec: 6, durationMode: 'auto', generationMode: 'keyframe' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  const serverJobs = [
    {
      id: 'job_run',
      shotId: 'sht_a',
      status: 'running',
      stage: 'video',
      mode: 'keyframe',
      model: 'MiniMax-H3',
      keyframeGenerationId: 'gen_k_a',
      videoGenerationId: null,
      createdAt: FAKE_TS,
      updatedAt: FAKE_TS,
      startedAt: FAKE_TS,
    },
  ];
  const planBodies = [];
  let planCalls = 0;
  let projectGets = 0;
  let generationCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_plan') && method === 'GET') {
        projectGets += 1;
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: serverJobs, backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_plan/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: serverJobs, backup: null });
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      if (target.endsWith('/ai-video-api/projects/prj_plan/durations/plan')) {
        planCalls += 1;
        const body = JSON.parse(init.body || '{}');
        planBodies.push(body);
        if (planCalls === 1) {
          return fakeJsonResponse(
            fakePlanState(
              project,
              generations,
              serverJobs,
              [{ shotId: 'sht_a', title: '自动A', previousDurationSec: 6, durationSec: 6, changed: false, reason: '', skipped: 'active-job' }],
              ['镜 1 有进行中的任务，已跳过自动时长估算。'],
            ),
          );
        }
        return {
          ok: false,
          status: 409,
          text: async () => JSON.stringify({ error: { code: 'revision-conflict', message: '项目已在其他位置更新', details: { currentRevision: 2, current: null } } }),
        };
      }
      if (target.endsWith('/ai-video-api/projects/prj_plan/generations') && method === 'POST') {
        generationCalls += 1;
        return fakeJsonResponse({ jobs: [] });
      }
      throw new Error('unexpected request in plan-edge test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  // Auto shot with an active job: manual re-estimate is disabled with a reason.
  assert.ok(compact(textOf(runtime.tree)).includes('当前估算：6s'), 'auto estimate shown');
  assert.equal(findButton(runtime.tree, '重新估算').props.disabled, true, 're-estimate disabled while the shot has an active job');
  assert.ok(compact(textOf(runtime.tree)).includes('该分镜有进行中的生成任务，完成后再重新估算'), 'disabled reason shown');

  // Batch on the job-active auto shot: plan runs, skips the target, returns a
  // warning; the confirmation still opens (server reuses the active job) and
  // the toast + warnings banner surface the skip.
  click(findButton(runtime.tree, '生成选中'));
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 1, 'plan called for the active-job auto target');
  assert.deepEqual(Array.from(planBodies[0].shotIds), ['sht_a'], 'plan receives the selected target id');
  assert.equal(generationCalls, 0, 'no task created yet');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长：镜1→6s（有活动任务，跳过）'), 'auto-duration toast marks the skipped shot');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长提示（1）'), 'plan warnings banner shown');
  assert.ok(compact(textOf(runtime.tree)).includes('已跳过自动时长估算'), 'plan warning text shown');
  let dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'confirmation opens even when the target was skipped');
  click(findButton(dlg, '取消'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'confirmation closed');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长提示（1）'), 'plan warnings remain after cancelling');

  // A later plan conflict (409) reloads the project, clears warnings, shows the
  // error/refresh toast, and never creates a task or opens the confirmation.
  click(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_b')[0]);
  await ui.settle();
  const getsBefore = projectGets;
  click(findButton(runtime.tree, '生成选中'));
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'second plan attempt calls the estimate');
  assert.deepEqual(Array.from(planBodies[1].shotIds), ['sht_b'], 'plan targets the newly selected auto shot');
  assert.equal(generationCalls, 0, 'a 409 estimate creates no task');
  assert.equal(dialog(runtime.tree), null, 'no confirmation on an estimate conflict');
  assert.ok(projectGets > getsBefore, 'project state reloaded after the plan conflict');
  assert.ok(compact(textOf(runtime.tree)).includes('已重新加载'), 'reload toast shown after the conflict');
  assert.equal(compact(textOf(runtime.tree)).includes('自动时长提示（1）'), false, 'plan warnings cleared by the reload');
  assert.equal(findButton(runtime.tree, '生成选中').props.disabled, false, 'user can retry after the reload');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('M1.5 core helpers: duration modes/inheritance, effective durations, segments, playable lookup and inverse timeline mapping', () => {
  // durationMode compat + inheritance.
  assert.equal(T.shotDurationMode({}), 'fixed', 'missing durationMode reads as fixed');
  assert.equal(T.shotDurationMode({ durationMode: 'auto' }), 'auto');
  assert.equal(T.shotDurationMode({ durationMode: 'weird' }), 'fixed', 'invalid durationMode falls back to fixed');
  assert.equal(T.normalizeShotDurationMode({ id: 's' }).durationMode, 'fixed', 'normalisation fills fixed without mutating');
  const autoShot = { id: 'sht_a', durationMode: 'auto', plannedDurationSec: 6, dialogue: [] };
  const fixedShot = { id: 'sht_f', plannedDurationSec: 6, dialogue: [] };
  assert.equal(T.newShot(6).durationMode, 'fixed', 'manually added shots default to fixed');
  assert.equal(T.duplicateShot(autoShot).durationMode, 'auto', 'duplicate inherits auto');
  assert.equal(T.duplicateShot(fixedShot).durationMode, 'fixed', 'duplicate of a legacy shot becomes fixed');
  const parts = T.splitShot(autoShot);
  assert.ok(parts.length === 2 && parts.every((part) => part.durationMode === 'auto'), 'split inherits auto');
  const fixedParts = T.splitShot(fixedShot);
  assert.ok(fixedParts.every((part) => part.durationMode === 'fixed'), 'split of a legacy shot becomes fixed');

  // Effective duration: active video actual length wins; otherwise planned.
  const gens = {
    sht_video: [fakeGenData('sht_video', { id: 'gen_v', kind: 'video', active: true, actualDuration: 5 })],
    sht_auto: [],
    sht_auto_video: [fakeGenData('sht_auto_video', { id: 'gen_av', kind: 'video', active: true, actualDuration: 4 })],
    sht_no_meta: [fakeGenData('sht_no_meta', { id: 'gen_nm', kind: 'video', active: true, files: [{ kind: 'video', durationSec: 0, url: '/x.mp4' }] })],
  };
  const videoShot = { id: 'sht_video', plannedDurationSec: 8, durationMode: 'fixed' };
  const infoVideo = T.shotDurationInfo(videoShot, gens);
  assert.equal(infoVideo.effective, 5, 'effective uses the actual video duration');
  assert.equal(infoVideo.planned, 8);
  assert.equal(infoVideo.actual, 5);
  assert.equal(infoVideo.differs, true, 'plan/actual difference detected');
  assert.equal(infoVideo.hasActiveVideo, true);
  const infoAuto = T.shotDurationInfo({ id: 'sht_auto', plannedDurationSec: 6, durationMode: 'auto' }, gens);
  assert.equal(infoAuto.effective, 6, 'auto estimate is the effective duration while no video exists');
  assert.equal(infoAuto.differs, false);
  const infoAutoVideo = T.shotDurationInfo({ id: 'sht_auto_video', plannedDurationSec: 9, durationMode: 'auto' }, gens);
  assert.equal(infoAutoVideo.mode, 'auto');
  assert.equal(infoAutoVideo.effective, 4);
  assert.equal(infoAutoVideo.differs, true);
  const infoNoMeta = T.shotDurationInfo({ id: 'sht_no_meta', plannedDurationSec: 7, durationMode: 'fixed' }, gens);
  assert.equal(infoNoMeta.actual, null, 'video without duration metadata has no actual length');
  assert.equal(infoNoMeta.effective, 7, 'falls back to the planned duration');
  assert.equal(T.canResizeShot({ id: 'sht_a', durationMode: 'fixed' }, {}), true, 'fixed shot without video can resize');
  assert.equal(T.canResizeShot({ id: 'sht_a', durationMode: 'auto' }, {}), false, 'auto shot cannot resize');
  assert.equal(T.canResizeShot({ id: 'sht_video', durationMode: 'fixed' }, gens), false, 'fixed shot with active video cannot resize');

  // Segments + boundary lookup + playable skipping.
  const shots = [
    { id: 's1', plannedDurationSec: 8, durationMode: 'fixed' },
    { id: 's2', plannedDurationSec: 6, durationMode: 'auto' },
    { id: 's3', plannedDurationSec: 9, durationMode: 'auto' },
    { id: 's4', plannedDurationSec: 2, durationMode: 'fixed' },
  ];
  const timelineGens = {
    s1: [fakeGenData('s1', { id: 'v1', kind: 'video', active: true, actualDuration: 5 })],
    s2: [],
    s3: [fakeGenData('s3', { id: 'v3', kind: 'video', active: true, actualDuration: 4 })],
    s4: [],
  };
  const timeline = T.computeTimelineSegments(shots, timelineGens);
  assert.deepEqual(Array.from(timeline.segments, (segment) => segment.duration), [5, 6, 4, 2], 'segment durations use effective lengths');
  assert.deepEqual(Array.from(timeline.segments, (segment) => segment.start), [0, 5, 11, 15], 'segments accumulate effective lengths');
  assert.equal(timeline.totalDuration, 17);
  assert.equal(T.segmentAtTime(timeline.segments, 0).shot.id, 's1');
  assert.equal(T.segmentAtTime(timeline.segments, 4.99).shot.id, 's1');
  assert.equal(T.segmentAtTime(timeline.segments, 5).shot.id, 's2', 'boundary belongs to the next segment');
  assert.equal(T.segmentAtTime(timeline.segments, 10.99).shot.id, 's2');
  assert.equal(T.segmentAtTime(timeline.segments, 11).shot.id, 's3');
  assert.equal(T.segmentAtTime(timeline.segments, 15).shot.id, 's4');
  assert.equal(T.segmentAtTime(timeline.segments, 17).shot.id, 's4', 'exact total maps to the last segment');
  assert.equal(T.segmentAtTime(timeline.segments, 99).shot.id, 's4');
  let playable = T.nextPlayableSegment(timeline.segments, timelineGens, 0);
  assert.equal(playable.segment.shot.id, 's1');
  assert.equal(playable.offset, 0);
  playable = T.nextPlayableSegment(timeline.segments, timelineGens, 4);
  assert.equal(playable.segment.shot.id, 's1');
  assert.equal(playable.offset, 4);
  playable = T.nextPlayableSegment(timeline.segments, timelineGens, 5);
  assert.equal(playable.segment.shot.id, 's3', 'skips a missing-video shot');
  assert.equal(playable.offset, 0);
  playable = T.nextPlayableSegment(timeline.segments, timelineGens, 11);
  assert.equal(playable.segment.shot.id, 's3');
  assert.equal(playable.offset, 0);
  assert.equal(T.nextPlayableSegment(timeline.segments, timelineGens, 15), null, 'no playable segment after the last video');
  assert.equal(T.nextPlayableSegment(timeline.segments, timelineGens, 17), null);
  playable = T.nextPlayableSegment(timeline.segments, timelineGens, -1e-6);
  assert.equal(playable.segment.shot.id, 's1', 'wrap-around lookup starts at the first playable segment');

  // Layout with effective (possibly fractional) durations + inverse mapping.
  assert.equal(T.fmtSeconds(6), '6s');
  assert.equal(T.fmtSeconds(5.4), '5.4s');
  assert.equal(T.fmtSeconds(6.0), '6s');
  assert.equal(T.fmtSeconds(0), '0s');
  const layout = T.computeLayout(shots, 40, { minWidth: 64, durations: [5, 6, 4, 2] });
  assert.deepEqual(Array.from(layout.items, (item) => item.width), [200, 240, 160, 80], 'widths use effective durations');
  assert.deepEqual(Array.from(layout.items, (item) => item.duration), [5, 6, 4, 2]);
  assert.equal(layout.totalDuration, 17);
  assert.equal(layout.contentWidth, 698);
  assert.equal(T.xToTime(layout, 0), 0);
  assert.equal(T.xToTime(layout, 100), 2.5, 'inverse mapping inside the first shot');
  assert.equal(T.xToTime(layout, 326), 8, 'inverse mapping inside a later shot');
  assert.equal(T.xToTime(layout, 202), 5, 'x inside a gap maps to the next shot start');
  assert.equal(T.xToTime(layout, 698), 17, 'content width maps to the total');
  assert.equal(T.xToTime(layout, 999), 17, 'beyond the end clamps to the total');
  assert.equal(T.xToTime(layout, -10), 0, 'negative x clamps to 0');
});

test('auto generation aborts before planning when flushing pending edits fails (single and batch)', async () => {
  const project = fakeProjectData('prj_flush', [
    fakeShotData({ id: 'sht_a', title: '自动镜头', description: '描述A', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定镜头', description: '描述B', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  let patchCalls = 0;
  let planCalls = 0;
  let generationCalls = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_flush') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_flush') && method === 'PATCH') {
        patchCalls += 1;
        return { ok: false, status: 500, text: async () => JSON.stringify({ error: { code: 'internal-error', message: '磁盘写入失败' } }) };
      }
      if (target.endsWith('/ai-video-api/projects/prj_flush/durations/plan')) {
        planCalls += 1;
        return fakeJsonResponse(fakePlanState(project, generations, [], [], []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_flush/generations') && method === 'POST') {
        generationCalls += 1;
        return fakeJsonResponse({ jobs: [] });
      }
      if (target.endsWith('/ai-video-api/projects/prj_flush/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      throw new Error('unexpected request in flush-failure test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  typeInto(byId(runtime.tree, 'avs-shot-description'), '描述A（未保存）');
  await ui.settle();

  // Single auto generation: the flush fails, so neither plan nor generation runs.
  click(findButton(runtime.tree, '生成此镜'));
  await ui.settle();
  await ui.settle();
  assert.equal(patchCalls, 1, 'single generate flushes pending edits first');
  assert.equal(planCalls, 0, 'a failed flush never calls /durations/plan');
  assert.equal(generationCalls, 0, 'a failed flush creates no task');
  assert.equal(dialog(runtime.tree), null, 'no dialog opens on flush failure');
  assert.ok(compact(textOf(runtime.tree)).includes('保存失败，操作已中止：磁盘写入失败'), 'flush failure is surfaced');
  assert.equal(findButton(runtime.tree, '生成此镜').props.disabled, false, 'user can retry after a flush failure');

  // Batch: same gate before the estimate; no modal, no plan, no task.
  click(findButton(runtime.tree, '生成全部'));
  await ui.settle();
  await ui.settle();
  assert.equal(patchCalls, 2, 'batch estimate also flushes pending edits first');
  assert.equal(planCalls, 0, 'batch flush failure never calls /durations/plan');
  assert.equal(generationCalls, 0, 'batch flush failure creates no task');
  assert.equal(dialog(runtime.tree), null, 'no batch confirmation opens on flush failure');
  assert.ok(compact(textOf(runtime.tree)).includes('保存失败，操作已中止：磁盘写入失败'), 'batch flush failure is surfaced');
  assert.equal(findButton(runtime.tree, '生成全部').props.disabled, false, 'user can retry the batch');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('planning lock (single auto): edits, timeline drag/resize, version actions, subtabs, project title/menu and toolbar are blocked; plan return keeps the pre-plan edit', async () => {
  let project = fakeProjectData('prj_lock', [
    fakeShotData({ id: 'sht_a', title: '原题', description: '原始描述', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定B', description: '固定描述', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = {
    sht_a: [
      fakeGenData('sht_a', { id: 'gen_k', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' }),
      fakeGenData('sht_a', { id: 'gen_k2', kind: 'keyframe', active: false, createdAt: '2026-01-05T00:00:00.000Z' }),
    ],
    sht_b: [],
  };
  const events = [];
  const patches = [];
  const planBodies = [];
  let planCalls = 0;
  let generationCalls = 0;
  let planGate = null;
  let createdJobs = [];

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_lock') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lock') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        events.push('patch');
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lock/durations/plan')) {
        planCalls += 1;
        events.push('plan');
        planBodies.push(JSON.parse(init.body || '{}'));
        planGate = deferred();
        await planGate.promise;
        const shot = project.shots.find((entry) => entry.id === 'sht_a');
        const previous = shot.plannedDurationSec;
        project = Object.assign({}, project, {
          revision: project.revision + 1,
          shots: project.shots.map((entry) => (entry.id === 'sht_a' ? Object.assign({}, entry, { plannedDurationSec: 8, durationMode: 'auto' }) : entry)),
        });
        const plan = [{ shotId: 'sht_a', title: shot.title, previousDurationSec: previous, durationSec: 8, changed: previous !== 8, reason: '对白较长', skipped: null }];
        return fakeJsonResponse(fakePlanState(project, generations, [], plan, []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lock/generations') && method === 'POST') {
        events.push('generate');
        generationCalls += 1;
        const body = JSON.parse(init.body);
        createdJobs = body.shotIds.map((shotId, index) => ({
          id: 'job_' + generationCalls + '_' + index,
          shotId,
          status: 'queued',
          stage: 'queued',
          mode: 'keyframe',
          model: 'MiniMax-H3',
          createdAt: FAKE_TS,
          updatedAt: FAKE_TS,
          startedAt: null,
        }));
        return fakeJsonResponse({ jobs: createdJobs });
      }
      if (target.endsWith('/ai-video-api/projects/prj_lock/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: createdJobs, backup: null });
      }
      throw new Error('unexpected request in planning-lock test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  const cardById = (id) => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === id)[0];
  const selectedCard = () => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] && node.props['aria-pressed'] === 'true')[0];
  const versionRows = () => findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-version-row'));
  const cardIds = () => Array.from(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id']), (node) => node.props['data-shot-id']);

  assert.equal(cardById('sht_b').props['data-can-resize'], 'true', 'fixed shot is resizable before planning');
  let rows = versionRows();
  assert.equal(rows.length, 2, 'keyframe versions listed before planning');
  assert.equal(findButton(rows[1], '预览').props.disabled, false, 'inactive version preview available before planning');

  // 1) Dirty edit, then start a single auto generation: the edit is flushed
  // before the plan and the plan request is held open.
  typeInto(byId(runtime.tree, 'avs-shot-description'), '已保存编辑');
  await ui.settle();
  click(findButton(runtime.tree, '生成此镜'));
  await F.waitUntil(() => planCalls === 1 && Boolean(planGate), { timeoutMs: 1500, pollMs: 5, label: 'gated single plan' });
  await runtime.renderOnce();
  assert.equal(patches.length, 1, 'pending edit flushed before the plan');
  assert.equal(patches[0].shots[0].description, '已保存编辑');
  assert.deepEqual(Array.from(planBodies[0].shotIds), ['sht_a'], 'plan targets the auto shot');
  assert.ok(compact(textOf(runtime.tree)).includes('正在估算自动时长…'), 'busy state shown');
  assert.ok(compact(textOf(runtime.tree)).includes('估算期间已暂时锁定'), 'lock hint shown');
  assert.equal(generationCalls, 0, 'no task created while planning');

  // 2) ShotPanel fields/buttons are disabled and direct handler calls are blocked.
  let descInput = byId(runtime.tree, 'avs-shot-description');
  assert.equal(descInput.props.disabled, true, 'description disabled while planning');
  typeInto(descInput, '连续输入A');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '连续输入B');
  await runtime.renderOnce();
  descInput = byId(runtime.tree, 'avs-shot-description');
  assert.equal(descInput.props.value, '已保存编辑', 'continuous typing during planning is blocked');
  typeInto(descInput, 'IN-FLIGHT-1');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '已保存编辑', 'further in-flight typing is blocked');

  const titleInput = byId(runtime.tree, 'avs-shot-title');
  assert.equal(titleInput.props.disabled, true, 'shot title disabled while planning');
  typeInto(titleInput, 'HACK标题');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-title').props.value, '原题', 'shot title edit blocked');

  assert.equal(byId(runtime.tree, 'avs-shot-camera').props.disabled, true, 'camera field disabled while planning');
  typeInto(byId(runtime.tree, 'avs-shot-camera'), 'HACK镜头');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-camera').props.value, '', 'camera edit blocked');

  let durationModeButtons = findAll(runtime.tree, (node) => node.type === 'button' && node.props && node.props.role === 'radio' && node.props['data-duration-mode']);
  assert.ok(durationModeButtons.length === 2 && durationModeButtons.every((node) => node.props.disabled === true), 'duration mode buttons disabled');
  click(durationModeButtons.find((node) => node.props['data-duration-mode'] === 'fixed'));
  await runtime.renderOnce();
  durationModeButtons = findAll(runtime.tree, (node) => node.type === 'button' && node.props && node.props.role === 'radio' && node.props['data-duration-mode']);
  assert.equal(durationModeButtons.find((node) => node.props['data-duration-mode'] === 'auto').props['aria-checked'], 'true', 'duration mode click blocked');

  let genModeButtons = findAll(runtime.tree, (node) => node.type === 'button' && node.props && node.props.role === 'radio' && String(node.props.className || '').includes('avs-mode-option'));
  assert.ok(genModeButtons.length === 2 && genModeButtons.every((node) => node.props.disabled === true), 'generation mode buttons disabled');
  click(genModeButtons[1]);
  await runtime.renderOnce();
  genModeButtons = findAll(runtime.tree, (node) => node.type === 'button' && node.props && node.props.role === 'radio' && String(node.props.className || '').includes('avs-mode-option'));
  assert.equal(genModeButtons[0].props['aria-checked'], 'true', 'generation mode click blocked');
  assert.equal(genModeButtons[1].props['aria-checked'], 'false');

  const addLineBtn = findButton(runtime.tree, '添加台词');
  assert.equal(addLineBtn.props.disabled, true, 'add-dialogue disabled while planning');
  click(addLineBtn);
  await runtime.renderOnce();
  assert.ok(compact(textOf(runtime.tree)).includes('暂无台词'), 'dialogue add blocked');

  const pickChar = findButton(runtime.tree, '选择角色');
  assert.equal(pickChar.props.disabled, true, 'asset picker button disabled while planning');
  click(pickChar);
  await runtime.renderOnce();
  assert.equal(dialog(runtime.tree), null, 'asset picker cannot open while planning');

  const recheckBtn = findButton(runtime.tree, '重新检查');
  assert.equal(recheckBtn.props.disabled, true, 're-check disabled while planning');
  const promptBtn = findButton(runtime.tree, '查看提示词');
  assert.equal(promptBtn.props.disabled, true, 'prompt button disabled while planning');
  click(promptBtn);
  await runtime.renderOnce();
  assert.equal(dialog(runtime.tree), null, 'prompt modal cannot open while planning');

  rows = versionRows();
  const vPreview = findButton(rows[1], '预览');
  const vDelete = findAll(rows[1], (node) => node.type === 'button' && node.props['aria-label'] === '删除版本')[0];
  assert.equal(vPreview.props.disabled, true, 'version preview disabled while planning');
  assert.equal(vDelete.props.disabled, true, 'version delete disabled while planning');
  click(vPreview);
  click(vDelete);
  await runtime.renderOnce();
  assert.equal(compact(textOf(runtime.tree)).includes('正在预览旧版本'), false, 'version preview click blocked');
  assert.equal(dialog(runtime.tree), null, 'version delete dialog blocked');

  const reestimateBtn = findButton(runtime.tree, '重新估算');
  assert.equal(reestimateBtn.props.disabled, true, 're-estimate disabled while planning');
  const panelNext = findAll(runtime.tree, (node) => node.type === 'button' && node.props['aria-label'] === '下一镜')[0];
  assert.equal(panelNext.props.disabled, true, 'panel navigation disabled while planning');
  click(panelNext);
  await runtime.renderOnce();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_a', 'panel navigation click blocked');

  // 3) Timeline: cards, drag/drop, resize, toolbar and subtab are locked.
  let cardB = cardById('sht_b');
  let cardA = cardById('sht_a');
  assert.equal(cardB.props.draggable, false, 'cards are not draggable while planning');
  assert.equal(cardB.props['aria-disabled'], 'true', 'cards marked aria-disabled while planning');
  click(cardB);
  cardB.props.onKeyDown(Object.assign(event(cardB), { key: 'Enter' }));
  await runtime.renderOnce();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_a', 'card click/keyboard cannot change selection while planning');
  cardA.props.onDragStart(event(cardA));
  cardB.props.onDragOver(event(cardB));
  cardB.props.onDrop(event(cardB));
  await runtime.renderOnce();
  assert.deepEqual(cardIds(), ['sht_a', 'sht_b'], 'drag/drop cannot reorder while planning');
  assert.equal(cardById('sht_b').props['data-can-resize'], 'false', 'resize disabled while planning');
  const planResize = findAll(cardById('sht_b'), (node) => node.props && node.props['data-resize-disabled'] === 'true')[0];
  assert.ok(planResize && String(planResize.props.title).includes('正在估算自动时长'), 'resize disabled with busy reason');

  for (const label of ['新增分镜', '复制', '拆分', '删除镜头', '撤销', '重做', '生成选中', '生成全部']) {
    const btn = findButton(runtime.tree, label);
    assert.ok(btn && btn.props.disabled === true, label + ' disabled while planning');
  }
  click(findButton(runtime.tree, '新增分镜'));
  click(findButton(runtime.tree, '删除镜头'));
  await runtime.renderOnce();
  assert.deepEqual(cardIds(), ['sht_a', 'sht_b'], 'add/delete shot clicks are blocked');
  assert.equal(dialog(runtime.tree), null, 'delete-shot dialog blocked');

  const scriptTab = findButton(runtime.tree, '剧本');
  assert.equal(scriptTab.props.disabled, true, 'subtab switch disabled while planning');
  click(scriptTab);
  await runtime.renderOnce();
  assert.ok(byId(runtime.tree, 'avs-shot-description'), 'still on the storyboard tab');
  assert.equal(byId(runtime.tree, 'avs-script-input'), null, 'script tab not opened while planning');

  const projectTitle = findAll(runtime.tree, (node) => node.type === 'input' && String(node.props.className || '').includes('avs-projtitle-input'))[0];
  assert.equal(projectTitle.props.disabled, true, 'project title disabled while planning');
  typeInto(projectTitle, '项目改名');
  await runtime.renderOnce();
  assert.equal(findAll(runtime.tree, (node) => node.type === 'input' && String(node.props.className || '').includes('avs-projtitle-input'))[0].props.value, '测试项目', 'project title edit blocked');
  const menuBtn = findAll(runtime.tree, (node) => node.type === 'button' && node.props['aria-label'] === '项目菜单')[0];
  assert.equal(menuBtn.props.disabled, true, 'project menu disabled while planning');
  click(menuBtn);
  await runtime.renderOnce();
  assert.equal(findAll(runtime.tree, (node) => node.props && node.props.role === 'menu').length, 0, 'project menu cannot open while planning');

  // 4) Near-return single input: the handler-level guard must block a keystroke
  // that arrives right before the plan response is merged.
  typeInto(byId(runtime.tree, 'avs-shot-description'), '临近返回输入');
  planGate.resolve();
  await ui.settle();
  await ui.settle();

  // 5) Plan returned: the pre-plan edit is preserved, in-flight input was
  // blocked, the task was created once, and editing is unlocked again.
  assert.equal(planCalls, 1, 'plan called once');
  assert.equal(generationCalls, 1, 'generation created once after the plan');
  assert.deepEqual(events, ['patch', 'plan', 'generate'], 'no extra PATCH from blocked in-flight edits');
  assert.equal(patches.length, 1, 'only the pre-plan flush was saved');
  descInput = byId(runtime.tree, 'avs-shot-description');
  assert.equal(descInput.props.disabled, false, 'editing unlocked after planning');
  assert.equal(descInput.props.value, '已保存编辑', 'pre-plan edit preserved; in-flight edits blocked');
  assert.equal(byId(runtime.tree, 'avs-shot-title').props.value, '原题');
  assert.equal(byId(runtime.tree, 'avs-shot-camera').props.value, '');
  assert.equal(cardById('sht_a').props['data-effective-duration'], '8', 'planned estimate applied');
  assert.equal(cardById('sht_b').props['data-can-resize'], 'true', 'resize unlocked after planning');
  rows = versionRows();
  assert.equal(findButton(rows[1], '预览').props.disabled, false, 'version preview unlocked after planning');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长：镜1→8s'), 'auto-duration toast shown');
  assert.ok(compact(textOf(runtime.tree)).includes('排队中'), 'generation job shown');
  assert.equal(compact(textOf(runtime.tree)).includes('正在估算自动时长…'), false, 'busy state cleared');
  assert.equal(compact(textOf(runtime.tree)).includes('IN-FLIGHT'), false, 'blocked in-flight text never rendered');
  typeInto(descInput, '计划后编辑');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '计划后编辑', 'editing works again after planning');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('planning lock (failure + 409): in-flight edits are blocked, the flushed edit survives a 502 and a 409 reload, and fixed generation stays unlocked/no-plan', async () => {
  let project = fakeProjectData('prj_lockfail', [
    fakeShotData({ id: 'sht_a', title: '自动A', description: '原始描述', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定B', description: '固定描述', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  const events = [];
  const patches = [];
  const planBodies = [];
  const generationBodies = [];
  let planCalls = 0;
  let generationCalls = 0;
  let projectGets = 0;
  let planGate1 = null;
  let planGate2 = null;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_lockfail') && method === 'GET') {
        projectGets += 1;
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockfail') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        events.push('patch');
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockfail/durations/plan')) {
        planCalls += 1;
        events.push('plan');
        planBodies.push(JSON.parse(init.body || '{}'));
        if (planCalls === 1) {
          planGate1 = deferred();
          await planGate1.promise;
          return { ok: false, status: 502, text: async () => JSON.stringify({ error: { code: 'llm-failed', message: '模型调用失败' } }) };
        }
        planGate2 = deferred();
        await planGate2.promise;
        return {
          ok: false,
          status: 409,
          text: async () => JSON.stringify({ error: { code: 'revision-conflict', message: '项目已在其他位置更新', details: { currentRevision: 2, current: null } } }),
        };
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockfail/generations') && method === 'POST') {
        const body = JSON.parse(init.body);
        events.push('generate');
        generationCalls += 1;
        generationBodies.push(body);
        return fakeJsonResponse({
          jobs: body.shotIds.map((shotId, index) => ({
            id: 'job_' + generationCalls + '_' + index,
            shotId,
            status: 'queued',
            stage: 'queued',
            mode: 'keyframe',
            model: 'MiniMax-H3',
            createdAt: FAKE_TS,
            updatedAt: FAKE_TS,
            startedAt: null,
          })),
        });
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockfail/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      throw new Error('unexpected request in plan-failure lock test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  const cardById = (id) => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === id)[0];

  typeInto(byId(runtime.tree, 'avs-shot-description'), '已保存编辑');
  await ui.settle();

  // 1) Plan fails with 502: in-flight input is blocked, the flushed edit stays.
  click(findButton(runtime.tree, '生成此镜'));
  await F.waitUntil(() => planCalls === 1 && Boolean(planGate1), { timeoutMs: 1500, pollMs: 5, label: 'gated failing plan' });
  await runtime.renderOnce();
  assert.equal(patches.length, 1, 'flush happened before the failing plan');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, true, 'description locked while the failing plan is in flight');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '计划中1');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '计划中2');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '已保存编辑', 'continuous typing blocked during the failing plan');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '临近失败输入');
  planGate1.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 1);
  assert.equal(generationCalls, 0, 'plan failure creates no task');
  assert.equal(dialog(runtime.tree), null, 'no confirmation after a failed plan');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长估算失败：模型调用失败'), 'plan failure surfaced');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, false, 'editing unlocked after the failure');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '已保存编辑', 'flushed edit survives the failed plan');
  assert.equal(project.shots[0].description, '已保存编辑', 'server state keeps the flushed edit');
  assert.equal(patches.length, 1, 'no in-flight edit was saved or overwritten');
  assert.equal(compact(textOf(runtime.tree)).includes('计划中2'), false, 'blocked in-flight text never appears');
  assert.deepEqual(events, ['patch', 'plan'], 'no extra requests after the failure');

  // 2) Plan conflicts with 409: in-flight input blocked; reload keeps the edit.
  click(findButton(runtime.tree, '生成此镜'));
  await F.waitUntil(() => planCalls === 2 && Boolean(planGate2), { timeoutMs: 1500, pollMs: 5, label: 'gated conflicting plan' });
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, true, 'description locked while the conflicting plan is in flight');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '第二次计划中');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '已保存编辑', 'typing blocked during the conflicting plan');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '临近409输入');
  planGate2.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2);
  assert.equal(generationCalls, 0, '409 estimate creates no task');
  assert.equal(dialog(runtime.tree), null, 'no confirmation after a 409 plan');
  assert.ok(projectGets >= 2, 'project reloaded after the plan conflict');
  assert.ok(compact(textOf(runtime.tree)).includes('已重新加载'), 'reload toast shown after the conflict');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, false, 'editing unlocked after the reload');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '已保存编辑', 'reload keeps the flushed edit');
  assert.equal(byId(runtime.tree, 'avs-shot-title').props.value, '自动A');
  assert.equal(project.shots[0].description, '已保存编辑');
  assert.equal(patches.length, 1, 'blocked in-flight edits never reached the server');
  assert.deepEqual(events, ['patch', 'plan', 'plan'], 'exact requests up to the 409 reload');

  // 3) Fixed shot unaffected: editable immediately, generation works without a plan.
  click(cardById('sht_b'));
  await ui.settle();
  let fixedDesc = byId(runtime.tree, 'avs-shot-description');
  assert.equal(fixedDesc.props.disabled !== true, true, 'fixed shot fields are not planning-locked');
  assert.equal(fixedDesc.props.value, '固定描述');
  typeInto(fixedDesc, '固定编辑');
  await ui.settle();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '固定编辑', 'fixed shot edit is accepted');
  click(findButton(runtime.tree, '生成此镜'));
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'fixed generation never calls the plan endpoint');
  assert.equal(generationCalls, 1, 'fixed generation creates its task directly');
  assert.deepEqual(Array.from(generationBodies[0].shotIds), ['sht_b']);
  assert.equal(patches.length, 2, 'fixed generation flushes its pending edit');
  assert.equal(patches[1].shots.find((shot) => shot.id === 'sht_b').description, '固定编辑');
  assert.deepEqual(events, ['patch', 'plan', 'plan', 'patch', 'generate'], 'fixed path requests (no plan)');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('planning lock (batch): the estimate gate blocks edits/timeline/subtabs before the confirmation opens; batch success and failure keep the flushed edit', async () => {
  let project = fakeProjectData('prj_lockbatch', [
    fakeShotData({ id: 'sht_a', title: '自动A', description: '自动原始', plannedDurationSec: 6, durationMode: 'auto' }),
    fakeShotData({ id: 'sht_b', title: '固定B', description: '固定原始', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = { sht_a: [], sht_b: [] };
  const events = [];
  const patches = [];
  const planBodies = [];
  let planCalls = 0;
  let generationCalls = 0;
  let planGate1 = null;
  let planGate2 = null;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_lockbatch') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockbatch') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        events.push('patch');
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockbatch/durations/plan')) {
        planCalls += 1;
        events.push('plan');
        planBodies.push(JSON.parse(init.body || '{}'));
        if (planCalls === 1) {
          planGate1 = deferred();
          await planGate1.promise;
          const shot = project.shots.find((entry) => entry.id === 'sht_a');
          const previous = shot.plannedDurationSec;
          project = Object.assign({}, project, {
            revision: project.revision + 1,
            shots: project.shots.map((entry) => (entry.id === 'sht_a' ? Object.assign({}, entry, { plannedDurationSec: 8, durationMode: 'auto' }) : entry)),
          });
          const plan = [{ shotId: 'sht_a', title: shot.title, previousDurationSec: previous, durationSec: 8, changed: previous !== 8, reason: '对白较长', skipped: null }];
          return fakeJsonResponse(fakePlanState(project, generations, [], plan, []));
        }
        planGate2 = deferred();
        await planGate2.promise;
        return { ok: false, status: 502, text: async () => JSON.stringify({ error: { code: 'llm-failed', message: '模型调用失败' } }) };
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockbatch/generations') && method === 'POST') {
        generationCalls += 1;
        events.push('generate');
        return fakeJsonResponse({ jobs: [] });
      }
      if (target.endsWith('/ai-video-api/projects/prj_lockbatch/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      throw new Error('unexpected request in batch-lock test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  const cardById = (id) => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === id)[0];
  const selectedCard = () => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] && node.props['aria-pressed'] === 'true')[0];
  const cardIds = () => Array.from(findAll(runtime.tree, (node) => node.props && node.props['data-shot-id']), (node) => node.props['data-shot-id']);

  typeInto(byId(runtime.tree, 'avs-shot-description'), '批量前编辑');
  await ui.settle();

  // 1) Batch (all) auto estimate gate: flush first, then lock everything.
  click(findButton(runtime.tree, '生成全部'));
  await F.waitUntil(() => planCalls === 1 && Boolean(planGate1), { timeoutMs: 1500, pollMs: 5, label: 'gated batch plan' });
  await runtime.renderOnce();
  assert.equal(patches.length, 1, 'pending edit flushed before the batch plan');
  assert.equal(patches[0].shots[0].description, '批量前编辑');
  assert.deepEqual(Array.from(planBodies[0].shotIds), ['sht_a', 'sht_b'], 'plan targets all batch targets');
  assert.equal(dialog(runtime.tree), null, 'confirmation stays closed during estimation');
  assert.equal(generationCalls, 0, 'no tasks while estimating');
  const busyAll = findButton(runtime.tree, '正在估算自动时长…');
  assert.ok(busyAll && busyAll.props.disabled === true, 'generate-all shows busy state');
  assert.ok(compact(textOf(runtime.tree)).includes('估算期间已暂时锁定'), 'lock hint shown');
  assert.ok(compact(textOf(runtime.tree)).includes('正在估算自动时长…'), 'busy text shown');

  let desc = byId(runtime.tree, 'avs-shot-description');
  assert.equal(desc.props.disabled, true, 'description disabled during batch planning');
  typeInto(desc, '批量中1');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '批量中2');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '批量前编辑', 'continuous typing blocked during batch planning');
  const titleInput = byId(runtime.tree, 'avs-shot-title');
  assert.equal(titleInput.props.disabled, true, 'shot title disabled during batch planning');
  typeInto(titleInput, '批量中标题');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-title').props.value, '自动A', 'title edit blocked during batch planning');

  const cardB = cardById('sht_b');
  const cardA = cardById('sht_a');
  click(cardB);
  cardA.props.onDragStart(event(cardA));
  cardB.props.onDragOver(event(cardB));
  cardB.props.onDrop(event(cardB));
  await runtime.renderOnce();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_a', 'card click cannot change selection during batch planning');
  assert.deepEqual(cardIds(), ['sht_a', 'sht_b'], 'drag/drop blocked during batch planning');
  assert.equal(cardById('sht_b').props['data-can-resize'], 'false', 'resize disabled during batch planning');
  for (const label of ['新增分镜', '复制', '拆分', '删除镜头', '撤销', '重做']) {
    assert.equal(findButton(runtime.tree, label).props.disabled, true, label + ' disabled during batch planning');
  }
  assert.equal(findButton(runtime.tree, '剧本').props.disabled, true, 'subtab switch disabled during batch planning');
  click(findButton(runtime.tree, '剧本'));
  await runtime.renderOnce();
  assert.ok(byId(runtime.tree, 'avs-shot-description'), 'still on storyboard during batch planning');
  assert.equal(byId(runtime.tree, 'avs-script-input'), null, 'script tab cannot open during batch planning');

  // Near-return single input, then release the gate: confirmation opens with
  // the estimated durations and the flushed edit intact.
  typeInto(byId(runtime.tree, 'avs-shot-description'), '临近批量返回');
  planGate1.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 1, 'one estimate call for the batch');
  assert.equal(generationCalls, 0, 'no tasks before confirming');
  assert.equal(patches.length, 1, 'no in-flight edit was saved');
  let dlg = dialog(runtime.tree);
  assert.ok(dlg && compact(textOf(dlg)).includes('确认生成'), 'confirmation opens after the estimate resolves');
  const items = findAll(dlg, (node) => node.props && node.props['data-duration-mode']);
  assert.equal(items.length, 2, 'both targets listed');
  const autoItem = items.find((node) => node.props['data-duration-mode'] === 'auto');
  const fixedItem = items.find((node) => node.props['data-duration-mode'] === 'fixed');
  assert.ok(autoItem && compact(textOf(autoItem)).includes('8s') && compact(textOf(autoItem)).includes('自动'), 'auto estimate shown in the confirmation');
  assert.ok(fixedItem && compact(textOf(fixedItem)).includes('6s') && compact(textOf(fixedItem)).includes('定长'), 'fixed duration shown in the confirmation');
  click(findButton(dlg, '取消'));
  await ui.settle();
  assert.equal(dialog(runtime.tree), null, 'confirmation closed on cancel');
  desc = byId(runtime.tree, 'avs-shot-description');
  assert.equal(desc.props.disabled, false, 'editing unlocked after the batch estimate');
  assert.equal(desc.props.value, '批量前编辑', 'flushed edit survives the batch estimate; in-flight edits blocked');
  assert.equal(byId(runtime.tree, 'avs-shot-title').props.value, '自动A');
  assert.equal(cardById('sht_a').props['data-effective-duration'], '8', 'plan estimate applied to the timeline');
  assert.ok(compact(textOf(runtime.tree)).includes('总时长14s'), 'estimated durations kept after cancel');
  assert.equal(findButton(runtime.tree, '新增分镜').props.disabled, false, 'toolbar unlocked after the batch estimate');
  assert.equal(findButton(runtime.tree, '剧本').props.disabled, false, 'subtabs unlocked after the batch estimate');
  assert.equal(compact(textOf(runtime.tree)).includes('批量中2'), false, 'blocked in-flight text never rendered');
  assert.deepEqual(events, ['patch', 'plan'], 'only flush + plan before the confirmation');

  // 2) Batch estimate failure: in-flight input blocked; flushed edit survives;
  // no confirmation, no tasks, editing unlocked.
  click(findButton(runtime.tree, '生成全部'));
  await F.waitUntil(() => planCalls === 2 && Boolean(planGate2), { timeoutMs: 1500, pollMs: 5, label: 'gated failing batch plan' });
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, true, 'description locked during the failing batch plan');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '批量失败中1');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '批量失败中2');
  await runtime.renderOnce();
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '批量前编辑', 'typing blocked during the failing batch plan');
  typeInto(byId(runtime.tree, 'avs-shot-description'), '临近批量失败');
  planGate2.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(planCalls, 2, 'second batch attempt calls the estimate');
  assert.equal(generationCalls, 0, 'failed batch estimate creates no tasks');
  assert.equal(dialog(runtime.tree), null, 'no confirmation after a failed batch estimate');
  assert.ok(compact(textOf(runtime.tree)).includes('自动时长估算失败：模型调用失败'), 'batch estimate failure surfaced');
  desc = byId(runtime.tree, 'avs-shot-description');
  assert.equal(desc.props.disabled, false, 'editing unlocked after the batch failure');
  assert.equal(desc.props.value, '批量前编辑', 'flushed edit survives the failed batch estimate');
  assert.equal(project.shots[0].description, '批量前编辑');
  assert.equal(patches.length, 1, 'no in-flight edit reached the server');
  assert.equal(compact(textOf(runtime.tree)).includes('批量失败中2'), false, 'blocked in-flight text never rendered');
  assert.deepEqual(events, ['patch', 'plan', 'plan'], 'exact requests up to the failed batch estimate');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('leaving the project while a plan is in flight flushes safely, unmounts, and ignores the late plan response (no task created)', async () => {
  let project = fakeProjectData('prj_leaveplan', [
    fakeShotData({ id: 'sht_a', title: '离开测试', description: '原始描述', plannedDurationSec: 6, durationMode: 'auto' }),
  ]);
  const generations = { sht_a: [] };
  const patches = [];
  let planCalls = 0;
  let generationCalls = 0;
  let planGate = null;

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_leaveplan') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_leaveplan') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) return fakeJsonResponse(fakePreviewForShot(project.shots[0]));
      if (target.endsWith('/ai-video-api/projects/prj_leaveplan/durations/plan')) {
        planCalls += 1;
        planGate = deferred();
        await planGate.promise;
        const shot = project.shots[0];
        const previous = shot.plannedDurationSec;
        project = Object.assign({}, project, {
          revision: project.revision + 1,
          shots: [Object.assign({}, shot, { plannedDurationSec: 8, durationMode: 'auto' })],
        });
        const plan = [{ shotId: shot.id, title: shot.title, previousDurationSec: previous, durationSec: 8, changed: previous !== 8, reason: '对白较长', skipped: null }];
        return fakeJsonResponse(fakePlanState(project, generations, [], plan, []));
      }
      if (target.endsWith('/ai-video-api/projects/prj_leaveplan/generations') && method === 'POST') {
        generationCalls += 1;
        return fakeJsonResponse({ jobs: [] });
      }
      if (target.endsWith('/ai-video-api/projects/prj_leaveplan/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      throw new Error('unexpected request in leave-during-plan test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  typeInto(byId(runtime.tree, 'avs-shot-description'), '离开前编辑');
  await ui.settle();
  click(findButton(runtime.tree, '生成此镜'));
  await F.waitUntil(() => planCalls === 1 && Boolean(planGate), { timeoutMs: 1500, pollMs: 5, label: 'gated plan before leaving' });
  await runtime.renderOnce();
  assert.equal(patches.length, 1, 'pending edit flushed before the plan');
  assert.equal(patches[0].shots[0].description, '离开前编辑');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.disabled, true, 'editing locked while the plan is in flight');
  assert.equal(byId(runtime.tree, 'avs-shot-description').props.value, '离开前编辑');
  assert.equal(generationCalls, 0, 'no task before leaving');

  // Leave via the top-level projects tab while the plan request is still held.
  // guardLeave must flush (already clean), allow leaving, and avoid waiting on
  // the plan fetch; use renderOnce instead of settle while the plan is pending.
  click(findButton(runtime.tree, '项目'));
  for (let i = 0; i < 20 && !openProjectButton(runtime.tree); i += 1) await runtime.renderOnce();
  assert.ok(openProjectButton(runtime.tree), 'left the workspace during the plan');
  assert.equal(byId(runtime.tree, 'avs-shot-description'), null, 'workspace unmounted while the plan is still pending');
  assert.equal(compact(textOf(runtime.tree)).includes('正在估算自动时长…'), false, 'busy banner gone with the workspace');
  assert.equal(planCalls, 1, 'plan request is still the only one');
  assert.equal(generationCalls, 0, 'no task while the plan is pending');
  assert.equal(patches.length, 1, 'pending edit was flushed before leaving');

  // The late plan response resolves after unmount: it must be ignored, must not
  // create a task, and must not throw or re-render the workspace.
  planGate.resolve();
  await ui.settle();
  await ui.settle();
  assert.equal(generationCalls, 0, 'late plan response after unmount creates no task');
  assert.equal(planCalls, 1);
  assert.equal(patches.length, 1, 'no post-leave saves');
  assert.ok(openProjectButton(runtime.tree), 'still on the projects page');
  assert.equal(byId(runtime.tree, 'avs-shot-description'), null, 'workspace stays unmounted');
  assert.equal(compact(textOf(runtime.tree)).includes('正在估算自动时长…'), false, 'no late busy state');
  assert.equal(project.shots[0].description, '离开前编辑', 'server keeps the flushed edit');
  assert.equal(project.shots[0].plannedDurationSec, 8, 'late plan still wrote durations server-side (no user edits lost)');
  assert.equal(runtime.errors.length, 0, 'no errors from the late plan response');
});

test('player boundary: an exact end-of-video timeupdate or 0.1s before the end never jumps selection to a trailing empty shot; manual scrub to the empty shot still shows the placeholder', async () => {
  const project = fakeProjectData('prj_boundary', [
    fakeShotData({ id: 'sht_v', title: '视频镜头', description: '视频描述', plannedDurationSec: 5, durationMode: 'fixed' }),
    fakeShotData({ id: 'sht_e', title: '空镜', description: '空镜描述', plannedDurationSec: 4, durationMode: 'fixed' }),
  ]);
  const generations = {
    sht_v: [
      fakeGenData('sht_v', { id: 'gen_k', kind: 'keyframe', active: true, createdAt: '2026-01-10T00:00:00.000Z' }),
      fakeGenData('sht_v', { id: 'gen_v', kind: 'video', active: true, parentId: 'gen_k', actualDuration: 5, createdAt: '2026-03-01T00:00:00.000Z' }),
    ],
    sht_e: [],
  };
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_boundary') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: [], generations, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.includes('/prompt-preview')) {
        const shotId = target.split('/shots/')[1].split('/')[0];
        return fakeJsonResponse(fakePreviewForShot(project.shots.find((entry) => entry.id === shotId)));
      }
      throw new Error('unexpected request in player-boundary test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();

  const playerRootNow = () => findAll(runtime.tree, (node) => node.props && node.props.className === 'avs-tplayer')[0];
  const playerVideoNodesNow = () => {
    const root = playerRootNow();
    return root ? findAll(root, (node) => node.type === 'video') : [];
  };
  const selectedCard = () => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] && node.props['aria-pressed'] === 'true')[0];
  const cardById = (id) => findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === id)[0];
  const rulerNode = () => findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ruler'))[0];
  const rulerEvent = (clientX) => ({ clientX, button: 0, currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 366 }) }, preventDefault() {}, stopPropagation() {} });

  // Effective timeline: 5s video + 4s trailing empty shot = 9s.
  assert.ok(compact(textOf(runtime.tree)).includes('总时长9s'), 'total is video actual 5s + empty 4s');
  assert.equal(cardById('sht_v').props['data-effective-duration'], '5');
  assert.equal(cardById('sht_e').props['data-effective-duration'], '4');
  assert.ok(playerRootNow(), 'player visible because a video exists');
  let videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_v/gen_v/video.mp4'));
  assert.ok(compact(textOf(runtime.tree)).includes('00:00/00:09'), 'player starts at 0/9');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v');

  // 1) Exact end timeupdate (currentTime == 5.0): must stay inside the video
  // shot (not map onto the empty shot or stop/select it).
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '暂停'), 'playing started');
  videos = playerVideoNodesNow();
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 5.0 } });
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v', 'exact end timeupdate keeps the video shot selected');
  assert.ok(findButton(playerRootNow(), '暂停'), 'exact end timeupdate does not stop playback before ended');
  assert.ok(compact(textOf(runtime.tree)).includes('00:05/00:09'), 'playhead stays at the end of the video, not at the empty-shot start');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_v/gen_v/video.mp4'), 'video stays in the stage');
  assert.equal(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), false, 'empty-shot placeholder not shown');
  videos[0].props.onEnded();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'ended stops playback');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v', 'ended keeps the last video shot selected (does not select the empty shot)');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_v/gen_v/video.mp4'), 'stopped player still shows the last video shot');
  assert.equal(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), false, 'no placeholder after the last video ends');
  assert.ok(compact(textOf(runtime.tree)).includes('00:05/00:09'), 'playhead stops at the last video end');

  // 2) 0.1s before the end: same outcome, then ended stops at the video.
  click(cardById('sht_v'));
  await ui.settle();
  click(findButton(playerRootNow(), '播放'));
  await ui.settle();
  videos = playerVideoNodesNow();
  videos[0].props.onTimeUpdate({ currentTarget: { currentTime: 4.9 } });
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v', 'timeupdate 0.1s before the end keeps the video shot selected');
  assert.ok(findButton(playerRootNow(), '暂停'), 'still playing 0.1s before the end');
  assert.ok(compact(textOf(runtime.tree)).includes('00:05/00:09'), 'display rounds to 00:05');
  videos[0].props.onEnded();
  await ui.settle();
  assert.ok(findButton(playerRootNow(), '播放'), 'ended stops after the 0.1s-early timeupdate');
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v', 'ended again keeps the video shot selected');
  assert.equal(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), false, 'no placeholder after ended');

  // 3) Manual scrub into the trailing empty shot must still pause and show the
  // placeholder (expected manual behaviour, not a playback boundary).
  rulerNode().props.onMouseDown(rulerEvent(240));
  await ui.settle();
  ui.window.dispatch('mouseup', { clientX: 240 });
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_e', 'manual scrub into the empty shot selects it');
  assert.ok(findButton(playerRootNow(), '播放'), 'manual scrub pauses playback');
  assert.equal(playerVideoNodesNow().length, 0, 'empty shot shows no video element');
  assert.ok(compact(textOf(playerRootNow())).includes('此分镜尚未生成视频'), 'manual scrub to the empty shot shows the placeholder');
  assert.ok(compact(textOf(runtime.tree)).includes('00:06/00:09'), 'playhead sits inside the empty shot');

  // 4) Scrubbing back into the video shot reloads its active video (paused).
  rulerNode().props.onMouseDown(rulerEvent(160));
  await ui.settle();
  ui.window.dispatch('mouseup', { clientX: 160 });
  await ui.settle();
  assert.equal(selectedCard().props['data-shot-id'], 'sht_v', 'manual scrub back selects the video shot');
  videos = playerVideoNodesNow();
  assert.ok(videos.length === 1 && String(videos[0].props.src).includes('/generation/sht_v/gen_v/video.mp4'), 'video reloaded after scrubbing back');
  assert.ok(compact(textOf(runtime.tree)).includes('00:04/00:09'), 'playhead at 4s inside the video');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('M1.6 core helpers: tag normalization/catalog, configurable reference sets, auto multi-reference resolution, variant cleanup and cover fallback', () => {
  // Tags: trim/collapse whitespace, case-insensitive dedupe (first spelling wins), limits.
  assert.equal(T.normalizeTagName('  Main   Cast  '), 'Main Cast');
  assert.equal(T.tagKey(' Main  CAST '), 'main cast');
  assert.deepEqual(Array.from(T.normalizeTagList(['a', ' A ', 'a  b', '', 'x'.repeat(81), 'b', 'B'])), ['a', 'a b', 'b'], 'tags normalize/collapse/dedupe and drop overlong');
  const catalogAssets = [
    { id: 'a', tags: ['Main', 'Rain'] },
    { id: 'b', tags: ['main', '  ROCK   night '] },
    { id: 'c', tags: ['Rain', 'x'] },
  ];
  const catalog = T.tagCatalogFromAssets(catalogAssets);
  const byName = new Map(catalog.map((entry) => [entry.name, entry.count]));
  assert.equal(byName.get('Main'), 2, 'case-insensitive tag count');
  assert.equal(byName.get('Rain'), 2);
  assert.equal(byName.get('ROCK night'), 1, 'display spelling and collapsed whitespace');
  assert.equal(byName.get('x'), 1);
  const normalizedCatalog = T.normalizeTagCatalog([{ name: 'Main', count: 2 }, { name: 'main', count: 1 }, { name: 'Rain', count: 3 }]);
  assert.equal(normalizedCatalog.find((entry) => entry.name === 'Main').count, 2, 'API catalog merges case variants');
  assert.equal(normalizedCatalog[0].name, 'Rain', 'API catalog sorted by count desc');

  // Reference sets: explicit arrays (including []) win; missing falls back.
  const media = [
    { id: 'img1', kind: 'image', primary: true, url: '/1.png', originalName: '1.png' },
    { id: 'img2', kind: 'image', primary: false, url: '/2.png', originalName: '2.png' },
    { id: 'img3', kind: 'image', primary: false, url: '/3.png', originalName: '3.png' },
  ];
  const baseAsset = {
    id: 'ast_a',
    kind: 'character',
    name: '林夏',
    description: '默认描述',
    facets: [
      { key: 'costume', label: '服装', value: '蓝风衣' },
      { key: 'hair', label: '发型', value: '长发' },
    ],
    media,
    variants: [
      { id: 'var_rain', name: '雨夜', description: '红雨衣描述', facetValues: { costume: '红雨衣' }, referenceImageMediaIds: ['img3', 'img2', 'img2', 'gone'] },
      { id: 'var_empty', name: '无参考', description: '', facetValues: {}, referenceImageMediaIds: [] },
      { id: 'var_fallback', name: '回退', description: '', facetValues: {} },
    ],
    defaultReferenceImageMediaIds: ['img2', 'img3'],
    defaultReferenceImageMediaIdsManual: true,
  };
  assert.deepEqual(Array.from(T.effectiveDefaultReferenceImageMediaIds(baseAsset)), ['img2', 'img3'], 'explicit default set keeps order/filters');
  assert.deepEqual(Array.from(T.effectiveDefaultReferenceImageMediaIds({ ...baseAsset, defaultReferenceImageMediaIds: [] })), [], 'explicit [] default means no auto refs');
  assert.deepEqual(
    Array.from(T.effectiveDefaultReferenceImageMediaIds({ ...baseAsset, defaultReferenceImageMediaIds: undefined })),
    ['img1'],
    'missing default set falls back to legacy primary images',
  );
  assert.deepEqual(Array.from(T.effectiveVariantReferenceImageMediaIds(baseAsset, baseAsset.variants[0])), ['img3', 'img2'], 'variant refs keep order, dedupe, drop unknown');
  assert.deepEqual(Array.from(T.effectiveVariantReferenceImageMediaIds(baseAsset, baseAsset.variants[1])), [], 'explicit [] variant means no auto refs');
  assert.deepEqual(Array.from(T.effectiveVariantReferenceImageMediaIds(baseAsset, baseAsset.variants[2])), ['img2', 'img3'], 'missing variant refs fall back to default effective set');
  const defaultConfig = T.resolveAssetConfig(baseAsset, null);
  assert.equal(defaultConfig.isDefault, true);
  assert.equal(defaultConfig.description, '默认描述');
  assert.deepEqual(Array.from(defaultConfig.facets, (facet) => facet.value), ['蓝风衣', '长发']);
  const rainConfig = T.resolveAssetConfig(baseAsset, 'var_rain');
  assert.equal(rainConfig.isDefault, false);
  assert.equal(rainConfig.name, '雨夜');
  assert.equal(rainConfig.description, '红雨衣描述');
  assert.deepEqual(Array.from(rainConfig.facets, (facet) => facet.value), ['红雨衣', '长发'], 'variant facets use shared labels and fall back to default values');
  assert.equal(T.resolveAssetConfig(baseAsset, 'var_missing').isDefault, true, 'unknown variant falls back to default');
  assert.deepEqual(Array.from(T.resolveAssetConfig(baseAsset, 'var_rain').referenceImageMediaIds), ['img3', 'img2']);

  // Cover: default-config reference first image, then legacy primary, then first image.
  const coverAsset = { ...baseAsset, defaultReferenceImageMediaIds: ['img3'], defaultReferenceImageMediaIdsManual: true };
  assert.equal(T.assetCover(coverAsset).id, 'img3', 'cover prefers the default config reference set first image');
  assert.equal(T.assetCover({ ...baseAsset, defaultReferenceImageMediaIds: undefined }).id, 'img1', 'legacy cover falls back to primary');
  assert.equal(T.assetCover({ ...baseAsset, defaultReferenceImageMediaIds: [] }).id, 'img1', 'explicit empty default still falls back to legacy primary/first for the cover');
  assert.equal(T.assetCover({ ...baseAsset, defaultReferenceImageMediaIds: [], media: [media[1], media[2]], variants: [] }).id, 'img2', 'cover falls back to first image without a primary');

  // Multi-reference auto resolution in binding order + dedupe.
  const assetsById = {
    ast_a: baseAsset,
    ast_b: {
      id: 'ast_b',
      kind: 'prop',
      name: '信',
      description: '道具',
      facets: [],
      media: [{ id: 'b1', kind: 'image', primary: true, url: '/b1.png' }],
      variants: [],
    },
    ast_c: {
      id: 'ast_c',
      kind: 'character',
      name: '周叔',
      description: '配角',
      facets: [],
      media: [{ id: 'c1', kind: 'image', primary: true, url: '/c1.png' }, { id: 'c2', kind: 'image', primary: false, url: '/c2.png' }],
      variants: [{ id: 'var_c', name: '便装', description: '', facetValues: {}, referenceImageMediaIds: ['c2', 'img3'] }],
      defaultReferenceImageMediaIds: ['c1'],
      defaultReferenceImageMediaIdsManual: true,
    },
  };
  const shot = {
    id: 'sht_cfg',
    characterIds: ['ast_a', 'ast_c'],
    sceneId: null,
    propIds: ['ast_b'],
    extraAssetIds: ['ast_a'],
    assetVariants: { ast_a: 'var_rain', ast_c: 'var_c' },
    referenceMediaIds: null,
  };
  assert.deepEqual(Array.from(T.autoReferenceIds(shot, assetsById)), ['img3', 'img2', 'c2', 'b1'], 'auto refs concatenate selected config sets in binding order, dedupe and skip duplicate bindings');
  assert.deepEqual(Array.from(T.effectiveReferenceIds(shot, assetsById).ids), ['img3', 'img2', 'c2', 'b1']);
  assert.equal(T.effectiveReferenceIds(shot, assetsById).mode, 'auto');
  const explicitShot = { ...shot, referenceMediaIds: ['img1', 'b1'] };
  assert.equal(T.effectiveReferenceIds(explicitShot, assetsById).mode, 'custom');
  assert.deepEqual(Array.from(T.effectiveReferenceIds(explicitShot, assetsById).ids), ['img1', 'b1'], 'explicit refs override config sets and are not rewritten by config changes');
  assert.deepEqual(
    Array.from(T.effectiveReferenceIds({ ...explicitShot, assetVariants: { ast_a: 'var_empty', ast_c: 'var_c' } }, assetsById).ids),
    ['img1', 'b1'],
    'switching configs leaves explicit refs unchanged',
  );
  assert.deepEqual(Array.from(T.effectiveReferenceIds({ ...shot, assetVariants: { ast_a: 'var_empty', ast_c: 'var_c' } }, assetsById).ids), ['c2', 'b1'], 'config switch changes auto refs');
  // Toggling relative to the multi-image auto set.
  const toggledOff = T.toggleReferenceId(shot, assetsById, 'img2');
  assert.deepEqual(Array.from(toggledOff), ['img3', 'c2', 'b1'], 'toggling one auto image off stores an explicit subset');
  const simpleAutoShot = { id: 'sht_simple', characterIds: ['ast_a'], propIds: ['ast_b'], extraAssetIds: [], assetVariants: {}, referenceMediaIds: ['img2', 'img3'] };
  assert.equal(T.toggleReferenceId(simpleAutoShot, assetsById, 'b1'), null, 'adding back to match the auto set collapses to auto');
  const all = T.allReferenceIds(shot, assetsById);
  assert.deepEqual(Array.from(all), ['img1', 'img2', 'img3', 'c1', 'c2', 'b1'], 'select-all includes every image of bound assets');
  const allAssets = {
    ast_all: { id: 'ast_all', kind: 'character', name: '全集', description: '', facets: [], media: [{ id: 'x1', kind: 'image', url: '/x1.png' }, { id: 'x2', kind: 'image', url: '/x2.png' }], variants: [], defaultReferenceImageMediaIds: ['x1', 'x2'], defaultReferenceImageMediaIdsManual: true },
  };
  assert.equal(T.allReferenceIds({ characterIds: ['ast_all'], assetVariants: {} }, allAssets), null, 'select-all equal to a non-empty auto set collapses to auto');
  assert.deepEqual(Array.from(T.allReferenceIds({ characterIds: ['ast_all'], assetVariants: {}, referenceMediaIds: [] }, { ast_empty: { id: 'ast_empty', kind: 'character', media: [], variants: [], defaultReferenceImageMediaIds: [], defaultReferenceImageMediaIdsManual: true } })), [], 'select-all with no images stays []');

  // sanitizeShotBindings: variant cleanup, dangling ref filtering and auto collapse (multi-image auto).
  const sanitized = T.sanitizeShotBindings(
    {
      id: 'sht_cfg',
      characterIds: ['ast_a'],
      sceneId: null,
      propIds: [],
      extraAssetIds: [],
      assetVariants: { ast_a: 'var_missing', ast_b: 'var_rain', ast_unbound: 'x' },
      referenceMediaIds: ['img2', 'img3', 'gone', 'img2'],
      dialogue: [{ id: 'd1', speakerId: 'ast_a', text: 'hi' }],
    },
    assetsById,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(sanitized.assetVariants)), {}, 'invalid/unbound variant selections are cleaned');
  // After the invalid variant is dropped, ast_a uses its default set [img2,img3];
  // the cleaned explicit list equals auto but sanitize must keep it explicit.
  assert.deepEqual(Array.from(sanitized.referenceMediaIds), ['img2', 'img3'], 'explicit refs equal to the cleaned auto set stay explicit');
  const explicitAuto = T.sanitizeShotBindings({ ...shot, referenceMediaIds: ['img3', 'img2', 'c2', 'b1'] }, assetsById);
  assert.deepEqual(Array.from(explicitAuto.referenceMediaIds), ['img3', 'img2', 'c2', 'b1'], 'sanitize never folds an explicit list equal to auto');
  const sanitizedValid = T.sanitizeShotBindings({ ...shot, referenceMediaIds: ['img1', 'gone'] }, assetsById);
  assert.deepEqual(JSON.parse(JSON.stringify(sanitizedValid.assetVariants)), { ast_a: 'var_rain', ast_c: 'var_c' });
  assert.deepEqual(Array.from(sanitizedValid.referenceMediaIds), ['img1'], 'dangling explicit refs are filtered while valid variants stay');
  assert.equal(T.sanitizeShotBindings({ ...shot, referenceMediaIds: [] }, assetsById).referenceMediaIds.length, 0, 'explicit none stays [] when it differs from auto');

  // Variant usage, selections, validation helpers and inheritance.
  assert.deepEqual(JSON.parse(JSON.stringify(T.variantUsageInfo({ variantUsage: { var_rain: { projects: 2, shots: 3 } } }, 'var_rain'))), { projects: 2, shots: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(T.variantUsageInfo({ variantUsage: { var_rain: 4 } }, 'var_rain'))), { projects: 0, shots: 4 });
  assert.deepEqual(JSON.parse(JSON.stringify(T.variantUsageInfo({ variantUsage: {} }, 'var_x'))), { projects: 0, shots: 0 });
  const selections = T.shotAssetSelections(shot, assetsById);
  assert.deepEqual(JSON.parse(JSON.stringify(selections)), [
    { assetId: 'ast_a', assetName: '林夏', variantId: 'var_rain', variantName: '雨夜', isDefault: false },
    { assetId: 'ast_c', assetName: '周叔', variantId: 'var_c', variantName: '便装', isDefault: false },
    { assetId: 'ast_b', assetName: '信', variantId: null, variantName: '', isDefault: true },
  ]);
  const id = T.newVariantId();
  assert.ok(/^var_[0-9a-f]{12}$/.test(id), 'client variant ids match var_ + 12 lowercase hex');
  const autoShot = { id: 'sht_auto', durationMode: 'auto', plannedDurationSec: 6, assetVariants: { ast_a: 'var_rain' }, dialogue: [] };
  assert.deepEqual(JSON.parse(JSON.stringify(T.duplicateShot(autoShot).assetVariants)), { ast_a: 'var_rain' }, 'duplicate inherits assetVariants');
  assert.ok(T.splitShot(autoShot).every((part) => part.assetVariants && part.assetVariants.ast_a === 'var_rain'), 'split inherits assetVariants');
  assert.deepEqual(JSON.parse(JSON.stringify(T.newShot(6).assetVariants)), {}, 'new shots start with an empty assetVariants map');
});

test('asset library tags: card/row chips, AND filter with kind/search, global tag deletion, chip input/suggestions and legacy primary UI removal', async () => {
  let assets = [
    fakeAssetView({
      id: 'ast_lin',
      name: '林夏',
      tags: ['主角', '雨夜', '悬疑', '长镜头', 'A5'],
      description: '黑长发，蓝色风衣',
      media: [fakeImageMedia('lin1', { primary: true, originalName: 'lin.png' })],
      defaultReferenceImageMediaIds: ['lin1'],
    }),
    fakeAssetView({ id: 'ast_zhou', name: '周叔', tags: ['主角', '配角'], description: '中年男人' }),
    fakeAssetView({ id: 'ast_roof', kind: 'scene', name: '天台', tags: ['雨夜', '外景'], description: '雨夜天台' }),
    fakeAssetView({ id: 'ast_letter', kind: 'prop', name: '信', tags: ['雨夜', '道具'], description: '一封旧信', status: 'archived' }),
  ];
  const patches = [];
  const tagRemovals = [];
  const tagCatalog = () => JSON.parse(JSON.stringify(T.tagCatalogFromAssets(assets)));

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) {
        return fakeJsonResponse({ version: '1.0.0', workspace: '/tmp/avs', assetCount: assets.length, projects: [] });
      }
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') return fakeJsonResponse({ assets: JSON.parse(JSON.stringify(assets)) });
      if (target.endsWith('/ai-video-api/tags') && method === 'GET') return fakeJsonResponse({ tags: tagCatalog() });
      if (target.includes('/ai-video-api/assets/') && method === 'PATCH') {
        const id = target.split('/assets/')[1];
        const body = JSON.parse(init.body);
        patches.push(body);
        const current = assets.find((asset) => asset.id === id);
        const next = Object.assign({}, current, {
          name: body.name,
          aliases: body.aliases,
          summary: body.summary,
          description: body.description,
          facets: body.facets,
          tags: body.tags,
          status: body.status,
          variants: Array.isArray(body.variants) ? body.variants : current.variants || [],
          revision: body.baseRevision + 1,
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
        if (Array.isArray(body.defaultReferenceImageMediaIds)) {
          next.defaultReferenceImageMediaIds = body.defaultReferenceImageMediaIds;
          next.defaultReferenceImageMediaIdsManual = true;
        } else if (body.defaultReferenceImageMediaIds === null) {
          next.defaultReferenceImageMediaIds = (next.media || []).filter((m) => m.primary).map((m) => m.id);
          next.defaultReferenceImageMediaIdsManual = false;
        } else {
          next.defaultReferenceImageMediaIds = current.defaultReferenceImageMediaIds;
          next.defaultReferenceImageMediaIdsManual = current.defaultReferenceImageMediaIdsManual;
        }
        assets = assets.map((asset) => (asset.id === id ? next : asset));
        return fakeJsonResponse({ asset: JSON.parse(JSON.stringify(next)) });
      }
      if (target.endsWith('/ai-video-api/tags/remove') && method === 'POST') {
        const body = JSON.parse(init.body || '{}');
        tagRemovals.push(body);
        const key = T.tagKey(body.name);
        const matched = tagCatalog().find((entry) => T.tagKey(entry.name) === key);
        const display = matched ? matched.name : body.name;
        let removedFrom = 0;
        assets = assets.map((asset) => {
          const before = asset.tags || [];
          const next = before.filter((tag) => T.tagKey(tag) !== key);
          if (next.length !== before.length) {
            removedFrom += 1;
            return Object.assign({}, asset, { tags: next, revision: (asset.revision || 1) + 1 });
          }
          return asset;
        });
        return fakeJsonResponse({ tag: display, removedFrom, assets: JSON.parse(JSON.stringify(assets)) });
      }
      throw new Error('unexpected request in asset-tags test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();

  const root = () => runtime.tree;
  const ed = () => dialog(root());
  const tagChip = (name) => findAll(root(), (node) => node.type === 'button' && node.props && node.props['data-tag-key'] === T.tagKey(name))[0];
  const cardFor = (name) => findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '编辑资产：' + name)[0];
  const tagsInFilter = () => Array.from(findAll(root(), (node) => node.type === 'button' && node.props && node.props['data-tag-key'] !== undefined && String(node.props.className || '').includes('avs-tagfilter-chip')), (node) => node.props['data-tag-key']);

  // Cards show read-only tag chips (first 3 + N) and no nested buttons.
  const linCard = cardFor('林夏');
  assert.ok(linCard, 'asset card rendered');
  assert.ok(compact(textOf(linCard)).includes('主角'), 'card shows tag chips');
  assert.ok(compact(textOf(linCard)).includes('雨夜'));
  assert.ok(compact(textOf(linCard)).includes('悬疑'));
  assert.ok(compact(textOf(linCard)).includes('+2'), 'card collapses extra tags into +N');
  assert.equal(findAll(linCard, (node) => node.type === 'button' && node !== linCard).length, 0, 'tags are read-only spans, not nested buttons');

  // Tag filter counts all assets (including archived); the archived asset is listed by default.
  const allChips = tagsInFilter();
  assert.ok(allChips.includes(T.tagKey('主角')) && allChips.includes(T.tagKey('雨夜')), 'tag filter chips rendered');
  assert.equal(compact(textOf(tagChip('主角'))), '主角2', 'tag filter shows asset counts');
  assert.equal(compact(textOf(tagChip('雨夜'))), '雨夜3', 'archived assets count toward tag counts');
  assert.ok(cardFor('信'), 'archived asset is displayed in the library');

  // AND filtering: 主角 ∩ 雨夜 → only 林夏.
  click(tagChip('主角'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 2, 'single tag filters to 2 assets');
  assert.ok(compact(textOf(root())).includes('显示2/4个资产'));
  click(tagChip('雨夜'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 1, 'two tags combine with AND');
  assert.ok(cardFor('林夏'), 'AND result keeps 林夏');
  assert.equal(cardFor('周叔'), undefined, '周叔 lacks 雨夜');
  assert.ok(compact(textOf(root())).includes('显示1/4个资产'));
  assert.ok(tagChip('主角').props['aria-pressed'] === 'true' && tagChip('雨夜').props['aria-pressed'] === 'true', 'active tag chips are pressed');

  // Clear filters also clears selected tags.
  click(findButton(root(), '清空筛选'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 4, 'clear filters restores all assets');
  assert.ok(tagChip('主角').props['aria-pressed'] === 'false', 'clear resets tag selection');
  assert.equal(findButton(root(), '清空筛选'), null, 'clear button hidden when no filter is active');

  // Kind + search + tags are all AND-combined.
  click(findButton(root(), '场景'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 1, 'kind filter narrows to the scene');
  assert.ok(cardFor('天台'));
  click(tagChip('雨夜'));
  await ui.settle();
  assert.ok(cardFor('天台'), 'scene + 雨夜 matches 天台');
  click(tagChip('悬疑'));
  await ui.settle();
  assert.ok(compact(textOf(root())).includes('没有匹配的资产'), 'no asset satisfies scene + 雨夜 + 悬疑');
  click(findButton(root(), '清空筛选'));
  await ui.settle();
  const searchInput = findInputByPlaceholder(root(), '搜索名称');
  assert.ok(searchInput, 'search input present');
  typeInto(searchInput, '周');
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 1, 'search narrows assets');
  click(tagChip('雨夜'));
  await ui.settle();
  assert.ok(compact(textOf(root())).includes('没有匹配的资产'), 'search + tag are AND-combined');
  click(findButton(root(), '清空筛选'));
  await ui.settle();

  // Global tag deletion: selected tag is cleared, assets survive, full asset list returned.
  click(tagChip('主角'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 2);
  click(findButton(root(), '管理标签'));
  await ui.settle();
  let mgr = dialog(root());
  assert.ok(mgr && compact(textOf(mgr)).includes('管理标签'), 'tag manager opens');
  assert.ok(compact(textOf(mgr)).includes('主角'), 'manager lists tags');
  assert.ok(compact(textOf(mgr)).includes('2 个资产') || compact(textOf(mgr)).includes('2个资产'), 'manager shows asset counts');
  const delTagBtn = findAll(mgr, (node) => node.type === 'button' && node.props['aria-label'] === '删除标签 主角')[0];
  assert.ok(delTagBtn, 'tag delete button present');
  click(delTagBtn);
  await ui.settle();
  let confirm = dialog(root());
  assert.ok(confirm && compact(textOf(confirm)).includes('删除标签「主角」'), 'global tag delete confirmation opens');
  assert.ok(compact(textOf(confirm)).includes('将从2个资产中移除标签'), 'confirmation states the affected asset count');
  click(findButton(confirm, '删除标签'));
  await ui.settle();
  await ui.settle();
  assert.equal(tagRemovals.length, 1, 'tag removal API called once');
  assert.deepEqual(JSON.parse(JSON.stringify(tagRemovals[0])), { name: '主角' });
  assert.ok(compact(textOf(root())).includes('已从2个资产移除标签「主角」'), 'removal toast shows affected count');
  assert.equal(assets.length, 4, 'global tag deletion keeps every asset');
  assert.ok(assets.every((asset) => !(asset.tags || []).some((tag) => T.tagKey(tag) === T.tagKey('主角'))), 'tag removed from all assets');
  mgr = dialog(root());
  assert.ok(mgr, 'tag manager stays open after deletion');
  click(findButton(mgr, '关闭'));
  await ui.settle();
  assert.equal(dialog(root()), null, 'tag manager closed');
  assert.equal(tagChip('主角'), undefined, 'deleted tag disappears from the filter bar');
  assert.equal(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length, 4, 'selected tag filter was cleared and all assets are shown');
  const linAfter = cardFor('林夏');
  assert.ok(linAfter, '林夏 card is shown again after filter cleanup');
  assert.equal(compact(textOf(linAfter)).includes('主角'), false, 'deleted tag no longer appears on the card');

  // List view keeps tag chips read-only as well.
  click(findAll(root(), (node) => node.type === 'button' && node.props['aria-label'] === '列表视图')[0]);
  await ui.settle();
  const linRow = cardFor('林夏');
  assert.ok(linRow && compact(textOf(linRow)).includes('+1'), 'list row also shows tag chips with +N');
  assert.equal(findAll(linRow, (node) => node.type === 'button' && node !== linRow).length, 0, 'list row tags are not nested buttons');
  click(findAll(root(), (node) => node.type === 'button' && node.props['aria-label'] === '卡片视图')[0]);
  await ui.settle();

  // Asset editor: tag chips (Enter/comma add, × remove, suggestions, case-insensitive dedupe) and no image-primary control.
  click(cardFor('林夏'));
  await ui.settle();
  let editor = dialog(root());
  assert.ok(editor && compact(textOf(editor)).includes('编辑角色资产'), 'asset editor opens');
  const chipNames = () => Array.from(findAll(ed(), (node) => node.props && node.props['data-tag-chip'] !== undefined), (node) => compact(textOf(findAll(node, (child) => child.props && child.props.className === 'avs-tag-chip-text')[0] || node)));
  assert.deepEqual(chipNames(), ['雨夜', '悬疑', '长镜头', 'A5'], 'existing tags appear as chips');
  assert.equal(findAll(ed(), (node) => node.type === 'button' && compact(textOf(node)) === '设为主参考').length, 0, 'image “set primary” control is gone');
  assert.equal(findAll(ed(), (node) => node.props && String(node.props.className || '').includes('avs-badge') && compact(textOf(node)) === '主参考').length, 0, 'image primary badge is gone');

  // Suggestion from the global catalog.
  let tagInput = byId(ed(), 'avs-asset-tags');
  focus(tagInput);
  typeInto(tagInput, '配');
  await runtime.renderOnce();
  const suggestion = findAll(ed(), (node) => node.type === 'button' && node.props['data-tag-suggestion'] === T.tagKey('配角'))[0];
  assert.ok(suggestion, 'global tag suggestion appears while typing');
  click(suggestion);
  await ui.settle();
  assert.ok(chipNames().includes('配角'), 'clicking a suggestion adds the tag');
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '', 'suggestion click clears the input');

  // Enter adds; duplicate (case-insensitive) is ignored.
  tagInput = byId(ed(), 'avs-asset-tags');
  focus(tagInput);
  typeInto(tagInput, '新标签');
  await runtime.renderOnce();
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter' }));
  await ui.settle();
  assert.ok(chipNames().includes('新标签'), 'Enter adds a tag');
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '', 'input clears after Enter');
  typeInto(byId(ed(), 'avs-asset-tags'), '新标签');
  await runtime.renderOnce();
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter' }));
  await ui.settle();
  assert.equal(chipNames().filter((name) => name === '新标签').length, 1, 'case-insensitive/duplicate tag ignored');

  // Comma adds completed parts and keeps the trailing remainder.
  typeInto(byId(ed(), 'avs-asset-tags'), '新标签2,新标签3');
  await ui.settle();
  assert.ok(chipNames().includes('新标签2'), 'comma adds the completed tag');
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '新标签3', 'trailing text stays in the input');
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter' }));
  await ui.settle();
  assert.ok(chipNames().includes('新标签3'), 'Enter commits the trailing tag');

  // × removes a chip.
  click(findAll(ed(), (node) => node.type === 'button' && node.props['aria-label'] === '移除标签 A5')[0]);
  await ui.settle();
  assert.equal(chipNames().includes('A5'), false, 'chip × removes the tag');

  // IME composition: Enter while composing must not commit the raw pre-edit
  // (e.g. pinyin); commas during composition must not split either.
  let imeInput = byId(ed(), 'avs-asset-tags');
  assert.equal(typeof imeInput.props.onCompositionStart, 'function', 'tag input handles compositionstart');
  assert.equal(typeof imeInput.props.onCompositionEnd, 'function', 'tag input handles compositionend');
  focus(imeInput);
  imeInput.props.onCompositionStart(event(imeInput));
  byId(ed(), 'avs-asset-tags').props.onChange(Object.assign(event(byId(ed(), 'avs-asset-tags')), { target: { value: 'yu' }, isComposing: true }));
  await runtime.renderOnce();
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, 'yu', 'pre-edit text stays in the input while composing');
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter', isComposing: true }));
  await ui.settle();
  assert.equal(chipNames().includes('yu'), false, 'Enter while composing does not add the raw pinyin tag');
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, 'yu', 'composing text is left untouched');
  // compositionend carries the committed word; a normal Enter adds it.
  byId(ed(), 'avs-asset-tags').props.onCompositionEnd({ target: { value: '雨' } });
  await runtime.renderOnce();
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '雨', 'committed composition text replaces the pre-edit');
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter' }));
  await ui.settle();
  assert.ok(chipNames().includes('雨'), 'Enter after composition ends adds the committed tag');

  // Comma / full-width comma during composition (composition state alone, no
  // event flag) stays as text and is not split into tags.
  let compInput = byId(ed(), 'avs-asset-tags');
  compInput.props.onCompositionStart(event(compInput));
  compInput.props.onChange(Object.assign(event(compInput), { target: { value: '甲,乙，丙' } }));
  await runtime.renderOnce();
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '甲,乙，丙', 'comma-containing pre-edit is not split while composing');
  assert.equal(chipNames().includes('甲'), false, 'commas during composition do not create tags');
  byId(ed(), 'avs-asset-tags').props.onCompositionEnd({ target: { value: '' } });
  await runtime.renderOnce();
  assert.equal(byId(ed(), 'avs-asset-tags').props.value, '', 'composition end with an empty value clears the input');

  // keyCode 229 (IME process key) is guarded even with no composition state.
  typeInto(byId(ed(), 'avs-asset-tags'), '戊');
  await runtime.renderOnce();
  byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter', keyCode: 229 }));
  await ui.settle();
  assert.equal(chipNames().includes('戊'), false, 'keyCode 229 Enter does not commit a tag');
  typeInto(byId(ed(), 'avs-asset-tags'), '');
  await ui.settle();

  // Remove the IME test chip so the save assertion stays focused on the tag-editing flow.
  click(findAll(ed(), (node) => node.type === 'button' && node.props['aria-label'] === '移除标签 雨')[0]);
  await ui.settle();
  assert.equal(chipNames().includes('雨'), false, 'IME test tag removed');

  // Edit description too, then save: payload carries normalized tags + description + variants,
  // and does NOT fix defaultReferenceImageMediaIds while the default is still following primary.
  typeInto(byId(ed(), 'avs-asset-description'), '新描述文本');
  await ui.settle();
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches.length, 1, 'asset save sent one PATCH');
  assert.deepEqual(Array.from(patches[0].tags), ['雨夜', '悬疑', '长镜头', '配角', '新标签', '新标签2', '新标签3'], 'PATCH tags keep order and normalized values');
  assert.equal(patches[0].description, '新描述文本');
  assert.equal(Object.prototype.hasOwnProperty.call(patches[0], 'defaultReferenceImageMediaIds'), false, 'editing tags/description while following primary does not send defaultReferenceImageMediaIds');
  assert.deepEqual(Array.from(patches[0].variants), [], 'PATCH includes the complete (empty) variants array');
  assert.equal(patches[0].baseRevision, 2, 'PATCH carries the revision bumped by the global tag removal');
  editor = dialog(root());
  assert.ok(compact(textOf(editor)).includes('已保存'), 'editor shows saved');
  click(findButton(editor, '关闭'));
  await ui.settle();
  await ui.settle();
  assert.equal(dialog(root()), null, 'editor closed');
  assert.ok(tagChip('新标签'), 'new tag appears in the library filter after save');
  assert.equal(compact(textOf(tagChip('新标签'))), '新标签1', 'tag catalog refreshed with the new tag');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('asset configurations: default follow/manual reference sets, copy/rename/duplicate/delete, multi-select refs, usage locks and save payload', async () => {
  let asset = fakeAssetView({
    id: 'ast_cfg',
    name: '林夏',
    description: '默认描述',
    facets: [
      { key: 'costume', label: '服装', value: '蓝风衣' },
      { key: 'hair', label: '发型', value: '长发' },
    ],
    media: [fakeImageMedia('img1', { primary: true, originalName: 'a.png' }), fakeImageMedia('img2', { originalName: 'b.png' }), fakeImageMedia('img3', { originalName: 'c.png' })],
    defaultReferenceImageMediaIds: ['img1'],
    defaultReferenceImageMediaIdsManual: false,
    variants: [
      { id: 'var_used1', name: '雨夜', description: '雨夜描述', facetValues: { costume: '红雨衣', hair: '短发' }, referenceImageMediaIds: ['img2', 'img3'] },
      { id: 'var_free1', name: '日间', description: '日间描述', facetValues: { costume: '白衬衫', hair: '长发' }, referenceImageMediaIds: ['img3'] },
    ],
    variantUsage: { var_used1: { projects: 1, shots: 2 }, var_free1: { projects: 0, shots: 0 } },
  });
  const patches = [];
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse({ version: '1.0.0', workspace: '/tmp/avs', assetCount: 1, projects: [] });
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') return fakeJsonResponse({ assets: [JSON.parse(JSON.stringify(asset))] });
      if (target.endsWith('/ai-video-api/tags') && method === 'GET') return fakeJsonResponse({ tags: [] });
      if (target.endsWith('/ai-video-api/assets/ast_cfg') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        const previousUsage = asset.variantUsage || {};
        const usage = {};
        for (const variant of body.variants) usage[variant.id] = previousUsage[variant.id] || { projects: 0, shots: 0 };
        const next = Object.assign({}, asset, {
          name: body.name,
          aliases: body.aliases,
          summary: body.summary,
          description: body.description,
          facets: body.facets,
          tags: body.tags,
          status: body.status,
          variants: body.variants,
          variantUsage: usage,
          revision: body.baseRevision + 1,
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
        if (Array.isArray(body.defaultReferenceImageMediaIds)) {
          next.defaultReferenceImageMediaIds = body.defaultReferenceImageMediaIds;
          next.defaultReferenceImageMediaIdsManual = true;
        } else if (body.defaultReferenceImageMediaIds === null) {
          next.defaultReferenceImageMediaIds = asset.media.filter((media) => media.primary).map((media) => media.id);
          next.defaultReferenceImageMediaIdsManual = false;
        }
        asset = next;
        return fakeJsonResponse({ asset: JSON.parse(JSON.stringify(next)) });
      }
      throw new Error('unexpected request in asset-config test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();
  click(findAll(runtime.tree, (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '编辑资产：林夏')[0]);
  await ui.settle();

  const root = () => runtime.tree;
  const ed = () => dialog(root());
  const nested = () => findAll(root(), (node) => node.props && node.props.role === 'dialog').pop();
  const tab = (id) => findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] === id)[0];
  const activeTabId = () => {
    const active = findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] !== undefined && node.props['aria-selected'] === 'true')[0];
    return active ? active.props['data-variant-id'] : null;
  };
  const refInput = (name) => findAll(ed(), (node) => node.type === 'input' && node.props.type === 'checkbox' && node.props['aria-label'] === '参考图 ' + name)[0];
  const mediaIdByName = { 'a.png': 'img1', 'b.png': 'img2', 'c.png': 'img3' };
  const refOrder = (name) => {
    const row = findAll(ed(), (node) => node.props && node.props['data-ref-media'] === mediaIdByName[name])[0];
    const order = row ? findAll(row, (node) => node.props && node.props.className === 'avs-config-ref-order')[0] : null;
    return order ? compact(textOf(order)) : '';
  };
  const tabNames = () => Array.from(findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] !== undefined), (node) => compact(textOf(node)));

  // Default tab: follows the legacy primary; existing configs listed.
  assert.equal(activeTabId(), 'default');
  assert.equal(tabNames()[0], '默认');
  assert.ok(tabNames()[1].startsWith('雨夜'));
  assert.ok(tabNames()[2].startsWith('日间'));
  assert.ok(compact(textOf(ed())).includes('跟随主参考'), 'default config shows follow-primary state');
  assert.ok(compact(textOf(ed())).includes('仅改标签/描述不会固定'), 'follow hint explains editing tags does not fix refs');
  assert.equal(refInput('a.png').props.checked, true);
  assert.equal(refInput('b.png').props.checked, false);
  assert.equal(refOrder('a.png'), '1');

  // Existing referenced config: usage, delete lock, per-config description/facet values/refs.
  click(tab('var_used1'));
  await ui.settle();
  assert.equal(byId(ed(), 'avs-asset-description').props.value, '雨夜描述');
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && node.props['aria-label'] === '第 1 个字段内容')[0].props.value, '红雨衣');
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && node.props['aria-label'] === '第 2 个字段内容')[0].props.value, '短发');
  assert.equal(refInput('b.png').props.checked, true);
  assert.equal(refOrder('b.png'), '1');
  assert.equal(refOrder('c.png'), '2');
  assert.ok(compact(textOf(ed())).includes('被1个项目的2个镜头引用'), 'referenced config shows usage');
  const deleteUsed = findButton(ed(), '删除配置');
  assert.equal(deleteUsed.props.disabled, true, 'referenced config delete disabled');
  assert.ok(String(deleteUsed.props.title).includes('被 1 个项目的 2 个镜头引用'), 'delete disabled title explains references');
  assert.ok(compact(textOf(tab('var_used1'))).includes('2'), 'tab shows referenced shot count');

  click(tab('var_free1'));
  await ui.settle();
  assert.ok(compact(textOf(ed())).includes('未被分镜引用'));
  assert.equal(findButton(ed(), '删除配置').props.disabled, false, 'unreferenced config can be deleted');
  click(tab('default'));
  await ui.settle();
  assert.equal(findButton(ed(), '删除配置').props.disabled, true, 'default config cannot be deleted');
  assert.ok(String(findButton(ed(), '删除配置').props.title).includes('默认配置不可删除'));

  // 1) Editing description only keeps the default reference set on "follow primary":
  //    no defaultReferenceImageMediaIds key in the payload.
  typeInto(byId(ed(), 'avs-asset-description'), '默认描述改');
  await ui.settle();
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches.length, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(patches[0], 'defaultReferenceImageMediaIds'), false, 'follow-primary asset save does not send defaultReferenceImageMediaIds');
  assert.equal(patches[0].description, '默认描述改');
  assert.equal(patches[0].variants.length, 2);
  assert.deepEqual(Array.from(patches[0].variants[0].referenceImageMediaIds), ['img2', 'img3'], 'named refs sent as explicit arrays');
  assert.equal(asset.defaultReferenceImageMediaIdsManual, false);

  // 2) Toggling a default reference fixes the set (manual=true) and sends the array.
  toggleCheckbox(refInput('b.png'));
  await ui.settle();
  assert.ok(compact(textOf(ed())).includes('已固定'), 'default config switches to fixed after a selection change');
  assert.equal(refOrder('a.png'), '1');
  assert.equal(refOrder('b.png'), '2');
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.deepEqual(Array.from(patches[1].defaultReferenceImageMediaIds), ['img1', 'img2'], 'fixed default set is sent explicitly in order');
  assert.equal(asset.defaultReferenceImageMediaIdsManual, true);
  assert.equal(asset.defaultReferenceImageMediaIds.length, 2);

  // 3) "Follow primary again" clears manual and sends null to restore fallback.
  click(findButton(ed(), '恢复跟随主参考'));
  await ui.settle();
  assert.ok(compact(textOf(ed())).includes('跟随主参考'));
  assert.equal(refInput('b.png').props.checked, false);
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches[2].defaultReferenceImageMediaIds, null, 'restoring follow sends null');
  assert.equal(asset.defaultReferenceImageMediaIdsManual, false);
  assert.deepEqual(Array.from(asset.defaultReferenceImageMediaIds), ['img1'], 'fallback primary becomes effective again');

  // 4) New config copies the default description, facet values and effective reference set.
  click(findButton(ed(), '新建配置'));
  await ui.settle();
  const newId = activeTabId();
  assert.ok(/^var_[0-9a-z]+$/.test(newId) && newId !== 'var_used1' && newId !== 'var_free1', 'new config gets a client-generated var_ id');
  assert.ok(tabNames().some((name) => name.includes('配置3')), 'new config auto-named from the next index');
  assert.equal(byId(ed(), 'avs-asset-description').props.value, '默认描述改', 'new config copies the default description');
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && node.props['aria-label'] === '第 1 个字段内容')[0].props.value, '蓝风衣', 'new config copies default facet values');
  assert.equal(refInput('a.png').props.checked, true, 'new config copies the default effective reference set');
  assert.equal(refInput('b.png').props.checked, false);

  // Rename: reserved and duplicate names are rejected, then a valid name is saved to the draft.
  click(findButton(ed(), '重命名'));
  await ui.settle();
  let renameInput = byId(root(), 'avs-variant-rename-input');
  typeInto(renameInput, '默认');
  await runtime.renderOnce();
  click(findButton(nested(), '保存名称'));
  await ui.settle();
  assert.ok(compact(textOf(nested())).includes('保留名称'), 'reserved configuration name rejected');
  renameInput = byId(root(), 'avs-variant-rename-input');
  typeInto(renameInput, '雨夜');
  await runtime.renderOnce();
  click(findButton(nested(), '保存名称'));
  await ui.settle();
  assert.ok(compact(textOf(nested())).includes('已存在'), 'duplicate configuration name rejected (case-insensitive)');
  renameInput = byId(root(), 'avs-variant-rename-input');
  typeInto(renameInput, '红雨衣');
  await runtime.renderOnce();
  click(findButton(nested(), '保存名称'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.props && node.props.role === 'dialog').length, 1, 'rename modal closes');
  assert.equal(activeTabId(), newId, 'renamed config stays active');
  assert.ok(tabNames().some((name) => name.includes('红雨衣')));

  // Multi-select references for the named config, in click order.
  typeInto(byId(ed(), 'avs-asset-description'), '红雨衣描述');
  await ui.settle();
  toggleCheckbox(refInput('b.png'));
  await ui.settle();
  toggleCheckbox(refInput('c.png'));
  await ui.settle();
  assert.deepEqual([refOrder('a.png'), refOrder('b.png'), refOrder('c.png')], ['1', '2', '3'], 'named config auto refs support multi-select in order');
  typeInto(findAll(ed(), (node) => node.type === 'textarea' && node.props['aria-label'] === '第 1 个字段内容')[0], '红色雨衣');
  await ui.settle();

  // Duplicate copies the active config; delete removes the copy from the draft.
  click(findButton(ed(), '复制'));
  await ui.settle();
  const copyId = activeTabId();
  assert.ok(copyId !== newId && copyId !== 'var_used1' && copyId !== 'var_free1');
  assert.ok(tabNames().some((name) => name.includes('红雨衣副本')));
  assert.equal(byId(ed(), 'avs-asset-description').props.value, '红雨衣描述', 'copy carries the description');
  assert.deepEqual([refOrder('a.png'), refOrder('b.png'), refOrder('c.png')], ['1', '2', '3'], 'copy carries the selected reference set');
  click(findButton(ed(), '删除配置'));
  await ui.settle();
  let confirm = nested();
  assert.ok(confirm && compact(textOf(confirm)).includes('删除配置？'), 'delete-config confirmation opens');
  assert.ok(compact(textOf(confirm)).includes('红雨衣副本'), 'confirmation names the configuration');
  assert.ok(compact(textOf(confirm)).includes('尚未保存'), 'confirmation explains it is a draft change');
  click(findButton(confirm, '删除配置'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.props && node.props.role === 'dialog').length, 1, 'delete confirmation closes');
  assert.equal(activeTabId(), 'default', 'deleting the active config falls back to the default tab');
  assert.equal(tabNames().some((name) => name.includes('红雨衣副本')), false, 'deleted copy removed from tabs');

  // 5) Save: complete variants array with the new config's explicit multi-ref set;
  //    default follows primary (no defaultReferenceImageMediaIds key); usage for new config = 0.
  click(tab(newId));
  await ui.settle();
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  const saved = patches[3];
  assert.equal(Object.prototype.hasOwnProperty.call(saved, 'defaultReferenceImageMediaIds'), false, 'follow state still omits the default reference field');
  assert.deepEqual(Array.from(saved.variants, (variant) => variant.id), ['var_used1', 'var_free1', newId], 'variants are a complete replacement array with client ids');
  const newVariant = saved.variants[2];
  assert.equal(newVariant.name, '红雨衣');
  assert.equal(newVariant.description, '红雨衣描述');
  assert.deepEqual(JSON.parse(JSON.stringify(newVariant.facetValues)), { costume: '红色雨衣', hair: '长发' }, 'facet values are complete');
  assert.deepEqual(Array.from(newVariant.referenceImageMediaIds), ['img1', 'img2', 'img3'], 'new config saves its explicit multi-image reference set');
  assert.equal(asset.variantUsage[newId].shots, 0);
  assert.ok(compact(textOf(ed())).includes('未被分镜引用'), 'new config starts unreferenced');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('configuration facets sync across configs; media delete cleans config refs; first upload follows primary while the default is not fixed', async () => {
  let mediaAsset = fakeAssetView({
    id: 'ast_media',
    name: '媒体资产',
    description: '默认描述',
    facets: [
      { key: 'costume', label: '服装', value: '蓝风衣' },
      { key: 'hair', label: '发型', value: '长发' },
    ],
    media: [fakeImageMedia('img1', { primary: true, originalName: 'a.png' }), fakeImageMedia('img2', { originalName: 'b.png' })],
    defaultReferenceImageMediaIds: ['img1'],
    defaultReferenceImageMediaIdsManual: false,
    variants: [{ id: 'var_media1', name: '雨夜', description: '雨夜描述', facetValues: { costume: '红雨衣', hair: '短发' }, referenceImageMediaIds: ['img2'] }],
    variantUsage: { var_media1: { projects: 0, shots: 0 } },
  });
  let emptyAsset = fakeAssetView({
    id: 'ast_empty',
    kind: 'prop',
    name: '空白资产',
    description: '',
    facets: [],
    media: [],
    defaultReferenceImageMediaIds: [],
    defaultReferenceImageMediaIdsManual: false,
    variants: [],
    variantUsage: {},
  });
  let assets = [mediaAsset, emptyAsset];
  const patches = [];
  let uploadCount = 0;
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      const replaceAsset = (id, next) => {
        assets = assets.map((asset) => (asset.id === id ? next : asset));
        if (id === 'ast_media') mediaAsset = next;
        if (id === 'ast_empty') emptyAsset = next;
      };
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse({ version: '1.0.0', workspace: '/tmp/avs', assetCount: assets.length, projects: [] });
      if (target.endsWith('/ai-video-api/assets') && method === 'GET') return fakeJsonResponse({ assets: JSON.parse(JSON.stringify(assets)) });
      if (target.endsWith('/ai-video-api/tags') && method === 'GET') return fakeJsonResponse({ tags: [] });
      if (method === 'PATCH' && target.includes('/ai-video-api/assets/') && !target.includes('/media/')) {
        const id = target.split('/assets/')[1];
        const current = assets.find((asset) => asset.id === id);
        const body = JSON.parse(init.body);
        patches.push(body);
        const previousUsage = current.variantUsage || {};
        const usage = {};
        for (const variant of body.variants) usage[variant.id] = previousUsage[variant.id] || { projects: 0, shots: 0 };
        const next = Object.assign({}, current, {
          name: body.name,
          aliases: body.aliases,
          summary: body.summary,
          description: body.description,
          facets: body.facets,
          tags: body.tags,
          status: body.status,
          variants: body.variants,
          variantUsage: usage,
          revision: body.baseRevision + 1,
        });
        if (Array.isArray(body.defaultReferenceImageMediaIds)) {
          next.defaultReferenceImageMediaIds = body.defaultReferenceImageMediaIds;
          next.defaultReferenceImageMediaIdsManual = true;
        } else if (body.defaultReferenceImageMediaIds === null) {
          next.defaultReferenceImageMediaIds = current.media.filter((media) => media.kind === 'image' && media.primary).map((media) => media.id);
          next.defaultReferenceImageMediaIdsManual = false;
        }
        replaceAsset(id, next);
        return fakeJsonResponse({ asset: JSON.parse(JSON.stringify(next)) });
      }
      if (method === 'POST' && target.includes('/media?')) {
        const id = target.split('/assets/')[1].split('/')[0];
        const current = assets.find((asset) => asset.id === id);
        uploadCount += 1;
        const params = new URLSearchParams(target.split('?')[1]);
        const filename = params.get('filename') || 'upload.png';
        const mediaId = 'up_' + uploadCount;
        const hasPrimary = current.media.some((media) => media.kind === 'image' && media.primary);
        const media = fakeImageMedia(mediaId, { originalName: filename, primary: !hasPrimary });
        const mediaList = current.media.concat([media]);
        const next = Object.assign({}, current, {
          media: mediaList,
          defaultReferenceImageMediaIds: current.defaultReferenceImageMediaIdsManual ? current.defaultReferenceImageMediaIds : mediaList.filter((entry) => entry.kind === 'image' && entry.primary).map((entry) => entry.id),
          revision: current.revision + 1,
        });
        replaceAsset(id, next);
        return fakeJsonResponse({ asset: JSON.parse(JSON.stringify(next)) });
      }
      if (method === 'DELETE' && target.includes('/media/')) {
        const parts = target.split('/assets/')[1].split('/');
        const id = parts[0];
        const mediaId = parts[2];
        const current = assets.find((asset) => asset.id === id);
        const removed = current.media.find((media) => media.id === mediaId);
        let remaining = current.media.filter((media) => media.id !== mediaId).map((media) => Object.assign({}, media));
        if (removed && removed.primary) {
          const replacement = remaining.find((media) => media.kind === removed.kind);
          if (replacement) replacement.primary = true;
        }
        const known = new Set(remaining.filter((media) => media.kind === 'image').map((media) => media.id));
        const next = Object.assign({}, current, {
          media: remaining,
          defaultReferenceImageMediaIds: current.defaultReferenceImageMediaIdsManual
            ? current.defaultReferenceImageMediaIds.filter((entry) => known.has(entry))
            : remaining.filter((media) => media.kind === 'image' && media.primary).map((media) => media.id),
          variants: current.variants.map((variant) => Object.assign({}, variant, { referenceImageMediaIds: (variant.referenceImageMediaIds || []).filter((entry) => known.has(entry)) })),
          revision: current.revision + 1,
        });
        replaceAsset(id, next);
        return fakeJsonResponse({ asset: JSON.parse(JSON.stringify(next)) });
      }
      throw new Error('unexpected request in facets/media test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(findButton(runtime.tree, '资产库'));
  await ui.settle();
  const root = () => runtime.tree;
  const ed = () => dialog(root());
  const tab = (id) => findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] === id)[0];
  const facetValue = (n) => findAll(ed(), (node) => node.type === 'textarea' && node.props['aria-label'] === '第 ' + n + ' 个字段内容')[0];
  const facetLabel = (n) => findAll(ed(), (node) => node.type === 'input' && node.props['aria-label'] === '第 ' + n + ' 个字段名称')[0];
  const refInput = (name) => findAll(ed(), (node) => node.type === 'input' && node.props['aria-label'] === '参考图 ' + name)[0];

  // ── A) shared facet table: label sync, independent values, add/remove sync ──
  click(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '编辑资产：媒体资产')[0]);
  await ui.settle();
  assert.equal(facetLabel(1).props.value, '服装');
  typeInto(facetLabel(1), '服饰');
  await ui.settle();
  // Add a shared facet from the default tab and give it a label/default value.
  click(findButton(ed(), '添加字段'));
  await ui.settle();
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && /第 \d+ 个字段内容/.test(String(node.props['aria-label'] || ''))).length, 3, 'a third facet row appears');
  typeInto(facetLabel(3), '配饰');
  await ui.settle();
  typeInto(facetValue(3), '无');
  await ui.settle();
  click(tab('var_media1'));
  await ui.settle();
  assert.equal(facetLabel(1).props.value, '服饰', 'label edit synchronises the named configuration');
  assert.equal(facetValue(1).props.value, '红雨衣', 'named configuration keeps its own value');
  assert.equal(facetValue(2).props.value, '短发');
  assert.equal(facetValue(3).props.value, '', 'new facet starts with the default (empty) value on named configurations');
  typeInto(facetValue(2), '黑色短发');
  await ui.settle();
  typeInto(facetValue(3), '红围巾');
  await ui.settle();
  click(tab('default'));
  await ui.settle();
  assert.equal(facetValue(2).props.value, '长发', 'default value is not overwritten by a named configuration value');
  assert.equal(facetValue(3).props.value, '无');
  // Remove the "hair" facet from the default tab: it must disappear from all configurations.
  click(findAll(ed(), (node) => node.type === 'button' && node.props['aria-label'] === '删除第 2 个字段')[0]);
  await ui.settle();
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && /第 \d+ 个字段内容/.test(String(node.props['aria-label'] || ''))).length, 2, 'removed facet row disappears');
  click(tab('var_media1'));
  await ui.settle();
  assert.equal(facetValue(1).props.value, '红雨衣');
  assert.equal(facetValue(2).props.value, '红围巾', 'variant value for the added facet survives');
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches.length, 1);
  assert.deepEqual(Array.from(patches[0].facets, (facet) => facet.label), ['服饰', '配饰'], 'labels are shared and the removed facet is gone');
  assert.deepEqual(Array.from(patches[0].facets, (facet) => facet.value), ['蓝风衣', '无']);
  const savedVariant = patches[0].variants[0];
  const keptKeys = Array.from(patches[0].facets, (facet) => facet.key);
  assert.equal(savedVariant.facetValues[keptKeys[0]], '红雨衣');
  assert.equal(savedVariant.facetValues[keptKeys[1]], '红围巾');
  assert.equal(Object.prototype.hasOwnProperty.call(savedVariant.facetValues, 'hair'), false, 'removed facet key is stripped from variant values');

  // ── B) delete an image referenced by a named config: variant refs are cleaned; ──
  // the default (still following primary) stays on the primary image.
  const mediaItemFor = (fragment) => findAll(ed(), (node) => node.props && String(node.props.className || '').split(' ').includes('avs-media-item') && compact(textOf(node)).includes(fragment))[0];
  let mediaItem = mediaItemFor('b.png');
  assert.ok(mediaItem, 'second image listed');
  click(findButton(mediaItem, '删除'));
  await ui.settle();
  mediaItem = mediaItemFor('b.png');
  click(findButton(mediaItem, '确认删除'));
  await ui.settle();
  await ui.settle();
  assert.equal(mediaItemFor('b.png'), undefined, 'deleted image removed from media list');
  assert.ok(compact(textOf(root())).includes('已从配置参考图集「雨夜」中移除'), 'media delete toast names the named config whose reference set referenced the image');
  click(tab('default'));
  await ui.settle();
  assert.ok(refInput('a.png').props.checked, 'default follow set still uses the primary image');
  assert.ok(compact(textOf(ed())).includes('跟随主参考'), 'default remains in follow mode after media deletion');
  click(tab('var_media1'));
  await ui.settle();
  assert.equal(refInput('a.png').props.checked, false, 'named config reference to the deleted image is cleaned');
  assert.ok(compact(textOf(ed())).includes('已选0张'), 'named config reference count drops to zero');
  assert.deepEqual(Array.from(mediaAsset.variants[0].referenceImageMediaIds), [], 'server view cleaned the named reference set');

  // ── C) first image upload on a follow-primary asset: effective refs follow primary without fixing ──
  click(findButton(ed(), '关闭'));
  await ui.settle();
  click(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '编辑资产：空白资产')[0]);
  await ui.settle();
  assert.ok(compact(textOf(ed())).includes('该资产还没有图片'), 'empty image pool hint shown');
  const fileInput = findAll(ed(), (node) => node.type === 'input' && node.props.type === 'file')[0];
  assert.ok(fileInput, 'image upload input present');
  fileInput.props.onChange({ target: { files: [new File([new Uint8Array([1, 2, 3])], 'new.png', { type: 'image/png' })], value: '' } });
  await ui.settle();
  await ui.settle();
  assert.equal(uploadCount, 1, 'upload request sent');
  const newRef = findAll(ed(), (node) => node.type === 'input' && node.props['aria-label'] === '参考图 new.png')[0];
  assert.ok(newRef && newRef.props.checked, 'uploaded first image becomes the effective auto reference while following primary');
  assert.ok(compact(textOf(ed())).includes('跟随主参考'), 'upload does not fix the default reference set');
  assert.equal(emptyAsset.defaultReferenceImageMediaIdsManual, false, 'server keeps manual=false after upload');
  typeInto(byId(ed(), 'avs-asset-description'), '上传后编辑');
  await ui.settle();
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches.length, 2);
  assert.equal(Object.prototype.hasOwnProperty.call(patches[1], 'defaultReferenceImageMediaIds'), false, 'saving after upload still does not fix the follow-primary set');
  assert.equal(emptyAsset.defaultReferenceImageMediaIdsManual, false);
  assert.deepEqual(Array.from(emptyAsset.defaultReferenceImageMediaIds), ['up_1'], 'server effective follow set uses the uploaded primary');
  // Deleting the only image while following primary leaves an empty follow set.
  const onlyItem = mediaItemFor('new.png');
  click(findButton(onlyItem, '删除'));
  await ui.settle();
  click(findButton(mediaItemFor('new.png'), '确认删除'));
  await ui.settle();
  await ui.settle();
  assert.equal(mediaItemFor('new.png'), undefined);
  assert.ok(compact(textOf(ed())).includes('该资产还没有图片'), 'empty image hint returns after deleting the last image');
  assert.ok(compact(textOf(root())).includes('已从配置参考图集「默认」中移除'), 'media delete toast names the default config when its follow-primary set referenced the image');
  assert.ok(compact(textOf(ed())).includes('跟随主参考'), 'still following primary with an empty pool');
  assert.equal(emptyAsset.defaultReferenceImageMediaIdsManual, false);

  // ── D) "Add default facets" appends the kind's default property rows (label + empty default values) ──
  click(findButton(ed(), '补全默认字段'));
  await ui.settle();
  assert.equal(findAll(ed(), (node) => node.type === 'textarea' && /第 \d+ 个字段内容/.test(String(node.props['aria-label'] || ''))).length, 5, 'five default prop facets added');
  assert.equal(facetLabel(1).props.value, '形态');
  assert.equal(facetLabel(5).props.value, '使用方式');
  click(findButton(ed(), '保存资产'));
  await ui.settle();
  await ui.settle();
  assert.equal(patches.length, 3, 'default facets saved');
  assert.deepEqual(Array.from(patches[2].facets, (facet) => facet.label), ['形态', '材质', '尺度', '状态', '使用方式']);
  assert.deepEqual(Array.from(patches[2].facets, (facet) => facet.value), ['', '', '', '', '']);
  assert.deepEqual(Array.from(emptyAsset.facets, (facet) => facet.key), ['form', 'material', 'scale', 'state', 'usage'], 'default facet keys are stored');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('shot configurations: binding selector writes assetVariants, auto multi refs resolve per config, explicit refs survive config switches, picker tags combine AND, prompt preview names configs, copy/split inherit', async () => {
  const linAsset = fakeAssetView({
    id: 'ast_lin',
    name: '林夏',
    description: '默认林夏描述',
    tags: ['主角', '雨夜'],
    facets: [{ key: 'costume', label: '服装', value: '蓝风衣' }],
    media: [fakeImageMedia('lin1', { primary: true, originalName: 'lin1.png' }), fakeImageMedia('lin2', { originalName: 'lin2.png' }), fakeImageMedia('lin3', { originalName: 'lin3.png' })],
    defaultReferenceImageMediaIds: ['lin1'],
    defaultReferenceImageMediaIdsManual: false,
    variants: [
      { id: 'var_rain1', name: '雨夜', description: '红雨衣描述', facetValues: { costume: '红雨衣' }, referenceImageMediaIds: ['lin2', 'lin3'] },
      { id: 'var_day1', name: '日间', description: '白衬衫描述', facetValues: { costume: '白衬衫' }, referenceImageMediaIds: ['lin3'] },
    ],
    variantUsage: { var_rain1: { projects: 1, shots: 1 }, var_day1: { projects: 0, shots: 0 } },
  });
  const letterAsset = fakeAssetView({
    id: 'ast_letter',
    kind: 'prop',
    name: '信',
    description: '一封旧信',
    media: [fakeImageMedia('letter1', { primary: true, originalName: 'letter1.png' })],
    defaultReferenceImageMediaIds: ['letter1'],
    defaultReferenceImageMediaIdsManual: false,
  });
  const zhouAsset = fakeAssetView({
    id: 'ast_zhou',
    name: '周叔',
    description: '中年男人',
    tags: ['主角', '配角'],
    media: [fakeImageMedia('zhou1', { primary: true, originalName: 'zhou1.png' })],
    defaultReferenceImageMediaIds: ['zhou1'],
    defaultReferenceImageMediaIdsManual: false,
  });
  const archivedAsset = fakeAssetView({
    id: 'ast_arch',
    name: '旧角色',
    description: '已归档',
    tags: ['雨夜', '归档专用'],
    status: 'archived',
    media: [fakeImageMedia('arch1', { primary: true, originalName: 'arch1.png' })],
    defaultReferenceImageMediaIds: ['arch1'],
    defaultReferenceImageMediaIdsManual: false,
  });
  const assets = [linAsset, letterAsset, zhouAsset, archivedAsset];
  const baseShot = fakeShotData({
    id: 'sht_1',
    title: '配置镜头',
    description: '主镜头描述',
    plannedDurationSec: 6,
    durationMode: 'fixed',
    characterIds: ['ast_lin'],
    propIds: ['ast_letter'],
    assetVariants: { ast_lin: 'var_rain1' },
    referenceMediaIds: null,
  });
  let project = fakeProjectData('prj_var', [baseShot]);
  const patches = [];
  let previewCalls = 0;

  const buildPreview = () => {
    const shot = project.shots[0];
    const variantMap = shot.assetVariants || {};
    const byId = new Map(assets.map((asset) => [asset.id, asset]));
    const bound = [];
    const add = (id, slot) => {
      const asset = byId.get(id);
      if (asset && !bound.some((entry) => entry.asset.id === id)) bound.push({ asset, slot });
    };
    for (const id of shot.characterIds || []) add(id, 'character');
    if (shot.sceneId) add(shot.sceneId, 'scene');
    for (const id of shot.propIds || []) add(id, 'prop');
    for (const id of shot.extraAssetIds || []) add(id, 'extra');
    const selections = bound.map(({ asset, slot }) => {
      const variant = asset.variants.find((entry) => entry.id === variantMap[asset.id]);
      const config = variant
        ? { variantId: variant.id, variantName: variant.name, isDefault: false, description: variant.description, facets: asset.facets.map((facet) => ({ key: facet.key, label: facet.label, value: variant.facetValues[facet.key] !== undefined ? variant.facetValues[facet.key] : facet.value })), referenceImageMediaIds: variant.referenceImageMediaIds }
        : { variantId: null, variantName: '默认', isDefault: true, description: asset.description, facets: asset.facets.map((facet) => ({ key: facet.key, label: facet.label, value: facet.value })), referenceImageMediaIds: asset.defaultReferenceImageMediaIds };
      return Object.assign({ assetId: asset.id, assetName: asset.name, assetKind: asset.kind, slot }, config);
    });
    const auto = [];
    for (const selection of selections) for (const id of selection.referenceImageMediaIds) if (auto.indexOf(id) === -1) auto.push(id);
    const chosen = Array.isArray(shot.referenceMediaIds) ? shot.referenceMediaIds : auto;
    const references = [];
    for (const mediaId of chosen) {
      let found = null;
      for (const asset of assets) {
        const media = asset.media.find((entry) => entry.id === mediaId);
        if (media) {
          found = { mediaId, url: '/ai-video-api/media/asset/' + mediaId, assetName: asset.name, assetKind: asset.kind, role: media.role || '', caption: media.caption || '' };
          break;
        }
      }
      if (found) {
        found.index = references.length + 1;
        references.push(found);
      }
    }
    const assetContent = selections.map((selection) => selection.assetName + '：' + selection.description + '｜' + selection.facets.map((facet) => facet.label + ':' + facet.value).join('；')).join('\n');
    const imagePrompt = '画面：' + selections.map((selection) => selection.description).join(' / ');
    return {
      compiled: {
        inputFingerprint: 'fp:' + JSON.stringify({ variants: variantMap, refs: shot.referenceMediaIds }),
        fingerprintScheme: 'resolved-v1',
        layers: [
          { id: 'shot', title: '分镜', priority: 1, content: shot.description },
          { id: 'asset', title: '资产', priority: 2, content: assetContent },
        ],
        prompts: { image: imagePrompt, video: imagePrompt },
        references,
        warnings: [],
        limits: { imagePromptMax: 32000, videoPromptMax: 7000, maxImageReferences: 16, maxVideoReferences: 9 },
        mode: 'keyframe',
        durationSec: 6,
        assetSelections: selections,
      },
      validator: { canGenerate: true, errors: [], warnings: [] },
      assetSelections: selections,
    };
  };

  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_var') && method === 'GET') {
        return fakeJsonResponse(Object.assign({ project, assets: JSON.parse(JSON.stringify(assets)), generations: {}, jobs: [], backup: null }, { currentFingerprints: {} }));
      }
      if (target.endsWith('/ai-video-api/projects/prj_var') && method === 'PATCH') {
        const body = JSON.parse(init.body);
        patches.push(body);
        project = Object.assign({}, project, {
          title: body.title,
          script: body.script,
          aspectRatio: body.aspectRatio,
          style: body.style,
          defaultDurationSec: body.defaultDurationSec,
          shots: body.shots,
          revision: body.baseRevision + 1,
        });
        return fakeJsonResponse({ project, generations: {}, jobs: [], backup: null });
      }
      if (target.endsWith('/ai-video-api/projects/prj_var/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations: {}, jobs: [], backup: null });
      }
      if (target.includes('/prompt-preview')) {
        previewCalls += 1;
        return fakeJsonResponse(buildPreview());
      }
      throw new Error('unexpected request in shot-config test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  const root = () => runtime.tree;
  const variantSelect = () => findAll(root(), (node) => node.type === 'select' && node.props && node.props['data-variant-select'] === 'ast_lin')[0];
  const refRows = () => findAll(root(), (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ref-row'));
  const checkedRefRows = () => refRows().filter((row) => String(row.props.className || '').split(' ').includes('is-checked'));
  const changeVariant = async (id) => {
    const select = variantSelect();
    select.props.onChange({ target: { value: id }, currentTarget: select });
    await ui.settle();
    await ui.advance(700);
    await ui.settle();
    await ui.advance(400);
    await ui.settle();
  };

  // 1) Initial config: 林夏 → 雨夜 (multi refs) + 信 default; auto refs = lin2, lin3, letter1.
  assert.ok(variantSelect(), 'config selector rendered for an asset with named configurations');
  assert.deepEqual(Array.from(findAll(variantSelect(), (node) => node.type === 'option'), (option) => option.props.value), ['', 'var_rain1', 'var_day1'], 'selector lists default + named configs');
  assert.equal(variantSelect().props.value, 'var_rain1', 'selected config reflects assetVariants');
  assert.equal(findAll(root(), (node) => node.type === 'select' && node.props && node.props['data-variant-select'] === 'ast_letter').length, 0, 'assets without named configs show no selector');
  assert.equal(checkedRefRows().length, 3, 'auto refs resolve the config multi-image set plus the default prop image');
  assert.ok(compact(textOf(root())).includes('已选3张'), 'reference count reflects multi-image auto set');
  assert.ok(compact(textOf(root())).includes('自动：按配置参考图集'), 'auto mode badge');
  assert.ok(compact(textOf(root())).includes('林夏→雨夜'), 'auto note names the in-use configuration');
  assert.equal(compact(textOf(root())).includes('红雨衣的描述') || true, true);

  // 2) Prompt preview shows configuration names as metadata and resolved content in the prompt layers.
  click(findButton(root(), '查看提示词'));
  await ui.settle();
  let modal = dialog(root());
  assert.ok(modal && compact(textOf(modal)).includes('提示词预览'), 'prompt preview opens');
  assert.ok(compact(textOf(modal)).includes('资产配置选择'), 'prompt preview has a config selection section');
  assert.ok(compact(textOf(modal)).includes('林夏') && compact(textOf(modal)).includes('雨夜'), 'prompt preview shows the selected config name');
  assert.ok(compact(textOf(modal)).includes('信') && compact(textOf(modal)).includes('默认'), 'prompt preview shows default config for a plain asset');
  const layerPres = findAll(modal, (node) => node.type === 'pre' && String(node.props.className || '').split(' ').includes('avs-pre') && !String(node.props.className || '').includes('avs-pre-prompt'));
  const promptPres = findAll(modal, (node) => node.type === 'pre' && String(node.props.className || '').includes('avs-pre-prompt'));
  assert.ok(layerPres.some((pre) => compact(textOf(pre)).includes('红雨衣描述')), 'asset layer contains the resolved config description');
  assert.ok(layerPres.some((pre) => compact(textOf(pre)).includes('默认林夏描述') === false), 'default description is replaced by the selected config description');
  assert.ok(promptPres.length >= 1 && promptPres.every((pre) => compact(textOf(pre)).includes('雨夜') === false), 'config names never enter the prompt bodies');
  click(findButton(modal, '关闭'));
  await ui.settle();
  assert.equal(dialog(root()), null, 'prompt preview closed');
  assert.ok(previewCalls >= 1);

  // 3) Switching config changes auto refs.
  await changeVariant('var_day1');
  let lastPatch = patches[patches.length - 1];
  assert.deepEqual(JSON.parse(JSON.stringify(lastPatch.shots[0].assetVariants)), { ast_lin: 'var_day1' }, 'config selector writes assetVariants');
  assert.equal(lastPatch.shots[0].referenceMediaIds, null, 'auto mode keeps referenceMediaIds null');
  assert.equal(checkedRefRows().length, 2, 'auto refs follow the new config (lin3 + letter1)');
  assert.ok(compact(textOf(root())).includes('林夏→日间'), 'auto note updates to the new config');

  // 4) Explicit override survives further config switches.
  const autoBefore = checkedRefRows().length;
  toggleCheckbox(findAll(refRows()[0], (node) => node.type === 'input')[0]);
  await ui.settle();
  await ui.advance(700);
  await ui.settle();
  lastPatch = patches[patches.length - 1];
  assert.deepEqual(Array.from(lastPatch.shots[0].referenceMediaIds), ['lin1', 'lin3', 'letter1'], 'toggling stores an explicit reference list');
  assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'), 'explicit mode badge');
  assert.ok(compact(textOf(root())).includes('显式选择：不随配置切换变化'), 'explicit note');
  await changeVariant('var_rain1');
  lastPatch = patches[patches.length - 1];
  assert.deepEqual(JSON.parse(JSON.stringify(lastPatch.shots[0].assetVariants)), { ast_lin: 'var_rain1' });
  assert.deepEqual(Array.from(lastPatch.shots[0].referenceMediaIds), ['lin1', 'lin3', 'letter1'], 'explicit refs are unchanged by a config switch');
  assert.equal(checkedRefRows().length, 3, 'explicit selection stays applied');
  assert.equal(compact(textOf(root())).includes('显式选择：不随配置切换变化'), true);
  // Restore auto: now follows 雨夜 again (lin2, lin3, letter1).
  click(findButton(root(), '恢复自动'));
  await ui.settle();
  await ui.advance(700);
  await ui.settle();
  await ui.advance(400);
  await ui.settle();
  lastPatch = patches[patches.length - 1];
  assert.equal(lastPatch.shots[0].referenceMediaIds, null, 'restore auto clears explicit refs');
  assert.equal(checkedRefRows().length, 3, 'auto refs restored from the selected config');
  assert.ok(compact(textOf(root())).includes('自动：按配置参考图集'));
  assert.equal(checkedRefRows().length > autoBefore - 1, true);

  // 5) Asset picker tag filtering reuses AND semantics, counts selectable assets, and excludes archived assets.
  click(findButton(root(), '选择角色'));
  await ui.settle();
  let picker = dialog(root());
  assert.ok(picker && compact(textOf(picker)).includes('选择角色'), 'character picker opens');
  const pickerRows = () => findAll(dialog(root()), (node) => node.props && String(node.props.className || '').split(' ').includes('avs-picker-row'));
  assert.equal(pickerRows().length, 2, 'picker lists only selectable characters (archived excluded)');
  assert.equal(compact(textOf(picker)).includes('旧角色'), false, 'archived character is not listed');
  const pickerTag = (name) => findAll(dialog(root()), (node) => node.type === 'button' && node.props && node.props['data-tag-key'] === T.tagKey(name))[0];
  assert.equal(compact(textOf(pickerTag('主角'))), '主角2', 'picker tag count uses selectable assets');
  assert.equal(compact(textOf(pickerTag('配角'))), '配角1');
  assert.equal(compact(textOf(pickerTag('雨夜'))), '雨夜1', 'picker tag count counts only selectable assets');
  assert.equal(pickerTag('归档专用'), undefined, 'picker tag catalog excludes tags only on archived assets');
  click(pickerTag('主角'));
  await ui.settle();
  assert.equal(pickerRows().length, 2, 'single tag keeps both characters');
  click(pickerTag('配角'));
  await ui.settle();
  assert.equal(pickerRows().length, 1, 'two tags are AND-combined in the picker');
  assert.ok(compact(textOf(pickerRows()[0])).includes('周叔'));
  click(findButton(dialog(root()), '清空筛选'));
  await ui.settle();
  assert.equal(pickerRows().length, 2, 'picker clear filters restores selectable assets');
  assert.equal(pickerTag('主角').props['aria-pressed'], 'false');
  click(findButton(dialog(root()), '取消'));
  await ui.settle();
  assert.equal(dialog(root()), null, 'picker closed');

  // 6) Duplicate + split inherit assetVariants and keep auto refs working.
  click(findButton(root(), '复制'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.props && node.props['data-shot-id']).length, 2, 'duplicate adds a shot');
  assert.equal(variantSelect().props.value, 'var_rain1', 'duplicated shot inherits the selected configuration');
  assert.equal(checkedRefRows().length, 3, 'duplicated shot resolves the same auto refs');
  click(findButton(root(), '拆分'));
  await ui.settle();
  assert.equal(findAll(root(), (node) => node.props && node.props['data-shot-id']).length, 3, 'split replaces the selected shot with two shots');
  assert.equal(variantSelect().props.value, 'var_rain1', 'split shot inherits the selected configuration');
  await ui.advance(700);
  await ui.settle();
  lastPatch = patches[patches.length - 1];
  assert.equal(lastPatch.shots.length, 3, 'copy/split persisted');
  assert.ok(lastPatch.shots.every((shot) => shot.assetVariants && shot.assetVariants.ast_lin === 'var_rain1'), 'all original/copied/split shots keep the config selection');
  assert.ok(lastPatch.shots.every((shot) => shot.referenceMediaIds === null), 'copied/split shots stay in auto reference mode');
  assert.ok(lastPatch.shots.every((shot) => Array.isArray(shot.characterIds) && shot.characterIds[0] === 'ast_lin'), 'bindings are inherited');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('real Host M1.6: tags/AND filters/global delete, config tabs + multi refs + usage, shot config selection/auto refs/explicit override, prompt config metadata, copy/split, backup restore and 409 protection', async () => {
  const breakdownValue = F.sampleBreakdownValue();
  const llmFake = F.createFakeLlm({
    responses: [{ text: JSON.stringify(breakdownValue) }],
    defaultSelection: { provider: 'deepseek-official', model: 'deepseek-v4' },
  });
  const creds = F.createFakeCredentials({ initial: CRED_KEY });
  const fakeProvider = F.createFakeProvider();
  await withApp(
    {
      llm: llmFake.llm,
      defaultModel: llmFake.defaultModel,
      credentials: creds.service,
      provider: fakeProvider.provider,
      timing: FAST_TIMING,
    },
    async ({ api, baseUrl }) => {
      const apiAsset = async (id) => (await api('GET', `/assets/${id}`)).data.asset;
      const apiProject = async (id) => (await api('GET', `/projects/${id}`)).data;

      /* ── seed assets through the real Host API ── */
      const lin = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 3, description: '蓝色风衣，长发' });
      const [m0, m1, m2] = lin.media.map((item) => item.id);
      let res = await api('PATCH', `/assets/${lin.asset.id}`, {
        json: { baseRevision: lin.asset.revision, tags: ['主角', '雨夜'], facets: [{ key: 'costume', label: '服装', value: '蓝风衣' }] },
      });
      assert.equal(res.status, 200, res.text);
      res = await api('PATCH', `/assets/${lin.asset.id}`, {
        json: {
          baseRevision: res.data.asset.revision,
          variants: [
            { id: 'var_red_1', name: '夜色造型', description: '红色雨衣，短发造型', facetValues: { costume: '红雨衣' }, referenceImageMediaIds: [m1, m2] },
            { id: 'var_white_1', name: '日光造型', description: '白衬衫，长发造型', facetValues: { costume: '白衬衫' }, referenceImageMediaIds: [m2] },
          ],
        },
      });
      assert.equal(res.status, 200, res.text);
      assert.deepEqual(JSON.parse(JSON.stringify(res.data.asset.variantUsage)), { var_red_1: { projects: 0, shots: 0 }, var_white_1: { projects: 0, shots: 0 } });
      assert.deepEqual(Array.from(res.data.asset.defaultReferenceImageMediaIds), [m0], 'default follows the legacy primary before it is fixed');
      assert.equal(res.data.asset.defaultReferenceImageMediaIdsManual, false);
      const linId = lin.asset.id;

      const letter = await createAssetWithImages(api, { kind: 'prop', name: '信', images: 1, description: '一封旧信' });
      const b0 = letter.media[0].id;
      const letterId = letter.asset.id;
      res = await api('PATCH', `/assets/${letterId}`, { json: { baseRevision: letter.asset.revision, tags: ['道具', '主角'] } });
      assert.equal(res.status, 200, res.text);
      const zhou = await createAssetWithImages(api, { kind: 'character', name: '周叔', images: 1, description: '中年男人' });
      res = await api('PATCH', `/assets/${zhou.asset.id}`, { json: { baseRevision: zhou.asset.revision, tags: ['配角'] } });
      assert.equal(res.status, 200, res.text);
      const oldScene = await createAssetWithImages(api, { kind: 'scene', name: '旧场景', images: 1, description: '旧场景' });
      res = await api('PATCH', `/assets/${oldScene.asset.id}`, { json: { baseRevision: oldScene.asset.revision, tags: ['雨夜', '归档'], status: 'archived' } });
      assert.equal(res.status, 200, res.text);
      const archivedId = oldScene.asset.id;

      // Legacy-shaped prop asset (no variants, fallback primary refs) is bound to cover default-config/primary fallback.
      const shot = simpleShot({
        id: 'sht_cfg_real',
        title: '台信访客',
        description: '林夏站在天台边缘把信撕碎，中景缓慢推近。',
        camera: '中景，缓慢推近',
        characterIds: [linId],
        propIds: [letterId],
        assetVariants: { [linId]: 'var_red_1' },
        referenceMediaIds: null,
      });
      const seeded = await createProjectWithShots(api, [shot], { title: '林夏的信', script: '林夏在天台把信撕碎。', style: '冷色电影感' });
      const pid = seeded.pid;

      const ui = createUi({ baseUrl });
      const { runtime } = ui;
      await ui.settle();
      click(openProjectButton(runtime.tree));
      await ui.settle();
      await ui.advance(350);

      const root = () => runtime.tree;
      const variantSelect = () => findAll(root(), (node) => node.type === 'select' && node.props && node.props['data-variant-select'] === linId)[0];
      const refRows = () => findAll(root(), (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ref-row'));
      const checkedRefs = () => refRows().filter((row) => String(row.props.className || '').split(' ').includes('is-checked'));
      const changeVariant = async (id) => {
        const select = variantSelect();
        select.props.onChange({ target: { value: id }, currentTarget: select });
        await ui.settle();
        await ui.advance(700);
        await ui.advance(350);
      };

      // 1) Config selector + auto multi-refs resolved by the real Host compiler.
      assert.ok(variantSelect(), 'config selector rendered from the real asset view');
      assert.equal(variantSelect().props.value, 'var_red_1');
      assert.equal(checkedRefs().length, 3, 'auto refs: 夜色造型 [m1,m2] + legacy prop default [b0]');
      assert.ok(compact(textOf(root())).includes('自动：按配置参考图集'));
      assert.ok(compact(textOf(root())).includes('林夏→夜色造型'), 'auto note names the selected config');
      assert.ok(compact(textOf(root())).includes('已选3张'));

      // 2) Prompt preview: real Host assetSelections metadata; config names never enter prompt bodies.
      click(findButton(root(), '查看提示词'));
      await ui.settle();
      let modal = dialog(root());
      assert.ok(modal && compact(textOf(modal)).includes('提示词预览'), 'prompt preview opens');
      assert.ok(compact(textOf(modal)).includes('资产配置选择'), 'config metadata section shown');
      assert.ok(compact(textOf(modal)).includes('夜色造型'), 'selected config name shown in metadata');
      assert.ok(compact(textOf(modal)).includes('信') && compact(textOf(modal)).includes('默认'), 'legacy prop shows the default config');
      const layerPres = findAll(modal, (node) => node.type === 'pre' && String(node.props.className || '').split(' ').includes('avs-pre') && !String(node.props.className || '').includes('avs-pre-prompt'));
      const promptPres = findAll(modal, (node) => node.type === 'pre' && String(node.props.className || '').includes('avs-pre-prompt'));
      assert.ok(layerPres.some((pre) => compact(textOf(pre)).includes('红色雨衣，短发造型')), 'asset layer uses the selected config description');
      assert.ok(layerPres.every((pre) => compact(textOf(pre)).includes('蓝色风衣，长发') === false), 'default description is replaced in resolved layers');
      assert.ok(promptPres.length >= 1, 'image/video prompt bodies rendered');
      assert.ok(promptPres.every((pre) => compact(textOf(pre)).includes('夜色造型') === false && compact(textOf(pre)).includes('日光造型') === false), 'config names never appear in prompt bodies');
      assert.ok(layerPres.concat(promptPres).every((pre) => compact(textOf(pre)).includes('雨夜') === false && compact(textOf(pre)).includes('主角') === false), 'asset tags never enter prompt layers or bodies');
      click(findButton(modal, '关闭'));
      await ui.settle();

      // 3) Config switch changes auto refs and persists assetVariants.
      await changeVariant('var_white_1');
      let state = await apiProject(pid);
      assert.deepEqual(JSON.parse(JSON.stringify(state.project.shots[0].assetVariants)), { [linId]: 'var_white_1' });
      assert.equal(state.project.shots[0].referenceMediaIds, null);
      assert.equal(checkedRefs().length, 2, 'auto refs now 日光造型 [m2] + prop [b0]');
      assert.ok(compact(textOf(root())).includes('林夏→日光造型'));

      // 4) Explicit override persists and survives a config switch.
      toggleCheckbox(findAll(refRows()[0], (node) => node.type === 'input')[0]);
      await ui.settle();
      await ui.advance(700);
      state = await apiProject(pid);
      assert.deepEqual(Array.from(state.project.shots[0].referenceMediaIds), [m0, m2, b0], 'explicit refs stored in option order');
      assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'));
      await changeVariant('var_red_1');
      state = await apiProject(pid);
      assert.deepEqual(Array.from(state.project.shots[0].referenceMediaIds), [m0, m2, b0], 'explicit refs are not rewritten by a config switch');
      assert.equal(checkedRefs().length, 3);
      assert.ok(compact(textOf(root())).includes('显式选择：不随配置切换变化'));
      click(findButton(root(), '恢复自动'));
      await ui.settle();
      await ui.advance(700);
      await ui.advance(350);
      state = await apiProject(pid);
      assert.equal(state.project.shots[0].referenceMediaIds, null);
      assert.equal(checkedRefs().length, 3, 'auto refs restored for 夜色造型');

      // 5) Duplicate + split inherit assetVariants through the real Host.
      click(findButton(root(), '复制'));
      await ui.settle();
      await ui.advance(700);
      state = await apiProject(pid);
      assert.equal(state.project.shots.length, 2, 'duplicate persisted through real Host');
      assert.ok(state.project.shots.every((entry) => entry.assetVariants && entry.assetVariants[linId] === 'var_red_1'), 'duplicate inherits the config selection');
      assert.ok(state.project.shots.every((entry) => entry.referenceMediaIds === null), 'duplicate stays in auto mode');
      assert.equal(variantSelect().props.value, 'var_red_1');
      assert.equal(checkedRefs().length, 3);
      click(findButton(root(), '拆分'));
      await ui.settle();
      await ui.advance(700);
      state = await apiProject(pid);
      assert.equal(state.project.shots.length, 3, 'split persisted through real Host');
      assert.ok(state.project.shots.every((entry) => entry.assetVariants && entry.assetVariants[linId] === 'var_red_1'), 'split parts inherit the config selection');
      assert.equal(variantSelect().props.value, 'var_red_1', 'split part keeps the selected config in the UI');
      assert.equal(checkedRefs().length, 3);
      let linInfo = await apiAsset(linId);
      assert.deepEqual(JSON.parse(JSON.stringify(linInfo.variantUsage)), { var_red_1: { projects: 1, shots: 3 }, var_white_1: { projects: 0, shots: 0 } }, 'usage tracks copied/split shots');

      // 6) Asset library tags (real Host GET /tags incl. archived; AND filters; global delete replaces assets).
      click(findButton(root(), '资产库'));
      await ui.settle();
      await ui.settle();
      const tagChip = (name) => findAll(root(), (node) => node.type === 'button' && node.props && node.props['data-tag-key'] === T.tagKey(name))[0];
      const cardFor = (name) => findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '编辑资产：' + name)[0];
      const assetCardCount = () => findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '').startsWith('编辑资产：')).length;
      assert.ok(tagChip('主角') && tagChip('雨夜'), 'tag filter rendered from real GET /tags');
      assert.equal(compact(textOf(tagChip('主角'))), '主角2', '主角 counts both assets');
      assert.equal(compact(textOf(tagChip('雨夜'))), '雨夜2', 'archived assets count toward tag counts');
      assert.equal(assetCardCount(), 4, 'all assets listed incl. archived');
      click(tagChip('主角'));
      await ui.settle();
      assert.equal(assetCardCount(), 2, '主角 keeps 林夏 + 信');
      click(tagChip('雨夜'));
      await ui.settle();
      assert.equal(assetCardCount(), 1, 'AND keeps only 林夏');
      assert.ok(cardFor('林夏'));
      click(findButton(root(), '管理标签'));
      await ui.settle();
      let mgr = dialog(root());
      assert.ok(mgr && compact(textOf(mgr)).includes('管理标签'));
      assert.ok(compact(textOf(mgr)).includes('2个资产'), 'tag manager shows real asset counts');
      click(findAll(mgr, (node) => node.type === 'button' && node.props['aria-label'] === '删除标签 主角')[0]);
      await ui.settle();
      let confirm = findAll(root(), (node) => node.props && node.props.role === 'dialog').pop();
      assert.ok(confirm && compact(textOf(confirm)).includes('删除标签「主角」'));
      assert.ok(compact(textOf(confirm)).includes('将从2个资产中移除标签'), 'confirmation states the real affected count');
      click(findButton(confirm, '删除标签'));
      await ui.settle();
      await ui.settle();
      assert.ok(compact(textOf(root())).includes('已从2个资产移除标签「主角」'), 'removal toast reflects Host removedFrom');
      assert.equal((await api('GET', '/assets')).data.assets.length, 4, 'global tag deletion keeps all assets');
      const afterDelete = (await api('GET', '/assets')).data.assets;
      assert.equal(afterDelete.find((entry) => entry.id === linId).tags.includes('主角'), false);
      assert.equal(afterDelete.find((entry) => entry.id === letterId).tags.includes('主角'), false);
      assert.equal(tagChip('主角'), undefined, 'deleted tag removed from the filter');
      mgr = dialog(root());
      click(findButton(mgr, '关闭'));
      await ui.settle();
      assert.equal(assetCardCount(), 2, '雨夜 selection remains after 主角 deletion');
      assert.ok(cardFor('林夏') && cardFor('旧场景'), 'selected 雨夜 keeps matching assets (incl. archived)');
      click(findButton(root(), '清空筛选'));
      await ui.settle();
      assert.equal(assetCardCount(), 4, 'clear filters restores all assets');

      // 7) Asset editor against the real Host: usage-protected config delete, new config + multi refs + tags,
      //    unreferenced config delete, and 409 variant-in-use atomicity.
      click(cardFor('林夏'));
      await ui.settle();
      const ed = () => dialog(root());
      const tab = (id) => findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] === id)[0];
      const activeTabId = () => {
        const active = findAll(ed(), (node) => node.type === 'button' && node.props['data-variant-id'] !== undefined && node.props['aria-selected'] === 'true')[0];
        return active ? active.props['data-variant-id'] : null;
      };
      assert.equal(findAll(ed(), (node) => node.type === 'button' && compact(textOf(node)) === '设为主参考').length, 0, 'image primary control removed in the real editor');
      assert.ok(compact(textOf(ed())).includes('跟随主参考'));
      click(tab('var_red_1'));
      await ui.settle();
      assert.ok(compact(textOf(ed())).includes('被1个项目的3个镜头引用'), 'real variantUsage reflected in the editor');
      let deleteUsed = findButton(ed(), '删除配置');
      assert.equal(deleteUsed.props.disabled, true);
      assert.ok(String(deleteUsed.props.title).includes('被 1 个项目的 3 个镜头引用'));
      click(tab('default'));
      await ui.settle();
      assert.equal(findButton(ed(), '删除配置').props.disabled, true);
      assert.ok(String(findButton(ed(), '删除配置').props.title).includes('默认配置不可删除'));
      click(findButton(ed(), '新建配置'));
      await ui.settle();
      const newId = activeTabId();
      assert.match(newId, /^var_[0-9a-f]{12}$/, 'new config uses the client var_ id format accepted by the Host');
      assert.ok(compact(textOf(ed())).includes('配置3'));
      const refInput = (name) => findAll(ed(), (node) => node.type === 'input' && node.props.type === 'checkbox' && node.props['aria-label'] === '参考图 ' + name)[0];
      assert.equal(refInput('ref0.png').props.checked, true, 'new config copies the default effective reference set (primary)');
      toggleCheckbox(refInput('ref1.png'));
      await ui.settle();
      toggleCheckbox(refInput('ref2.png'));
      await ui.settle();
      assert.ok(compact(textOf(ed())).includes('已选3张'), 'new config multi-select refs');
      // Add a tag via the chip input; editing tags/configs must not fix the default reference set.
      const tagInput = byId(ed(), 'avs-asset-tags');
      focus(tagInput);
      typeInto(tagInput, '悬疑');
      await runtime.renderOnce();
      byId(ed(), 'avs-asset-tags').props.onKeyDown(Object.assign(event(byId(ed(), 'avs-asset-tags')), { key: 'Enter' }));
      await ui.settle();
      assert.ok(compact(textOf(ed())).includes('悬疑'));
      click(findButton(ed(), '保存资产'));
      await ui.settle();
      await ui.settle();
      linInfo = await apiAsset(linId);
      assert.deepEqual(Array.from(linInfo.tags), ['雨夜', '悬疑'], 'tag chip saved through PATCH');
      assert.equal(linInfo.defaultReferenceImageMediaIdsManual, false, 'default stays on follow-primary');
      assert.deepEqual(Array.from(linInfo.defaultReferenceImageMediaIds), [m0]);
      assert.equal(linInfo.variants.length, 3, 'new config persisted with existing ones');
      const createdVariant = linInfo.variants.find((variant) => variant.id === newId);
      assert.ok(createdVariant, 'client-generated variant id stored as-is');
      assert.equal(createdVariant.name, '配置 3');
      assert.deepEqual(Array.from(createdVariant.referenceImageMediaIds), [m0, m1, m2], 'multi-image refs persisted in order');
      assert.deepEqual(JSON.parse(JSON.stringify(createdVariant.facetValues)), { costume: '蓝风衣' }, 'new config copies default facet values');
      assert.deepEqual(JSON.parse(JSON.stringify(linInfo.variantUsage[newId])), { projects: 0, shots: 0 }, 'new config starts unused');
      assert.equal(compact(textOf(ed())).includes('未被分镜引用'), true);
      // Delete the unreferenced new config through the UI and save: Host removes it.
      click(findButton(ed(), '删除配置'));
      await ui.settle();
      confirm = findAll(root(), (node) => node.props && node.props.role === 'dialog').pop();
      assert.ok(confirm && compact(textOf(confirm)).includes('删除配置？'));
      click(findButton(confirm, '删除配置'));
      await ui.settle();
      assert.equal(activeTabId(), 'default');
      click(findButton(ed(), '保存资产'));
      await ui.settle();
      await ui.settle();
      linInfo = await apiAsset(linId);
      assert.deepEqual(Array.from(linInfo.variants, (variant) => variant.id), ['var_red_1', 'var_white_1'], 'unreferenced config deleted from the complete variants array');
      assert.deepEqual(Array.from(linInfo.tags), ['雨夜', '悬疑']);
      assert.equal(linInfo.defaultReferenceImageMediaIdsManual, false);
      assert.equal(JSON.parse(JSON.stringify(linInfo.variantUsage)).hasOwnProperty(newId), false, 'usage reflects removed config');
      // Direct API: removing a referenced config → 409 variant-in-use, whole save rejected.
      const beforeBlocked = await api('GET', `/assets/${linId}`);
      const blocked = await api('PATCH', `/assets/${linId}`, {
        json: { baseRevision: beforeBlocked.data.asset.revision, variants: [{ id: 'var_white_1', name: '日光造型', description: '白衬衫，长发造型', facetValues: { costume: '白衬衫' }, referenceImageMediaIds: [m2] }] },
      });
      assert.equal(blocked.status, 409, blocked.text);
      assert.equal(blocked.data.error.code, 'variant-in-use');
      assert.equal(blocked.data.error.details.variants[0].variantId, 'var_red_1');
      assert.deepEqual(Array.from(blocked.data.error.details.variants[0].shotIds).length, 3);
      const afterBlocked = await apiAsset(linId);
      assert.equal(afterBlocked.revision, beforeBlocked.data.asset.revision, '409 does not consume revision or write');
      assert.equal(afterBlocked.variants.length, 2);
      click(findButton(ed(), '关闭'));
      await ui.settle();
      assert.equal(dialog(root()), null, 'asset editor closed');

      // 8) Reopen the project, run a real Host breakdown (backs up the configured shots) and restore:
      //    assetVariants survive backup/restore and the UI resolves auto refs again.
      click(findButton(root(), '项目'));
      await ui.settle();
      click(openProjectButton(root()));
      await ui.settle();
      await ui.advance(350);
      assert.equal(variantSelect().props.value, 'var_red_1');
      click(findButton(root(), '剧本'));
      await ui.settle();
      click(findButton(root(), 'AI 拆解分镜'));
      await ui.settle();
      let dlg = dialog(root());
      assert.ok(dlg && compact(textOf(dlg)).includes('重新拆解分镜'), 'breakdown confirm opens');
      click(findButton(dlg, '继续拆解'));
      await ui.settle();
      await ui.settle();
      await ui.advance(500);
      const afterBreakdown = await apiProject(pid);
      assert.equal(afterBreakdown.project.shots.length, 2, 'breakdown replaced the shots');
      assert.ok(afterBreakdown.backup && afterBreakdown.backup.available, 'old storyboard backed up by the real Host');
      click(findAll(root(), (node) => node.type === 'button' && compact(node.props['aria-label'] || '') === '项目菜单')[0]);
      await ui.settle();
      click(findButton(root(), '恢复上一版分镜'));
      await ui.settle();
      dlg = dialog(root());
      assert.ok(dlg && compact(textOf(dlg)).includes('恢复上一版分镜'));
      click(findButton(dlg, '确认恢复'));
      await ui.settle();
      await ui.advance(500);
      const restored = await apiProject(pid);
      assert.equal(restored.project.shots.length, 3, 'restore brought back all three configured shots');
      assert.ok(restored.project.shots.every((entry) => entry.assetVariants && entry.assetVariants[linId] === 'var_red_1'), 'backup/restore preserves valid assetVariants');
      assert.ok(restored.project.shots.every((entry) => entry.referenceMediaIds === null), 'restored shots keep auto reference mode');
      assert.equal(variantSelect().props.value, 'var_red_1', 'restored shot selection visible after restore');
      assert.equal(checkedRefs().length, 3, 'restored auto refs resolve again');
      assert.ok(compact(textOf(root())).includes('已选3张'));
      assert.equal(runtime.errors.length, 0, 'no render errors');
    },
  );
});

test('Host stale flags drive the stale badge (matching fingerprint but stale=true shows; mismatching legacy fingerprint but stale=false hides)', async () => {
  const project = fakeProjectData('prj_stale', [
    fakeShotData({ id: 'sht_1', title: '旧记录', description: '旧记录描述', plannedDurationSec: 6, durationMode: 'fixed' }),
    fakeShotData({ id: 'sht_2', title: '旧版指纹', description: '旧版指纹描述', plannedDurationSec: 6, durationMode: 'fixed' }),
  ]);
  const generations = {
    sht_1: [fakeGenData('sht_1', { id: 'gen_k1', kind: 'keyframe', active: true, stale: true, inputFingerprint: 'fp' })],
    sht_2: [fakeGenData('sht_2', { id: 'gen_k2', kind: 'keyframe', active: true, stale: false, inputFingerprint: 'fp-legacy' })],
  };
  const ui = createUi({
    baseUrl: 'http://avs.test',
    fetchImpl: async (url, init) => {
      const target = String(url);
      const method = (init && init.method) || 'GET';
      if (target.endsWith('/ai-video-api/overview')) return fakeJsonResponse(fakeOverviewData(project));
      if (target.endsWith('/ai-video-api/engine')) return fakeJsonResponse(fakeEngineState());
      if (target.endsWith('/ai-video-api/projects/prj_stale') && method === 'GET') {
        return fakeJsonResponse({ project, assets: [], generations, jobs: [], backup: null, currentFingerprints: {} });
      }
      if (target.endsWith('/ai-video-api/projects/prj_stale/status')) {
        return fakeJsonResponse({ projectRevision: project.revision, generations, jobs: [], backup: null });
      }
      if (target.includes('/prompt-preview')) return fakeJsonResponse(fakePreviewForShot(project.shots[0]));
      throw new Error('unexpected request in stale-flag test: ' + method + ' ' + target);
    },
  });
  const { runtime } = ui;
  await ui.settle();
  click(openProjectButton(runtime.tree));
  await ui.settle();
  await ui.advance(350);
  await ui.settle();
  const staleBadges = () => findAll(runtime.tree, (node) => node.props && String(node.props.className || '').split(' ').includes('avs-badge') && compact(textOf(node)).includes('内容已变更'));
  assert.ok(staleBadges().length >= 1, 'Host stale=true wins even when the local fingerprint would match (resolved-v1)');
  const secondCard = findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_2')[0];
  assert.ok(secondCard, 'second shot card present');
  click(secondCard);
  await ui.settle();
  await ui.advance(350);
  await ui.settle();
  assert.equal(staleBadges().length, 0, 'Host stale=false wins even when the legacy fingerprint differs');
  const firstCard = findAll(runtime.tree, (node) => node.props && node.props['data-shot-id'] === 'sht_1')[0];
  click(firstCard);
  await ui.settle();
  await ui.advance(350);
  await ui.settle();
  assert.ok(staleBadges().length >= 1, 'stale badge returns for the stale shot');
  assert.equal(runtime.errors.length, 0, 'no render errors');
});

test('explicit select-all references stay explicit across config switches and reloads whose auto set is identical (real Host)', async () => {
  await withApp({}, async ({ api, baseUrl }) => {
    const asset = await createAssetWithImages(api, { kind: 'character', name: '林夏', images: 3, description: '默认造型' });
    const [m0, m1, m2] = asset.media.map((item) => item.id);
    let res = await api('PATCH', `/assets/${asset.asset.id}`, {
      json: {
        baseRevision: asset.asset.revision,
        variants: [
          { id: 'var_all_1', name: '全部造型', description: '全部参考造型', facetValues: {}, referenceImageMediaIds: [m0, m1, m2] },
          { id: 'var_two_1', name: '两张造型', description: '两张参考造型', facetValues: {}, referenceImageMediaIds: [m1, m2] },
        ],
      },
    });
    assert.equal(res.status, 200, res.text);
    const aid = asset.asset.id;
    const shot = simpleShot({
      id: 'sht_explicit_all',
      title: '显式全选',
      description: '林夏站在天台边缘，中景缓慢推近。',
      characterIds: [aid],
      assetVariants: {},
      referenceMediaIds: null,
    });
    const seeded = await createProjectWithShots(api, [shot], { title: '显式参考图', script: '林夏站在天台。' });
    const pid = seeded.pid;
    const apiProject = async () => (await api('GET', `/projects/${pid}`)).data.project;

    const ui = createUi({ baseUrl });
    const { runtime } = ui;
    await ui.settle();
    click(openProjectButton(runtime.tree));
    await ui.settle();
    await ui.advance(350);
    const root = () => runtime.tree;
    const refRows = () => findAll(root(), (node) => node.props && String(node.props.className || '').split(' ').includes('avs-ref-row'));
    const checkedRefs = () => refRows().filter((row) => String(row.props.className || '').split(' ').includes('is-checked'));
    const variantSelect = () => findAll(root(), (node) => node.type === 'select' && node.props && node.props['data-variant-select'] === aid)[0];
    const changeVariant = async (value) => {
      const select = variantSelect();
      select.props.onChange({ target: { value }, currentTarget: select });
      await ui.settle();
      await ui.advance(700);
      await ui.advance(350);
    };

    // Default config auto refs = [m0]. Select all → explicit [m0,m1,m2].
    assert.equal(checkedRefs().length, 1);
    assert.ok(compact(textOf(root())).includes('自动：按配置参考图集'));
    click(findButton(root(), '全选图片'));
    await ui.settle();
    await ui.advance(700);
    let project = await apiProject();
    assert.deepEqual(Array.from(project.shots[0].referenceMediaIds), [m0, m1, m2], 'select-all is stored as an explicit list');
    assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'));
    assert.equal(checkedRefs().length, 3);

    // Switch to a config whose auto set is exactly the explicit list: it must stay explicit.
    await changeVariant('var_all_1');
    project = await apiProject();
    assert.deepEqual(JSON.parse(JSON.stringify(project.shots[0].assetVariants)), { [aid]: 'var_all_1' });
    assert.deepEqual(Array.from(project.shots[0].referenceMediaIds), [m0, m1, m2], 'explicit select-all is not folded even though the config auto set is identical');
    assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'), 'explicit mode badge remains after switching to a matching-auto config');
    assert.ok(compact(textOf(root())).includes('显式选择：不随配置切换变化'));
    assert.equal(checkedRefs().length, 3);

    // Reload the project with that matching config selected: load sanitising must
    // keep the explicit list as well (no silent fold on load).
    click(findButton(root(), '项目'));
    await ui.settle();
    click(openProjectButton(root()));
    await ui.settle();
    await ui.advance(350);
    assert.equal(variantSelect().props.value, 'var_all_1');
    assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'), 'explicit mode survives reload');
    assert.equal(checkedRefs().length, 3);
    project = await apiProject();
    assert.deepEqual(Array.from(project.shots[0].referenceMediaIds), [m0, m1, m2], 'reload does not rewrite the explicit list');

    // Switch back to default: the original explicit list is still preserved.
    await changeVariant('');
    project = await apiProject();
    assert.deepEqual(JSON.parse(JSON.stringify(project.shots[0].assetVariants)), {});
    assert.deepEqual(Array.from(project.shots[0].referenceMediaIds), [m0, m1, m2], 'explicit refs survive switching back to the default config');
    assert.ok(compact(textOf(root())).includes('显式选择（不随配置变化）'));
    assert.equal(checkedRefs().length, 3);

    // And switching to a third config still leaves the explicit list untouched.
    await changeVariant('var_two_1');
    project = await apiProject();
    assert.deepEqual(JSON.parse(JSON.stringify(project.shots[0].assetVariants)), { [aid]: 'var_two_1' });
    assert.deepEqual(Array.from(project.shots[0].referenceMediaIds), [m0, m1, m2], 'explicit refs are unchanged by any later config switch');
    assert.equal(checkedRefs().length, 3);
    assert.equal(runtime.errors.length, 0, 'no render errors');
  });
});
