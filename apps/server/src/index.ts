/**
 * 权威服务端入口：读取环境变量并监听（默认 0.0.0.0:3001）。
 */
import { buildApp } from './app.js';
import { readServerEnv } from './lib/env.js';
import { ensureDevWelcomeCdk } from './services/cdk.js';

async function main(): Promise<void> {
  const env = readServerEnv();
  const app = await buildApp({
    databaseUrl: env.databaseUrl,
    dialect: env.dbDialect,
    jwtSecret: env.jwtSecret,
    jwtTtlSec: env.jwtTtlSec,
    tablesDir: env.tablesDir,
    heartbeatIntervalMs: env.heartbeatIntervalMs,
    corsOrigin: env.corsOrigin,
    enableGm: env.enableGm,
    paymentChannelsEnabled: env.paymentChannelsEnabled,
    redisUrl: env.redisUrl,
    logDir: env.logDir,
    logLevel: env.logLevel,
  });

  await ensureDevWelcomeCdk(app.context);

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, '正在关闭权威服务端');
    void app.close().then(
      () => process.exit(0),
      (error: unknown) => {
        app.log.error({ err: error }, '关闭失败');
        process.exit(1);
      },
    );
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await app.listen({ port: env.port, host: env.host });
  } catch (error) {
    app.log.error({ err: error }, '权威服务端启动失败');
    try {
      await app.close();
    } catch {
      // 忽略二次错误
    }
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  // 配置表非法、JWT_SECRET 缺失、数据库不可用等启动失败都在这里显式退出码 1。
  console.error('[server] 启动失败:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
