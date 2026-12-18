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
import { withApp, CRED_KEY, FAST_TIMING, simpleShot } from './host-harness.mjs';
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
  // When the filtered explicit set equals the auto set, it collapses to null (auto).
  const collapse = T.sanitizeShotBindings({ id: 'sht_9', characterIds: ['ast_char'], sceneId: 'ast_scene', referenceMediaIds: ['med_a1', 'med_s1'], dialogue: [] }, assets);
  assert.equal(collapse.referenceMediaIds, null, 'explicit selection matching auto collapses to auto');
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

  // When a real auto set exists, the old collapse still applies.
  const withPrimary = {
    ast_np: Object.assign({}, assets.ast_np, { media: assets.ast_np.media.map((media, index) => Object.assign({}, media, { primary: index === 0 })) }),
  };
  const autoShot = { id: 'sht_np', characterIds: ['ast_np'], referenceMediaIds: ['med_np1'], dialogue: [] };
  assert.equal(T.sanitizeShotBindings(autoShot, withPrimary).referenceMediaIds, null, 'selection equal to a non-empty auto set still collapses to auto');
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
    'SequentialPreviewModal',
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
    // player
    'playerMissingTitle',
    'playerAutoAdvanceHint',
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


test('UI render integration: project → shot edit/save/undo → generate/poll → 409 → picker → breakdown → restore → player → engine → assets → delete', async () => {
const breakdownValue = F.sampleBreakdownValue();
breakdownValue.shots[0].durationSec = 20; // unsupported → adjusted + warning
breakdownValue.shots[1].durationSec = 3; // unsupported → adjusted + warning
breakdownValue.shots[1].characters.push('神秘人'); // not in candidates → draft + warning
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

    click(findButton(runtime.tree, '顺序预览'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('顺序预览'), 'player dialog opens');
    assert.ok(compact(textOf(dlg)).includes('尚未生成视频'), 'player pauses with missing-shot hint');
    assert.equal(findAll(dlg, (node) => node.type === 'video').length, 0, 'no video is faked for a missing shot');
    click(findButton(dlg, '跳过此镜'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('镜头02尚未生成视频'), 'skip advances to the next missing shot');
    click(findButton(dlg, '关闭'));
    await ui.settle();
    assert.equal(dialog(runtime.tree), null, 'player closes');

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

    // Player now finds the active video (generated earlier) and uses the server URL.
    click(findButton(runtime.tree, '顺序预览'));
    await ui.settle();
    dlg = dialog(runtime.tree);
    assert.ok(dlg && compact(textOf(dlg)).includes('顺序预览'), 'player opens for the restored shot');
    const playerVideos = findAll(dlg, (node) => node.type === 'video');
    assert.ok(playerVideos.length === 1 && String(playerVideos[0].props.src || '').includes('/ai-video-api/media/generation/'), 'player uses the active video URL');
    click(findButton(dlg, '关闭'));
    await ui.settle();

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
  assert.equal(patch.shots[0].referenceMediaIds, null, 'dangling media removed; remaining explicit set equals auto → auto (null)');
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
