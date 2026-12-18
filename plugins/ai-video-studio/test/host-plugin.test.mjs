/** Plugin entry: DSH Host registration shape, webServer auth model, optional requestRejection hook, and effect cleanup (index.js). */
import os from 'node:os';
import path from 'node:path';
import { test, assert, F } from './host-harness.mjs';
import { apply, name, inject } from '../index.js';
import { resolveWorkspace } from '../src/host/store.js';

test('storage: workspace resolution honors AI_VIDEO_STUDIO_HOME, DSH_HOME, and the explicit option', () => {
  assert.equal(
    resolveWorkspace({ env: { AI_VIDEO_STUDIO_HOME: 'C:/custom/ws', DSH_HOME: 'D:/dsh' } }),
    path.resolve('C:/custom/ws'),
    'AI_VIDEO_STUDIO_HOME overrides DSH_HOME',
  );
  assert.equal(
    resolveWorkspace({ env: { DSH_HOME: 'D:/dsh' } }),
    path.resolve('D:/dsh', 'ai-video-studio'),
    'defaults under $DSH_HOME/ai-video-studio',
  );
  assert.equal(
    resolveWorkspace({ workspace: 'E:/explicit', env: { AI_VIDEO_STUDIO_HOME: 'C:/custom' } }),
    path.resolve('E:/explicit'),
    'an explicit workspace option wins',
  );
  assert.equal(
    resolveWorkspace({ env: { AI_VIDEO_STUDIO_HOME: '   ' } }),
    path.join(os.homedir(), '.dsh', 'ai-video-studio'),
    'falls back to ~/.dsh when no env is set',
  );
});

