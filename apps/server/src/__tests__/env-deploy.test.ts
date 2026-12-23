/**
 * P6-4 部署契约单测：ENABLE_GM 严格解析、REDIS_URL 规范化、buildApp 注入优先级与 /health 字段。
 * 不依赖外部服务（PostgreSQL / Redis 实连验证见 postgres.integration.test.ts，按环境变量启用）。
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createDatabase, UnsupportedDialectError } from '../db/client.js';
import { readServerEnv } from '../lib/env.js';
import { createOptionalRedis, normalizeRedisUrl } from '../lib/redis.js';

const BASE_ENV: NodeJS.ProcessEnv = { JWT_SECRET: 'deploy-test-secret-0123456789abcdef' };
const ENV_KEYS = ['ENABLE_GM', 'PAYMENT_CHANNELS_ENABLED', 'REDIS_URL'] as const;
const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

const tempDirs: string[] = [];

afterEach(async () => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (!dir) continue;
    // 与仓库既有 e2e 测试一致：Windows 上 libSQL 刚关闭的文件句柄可能被系统短暂占用（EBUSY/EPERM），
    // 临时目录清理尽力而为，不应让业务断言通过的用例在 afterEach 报红。
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // 交给系统临时目录清理
    }
  }
});

async function tempDbUrl(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-server-env-deploy-'));
  tempDirs.push(dir);
  return `file:${path.join(dir, 'deploy.db')}`;
}

describe('readServerEnv：ENABLE_GM 严格解析', () => {
  it('未设置时为 false（默认关闭）', () => {
    expect(readServerEnv({ ...BASE_ENV }).enableGm).toBe(false);
  });

  it.each(['false', 'FALSE', 'TRUE', 'True', '1', 'yes', 'on', ' true ', 'true ', ' true', ''])('%s → false', (raw) => {
    expect(readServerEnv({ ...BASE_ENV, ENABLE_GM: raw }).enableGm).toBe(false);
  });

  it("仅严格等于 'true' 时开启", () => {
    expect(readServerEnv({ ...BASE_ENV, ENABLE_GM: 'true' }).enableGm).toBe(true);
  });
});

describe('readServerEnv：PAYMENT_CHANNELS_ENABLED fail-closed 解析', () => {
  it('缺失或非法值默认 false', () => {
    expect(readServerEnv({ ...BASE_ENV }).paymentChannelsEnabled).toBe(false);
    for (const raw of ['false', 'FALSE', 'TRUE', 'True', 'yes', 'on', ' true ', 'true ', ' true', '']) {
      expect(readServerEnv({ ...BASE_ENV, PAYMENT_CHANNELS_ENABLED: raw }).paymentChannelsEnabled).toBe(false);
    }
  });

  it("仅 'true' / '1' 开启", () => {
    expect(readServerEnv({ ...BASE_ENV, PAYMENT_CHANNELS_ENABLED: 'true' }).paymentChannelsEnabled).toBe(true);
    expect(readServerEnv({ ...BASE_ENV, PAYMENT_CHANNELS_ENABLED: '1' }).paymentChannelsEnabled).toBe(true);
  });
});

describe('readServerEnv / normalizeRedisUrl：REDIS_URL 规范化', () => {
  it('未设置、空串、纯空白 → null', () => {
    expect(readServerEnv({ ...BASE_ENV }).redisUrl).toBeNull();
    expect(readServerEnv({ ...BASE_ENV, REDIS_URL: '' }).redisUrl).toBeNull();
    expect(readServerEnv({ ...BASE_ENV, REDIS_URL: '   \t\n ' }).redisUrl).toBeNull();
    expect(normalizeRedisUrl(undefined)).toBeNull();
    expect(normalizeRedisUrl(null)).toBeNull();
  });

  it('合法 redis:// 与 rediss:// 去空白后保留', () => {
    expect(readServerEnv({ ...BASE_ENV, REDIS_URL: '  redis://localhost:6379/0  ' }).redisUrl).toBe(
      'redis://localhost:6379/0',
    );
    expect(readServerEnv({ ...BASE_ENV, REDIS_URL: 'rediss://cache.internal:6380' }).redisUrl).toBe(
      'rediss://cache.internal:6380',
    );
  });

  it.each(['not-a-url', 'redis://', 'localhost:6379', 'http://localhost:6379', 'postgres://localhost:6379', 'file:/tmp/x'])(
    '非法值 %s 抛错',
    (raw) => {
      expect(() => readServerEnv({ ...BASE_ENV, REDIS_URL: raw })).toThrow(/REDIS_URL/);
    },
  );
});

describe('createOptionalRedis：未配置零连接；不可达时 fail-soft', () => {
  it('null / 空串返回 null', () => {
    expect(createOptionalRedis(null)).toBeNull();
    expect(createOptionalRedis(undefined)).toBeNull();
    expect(createOptionalRedis('  ')).toBeNull();
  });

  it('指向不可达端口时 connect=false、status=down，并可优雅关闭', async () => {
    const redis = createOptionalRedis('redis://127.0.0.1:1', { connectTimeoutMs: 300, pingTimeoutMs: 200, closeTimeoutMs: 300 });
    expect(redis).not.toBeNull();
    if (!redis) return;
    try {
      expect(await redis.connect()).toBe(false);
      expect(await redis.status()).toBe('down');
      expect(redis.lastError()).toBeTruthy();
      expect(redis.target).toBe('redis://127.0.0.1:1');
    } finally {
      await redis.close();
      await redis.close(); // 幂等
    }
  });
});

describe('buildApp：enableGm / redisUrl 注入与 /health', () => {
  it('缺省时 enableGm=false、gmEnabled=false、redis=disabled；/health 追加 db/redis 字段', async () => {
    delete process.env.ENABLE_GM;
    delete process.env.REDIS_URL;
    const app = await buildApp({ logger: false, databaseUrl: await tempDbUrl() });
    try {
      expect(app.context.enableGm).toBe(false);
      expect(app.context.gmEnabled).toBe(false);
      expect(app.context.redisUrl).toBeNull();
      expect(app.context.redis).toBeNull();
      const health = await app.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json()).toMatchObject({ status: 'ok', service: '@js/server', db: 'sqlite', redis: 'disabled' });
    } finally {
      await app.close();
    }
  });

  it("ENABLE_GM='true' 时开启；options.enableGm=false 可显式覆盖为关闭；gmEnabled 别名同步", async () => {
    process.env.ENABLE_GM = 'true';
    const app = await buildApp({ logger: false, databaseUrl: await tempDbUrl(), redisUrl: null });
    try {
      expect(app.context.enableGm).toBe(true);
      expect(app.context.gmEnabled).toBe(true);
    } finally {
      await app.close();
    }
    const off = await buildApp({ logger: false, databaseUrl: await tempDbUrl(), enableGm: false, redisUrl: null });
    try {
      expect(off.context.enableGm).toBe(false);
      expect(off.context.gmEnabled).toBe(false);
    } finally {
      await off.close();
    }
  });

  it('ENABLE_GM 非严格 true 时保持关闭；options.enableGm=true 可显式开启', async () => {
    process.env.ENABLE_GM = 'TRUE';
    const app = await buildApp({ logger: false, databaseUrl: await tempDbUrl(), redisUrl: null });
    try {
      expect(app.context.enableGm).toBe(false);
    } finally {
      await app.close();
    }
    delete process.env.ENABLE_GM;
    const on = await buildApp({ logger: false, databaseUrl: await tempDbUrl(), enableGm: true, redisUrl: null });
    try {
      expect(on.context.enableGm).toBe(true);
      expect(on.context.gmEnabled).toBe(true);
    } finally {
      await on.close();
    }
  });

  it('options.redisUrl=null 显式禁用（覆盖环境变量）；非法 redisUrl 构建失败并释放数据库句柄', async () => {
    process.env.REDIS_URL = 'http://should-be-overridden:6379';
    const dbUrl = await tempDbUrl();
    const app = await buildApp({ logger: false, databaseUrl: dbUrl, redisUrl: null });
    try {
      expect(app.context.redisUrl).toBeNull();
      const health = await app.inject({ method: 'GET', url: '/health' });
      expect(health.json().redis).toBe('disabled');
    } finally {
      await app.close();
    }

    // 非法 URL 直接拒绝构建（不会静默忽略）
    const dir = await mkdtemp(path.join(tmpdir(), 'js-server-env-badredis-'));
    tempDirs.push(dir);
    const badDbUrl = `file:${path.join(dir, 'bad.db')}`;
    await expect(buildApp({ logger: false, databaseUrl: badDbUrl, redisUrl: 'http://127.0.0.1:6379' })).rejects.toThrow(
      /REDIS_URL/,
    );
    // 再次打开同一个库文件应成功（说明失败路径已释放句柄）
    const reopened = await buildApp({ logger: false, databaseUrl: badDbUrl, redisUrl: null });
    await reopened.close();
  });
});

describe('createDatabase：方言入口校验', () => {
  it('未知方言抛 UnsupportedDialectError', async () => {
    await expect(createDatabase({ dialect: 'mysql', url: 'mysql://x' })).rejects.toBeInstanceOf(UnsupportedDialectError);
  });

  it('postgres 方言拒绝非 postgres(ql):// 连接串（不会回退到 sqlite）', async () => {
    await expect(createDatabase({ dialect: 'postgres', url: 'file:./data/x.db' })).rejects.toThrow(
      /postgres:\/\/ 或 postgresql:\/\//,
    );
  });
});
