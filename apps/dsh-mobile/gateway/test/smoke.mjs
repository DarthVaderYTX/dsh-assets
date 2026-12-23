import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { apply } from '../index.js';

const baseTime = Date.now() - 60 * 60 * 1000;
const titles = new Map([
  ['sess-a', 'Alpha'],
  ['sess-b', 'Beta'],
  ['sess-c', 'Gamma'],
  ['sess-d', 'Delta'],
  ['sess-e', 'Echo'],
  ['sess-child', 'Child'],
]);

function event(seq, type, data, time) {
  return { seq, type, data, time: time ?? baseTime + seq * 10 };
}

function assistantEvents() {
  const events = [
    event(0, 'user/message', {
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'hello' }],
    }),
    event(1, 'turn/start', { turn: 1 }),
    event(2, 'assistant/message', {
      turn: 1,
      step: 1,
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: 'hi from mock' },
          { type: 'reasoning', text: 'think about it' },
          { type: 'tool-call', id: 'call-1', name: 'bash', arguments: '{"command":"echo hi"}' },
          {
            type: 'image',
            attachment: {
              attachmentId: 'att-img',
              mediaType: 'image/png',
              width: 10,
              height: 10,
              bytes: 3,
            },
          },
        ],
      },
    }),
    event(3, 'tool/call', {
      turn: 1,
      step: 1,
      callId: 'call-1',
      name: 'bash',
      arguments: '{"command":"echo hi"}',
    }),
    event(4, 'tool/result', {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        toolCallId: 'call-1',
        content: [{ type: 'text', text: 'hi' }],
      },
    }),
    event(5, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ];
  return events;
}

function longRunningEvents() {
  const events = [event(0, 'turn/start', { turn: 1 })];
  for (let index = 1; index <= 404; index += 1) {
    events.push(event(index, 'tool/result', {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        toolCallId: `call-${index}`,
        content: [{ type: 'text', text: `chunk ${index}` }],
      },
    }));
  }
  return events;
}

const eventsBySession = new Map([
  ['sess-a', assistantEvents()],
  ['sess-b', longRunningEvents()],
  ['sess-c', [
    event(0, 'user/message', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'ping' }] }),
    event(1, 'turn/start', { turn: 1 }),
    event(2, 'assistant/message', {
      turn: 1,
      step: 1,
      message: { role: 'assistant', content: [{ type: 'text', text: 'pong' }] },
    }),
    event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]],
  ['sess-d', [
    event(0, 'user/message', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'delta' }] }),
    event(1, 'turn/start', { turn: 1 }),
    event(2, 'assistant/message', {
      turn: 1,
      step: 1,
      message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] },
    }),
    event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]],
  ['sess-e', [
    event(0, 'user/message', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'archive me' }] }),
    event(1, 'turn/start', { turn: 1 }),
    event(2, 'assistant/message', {
      turn: 1,
      step: 1,
      message: { role: 'assistant', content: [{ type: 'text', text: 'archived' }] },
    }),
    event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]],
  ['sess-child', [
    event(0, 'user/message', { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'child' }] }),
    event(1, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
  ]],
]);

const headers = new Map();
for (const [id, title] of titles) {
  headers.set(id, {
    version: 4,
    id,
    createdAt: baseTime,
    cwd: id === 'sess-d' ? '/work/other' : '/work/one',
    isSeeded: false,
    parentSession: id === 'sess-child' ? 'sess-a' : undefined,
    origin: id === 'sess-child' ? 'subagent' : undefined,
    delegationDepth: id === 'sess-child' ? 1 : 0,
    agentPreset: 'test',
  });
}

const liveStates = new Map([
  ['sess-a', { live: true, running: false }],
  ['sess-b', { live: true, running: true }],
  ['sess-c', { live: true, running: false }],
  ['sess-d', { live: false, running: false }],
  ['sess-e', { live: false, running: false }],
  ['sess-child', { live: false, running: false }],
]);

const queues = new Map([
  ['sess-a', [{ id: 'q1', placement: 'queued', content: [{ type: 'text', text: 'later' }] }]],
]);

