#!/usr/bin/env node
/**
 * TechHub host integration test harness.
 *
 * Mounts the plugin's index.js through a fake
 * DSH host context (webServer / skills / effect / workingDirectory), drives the
 * /techhub/api handler with fake req/res objects, and exercises the documented
 * host behavior from README.md + skills/tech-hub/SKILL.md.
 *
 * Nothing under the repository is written. Every suite gets a fresh temporary
 * DSH_PROFILE_DIR and working directory; C:\Users\terry\.dsh is never touched.
 *
 * Usage:
 *   node host-test.mjs                 # run everything, clean temp dirs
 *   node host-test.mjs --keep          # keep temp profiles for debugging
 *   node host-test.mjs --filter runs   # only run suites whose name matches
 *   node host-test.mjs --plugin <path> # test a different index.js
 *
 * Exit code is 0 only when every check passes. Checks that carry a [BUG:...] tag
 * were originally written as failing regression checks for fixed defects; they
 * are expected to pass now.
 */
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const DEFAULT_PLUGIN = fileURLToPath(new URL('../index.js', import.meta.url));
const API_PREFIX = '/techhub/api';

const argv = process.argv.slice(2);
function argValue(flag) {
  const index = argv.indexOf(flag);
  return index >= 0 && index + 1 < argv.length ? argv[index + 1] : '';
}
const KEEP = argv.includes('--keep') || process.env.KEEP_TMP === '1';
const FILTER = (argValue('--filter') || process.env.HOST_TEST_FILTER || '').toLowerCase();
const PLUGIN_PATH = argValue('--plugin') || process.env.TECHHUB_PLUGIN || DEFAULT_PLUGIN;
const PLUGIN_DIR = path.dirname(PLUGIN_PATH);
const SKILL_PATH = path.join(PLUGIN_DIR, 'skills', 'tech-hub', 'SKILL.md');

const plugin = await import(pathToFileURL(PLUGIN_PATH).href);

// ---------------------------------------------------------------------------
// Suspected bug catalogue (referenced by tag on checks)
// ---------------------------------------------------------------------------
const BUGS = {
  runDeleteOrphan: {
    id: 'run-delete-orphan',
    title: 'DELETE /runs/:id and task removal leave runs/<id> on disk; export+import resurrects deleted runs',
    note:
      'The host removes the run record from store.runs but never deletes the run results directory. ' +
      'GET /workspace/export?includeTasks=1 exports the orphan directory, and POST /workspace/import ' +
      'loads it back through loadRunsFromWorkspace(), so deleted runs (and runs of deleted tasks) reappear.',
  },
  missingDatasetMessage: {
    id: 'missing-dataset-message',
    title: 'A run that fails because the template dataset is missing keeps run.message = "正在执行" and reports no reason',
    note:
      'executeGroup catches materializeGroupDataset() and only assigns run.message when it is falsy, ' +
      'but run.message was initialized to "正在执行". executeRun() then does not overwrite it because it is truthy. ' +
      'The run is failed, all stages are failed with empty stderr, and the documented "数据集不存在" reason is lost.',
  },
  templateTypeCompatibility: {
    id: 'template-type-compatibility',
    title: 'PUT /state keeps type-incompatible template bindings instead of clearing their source',
    note:
      'SKILL.md (2.3): "不合法、类型不兼容或找不到的来源会在保存时被清空"; README: only string is a universal sink and ' +
      'globals participate using their declared type. validateValueSource() checks existence but never compares source ' +
      'type with the target port, so a string global can feed a number/file/directory port and a file output can feed a ' +
      'number/directory port.',
  },
  templateRequiredInputs: {
    id: 'template-required-inputs',
    title: 'Host accepts templates with unbound required inputs; runtime then runs with literal @@placeholder@@',
    note:
      'README/SKILL say a required input must be bound (and the client refuses to save otherwise), but PUT /state ' +
      'normalizes the template with source: null and returns 200. At run time the placeholder is left untouched. ' +
      'Direct API/agent callers can therefore save incomplete templates that silently run with literal @@name@@.',
  },
  templateDuplicateStage: {
    id: 'template-duplicate-stage',
    title: 'Host accepts the same library stage more than once in one template',
    note:
      'README/SKILL: "A stage can appear at most once per template". resolveTemplateStages() only dedupes the ' +
      'template instance id (renaming duplicates) and never rejects a second reference to the same stageId.',
  },
  templateGlobalDefault: {
    id: 'template-global-default',
    title: 'Host accepts template global parameter defaults that do not match the declared type',
    note:
      'README/SKILL: defaultValue must fit the declared type (number/boolean/json). The client validates this, but ' +
      'normalizeParameterDefinition() copies any string, so an API caller can persist a number global with default ' +
      '"not-a-number" and have it used at run time.',
  },
  stageDefinitionValidation: {
    id: 'stage-definition-validation',
    title: 'Host accepts stage definitions that the docs say are rejected (builtin port names, bad placeholders, traversal output paths)',
    note:
      'SKILL 2.2 lists save-time command-template validation and port/output rules (declared names only, paired @@, ' +
      'no builtin name collisions, outputs[].file without abs/..). The host exposes STAGE_BUILTINS but never uses it, ' +
      'and normalizeLibraryStage()/normalizeOutputDefinition() accept all of these. The client rejects them, but PUT /state ' +
      'accepts the stage and the runtime then either leaves placeholders literal or ignores the unsafe output.',
  },
  duplicateIds: {
    id: 'duplicate-ids',
    title: 'Host accepts duplicate dataset, template and task ids',
    note:
      'SKILL 2.1 says dataset ids must be unique and 0.8 says the server drops objects that fail validation. ' +
      'normalizeModel() only dedupes stages by id; duplicate datasets/templates/tasks are kept, so materialized ' +
      'folders, manifest entries and first-match lookups disagree (e.g. two datasets with the same id, only one of ' +
      'which is ever used by materializeGroupDataset()).',
  },
  logPathDocs: {
    id: 'run-log-path-docs',
    title: 'Stage logs are written next to the stage folder (01-Stage.stdout.log), while README/SKILL document stages/<stage>/stdout.log',
    note:
      'writeStageLogFiles() appends ".stdout.log"/".stderr.log" to stage.resultsDir, producing ' +
      'groups/<group>/stages/01-Stage.stdout.log instead of groups/<group>/stages/01-Stage/stdout.log. ' +
      'The run JSON and export still carry the logs, so this is primarily a documented-layout mismatch.',
  },
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const createdRoots = [];
const bugOccurrences = new Map();
const untaggedFailures = [];
let stats = { passed: 0, failed: 0, skipped: 0 };
let currentSuite = '';
let currentSuiteFiltered = false;

function slash(value) {
  return String(value || '').replace(/\\/g, '/');
}

function b64(value) {
  return Buffer.from(String(value), 'utf8').toString('base64');
}

function indent(text, spaces = 6) {
  return String(text)
    .split(/\r?\n/)
    .slice(0, 14)
    .map((line) => `${' '.repeat(spaces)}${line.length > 400 ? `${line.slice(0, 400)}...` : line}`)
    .join('\n');
}

function formatFailure(error) {
  if (error && (error.code === 'ERR_ASSERTION' || error.name === 'AssertionError')) {
    return indent(error.message, 6);
  }
  return indent(error && error.stack ? error.stack : String(error), 6);
}

async function pathExists(target) {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function readJsonFile(target) {
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

async function treeFiles(directory, prefix = '') {
  const result = [];
  let children;
  try {
    children = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return result;
  }
  children.sort((left, right) => left.name.localeCompare(right.name));
  for (const child of children) {
    const relative = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.isDirectory()) {
      result.push(...(await treeFiles(path.join(directory, child.name), relative)));
    } else if (child.isFile()) {
      result.push(relative);
    }
  }
  return result;
}

function stripFrontmatter(markdown) {
  const value = String(markdown || '');
  if (!value.startsWith('---')) return value;
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(value);
  return match ? value.slice(match[0].length) : value;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === 'EPERM';
  }
}

async function waitFor(predicate, { timeoutMs = 10_000, intervalMs = 100, label = 'condition' } = {}) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > timeoutMs) {
      const suffix = lastError ? ` (last error: ${lastError.message || lastError})` : '';
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}${suffix}`);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

async function expectStatus(response, expected, context = '') {
  const actual = response && response.status;
  const detail = response && response.payload && response.payload.error ? `: ${response.payload.error.message}` : '';
  assert.equal(actual, expected, `${context ? `${context}: ` : ''}expected HTTP ${expected}, got ${actual}${detail}`);
}

async function expectError(response, expectedStatus, messageIncludes = '') {
  await expectStatus(response, expectedStatus);
  assert.ok(response.payload && response.payload.error, 'expected JSON error envelope');
  assert.equal(response.payload.error.status, expectedStatus, 'error.status should match HTTP status');
  assert.equal(typeof response.payload.error.message, 'string', 'error.message should be a string');
  if (messageIncludes) {
    assert.ok(
      response.payload.error.message.includes(messageIncludes),
      `error.message ${JSON.stringify(response.payload.error.message)} should include ${JSON.stringify(messageIncludes)}`,
    );
  }
}

async function readPidFile(file) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    const pid = Number(raw.trim());
    return Number.isInteger(pid) && pid > 0 ? pid : 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Minimal ZIP reader/writer (store method) for export/import tests
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    value = CRC_TABLE[(value ^ buffer[index]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function writeZip(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralChunks.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralChunks);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localChunks, centralDirectory, end]);
}

function readZip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) throw new Error('ZIP file is too small.');
  let end = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65_557); index -= 1) {
    if (buffer.readUInt32LE(index) === 0x06054b50) {
      end = index;
      break;
    }
  }
  if (end < 0) throw new Error('ZIP end-of-central-directory record not found.');
  const count = buffer.readUInt16LE(end + 10);
  let cursor = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('Invalid ZIP central directory.');
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.slice(cursor + 46, cursor + 46 + nameLength).toString('utf8');
    cursor += 46 + nameLength + extraLength + commentLength;
    if (!name || name.endsWith('/')) continue;
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Invalid ZIP local header: ${name}`);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.slice(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = compressed;
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);
    entries.push({ name, data });
  }
  return entries;
}

function zipEntry(entries, name) {
  return entries.find((entry) => entry.name === name);
}

function zipText(entries, name) {
  const entry = zipEntry(entries, name);
  if (!entry) throw new Error(`ZIP entry not found: ${name} (have: ${entries.map((item) => item.name).join(', ')})`);
  return entry.data.toString('utf8');
}

