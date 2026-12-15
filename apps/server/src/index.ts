/**
 * @js/server — Phase 1 最小可编译入口。
 * Phase 2 将在此接入 Fastify 5 + WebSocket + Drizzle 权威服务端核心。
 */
import Fastify from 'fastify';
import { SHARED_KERNEL_VERSION } from '@js/shared';

export function buildServer() {
  const app = Fastify({ logger: false });

  app.get('/health', async () => ({
    ok: true,
    service: '@js/server',
    sharedKernelVersion: SHARED_KERNEL_VERSION,
    phase: 1,
  }));

  return app;
}

const isDirectRun = process.argv[1]?.endsWith('index.ts') || process.argv[1]?.endsWith('index.js');

if (isDirectRun) {
  const app = buildServer();
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? '0.0.0.0';
  app
    .listen({ port, host })
    .then((address) => {
      console.log(`[js-server] listening on ${address}`);
    })
    .catch((err: unknown) => {
      console.error('[js-server] failed to start', err);
      process.exitCode = 1;
    });
}