test('plugin: index.js apply registers /ai-video-api, honors the optional requestRejection hook, and cleans up', async () => {
  const workspace = await F.tempWorkspace();
  const previousHome = process.env.AI_VIDEO_STUDIO_HOME;
  const previousDshHome = process.env.DSH_HOME;
  process.env.AI_VIDEO_STUDIO_HOME = workspace;
  const registrations = [];
  const effects = [];
  let rejection;
  const fakeCtx = {
    get(serviceName) {
      if (serviceName === 'connection') return { requestRejection: () => rejection };
      return undefined;
    },
    effect(callback, label) {
      const dispose = callback();
      effects.push({ label, dispose });
      return dispose;
    },
    webServer: {
      register(options) {
        registrations.push(options);
        return () => {};
      },
    },
  };
  try {
    assert.equal(name, 'ai-video-studio');
    assert.ok(inject.includes('webServer'));
    apply(fakeCtx);

    assert.equal(registrations.length, 1);
    assert.equal(registrations[0].kind, 'prefix');
    assert.equal(registrations[0].path, '/ai-video-api');
    assert.equal(typeof registrations[0].handler, 'function');
    assert.equal(effects.length, 2, 'job runtime cleanup + route registration');
    assert.ok(effects.every((effect) => typeof effect.dispose === 'function'));

    const server = await F.startServer(registrations[0].handler);
    try {
      const overview = await F.request(server.baseUrl, 'GET', '/ai-video-api/overview');
      assert.equal(overview.status, 200, overview.text);
      assert.equal(overview.data.version, '1.0.0');
      assert.equal(overview.data.workspace, workspace.replace(/\\/g, '/'));
      assert.deepEqual(overview.data.projects, []);
      assert.equal(overview.data.assetCount, 0);

      // Legacy/test hook: when a host exposes connection.requestRejection, the
      // handler honors it. (DSH 0.3.0-rc.2 instead protects webServer routes
      // with its default required auth; see the next test for that shape.)
      rejection = 403;
      const blocked = await F.request(server.baseUrl, 'GET', '/ai-video-api/overview');
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.length, 0);
      rejection = undefined;

      // Optional DSH services are absent here: the engine page still loads gracefully.
      const engine = await F.request(server.baseUrl, 'GET', '/ai-video-api/engine');
      assert.equal(engine.status, 200, engine.text);
      assert.equal(engine.data.settings.engine.videoModel, 'MiniMax-H3');
      assert.deepEqual(engine.data.credential, { ref: 'MINIMAX_API_KEY', configured: false, source: 'none', writable: false, masked: '' });
      assert.deepEqual(engine.data.llm, { providers: [], models: [], defaultSelection: null, effective: null });

      // A real route that writes under the workspace (proves env override works).
      const created = await F.request(server.baseUrl, 'POST', '/ai-video-api/projects', { json: { title: '入口测试' } });
      assert.equal(created.status, 201, created.text);
      const projectId = created.data.project.id;
      assert.match(projectId, /^prj_/);
      const stored = await F.request(server.baseUrl, 'GET', `/ai-video-api/projects/${projectId}`);
      assert.equal(stored.status, 200);
      assert.equal(stored.data.project.title, '入口测试');

      // Unknown route shape still uses the unified error envelope.
      const missing = await F.request(server.baseUrl, 'GET', '/ai-video-api/nope');
      assert.equal(missing.status, 404);
      assert.equal(missing.data.error.code, 'not-found');
    } finally {
      await server.close().catch(() => {});
    }

    // Effects are disposable (plugin unload).
    for (const effect of effects) {
      if (typeof effect.dispose === 'function') effect.dispose();
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    if (previousHome === undefined) delete process.env.AI_VIDEO_STUDIO_HOME;
    else process.env.AI_VIDEO_STUDIO_HOME = previousHome;
    if (previousDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousDshHome;
    await F.removeWorkspace(workspace);
  }
});

test('plugin: without connection.requestRejection the route relies on webServer auth (DSH 0.3.0-rc.2)', async () => {
  const workspace = await F.tempWorkspace();
  const previousHome = process.env.AI_VIDEO_STUDIO_HOME;
  const previousDshHome = process.env.DSH_HOME;
  process.env.AI_VIDEO_STUDIO_HOME = workspace;
  const registrations = [];
  const effects = [];
  let connectionValue;
  const fakeCtx = {
    get(serviceName) {
      if (serviceName === 'connection') return connectionValue;
      return undefined;
    },
    effect(callback, label) {
      const dispose = callback();
      effects.push({ label, dispose });
      return dispose;
    },
    webServer: {
      register(options) {
        registrations.push(options);
        return () => {};
      },
    },
  };
  try {
    // The plugin's only explicit dependency is the web server; authentication is
    // the host's responsibility (default required auth on registered routes).
    assert.deepEqual(inject, ['webServer']);
    connectionValue = undefined; // DSH 0.3.0-rc.2 has no connection.requestRejection seam.
    apply(fakeCtx);
    assert.equal(registrations.length, 1);
    assert.equal(registrations[0].path, '/ai-video-api');
    assert.equal(effects.length, 2);

    const server = await F.startServer(registrations[0].handler);
    try {
      // No plugin-level rejection: the request reaches the route and the handler
      // does not throw when the optional hook is absent.
      const overview = await F.request(server.baseUrl, 'GET', '/ai-video-api/overview');
      assert.equal(overview.status, 200, overview.text);
      assert.equal(overview.data.version, '1.0.0');
      assert.deepEqual(overview.data.workspace, workspace.replace(/\\/g, '/'));

      // A connection object without requestRejection is equally harmless.
      connectionValue = {};
      const engine = await F.request(server.baseUrl, 'GET', '/ai-video-api/engine');
      assert.equal(engine.status, 200, engine.text);
      assert.equal(engine.data.version, '1.0.0');
      const created = await F.request(server.baseUrl, 'POST', '/ai-video-api/projects', { json: { title: '无 hook 创建' } });
      assert.equal(created.status, 201, created.text);
    } finally {
      await server.close().catch(() => {});
    }
    for (const effect of effects) {
      if (typeof effect.dispose === 'function') effect.dispose();
    }
  } finally {
    if (previousHome === undefined) delete process.env.AI_VIDEO_STUDIO_HOME;
    else process.env.AI_VIDEO_STUDIO_HOME = previousHome;
    if (previousDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = previousDshHome;
    await F.removeWorkspace(workspace);
  }
});
