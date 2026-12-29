/**
 * 阶段 7 双方言（PostgreSQL）实连集成测试（默认跳过；仅在提供 TEST_DATABASE_URL 时运行）。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext_p7_close_test'
 *   pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave7-pg-dialect.test.ts
 *
 * 覆盖目标（PHASE-7-TASK-LIST.md §7.5）：
 * 1) 阶段 7 全部 22 张新表在 PostgreSQL public schema 建表成功，且幂等重跑不报错；
 * 2) 至少 4 条业务链路在 PG 方言下真实落库/返回（01 冷却、59 武道会竞猜赛季、06 洛书阵核、71 俱乐部团购）。
 *
 * 注意：方言在进程启动时由 DB_DIALECT 决定（schema.ts 的活动表绑定），因此本文件在设置环境变量后
 * 再动态 import app/db 模块。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const PG_URL = process.env.TEST_DATABASE_URL ?? '';
const enabled = PG_URL.length > 0;

/** ref: PHASE-7-TASK-LIST.md §一 / §7.5 阶段 7 新表清单（22 张，SQLite/PG 共用 snake_case 表名） */
const WAVE7_TABLES = [
  'player_formation_core_pieces',
  'player_formation_core_state',
  'wave7_anti_addiction_daily',
  'wave7_battle_report_chat_cards',
  'wave7_club_groupon_claims',
  'wave7_cooldown_clear_orders',
  'wave7_craft_bet_entries',
  'wave7_craft_bet_matches',
  'wave7_craft_bet_season_settlements',
  'wave7_craft_bet_seasons',
  'wave7_craft_support_reward_claims',
  'wave7_draft_sessions',
  'wave7_formation_core_orders',
  'wave7_idle_meditation',
  'wave7_player_cooldowns',
  'wave7_shop_purchase_orders',
  'wave7_teamfight_member_points',
  'wave7_teamfight_point_logs',
  'wave7_teamfight_point_settlements',
  'wave7_wood_war_daily_best',
  'wave7_wood_war_profiles',
  'wave7_wood_war_settlements',
] as const;

interface LiveEnv {
  app: Awaited<ReturnType<typeof import('../app.js')['buildApp']>>;
  pg: typeof import('pg');
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const part = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe.skipIf(!enabled)('阶段 7 PostgreSQL 双方言实连（需要 TEST_DATABASE_URL）', () => {
  const previousDialect = process.env.DB_DIALECT;
  let live: LiveEnv;
  let token = '';
  let playerId = '';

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
      redisUrl: null,
      tablesDir: '../../data/tables/seed',
    });
    live = { app, pg };

    // 逐模块执行阶段 7 DDL 两次：验证 PG 方言建表成功且幂等。
    const handle = await clientMod.createDatabase({ dialect: 'postgres', url: PG_URL });
    try {
      const ensures: Array<(h: typeof handle) => Promise<void>> = [
        (await import('../db/wave7-cooldown.schema.js')).ensureWave7CooldownSchema,
        (await import('../db/wave7-wood-war.schema.js')).ensureWave7WoodWarSchema,
        (await import('../db/wave7-idle-meditation.schema.js')).ensureWave7IdleMeditationSchema,
        (await import('../db/wave7-formation-core.schema.js')).ensureWave7FormationCoreSchema,
        (await import('../db/wave7-report-card.schema.js')).ensureWave7ReportCardSchema,
        (await import('../db/wave7-compete-points-shop.schema.js')).ensureWave7CompetePointsShopSchema,
        (await import('../db/wave7-draft-duel.schema.js')).ensureWave7DraftDuelSchema,
        (await import('../db/wave7-craft-bet.schema.js')).ensureWave7CraftBetSchema,
        (await import('../db/wave7-club-groupon.schema.js')).ensureWave7ClubGrouponSchema,
        (await import('../db/wave7-anti-addiction.schema.js')).ensureWave7AntiAddictionSchema,
      ];
      for (const ensure of ensures) await ensure(handle);
      for (const ensure of ensures) await ensure(handle);
    } finally {
      if (typeof handle.close === 'function') await handle.close();
    }

    const guest = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guest.statusCode, `游客注册失败：${guest.body}`).toBe(201);
    const body = guest.json() as { token?: string; playerId?: string };
    token = body.token ?? '';
    expect(token.length).toBeGreaterThan(0);
    const claims = decodeJwtPayload(token);
    playerId = String(body.playerId ?? claims.playerId ?? '');
    expect(playerId.length).toBeGreaterThan(0);

    // ref: T7-E71 俱乐部团购要求玩家 Lv.20 解锁；将本次游客提升至 Lv.25 以覆盖真实 PG 读取链路。
    const seedPool = new pg.Pool({ connectionString: PG_URL });
    try {
      await seedPool.query('UPDATE players SET level = 25 WHERE id = $1', [playerId]);
    } finally {
      await seedPool.end();
    }
  }, 60_000);

  afterAll(async () => {
    if (live) await live.app.close();
    if (previousDialect === undefined) delete process.env.DB_DIALECT;
    else process.env.DB_DIALECT = previousDialect;
  });

  it('阶段 7 全部 22 张新表在 PostgreSQL public schema 存在', async () => {
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      const res = await pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
      );
      const names = new Set(res.rows.map((r) => r.table_name));
      for (const table of WAVE7_TABLES) {
        expect(names.has(table), `缺少阶段 7 表 ${table}`).toBe(true);
      }
    } finally {
      await pool.end();
    }
  });

  it('01 冷却总览在 PG 下可读（200）', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/cooldowns',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('06 洛书阵核首次读取在 PG 下落库初始化行', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/formation/core/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      const rows = await pool.query(
        'SELECT player_id FROM player_formation_core_state WHERE player_id = $1',
        [playerId],
      );
      expect(rows.rowCount).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('71 俱乐部团购状态在 PG 下可读（200）', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/club-groupon/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('57/58 团队积分状态在 PG 下可读（200）', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/teamfight/points/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  it('59 武道会竞猜状态在 PG 下可读（200）', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/craft-bet/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});