const archived = new Set(['sess-e']);
const calls = { prompt: null, cancel: null, rename: null, updateQueue: null };

function liveSessionFor(id) {
  if (!liveStates.get(id)?.live) return undefined;
  const events = eventsBySession.get(id) || [];
  return {
    header: headers.get(id),
    snapshotEvents: () => events,
    seq: events.length ? events[events.length - 1].seq + 1 : 0,
  };
}

const services = {
  sessionQuery: {
    async listSessions() {
      return [...headers.keys()]
        .filter((id) => id !== 'sess-e' || archived.has(id))
        .map((id) => ({ header: headers.get(id), live: liveStates.get(id).live, persisted: true }));
    },
    async readSession(id) {
      const header = headers.get(id);
      if (!header) {
        const error = new Error(`missing session ${id}`);
        error.code = 'session/not-found';
        throw error;
      }
      return { session: header, events: eventsBySession.get(id) || [] };
    },
    async readTitleSnapshots(ids) {
      return ids.map((id) => ({
        sessionId: id,
        status: 'fulfilled',
        value: {
          session: headers.get(id),
          title: {
            title: titles.get(id) || null,
            eventSeq: 1,
            updatedAt: baseTime,
            messageSeqs: [0],
            source: { kind: 'user' },
          },
        },
      }));
    },
    async readTitle(id) {
      return titles.has(id) ? { title: titles.get(id) } : undefined;
    },
  },
  sessionController: {
    async list() {
      return {
        items: [...headers.keys()].map((id) => ({
          sessionId: id,
          updatedAt: baseTime + (liveStates.get(id).live ? 5000 : 1000),
          running: liveStates.get(id).running,
          blank: false,
          parentSessionId: headers.get(id).parentSession,
          origin: headers.get(id).origin,
          cwd: headers.get(id).cwd,
          agentAvailable: liveStates.get(id).live,
        })),
      };
    },
    async prompt(request) {
      calls.prompt = request;
      return { accepted: true };
    },
    cancel(request) {
      calls.cancel = request;
      return { accepted: true };
    },
    async rename(request) {
      calls.rename = request;
      return { title: request.title, seq: 99 };
    },
    async state(request) {
      return {
        cursor: 99,
        active: liveStates.get(request.sessionId)?.live ?? false,
        running: liveStates.get(request.sessionId)?.running ?? false,
        queue: queues.get(request.sessionId) || [],
        pendingInput: [],
      };
    },
    async updateQueue(request) {
      calls.updateQueue = request;
      const items = queues.get(request.sessionId) || [];
      if (request.action.kind === 'remove') {
        queues.set(request.sessionId, items.filter((item) => item.id !== request.itemId));
      } else if (request.action.kind === 'edit') {
        const item = items.find((entry) => entry.id === request.itemId);
        if (item) item.content = request.action.content;
      } else if (request.action.kind === 'steer') {
        const item = items.find((entry) => entry.id === request.itemId);
        if (item) item.placement = 'steering';
      }
      return { accepted: true };
    },
  },
  workspaceRegistry: {
    get archivedSessionIds() {
      return archived;
    },
    list() {
      return [
        { id: 'w1', title: 'Workspace One', path: '/work/one', sessionIds: ['sess-a', 'sess-c'] },
        { id: 'w2', title: 'Workspace Two', path: '/work/two', sessionIds: ['sess-b'] },
      ];
    },
    async archiveSession(id, options = {}) {
      if (id === 'sess-b' && !options.stopActivity) {
        const error = new Error('session is active');
        error.name = 'WorkspaceActiveSessionError';
        error.code = 'workspace/session-active';
        throw error;
      }
      archived.add(id);
    },
    async unarchiveSession(id) {
      archived.delete(id);
    },
  },
  sessions: {
    get(id) {
      return liveSessionFor(id);
    },
    list() {
      return [...headers.keys()].map(liveSessionFor).filter(Boolean);
    },
  },
  speechToText: {
    snapshot() {
      return {
        providers: [
          { id: 'mock-speech', name: 'Mock Speech', location: 'host-local', languages: ['zh'], preparation: { phase: 'ready' } },
        ],
        selection: { mode: 'auto', providerId: 'mock-speech', language: 'zh' },
      };
    },
    resolve(request) {
      return {
        audio: request.audio,
        language: request.language || 'zh',
        provider: { info: { id: 'mock-speech', name: 'Mock Speech' } },
      };
    },
    async transcribe() {
      return { text: 'mock transcript', audioSeconds: 1, inferenceSeconds: 0.01 };
    },
  },
  attachments: {
    async readImage(ref) {
      return { ref, data: new Uint8Array([1, 2, 3]) };
    },
  },
};

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

