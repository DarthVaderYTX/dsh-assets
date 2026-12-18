/**
 * AI Video Studio host half: registers `/ai-video-api` on the DSH web server
 * and owns the workspace, job queue, MiniMax adapter, and DSH LLM/credentials
 * bridges. All data lives outside the plugin directory (default
 * `$DSH_HOME/ai-video-studio`, override with `AI_VIDEO_STUDIO_HOME`).
 *
 * Authentication: the route is registered through the DSH `webServer` service
 * and therefore inherits its default required auth (unauthenticated requests
 * are rejected by the host before reaching this plugin). The plugin adds no
 * auth of its own; `connection.requestRejection` is honored only as an
 * optional legacy/test hook when a host provides it.
 */
import { createHost } from './src/host/host.js';
import { createApiHandler } from './src/host/api.js';
import { API_PREFIX } from './src/host/common.js';

export const name = 'ai-video-studio';
export const inject = ['webServer'];

export function apply(ctx) {
  const host = createHost({
    // Services are looked up lazily so the plugin still loads when optional
    // DSH services (llm, credentials, agentDefaultModel, connection) are absent.
    getService: (serviceName) => ctx.get(serviceName),
    logger: console,
  });

  // Stop in-flight job waits on unload; the jobs stay "running" on disk so the
  // next load can resume polling (or mark them interrupted for retry).
  ctx.effect(() => () => host.dispose(), 'ai-video-studio: job runtime');

  const handler = createApiHandler(host);
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler,
      }),
    `ai-video-studio: ${API_PREFIX}`,
  );

  // Recover persisted jobs once after the plugin is mounted.
  setImmediate(() => {
    host.recover().catch((error) => {
      console.warn('[ai-video-studio] job recovery failed:', error instanceof Error ? error.message : error);
    });
  });
}
