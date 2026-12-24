/**
 * PostgreSQL + Redis 实连集成测试（默认跳过；仅在提供环境变量时运行）。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext'
 *   $env:TEST_REDIS_URL    = 'redis://127.0.0.1:56379/0'   # 可选；不设则仅验证 redis: disabled 分支
 *   pnpm --filter @js/server exec vitest run src/__tests__/postgres.integration.test.ts
 *
 * 注意：方言在进程启动时由 DB_DIALECT 决定（schema.ts 的活动表绑定），因此本文件在设置环境变量后
 * 再动态 import app/db 模块，且依赖 vitest 每个测试文件独立的模块环境（默认 forks 池）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PG_URL = process.env.TEST_DATABASE_URL ?? '';
const REDIS_URL = process.env.TEST_REDIS_URL;
const enabled = PG_URL.length > 0;

interface LiveEnv {
  app: Awaited<ReturnType<typeof import('../app.js')['buildApp']>>;
  clientMod: typeof import('../db/client.js');
  pg: typeof import('pg');
}

describe.skipIf(!enabled)('PostgreSQL + Redis 实连（需要 TEST_DATABASE_URL）', () => {
  let live: LiveEnv;

  beforeAll(async () => {
    if (!PG_URL) return;
    process.env.DB_DIALECT = 'postgres';
    const clientMod = await import('../db/client.js');
    const { buildApp } = await import('../app.js');
    const pg = await import('pg');
    const app = await buildApp({
      logger: false,
      dialect: 'postgres',
      databaseUrl: PG_URL,
      jwtSecret: 'pg-integration-test-secret-0123456789',
      redisUrl: REDIS_URL ?? null,
      // 相对路径按 SERVER_ROOT（apps/server）解析，与默认值一致
      tablesDir: '../../data/tables/seed',
    });
    live = { app, clientMod, pg };
  }, 60_000);

  afterAll(async () => {
    if (live) await live.app.close();
    delete process.env.DB_DIALECT;
  });

  it('启动迁移生效：31 张业务表全部存在于 public schema，且迁移幂等', async () => {
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      const tables = await pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
      );
      const names = tables.rows.map((row) => row.table_name);
      expect(names).toEqual(
        expect.arrayContaining([
          'users',
          'players',
          'player_heroes',
          'player_inventory',
          'player_buildings',
          'player_city_events',
          'chat_messages',
          'player_maze',
          'player_yabiao',
          'arena_rankings',
          'player_campaign_star_claims',
          'player_campaign_chest_claims',
          'player_campaign_bounty_claims',
          'player_campaign_condition_results',
          // P9.7 WP16–WP18 新增 8 张表
          'event_window_overrides',
          'groupon_pools',
          'payment_order_intents',
          'player_consume_ledger',
          'player_event_tier_claims',
          'player_fund_state',
          'player_limited_shop_purchases',
          'player_recharge_ledger',
          // P10 WP25 + WP30 新增 8 张表
          'admin_audit_logs',
          'system_announcements',
          'ops_runtime_configs',
          'player_mall_purchases',
          'player_privilege_cards',
          'player_egg_state',
          'player_egg_logs',
          'player_crown_applications',
        ]),
      );
      // 截至 P10（0020）业务表合计 >= 155 张
      expect(names.length).toBeGreaterThanOrEqual(155);

      // 关键列类型：PG 侧必须是 bigint / boolean / serial，而不是 SQLite 声明
      const cols = await pool.query<{ table_name: string; column_name: string; data_type: string; is_nullable: string }>(
        "SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND (table_name, column_name) IN (('players','gold'),('players','name'),('players','level'),('users','is_guest'),('users','username'))",
      );
      const byKey = new Map(cols.rows.map((row) => [`${row.table_name}.${row.column_name}`, row]));
      expect(byKey.get('players.gold')?.data_type).toBe('bigint');
      expect(byKey.get('players.level')?.data_type).toBe('bigint');
      expect(byKey.get('players.name')?.data_type).toBe('text');
      expect(byKey.get('users.is_guest')?.data_type).toBe('boolean');
      expect(byKey.get('users.username')?.data_type).toBe('text');

      // 自增主键：serial → integer + nextval(...) 默认值；显式 id 插入（回放/导入）后由业务层维护序列
      const serialDefaults = await pool.query<{ table_name: string; column_name: string; column_default: string | null }>(
        "SELECT table_name, column_name, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('player_buildings','chat_messages') AND column_name = 'id' ORDER BY table_name",
      );
      for (const row of serialDefaults.rows) expect(row.column_default ?? '').toContain('nextval');
      expect(serialDefaults.rows.length).toBe(2);
    } finally {
      await pool.end();
    }

    // 再次迁移应无副作用（drizzle.__drizzle_migrations 记录已应用的 0000）
    const second = await live.clientMod.createDatabase({ dialect: 'postgres', url: PG_URL });
    await live.clientMod.migrateDatabase(second);
    await second.close();
  });

  it('withTransaction 在 PostgreSQL 上真实提交与回滚', async () => {
    const handle = await live.clientMod.createDatabase({ dialect: 'postgres', url: PG_URL });
    try {
      const { users } = await import('../db/schema.js');
      const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const userId = `pg_tx_${suffix}`;
      const username = `pg_tx_${suffix}`;
      const now = Date.now();
      await handle.withTransaction(async (tx) => {
        await tx.insert(users).values({ id: userId, username, passwordHash: 'x', createdAt: now, lastLoginAt: now });
      });
      const committed = await handle.withTransaction(async (tx) => {
        const rows = await tx.select().from(users);
        return rows.filter((row) => row.username === username).length;
      });
      expect(committed).toBe(1);
      const rawCommitted = await handle.client.execute({ sql: 'SELECT count(*)::int AS c FROM users WHERE username = ?', args: [username] });
      expect(Number(rawCommitted.rows[0]?.c)).toBe(1);

      const rollbackId = `pg_tx_rb_${suffix}`;
      const rollbackName = `pg_tx_rollback_${suffix}`;
      await expect(
        handle.withTransaction(async (tx) => {
          await tx.insert(users).values({ id: rollbackId, username: rollbackName, passwordHash: 'x', createdAt: now, lastLoginAt: now });
          throw new Error('intentional rollback');
        }),
      ).rejects.toThrow(/intentional rollback/);
      const after = await handle.client.execute({ sql: 'SELECT count(*)::int AS c FROM users WHERE username = ?', args: [rollbackName] });
      expect(Number(after.rows[0]?.c)).toBe(0);
      await handle.client.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [userId] });
    } finally {
      await handle.close();
    }
  });

  it('/health 报告 db=postgres、redis=up（或 disabled）', async () => {
    const health = await live.app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    const body = health.json();
    expect(body.db).toBe('postgres');
    expect(body.status).toBe('ok');
    if (REDIS_URL) expect(body.redis).toBe('up');
    else expect(body.redis).toBe('disabled');
  });

  it('游客注册 → 受保护接口读写 → 同账号再次登录（users/players 等真实落库）', async () => {
    const guest = await live.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guest.statusCode).toBe(201);
    const auth = guest.json() as { token: string; playerId: string; username?: string };
    expect(auth.token.length).toBeGreaterThan(10);
    const headers = { authorization: `Bearer ${auth.token}` };

    const state = await live.app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
    expect(state.statusCode).toBe(200);
    const playerState = state.json() as Record<string, unknown>;

    // 二次请求：会话/玩家状态从 PG 读回，内存缓存不应是唯一来源
    const again = await live.app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
    expect(again.statusCode).toBe(200);
    expect(Object.keys(again.json() as Record<string, unknown>).sort()).toEqual(Object.keys(playerState).sort());

    // 无 token 访问受保护接口应 401（错误处理链在 PG 模式下不变）
    expect((await live.app.inject({ method: 'GET', url: '/api/v1/player/state' })).statusCode).toBe(401);
  });
});
