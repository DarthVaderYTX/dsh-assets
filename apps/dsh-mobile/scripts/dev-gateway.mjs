#!/usr/bin/env node
/**
 * Development gateway for the DSH mobile app.
 *
 * It mounts the real dsh-mobile-gateway plugin against an in-memory Host mock
 * so the app can be exercised without touching the user's real DSH profile.
 * Never use this as a production gateway.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';

import { apply } from '../gateway/index.js';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(scriptDir, '..');

function help() {
  console.log(`Usage: node scripts/dev-gateway.mjs [--port <n>] [--host <addr>]

Starts the mock Host + real gateway for app development. It prints the current
pairing code. State is written under apps/dsh-mobile/.dev/home.
`);
}

function parseArguments(argv) {
  const options = { port: 41999, host: '127.0.0.1', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') options.help = true;
    else if (argument === '--port') options.port = Number(argv[++index]);
    else if (argument.startsWith('--port=')) options.port = Number(argument.slice('--port='.length));
    else if (argument === '--host') options.host = argv[++index];
    else if (argument.startsWith('--host=')) options.host = argument.slice('--host='.length);
    else throw new Error(`Unknown argument: ${argument}`);
  }
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error('--port must be an integer between 1 and 65535');
  }
  return options;
}

const DEFAULT_TITLE = '未命名会话';
const baseTime = Date.now() - 4 * 60 * 60 * 1000;

function event(seq, type, data, offsetMs = 0) {
  return { seq, type, data, time: baseTime + seq * 1000 + offsetMs };
}

function textBlocks(text) {
  return [{ type: 'text', text }];
}

const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  }
  CRC_TABLE[index] = value >>> 0;
}

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function buildDemoPng(width, height) {
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);
  const setPixel = (x, y, r, g, b) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const offset = y * stride + 1 + x * 3;
    raw[offset] = r;
    raw[offset + 1] = g;
    raw[offset + 2] = b;
  };
  const roundRect = (x0, y0, x1, y1, radius, r, g, b) => {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const cornerX = x < x0 + radius ? x0 + radius : (x > x1 - radius ? x1 - radius : x);
        const cornerY = y < y0 + radius ? y0 + radius : (y > y1 - radius ? y1 - radius : y);
        const dx = x - cornerX;
        const dy = y - cornerY;
        if (dx * dx + dy * dy <= radius * radius) setPixel(x, y, r, g, b);
      }
    }
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const t = ((x / width) + (y / height)) / 2;
      setPixel(
        x,
        y,
        Math.round(30 + (124 - 30) * t),
        Math.round(64 + (58 - 64) * t),
        Math.round(175 + (237 - 175) * t),
      );
    }
  }
  roundRect(62, 62, 418, 238, 28, 255, 255, 255);
  roundRect(100, 96, 246, 168, 12, 30, 58, 138);
  roundRect(110, 106, 236, 158, 8, 219, 234, 254);
  roundRect(160, 168, 186, 190, 4, 30, 58, 138);
  roundRect(134, 190, 212, 199, 4, 30, 58, 138);
  roundRect(282, 88, 348, 214, 18, 30, 58, 138);
  roundRect(292, 102, 338, 188, 8, 219, 234, 254);
  roundRect(306, 198, 324, 204, 3, 147, 197, 253);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const demoPng = buildDemoPng(480, 300);
const demoImage = {
  attachmentId: 'att-demo-1',
  mediaType: 'image/png',
  width: 480,
  height: 300,
  bytes: demoPng.length,
};

const sessions = [
  {
    id: 'sess-demo-1',
    title: '检查手机连接状态',
    cwd: '/work/coderepo',
    live: true,
    running: false,
    events: [
      event(0, 'user/message', {
        role: 'user',
        source: { kind: 'user' },
        content: textBlocks('帮我检查一下手机连接状态。'),
      }),
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'assistant/message', {
        turn: 1,
        step: 1,
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '我先看一下当前连接的设备。' },
            { type: 'reasoning', text: '先确认 adb 能识别到设备，再读型号与授权状态。' },
            { type: 'tool-call', id: 'call-demo-1', name: 'bash', arguments: '{"command":"adb devices -l"}' },
          ],
        },
      }),
      event(3, 'tool/call', {
        turn: 1,
        step: 1,
        callId: 'call-demo-1',
        name: 'bash',
        arguments: '{"command":"adb devices -l"}',
      }),
      event(4, 'tool/result', {
        turn: 1,
        step: 1,
        message: {
          role: 'tool',
          toolCallId: 'call-demo-1',
          content: textBlocks('List of devices attached\n33b790ad               device product:lmi model:Redmi_K30_Pro device:lmi'),
        },
      }),
      event(5, 'assistant/message', {
        turn: 1,
        step: 2,
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '已发现 **Redmi K30 Pro**（`33b790ad`），USB 调试已授权。\n\n- 连接方式：USB\n- 状态：device\n- 系统：Android 13' },
            { type: 'image', attachment: demoImage },
          ],
        },
      }),
      event(6, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ],
  },
  {
    id: 'sess-demo-2',
    title: '修复卡片分组样式',
    cwd: '/work/coderepo',
    live: true,
    running: true,
    queued: [{ id: 'q-demo-1', placement: 'queued', content: textBlocks('顺便看下内存占用') }],
    events: [
      event(0, 'user/message', {
        role: 'user',
        source: { kind: 'user' },
        content: textBlocks('工作区分组卡片看起来太挤了，帮我调整一下。'),
      }),
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'assistant/message', {
        turn: 1,
        step: 1,
        message: {
          role: 'assistant',
          content: [
            { type: 'text', text: '正在检查当前卡片间距和标题行……' },
            { type: 'reasoning', text: '先看卡片 padding 与标题行的间距，再决定是否压缩。' },
            { type: 'tool-call', id: 'call-demo-2', name: 'bash', arguments: '{"command":"grep -R \"groupTitle\" -n app/src/main/res/layout"}' },
          ],
        },
      }),
    ],
  },
  {
    id: 'sess-demo-3',
    title: '长按语音面板',
    cwd: '/work/design',
    live: true,
    running: false,
    events: [
      event(0, 'user/message', {
        role: 'user',
        source: { kind: 'user' },
        content: textBlocks('把长按语音面板做成胶囊卡片。'),
      }),
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'assistant/message', {
        turn: 1,
        step: 1,
        message: {
          role: 'assistant',
          content: [{
            type: 'text',
            text: '已做好：\n\n1. 圆角 22dp 的胶囊面板\n2. 麦克风光圈呼吸动画\n3. 5 根实时音量柱\n4. 上滑 72dp 切换为红色“松手取消”\n\n> 长按输入框即可体验。',
          }],
        },
      }),
      event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ],
  },
  {
    id: 'sess-demo-4',
    title: '生成发布说明',
    cwd: '/work/misc',
    live: false,
    running: false,
    events: [
      event(0, 'user/message', {
        role: 'user',
        source: { kind: 'user' },
        content: textBlocks('按 0.3.54 的变更生成发布说明。'),
      }),
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'assistant/message', {
        turn: 1,
        step: 1,
        message: {
          role: 'assistant',
          content: [{
            type: 'text',
            text: '## DSH 随身 0.3.54\n\n- 新增长按输入框语音输入\n- 思考与工具步骤折叠\n- 离线缓存与缓存时间提示\n- 队列消息编辑、插队与删除\n- 错误文案统一映射',
          }],
        },
      }),
      event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ],
  },
  {
    id: 'sess-demo-5',
    title: '旧版聊天记录',
    cwd: '/work/misc',
    live: false,
    running: false,
    events: [
      event(0, 'user/message', {
        role: 'user',
        source: { kind: 'user' },
        content: textBlocks('这是已归档的示例会话。'),
      }),
      event(1, 'turn/start', { turn: 1 }),
      event(2, 'assistant/message', {
        turn: 1,
        step: 1,
        message: {
          role: 'assistant',
          content: textBlocks('可以在左侧抽屉的“已归档”里找到我。'),
        },
      }),
      event(3, 'turn/end', { turn: 1, reason: { kind: 'completed' } }),
    ],
  },
];

const titles = new Map(sessions.map((session) => [session.id, session.title]));
const running = new Set(sessions.filter((session) => session.running).map((session) => session.id));
const queues = new Map(sessions.map((session) => [session.id, session.queued ? [...session.queued] : []]));
const liveIds = new Set(sessions.filter((session) => session.live).map((session) => session.id));
const archived = new Set(['sess-demo-5']);
const sourceKind = { kind: 'user' };
const header = (session) => ({
  version: 4,
  id: session.id,
  createdAt: baseTime,
  cwd: session.cwd,
  isSeeded: false,
  delegationDepth: 0,
  agentPreset: 'standard',
});
const headers = new Map(sessions.map((session) => [session.id, header(session)]));

function nextSeq(session) {
  const events = session.events;
  return events.length ? events[events.length - 1].seq + 1 : 0;
}

function append(session, type, data) {
  const seq = nextSeq(session);
  session.events.push({ seq, type, data, time: Date.now() });
  return seq;
}

function queueText(item) {
  const content = Array.isArray(item.content) ? item.content : [];
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

function startTurn(session, text) {
  if (!session) return;
  append(session, 'user/message', {
    role: 'user',
    source: sourceKind,
    content: textBlocks(text),
  });
  append(session, 'turn/start', { turn: 1 });
  running.add(session.id);
  const delay = 1600;
  setTimeout(() => {
    if (!running.has(session.id)) return;
    append(session, 'assistant/message', {
      turn: 1,
      step: 1,
      message: {
        role: 'assistant',
        content: textBlocks(`已收到你的消息：${text.slice(0, 200)}`),
      },
    });
    append(session, 'turn/end', { turn: 1, reason: { kind: 'completed' } });
    running.delete(session.id);
    const queue = queues.get(session.id) || [];
    const next = queue.shift();
    if (next) startTurn(session, queueText(next));
  }, delay);
}

function sessionById(id) {
  return sessions.find((session) => session.id === id);
}

const services = {
  sessionQuery: {
    async listSessions() {
      return sessions.map((session) => ({
        header: headers.get(session.id),
        live: liveIds.has(session.id),
        persisted: true,
      }));
    },
    async readSession(id) {
      const session = sessionById(id);
      if (!session) {
        const error = new Error(`missing session ${id}`);
        error.code = 'session/not-found';
        throw error;
      }
      return { session: headers.get(session.id), events: session.events };
    },
    async readTitleSnapshots(ids) {
      return ids.map((id) => {
        const session = sessionById(id);
        if (!session) {
          return { sessionId: id, status: 'rejected', reason: new Error('not found') };
        }
        return {
          sessionId: id,
          status: 'fulfilled',
          value: {
            session: headers.get(id),
            title: {
              title: titles.get(id) || DEFAULT_TITLE,
              eventSeq: 0,
              updatedAt: baseTime,
              messageSeqs: [0],
              source: { kind: 'user' },
            },
          },
        };
      });
    },
  },
  sessionController: {
    async list() {
      return {
        items: sessions.map((session) => ({
          sessionId: session.id,
          updatedAt: session.events.length
            ? session.events[session.events.length - 1].time
            : baseTime,
          running: running.has(session.id),
          blank: session.events.length === 0,
          cwd: session.cwd,
          agentAvailable: liveIds.has(session.id),
        })),
      };
    },
    async state(request) {
      return {
        cursor: nextSeq(sessionById(request.sessionId) || { events: [] }),
        active: liveIds.has(request.sessionId),
        running: running.has(request.sessionId),
        queue: queues.get(request.sessionId) || [],
        pendingInput: [],
      };
    },
    async prompt(request) {
      const session = sessionById(request.sessionId);
      if (!session) {
        const error = new Error('session not found');
        error.code = 'session/not-found';
        throw error;
      }
      const text = (request.content || [])
        .filter((part) => part && part.type === 'text')
        .map((part) => part.text || '')
        .join('');
      if (running.has(session.id) || request.mode === 'queue') {
        const item = {
          id: randomUUID(),
          placement: request.mode === 'steer' ? 'steering' : 'queued',
          content: textBlocks(text),
        };
        const queue = queues.get(session.id) || [];
        if (request.mode === 'steer') queue.unshift(item);
        else queue.push(item);
        queues.set(session.id, queue);
        return { accepted: true };
      }
      startTurn(session, text);
      return { accepted: true };
    },
    cancel(request) {
      const session = sessionById(request.sessionId);
      if (session && running.has(session.id)) {
        append(session, 'turn/end', { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } });
      }
      running.delete(request.sessionId);
      return { accepted: true };
    },
    async rename(request) {
      const title = typeof request.title === 'string' ? request.title : DEFAULT_TITLE;
      titles.set(request.sessionId, title);
      const session = sessionById(request.sessionId);
      if (session) session.title = title;
      return { title, seq: 1 };
    },
    async updateQueue(request) {
      const queue = queues.get(request.sessionId) || [];
      if (request.action.kind === 'remove') {
        queues.set(request.sessionId, queue.filter((item) => item.id !== request.itemId));
      } else if (request.action.kind === 'edit') {
        const item = queue.find((entry) => entry.id === request.itemId);
        if (item) item.content = request.action.content;
      } else if (request.action.kind === 'steer') {
        const item = queue.find((entry) => entry.id === request.itemId);
        if (item) {
          queues.set(request.sessionId, queue.filter((entry) => entry.id !== request.itemId));
          const session = sessionById(request.sessionId);
          if (session) {
            append(session, 'user/message', {
              role: 'user',
              source: sourceKind,
              content: item.content,
            });
          }
        }
      }
      return { accepted: true };
    },
  },
  workspaceRegistry: {
    get archivedSessionIds() {
      return [...archived];
    },
    list() {
      return [
        { id: 'workspace-code', title: 'CodeRepo', path: '/work/coderepo', sessionIds: ['sess-demo-1', 'sess-demo-2'] },
        { id: 'workspace-design', title: '设计草稿', path: '/work/design', sessionIds: ['sess-demo-3'] },
      ];
    },
    async archiveSession(id, options = {}) {
      if (running.has(id) && !options.stopActivity) {
        const error = new Error('session is active');
        error.name = 'WorkspaceActiveSessionError';
        error.code = 'workspace/session-active';
        throw error;
      }
      archived.add(id);
      running.delete(id);
    },
    async unarchiveSession(id) {
      archived.delete(id);
    },
  },
  sessions: {
    get(id) {
      if (!liveIds.has(id)) return undefined;
      const session = sessionById(id);
      if (!session) return undefined;
      return {
        header: headers.get(id),
        snapshotEvents: () => session.events,
        seq: nextSeq(session),
      };
    },
    list() {
      return [...liveIds].map((id) => services.sessions.get(id)).filter(Boolean);
    },
  },
  attachments: {
    async readImage(ref) {
      return { ref, data: new Uint8Array(demoPng) };
    },
  },
  speechToText: {
    snapshot() {
      return {
        providers: [{ id: 'mock-speech', name: 'Mock Speech', location: 'host-local', languages: ['zh'], preparation: { phase: 'ready' } }],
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
      return { text: '（模拟转写）已收到语音', audioSeconds: 1, inferenceSeconds: 0.01 };
    },
  },
};

function readPairingCode(stateDirectory) {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(stateDirectory, 'pairing.json'), 'utf8'));
    return value && typeof value.code === 'string' ? value.code : null;
  } catch {
    return null;
  }
}

async function main() {
  let options;
  try {
    options = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(String(error.message || error));
    process.exitCode = 2;
    return;
  }
  if (options.help) {
    help();
    return;
  }
  const dshHome = path.resolve(appDir, '.dev', 'home');
  process.env.DSH_HOME = dshHome;
  const disposers = [];
  const ctx = {
    sessionQuery: services.sessionQuery,
    logger: { info(message) { console.log(message); }, warn(message) { console.warn(message); } },
    get(name) {
      return services[name];
    },
    effect(factory) {
      disposers.push(factory());
    },
  };
  apply(ctx, { host: options.host, port: options.port, streamPollMs: 500 });
  const stateDirectory = path.join(dshHome, 'storages', 'mobile-gateway');
  let code = null;
  for (let attempt = 0; attempt < 50 && !code; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    code = readPairingCode(stateDirectory);
  }
  console.log(`Dev gateway listening on http://${options.host}:${options.port}`);
  console.log(`DSH_HOME: ${dshHome}`);
  console.log(code ? `Pairing code: ${code}` : 'Pairing code not written yet; run tools/pair-info.mjs with the same DSH_HOME.');
  console.log('Stop with Ctrl+C.');
  const stop = async () => {
    for (const dispose of disposers) {
      try {
        await dispose();
      } catch {
        // Development cleanup only.
      }
    }
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