// ---------------------------------------------------------------------------
// Fake DSH host mount + HTTP handler driver
// ---------------------------------------------------------------------------
async function createInstance({ root, profileDir, cwd }) {
  process.env.DSH_PROFILE_DIR = profileDir;
  const hostState = { routes: [], skills: [], skillDisposals: 0, connection: null };
  const disposers = [];
  const ctx = {
    effect(fn) {
      const disposer = fn();
      if (typeof disposer === 'function') disposers.push(disposer);
      return disposer;
    },
    get(name) {
      if (name === 'skills') {
        return {
          register(spec) {
            hostState.skills.push(spec);
            return () => {
              hostState.skillDisposals += 1;
            };
          },
        };
      }
      if (name === 'workingDirectory') return { defaultDirectory: cwd };
      if (name === 'connection') return hostState.connection || undefined;
      return undefined;
    },
    webServer: {
      register(spec) {
        hostState.routes.push(spec);
        return () => {};
      },
    },
  };

  await plugin.apply(ctx);
  const route = hostState.routes.find((item) => item.path === API_PREFIX);
  if (!route || typeof route.handler !== 'function') {
    throw new Error(`apply(ctx) did not register a handler at ${API_PREFIX}`);
  }

  async function api(method, relativePath, options = {}) {
    const { json, raw, text, headers = {} } = options;
    let body = null;
    if (raw !== undefined) body = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    else if (json !== undefined) body = Buffer.from(JSON.stringify(json), 'utf8');
    else if (text !== undefined) body = Buffer.from(text, 'utf8');

    const req = Readable.from(body && body.length > 0 ? [body] : []);
    req.method = method;
    req.url = `${API_PREFIX}${relativePath.startsWith('/') ? relativePath : `/${relativePath}`}`;
    req.headers = { host: '127.0.0.1:0', ...headers };

    const res = {
      statusCode: 200,
      headers: {},
      chunks: [],
      ended: false,
      setHeader(name, value) {
        this.headers[String(name).toLowerCase()] = value;
      },
      getHeader(name) {
        return this.headers[String(name).toLowerCase()];
      },
      end(chunk) {
        if (chunk !== undefined) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        this.ended = true;
      },
    };

    await route.handler(req, res);
    const responseBody = Buffer.concat(res.chunks);
    const responseText = responseBody.toString('utf8');
    let payload = null;
    try {
      payload = JSON.parse(responseText);
    } catch {
      // Non-JSON responses (guide markdown, ZIPs, output files).
    }
    return { status: res.statusCode, headers: res.headers, body: responseBody, text: responseText, payload };
  }

  const instance = {
    root,
    profileDir,
    cwd,
    hostState,
    route,
    handler: route.handler,
    api,
    async remount() {
      return createInstance({ root, profileDir, cwd });
    },
    async dispose() {
      try {
        const state = await api('GET', '/state');
        const running = (state.payload?.runs || []).filter((run) => run.status === 'running');
        for (const run of running) {
          await api('POST', `/runs/${encodeURIComponent(run.id)}/stop`).catch(() => {});
        }
        if (running.length > 0) await new Promise((resolve) => setTimeout(resolve, 300));
      } catch {
        // Best-effort cleanup only.
      }
    },
  };

  instance.writeFile = async (name, content) => {
    const target = path.join(cwd, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    return target;
  };
  instance.workspace = path.join(profileDir, 'techhub', 'workspace');
  instance.techhubDir = path.join(profileDir, 'techhub');
  return instance;
}

async function mountHarness(options = {}) {
  const root = options.root || (await fs.mkdtemp(path.join(os.tmpdir(), 'techhub-host-test-')));
  if (!options.root) createdRoots.push(root);
  const profileDir = options.profileDir || path.join(root, 'profile');
  const cwd = options.cwd || path.join(root, 'cwd');
  await fs.mkdir(cwd, { recursive: true });
  return createInstance({ root, profileDir, cwd });
}

/** Save a full catalogue the same way the client does; returns the response. */
async function saveState(h, state) {
  const payload = {
    datasets: state.datasets || [],
    stages: state.stages || [],
    templates: state.templates || [],
    tasks: state.tasks || [],
  };
  return h.api('PUT', '/state', { json: payload });
}

async function startTaskRun(h, taskId) {
  return h.api('POST', '/runs', { json: { taskId } });
}

async function waitForRun(h, runId, timeoutMs = 20_000) {
  let run;
  const started = Date.now();
  for (;;) {
    const response = await h.api('GET', `/runs/${encodeURIComponent(runId)}`);
    if (response.status !== 200) throw new Error(`GET /runs/${runId} -> ${response.status}: ${response.text.slice(0, 200)}`);
    run = response.payload;
    if (run.status !== 'running') break;
    if (Date.now() - started > timeoutMs) throw new Error(`run ${runId} did not settle within ${timeoutMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  // executeRun() writes run.json/log artifacts after flipping run.status; wait for the snapshot.
  await waitFor(
    async () => {
      try {
        const snapshot = await readJsonFile(path.join(run.resultsDir, 'run.json'));
        return snapshot.status === run.status || (run.status === 'stopped' && snapshot.status === 'stopped');
      } catch {
        return false;
      }
    },
    { timeoutMs: 5_000, intervalMs: 100, label: `run.json for ${runId} to reflect ${run.status}` },
  );
  // Give the trailing scheduleSave() a moment to land store.json.
  await new Promise((resolve) => setTimeout(resolve, 150));
  return run;
}

async function runTaskToCompletion(h, taskId, timeoutMs = 20_000) {
  const started = await startTaskRun(h, taskId);
  await expectStatus(started, 201, `POST /runs (${taskId})`);
  return waitForRun(h, started.payload.id, timeoutMs);
}

async function waitForPidFile(file, timeoutMs = 6_000) {
  return waitFor(
    async () => {
      const pid = await readPidFile(file);
      return pid > 0 ? pid : 0;
    },
    { timeoutMs, intervalMs: 50, label: `pid file ${file}` },
  );
}

// ---------------------------------------------------------------------------
// Test registry
// ---------------------------------------------------------------------------
function recordFailure(name, error, bug) {
  stats.failed += 1;
  console.log(`FAIL  ${name}${bug ? `  [BUG:${bug.id}]` : ''}`);
  console.log(formatFailure(error));
  if (bug) {
    const entry = bugOccurrences.get(bug.id) || { meta: bug, checks: [] };
    entry.checks.push({ name, message: error && error.message ? error.message : String(error) });
    bugOccurrences.set(bug.id, entry);
  } else {
    untaggedFailures.push(name);
  }
}

async function check(name, fn, options = {}) {
  if (currentSuiteFiltered) {
    stats.skipped += 1;
    return;
  }
  try {
    await fn();
    stats.passed += 1;
    console.log(`PASS  ${name}`);
  } catch (error) {
    recordFailure(name, error, options.bug);
  }
}

async function suite(name, fn) {
  currentSuite = name;
  currentSuiteFiltered = FILTER !== '' && !name.toLowerCase().includes(FILTER);
  if (currentSuiteFiltered) return;
  console.log(`\n=== ${name} ===`);
  let h;
  try {
    h = await mountHarness();
    await fn(h);
  } catch (error) {
    recordFailure(`[${name}] suite crashed`, error, null);
  } finally {
    if (h) await h.dispose();
  }
}

// ---------------------------------------------------------------------------
// Suites are appended below.
// ---------------------------------------------------------------------------

async function getState(h) {
  const response = await h.api('GET', '/state');
  await expectStatus(response, 200, 'GET /state');
  return response.payload;
}

// ===========================================================================
// 1. Mount, route and skill registration
// ===========================================================================
await suite('mount, route and skill registration', async (h) => {
  await check('plugin module exports name, inject and apply', () => {
    assert.equal(plugin.name, 'tech-hub');
    assert.ok(Array.isArray(plugin.inject) && plugin.inject.includes('webServer') && plugin.inject.includes('skills'));
    assert.equal(typeof plugin.apply, 'function');
  });

  await check('apply(ctx) registers one prefix route at /techhub/api', () => {
    assert.equal(h.hostState.routes.length, 1);
    const route = h.hostState.routes[0];
    assert.equal(route.kind, 'prefix');
    assert.equal(route.path, '/techhub/api');
    assert.equal(typeof route.handler, 'function');
  });

  await check('apply(ctx) registers the tech-hub runtime skill with stripped frontmatter', async () => {
    assert.equal(h.hostState.skills.length, 1);
    const skill = h.hostState.skills[0];
    assert.equal(skill.name, 'tech-hub');
    assert.equal(skill.source, 'runtime');
    assert.ok(skill.description.length > 0 && skill.description.length <= 480);
    assert.ok(skill.whenToUse.length > 0);
    assert.equal(skill.resourceBase?.kind, 'directory');
    assert.equal(skill.resourceBase?.path, path.join(PLUGIN_DIR, 'skills', 'tech-hub'));
    const bundled = stripFrontmatter(await fs.readFile(SKILL_PATH, 'utf8'));
    assert.equal(skill.content, bundled);
    assert.ok(skill.content.trimStart().startsWith('# TechHub Agent 使用指南'));
    assert.ok(!skill.content.startsWith('---'), 'frontmatter must be stripped from skill content');
  });

  await check('GET /state returns the empty store and default settings', async () => {
    const response = await h.api('GET', '/state');
    await expectStatus(response, 200);
    const state = response.payload;
    assert.equal(state.version, 1);
    assert.deepEqual(state.datasets, []);
    assert.deepEqual(state.stages, []);
    assert.deepEqual(state.templates, []);
    assert.deepEqual(state.tasks, []);
    assert.deepEqual(state.runs, []);
    assert.equal(state.saveError, null);
    assert.equal(state.settings.workspace, h.workspace);
    assert.equal(state.settings.defaultWorkspace, h.workspace);
    assert.equal(state.settings.configured, '');
    assert.equal(state.settings.theme, 'default');
    assert.equal(state.settings.language, 'auto');
    assert.ok(String(response.headers['content-type']).startsWith('application/json'));
    assert.equal(response.headers['cache-control'], 'no-store');
  });

  await check('startup materializes store.json, workspace manifest and library roots', async () => {
    const storeFile = path.join(h.techhubDir, 'store.json');
    const manifestFile = path.join(h.workspace, 'techhub-workspace.json');
    assert.ok(await pathExists(storeFile), 'store.json should exist');
    assert.ok(await pathExists(manifestFile), 'techhub-workspace.json should exist');
    const store = await readJsonFile(storeFile);
    assert.equal(store.version, 1);
    assert.deepEqual(store.datasets, []);
    const manifest = await readJsonFile(manifestFile);
    assert.equal(manifest.format, 'techhub-workspace');
    assert.equal(manifest.version, 1);
    assert.equal(manifest.includeTasks, true);
    assert.ok(typeof manifest.updatedAt === 'number');
    assert.deepEqual(manifest.datasets, []);
    assert.deepEqual(manifest.stages, []);
    assert.deepEqual(manifest.templates, []);
    assert.deepEqual(manifest.tasks, []);
    for (const folder of ['datasets', 'stages', 'templates']) {
      assert.ok((await fs.stat(path.join(h.workspace, folder))).isDirectory(), `${folder}/ should exist`);
    }
  });
});

// ===========================================================================
// 2a. State normalization, stage library normalization and folder materialization
// ===========================================================================
await suite('state normalization and library folders', async (h) => {
  const stageBase = {
    description: '',
    timeoutSec: 0,
    inputs: [],
    parameters: [],
    outputs: [],
    assetKind: '',
    assetName: '',
    assetFileCount: 0,
    assetSize: 0,
  };

  const datasets = [
    {
      id: 'ds-ok',
      name: 'CSV Data',
      description: 'd',
      format: 'csv',
      raw: 'a,b\n1,2\n',
      columns: ['a', 7, 'b'],
      rowCount: 2.9,
      sourceName: 'x.csv',
      createdAt: 100,
      updatedAt: 200,
    },
    { id: 'ds-bad-format', name: 'Bad Format', format: 'xml', raw: '', createdAt: 11, updatedAt: 12 },
    { id: '   ', name: 'Blank', createdAt: 13, updatedAt: 13 },
    { name: 'No Id', createdAt: 14, updatedAt: 14 },
    { id: 'ds-neg', name: 'Neg', rowCount: -3.4, createdAt: 15, updatedAt: 16 },
    { id: 'ds-noname', createdAt: 17, updatedAt: 18 },
  ];

  const stages = [
    {
      id: 'st-ok',
      name: 'Stage OK',
      description: 'desc',
      command: '  echo hello  ',
      args: ' world ',
      timeoutSec: 999999,
      inputs: [
        { id: 'in-payload', name: 'payload', type: 'file', description: 'd' },
        { name: 'optional', type: 'number', required: false },
        { name: 'bad-name' },
        { name: 'payload', type: 'string' },
        { name: 'dirin', type: 'directory' },
      ],
      parameters: [
        { name: 'THRESHOLD', type: 'number', defaultValue: '0.5' },
        { name: 'payload', type: 'string', defaultValue: 'dup' },
        { name: 'THRESHOLD', type: 'string', defaultValue: 'dup' },
        { name: 'bad-name', type: 'string' },
        { name: 'flag', type: 'file', defaultValue: 'x' },
        { name: 'LIMIT', type: 'number', defaultValue: 5 },
      ],
      outputs: [
        { name: 'result', type: 'directory', file: 'sub/result' },
        { name: 'weird', type: 'weird', file: 'weird.txt' },
        { name: 'bad-name', file: 'x' },
        { name: 'emptyfile', file: '' },
        { name: 'result', file: 'dup.txt' },
      ],
      assetKind: 'file',
      assetName: 'my asset',
      assetFileCount: 3.9,
      assetSize: 12.2,
      createdAt: 30,
      updatedAt: 31,
    },
    { id: 'st-ok', name: 'Duplicate Stage', command: 'echo dup', createdAt: 32, updatedAt: 33 },
    { id: '', name: 'No Id', createdAt: 33, updatedAt: 33 },
    { id: 'st-second', name: 'Second', command: 'echo second', createdAt: 34, updatedAt: 35 },
    {
      id: 'st-badasset',
      name: 'Bad Asset',
      command: 'echo a',
      assetKind: 'zip',
      assetName: 'z',
      assetFileCount: 2,
      assetSize: 3,
      createdAt: 36,
      updatedAt: 37,
    },
    { id: 'st-arg', name: 'Arg Only', args: '--flag', timeoutSec: '12.6', createdAt: 38, updatedAt: 39 },
  ];

  const templates = [
    {
      id: 't-ok',
      name: 'Template OK',
      description: 'td',
      datasetId: ' ds-ok ',
      createdAt: 50,
      updatedAt: 60,
      parameters: [
        { key: 'WEIGHT', type: 'number', defaultValue: '1.5', description: 'w' },
        { key: '1BAD', type: 'string' },
        { key: 'WEIGHT', type: 'string', defaultValue: 'dup' },
        { key: 'MODE', type: 'mystery', defaultValue: 'auto' },
        { key: 'TAG', type: 'string', defaultValue: 123 },
      ],
      stages: [
        {
          id: 'ts-1',
          stageId: 'st-ok',
          // Required inputs must be bound on a new template; undeclared globals
          // are cleared during normalization, so the stored sources end up null.
          inputs: [
            { name: 'payload', source: { kind: 'global', name: 'UNDECLARED' } },
            { name: 'dirin', source: { kind: 'global', name: 'UNDECLARED' } },
          ],
        },
        { id: 'ts-1', stageId: 'st-second' },
        { id: 'ts-missing', stageId: 'nope' },
      ],
    },
  ];

  const tasks = [
    {
      id: 'task-ok',
      name: 'Task OK',
      description: 'd',
      cwd: '/tmp/x',
      datasetId: 'ds-ok',
      createdAt: 70,
      updatedAt: 80,
      groups: [
        {
          id: 'g-control',
          name: 'Control',
          role: 'control',
          templateId: 't-ok',
          parameters: [
            { key: 'WEIGHT', value: '2' },
            { key: 'WEIGHT', value: '3' },
            { key: 'bad-key', value: 'x' },
            'junk',
          ],
          stageConfigs: [
            {
              stageId: 'ts-1',
              name: 'N',
              command: 'echo',
              args: 'hi',
              timeoutSec: 999999,
              inputs: [
                { name: 'payload', type: 'file', source: { kind: 'output', stageId: 'ts-0', name: 'out' } },
                { name: 'bad-name' },
              ],
              parameters: [{ name: 'THRESHOLD', defaultValue: '0.5', source: { kind: 'global', name: 'WEIGHT' } }],
              outputs: [{ name: 'out', file: 'out.json' }],
            },
          ],
        },
        { id: 'g-treat', role: 'treatment', templateId: 't-ok', stageConfigs: [] },
        { id: 'g-role', role: 'weird', stageConfigs: [] },
        { id: '', role: 'treatment' },
      ],
    },
    { id: 'task-no-control', name: 'No Control', groups: [{ id: 'g1', role: 'treatment' }] },
    {
      id: 'task-two-controls',
      name: 'Two Controls',
      groups: [
        { id: 'g1', role: 'control' },
        { id: 'g2', role: 'control' },
      ],
    },
    { id: 'task-no-groups', name: 'No Groups', groups: [] },
    { id: 'task-defaults', createdAt: 84, updatedAt: 85, groups: [{ id: 'g1', role: 'control' }] },
  ];

  let saved;
  await check('PUT /state returns normalized datasets (invalid entries dropped, format/columns/rowCount defaults)', async () => {
    const response = await saveState(h, { datasets, stages, templates, tasks, runs: [{ id: 'fake-run' }] });
    await expectStatus(response, 200);
    saved = response.payload;
    assert.deepEqual(saved.datasets, [
      {
        id: 'ds-ok',
        name: 'CSV Data',
        description: 'd',
        format: 'csv',
        raw: 'a,b\n1,2\n',
        columns: ['a', 'b'],
        rowCount: 2,
        sourceName: 'x.csv',
        createdAt: 100,
        updatedAt: 200,
      },
      {
        id: 'ds-bad-format',
        name: 'Bad Format',
        description: '',
        format: 'jsonl',
        raw: '',
        columns: [],
        rowCount: 0,
        sourceName: '',
        createdAt: 11,
        updatedAt: 12,
      },
      {
        id: 'ds-neg',
        name: 'Neg',
        description: '',
        format: 'jsonl',
        raw: '',
        columns: [],
        rowCount: 0,
        sourceName: '',
        createdAt: 15,
        updatedAt: 16,
      },
      {
        id: 'ds-noname',
        name: 'Untitled dataset',
        description: '',
        format: 'jsonl',
        raw: '',
        columns: [],
        rowCount: 0,
        sourceName: '',
        createdAt: 17,
        updatedAt: 18,
      },
    ]);
  });

  await check('PUT /state normalizes the stage library (ports, clashes, command+args, timeout, asset)', async () => {
    assert.ok(saved, 'previous save must have succeeded');
    assert.equal(saved.stages.length, 4);
    assert.deepEqual(
      saved.stages.map((stage) => stage.id),
      ['st-ok', 'st-second', 'st-badasset', 'st-arg'],
    );
    const ok = saved.stages[0];
    assert.equal(ok.name, 'Stage OK');
    assert.equal(ok.command, 'echo hello world', 'command and legacy args should merge and trim');
    assert.equal(ok.timeoutSec, 86_400, 'timeout should clamp to the documented maximum');
    assert.equal(ok.inputs.length, 3);
    assert.deepEqual(ok.inputs, [
      { id: 'in-payload', name: 'payload', type: 'file', required: true, description: 'd' },
      { id: 'in-optional', name: 'optional', type: 'number', required: false, description: '' },
      { id: 'in-dirin', name: 'dirin', type: 'directory', required: true, description: '' },
    ]);
    assert.deepEqual(ok.parameters, [
      { id: 'param-THRESHOLD', name: 'THRESHOLD', type: 'number', defaultValue: '0.5', description: '' },
      { id: 'param-flag', name: 'flag', type: 'string', defaultValue: 'x', description: '' },
      { id: 'param-LIMIT', name: 'LIMIT', type: 'number', defaultValue: '', description: '' },
    ]);
    assert.deepEqual(ok.outputs, [
      { id: 'output-result', name: 'result', type: 'directory', file: 'sub/result' },
      { id: 'output-weird', name: 'weird', type: 'file', file: 'weird.txt' },
    ]);
    assert.equal(ok.assetKind, 'file');
    assert.equal(ok.assetName, 'my asset');
    assert.equal(ok.assetFileCount, 3);
    assert.equal(ok.assetSize, 12);
    assert.equal(ok.createdAt, 30);
    assert.equal(ok.updatedAt, 31);

    const second = saved.stages[1];
    assert.deepEqual(second, {
      id: 'st-second',
      name: 'Second',
      ...stageBase,
      command: 'echo second',
      createdAt: 34,
      updatedAt: 35,
    });
    const badAsset = saved.stages[2];
    assert.equal(badAsset.assetKind, '');
    assert.equal(badAsset.assetName, '');
    assert.equal(badAsset.assetFileCount, 0);
    assert.equal(badAsset.assetSize, 0);
    const argOnly = saved.stages[3];
    assert.equal(argOnly.name, 'Arg Only');
    assert.equal(argOnly.command, '--flag');
    assert.equal(argOnly.timeoutSec, 13);
  });

  await check('PUT /state normalizes templates (globals, stage refs, duplicate instance ids, auto-expanded bindings)', async () => {
    assert.equal(saved.templates.length, 1);
    const template = saved.templates[0];
    assert.equal(template.name, 'Template OK');
    assert.equal(template.description, 'td');
    assert.equal(template.datasetId, 'ds-ok');
    assert.equal(template.createdAt, 50);
    assert.equal(template.updatedAt, 60);
    assert.deepEqual(template.parameters, [
      { id: 'param-WEIGHT', key: 'WEIGHT', type: 'number', defaultValue: '1.5', description: 'w' },
      { id: 'param-MODE', key: 'MODE', type: 'string', defaultValue: 'auto', description: '' },
      { id: 'param-TAG', key: 'TAG', type: 'string', defaultValue: '', description: '' },
    ]);
    assert.equal(template.stages.length, 2);
    assert.deepEqual(
      template.stages.map((entry) => ({ id: entry.id, stageId: entry.stageId })),
      [
        { id: 'ts-1', stageId: 'st-ok' },
        { id: 'st-second~2', stageId: 'st-second' },
      ],
    );
    assert.deepEqual(template.stages[0].inputs, [
      { id: 'binding-payload', name: 'payload', source: null },
      { id: 'binding-optional', name: 'optional', source: null },
      { id: 'binding-dirin', name: 'dirin', source: null },
    ]);
    assert.deepEqual(template.stages[0].parameters, [
      { id: 'binding-THRESHOLD', name: 'THRESHOLD', defaultValue: '0.5', source: null },
      { id: 'binding-flag', name: 'flag', defaultValue: 'x', source: null },
      { id: 'binding-LIMIT', name: 'LIMIT', defaultValue: '', source: null },
    ]);
    assert.deepEqual(template.stages[0].inputRefs, []);
  });

  await check('PUT /state normalizes tasks (single Control group, defaults, stage snapshots) and filters runs', async () => {
    assert.equal(saved.tasks.length, 2);
    assert.deepEqual(
      saved.tasks.map((task) => task.id),
      ['task-ok', 'task-defaults'],
    );
    const task = saved.tasks[0];
    assert.equal(task.name, 'Task OK');
    assert.equal(task.description, 'd');
    assert.equal(task.cwd, '/tmp/x');
    assert.equal(task.datasetId, 'ds-ok');
    assert.equal(task.createdAt, 70);
    assert.equal(task.updatedAt, 80);
    assert.equal(task.groups.length, 3);
    assert.deepEqual(
      task.groups.map((group) => ({ id: group.id, name: group.name, role: group.role })),
      [
        { id: 'g-control', name: 'Control', role: 'control' },
        { id: 'g-treat', name: 'Treatment 1', role: 'treatment' },
        { id: 'g-role', name: 'Treatment 2', role: 'treatment' },
      ],
    );
    assert.deepEqual(task.groups[0].parameters, [{ key: 'WEIGHT', value: '2' }]);
    assert.deepEqual(task.groups[0].stageConfigs, [
      {
        stageId: 'ts-1',
        libraryStageId: '',
        name: 'N',
        command: 'echo hi',
        timeoutSec: 86_400,
        assetKind: '',
        assetName: '',
        inputs: [{ id: 'binding-payload', name: 'payload', type: 'file', source: { kind: 'output', stageId: 'ts-0', name: 'out' } }],
        parameters: [
          {
            id: 'binding-THRESHOLD',
            name: 'THRESHOLD',
            defaultValue: '0.5',
            source: { kind: 'global', stageId: '', name: 'WEIGHT' },
          },
        ],
        outputs: [{ id: 'output-out', name: 'out', type: 'file', file: 'out.json' }],
        inputRefs: [],
      },
    ]);
    assert.deepEqual(saved.tasks[1], {
      id: 'task-defaults',
      name: 'Untitled task',
      description: '',
      datasetId: '',
      cwd: '',
      groups: [{ id: 'g1', name: 'Control', role: 'control', templateId: '', parameters: [], stageConfigs: [] }],
      createdAt: 84,
      updatedAt: 85,
    });
    assert.deepEqual(saved.runs, [], 'runs in a PUT body are ignored; tasks without exactly one Control group are dropped');
  });

  await check('workspace manifest and per-item folders mirror the normalized catalogue', async () => {
    const manifest = await readJsonFile(path.join(h.workspace, 'techhub-workspace.json'));
    assert.equal(manifest.format, 'techhub-workspace');
    assert.equal(manifest.includeTasks, true);
    assert.deepEqual(
      manifest.datasets.map((item) => item.id),
      ['ds-ok', 'ds-bad-format', 'ds-neg', 'ds-noname'],
    );
    assert.deepEqual(
      manifest.stages.map((item) => item.id),
      ['st-ok', 'st-second', 'st-badasset', 'st-arg'],
    );
    assert.deepEqual(
      manifest.templates.map((item) => item.id),
      ['t-ok'],
    );
    assert.deepEqual(
      manifest.tasks.map((item) => item.id),
      ['task-ok', 'task-defaults'],
    );

    const dsFolder = path.join(h.workspace, 'datasets', 'CSV_Data__ds-ok');
    assert.equal(await fs.readFile(path.join(dsFolder, 'data.csv'), 'utf8'), 'a,b\n1,2\n');
    const dsMarker = await readJsonFile(path.join(dsFolder, 'dataset.json'));
    assert.equal(dsMarker.id, 'ds-ok');
    assert.equal(dsMarker.name, 'CSV Data');
    assert.equal(dsMarker.format, 'csv');
    assert.equal(dsMarker.file, 'data.csv');
    assert.deepEqual(dsMarker.columns, ['a', 'b']);
    assert.equal(dsMarker.rowCount, 2);
    assert.equal(dsMarker.sourceName, 'x.csv');
    assert.ok(await pathExists(path.join(h.workspace, 'datasets', 'Bad_Format__ds-bad-format', 'data.jsonl')));
    assert.ok(await pathExists(path.join(h.workspace, 'datasets', 'Untitled_dataset__ds-noname', 'dataset.json')));

    const stageMarker = await readJsonFile(path.join(h.workspace, 'stages', 'Stage_OK__st-ok', 'stage.json'));
    assert.equal(stageMarker.format, 'techhub-stage');
    assert.equal(stageMarker.version, 1);
    assert.equal(stageMarker.id, 'st-ok');
    assert.equal(stageMarker.command, 'echo hello world');
    assert.equal(stageMarker.timeoutSec, 86_400);
    assert.deepEqual(
      stageMarker.inputs.map((input) => input.name),
      ['payload', 'optional', 'dirin'],
    );
    assert.ok(await pathExists(path.join(h.workspace, 'stages', 'Arg_Only__st-arg', 'stage.json')));

    const templateMarker = await readJsonFile(path.join(h.workspace, 'templates', 'Template_OK__t-ok', 'template.json'));
    assert.equal(templateMarker.format, 'techhub-template');
    assert.equal(templateMarker.version, 1);
    assert.equal(templateMarker.id, 't-ok');
    assert.equal(templateMarker.datasetId, 'ds-ok');
    assert.deepEqual(
      templateMarker.stages.map((entry) => entry.id),
      ['ts-1', 'st-second~2'],
    );
  });

  await check('renaming a dataset, stage and template moves their materialized folders', async () => {
    const current = await getState(h);
    const renamed = await saveState(h, {
      datasets: current.datasets.map((item) => (item.id === 'ds-ok' ? { ...item, name: 'CSV Renamed' } : item)),
      stages: current.stages.map((item) => (item.id === 'st-second' ? { ...item, name: 'Second Renamed' } : item)),
      templates: current.templates.map((item) => ({ ...item, name: 'Template Renamed' })),
      tasks: current.tasks,
    });
    await expectStatus(renamed, 200);
    assert.equal(renamed.payload.datasets.find((item) => item.id === 'ds-ok').name, 'CSV Renamed');

    for (const oldFolder of [
      path.join(h.workspace, 'datasets', 'CSV_Data__ds-ok'),
      path.join(h.workspace, 'stages', 'Second__st-second'),
      path.join(h.workspace, 'templates', 'Template_OK__t-ok'),
    ]) {
      assert.equal(await pathExists(oldFolder), false, `${path.basename(oldFolder)} should be removed after rename`);
    }
    assert.equal(
      await fs.readFile(path.join(h.workspace, 'datasets', 'CSV_Renamed__ds-ok', 'data.csv'), 'utf8'),
      'a,b\n1,2\n',
    );
    const stageMarker = await readJsonFile(path.join(h.workspace, 'stages', 'Second_Renamed__st-second', 'stage.json'));
    assert.equal(stageMarker.name, 'Second Renamed');
    const templateMarker = await readJsonFile(
      path.join(h.workspace, 'templates', 'Template_Renamed__t-ok', 'template.json'),
    );
    assert.equal(templateMarker.name, 'Template Renamed');
  });

  await check('removing items deletes their folders but keeps task snapshots', async () => {
    const current = await getState(h);
    const removed = await saveState(h, {
      datasets: current.datasets.filter((item) => item.id !== 'ds-neg'),
      stages: current.stages.filter((item) => item.id !== 'st-arg'),
      templates: current.templates.filter((item) => item.id !== 't-ok'),
      tasks: current.tasks,
    });
    await expectStatus(removed, 200);
    assert.deepEqual(
      removed.payload.stages.map((item) => item.id),
      ['st-ok', 'st-second', 'st-badasset'],
    );
    assert.deepEqual(removed.payload.templates, []);
    assert.equal(removed.payload.tasks.length, 2, 'task snapshots are not rewritten when a template is deleted');
    assert.equal(await pathExists(path.join(h.workspace, 'datasets', 'Neg__ds-neg')), false);
    assert.equal(await pathExists(path.join(h.workspace, 'stages', 'Arg_Only__st-arg')), false);
    assert.equal(await pathExists(path.join(h.workspace, 'templates', 'Template_Renamed__t-ok')), false);
    assert.ok(await pathExists(path.join(h.workspace, 'stages', 'Stage_OK__st-ok', 'stage.json')));
    assert.ok(await pathExists(path.join(h.workspace, 'datasets', 'CSV_Renamed__ds-ok', 'dataset.json')));
  });

  await check(
    'duplicate dataset, template and task ids are rejected or deduped',
    async () => {
      const controlGroup = () => ({
        id: 'g1',
        name: 'Control',
        role: 'control',
        templateId: '',
        parameters: [],
        stageConfigs: [],
      });
      const response = await saveState(h, {
        datasets: [
          { id: 'dup-ds', name: 'DS One', format: 'jsonl', raw: '{"a":1}\n' },
          { id: 'dup-ds', name: 'DS Two', format: 'jsonl', raw: '{"a":2}\n' },
        ],
        stages: [],
        templates: [
          { id: 'dup-tpl', name: 'Template One' },
          { id: 'dup-tpl', name: 'Template Two' },
        ],
        tasks: [
          { id: 'dup-task', name: 'Task One', groups: [controlGroup()] },
          { id: 'dup-task', name: 'Task Two', groups: [controlGroup()] },
        ],
      });
      assert.equal(response.status, 200);
      const count = (items, id) => items.filter((item) => item.id === id).length;
      const duplicates = [
        ['datasets', count(response.payload.datasets, 'dup-ds')],
        ['templates', count(response.payload.templates, 'dup-tpl')],
        ['tasks', count(response.payload.tasks, 'dup-task')],
      ].filter(([, value]) => value > 1);
      assert.equal(
        duplicates.length,
        0,
        `expected duplicate ids to be dropped or rejected, got: ${duplicates.map(([name, value]) => `${name}=${value}`).join(', ')}`,
      );
    },
    { bug: BUGS.duplicateIds },
  );
});

// ===========================================================================
// 2b. Legacy inline-stage migration, stages-omission semantics, runs filtering
// ===========================================================================
await suite('legacy migration, stages omission and runs filtering', async (h) => {
  await check('PUT /state lifts legacy inline template stages into the library and rewrites {{input}} wiring', async () => {
    const response = await h.api('PUT', '/state', {
      json: {
        datasets: [],
        stages: [],
        templates: [
          {
            id: 't-legacy',
            name: 'Legacy',
            description: 'from old',
            createdAt: 111,
            updatedAt: 222,
            stages: [
              {
                id: 'legacy-clean',
                name: 'Clean',
                command: 'node clean.js',
                args: '{{queries}}',
                outputs: [{ name: 'cleaned', file: 'cleaned.json' }],
              },
              {
                id: 'legacy-score',
                name: 'Score',
                command: 'node score.js',
                args: '{{queries}}',
                outputs: [{ name: 'score', file: 'score.json' }],
                inputRefs: [{ key: 'queries', stageId: 'legacy-clean', outputName: 'cleaned' }],
              },
            ],
          },
        ],
        tasks: [],
      },
    });
    await expectStatus(response, 200);
    const state = response.payload;
    assert.equal(state.stages.length, 2, 'legacy inline stages are lifted into the stage library');
    const clean = state.stages.find((stage) => stage.id === 'legacy-clean');
    const score = state.stages.find((stage) => stage.id === 'legacy-score');
    assert.ok(clean && score);
    assert.equal(clean.name, 'Clean');
    assert.equal(clean.command, 'node clean.js {{queries}}', 'unknown legacy placeholders are left untouched');
    assert.equal(clean.args, undefined, 'legacy args are folded into command');
    assert.equal(clean.createdAt, 111);
    assert.equal(clean.updatedAt, 222);
    assert.deepEqual(clean.outputs, [{ id: 'output-cleaned', name: 'cleaned', type: 'file', file: 'cleaned.json' }]);
    assert.equal(score.command, 'node score.js @@queries@@', 'declared legacy input placeholders become @@name@@');
    assert.equal(score.args, undefined);
    assert.deepEqual(score.inputs, [{ id: 'in-queries', name: 'queries', type: 'string', required: true, description: '' }]);

    assert.equal(state.templates.length, 1);
    const template = state.templates[0];
    assert.equal(template.description, 'from old');
    assert.equal(template.datasetId, '');
    assert.equal(template.createdAt, 111);
    assert.equal(template.updatedAt, 222);
    assert.deepEqual(
      template.stages.map((entry) => ({ id: entry.id, stageId: entry.stageId })),
      [
        { id: 'legacy-clean', stageId: 'legacy-clean' },
        { id: 'legacy-score', stageId: 'legacy-score' },
      ],
    );
    assert.deepEqual(template.stages[0].inputs, []);
    assert.deepEqual(template.stages[1].inputs, [
      { id: 'binding-queries', name: 'queries', source: { kind: 'output', stageId: 'legacy-clean', name: 'cleaned' } },
    ]);
    assert.deepEqual(template.stages[1].inputRefs, [], 'legacy inputRefs are cleared after conversion');

    assert.ok(await pathExists(path.join(h.workspace, 'stages', 'Clean__legacy-clean', 'stage.json')));
    assert.ok(await pathExists(path.join(h.workspace, 'stages', 'Score__legacy-score', 'stage.json')));
    assert.ok(await pathExists(path.join(h.workspace, 'templates', 'Legacy__t-legacy', 'template.json')));
  });

  await check('omitting stages in PUT /state keeps the current stage library', async () => {
    const current = await getState(h);
    const response = await h.api('PUT', '/state', {
      json: {
        datasets: current.datasets,
        templates: current.templates,
        tasks: current.tasks,
      },
    });
    await expectStatus(response, 200);
    assert.deepEqual(
      response.payload.stages.map((stage) => stage.id),
      ['legacy-clean', 'legacy-score'],
      'a client that omits stages must not wipe the library',
    );
    assert.equal(response.payload.templates[0].stages.length, 2);
  });

  await check('explicit stages: [] clears the library and removes stage references from templates', async () => {
    const current = await getState(h);
    const response = await h.api('PUT', '/state', {
      json: {
        datasets: current.datasets,
        stages: [],
        templates: current.templates,
        tasks: current.tasks,
      },
    });
    await expectStatus(response, 200);
    assert.deepEqual(response.payload.stages, []);
    assert.equal(response.payload.templates.length, 1);
    assert.deepEqual(response.payload.templates[0].stages, [], 'references to removed library stages are dropped');
    assert.equal(await pathExists(path.join(h.workspace, 'stages', 'Clean__legacy-clean')), false);
  });

  await check('PUT /state removing a task stops its active run and deletes its run records', async () => {
    await h.writeFile('state-echo.js', "console.log('echo-state');\n");
    await h.writeFile(
      'state-sleep.js',
      "const fs = require('fs');\n" +
        'fs.writeFileSync(process.argv[3], String(process.pid));\n' +
        'setTimeout(() => {}, Number(process.argv[2] || 15000));\n',
    );
    const taskA = {
      id: 'task-a',
      name: 'Task A',
      cwd: '',
      groups: [
        {
          id: 'g-a',
          name: 'Control',
          role: 'control',
          templateId: '',
          parameters: [],
          stageConfigs: [{ stageId: 'ts-fast', name: 'State Fast', command: 'node state-echo.js fast', outputs: [] }],
        },
      ],
    };
    const taskB = {
      id: 'task-b',
      name: 'Task B',
      cwd: '',
      groups: [
        {
          id: 'g-b',
          name: 'Control',
          role: 'control',
          templateId: '',
          parameters: [],
          stageConfigs: [
            { stageId: 'ts-sleep', name: 'State Sleep', command: 'node state-sleep.js 15000 state-sleep.pid', outputs: [] },
          ],
        },
      ],
    };
    const seeded = await saveState(h, {
      datasets: [{ id: 'ds-run', name: 'Run DS', format: 'jsonl', raw: '{"a":1}\n', columns: ['a'], rowCount: 1 }],
      stages: [
        { id: 'st-fast', name: 'State Fast', command: 'node state-echo.js fast' },
        { id: 'st-sleep', name: 'State Sleep', command: 'node state-sleep.js 15000 state-sleep.pid' },
      ],
      templates: [],
      tasks: [taskA, taskB],
    });
    await expectStatus(seeded, 200);

    const runA = await runTaskToCompletion(h, 'task-a');
    assert.equal(runA.status, 'completed');
    const startedB = await startTaskRun(h, 'task-b');
    await expectStatus(startedB, 201, 'POST /runs (task-b)');
    const runB = startedB.payload;
    const sleepPid = await waitForPidFile(path.join(h.cwd, 'state-sleep.pid'));
    assert.equal(isPidAlive(sleepPid), true, 'sleep process should be running before the filter');

    const current = await getState(h);
    const filtered = await h.api('PUT', '/state', {
      json: {
        datasets: current.datasets,
        stages: current.stages,
        templates: current.templates,
        tasks: [taskA],
        runs: [{ id: 'fake-run' }],
      },
    });
    await expectStatus(filtered, 200);
    assert.equal(filtered.payload.tasks.length, 1);
    assert.equal(filtered.payload.tasks[0].id, 'task-a');
    assert.deepEqual(
      filtered.payload.runs.map((run) => run.id),
      [runA.id],
      'runs whose task was removed are deleted; runs in the payload are ignored',
    );
    const gone = await h.api('GET', `/runs/${encodeURIComponent(runB.id)}`);
    await expectError(gone, 404, 'Run not found');
    await waitFor(
      async () => {
        try {
          const snapshot = await readJsonFile(path.join(runB.resultsDir, 'run.json'));
          return snapshot.status === 'stopped';
        } catch {
          return false;
        }
      },
      { timeoutMs: 8_000, intervalMs: 100, label: 'removed task run snapshot to become stopped' },
    );
    await waitFor(() => !isPidAlive(sleepPid), {
      timeoutMs: 8_000,
      intervalMs: 100,
      label: 'removed task sleep process to exit',
    });
    const after = await getState(h);
    assert.deepEqual(
      after.runs.map((run) => run.id),
      [runA.id],
    );
    assert.equal(after.runs[0].groups[0].stages[0].stdout, 'echo-state\n');
  });
});

// ===========================================================================
// 3. Template bindings, sources, type compatibility and validation
// ===========================================================================
await suite('template bindings and validation', async (h) => {
  const stageA = {
    id: 's-a',
    name: 'A',
    command: 'echo a @@out@@',
    inputs: [],
    parameters: [
      { id: 'p-num', name: 'NUM', type: 'number', defaultValue: '1' },
      { id: 'p-str', name: 'STR', type: 'string', defaultValue: 's' },
    ],
    outputs: [
      { id: 'o-out', name: 'out', type: 'file', file: 'out.txt' },
      { id: 'o-dir', name: 'dir', type: 'directory', file: 'd' },
    ],
  };
  const stageB = {
    id: 's-b',
    name: 'B',
    command: 'echo b',
    inputs: [
      { id: 'in-file', name: 'fileIn', type: 'file', required: true },
      { id: 'in-dir', name: 'dirIn', type: 'directory', required: true },
      { id: 'in-num', name: 'numIn', type: 'number', required: true },
      { id: 'in-str', name: 'strIn', type: 'string', required: true },
      { id: 'in-opt', name: 'optIn', type: 'string', required: false },
      { id: 'in-gnum', name: 'globalNum', type: 'number', required: true },
      { id: 'in-fstr', name: 'fileStr', type: 'string', required: true },
    ],
    parameters: [
      { id: 'p-pnum', name: 'P_NUM', type: 'number', defaultValue: '2' },
      { id: 'p-pstr', name: 'P_STR', type: 'string', defaultValue: 'p' },
    ],
    outputs: [],
  };

  await check('valid output/parameter/global sources are kept and bindings follow declaration order', async () => {
    const response = await saveState(h, {
      stages: [stageA, stageB],
      templates: [
        {
          id: 't-valid',
          name: 'Valid',
          parameters: [
            { key: 'COUNT', type: 'number', defaultValue: '3' },
            { key: 'TAG', type: 'string', defaultValue: 'x' },
          ],
          stages: [
            { id: 'ts-a', stageId: 's-a' },
            {
              id: 'ts-b',
              stageId: 's-b',
              inputs: [
                { name: 'globalNum', source: { kind: 'global', name: 'COUNT' } },
                { name: 'optIn' },
                { name: 'fileIn', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                { name: 'fileStr', source: { kind: 'global', name: 'TAG' } },
                { name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
                { name: 'numIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'NUM' } },
                { name: 'strIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'STR' } },
                { name: 'extraRow', source: { kind: 'global', name: 'TAG' } },
              ],
              parameters: [
                { name: 'P_STR', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                { name: 'P_NUM', source: { kind: 'global', name: 'COUNT' } },
              ],
            },
          ],
        },
      ],
    });
    await expectStatus(response, 200);
    const template = response.payload.templates.find((item) => item.id === 't-valid');
    assert.ok(template, 'valid template should be saved');
    assert.equal(template.stages.length, 2);
    // Auto-expanded bindings on ts-a.
    assert.deepEqual(template.stages[0].inputs, []);
    assert.deepEqual(template.stages[0].parameters, [
      { id: 'binding-NUM', name: 'NUM', defaultValue: '1', source: null },
      { id: 'binding-STR', name: 'STR', defaultValue: 's', source: null },
    ]);
    // Bindings follow the stage declaration order, extras are dropped, sources normalize to {kind, stageId?, name}.
    assert.deepEqual(template.stages[1].inputs, [
      { id: 'binding-fileIn', name: 'fileIn', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
      { id: 'binding-dirIn', name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
      { id: 'binding-numIn', name: 'numIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'NUM' } },
      { id: 'binding-strIn', name: 'strIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'STR' } },
      { id: 'binding-optIn', name: 'optIn', source: null },
      { id: 'binding-globalNum', name: 'globalNum', source: { kind: 'global', stageId: '', name: 'COUNT' } },
      { id: 'binding-fileStr', name: 'fileStr', source: { kind: 'global', stageId: '', name: 'TAG' } },
    ]);
    assert.deepEqual(template.stages[1].parameters, [
      {
        id: 'binding-P_NUM',
        name: 'P_NUM',
        defaultValue: '2',
        source: { kind: 'global', stageId: '', name: 'COUNT' },
      },
      {
        id: 'binding-P_STR',
        name: 'P_STR',
        defaultValue: 'p',
        source: { kind: 'output', stageId: 'ts-a', name: 'out' },
      },
    ]);
  });

  await check('unknown, forward, wrong-kind and undeclared sources are cleared', async () => {
    const response = await saveState(h, {
      stages: [stageA, stageB, { id: 's-c', name: 'C', command: 'echo c' }],
      templates: [
        {
          id: 't-invalid',
          name: 'Invalid sources',
          parameters: [{ key: 'TAG', type: 'string', defaultValue: 'x' }],
          stages: [
            { id: 'ts-a', stageId: 's-a' },
            {
              id: 'ts-b',
              stageId: 's-b',
              inputs: [
                { name: 'fileIn', source: { kind: 'output', stageId: 'ts-later', name: 'out' } },
                { name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'missingOut' } },
                { name: 'numIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'missingParam' } },
                { name: 'strIn', source: { kind: 'global', name: 'UNDECLARED' } },
                { name: 'optIn', source: { kind: 'bogus', name: 'x' } },
                { name: 'globalNum', source: { kind: 'output', stageId: 's-a', name: 'out' } },
                { name: 'fileStr', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
              ],
              parameters: [
                { name: 'P_NUM', source: { kind: 'global', name: 'UNDECLARED' } },
                { name: 'P_STR', source: { kind: 'global', name: 'TAG' } },
              ],
            },
            { id: 'ts-later', stageId: 's-c' },
          ],
        },
      ],
    });
    await expectStatus(response, 200);
    const template = response.payload.templates.find((item) => item.id === 't-invalid');
    assert.ok(template);
    assert.equal(template.stages.length, 3, 'all three valid stage references stay');
    const tsB = template.stages.find((entry) => entry.id === 'ts-b');
    const sourceOf = (name) => tsB.inputs.find((binding) => binding.name === name)?.source;
    assert.equal(sourceOf('fileIn'), null, 'forward stage reference must be cleared');
    assert.equal(sourceOf('dirIn'), null, 'missing upstream output must be cleared');
    assert.equal(sourceOf('numIn'), null, 'missing upstream parameter must be cleared');
    assert.equal(sourceOf('strIn'), null, 'undeclared global must be cleared');
    assert.equal(sourceOf('optIn'), null, 'invalid source kind must be cleared');
    assert.equal(sourceOf('globalNum'), null, 'source.stageId must be the template instance id, not the library stage id');
    assert.deepEqual(sourceOf('fileStr'), { kind: 'output', stageId: 'ts-a', name: 'out' }, 'valid source stays');
    assert.equal(tsB.parameters.find((binding) => binding.name === 'P_NUM').source, null);
    assert.deepEqual(tsB.parameters.find((binding) => binding.name === 'P_STR').source, {
      kind: 'global',
      stageId: '',
      name: 'TAG',
    });
  });

  await check(
    'type-incompatible sources are cleared on save (only string is a universal sink)',
    async () => {
      const response = await saveState(h, {
        stages: [stageA, stageB],
        templates: [
          {
            id: 't-types',
            name: 'Type checks',
            parameters: [
              { key: 'COUNT', type: 'number', defaultValue: '3' },
              { key: 'TAG', type: 'string', defaultValue: 'x' },
            ],
            stages: [
              { id: 'ts-a', stageId: 's-a' },
              {
                id: 'ts-b',
                stageId: 's-b',
                inputs: [
                  { name: 'fileIn', source: { kind: 'global', name: 'TAG' } },
                  { name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                  { name: 'numIn', source: { kind: 'global', name: 'TAG' } },
                  { name: 'strIn', source: { kind: 'global', name: 'COUNT' } },
                  { name: 'optIn', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                  { name: 'globalNum', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                  { name: 'fileStr', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
                ],
                parameters: [
                  { name: 'P_NUM', source: { kind: 'global', name: 'TAG' } },
                  { name: 'P_STR', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
                ],
              },
            ],
          },
        ],
      });
      await expectStatus(response, 200);
      const template = response.payload.templates.find((item) => item.id === 't-types');
      assert.ok(template, 'template should be saved');
      const tsB = template.stages.find((entry) => entry.id === 'ts-b');
      const input = (name) => tsB.inputs.find((binding) => binding.name === name)?.source;
      const parameter = (name) => tsB.parameters.find((binding) => binding.name === name)?.source;
      const problems = [];
      const expectCleared = (label, actual) => {
        if (actual !== null) problems.push(`${label} should be cleared but kept ${JSON.stringify(actual)}`);
      };
      const expectKept = (label, actual) => {
        if (!actual) problems.push(`${label} should be kept but was cleared`);
      };
      // Incompatible pairs (README/SKILL: only string accepts every source; globals use their declared type).
      expectCleared('string global TAG -> file input fileIn', input('fileIn'));
      expectCleared('file output out -> directory input dirIn', input('dirIn'));
      expectCleared('string global TAG -> number input numIn', input('numIn'));
      expectCleared('file output out -> number input globalNum', input('globalNum'));
      expectCleared('string global TAG -> number parameter P_NUM', parameter('P_NUM'));
      // Compatible pairs.
      expectKept('number global COUNT -> string input strIn', input('strIn'));
      expectKept('file output out -> string input optIn', input('optIn'));
      expectKept('directory output dir -> string input fileStr', input('fileStr'));
      expectKept('file output out -> string parameter P_STR', parameter('P_STR'));
      assert.equal(problems.length, 0, problems.join('; '));
    },
    { bug: BUGS.templateTypeCompatibility },
  );

  await check(
    'an unbound required input keeps the template editable but blocks launching tasks that need it',
    async () => {
      const response = await saveState(h, {
        stages: [stageA, stageB, { id: 's-c', name: 'C', command: 'echo c' }],
        templates: [
          {
            id: 't-required',
            name: 'Required unbound',
            parameters: [{ key: 'COUNT', type: 'number', defaultValue: '3' }],
            stages: [
              { id: 'ts-a', stageId: 's-a' },
              {
                id: 'ts-b',
                stageId: 's-b',
                inputs: [
                  // fileIn (required) is intentionally omitted; optIn is optional and may stay unbound.
                  { name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
                  { name: 'numIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'NUM' } },
                  { name: 'strIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'STR' } },
                  { name: 'globalNum', source: { kind: 'global', name: 'COUNT' } },
                  { name: 'fileStr', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
                ],
                parameters: [],
              },
            ],
          },
        ],
      });
      await expectStatus(response, 200);
      const saved = response.payload?.templates?.find((item) => item.id === 't-required');
      const fileBinding = saved?.stages
        ?.find((entry) => entry.id === 'ts-b')
        ?.inputs?.find((binding) => binding.name === 'fileIn');
      assert.equal(fileBinding?.source, null, 'unbound required input is reported as source: null');

      // A task snapshot built from that template cannot be launched while the binding is missing.
      const taskId = 'task-unbound';
      const task = {
        id: taskId,
        name: 'Unbound task',
        groups: [
          {
            id: 'g-unbound',
            name: 'Control',
            role: 'control',
            templateId: 't-required',
            parameters: [],
            stageConfigs: [
              {
                stageId: 'ts-b',
                libraryStageId: 's-b',
                name: 'B',
                command: 'echo b',
                inputs: [
                  { id: 'in-file', name: 'fileIn', type: 'file', required: true, source: null },
                  { id: 'in-opt', name: 'optIn', type: 'string', required: false, source: null },
                ],
                parameters: [],
                outputs: [],
              },
            ],
          },
        ],
      };
      const savedTask = await saveState(h, {
        stages: [stageA, stageB, { id: 's-c', name: 'C', command: 'echo c' }],
        templates: response.payload.templates,
        tasks: [task],
      });
      await expectStatus(savedTask, 200);
      const started = await h.api('POST', '/runs', { json: { taskId } });
      await expectError(started, 400, 'required input "fileIn" is unbound');
    },
  );

  await check(
    'a library stage can appear at most once in a template',
    async () => {
      const response = await saveState(h, {
        stages: [stageA, stageB],
        templates: [
          {
            id: 't-dup',
            name: 'Duplicate stage',
            stages: [
              { id: 'one', stageId: 's-a' },
              { id: 'two', stageId: 's-a' },
            ],
          },
        ],
      });
      await expectStatus(response, 200);
      const template = response.payload.templates.find((item) => item.id === 't-dup');
      const count = (template?.stages || []).filter((entry) => entry.stageId === 's-a').length;
      assert.equal(count, 1, `same library stage should appear once, found ${count} references`);
    },
    { bug: BUGS.templateDuplicateStage },
  );

  await check(
    'template global parameter defaults must fit their declared type',
    async () => {
      const response = await saveState(h, {
        stages: [stageA, stageB],
        templates: [
          {
            id: 't-baddefault',
            name: 'Bad defaults',
            parameters: [
              { key: 'BAD_NUM', type: 'number', defaultValue: 'not-a-number' },
              { key: 'BAD_BOOL', type: 'boolean', defaultValue: 'maybe' },
              { key: 'BAD_JSON', type: 'json', defaultValue: '{oops' },
            ],
            stages: [{ id: 'ts-a', stageId: 's-a' }],
          },
        ],
      });
      const saved = response.payload?.templates?.find((item) => item.id === 't-baddefault');
      const bad = (saved?.parameters || []).filter((parameter) => {
        if (parameter.type === 'number') return !Number.isFinite(Number(parameter.defaultValue));
        if (parameter.type === 'boolean') return !['true', 'false', '1', '0'].includes(parameter.defaultValue.toLowerCase());
        if (parameter.type === 'json') {
          try {
            JSON.parse(parameter.defaultValue);
            return false;
          } catch {
            return true;
          }
        }
        return false;
      });
      assert.ok(
        response.status === 400 || !saved || bad.length === 0,
        `expected invalid typed defaults to be rejected, got HTTP ${response.status} with ` +
          bad.map((item) => `${item.key}=${JSON.stringify(item.defaultValue)} (${item.type})`).join(', '),
      );
    },
    { bug: BUGS.templateGlobalDefault },
  );

  await check(
    'stage definitions with builtin port names, unknown/unclosed placeholders and traversal outputs are rejected',
    async () => {
      const response = await saveState(h, {
        stages: [
          {
            id: 's-invalid',
            name: 'Invalid Stage',
            command: 'echo @@output_dir@@ @@missing@@ @@unclosed',
            inputs: [{ name: 'output_dir' }],
            outputs: [{ name: 'escape', type: 'file', file: '../escape.json' }],
          },
        ],
        templates: [],
      });
      const saved = response.payload?.stages?.find((stage) => stage.id === 's-invalid');
      const problems = [];
      if (response.status !== 400 && saved) {
        if (saved.inputs?.some((input) => input.name === 'output_dir')) {
          problems.push('declared input shadows builtin output_dir');
        }
        if (saved.outputs?.some((output) => output.file.includes('..'))) {
          problems.push('output file escapes output/ via ..');
        }
        if (saved.command === 'echo @@output_dir@@ @@missing@@ @@unclosed') {
          problems.push('command accepted with an undeclared @@missing@@ and an unclosed @@ placeholder');
        }
      }
      assert.equal(
        problems.length,
        0,
        `expected PUT /state to reject the invalid stage, got HTTP ${response.status} and ` +
          `problems: ${problems.join('; ') || 'stage was not rejected'}`,
      );
    },
    { bug: BUGS.stageDefinitionValidation },
  );

  await check('renaming/removing stage outputs or parameters clears stale bindings on the next save', async () => {
    const stagesV1 = [stageA, stageB];
    const template = {
      id: 't-rename',
      name: 'Rename bindings',
      parameters: [{ key: 'COUNT', type: 'number', defaultValue: '3' }],
      stages: [
        { id: 'ts-a', stageId: 's-a' },
        {
          id: 'ts-b',
          stageId: 's-b',
          inputs: [
            { name: 'fileIn', source: { kind: 'output', stageId: 'ts-a', name: 'out' } },
            { name: 'dirIn', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
            { name: 'numIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'NUM' } },
            { name: 'strIn', source: { kind: 'parameter', stageId: 'ts-a', name: 'STR' } },
            { name: 'globalNum', source: { kind: 'global', name: 'COUNT' } },
            { name: 'fileStr', source: { kind: 'output', stageId: 'ts-a', name: 'dir' } },
          ],
          parameters: [
            { name: 'P_NUM', source: { kind: 'parameter', stageId: 'ts-a', name: 'NUM' } },
            { name: 'P_STR', source: { kind: 'parameter', stageId: 'ts-a', name: 'STR' } },
          ],
        },
      ],
    };
    const first = await saveState(h, { stages: stagesV1, templates: [template] });
    await expectStatus(first, 200);
    const before = first.payload.templates.find((item) => item.id === 't-rename');
    const beforeTsB = before.stages.find((entry) => entry.id === 'ts-b');
    assert.equal(beforeTsB.inputs.find((binding) => binding.name === 'fileIn').source.name, 'out');
    assert.equal(beforeTsB.parameters.find((binding) => binding.name === 'P_NUM').source.name, 'NUM');

    const stageARenamed = {
      ...stageA,
      command: 'echo a @@cleaned@@',
      outputs: [
        { id: 'o-clean', name: 'cleaned', type: 'file', file: 'out.txt' },
        { id: 'o-dir', name: 'dir', type: 'directory', file: 'd' },
      ],
      parameters: [
        { id: 'p-amount', name: 'AMOUNT', type: 'number', defaultValue: '1' },
        { id: 'p-str', name: 'STR', type: 'string', defaultValue: 's' },
      ],
    };
    const second = await saveState(h, { stages: [stageARenamed, stageB], templates: [template] });
    await expectStatus(second, 200);
    const afterRename = second.payload.templates.find((item) => item.id === 't-rename');
    const tsB = afterRename.stages.find((entry) => entry.id === 'ts-b');
    const input = (name) => tsB.inputs.find((binding) => binding.name === name).source;
    const parameter = (name) => tsB.parameters.find((binding) => binding.name === name).source;
    assert.equal(input('fileIn'), null, 'binding to renamed output "out" should be cleared');
    assert.equal(input('numIn'), null, 'binding to renamed parameter "NUM" should be cleared');
    assert.equal(parameter('P_NUM'), null, 'parameter binding to renamed "NUM" should be cleared');
    assert.equal(tsB.parameters.find((binding) => binding.name === 'P_NUM').defaultValue, '2');
    assert.deepEqual(input('dirIn'), { kind: 'output', stageId: 'ts-a', name: 'dir' });
    assert.deepEqual(input('strIn'), { kind: 'parameter', stageId: 'ts-a', name: 'STR' });
    assert.deepEqual(input('fileStr'), { kind: 'output', stageId: 'ts-a', name: 'dir' });
    assert.deepEqual(parameter('P_STR'), { kind: 'parameter', stageId: 'ts-a', name: 'STR' });
    assert.deepEqual(input('globalNum'), { kind: 'global', stageId: '', name: 'COUNT' });

    // Removing the upstream stage drops its reference and clears all bindings that pointed at it.
    const third = await saveState(h, { stages: [stageB], templates: [template] });
    await expectStatus(third, 200);
    const afterRemove = third.payload.templates.find((item) => item.id === 't-rename');
    assert.equal(afterRemove.stages.length, 1);
    assert.equal(afterRemove.stages[0].id, 'ts-b');
    const tsBAfter = afterRemove.stages[0];
    const inputAfter = (name) => tsBAfter.inputs.find((binding) => binding.name === name).source;
    for (const name of ['fileIn', 'dirIn', 'numIn', 'strIn', 'fileStr']) {
      assert.equal(inputAfter(name), null, `${name} should be cleared when its upstream stage is removed`);
    }
    assert.deepEqual(inputAfter('globalNum'), { kind: 'global', stageId: '', name: 'COUNT' }, 'global bindings survive');
    assert.ok(tsBAfter.parameters.every((binding) => binding.source === null), 'all parameter bindings are cleared');
  });
});

// ===========================================================================
// 4. Stage assets (upload, materialization, run cwd, single file, rename, clear)
// ===========================================================================
await suite('stage assets and run working directories', async (h) => {
  const reportScript = `
const fs = require('fs');
const [out, extra] = process.argv.slice(2);
const files = fs.readdirSync('.').sort();
fs.writeFileSync(out, JSON.stringify({
  cwd: process.cwd(),
  work: process.env.TECHHUB_WORK_DIR,
  extra,
  files,
  hello: fs.readFileSync('hello.txt', 'utf8'),
  nested: fs.readFileSync('sub/extra.txt', 'utf8'),
  outDir: process.env.TECHHUB_OUTPUT_DIR,
  runId: process.env.TECHHUB_RUN_ID,
}, null, 2));
console.log('asset-out');
`;
  const singleScript = `
const fs = require('fs');
const [out, workArg] = process.argv.slice(2);
fs.writeFileSync(out, JSON.stringify({
  cwd: process.cwd(),
  work: process.env.TECHHUB_WORK_DIR,
  workArg,
  files: fs.readdirSync('.').sort(),
  outDir: process.env.TECHHUB_OUTPUT_DIR,
}, null, 2));
`;

  const assetScriptBuffer = Buffer.from(reportScript, 'utf8');
  const helloBuffer = Buffer.from('hello asset', 'utf8');
  const extraBuffer = Buffer.from('extra', 'utf8');
  const singleBuffer = Buffer.from(singleScript, 'utf8');

  const taskFor = (taskId, taskName, stageId, stageName, stageDirId, command, outputs, templateId) => ({
    id: taskId,
    name: taskName,
    cwd: '',
    groups: [
      {
        id: 'g-1',
        name: 'Control',
        role: 'control',
        templateId,
        parameters: [],
        stageConfigs: [
          {
            stageId: 'ts-1',
            libraryStageId: stageDirId,
            name: stageName,
            command,
            inputs: [],
            parameters: [],
            outputs,
          },
        ],
      },
    ],
  });

  let assetStage;
  let singleStage;
  let taskAsset;
  let taskSingle;

  await check('POST /stage-assets accepts a directory submission and reports its fields', async () => {
    const response = await h.api('POST', '/stage-assets', {
      json: {
        stageId: 'stage-dir',
        kind: 'directory',
        name: 'bundle',
        files: [
          { path: 'asset-report.js', data: assetScriptBuffer.toString('base64') },
          { path: 'hello.txt', data: helloBuffer.toString('base64') },
          { path: 'sub/extra.txt', data: extraBuffer.toString('base64') },
        ],
      },
    });
    await expectStatus(response, 200);
    assert.deepEqual(response.payload, {
      assetKind: 'directory',
      assetName: 'bundle',
      assetFileCount: 3,
      assetSize: assetScriptBuffer.length + helloBuffer.length + extraBuffer.length,
    });
    const staged = await treeFiles(path.join(h.workspace, 'stages', '.uploads', 'stage-dir'));
    assert.deepEqual(staged, ['asset-report.js', 'hello.txt', 'sub/extra.txt']);
  });

  await check('saving an asset stage materializes stages/<name>__<id>/files and adopts the staged upload', async () => {
    assetStage = {
      id: 'stage-dir',
      name: 'Asset Dir',
      command: 'node asset-report.js "@@out@@" "@@work_dir@@"',
      inputs: [],
      parameters: [],
      outputs: [{ id: 'o-report', name: 'out', type: 'file', file: 'report.json' }],
      assetKind: 'directory',
      assetName: 'bundle',
      assetFileCount: 3,
      assetSize: assetScriptBuffer.length + helloBuffer.length + extraBuffer.length,
    };
    taskAsset = taskFor(
      'task-asset',
      'Asset Task',
      'stage-dir',
      'Asset Dir',
      'stage-dir',
      assetStage.command,
      assetStage.outputs,
      't-asset',
    );
    const response = await saveState(h, {
      stages: [assetStage],
      templates: [{ id: 't-asset', name: 'Asset Template', stages: [{ id: 'ts-1', stageId: 'stage-dir' }] }],
      tasks: [taskAsset],
    });
    await expectStatus(response, 200);
    const folder = path.join(h.workspace, 'stages', 'Asset_Dir__stage-dir');
    assert.deepEqual(await treeFiles(path.join(folder, 'files')), ['asset-report.js', 'hello.txt', 'sub/extra.txt']);
    assert.equal(await fs.readFile(path.join(folder, 'files', 'hello.txt'), 'utf8'), 'hello asset');
    assert.equal(await fs.readFile(path.join(folder, 'files', 'sub', 'extra.txt'), 'utf8'), 'extra');
    const marker = await readJsonFile(path.join(folder, 'stage.json'));
    assert.equal(marker.format, 'techhub-stage');
    assert.equal(marker.id, 'stage-dir');
    assert.equal(marker.assetKind, 'directory');
    assert.equal(marker.assetName, 'bundle');
    assert.equal(marker.assetFileCount, 3);
    assert.equal(marker.assetSize, assetScriptBuffer.length + helloBuffer.length + extraBuffer.length);
    assert.equal(
      await pathExists(path.join(h.workspace, 'stages', '.uploads', 'stage-dir')),
      false,
      'staged upload should be consumed after the save',
    );
  });

  await check('asset stage runs with cwd = work dir, files at the root and @@work_dir@@ resolved', async () => {
    const run = await runTaskToCompletion(h, 'task-asset');
    assert.equal(run.status, 'completed', run.message);
    assert.equal(run.groups[0].status, 'completed');
    const stage = run.groups[0].stages[0];
    assert.equal(stage.status, 'completed');
    assert.equal(stage.exitCode, 0);
    assert.equal(stage.stdout, 'asset-out\n');
    assert.equal(stage.stderr, '');

    const workDir = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Dir', 'work');
    const outputDir = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Dir', 'output');
    assert.equal(stage.workDir, workDir);
    assert.deepEqual(await treeFiles(workDir), ['asset-report.js', 'hello.txt', 'sub/extra.txt']);
    assert.equal(stage.values.work_dir, workDir);
    assert.equal(stage.values.out, slash(path.join(outputDir, 'report.json')));
    assert.equal(stage.values.output_dir, outputDir);
    assert.equal(stage.values.run_id, run.id);
    assert.equal(stage.values.group_role, 'control');

    const report = await readJsonFile(path.join(outputDir, 'report.json'));
    assert.equal(report.cwd, workDir, 'process.cwd() must be the stage work directory');
    assert.equal(report.work, workDir, 'TECHHUB_WORK_DIR must point at the work directory');
    assert.equal(report.extra, slash(workDir), '@@work_dir@@ must substitute the work directory');
    assert.deepEqual(report.files, ['asset-report.js', 'hello.txt', 'sub']);
    assert.equal(report.hello, 'hello asset', 'folder submission contents live at the work root');
    assert.equal(report.nested, 'extra');
    assert.equal(report.outDir, outputDir);
    assert.equal(report.runId, run.id);
  });

  await check('renaming an asset stage moves its folder with the files and existing tasks still resolve it', async () => {
    const current = await getState(h);
    const renamed = await saveState(h, {
      datasets: current.datasets,
      stages: current.stages.map((stage) => (stage.id === 'stage-dir' ? { ...stage, name: 'Asset Renamed' } : stage)),
      templates: current.templates,
      tasks: current.tasks,
    });
    await expectStatus(renamed, 200);
    const oldFolder = path.join(h.workspace, 'stages', 'Asset_Dir__stage-dir');
    const newFolder = path.join(h.workspace, 'stages', 'Asset_Renamed__stage-dir');
    assert.equal(await pathExists(oldFolder), false, 'old stage folder should be moved away');
    assert.deepEqual(await treeFiles(path.join(newFolder, 'files')), ['asset-report.js', 'hello.txt', 'sub/extra.txt']);
    assert.equal(await fs.readFile(path.join(newFolder, 'files', 'hello.txt'), 'utf8'), 'hello asset');
    const marker = await readJsonFile(path.join(newFolder, 'stage.json'));
    assert.equal(marker.name, 'Asset Renamed');
    const manifest = await readJsonFile(path.join(h.workspace, 'techhub-workspace.json'));
    assert.equal(manifest.stages.find((stage) => stage.id === 'stage-dir').name, 'Asset Renamed');

    // The task snapshot still says "Asset Dir"; the library stage id is unchanged, so assets run from the moved folder.
    const run = await runTaskToCompletion(h, 'task-asset');
    assert.equal(run.status, 'completed', run.message);
    const workDir = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Dir', 'work');
    assert.deepEqual(await treeFiles(workDir), ['asset-report.js', 'hello.txt', 'sub/extra.txt']);
  });

  await check('single-file submission materializes one file at the work root and runs with that cwd', async () => {
    const upload = await h.api('POST', '/stage-assets', {
      json: {
        stageId: 'stage-single',
        kind: 'file',
        name: 'single.js',
        files: [{ path: 'single.js', data: singleBuffer.toString('base64') }],
      },
    });
    await expectStatus(upload, 200);
    assert.deepEqual(upload.payload, {
      assetKind: 'file',
      assetName: 'single.js',
      assetFileCount: 1,
      assetSize: singleBuffer.length,
    });
    singleStage = {
      id: 'stage-single',
      name: 'Asset Single',
      command: 'node single.js "@@out@@" "@@work_dir@@"',
      inputs: [],
      parameters: [],
      outputs: [{ id: 'o-single', name: 'out', type: 'file', file: 'single.json' }],
      ...upload.payload,
    };
    taskSingle = taskFor(
      'task-single',
      'Single Task',
      'stage-single',
      'Asset Single',
      'stage-single',
      singleStage.command,
      singleStage.outputs,
      't-single',
    );
    const current = await getState(h);
    const saved = await saveState(h, {
      datasets: current.datasets,
      stages: [...current.stages, singleStage],
      templates: [
        ...current.templates,
        { id: 't-single', name: 'Single Template', stages: [{ id: 'ts-1', stageId: 'stage-single' }] },
      ],
      tasks: [...current.tasks, taskSingle],
    });
    await expectStatus(saved, 200);
    const folder = path.join(h.workspace, 'stages', 'Asset_Single__stage-single');
    assert.deepEqual(await treeFiles(path.join(folder, 'files')), ['single.js']);
    assert.equal(await fs.readFile(path.join(folder, 'files', 'single.js'), 'utf8'), singleScript);
    const marker = await readJsonFile(path.join(folder, 'stage.json'));
    assert.equal(marker.assetKind, 'file');
    assert.equal(marker.assetName, 'single.js');

    const run = await runTaskToCompletion(h, 'task-single');
    assert.equal(run.status, 'completed', run.message);
    const stage = run.groups[0].stages[0];
    assert.equal(stage.status, 'completed');
    const workDir = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Single', 'work');
    assert.equal(stage.workDir, workDir);
    assert.deepEqual(await treeFiles(workDir), ['single.js']);
    const report = await readJsonFile(
      path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Single', 'output', 'single.json'),
    );
    assert.equal(report.cwd, workDir);
    assert.equal(report.work, workDir);
    assert.equal(report.workArg, slash(workDir));
    assert.deepEqual(report.files, ['single.js']);
    assert.equal(report.outDir, path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Asset_Single', 'output'));
  });

  await check('clearing assetKind removes files/ for both directory and file stages', async () => {
    const current = await getState(h);
    const cleared = await saveState(h, {
      datasets: current.datasets,
      stages: current.stages.map((stage) =>
        ['stage-dir', 'stage-single'].includes(stage.id)
          ? { ...stage, assetKind: '', assetName: '', assetFileCount: 0, assetSize: 0 }
          : stage,
      ),
      templates: current.templates,
      tasks: current.tasks,
    });
    await expectStatus(cleared, 200);
    const dirFolder = path.join(h.workspace, 'stages', 'Asset_Renamed__stage-dir');
    const singleFolder = path.join(h.workspace, 'stages', 'Asset_Single__stage-single');
    assert.equal(await pathExists(path.join(dirFolder, 'files')), false, 'directory asset files/ should be removed');
    assert.equal(await pathExists(path.join(singleFolder, 'files')), false, 'single-file asset files/ should be removed');
    assert.ok(await pathExists(path.join(dirFolder, 'stage.json')), 'stage folder itself stays');
    assert.ok(await pathExists(path.join(singleFolder, 'stage.json')), 'stage folder itself stays');
    assert.equal((await readJsonFile(path.join(dirFolder, 'stage.json'))).assetKind, '');
    assert.equal((await readJsonFile(path.join(singleFolder, 'stage.json'))).assetKind, '');
    assert.equal(await pathExists(path.join(h.workspace, 'stages', '.uploads', 'stage-dir')), false);
    assert.equal(await pathExists(path.join(h.workspace, 'stages', '.uploads', 'stage-single')), false);
  });

  await check('POST /stage-assets rejects invalid submissions with 400 and leaves no staging data', async () => {
    const cases = [
      [{ kind: 'file', files: [{ path: 'a.txt', data: '' }] }, 'A stageId is required.'],
      [{ stageId: 'x', files: [] }, 'Submit at least one file.'],
      [{ stageId: 'x', kind: 'file', files: [{ path: 'a.txt', data: '' }, { path: 'b.txt', data: '' }] }, 'single-file submission'],
      [{ stageId: 'x', files: [{ path: '../evil.txt', data: '' }] }, 'Invalid file path'],
      [{ stageId: 'x', files: [{ path: 'a/../../evil.txt', data: '' }] }, 'Invalid file path'],
      [{ stageId: 'x', files: [{ path: 'C:/evil.txt', data: '' }] }, 'Invalid file path'],
      [{ stageId: 'x', files: [{ path: '..\\evil.txt', data: '' }] }, 'Invalid file path'],
      [
        { stageId: 'x', files: Array.from({ length: 1001 }, (_, index) => ({ path: `f${index}.txt`, data: '' })) },
        'at most 1000 files',
      ],
    ];
    for (const [body, expected] of cases) {
      const response = await h.api('POST', '/stage-assets', { json: body });
      await expectError(response, 400, expected);
    }
    assert.equal(await pathExists(path.join(h.workspace, 'stages', '.uploads', 'x')), false);
  });
});

// ===========================================================================
// 5. Template-owned datasets, per-group dataset files, legacy task fallback
// ===========================================================================
await suite('template datasets and per-group materialization', async (h) => {
  await h.writeFile(
    'ds.js',
    `
const fs = require('fs');
const [out, dsPath, dsFmt, argTag, globalTag] = process.argv.slice(2);
const content = dsPath ? fs.readFileSync(dsPath, 'utf8') : null;
fs.writeFileSync(out, JSON.stringify({
  cwd: process.cwd(),
  envDs: process.env.TECHHUB_DATASET_PATH || '',
  envFmt: process.env.TECHHUB_DATASET_FORMAT || '',
  envId: process.env.TECHHUB_DATASET_ID,
  envName: process.env.TECHHUB_DATASET_NAME,
  argDs: dsPath,
  argFmt: dsFmt,
  argTag,
  globalTag,
  content,
}, null, 2));
`,
  );

  const dsJsonl = {
    id: 'ds-jsonl',
    name: 'Template JSONL',
    format: 'jsonl',
    raw: '{"q":"from-jsonl"}\n',
    columns: ['q'],
    rowCount: 1,
  };
  const dsCsv = {
    id: 'ds-csv',
    name: 'Legacy CSV',
    format: 'csv',
    raw: 'q\nfrom-csv\n',
    columns: ['q'],
    rowCount: 1,
  };
  const dsStage = {
    id: 'ds-stage',
    name: 'DS Stage',
    command: 'node ds.js "@@report@@" "@@dataset_path@@" "@@dataset_format@@" "@@TAG@@" "{{TAG}}"',
    inputs: [],
    parameters: [{ id: 'p-tag', name: 'TAG', type: 'string', defaultValue: 'stage-default' }],
    outputs: [{ id: 'o-report', name: 'report', type: 'file', file: 'report.json' }],
  };
  const template = (id, name, datasetId, tagDefault, bindTag) => ({
    id,
    name,
    datasetId,
    parameters: tagDefault === null ? [] : [{ key: 'TAG', type: 'string', defaultValue: tagDefault }],
    stages: [
      {
        id: 'ts',
        stageId: 'ds-stage',
        inputs: [],
        parameters: [{ name: 'TAG', source: bindTag ? { kind: 'global', name: 'TAG' } : null }],
      },
    ],
  });
  const templates = [
    template('t-jsonl', 'Template JSONL', 'ds-jsonl', 'tpl-default', true),
    template('t-csv', 'Template CSV', 'ds-csv', 'tpl-csv', true),
    template('t-none', 'Template No Dataset', '', null, false),
    template('t-missing', 'Template Missing Dataset', 'gone-dataset', null, false),
  ];
  const templateById = new Map(templates.map((item) => [item.id, item]));
  const snapshot = (templateId) => {
    const tpl = templateById.get(templateId);
    const tagBinding = tpl.stages[0].parameters[0].source;
    return [
      {
        stageId: 'ts',
        libraryStageId: 'ds-stage',
        name: 'DS Stage',
        command: dsStage.command,
        inputs: [],
        parameters: [
          { id: 'p-tag', name: 'TAG', type: 'string', defaultValue: 'stage-default', source: tagBinding || null },
        ],
        outputs: dsStage.outputs,
      },
    ];
  };
  const group = (id, name, role, templateId, parameters) => ({
    id,
    name,
    role,
    templateId,
    parameters,
    stageConfigs: snapshot(templateId),
  });
  const mixedTask = {
    id: 'task-mixed',
    name: 'Mixed Task',
    cwd: '',
    datasetId: 'ds-csv',
    groups: [
      group('g-control', 'Control', 'control', 't-jsonl', [{ key: 'TAG', value: 'control-tag' }]),
      group('g-csv', 'Treatment Csv', 'treatment', 't-csv', []),
      group('g-fallback', 'Treatment Fallback', 'treatment', 't-none', []),
    ],
  };
  const emptyTask = {
    id: 'task-empty',
    name: 'Empty Dataset Task',
    cwd: '',
    groups: [group('g-none', 'Control', 'control', 't-none', [])],
  };
  const missingTask = {
    id: 'task-missing',
    name: 'Missing Dataset Task',
    cwd: '',
    groups: [group('g-missing', 'Control', 'control', 't-missing', [])],
  };
  const seeded = await saveState(h, {
    datasets: [dsJsonl, dsCsv],
    stages: [dsStage],
    templates,
    tasks: [mixedTask, emptyTask, missingTask],
  });
  await expectStatus(seeded, 200);
  let mixedRun;
  let emptyRun;
  let missingRun;

  await check('each group materializes its own template dataset and falls back to task.datasetId', async () => {
    mixedRun = await runTaskToCompletion(h, 'task-mixed');
    assert.equal(mixedRun.status, 'completed', mixedRun.message);
    assert.equal(mixedRun.datasetId, 'ds-jsonl', 'run.datasetId follows the first group template dataset');
    assert.equal(mixedRun.groups.length, 3);
    const [control, csv, fallback] = mixedRun.groups;
    assert.deepEqual(
      mixedRun.groups.map((item) => ({ id: item.id, datasetId: item.datasetId, datasetName: item.datasetName })),
      [
        { id: 'g-control', datasetId: 'ds-jsonl', datasetName: 'Template JSONL' },
        { id: 'g-csv', datasetId: 'ds-csv', datasetName: 'Legacy CSV' },
        { id: 'g-fallback', datasetId: 'ds-csv', datasetName: 'Legacy CSV' },
      ],
    );
    assert.deepEqual(
      mixedRun.groups.map((item) => item.parameters),
      [
        [{ key: 'TAG', value: 'control-tag' }],
        [{ key: 'TAG', value: 'tpl-csv' }],
        [],
      ],
      'missing group parameters are filled from template defaults',
    );

    // Per-group dataset files.
    assert.equal(await fs.readFile(path.join(control.resultsDir, 'dataset.jsonl'), 'utf8'), dsJsonl.raw);
    assert.equal(await pathExists(path.join(control.resultsDir, 'dataset.csv')), false);
    assert.equal(await fs.readFile(path.join(csv.resultsDir, 'dataset.csv'), 'utf8'), dsCsv.raw);
    assert.equal(await pathExists(path.join(csv.resultsDir, 'dataset.jsonl')), false);
    assert.equal(await fs.readFile(path.join(fallback.resultsDir, 'dataset.csv'), 'utf8'), dsCsv.raw);

    // Stage reports read from TECHHUB_DATASET_PATH / @@dataset_path@@ and see the group's dataset.
    const reportOf = (runGroup) =>
      readJsonFile(path.join(runGroup.resultsDir, 'stages', '01-DS_Stage', 'output', 'report.json'));
    const expected = [
      {
        group: control,
        file: 'dataset.jsonl',
        format: 'jsonl',
        id: 'ds-jsonl',
        name: 'Template JSONL',
        content: dsJsonl.raw,
        argTag: 'control-tag',
        globalTag: 'control-tag',
      },
      {
        group: csv,
        file: 'dataset.csv',
        format: 'csv',
        id: 'ds-csv',
        name: 'Legacy CSV',
        content: dsCsv.raw,
        argTag: 'tpl-csv',
        globalTag: 'tpl-csv',
      },
      {
        group: fallback,
        file: 'dataset.csv',
        format: 'csv',
        id: 'ds-csv',
        name: 'Legacy CSV',
        content: dsCsv.raw,
        argTag: 'stage-default',
        globalTag: '{{TAG}}',
      },
    ];
    for (const item of expected) {
      const report = await reportOf(item.group);
      const datasetPath = path.join(item.group.resultsDir, item.file);
      assert.equal(report.cwd, h.cwd);
      assert.equal(slash(report.envDs), slash(datasetPath));
      assert.equal(report.envFmt, item.format);
      assert.equal(report.envId, item.id);
      assert.equal(report.envName, item.name);
      assert.equal(slash(report.argDs), slash(datasetPath), '@@dataset_path@@ should resolve to the group dataset');
      assert.equal(report.argFmt, item.format);
      assert.equal(report.argTag, item.argTag);
      assert.equal(report.globalTag, item.globalTag);
      assert.equal(report.content, item.content);
      assert.equal(report.cwd, mixedRun.cwd);
    }
    const controlStage = control.stages[0];
    assert.equal(controlStage.values.dataset_path, path.join(control.resultsDir, 'dataset.jsonl'));
    assert.equal(controlStage.values.dataset_format, 'jsonl');
    assert.equal(controlStage.values.TAG, 'control-tag');
    const fallbackStage = fallback.stages[0];
    assert.equal(fallbackStage.values.dataset_path, path.join(fallback.resultsDir, 'dataset.csv'));
    assert.equal(fallbackStage.values.dataset_format, 'csv');
    assert.equal(fallbackStage.values.TAG, 'stage-default');
  });

  await check('a group with no template or task dataset gets empty dataset variables and no dataset file', async () => {
    emptyRun = await runTaskToCompletion(h, 'task-empty');
    assert.equal(emptyRun.status, 'completed', emptyRun.message);
    const group = emptyRun.groups[0];
    assert.equal(group.datasetId, '');
    assert.equal(group.datasetName, '');
    assert.equal(group.status, 'completed');
    assert.equal(await pathExists(path.join(group.resultsDir, 'dataset.jsonl')), false);
    assert.equal(await pathExists(path.join(group.resultsDir, 'dataset.csv')), false);
    const report = await readJsonFile(
      path.join(group.resultsDir, 'stages', '01-DS_Stage', 'output', 'report.json'),
    );
    assert.equal(report.envDs, '');
    assert.equal(report.envFmt, '');
    assert.ok(!report.envId, 'TECHHUB_DATASET_ID should be absent or empty without a dataset');
    assert.ok(!report.envName, 'TECHHUB_DATASET_NAME should be absent or empty without a dataset');
    assert.equal(report.argDs, '', '@@dataset_path@@ becomes an empty string');
    assert.equal(report.argFmt, '', '@@dataset_format@@ becomes an empty string');
    assert.equal(report.argTag, 'stage-default');
    assert.equal(report.globalTag, '{{TAG}}');
    assert.equal(report.content, null);
    const stage = group.stages[0];
    assert.equal(stage.status, 'completed');
    assert.equal(stage.values.dataset_path, '');
    assert.equal(stage.values.dataset_format, '');
    assert.equal(stage.values.TAG, 'stage-default');
  });

  await check('a template datasetId that no longer exists fails the run and all its stages', async () => {
    missingRun = await runTaskToCompletion(h, 'task-missing');
    assert.equal(missingRun.status, 'failed');
    assert.equal(missingRun.groups[0].status, 'failed');
    assert.ok(missingRun.groups[0].stages.every((stage) => stage.status === 'failed'));
    assert.ok(typeof missingRun.endedAt === 'number');
    assert.equal(missingRun.groups[0].datasetId, 'gone-dataset');
  });

  await check(
    'a missing template dataset surfaces the documented "数据集不存在" reason',
    () => {
      assert.ok(missingRun, 'missing run should have been started');
      const stageText = missingRun.groups[0].stages.map((stage) => stage.stderr || '').join(' ').trim();
      assert.ok(
        missingRun.message.includes('数据集不存在'),
        `expected run.message to explain the missing dataset, got ${JSON.stringify(missingRun.message)} ` +
          `(failedStage=${JSON.stringify(missingRun.failedStage)}, stage stderr=${JSON.stringify(stageText)})`,
      );
    },
    { bug: BUGS.missingDatasetMessage },
  );
});

// ===========================================================================
// 6. Run lifecycle: outputs, logs, export, failure, timeout, stop, delete, legacy
// ===========================================================================
await suite('runs lifecycle', async (h) => {
  const taskCwd = path.join(h.root, 'task-cwd');
  await fs.mkdir(taskCwd, { recursive: true });
  await fs.writeFile(
    path.join(taskCwd, 'stage-a.js'),
    `
const fs = require('fs');
const path = require('path');
const [out, tag, weight, extra] = process.argv.slice(2);
const dir = path.dirname(out);
fs.mkdirSync(path.join(dir, 'nested'), { recursive: true });
fs.writeFileSync(path.join(dir, 'nested', 'extra.txt'), 'nested-extra');
fs.writeFileSync(out, JSON.stringify({
  tag, weight, extra,
  cwd: process.cwd(),
  env: {
    runId: process.env.TECHHUB_RUN_ID,
    resultsDir: process.env.TECHHUB_RESULTS_DIR,
    taskId: process.env.TECHHUB_TASK_ID,
    taskName: process.env.TECHHUB_TASK_NAME,
    groupId: process.env.TECHHUB_GROUP_ID,
    groupName: process.env.TECHHUB_GROUP_NAME,
    groupRole: process.env.TECHHUB_GROUP_ROLE,
    stageId: process.env.TECHHUB_STAGE_ID,
    stageName: process.env.TECHHUB_STAGE_NAME,
    outputDir: process.env.TECHHUB_OUTPUT_DIR,
    workDir: process.env.TECHHUB_WORK_DIR,
    workspace: process.env.TECHHUB_WORKSPACE,
    datasetPath: process.env.TECHHUB_DATASET_PATH || '',
    datasetFormat: process.env.TECHHUB_DATASET_FORMAT || '',
    inputPaths: process.env.TECHHUB_INPUT_PATHS,
    inputRefs: process.env.TECHHUB_INPUT_REFS,
    stageValues: process.env.TECHHUB_STAGE_VALUES,
  },
}, null, 2));
console.log('stdout-stage-a');
console.error('stderr-stage-a');
`,
    'utf8',
  );
  await fs.writeFile(
    path.join(taskCwd, 'stage-b.js'),
    `
const fs = require('fs');
const [payload, threshold, out] = process.argv.slice(2);
const fromA = JSON.parse(fs.readFileSync(payload, 'utf8'));
fs.writeFileSync(out, JSON.stringify({
  fromA, threshold,
  cwd: process.cwd(),
  env: {
    runId: process.env.TECHHUB_RUN_ID,
    resultsDir: process.env.TECHHUB_RESULTS_DIR,
    taskId: process.env.TECHHUB_TASK_ID,
    groupId: process.env.TECHHUB_GROUP_ID,
    groupName: process.env.TECHHUB_GROUP_NAME,
    groupRole: process.env.TECHHUB_GROUP_ROLE,
    stageId: process.env.TECHHUB_STAGE_ID,
    stageName: process.env.TECHHUB_STAGE_NAME,
    inputDir: process.env.TECHHUB_INPUT_DIR,
    inputManifest: process.env.TECHHUB_INPUT_MANIFEST,
    inputPaths: process.env.TECHHUB_INPUT_PATHS,
    inputRefs: process.env.TECHHUB_INPUT_REFS,
    outputDir: process.env.TECHHUB_OUTPUT_DIR,
    workDir: process.env.TECHHUB_WORK_DIR,
    datasetPath: process.env.TECHHUB_DATASET_PATH || '',
    datasetFormat: process.env.TECHHUB_DATASET_FORMAT || '',
    stageValues: process.env.TECHHUB_STAGE_VALUES,
  },
}, null, 2));
console.log('stdout-stage-b');
`,
    'utf8',
  );
  await h.writeFile('fail.js', "console.error('fail-stderr');\nprocess.exit(3);\n");
  await h.writeFile(
    'sleep.js',
    "const fs = require('fs');\n" +
      'const [ms, pidFile] = process.argv.slice(2);\n' +
      'fs.writeFileSync(pidFile, String(process.pid));\n' +
      'setTimeout(() => {}, Number(ms) || 15000);\n',
  );
  await h.writeFile(
    'legacy-a.js',
    "const fs = require('fs');\nfs.writeFileSync(process.argv[2], JSON.stringify({ from: 'legacy-a' }));\nconsole.log('legacy-a-out');\n",
  );
  await h.writeFile(
    'legacy-b.js',
    "const fs = require('fs');\n" +
      'const [input, out] = process.argv.slice(2);\n' +
      "fs.writeFileSync(out, JSON.stringify({ ref: input, content: fs.readFileSync(input, 'utf8'), inputPaths: process.env.TECHHUB_INPUT_PATHS, inputRefs: process.env.TECHHUB_INPUT_REFS }));\n" +
      "console.log('legacy-b-out');\n",
  );

  const stageA = {
    id: 'stage-a',
    name: 'Stage A',
    command: 'node stage-a.js "@@result@@" "@@TAG@@" "@@WEIGHT@@" "{{EXTRA}}"',
    inputs: [],
    parameters: [
      { id: 'p-tag', name: 'TAG', type: 'string', defaultValue: 'stage-default' },
      { id: 'p-weight', name: 'WEIGHT', type: 'number', defaultValue: '1' },
    ],
    outputs: [{ id: 'out-result', name: 'result', type: 'file', file: 'result.json' }],
  };
  const stageB = {
    id: 'stage-b',
    name: 'Stage B',
    command: 'node stage-b.js "@@payload@@" "@@THRESHOLD@@" "@@final@@"',
    inputs: [{ id: 'in-payload', name: 'payload', type: 'file', required: true }],
    parameters: [{ id: 'p-thr', name: 'THRESHOLD', type: 'number', defaultValue: '0.5' }],
    outputs: [{ id: 'out-final', name: 'final', type: 'file', file: 'final.json' }],
  };
  const failStage = { id: 'fail-stage', name: 'Fail', command: 'node fail.js' };
  const sleepStage = { id: 'sleep-stage', name: 'Sleep', command: 'node sleep.js 15000 sleep.pid' };
  const timeoutStage = {
    id: 'timeout-stage',
    name: 'Timeout',
    command: 'node sleep.js 15000 sleep-timeout.pid',
    timeoutSec: 1,
  };
  const templateMain = {
    id: 't-main',
    name: 'Main Template',
    parameters: [
      { key: 'TAG', type: 'string', defaultValue: 'tpl-tag' },
      { key: 'WEIGHT', type: 'number', defaultValue: '2.5' },
      { key: 'EXTRA', type: 'string', defaultValue: 'default-extra' },
    ],
    stages: [
      {
        id: 'ts-a',
        stageId: 'stage-a',
        inputs: [],
        parameters: [
          { name: 'TAG', source: { kind: 'global', name: 'TAG' } },
          { name: 'WEIGHT', source: { kind: 'global', name: 'WEIGHT' } },
        ],
      },
      {
        id: 'ts-b',
        stageId: 'stage-b',
        inputs: [{ name: 'payload', source: { kind: 'output', stageId: 'ts-a', name: 'result' } }],
        parameters: [{ name: 'THRESHOLD', source: { kind: 'parameter', stageId: 'ts-a', name: 'WEIGHT' } }],
      },
    ],
  };
  const taskMain = {
    id: 'task-main',
    name: 'Main Task',
    cwd: taskCwd,
    groups: [
      {
        id: 'g-main',
        name: 'Control',
        role: 'control',
        templateId: 't-main',
        parameters: [{ key: 'TAG', value: 'task-tag' }],
        stageConfigs: [
          {
            stageId: 'ts-a',
            libraryStageId: 'stage-a',
            name: 'Stage A',
            command: stageA.command,
            inputs: [],
            parameters: [
              { id: 'p-tag', name: 'TAG', type: 'string', defaultValue: 'stage-default', source: { kind: 'global', name: 'TAG' } },
              {
                id: 'p-weight',
                name: 'WEIGHT',
                type: 'number',
                defaultValue: '1',
                source: { kind: 'global', name: 'WEIGHT' },
              },
            ],
            outputs: stageA.outputs,
          },
          {
            stageId: 'ts-b',
            libraryStageId: 'stage-b',
            name: 'Stage B',
            command: stageB.command,
            inputs: [
              {
                id: 'b-payload',
                name: 'payload',
                type: 'file',
                required: true,
                source: { kind: 'output', stageId: 'ts-a', name: 'result' },
              },
            ],
            parameters: [
              {
                id: 'p-thr',
                name: 'THRESHOLD',
                type: 'number',
                defaultValue: '0.5',
                source: { kind: 'parameter', stageId: 'ts-a', name: 'WEIGHT' },
              },
            ],
            outputs: stageB.outputs,
          },
        ],
      },
    ],
  };
  const simpleTask = (id, name, cwd, stageConfig) => ({
    id,
    name,
    cwd,
    groups: [
      {
        id: `${id}-g`,
        name: 'Control',
        role: 'control',
        templateId: '',
        parameters: [],
        stageConfigs: [stageConfig],
      },
    ],
  });
  const taskFail = simpleTask('task-fail', 'Fail Task', '', {
    stageId: 'ts-f',
    libraryStageId: 'fail-stage',
    name: 'Fail',
    command: 'node fail.js',
  });
  const taskSleep = simpleTask('task-sleep', 'Sleep Task', '', {
    stageId: 'ts-s',
    libraryStageId: 'sleep-stage',
    name: 'Sleep',
    command: 'node sleep.js 15000 sleep.pid',
  });
  const taskTimeout = simpleTask('task-timeout', 'Timeout Task', '', {
    stageId: 'ts-t',
    libraryStageId: 'timeout-stage',
    name: 'Timeout',
    command: 'node sleep.js 15000 sleep-timeout.pid',
    timeoutSec: 1,
  });
  const taskBadCwd = simpleTask('task-badcwd', 'Bad Cwd Task', path.join(h.root, 'missing-task-cwd'), {
    stageId: 'ts-bad',
    libraryStageId: 'fail-stage',
    name: 'Bad Cwd',
    command: 'node fail.js',
  });
  const taskLegacy = {
    id: 'task-legacy',
    name: 'Legacy Task',
    cwd: '',
    groups: [
      {
        id: 'g-legacy',
        name: 'Control',
        role: 'control',
        templateId: '',
        parameters: [],
        stageConfigs: [
          {
            stageId: 'la',
            name: 'Legacy A',
            command: 'node legacy-a.js "@@out@@"',
            outputs: [{ id: 'o-out', name: 'out', type: 'file', file: 'out.json' }],
          },
          {
            stageId: 'lb',
            name: 'Legacy B',
            command: 'node',
            args: 'legacy-b.js "{{queries}}" "@@final@@"',
            outputs: [{ id: 'o-final', name: 'final', type: 'file', file: 'final.json' }],
            inputRefs: [{ key: 'queries', stageId: 'la', outputName: 'out' }],
          },
        ],
      },
    ],
  };

  const seeded = await saveState(h, {
    stages: [stageA, stageB, failStage, sleepStage, timeoutStage],
    templates: [templateMain],
    tasks: [taskMain, taskFail, taskSleep, taskTimeout, taskBadCwd, taskLegacy],
  });
  await expectStatus(seeded, 200);
  assert.equal(seeded.payload.tasks.length, 6);
  const seededLegacy = seeded.payload.tasks.find((task) => task.id === 'task-legacy');
  assert.equal(
    seededLegacy.groups[0].stageConfigs[1].command,
    'node legacy-b.js "{{queries}}" "@@final@@"',
    'legacy stageConfig command + args are merged on save',
  );
  assert.deepEqual(seededLegacy.groups[0].stageConfigs[1].inputRefs, [
    { id: 'input-queries', key: 'queries', stageId: 'la', outputName: 'out' },
  ]);

  let mainRun;
  let mainStarted;

  await check('POST /runs validates the task and returns 201; GET /runs/:id returns the same run', async () => {
    const unknown = await startTaskRun(h, 'no-such-task');
    await expectError(unknown, 404, 'Task not found');
    const unknownGet = await h.api('GET', '/runs/run-does-not-exist');
    await expectError(unknownGet, 404, 'Run not found');
    const unknownDelete = await h.api('DELETE', '/runs/run-does-not-exist');
    await expectError(unknownDelete, 404, 'Run not found');

    const started = await startTaskRun(h, 'task-main');
    await expectStatus(started, 201);
    mainStarted = started.payload;
    assert.match(mainStarted.id, /^run-[0-9a-f-]+$/i);
    assert.equal(mainStarted.taskId, 'task-main');
    assert.equal(mainStarted.taskName, 'Main Task');
    assert.ok(['running', 'completed'].includes(mainStarted.status));
    assert.ok(typeof mainStarted.startedAt === 'number');
    assert.equal(mainStarted.workspace, h.workspace);
    assert.equal(mainStarted.resultsDir, path.join(h.workspace, 'runs', mainStarted.id));
    assert.equal(mainStarted.groups.length, 1);
    const group = mainStarted.groups[0];
    assert.equal(group.id, 'g-main');
    assert.equal(group.name, 'Control');
    assert.equal(group.role, 'control');
    assert.equal(group.templateId, 't-main');
    assert.deepEqual(
      group.stages.map((stage) => ({ id: stage.id, stageId: stage.stageId, name: stage.name })),
      [
        { id: 'g-main:ts-a', stageId: 'ts-a', name: 'Stage A' },
        { id: 'g-main:ts-b', stageId: 'ts-b', name: 'Stage B' },
      ],
    );
    assert.equal(group.resultsDir, path.join(mainStarted.resultsDir, 'groups', '01-Control'));
    assert.ok(await pathExists(path.join(group.resultsDir, 'stages', '01-Stage_A', 'output')));
    assert.ok(await pathExists(path.join(group.resultsDir, 'stages', '02-Stage_B', 'input')));
    assert.ok(await pathExists(path.join(mainStarted.resultsDir, 'run.json')));

    const fetched = await h.api('GET', `/runs/${encodeURIComponent(mainStarted.id)}`);
    await expectStatus(fetched, 200);
    assert.equal(fetched.payload.id, mainStarted.id);
    assert.equal(fetched.payload.taskId, 'task-main');
  });

  await check('run completes with resolved bindings, environment variables, defaults and logs', async () => {
    mainRun = await waitForRun(h, mainStarted.id);
    assert.equal(mainRun.status, 'completed', mainRun.message);
    assert.equal(mainRun.message, '全部阶段执行完成');
    assert.equal(mainRun.cwd, taskCwd, 'non-asset stages run in task.cwd');
    assert.equal(mainRun.workspace, h.workspace);
    assert.equal(mainRun.resultsDir, path.join(h.workspace, 'runs', mainRun.id));
    assert.equal(mainRun.datasetId, '');
    assert.ok(mainRun.endedAt >= mainRun.startedAt);
    const group = mainRun.groups[0];
    assert.equal(group.status, 'completed');
    assert.equal(group.resultsDir, path.join(mainRun.resultsDir, 'groups', '01-Control'));
    assert.deepEqual(group.parameters, [
      { key: 'TAG', value: 'task-tag' },
      { key: 'WEIGHT', value: '2.5' },
      { key: 'EXTRA', value: 'default-extra' },
    ]);
    const [a, b] = group.stages;
    assert.equal(a.status, 'completed');
    assert.equal(b.status, 'completed');
    assert.equal(a.exitCode, 0);
    assert.equal(b.exitCode, 0);
    assert.equal(a.stdout, 'stdout-stage-a\n');
    assert.equal(a.stderr, 'stderr-stage-a\n');
    assert.equal(b.stdout, 'stdout-stage-b\n');
    assert.equal(b.stderr, '');
    assert.ok(a.startedAt <= a.endedAt && b.startedAt <= b.endedAt);
    assert.ok(a.endedAt <= b.startedAt, 'stages in a group run serially');
    assert.equal(a.command.includes('@@'), false, 'stage command placeholders are substituted at run time');
    assert.ok(a.command.includes('task-tag'));
    assert.ok(b.command.includes('@@') === false);

    const groupDir = path.join(mainRun.resultsDir, 'groups', '01-Control');
    const stageADir = path.join(groupDir, 'stages', '01-Stage_A');
    const stageBDir = path.join(groupDir, 'stages', '02-Stage_B');
    const aOut = path.join(stageADir, 'output', 'result.json');
    const bOut = path.join(stageBDir, 'output', 'final.json');
    assert.equal(a.resultsDir, stageADir);
    assert.equal(b.resultsDir, stageBDir);
    assert.equal(a.outputDir, path.join(stageADir, 'output'));
    assert.equal(a.inputDir, path.join(stageADir, 'input'));
    assert.equal(a.values.work_dir, taskCwd, 'stages without an asset keep task.cwd as work dir');
    assert.equal(b.values.work_dir, taskCwd);

    const reportA = await readJsonFile(aOut);
    assert.equal(reportA.tag, 'task-tag');
    assert.equal(reportA.weight, '2.5');
    assert.equal(reportA.extra, 'default-extra', '{{EXTRA}} comes from the template default');
    assert.equal(reportA.cwd, taskCwd);
    assert.deepEqual(reportA.env, {
      runId: mainRun.id,
      resultsDir: mainRun.resultsDir,
      taskId: 'task-main',
      taskName: 'Main Task',
      groupId: 'g-main',
      groupName: 'Control',
      groupRole: 'control',
      stageId: 'ts-a',
      stageName: 'Stage A',
      outputDir: path.join(stageADir, 'output'),
      workDir: taskCwd,
      workspace: h.workspace,
      datasetPath: '',
      datasetFormat: '',
      inputPaths: '[]',
      inputRefs: '{}',
      stageValues: JSON.stringify(a.values),
    });
    assert.equal(a.values.run_id, mainRun.id);
    assert.equal(a.values.run_dir, mainRun.resultsDir);
    assert.equal(a.values.task_id, 'task-main');
    assert.equal(a.values.task_name, 'Main Task');
    assert.equal(a.values.group_id, 'g-main');
    assert.equal(a.values.group_name, 'Control');
    assert.equal(a.values.group_role, 'control');
    assert.equal(a.values.stage_id, 'ts-a');
    assert.equal(a.values.stage_name, 'Stage A');
    assert.equal(a.values.stage_dir, stageADir);
    assert.equal(a.values.input_dir, path.join(stageADir, 'input'));
    assert.equal(a.values.output_dir, path.join(stageADir, 'output'));
    assert.equal(a.values.workspace, h.workspace);
    assert.equal(a.values.work_dir, taskCwd);
    assert.equal(a.values.dataset_path, '');
    assert.equal(a.values.dataset_format, '');
    assert.equal(a.values.TAG, 'task-tag');
    assert.equal(a.values.WEIGHT, '2.5');
    assert.equal(a.values.result, slash(aOut));

    const reportB = await readJsonFile(bOut);
    assert.equal(reportB.threshold, '2.5', 'parameter binding resolves the upstream stage parameter');
    assert.equal(reportB.fromA.tag, 'task-tag');
    assert.equal(reportB.fromA.weight, '2.5');
    assert.equal(reportB.fromA.extra, 'default-extra');
    assert.equal(reportB.cwd, taskCwd);
    const aOutSlash = slash(aOut);
    assert.deepEqual(reportB.env, {
      runId: mainRun.id,
      resultsDir: mainRun.resultsDir,
      taskId: 'task-main',
      groupId: 'g-main',
      groupName: 'Control',
      groupRole: 'control',
      stageId: 'ts-b',
      stageName: 'Stage B',
      inputDir: path.join(stageBDir, 'input'),
      inputManifest: path.join(stageBDir, 'input', 'input.json'),
      inputPaths: JSON.stringify([aOutSlash]),
      inputRefs: '{}',
      outputDir: path.join(stageBDir, 'output'),
      workDir: taskCwd,
      datasetPath: '',
      datasetFormat: '',
      stageValues: JSON.stringify(b.values),
    });
    assert.equal(b.values.payload, aOutSlash);
    assert.equal(b.values.THRESHOLD, '2.5');
    assert.equal(b.values.final, slash(bOut));
    assert.equal(b.values.run_id, mainRun.id);
    assert.equal(b.values.stage_id, 'ts-b');
    assert.equal(b.values.stage_name, 'Stage B');
    assert.equal(b.values.output_dir, path.join(stageBDir, 'output'));
    assert.equal(b.values.work_dir, taskCwd);
    assert.equal(b.values.dataset_path, '');

    const snapshot = await readJsonFile(path.join(mainRun.resultsDir, 'run.json'));
    assert.equal(snapshot.status, 'completed');
    assert.equal(snapshot.id, mainRun.id);
    assert.equal(snapshot.groups[0].stages[0].stdout, 'stdout-stage-a\n');
    const state = await getState(h);
    assert.equal(state.runs.find((run) => run.id === mainRun.id).status, 'completed');
  });

  await check('stage output listing and file endpoints serve declared and nested output files', async () => {
    assert.ok(mainRun, 'main run must exist');
    const stageAId = encodeURIComponent(mainRun.groups[0].stages[0].id);
    const stageBId = encodeURIComponent(mainRun.groups[0].stages[1].id);
    const stageADir = path.join(mainRun.resultsDir, 'groups', '01-Control', 'stages', '01-Stage_A');
    const stageBDir = path.join(mainRun.resultsDir, 'groups', '01-Control', 'stages', '02-Stage_B');

    const listingA = await h.api('GET', `/runs/${mainRun.id}/stages/${stageAId}/output`);
    await expectStatus(listingA, 200);
    assert.equal(listingA.payload.dir, path.join(stageADir, 'output'));
    assert.deepEqual(
      listingA.payload.files.map((file) => file.path),
      ['nested/extra.txt', 'result.json'],
    );
    const nestedEntry = listingA.payload.files.find((file) => file.path === 'nested/extra.txt');
    assert.equal(nestedEntry.size, Buffer.byteLength('nested-extra'));
    assert.ok(typeof nestedEntry.mtime === 'number');
    const resultEntry = listingA.payload.files.find((file) => file.path === 'result.json');
    assert.equal(resultEntry.size, (await fs.stat(path.join(stageADir, 'output', 'result.json'))).size);

    const listingB = await h.api('GET', `/runs/${mainRun.id}/stages/${stageBId}/output`);
    await expectStatus(listingB, 200);
    assert.deepEqual(
      listingB.payload.files.map((file) => file.path),
      ['final.json'],
    );
    assert.equal(listingB.payload.dir, path.join(stageBDir, 'output'));

    const resultFile = await h.api(
      'GET',
      `/runs/${mainRun.id}/stages/${stageAId}/output/file?path=${encodeURIComponent('result.json')}`,
    );
    await expectStatus(resultFile, 200);
    assert.equal(resultFile.headers['content-type'], 'application/json; charset=utf-8');
    assert.equal(Number(resultFile.headers['content-length']), resultFile.body.length);
    assert.equal(resultFile.headers['cache-control'], 'no-store');
    assert.equal(resultFile.text, await fs.readFile(path.join(stageADir, 'output', 'result.json'), 'utf8'));

    const nestedFile = await h.api(
      'GET',
      `/runs/${mainRun.id}/stages/${stageAId}/output/file?path=${encodeURIComponent('nested/extra.txt')}`,
    );
    await expectStatus(nestedFile, 200);
    assert.equal(nestedFile.headers['content-type'], 'text/plain; charset=utf-8');
    assert.equal(nestedFile.text, 'nested-extra');

    const finalFile = await h.api(
      'GET',
      `/runs/${mainRun.id}/stages/${stageBId}/output/file?path=final.json`,
    );
    await expectStatus(finalFile, 200);
    assert.equal(JSON.parse(finalFile.text).threshold, '2.5');

    const noPath = await h.api('GET', `/runs/${mainRun.id}/stages/${stageAId}/output/file`);
    await expectError(noPath, 400, 'A file path is required');
    const missingFile = await h.api(
      'GET',
      `/runs/${mainRun.id}/stages/${stageAId}/output/file?path=${encodeURIComponent('missing.txt')}`,
    );
    await expectError(missingFile, 404, 'Output file not found');
    const directoryPath = await h.api(
      'GET',
      `/runs/${mainRun.id}/stages/${stageAId}/output/file?path=${encodeURIComponent('nested')}`,
    );
    await expectError(directoryPath, 404, 'Output file not found');
    const missingRun = await h.api('GET', `/runs/run-nope/stages/${stageAId}/output`);
    await expectError(missingRun, 404, 'Run not found');
    const missingStage = await h.api('GET', `/runs/${mainRun.id}/stages/${encodeURIComponent('g-main:nope')}/output`);
    await expectError(missingStage, 404, 'Stage output directory not found');
  });

  await check('output file endpoint rejects path traversal and absolute paths', async () => {
    assert.ok(mainRun, 'main run must exist');
    const stageAId = encodeURIComponent(mainRun.groups[0].stages[0].id);
    const attempt = (relativePath) =>
      h.api(
        'GET',
        `/runs/${mainRun.id}/stages/${stageAId}/output/file?path=${encodeURIComponent(relativePath)}`,
      );
    for (const candidate of [
      '../../../../Windows/win.ini',
      '../../run.json',
      'nested/../../run.json',
      'C:/Windows/win.ini',
      '/etc/passwd',
      '..',
    ]) {
      const response = await attempt(candidate);
      await expectError(response, 400, 'File path is outside the stage output directory');
    }
  });

  await check('stage input descriptors contain only input.json and upstream values are referenced in place', async () => {
    assert.ok(mainRun, 'main run must exist');
    const groupDir = path.join(mainRun.resultsDir, 'groups', '01-Control');
    const stageADir = path.join(groupDir, 'stages', '01-Stage_A');
    const stageBDir = path.join(groupDir, 'stages', '02-Stage_B');
    const aOut = path.join(stageADir, 'output', 'result.json');
    const bOut = path.join(stageBDir, 'output', 'final.json');

    assert.deepEqual(await treeFiles(path.join(stageADir, 'input')), ['input.json']);
    assert.deepEqual(await treeFiles(path.join(stageBDir, 'input')), ['input.json']);
    const descriptorA = await readJsonFile(path.join(stageADir, 'input', 'input.json'));
    assert.deepEqual(descriptorA.stage, { id: 'ts-a', name: 'Stage A' });
    assert.ok(typeof descriptorA.generatedAt === 'number');
    assert.deepEqual(descriptorA.refs, {});
    assert.equal(descriptorA.values.result, slash(aOut));
    assert.equal(descriptorA.values.work_dir, taskCwd);
    assert.equal(descriptorA.values.TAG, 'task-tag');
    assert.equal(descriptorA.inputs.find((item) => item.name === 'TAG').kind, 'global');
    assert.equal(descriptorA.inputs.find((item) => item.name === 'TAG').value, 'task-tag');
    assert.equal(descriptorA.inputs.find((item) => item.name === 'WEIGHT').value, '2.5');

    const descriptorB = await readJsonFile(path.join(stageBDir, 'input', 'input.json'));
    assert.deepEqual(descriptorB.stage, { id: 'ts-b', name: 'Stage B' });
    assert.deepEqual(descriptorB.refs, {});
    assert.equal(descriptorB.inputs.length, 2, 'payload input plus the THRESHOLD parameter');
    assert.deepEqual(descriptorB.inputs.find((item) => item.name === 'payload'), {
      name: 'payload',
      kind: 'output',
      source: { kind: 'output', stageId: 'ts-a', name: 'result' },
      value: slash(aOut),
    });
    assert.deepEqual(descriptorB.inputs.find((item) => item.name === 'THRESHOLD'), {
      name: 'THRESHOLD',
      kind: 'parameter',
      source: { kind: 'parameter', stageId: 'ts-a', name: 'WEIGHT' },
      value: '2.5',
    });
    assert.equal(descriptorB.values.payload, slash(aOut));
    assert.equal(descriptorB.values.THRESHOLD, '2.5');
    assert.equal(descriptorB.values.final, slash(bOut));
    assert.ok(await pathExists(aOut), 'upstream output is referenced in place, not copied into input/');
  });

  await check(
    'stage logs are written to the documented stages/<stage>/stdout.log and stderr.log paths',
    async () => {
      assert.ok(mainRun, 'main run must exist');
      const stagesRoot = path.join(mainRun.resultsDir, 'groups', '01-Control', 'stages');
      const stageADir = path.join(stagesRoot, '01-Stage_A');
      const stageBDir = path.join(stagesRoot, '02-Stage_B');
      const actualFiles = await treeFiles(stagesRoot);
      const expected = [
        [path.join(stageADir, 'stdout.log'), 'stdout-stage-a\n'],
        [path.join(stageADir, 'stderr.log'), 'stderr-stage-a\n'],
        [path.join(stageBDir, 'stdout.log'), 'stdout-stage-b\n'],
        [path.join(stageBDir, 'stderr.log'), ''],
      ];
      const missing = [];
      for (const [file, content] of expected) {
        if (!(await pathExists(file))) {
          missing.push(path.relative(stagesRoot, file));
          continue;
        }
        assert.equal(await fs.readFile(file, 'utf8'), content);
      }
      assert.equal(
        missing.length,
        0,
        `documented log paths missing: ${missing.join(', ')}; actual files under stages/: ${actualFiles.join(', ')}`,
      );
    },
    { bug: BUGS.logPathDocs },
  );

  await check('run export returns a ZIP with run.json, inputs, outputs and logs', async () => {
    assert.ok(mainRun, 'main run must exist');
    const response = await h.api('GET', `/runs/${encodeURIComponent(mainRun.id)}/export`);
    await expectStatus(response, 200);
    assert.equal(response.headers['content-type'], 'application/zip');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(String(response.headers['content-disposition']).startsWith('attachment;'));
    assert.ok(String(response.headers['content-disposition']).includes(mainRun.id));
    assert.equal(Number(response.headers['content-length']), response.body.length);

    const entries = readZip(response.body);
    const names = entries.map((entry) => entry.name);
    for (const expectedName of [
      'run.json',
      'groups/01-Control/stages/01-Stage_A/input/input.json',
      'groups/01-Control/stages/01-Stage_A/output/result.json',
      'groups/01-Control/stages/01-Stage_A/output/nested/extra.txt',
      'groups/01-Control/stages/02-Stage_B/input/input.json',
      'groups/01-Control/stages/02-Stage_B/output/final.json',
    ]) {
      assert.ok(names.includes(expectedName), `export should contain ${expectedName} (have ${names.join(', ')})`);
    }
    const exportedRun = JSON.parse(zipText(entries, 'run.json'));
    assert.equal(exportedRun.id, mainRun.id);
    assert.equal(exportedRun.status, 'completed');
    assert.equal(exportedRun.groups[0].stages[0].stdout, 'stdout-stage-a\n');
    const stdoutLog = entries.find((entry) => entry.name.includes('Stage_A') && entry.name.endsWith('stdout.log'));
    assert.ok(stdoutLog, 'Stage A stdout log should be exported');
    assert.equal(stdoutLog.data.toString('utf8'), 'stdout-stage-a\n');
    const stderrLog = entries.find((entry) => entry.name.includes('Stage_A') && entry.name.endsWith('stderr.log'));
    assert.ok(stderrLog, 'Stage A stderr log should be exported');
    assert.equal(stderrLog.data.toString('utf8'), 'stderr-stage-a\n');
    assert.equal(
      JSON.parse(zipText(entries, 'groups/01-Control/stages/02-Stage_B/output/final.json')).threshold,
      '2.5',
    );
    const unknownExport = await h.api('GET', '/runs/run-missing/export');
    await expectError(unknownExport, 404, 'Run not found');
  });

  await check('a run with a missing task.cwd fails with a clear working-directory message', async () => {
    const started = await startTaskRun(h, 'task-badcwd');
    await expectStatus(started, 201);
    const run = await waitForRun(h, started.payload.id);
    assert.equal(run.status, 'failed');
    assert.ok(run.message.includes('无法使用工作目录'), `got message ${JSON.stringify(run.message)}`);
    assert.ok(run.message.includes('missing-task-cwd'));
    assert.ok(typeof run.endedAt === 'number');
    const snapshot = await readJsonFile(path.join(run.resultsDir, 'run.json'));
    assert.equal(snapshot.status, 'failed');
  });

  await check('a failing stage fails the run with failedStage, exit code and stderr', async () => {
    const run = await runTaskToCompletion(h, 'task-fail');
    assert.equal(run.status, 'failed');
    assert.equal(run.message, '阶段「Fail」执行失败');
    assert.equal(run.failedStage, 'Fail');
    const group = run.groups[0];
    assert.equal(group.status, 'failed');
    const stage = group.stages[0];
    assert.equal(stage.status, 'failed');
    assert.equal(stage.exitCode, 3);
    assert.equal(stage.stdout, '');
    assert.equal(stage.stderr, 'fail-stderr\n');
    assert.ok(typeof stage.endedAt === 'number');
    const snapshot = await readJsonFile(path.join(run.resultsDir, 'run.json'));
    assert.equal(snapshot.status, 'failed');
    assert.equal(snapshot.failedStage, 'Fail');
  });

  await check('a stage timeout terminates the process tree and marks the stage timedOut', async () => {
    const started = await startTaskRun(h, 'task-timeout');
    await expectStatus(started, 201);
    const run = await waitForRun(h, started.payload.id, 25_000);
    assert.equal(run.status, 'failed');
    assert.equal(run.message, '阶段「Timeout」超时');
    assert.equal(run.failedStage, 'Timeout');
    const stage = run.groups[0].stages[0];
    assert.equal(stage.status, 'failed');
    assert.equal(stage.timedOut, true);
    assert.ok(stage.stderr.includes('阶段超时'), `stderr should mention the timeout, got ${JSON.stringify(stage.stderr)}`);
    assert.ok(stage.stderr.includes('超过 1 秒'));
    const pid = await readPidFile(path.join(h.cwd, 'sleep-timeout.pid'));
    if (pid > 0) {
      await waitFor(() => !isPidAlive(pid), {
        timeoutMs: 5_000,
        intervalMs: 100,
        label: 'timed-out child process to exit',
      });
    }
  });

  let sleepRun;

  await check('a running run cannot be deleted; stopping it kills the process and is idempotent', async () => {
    const started = await startTaskRun(h, 'task-sleep');
    await expectStatus(started, 201);
    sleepRun = started.payload;
    const sleepPid = await waitForPidFile(path.join(h.cwd, 'sleep.pid'));
    assert.equal(isPidAlive(sleepPid), true, 'sleep process should be running before stop');

    const deleteRunning = await h.api('DELETE', `/runs/${encodeURIComponent(sleepRun.id)}`);
    await expectError(deleteRunning, 409, 'Stop the run before deleting it');
    const stillRunning = await h.api('GET', `/runs/${encodeURIComponent(sleepRun.id)}`);
    await expectStatus(stillRunning, 200);
    assert.equal(stillRunning.payload.status, 'running');

    const stop = await h.api('POST', `/runs/${encodeURIComponent(sleepRun.id)}/stop`);
    await expectStatus(stop, 200);
    assert.equal(stop.payload.status, 'stopped');
    assert.equal(stop.payload.message, '任务已停止');
    assert.ok(typeof stop.payload.endedAt === 'number');
    assert.equal(stop.payload.groups[0].status, 'stopped');
    assert.equal(stop.payload.groups[0].stages[0].status, 'stopped');

    const settled = await waitForRun(h, sleepRun.id);
    assert.equal(settled.status, 'stopped');
    await waitFor(() => !isPidAlive(sleepPid), {
      timeoutMs: 8_000,
      intervalMs: 100,
      label: 'stopped child process to exit',
    });
    const snapshot = await readJsonFile(path.join(settled.resultsDir, 'run.json'));
    assert.equal(snapshot.status, 'stopped');

    const stopAgain = await h.api('POST', `/runs/${encodeURIComponent(sleepRun.id)}/stop`);
    await expectStatus(stopAgain, 200);
    assert.equal(stopAgain.payload.status, 'stopped');

    sleepRun = settled;
  });

  await check('DELETE /runs/:id removes the run record for a stopped run', async () => {
    assert.ok(sleepRun, 'sleep run must exist');
    const deleted = await h.api('DELETE', `/runs/${encodeURIComponent(sleepRun.id)}`);
    await expectStatus(deleted, 200);
    assert.deepEqual(deleted.payload, { deleted: true, id: sleepRun.id });
    const gone = await h.api('GET', `/runs/${encodeURIComponent(sleepRun.id)}`);
    await expectError(gone, 404, 'Run not found');
    const secondDelete = await h.api('DELETE', `/runs/${encodeURIComponent(sleepRun.id)}`);
    await expectError(secondDelete, 404, 'Run not found');
    const state = await getState(h);
    assert.equal(state.runs.some((run) => run.id === sleepRun.id), false);
  });

  await check(
    'deleting a run also removes its results directory (no orphan runs/<id>)',
    async () => {
      assert.ok(sleepRun, 'sleep run must exist');
      const exists = await pathExists(sleepRun.resultsDir);
      assert.equal(
        exists,
        false,
        `run directory still exists after DELETE /runs/:id: ${sleepRun.resultsDir}`,
      );
    },
    { bug: BUGS.runDeleteOrphan },
  );

  await check('legacy task snapshot command+args and inputRefs still execute', async () => {
    const run = await runTaskToCompletion(h, 'task-legacy');
    assert.equal(run.status, 'completed', run.message);
    const group = run.groups[0];
    assert.equal(group.status, 'completed');
    const [a, b] = group.stages;
    assert.equal(a.status, 'completed');
    assert.equal(b.status, 'completed');
    assert.equal(a.stdout, 'legacy-a-out\n');
    assert.equal(b.stdout, 'legacy-b-out\n');
    assert.equal(b.inputRefs.length, 1);
    assert.deepEqual(b.inputRefs[0], { id: 'input-queries', key: 'queries', stageId: 'la', outputName: 'out' });
    const aOut = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Legacy_A', 'output', 'out.json');
    const finalFile = path.join(run.resultsDir, 'groups', '01-Control', 'stages', '02-Legacy_B', 'output', 'final.json');
    const final = await readJsonFile(finalFile);
    assert.equal(final.ref, slash(aOut), '{{queries}} is replaced by the upstream output path');
    assert.equal(final.content, '{"from":"legacy-a"}');
    assert.deepEqual(JSON.parse(final.inputPaths), [aOut], 'legacy input paths keep their OS form');
    assert.equal(JSON.parse(final.inputRefs).queries, aOut);
    const descriptor = await readJsonFile(
      path.join(run.resultsDir, 'groups', '01-Control', 'stages', '02-Legacy_B', 'input', 'input.json'),
    );
    assert.equal(descriptor.refs.queries, aOut);
    assert.equal(descriptor.inputs.length, 1);
    assert.equal(descriptor.inputs[0].key, 'queries');
    assert.equal(descriptor.inputs[0].path, aOut);
    assert.equal(b.values.queries, undefined, 'legacy refs live in refs/{{key}}, not in @@values@@');
  });
});

// ===========================================================================
// 7. Workspace export / import round-trip, validation and reset
// ===========================================================================
await suite('workspace export, import and reset', async (h) => {
  await h.writeFile(
    'fast.js',
    `
const fs = require('fs');
const [out, tag] = process.argv.slice(2);
fs.writeFileSync(out, JSON.stringify({ cwd: process.cwd(), tag }));
console.log('ws-fast-out');
`,
  );
  await h.writeFile(
    'sleep.js',
    "const fs = require('fs');\n" +
      'const [ms, pidFile] = process.argv.slice(2);\n' +
      'fs.writeFileSync(pidFile, String(process.pid));\n' +
      'setTimeout(() => {}, Number(ms) || 15000);\n',
  );

  const assetFile = "console.log('asset stage');\n";
  const assetInfo = 'asset-info';
  const assetUpload = await h.api('POST', '/stage-assets', {
    json: {
      stageId: 's-asset',
      kind: 'directory',
      name: 'asset-bundle',
      files: [
        { path: 'asset.js', data: b64(assetFile) },
        { path: 'data/info.txt', data: b64(assetInfo) },
      ],
    },
  });
  await expectStatus(assetUpload, 200);

  const ds1 = { id: 'ds1', name: 'Workspace DS 1', format: 'jsonl', raw: '{"q":"ws-jsonl"}\n', columns: ['q'], rowCount: 1 };
  const ds2 = { id: 'ds2', name: 'Workspace DS 2', format: 'csv', raw: 'q\nws-csv\n', columns: ['q'], rowCount: 1 };
  const plainStage = {
    id: 's-plain',
    name: 'Plain Stage',
    command: 'node fast.js "@@out@@" "{{TAG}}"',
    outputs: [{ id: 'o-out', name: 'out', type: 'file', file: 'out.json' }],
  };
  const assetStage = {
    id: 's-asset',
    name: 'Asset Stage',
    command: 'node asset.js',
    outputs: [],
    ...assetUpload.payload,
  };
  const sleepStage = {
    id: 's-sleep',
    name: 'Sleep Stage',
    command: 'node sleep.js 15000 ws-sleep.pid',
    outputs: [],
  };
  const templateMain = {
    id: 't-main',
    name: 'Workspace Template',
    datasetId: 'ds1',
    parameters: [{ key: 'TAG', type: 'string', defaultValue: 'ws-default' }],
    stages: [{ id: 'ts-plain', stageId: 's-plain' }],
  };
  const templateSleep = {
    id: 't-sleep',
    name: 'Sleep Template',
    stages: [{ id: 'ts-sleep', stageId: 's-sleep' }],
  };
  const taskMain = {
    id: 'task-main',
    name: 'Workspace Task',
    cwd: '',
    groups: [
      {
        id: 'g-main',
        name: 'Control',
        role: 'control',
        templateId: 't-main',
        parameters: [],
        stageConfigs: [
          {
            stageId: 'ts-plain',
            libraryStageId: 's-plain',
            name: 'Plain Stage',
            command: plainStage.command,
            inputs: [],
            parameters: [],
            outputs: plainStage.outputs,
          },
        ],
      },
    ],
  };
  const taskSleep = {
    id: 'task-sleep',
    name: 'Workspace Sleep Task',
    cwd: '',
    groups: [
      {
        id: 'g-sleep',
        name: 'Control',
        role: 'control',
        templateId: 't-sleep',
        parameters: [],
        stageConfigs: [
          {
            stageId: 'ts-sleep',
            libraryStageId: 's-sleep',
            name: 'Sleep Stage',
            command: sleepStage.command,
            inputs: [],
            parameters: [],
            outputs: [],
          },
        ],
      },
    ],
  };
  const seeded = await saveState(h, {
    datasets: [ds1, ds2],
    stages: [plainStage, assetStage, sleepStage],
    templates: [templateMain, templateSleep],
    tasks: [taskMain, taskSleep],
  });
  await expectStatus(seeded, 200);
  // Workspace-only files that are not part of the catalogue must travel with the bundle.
  await fs.mkdir(path.join(h.workspace, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(h.workspace, 'scripts', 'helper.js'), '// ws helper\n', 'utf8');
  await fs.mkdir(path.join(h.workspace, 'notes'), { recursive: true });
  await fs.writeFile(path.join(h.workspace, 'notes', 'readme.txt'), 'workspace notes\n', 'utf8');
  await fs.mkdir(path.join(h.workspace, 'assets'), { recursive: true });
  await fs.writeFile(path.join(h.workspace, 'assets', 'data.txt'), 'custom asset\n', 'utf8');

  const mainRun = await runTaskToCompletion(h, 'task-main');
  assert.equal(mainRun.status, 'completed', mainRun.message);
  const mainOut = path.join(mainRun.resultsDir, 'groups', '01-Control', 'stages', '01-Plain_Stage', 'output', 'out.json');
  assert.equal((await readJsonFile(mainOut)).tag, 'ws-default');

  let exp0;
  let exp1;

  await check('export without tasks contains the catalogue, item folders, assets and extra workspace files', async () => {
    const response = await h.api('GET', '/workspace/export?includeTasks=0');
    await expectStatus(response, 200);
    assert.equal(response.headers['content-type'], 'application/zip');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.ok(String(response.headers['content-disposition']).startsWith('attachment;'));
    assert.ok(String(response.headers['content-disposition']).includes('techhub-workspace-'));
    assert.equal(Number(response.headers['content-length']), response.body.length);
    exp0 = { buffer: response.body, entries: readZip(response.body) };
    const names = exp0.entries.map((entry) => entry.name);
    for (const expectedName of [
      'techhub-workspace.json',
      'datasets/Workspace_DS_1__ds1/dataset.json',
      'datasets/Workspace_DS_1__ds1/data.jsonl',
      'datasets/Workspace_DS_2__ds2/data.csv',
      'stages/Plain_Stage__s-plain/stage.json',
      'stages/Asset_Stage__s-asset/stage.json',
      'stages/Asset_Stage__s-asset/files/asset.js',
      'stages/Asset_Stage__s-asset/files/data/info.txt',
      'stages/Sleep_Stage__s-sleep/stage.json',
      'templates/Workspace_Template__t-main/template.json',
      'templates/Sleep_Template__t-sleep/template.json',
      'scripts/helper.js',
      'notes/readme.txt',
      'assets/data.txt',
    ]) {
      assert.ok(names.includes(expectedName), `bundle should contain ${expectedName} (have ${names.join(', ')})`);
    }
    assert.ok(!names.some((name) => name.startsWith('runs/')), 'includeTasks=0 must not include runs/');
    assert.ok(!names.some((name) => name.includes('.uploads')), 'staged uploads must not be exported');
    assert.equal(names.filter((name) => name === 'techhub-workspace.json').length, 1);

    const manifest = JSON.parse(zipText(exp0.entries, 'techhub-workspace.json'));
    assert.equal(manifest.format, 'techhub-workspace');
    assert.equal(manifest.version, 1);
    assert.equal(manifest.includeTasks, false);
    assert.deepEqual(manifest.tasks, []);
    assert.deepEqual(
      manifest.datasets.map((item) => item.id),
      ['ds1', 'ds2'],
    );
    assert.deepEqual(
      manifest.stages.map((item) => item.id),
      ['s-plain', 's-asset', 's-sleep'],
    );
    assert.deepEqual(
      manifest.templates.map((item) => item.id),
      ['t-main', 't-sleep'],
    );
    assert.equal(zipText(exp0.entries, 'datasets/Workspace_DS_1__ds1/data.jsonl'), ds1.raw);
    assert.equal(zipText(exp0.entries, 'datasets/Workspace_DS_2__ds2/data.csv'), ds2.raw);
    assert.equal(zipText(exp0.entries, 'stages/Asset_Stage__s-asset/files/asset.js'), assetFile);
    assert.equal(zipText(exp0.entries, 'stages/Asset_Stage__s-asset/files/data/info.txt'), assetInfo);
    assert.equal(zipText(exp0.entries, 'scripts/helper.js'), '// ws helper\n');

    // The default export (no query) also excludes tasks and runs.
    const defaultExport = await h.api('GET', '/workspace/export');
    await expectStatus(defaultExport, 200);
    const defaultEntries = readZip(defaultExport.body);
    const defaultManifest = JSON.parse(zipText(defaultEntries, 'techhub-workspace.json'));
    assert.equal(defaultManifest.includeTasks, false);
    assert.deepEqual(defaultManifest.tasks, []);
    assert.ok(!defaultEntries.some((entry) => entry.name.startsWith('runs/')));
  });

  await check('export with includeTasks=1 adds tasks to the manifest and includes runs/', async () => {
    const response = await h.api('GET', '/workspace/export?includeTasks=1');
    await expectStatus(response, 200);
    exp1 = { buffer: response.body, entries: readZip(response.body) };
    const names = exp1.entries.map((entry) => entry.name);
    const manifest = JSON.parse(zipText(exp1.entries, 'techhub-workspace.json'));
    assert.equal(manifest.includeTasks, true);
    assert.deepEqual(
      manifest.tasks.map((task) => task.id),
      ['task-main', 'task-sleep'],
    );
    const runPrefix = `runs/${mainRun.id}/`;
    for (const suffix of [
      'run.json',
      'groups/01-Control/dataset.jsonl',
      'groups/01-Control/stages/01-Plain_Stage/input/input.json',
      'groups/01-Control/stages/01-Plain_Stage/output/out.json',
    ]) {
      assert.ok(names.includes(`${runPrefix}${suffix}`), `includeTasks=1 should export ${runPrefix}${suffix}`);
    }
    assert.equal(zipText(exp1.entries, `${runPrefix}groups/01-Control/dataset.jsonl`), ds1.raw);
    const exportedRun = JSON.parse(zipText(exp1.entries, `${runPrefix}run.json`));
    assert.equal(exportedRun.id, mainRun.id);
    assert.equal(exportedRun.status, 'completed');
    assert.equal(exportedRun.message, '全部阶段执行完成');
    assert.equal(JSON.parse(zipText(exp1.entries, `${runPrefix}groups/01-Control/stages/01-Plain_Stage/output/out.json`)).tag, 'ws-default');
    // Plain workspace files and item folders still travel with the tasks.
    assert.ok(names.includes('scripts/helper.js'));
    assert.ok(names.includes('stages/Asset_Stage__s-asset/files/asset.js'));
    assert.ok(names.some((name) => name.includes('Plain_Stage') && name.endsWith('stdout.log')));
  });

  let sleepRun;
  await check('workspace import is rejected with 409 while a run is active', async () => {
    await fs.rm(path.join(h.cwd, 'ws-sleep.pid'), { force: true });
    const started = await startTaskRun(h, 'task-sleep');
    await expectStatus(started, 201);
    sleepRun = started.payload;
    const pid = await waitForPidFile(path.join(h.cwd, 'ws-sleep.pid'));
    assert.equal(isPidAlive(pid), true);

    const rejected = await h.api('POST', '/workspace/import', { raw: exp0.buffer, headers: { 'content-type': 'application/zip' } });
    await expectError(rejected, 409, 'Stop active runs before importing a workspace');
    const state = await getState(h);
    assert.equal(state.tasks.length, 2, 'a rejected import must not mutate the catalogue');
    assert.ok(state.runs.some((run) => run.id === mainRun.id));
    assert.ok(state.runs.some((run) => run.id === sleepRun.id && run.status === 'running'));

    const stop = await h.api('POST', `/runs/${encodeURIComponent(sleepRun.id)}/stop`);
    await expectStatus(stop, 200);
    const settled = await waitForRun(h, sleepRun.id);
    assert.equal(settled.status, 'stopped');
    await waitFor(() => !isPidAlive(pid), {
      timeoutMs: 8_000,
      intervalMs: 100,
      label: 'workspace-guard sleep process to exit',
    });
  });

  let ws2;
  await check('export -> import round-trip restores catalogue, tasks, runs and workspace files', async () => {
    ws2 = path.join(h.root, 'ws2');
    const setWorkspace = await h.api('PUT', '/workspace', { json: { path: ws2 } });
    await expectStatus(setWorkspace, 200);
    assert.equal(setWorkspace.payload.settings.workspace, ws2);
    assert.equal(setWorkspace.payload.settings.configured, ws2);
    assert.ok(await pathExists(ws2));

    const imported = await h.api('POST', '/workspace/import', {
      raw: exp1.buffer,
      headers: { 'content-type': 'application/zip' },
    });
    await expectStatus(imported, 200);
    assert.deepEqual(imported.payload.imported, {
      datasets: 2,
      stages: 3,
      templates: 2,
      tasks: 2,
      runs: 1,
      includeTasks: true,
    });
    assert.equal(imported.payload.settings.workspace, ws2);
    assert.equal(imported.payload.settings.configured, ws2);
    assert.deepEqual(
      imported.payload.datasets.map((item) => item.id),
      ['ds1', 'ds2'],
    );
    assert.deepEqual(
      imported.payload.stages.map((item) => item.id),
      ['s-plain', 's-asset', 's-sleep'],
    );
    assert.deepEqual(
      imported.payload.templates.map((item) => item.id),
      ['t-main', 't-sleep'],
    );
    assert.deepEqual(
      imported.payload.tasks.map((item) => item.id),
      ['task-main', 'task-sleep'],
    );
    assert.equal(imported.payload.runs.length, 1);
    const run = imported.payload.runs[0];
    assert.equal(run.id, mainRun.id);
    assert.equal(run.status, 'completed');
    assert.equal(run.message, '全部阶段执行完成');
    assert.equal(run.workspace, ws2);
    assert.equal(run.resultsDir, path.join(ws2, 'runs', run.id));
    assert.equal(run.groups[0].resultsDir, path.join(run.resultsDir, 'groups', '01-Control'));
    assert.equal(
      run.groups[0].stages[0].resultsDir,
      path.join(run.resultsDir, 'groups', '01-Control', 'stages', '01-Plain_Stage'),
    );
    assert.equal(run.groups[0].stages[0].outputDir, path.join(run.groups[0].stages[0].resultsDir, 'output'));
    assert.equal(run.groups[0].stages[0].workDir, path.join(run.groups[0].stages[0].resultsDir, 'work'));
    assert.equal(run.groups[0].stages[0].stdout, 'ws-fast-out\n');

    // State was replaced and persisted.
    const state = await getState(h);
    assert.equal(state.settings.workspace, ws2);
    assert.deepEqual(
      state.tasks.map((task) => task.id),
      ['task-main', 'task-sleep'],
    );
    assert.deepEqual(
      state.runs.map((item) => item.id),
      [mainRun.id],
    );
    assert.equal(state.saveError, null);

    // Bundle content landed in the new workspace, including stage assets and extra files.
    assert.equal(await fs.readFile(path.join(ws2, 'datasets', 'Workspace_DS_1__ds1', 'data.jsonl'), 'utf8'), ds1.raw);
    assert.equal(await fs.readFile(path.join(ws2, 'stages', 'Asset_Stage__s-asset', 'files', 'asset.js'), 'utf8'), assetFile);
    assert.equal(await fs.readFile(path.join(ws2, 'stages', 'Asset_Stage__s-asset', 'files', 'data', 'info.txt'), 'utf8'), assetInfo);
    assert.equal(await fs.readFile(path.join(ws2, 'scripts', 'helper.js'), 'utf8'), '// ws helper\n');
    assert.equal(await fs.readFile(path.join(ws2, 'notes', 'readme.txt'), 'utf8'), 'workspace notes\n');
    assert.equal(await fs.readFile(path.join(ws2, 'assets', 'data.txt'), 'utf8'), 'custom asset\n');
    assert.ok(await pathExists(path.join(ws2, 'templates', 'Workspace_Template__t-main', 'template.json')));
    assert.ok(await pathExists(path.join(ws2, 'runs', mainRun.id, 'run.json')));
    assert.equal(await fs.readFile(path.join(ws2, 'runs', mainRun.id, 'groups', '01-Control', 'dataset.jsonl'), 'utf8'), ds1.raw);
    const manifest = await readJsonFile(path.join(ws2, 'techhub-workspace.json'));
    assert.equal(manifest.format, 'techhub-workspace');
    assert.equal(manifest.includeTasks, true);
    assert.deepEqual(
      manifest.tasks.map((task) => task.id),
      ['task-main', 'task-sleep'],
    );

    // The output endpoints work on the rebound run paths.
    const stageId = encodeURIComponent(run.groups[0].stages[0].id);
    const listing = await h.api('GET', `/runs/${encodeURIComponent(run.id)}/stages/${stageId}/output`);
    await expectStatus(listing, 200);
    assert.deepEqual(
      listing.payload.files.map((file) => file.path),
      ['out.json'],
    );
    const file = await h.api(
      'GET',
      `/runs/${encodeURIComponent(run.id)}/stages/${stageId}/output/file?path=out.json`,
    );
    await expectStatus(file, 200);
    assert.equal(JSON.parse(file.text).tag, 'ws-default');
  });

  await check(
    'deleting a run then exporting/importing does not resurrect it',
    async () => {
      // Precondition: delete the imported run record.
      const deleted = await h.api('DELETE', `/runs/${encodeURIComponent(mainRun.id)}`);
      await expectStatus(deleted, 200);
      const afterDelete = await getState(h);
      assert.equal(afterDelete.runs.some((run) => run.id === mainRun.id), false);

      const exportAfterDelete = await h.api('GET', '/workspace/export?includeTasks=1');
      await expectStatus(exportAfterDelete, 200);
      const entries = readZip(exportAfterDelete.body);
      const exportedRunJson = entries.find((entry) => entry.name === `runs/${mainRun.id}/run.json`);
      const dirStillExists = await pathExists(path.join(ws2, 'runs', mainRun.id));

      const ws3 = path.join(h.root, 'ws3');
      await expectStatus(await h.api('PUT', '/workspace', { json: { path: ws3 } }), 200);
      const imported = await h.api('POST', '/workspace/import', {
        raw: exportAfterDelete.body,
        headers: { 'content-type': 'application/zip' },
      });
      await expectStatus(imported, 200);
      const resurrected = imported.payload.runs.some((run) => run.id === mainRun.id);
      assert.ok(
        !dirStillExists && !exportedRunJson && !resurrected,
        `deleted run ${mainRun.id} came back: dirStillExists=${dirStillExists}, ` +
          `exportedRunJson=${Boolean(exportedRunJson)}, resurrected=${resurrected}, ` +
          `imported runs=${JSON.stringify(imported.payload.runs.map((run) => run.id))}`,
      );
    },
    { bug: BUGS.runDeleteOrphan },
  );

  await check('importing a bundle without tasks clears tasks and runs but keeps datasets, stages and templates', async () => {
    const before = await getState(h);
    assert.equal(before.tasks.length, 2, 'previous import should have restored tasks');
    // A deleted run is really gone (the previous check removed the only run).
    const ws4 = path.join(h.root, 'ws4');
    await expectStatus(await h.api('PUT', '/workspace', { json: { path: ws4 } }), 200);
    const imported = await h.api('POST', '/workspace/import', {
      raw: exp0.buffer,
      headers: { 'content-type': 'application/zip' },
    });
    await expectStatus(imported, 200);
    assert.deepEqual(imported.payload.imported, {
      datasets: 2,
      stages: 3,
      templates: 2,
      tasks: 0,
      runs: 0,
      includeTasks: false,
    });
    assert.deepEqual(imported.payload.tasks, []);
    assert.deepEqual(imported.payload.runs, []);
    const state = await getState(h);
    assert.deepEqual(state.tasks, []);
    assert.deepEqual(state.runs, []);
    assert.deepEqual(
      state.datasets.map((item) => item.id),
      ['ds1', 'ds2'],
    );
    assert.deepEqual(
      state.stages.map((item) => item.id),
      ['s-plain', 's-asset', 's-sleep'],
    );
    assert.deepEqual(
      state.templates.map((item) => item.id),
      ['t-main', 't-sleep'],
    );
    assert.equal(await pathExists(path.join(ws4, 'runs')), false, 'runs/ is removed by an includeTasks=0 import');
    assert.equal(await fs.readFile(path.join(ws4, 'datasets', 'Workspace_DS_2__ds2', 'data.csv'), 'utf8'), ds2.raw);
    assert.equal(await fs.readFile(path.join(ws4, 'scripts', 'helper.js'), 'utf8'), '// ws helper\n');
    assert.equal(await fs.readFile(path.join(ws4, 'stages', 'Asset_Stage__s-asset', 'files', 'asset.js'), 'utf8'), assetFile);
    const manifest = await readJsonFile(path.join(ws4, 'techhub-workspace.json'));
    assert.deepEqual(manifest.tasks, []);
  });

  await check('workspace import rejects empty/invalid bundles, missing manifests and path traversal', async () => {
    const before = await getState(h);
    const empty = await h.api('POST', '/workspace/import', { raw: Buffer.alloc(0) });
    await expectError(empty, 400, 'Workspace bundle is empty');
    const garbage = await h.api('POST', '/workspace/import', { raw: Buffer.from('not a zip file') });
    await expectError(garbage, 400, 'Invalid workspace bundle');
    const noManifest = await h.api('POST', '/workspace/import', {
      raw: writeZip([{ name: 'hello.txt', data: 'hi' }]),
    });
    await expectError(noManifest, 400, 'does not contain techhub-workspace.json');
    const badManifest = await h.api('POST', '/workspace/import', {
      raw: writeZip([{ name: 'techhub-workspace.json', data: '{bad' }]),
    });
    await expectError(badManifest, 400, 'Workspace manifest is invalid');

    const minimalManifest = JSON.stringify({
      format: 'techhub-workspace',
      version: 1,
      includeTasks: false,
      datasets: [],
      stages: [],
      templates: [],
      tasks: [],
    });
    const traversal = await h.api('POST', '/workspace/import', {
      raw: writeZip([
        { name: 'techhub-workspace.json', data: minimalManifest },
        { name: '../escape.txt', data: 'escaped' },
      ]),
    });
    await expectError(traversal, 400, 'escapes the workspace');
    const escapePath = path.resolve(h.root, 'escape.txt');
    assert.equal(await pathExists(escapePath), false, 'a traversal entry must not be written outside the workspace');
    assert.equal(await pathExists(path.join(h.root, 'ws4', 'escape.txt')), false);

    const absolute = await h.api('POST', '/workspace/import', {
      raw: writeZip([
        { name: 'techhub-workspace.json', data: minimalManifest },
        { name: '/absolute.txt', data: 'absolute' },
      ]),
    });
    await expectError(absolute, 400, 'Invalid workspace bundle path');
    assert.equal(await pathExists(path.join(h.root, 'absolute.txt')), false);

    const after = await getState(h);
    assert.deepEqual(
      after.datasets.map((item) => item.id),
      before.datasets.map((item) => item.id),
      'failed imports must not mutate the catalogue',
    );
    assert.equal(after.settings.workspace, before.settings.workspace);
  });

  await check('workspace reset stops active runs, clears tasks/runs and run-* dirs, and keeps the catalogue', async () => {
    const state = await getState(h);
    assert.equal(state.settings.workspace, path.join(h.root, 'ws4'));
    assert.deepEqual(state.tasks, []);
    // Seed tasks back (catalogue folders already exist in ws4).
    const seeded = await saveState(h, {
      datasets: state.datasets,
      stages: state.stages,
      templates: state.templates,
      tasks: [taskMain, taskSleep],
    });
    await expectStatus(seeded, 200);
    const fastRun = await runTaskToCompletion(h, 'task-main');
    assert.equal(fastRun.status, 'completed');

    await fs.rm(path.join(h.cwd, 'ws-sleep.pid'), { force: true });
    const started = await startTaskRun(h, 'task-sleep');
    await expectStatus(started, 201);
    const activeRun = started.payload;
    const sleepPid = await waitForPidFile(path.join(h.cwd, 'ws-sleep.pid'));
    assert.equal(isPidAlive(sleepPid), true);

    // Non run-* entries under runs/ are user files and must survive reset.
    const runsRoot = path.join(h.root, 'ws4', 'runs');
    await fs.mkdir(path.join(runsRoot, 'keep-dir'), { recursive: true });
    await fs.writeFile(path.join(runsRoot, 'keep-dir', 'marker.txt'), 'keep', 'utf8');
    await fs.writeFile(path.join(runsRoot, 'keep.txt'), 'keep', 'utf8');

    const reset = await h.api('POST', '/workspace/reset');
    await expectStatus(reset, 200);
    assert.deepEqual(reset.payload.tasks, []);
    assert.deepEqual(reset.payload.runs, []);
    assert.deepEqual(
      reset.payload.datasets.map((item) => item.id),
      ['ds1', 'ds2'],
    );
    assert.deepEqual(
      reset.payload.stages.map((item) => item.id),
      ['s-plain', 's-asset', 's-sleep'],
    );
    assert.deepEqual(
      reset.payload.templates.map((item) => item.id),
      ['t-main', 't-sleep'],
    );
    assert.equal(reset.payload.cleanupError, null);

    await waitFor(() => !isPidAlive(sleepPid), {
      timeoutMs: 8_000,
      intervalMs: 100,
      label: 'reset to terminate the active run process',
    });
    await waitFor(
      async () => {
        const children = await fs.readdir(runsRoot).catch(() => []);
        return children.every((name) => !name.startsWith('run-'));
      },
      { timeoutMs: 8_000, intervalMs: 100, label: 'reset to delete run-* directories' },
    );
    const remainingRuns = (await fs.readdir(runsRoot)).sort();
    assert.deepEqual(remainingRuns, ['keep-dir', 'keep.txt'], 'reset only removes run-* directories');
    assert.equal(await pathExists(fastRun.resultsDir), false);
    assert.equal(await pathExists(activeRun.resultsDir), false);

    // Catalogue files survive; state is empty of tasks/runs and persisted.
    const after = await getState(h);
    assert.deepEqual(after.tasks, []);
    assert.deepEqual(after.runs, []);
    assert.ok(await pathExists(path.join(h.root, 'ws4', 'datasets', 'Workspace_DS_1__ds1', 'dataset.json')));
    assert.ok(await pathExists(path.join(h.root, 'ws4', 'stages', 'Asset_Stage__s-asset', 'files', 'asset.js')));
    assert.ok(await pathExists(path.join(h.root, 'ws4', 'templates', 'Workspace_Template__t-main', 'template.json')));
    assert.ok(await pathExists(path.join(h.root, 'ws4', 'scripts', 'helper.js')));
    const manifest = await readJsonFile(path.join(h.root, 'ws4', 'techhub-workspace.json'));
    assert.deepEqual(manifest.tasks, []);
    assert.deepEqual(
      manifest.stages.map((item) => item.id),
      ['s-plain', 's-asset', 's-sleep'],
    );
  });
});

// ===========================================================================
// 8. Settings, guide, error handling, save errors and persistence
// ===========================================================================
await suite('settings, guide, errors, save errors and persistence', async (h) => {
  const bundledSkill = await fs.readFile(SKILL_PATH, 'utf8');
  const bundledGuide = stripFrontmatter(bundledSkill);
  let overrideGuide = '';

  await check('GET /guide serves the bundled skill markdown without frontmatter', async () => {
    const response = await h.api('GET', '/guide');
    await expectStatus(response, 200);
    assert.equal(response.headers['content-type'], 'text/markdown; charset=utf-8');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.text, bundledGuide);
    assert.ok(!response.text.startsWith('---'));
    assert.ok(response.text.includes('# TechHub Agent 使用指南'));
    assert.equal(h.hostState.skills.length, 1);
    assert.equal(h.hostState.skills[0].content, bundledGuide);
  });

  await check('PUT /theme validates presets and persists theme to config.json', async () => {
    for (const theme of ['default', 'blue', 'emerald', 'amber', 'violet', 'rose']) {
      const response = await h.api('PUT', '/theme', { json: { theme } });
      await expectStatus(response, 200);
      assert.equal(response.payload.settings.theme, theme);
    }
    const viaPost = await h.api('POST', '/theme', { json: { theme: 'blue' } });
    await expectStatus(viaPost, 200);
    assert.equal(viaPost.payload.settings.theme, 'blue');
    const final = await h.api('PUT', '/theme', { json: { theme: 'violet' } });
    await expectStatus(final, 200);
    assert.equal(final.payload.settings.theme, 'violet');
    const config = await readJsonFile(path.join(h.techhubDir, 'config.json'));
    assert.deepEqual(config, { version: 1, workspace: '', theme: 'violet', language: 'auto' });

    const invalid = await h.api('PUT', '/theme', { json: { theme: 'pink' } });
    await expectError(invalid, 400, 'Unknown theme');
    const missing = await h.api('PUT', '/theme', { json: {} });
    await expectError(missing, 400, 'Unknown theme');
    const state = await getState(h);
    assert.equal(state.settings.theme, 'violet', 'invalid updates must not change settings');
    const configAfter = await readJsonFile(path.join(h.techhubDir, 'config.json'));
    assert.equal(configAfter.theme, 'violet');
    const get = await h.api('GET', '/theme');
    await expectError(get, 405, 'Method not allowed');
  });

  await check('PUT /language validates values and persists language to config.json', async () => {
    for (const language of ['zh', 'auto', 'en']) {
      const response = await h.api('PUT', '/language', { json: { language } });
      await expectStatus(response, 200);
      assert.equal(response.payload.settings.language, language);
    }
    const invalid = await h.api('PUT', '/language', { json: { language: 'fr' } });
    await expectError(invalid, 400, 'Unknown language');
    const missing = await h.api('PUT', '/language', { json: {} });
    await expectError(missing, 400, 'Unknown language');
    const state = await getState(h);
    assert.equal(state.settings.language, 'en');
    const config = await readJsonFile(path.join(h.techhubDir, 'config.json'));
    assert.equal(config.language, 'en');
    assert.equal(config.theme, 'violet');
  });

  let customWorkspace;
  await check('PUT /workspace requires an absolute path, creates it and updates settings', async () => {
    const initial = await getState(h);
    assert.equal(initial.settings.workspace, h.workspace);
    assert.equal(initial.settings.configured, '');

    const relative = await h.api('PUT', '/workspace', { json: { path: 'relative/ws' } });
    await expectError(relative, 400, 'Workspace path must be absolute');
    assert.equal((await getState(h)).settings.workspace, h.workspace);

    const reset = await h.api('PUT', '/workspace', { json: { path: '' } });
    await expectStatus(reset, 200);
    assert.equal(reset.payload.settings.workspace, h.workspace);
    assert.equal(reset.payload.settings.configured, '');
    assert.equal(reset.payload.settings.defaultWorkspace, h.workspace);

    customWorkspace = path.join(h.root, 'custom-ws', 'nested');
    const accepted = await h.api('PUT', '/workspace', { json: { path: customWorkspace } });
    await expectStatus(accepted, 200);
    assert.equal(accepted.payload.settings.workspace, customWorkspace);
    assert.equal(accepted.payload.settings.configured, customWorkspace);
    assert.equal(accepted.payload.settings.defaultWorkspace, h.workspace);
    assert.ok((await fs.stat(customWorkspace)).isDirectory());
    const state = await getState(h);
    assert.equal(state.settings.workspace, customWorkspace);
    const config = await readJsonFile(path.join(h.techhubDir, 'config.json'));
    assert.equal(config.workspace, customWorkspace);
  });

  await check('PUT /guide saves the profile override, refreshes the skill and strips frontmatter on read', async () => {
    overrideGuide = '---\ntitle: custom\n---\n# Custom Guide\n\nBody.\n';
    const saved = await h.api('PUT', '/guide', { json: { markdown: overrideGuide } });
    await expectStatus(saved, 200);
    assert.deepEqual(saved.payload, { saved: true, length: overrideGuide.length });
    assert.equal(await fs.readFile(path.join(h.techhubDir, 'AGENT_GUIDE.md'), 'utf8'), overrideGuide);
    assert.equal(h.hostState.skills.length, 2, 'saving the guide re-registers the runtime skill');
    assert.equal(h.hostState.skillDisposals, 1, 'the previous skill registration is disposed');
    assert.equal(h.hostState.skills[1].content, '# Custom Guide\n\nBody.\n');

    const read = await h.api('GET', '/guide');
    await expectStatus(read, 200);
    assert.equal(read.text, '# Custom Guide\n\nBody.\n');

    const invalid = await h.api('PUT', '/guide', { json: { markdown: 42 } });
    await expectError(invalid, 400, 'A markdown string is required');
    const missing = await h.api('PUT', '/guide', { json: {} });
    await expectError(missing, 400, 'A markdown string is required');
    const badJson = await h.api('PUT', '/guide', { text: '{bad' });
    await expectError(badJson, 400, 'Request body must be valid JSON');
    const wrongMethod = await h.api('DELETE', '/guide');
    await expectError(wrongMethod, 405, 'Method not allowed');
    assert.equal(await fs.readFile(path.join(h.techhubDir, 'AGENT_GUIDE.md'), 'utf8'), overrideGuide);
    assert.equal((await h.api('GET', '/guide')).text, '# Custom Guide\n\nBody.\n');
  });

  await check('invalid JSON, unknown endpoints and wrong methods use the documented error envelope', async () => {
    const before = await getState(h);
    const badState = await h.api('PUT', '/state', { text: '{bad' });
    await expectError(badState, 400, 'Request body must be valid JSON');
    const badRuns = await h.api('POST', '/runs', { text: 'not json' });
    await expectError(badRuns, 400, 'Request body must be valid JSON');
    const badTheme = await h.api('PUT', '/theme', { text: '{bad' });
    await expectError(badTheme, 400, 'Request body must be valid JSON');
    const unknown = await h.api('GET', '/does-not-exist');
    await expectError(unknown, 404, 'Unknown TechHub API endpoint');
    assert.ok(String(unknown.headers['content-type']).startsWith('application/json'));
    const wrongMethod = await h.api('DELETE', '/state');
    await expectError(wrongMethod, 405, 'Method not allowed');
    const wrongExport = await h.api('POST', '/workspace/export');
    await expectError(wrongExport, 405, 'Method not allowed');
    const wrongImport = await h.api('GET', '/workspace/import');
    await expectError(wrongImport, 405, 'Method not allowed');
    for (const response of [badState, unknown, wrongMethod]) {
      assert.equal(response.payload.error.status, response.status);
      assert.equal(typeof response.payload.error.message, 'string');
    }
    const after = await getState(h);
    assert.equal(after.datasets.length, before.datasets.length);
    assert.equal(after.stages.length, before.stages.length);
    assert.equal(after.templates.length, before.templates.length);
    assert.equal(after.tasks.length, before.tasks.length);
    assert.equal(after.saveError, null);
  });

  await check('a request body above 64 MiB returns 413 and is not applied', async () => {
    const before = await getState(h);
    const oversized = Buffer.alloc(65 * 1024 * 1024, 0x20);
    const response = await h.api('PUT', '/state', { raw: oversized });
    await expectError(response, 413, 'Request body is too large');
    const after = await getState(h);
    assert.deepEqual(
      after.datasets.map((item) => item.id),
      before.datasets.map((item) => item.id),
    );
    assert.deepEqual(
      after.stages.map((item) => item.id),
      before.stages.map((item) => item.id),
    );
  });

  await check('ctx.get("connection").requestRejection is honored when present', async () => {
    const before = await getState(h);
    h.hostState.connection = { requestRejection: () => 403 };
    const rejected = await h.api('GET', '/state');
    assert.equal(rejected.status, 403);
    assert.equal(rejected.body.length, 0, 'a rejected request gets no JSON body');
    assert.equal(rejected.headers['content-type'], undefined);
    h.hostState.connection = { requestRejection: () => undefined };
    const allowed = await h.api('GET', '/state');
    await expectStatus(allowed, 200);
    assert.equal(allowed.payload.datasets.length, before.datasets.length);
    h.hostState.connection = null;
    const normal = await h.api('GET', '/state');
    await expectStatus(normal, 200);
  });

  await check('state save errors are reported through saveError and clear on the next successful save', async () => {
    const storeFile = path.join(h.techhubDir, 'store.json');
    const saved = await saveState(h, {
      datasets: [
        { id: 'ds-save', name: 'Before Fail', format: 'jsonl', raw: '{"a":1}\n', columns: ['a'], rowCount: 1 },
      ],
      stages: [],
      templates: [],
      tasks: [],
    });
    await expectStatus(saved, 200);
    assert.equal(saved.payload.saveError, null);
    assert.ok(await pathExists(storeFile));

    // Turn store.json into a directory so the atomic rename fails while the workspace manifest write has not run yet.
    await fs.rm(storeFile, { force: true });
    await fs.mkdir(storeFile, { recursive: true });
    const logged = [];
    const originalError = console.error;
    console.error = (...args) => {
      logged.push(args.map((item) => (item instanceof Error ? item.message : String(item))).join(' '));
    };
    let failedSave;
    let failedGet;
    try {
      failedSave = await saveState(h, {
        datasets: [
          { id: 'ds-save', name: 'After Fail', format: 'jsonl', raw: '{"a":2}\n', columns: ['a'], rowCount: 1 },
        ],
        stages: [],
        templates: [],
        tasks: [],
      });
      failedGet = await h.api('GET', '/state');
    } finally {
      console.error = originalError;
    }
    await expectStatus(failedSave, 200);
    assert.equal(typeof failedSave.payload.saveError, 'string');
    assert.ok(failedSave.payload.saveError.length > 0, 'saveError should describe the failed write');
    assert.equal(failedSave.payload.datasets[0].name, 'After Fail', 'in-memory state still updates');
    assert.equal(failedGet.payload.saveError, failedSave.payload.saveError, 'GET /state exposes the last save error');
    assert.equal(failedGet.payload.datasets[0].name, 'After Fail');
    assert.ok(logged.length > 0, 'the plugin should log the save failure');

    await fs.rm(storeFile, { recursive: true, force: true });
    const recovered = await saveState(h, {
      datasets: [
        { id: 'ds-save', name: 'Recovered', format: 'jsonl', raw: '{"a":3}\n', columns: ['a'], rowCount: 1 },
      ],
      stages: [],
      templates: [],
      tasks: [],
    });
    await expectStatus(recovered, 200);
    assert.equal(recovered.payload.saveError, null);
    assert.ok(await pathExists(storeFile));
    assert.equal((await fs.stat(storeFile)).isFile(), true);
    assert.equal((await readJsonFile(storeFile)).datasets[0].name, 'Recovered');
    const manifest = await readJsonFile(path.join(customWorkspace, 'techhub-workspace.json'));
    assert.equal(manifest.datasets[0].name, 'Recovered');
    assert.equal((await getState(h)).saveError, null);
  });

  await check('settings and catalogue persist across a fresh plugin mount of the same profile', async () => {
    const wsPersist = path.join(h.root, 'ws-persist');
    await expectStatus(await h.api('PUT', '/workspace', { json: { path: wsPersist } }), 200);
    await expectStatus(await h.api('PUT', '/theme', { json: { theme: 'violet' } }), 200);
    await expectStatus(await h.api('PUT', '/language', { json: { language: 'en' } }), 200);
    const seeded = await saveState(h, {
      datasets: [
        { id: 'ds-persist', name: 'Persisted DS', format: 'jsonl', raw: '{"a":1}\n', columns: ['a'], rowCount: 1 },
      ],
      stages: [
        {
          id: 'st-persist',
          name: 'Persisted Stage',
          command: 'echo persisted',
          outputs: [{ id: 'o-out', name: 'out', type: 'file', file: 'out.txt' }],
        },
      ],
      templates: [
        {
          id: 't-persist',
          name: 'Persisted Template',
          datasetId: 'ds-persist',
          stages: [{ id: 'ts', stageId: 'st-persist' }],
        },
      ],
      tasks: [
        {
          id: 'task-persist',
          name: 'Persisted Task',
          groups: [
            {
              id: 'g-persist',
              name: 'Control',
              role: 'control',
              templateId: 't-persist',
              parameters: [],
              stageConfigs: [
                {
                  stageId: 'ts',
                  libraryStageId: 'st-persist',
                  name: 'Persisted Stage',
                  command: 'echo persisted',
                  inputs: [],
                  parameters: [],
                  outputs: [{ id: 'o-out', name: 'out', type: 'file', file: 'out.txt' }],
                },
              ],
            },
          ],
        },
      ],
    });
    await expectStatus(seeded, 200);
    assert.equal(seeded.payload.saveError, null);
    assert.ok(await pathExists(path.join(wsPersist, 'techhub-workspace.json')));
    assert.ok(await pathExists(path.join(wsPersist, 'datasets', 'Persisted_DS__ds-persist', 'dataset.json')));
    assert.ok(await pathExists(path.join(wsPersist, 'stages', 'Persisted_Stage__st-persist', 'stage.json')));
    assert.ok(await pathExists(path.join(wsPersist, 'templates', 'Persisted_Template__t-persist', 'template.json')));

    const second = await h.remount();
    const state = await getState(second);
    assert.equal(state.settings.workspace, wsPersist);
    assert.equal(state.settings.configured, wsPersist);
    assert.equal(state.settings.defaultWorkspace, h.workspace);
    assert.equal(state.settings.theme, 'violet');
    assert.equal(state.settings.language, 'en');
    assert.equal(state.saveError, null);
    assert.deepEqual(
      state.datasets.map((item) => item.id),
      ['ds-persist'],
    );
    assert.deepEqual(
      state.stages.map((item) => item.id),
      ['st-persist'],
    );
    assert.deepEqual(
      state.templates.map((item) => item.id),
      ['t-persist'],
    );
    assert.deepEqual(
      state.tasks.map((item) => item.id),
      ['task-persist'],
    );
    assert.equal(second.hostState.skills.length, 1);
    assert.equal(second.hostState.skills[0].content, '# Custom Guide\n\nBody.\n');
    const guide = await second.api('GET', '/guide');
    await expectStatus(guide, 200);
    assert.equal(guide.text, '# Custom Guide\n\nBody.\n');
  });
});

// ===========================================================================
// Runner / summary
// ===========================================================================
console.log('\n' + '='.repeat(72));
const failedChecks = [...bugOccurrences.values()].flatMap((entry) => entry.checks.map((check) => check.name));
if (bugOccurrences.size > 0) {
  console.log('\nSuspected bugs / doc mismatches (checks left failing on purpose):');
  let index = 1;
  for (const { meta, checks } of bugOccurrences.values()) {
    console.log(`\n${index}. [${meta.id}] ${meta.title}`);
    console.log(`   failing checks: ${checks.map((item) => item.name).join(' | ')}`);
    console.log(`   evidence: ${checks[0].message.split(/\r?\n/).slice(0, 6).join(' ').slice(0, 600)}`);
    console.log(`   note: ${meta.note}`);
    index += 1;
  }
}
if (untaggedFailures.length > 0) {
  console.log('\nUntagged failures (investigate as harness issues or unexpected plugin bugs):');
  for (const name of untaggedFailures) console.log(`  - ${name}`);
}
console.log(`\nSummary: ${stats.passed} passed, ${stats.failed} failed, ${stats.skipped} skipped`);
if (failedChecks.length > 0) {
  console.log(`Failing checks tagged as suspected bugs: ${failedChecks.length}`);
}

if (createdRoots.length > 0) {
  if (KEEP) {
    console.log('\nKept temp profiles (--keep):');
    for (const root of createdRoots) console.log(`  ${root}`);
  } else {
    for (const root of createdRoots) {
      await fs.rm(root, { recursive: true, force: true }).catch(() => {});
    }
    console.log(`\nCleaned up ${createdRoots.length} temp profile(s). Re-run with --keep to retain them.`);
  }
}

process.exitCode = stats.failed > 0 ? 1 : 0;