async function waitForHealth(base, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${base}/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) return await response.json();
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw lastError || new Error('gateway did not become healthy');
}

async function request(base, token, method, route, body, options = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${base}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: options.signal,
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { response, text, json };
}

function buildWave(seconds = 1) {
  const dataBytes = 32000 * seconds;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(16000, 24);
  buffer.writeUInt32LE(32000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

let checks = 0;
function ok(condition, message) {
  checks += 1;
  assert.ok(condition, message);
}
function eq(actual, expected, message) {
  checks += 1;
  assert.equal(actual, expected, message);
}

async function main() {
  const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-mobile-gateway-smoke-'));
  const previousHome = process.env.DSH_HOME;
  process.env.DSH_HOME = tempHome;
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const disposers = [];
  const ctx = {
    sessionQuery: services.sessionQuery,
    logger: { info() {}, warn() {} },
    get(name) {
      return services[name];
    },
    effect(factory) {
      disposers.push(factory());
    },
  };
  let stop = null;
  try {
    apply(ctx, { host: '127.0.0.1', port, streamPollMs: 200 });
    const health = await waitForHealth(base);
    stop = disposers[0];
    eq(health.name, 'dsh-mobile-gateway', 'health name');
    eq(health.version, '0.4.9', 'health version');
    ok(health.capabilities.sessions && health.capabilities.stream && health.capabilities.send, 'health capabilities');
    eq(health.paired, false, 'health starts unpaired');
    eq(health.capabilities.speech, true, 'speech capability is exposed');

    const unauth = await request(base, null, 'GET', '/sessions');
    eq(unauth.response.status, 401, 'sessions requires bearer token');

    const pairingFile = path.join(tempHome, 'storages', 'mobile-gateway', 'pairing.json');
    const initialPairing = JSON.parse(fs.readFileSync(pairingFile, 'utf8'));
    ok(/^\d{6}$/.test(initialPairing.code), 'pairing code is six digits');

    const paired = await request(base, null, 'POST', '/pair', {
      code: initialPairing.code,
      label: 'smoke phone',
    });
    eq(paired.response.status, 200, 'correct pairing code returns 200');
    ok(typeof paired.json.token === 'string' && paired.json.token.length === 64, 'pairing token is 64 hex characters');
    const token = paired.json.token;

    const rotated = JSON.parse(fs.readFileSync(pairingFile, 'utf8'));
    ok(rotated.code !== initialPairing.code, 'pairing code rotates after success');
    const tokenFile = fs.readFileSync(path.join(tempHome, 'storages', 'mobile-gateway', 'tokens.json'), 'utf8');
    ok(!tokenFile.includes(token), 'tokens.json does not contain the plaintext token');
    ok(/lastSeenAt/.test(tokenFile), 'tokens.json keeps token metadata');

    const badAuth = await request(base, 'not-a-token', 'GET', '/sessions');
    eq(badAuth.response.status, 401, 'wrong token returns 401');

    let lastPairing = null;
    for (let index = 0; index < 5; index += 1) {
      lastPairing = await request(base, null, 'POST', '/pair', { code: '000000', label: 'bad' });
      eq(lastPairing.response.status, 401, `wrong pairing attempt ${index + 1} returns 401`);
    }
    const limited = await request(base, null, 'POST', '/pair', { code: '000000', label: 'bad' });
    eq(limited.response.status, 429, 'pairing becomes rate limited');

    const sessions = await request(base, token, 'GET', '/sessions');
    eq(sessions.response.status, 200, 'sessions returns 200');
    eq(sessions.json.sessions.length, 4, 'archived and child sessions are excluded from the list');
    ok(!sessions.json.sessions.some((session) => session.id === 'sess-child'), 'subagent session is excluded');
    const gamma = sessions.json.sessions.find((session) => session.id === 'sess-c');
    ok(gamma.live && !gamma.running, 'live and running are distinct');
    const beta = sessions.json.sessions.find((session) => session.id === 'sess-b');
    eq(beta.running, true, 'long turn fallback marks running');

    const workspaces = await request(base, token, 'GET', '/workspaces');
    eq(workspaces.response.status, 200, 'workspaces returns 200');
    eq(workspaces.json.total, 4, 'workspace snapshot total');
    eq(workspaces.json.sessions.length, 4, 'workspace snapshot sessions');
    eq(workspaces.json.workspaces[0].sessionIds.length, 2, 'first workspace has two sessions');
    eq(workspaces.json.ungroupedSessionIds[0], 'sess-d', 'cwd fallback/ungrouped session');
    ok(workspaces.json.archivedSessionIds.includes('sess-e'), 'archived session identity is exposed');
    eq(workspaces.json.archivedSessions.length, 1, 'archived session summary is exposed');

    const detailPlain = await request(base, token, 'GET', '/sessions/sess-a');
    eq(detailPlain.response.status, 200, 'session detail returns 200');
    eq(detailPlain.json.messages.length, 2, 'projected user and assistant messages');
    eq(detailPlain.json.queued[0].text, 'later', 'queued message is projected');
    const assistantPlain = detailPlain.json.messages.find((message) => message.role === 'assistant');
    ok(!('reasoning' in assistantPlain) && !('steps' in assistantPlain), 'details stay out of the default projection');
    eq(assistantPlain.images[0].attachmentId, 'att-img', 'assistant image is projected');
    eq(assistantPlain.toolCalls[0].name, 'bash', 'tool call summary is projected');

    const detailFull = await request(base, token, 'GET', '/sessions/sess-a?details=1');
    const assistantFull = detailFull.json.messages.find((message) => message.role === 'assistant');
    eq(assistantFull.reasoning, 'think about it', 'reasoning is returned with details');
    eq(assistantFull.steps[0].name, 'bash', 'step name is returned with details');
    eq(assistantFull.steps[0].status, 'done', 'step status is returned with details');
    eq(assistantFull.steps[0].result, 'hi', 'step result is returned with details');
    ok(typeof assistantFull.steps[0].ms === 'number', 'step duration is computed');

    const delta = await request(base, token, 'GET', '/sessions/sess-a/messages?since=2');
    eq(delta.json.messages.length, 1, 'since returns messages with a newer seqTo');
    eq(delta.json.messages[0].seqTo, 5, 'assistant bubble seqTo covers the turn');

    const longDetail = await request(base, token, 'GET', '/sessions/sess-b');
    eq(longDetail.json.running, true, 'detail running uses the long-turn fallback');

    const send = await request(base, token, 'POST', '/sessions/sess-a/messages', { text: 'hello from phone', mode: 'queue' });
    eq(send.response.status, 200, 'send returns 200');
    eq(send.json.accepted, true, 'send is accepted');
    eq(calls.prompt.content[0].text, 'hello from phone', 'prompt content reaches the host');
    eq(calls.prompt.mode, 'queue', 'prompt mode reaches the host');

    const cancelled = await request(base, token, 'POST', '/sessions/sess-a/cancel');
    eq(cancelled.response.status, 200, 'cancel returns 200');
    eq(calls.cancel.sessionId, 'sess-a', 'cancel reaches the host');

    const renamed = await request(base, token, 'POST', '/sessions/sess-a/rename', { title: 'Renamed' });
    eq(renamed.response.status, 200, 'rename returns 200');
    eq(renamed.json.title, 'Renamed', 'rename response includes the title');

    const queue = await request(base, token, 'GET', '/sessions/sess-a/queue');
    eq(queue.json.queued[0].id, 'q1', 'queue returns queued items');
    const queueEdit = await request(base, token, 'POST', '/sessions/sess-a/queue/q1', { action: 'edit', text: 'edited' });
    eq(queueEdit.response.status, 200, 'queue edit returns 200');
    eq(calls.updateQueue.action.kind, 'edit', 'queue edit reaches the host');
    eq(queueEdit.json.queued[0].text, 'edited', 'queue response is refreshed');

    const image = await fetch(`${base}/sessions/sess-a/images/att-img`, {
      headers: { authorization: `Bearer ${token}` },
    });
    eq(image.status, 200, 'image route returns 200');
    eq(image.headers.get('content-type'), 'image/png', 'image content type');
    eq((await image.arrayBuffer()).byteLength, 3, 'image bytes are returned');

    const wave = buildWave(1);
    const transcript = await request(base, token, 'POST', '/transcribe', {
      audioBase64: wave.toString('base64'),
    });
    eq(transcript.response.status, 200, 'transcribe returns 200');
    eq(transcript.json.text, 'mock transcript', 'transcribe returns the transcript');
    const invalidAudio = await request(base, token, 'POST', '/transcribe', { audioBase64: Buffer.from('nope').toString('base64') });
    eq(invalidAudio.response.status, 400, 'invalid audio returns 400');
    eq(invalidAudio.json.error, 'invalid-audio', 'invalid audio error code');

    const speech = await request(base, token, 'GET', '/speech');
    eq(speech.response.status, 200, 'speech catalog returns 200');
    eq(speech.json.providers[0].id, 'mock-speech', 'speech providers are listed');

    const archivedResponse = await request(base, token, 'POST', '/sessions/sess-d/archive');
    eq(archivedResponse.response.status, 200, 'archive returns 200');
    ok(archivedResponse.json.archivedSessionIds.includes('sess-d'), 'archive returns the updated set');
    const afterArchive = await request(base, token, 'GET', '/workspaces');
    eq(afterArchive.json.sessions.length, 3, 'archived session leaves the visible list');
    eq(afterArchive.json.archivedSessions.length, 2, 'archived summary list grows');
    const activeArchive = await request(base, token, 'POST', '/sessions/sess-b/archive');
    eq(activeArchive.response.status, 409, 'running session archive is rejected');
    eq(activeArchive.json.error, 'session-running', 'running archive error code');
    const unarchived = await request(base, token, 'POST', '/sessions/sess-d/unarchive');
    eq(unarchived.response.status, 200, 'unarchive returns 200');
    ok(!unarchived.json.archivedSessionIds.includes('sess-d'), 'unarchive updates the set');

    const streamAbort = new AbortController();
    const stream = await fetch(`${base}/sessions/sess-a/stream?since=5&details=1`, {
      headers: { authorization: `Bearer ${token}` },
      signal: streamAbort.signal,
    });
    eq(stream.status, 200, 'stream returns 200');
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let streamText = '';
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !streamText.includes('event: state')) {
      const { value, done } = await reader.read();
      if (done) break;
      streamText += decoder.decode(value, { stream: true });
    }
    streamAbort.abort();
    ok(streamText.includes('event: ready'), 'stream emits ready');
    ok(streamText.includes('event: messages'), 'stream emits messages');
    ok(streamText.includes('event: state'), 'stream emits state');

    const healthAfter = await request(base, null, 'GET', '/health');
    eq(healthAfter.json.paired, true, 'health reports paired after token issuance');
  } finally {
    try {
      if (stop) await stop();
    } catch {
      // Test cleanup must not hide the assertion failure.
    }
    if (previousHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousHome;
    fs.rmSync(tempHome, { recursive: true, force: true });
  }
  console.log(`dsh-mobile-gateway smoke: ${checks} checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
