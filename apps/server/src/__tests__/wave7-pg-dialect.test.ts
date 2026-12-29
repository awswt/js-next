/**
 * 阶段 7 双方言（PostgreSQL）实连集成测试（默认跳过；仅在提供 TEST_DATABASE_URL 时运行）。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext_p7_close_test'
 *   pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave7-pg-dialect.test.ts
 *
 * 覆盖目标（PHASE-7-TASK-LIST.md §7.5）：
 * 1) 阶段 7 全部 22 张新表在 PostgreSQL public schema 建表成功，且幂等重跑不报错；
 * 2) 4 条跨方言高风险业务链路在 PG 上真实 service 事务写入 + 读取 + 回滚/幂等：
 *    01 冷却（recordWave7CooldownOutcome → /cooldowns/clear 扣费与余额不足回滚）、
 *    59 跨服竞猜（/craft-bet/submit 覆盖写与非法答案回滚）、
 *    06 洛书阵核（首开发 17 棋子 + 100 精华，upgrade 订单 requestId 幂等）、
 *    71 俱乐部团购（领奖落库 + 重复领取不双发 + 主键唯一约束兜底）。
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

  async function pgQuery<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params: Array<string | number | boolean | null> = [],
  ): Promise<T[]> {
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      const res = await pool.query<T>(text, params);
      return res.rows;
    } finally {
      await pool.end();
    }
  }

  async function pgExec(
    text: string,
    params: Array<string | number | boolean | null> = [],
  ): Promise<number> {
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      const res = await pool.query(text, params);
      return res.rowCount ?? 0;
    } finally {
      await pool.end();
    }
  }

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
  }, 240_000);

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

  it('01 冷却在 PG 下真实写入、元宝清除扣费幂等、余额不足回滚', async () => {
    const cfgMod = await import('../services/wave7-cooldowns.js');
    const cfg = await cfgMod.loadWave7CooldownConfig(live.app.context.tables.dir);
    const now = live.app.context.now();
    // ref: wave7-cooldowns.json hooks.challenge failThreshold=3 / 主线冷却 10s（battle_cds id 21）
    let last = { triggeredSec: 0, failCount: 0 };
    for (let i = 0; i < 3; i += 1) {
      last = await live.app.context.db.withTransaction((tx) =>
        cfgMod.recordWave7CooldownOutcome(tx, playerId, 1, { kind: 'FAIL' }, cfg, now),
      );
    }
    expect(last.failCount).toBe(3);
    expect(last.triggeredSec).toBe(10);
    const cdRows = await pgQuery<{ fail_count: string | number; until_ms: string | number }>(
      "SELECT fail_count, until_ms FROM wave7_player_cooldowns WHERE player_id = $1 AND scope = 'ACCOUNT' AND cooldown_id = 1 AND sub_key = ''",
      [playerId],
    );
    expect(cdRows).toHaveLength(1);
    expect(Number(cdRows[0]!.fail_count)).toBe(3);
    expect(Number(cdRows[0]!.until_ms)).toBe(now + 10_000);

    const overview = await live.app.inject({
      method: 'GET',
      url: '/api/v1/cooldowns',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(overview.statusCode, overview.body).toBe(200);
    const list = overview.json() as { items: Array<{ cooldownId: number; inCd: boolean; remainingSec: number }> };
    expect(list.items.find((i) => i.cooldownId === 1)).toMatchObject({ inCd: true, remainingSec: 10 });

    // 剩余 10 秒 → ceil(10/60)*3 = 3 元宝
    await pgExec('UPDATE players SET gold = 25 WHERE id = $1', [playerId]);
    const clear = await live.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: { authorization: `Bearer ${token}` },
      payload: { cooldownId: 1, requestId: `pg-clear-${playerId}-1` },
    });
    expect(clear.statusCode, clear.body).toBe(200);
    const parsed = clear.json() as { cleared: boolean; goldConsume: number; idempotent: boolean };
    expect(parsed).toMatchObject({ cleared: true, goldConsume: 3, idempotent: false });
    const afterGold = await pgQuery<{ gold: string | number }>('SELECT gold FROM players WHERE id = $1', [playerId]);
    expect(Number(afterGold[0]!.gold)).toBe(22);
    const afterCd = await pgQuery<{ until_ms: string | number }>(
      "SELECT until_ms FROM wave7_player_cooldowns WHERE player_id = $1 AND cooldown_id = 1",
      [playerId],
    );
    expect(Number(afterCd[0]!.until_ms)).toBe(0);

    // 同 requestId 重放：不再扣费、不新增订单
    const replay = await live.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: { authorization: `Bearer ${token}` },
      payload: { cooldownId: 1, requestId: `pg-clear-${playerId}-1` },
    });
    expect(replay.statusCode, replay.body).toBe(200);
    expect((replay.json() as { idempotent: boolean }).idempotent).toBe(true);
    const goldReplay = await pgQuery<{ gold: string | number }>('SELECT gold FROM players WHERE id = $1', [playerId]);
    expect(Number(goldReplay[0]!.gold)).toBe(22);
    const orders1 = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM wave7_cooldown_clear_orders WHERE player_id = $1',
      [playerId],
    );
    expect(Number(orders1[0]!.c)).toBe(1);

    // 回滚路径：重新置为冷却中但元宝为 0 → 拒绝扣费事务回滚，订单与冷却状态不变
    const retriggerMs = now + 20_000;
    await pgExec("UPDATE wave7_player_cooldowns SET until_ms = $1 WHERE player_id = $2 AND cooldown_id = 1", [
      retriggerMs,
      playerId,
    ]);
    await pgExec('UPDATE players SET gold = 0 WHERE id = $1', [playerId]);
    const poor = await live.app.inject({
      method: 'POST',
      url: '/api/v1/cooldowns/clear',
      headers: { authorization: `Bearer ${token}` },
      payload: { cooldownId: 1, requestId: `pg-clear-${playerId}-poor` },
    });
    expect(poor.statusCode).not.toBe(200);
    const goldPoor = await pgQuery<{ gold: string | number }>('SELECT gold FROM players WHERE id = $1', [playerId]);
    expect(Number(goldPoor[0]!.gold)).toBe(0);
    const orders2 = await pgQuery<{ c: string | number; request_id: string }>(
      'SELECT COUNT(*) AS c, MIN(request_id) AS request_id FROM wave7_cooldown_clear_orders WHERE player_id = $1',
      [playerId],
    );
    expect(Number(orders2[0]!.c)).toBe(1);
    const cdPoor = await pgQuery<{ until_ms: string | number }>(
      "SELECT until_ms FROM wave7_player_cooldowns WHERE player_id = $1 AND cooldown_id = 1",
      [playerId],
    );
    expect(Number(cdPoor[0]!.until_ms)).toBe(retriggerMs);
  }, 120_000);

  it('06 洛书阵核首开发 17 棋子 + 100 精华幂等，upgrade 订单 requestId 唯一键幂等', async () => {
    await pgExec('UPDATE players SET copper = 500000, spirit = 5000 WHERE id = $1', [playerId]);
    const first = await live.app.inject({
      method: 'GET',
      url: '/api/v1/formation/core/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(first.statusCode, first.body).toBe(200);
    interface CorePiece { pieceUid: string; pieceId: number; level: number; placed: number }
    interface CoreState { pieces: CorePiece[]; formationSetCurrency: number; level: number; copper: number; spirit: number }
    const s1 = first.json() as CoreState;
    // ref: 任务卡 §3 首次开启：17 枚 1 级棋子（模板 1-7×2 + 8-10×1）+ 100 洛书精华
    expect(s1.pieces).toHaveLength(17);
    expect(s1.pieces.every((p) => p.level === 1 && p.placed === 0)).toBe(true);
    expect(s1.formationSetCurrency).toBe(100);
    expect(s1.level).toBe(0);
    const pieceRows = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM player_formation_core_pieces WHERE player_id = $1',
      [playerId],
    );
    expect(Number(pieceRows[0]!.c)).toBe(17);
    const stateRows = await pgQuery<{ initialized: string | number; level: string | number }>(
      'SELECT initialized, level FROM player_formation_core_state WHERE player_id = $1',
      [playerId],
    );
    expect(stateRows).toHaveLength(1);
    expect(Number(stateRows[0]!.initialized)).toBe(1);

    // 第二次 GET 不重复发放
    const second = await live.app.inject({
      method: 'GET',
      url: '/api/v1/formation/core/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(second.statusCode, second.body).toBe(200);
    const s2 = second.json() as CoreState;
    expect(s2.pieces).toHaveLength(17);
    expect(s2.formationSetCurrency).toBe(100);
    const pieceRows2 = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM player_formation_core_pieces WHERE player_id = $1',
      [playerId],
    );
    expect(Number(pieceRows2[0]!.c)).toBe(17);

    // Lv1→Lv2 扣 8000 铜钱 / 200 灵气；同 requestId 重放零扣减，新 requestId 才继续升级
    const piece = s2.pieces.find((p) => p.pieceId === 1)!;
    const up1 = await live.app.inject({
      method: 'POST',
      url: '/api/v1/formation/core/upgrade',
      headers: { authorization: `Bearer ${token}` },
      payload: { pieceUid: piece.pieceUid, requestId: `pg-core-up-${playerId}-1` },
    });
    expect(up1.statusCode, up1.body).toBe(200);
    const u1 = up1.json() as CoreState;
    expect(u1.pieces.find((p) => p.pieceUid === piece.pieceUid)?.level).toBe(2);
    expect(u1.copper).toBe(492_000);
    expect(u1.spirit).toBe(4_800);
    const orders1 = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM wave7_formation_core_orders WHERE player_id = $1',
      [playerId],
    );
    expect(Number(orders1[0]!.c)).toBe(1);

    const replay = await live.app.inject({
      method: 'POST',
      url: '/api/v1/formation/core/upgrade',
      headers: { authorization: `Bearer ${token}` },
      payload: { pieceUid: piece.pieceUid, requestId: `pg-core-up-${playerId}-1` },
    });
    expect(replay.statusCode, replay.body).toBe(200);
    const r1 = replay.json() as CoreState;
    expect(r1.pieces.find((p) => p.pieceUid === piece.pieceUid)?.level).toBe(2);
    expect(r1.copper).toBe(492_000);
    expect(r1.spirit).toBe(4_800);
    const orders2 = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM wave7_formation_core_orders WHERE player_id = $1',
      [playerId],
    );
    expect(Number(orders2[0]!.c)).toBe(1);

    const up2 = await live.app.inject({
      method: 'POST',
      url: '/api/v1/formation/core/upgrade',
      headers: { authorization: `Bearer ${token}` },
      payload: { pieceUid: piece.pieceUid, requestId: `pg-core-up-${playerId}-2` },
    });
    expect(up2.statusCode, up2.body).toBe(200);
    const u2 = up2.json() as CoreState;
    expect(u2.pieces.find((p) => p.pieceUid === piece.pieceUid)?.level).toBe(3);
    // 第二级消耗 16000 铜钱 / 400 灵气 → 累计 -24000 / -600
    expect(u2.copper).toBe(476_000);
    expect(u2.spirit).toBe(4_400);
    const orders3 = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM wave7_formation_core_orders WHERE player_id = $1',
      [playerId],
    );
    expect(Number(orders3[0]!.c)).toBe(2);
  }, 120_000);

  it('71 俱乐部团购在 PG 下领取入账、二次不双发、主键唯一约束兜底', async () => {
    // ref: 任务单 T7-E71 §4B：全服 ≥10 名 VIP 解锁共享档 template 12 → 铜钱 ×20,000
    for (let i = 0; i < 10; i += 1) {
      const other = await live.app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
      expect(other.statusCode, `造 VIP 游客失败：${other.body}`).toBe(201);
      const ob = other.json() as { playerId?: string };
      await pgExec('UPDATE players SET vip_level = 1 WHERE id = $1', [String(ob.playerId ?? '')]);
    }
    const stateRes = await live.app.inject({
      method: 'GET',
      url: '/api/v1/club-groupon/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    interface GrouponItem { templateId: number; canClaim: boolean; serverDone: boolean }
    interface GrouponState { tabs: Array<{ items: GrouponItem[] }> }
    const state = stateRes.json() as GrouponState;
    const item12 = state.tabs.flatMap((t) => t.items).find((i) => i.templateId === 12);
    expect(item12, 'state 中应含共享档 template 12').toBeTruthy();
    expect(item12).toMatchObject({ serverDone: true, canClaim: true });

    const beforeRows = await pgQuery<{ copper: string | number }>('SELECT copper FROM players WHERE id = $1', [playerId]);
    const copperBefore = Number(beforeRows[0]!.copper);
    const claim1 = await live.app.inject({
      method: 'POST',
      url: '/api/v1/club-groupon/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { templateId: 12, requestId: `pg-club-${playerId}-1` },
    });
    expect(claim1.statusCode, claim1.body).toBe(200);
    expect(claim1.json()).toMatchObject({ ok: true, templateId: 12, claimed: true, alreadyClaimed: false });
    const after1 = await pgQuery<{ copper: string | number }>('SELECT copper FROM players WHERE id = $1', [playerId]);
    expect(Number(after1[0]!.copper)).toBe(copperBefore + 20_000);

    const claim2 = await live.app.inject({
      method: 'POST',
      url: '/api/v1/club-groupon/claim',
      headers: { authorization: `Bearer ${token}` },
      payload: { templateId: 12, requestId: `pg-club-${playerId}-2` },
    });
    expect(claim2.statusCode, claim2.body).toBe(200);
    expect(claim2.json()).toMatchObject({ ok: true, alreadyClaimed: true });
    const after2 = await pgQuery<{ copper: string | number }>('SELECT copper FROM players WHERE id = $1', [playerId]);
    expect(Number(after2[0]!.copper)).toBe(copperBefore + 20_000);

    const claimRows = await pgQuery<{ c: string | number }>(
      'SELECT COUNT(*) AS c FROM wave7_club_groupon_claims WHERE player_id = $1 AND template_id = 12',
      [playerId],
    );
    expect(Number(claimRows[0]!.c)).toBe(1);

    // 数据库主键 (player_id, template_id) 兜底：绕过前置检查直接重复插入必须被唯一约束拦截
    const pool = new live.pg.Pool({ connectionString: PG_URL });
    try {
      let code = '';
      try {
        await pool.query(
          "INSERT INTO wave7_club_groupon_claims (player_id, template_id, template_scope, award_type, award_param, claimed_at) VALUES ($1, 12, 'new', 0, 0, 0)",
          [playerId],
        );
      } catch (err) {
        code = String((err as { code?: string }).code ?? '');
      }
      expect(code).toBe('23505');
    } finally {
      await pool.end();
    }
  }, 120_000);

  it('59 跨服竞猜在 PG 下真实提交、同赛季覆盖写、非法答案回滚', async () => {
    const { buildApp } = await import('../app.js');
    const FIXED_NOW = Date.UTC(2026, 7, 3, 9, 0, 0); // ref: 2026-08-03 17:00 UTC+8 第 1 轮窗口开启
    const betApp = await buildApp({
      logger: false,
      dialect: 'postgres',
      databaseUrl: PG_URL,
      jwtSecret: 'pg-integration-test-secret-0123456789',
      now: () => FIXED_NOW,
      seedGenerator: () => 424242,
      authRateLimit: false,
      gmAccount: false,
      redisUrl: null,
      tablesDir: '../../data/tables/seed',
    });
    try {
      const reg = await betApp.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
      expect(reg.statusCode, `游客注册失败：${reg.body}`).toBe(201);
      const auth = reg.json() as { token: string; playerId: string };
      await pgExec('UPDATE players SET level = 41, copper = 500000, gold = 50000 WHERE id = $1', [auth.playerId]);
      const headers = { authorization: `Bearer ${auth.token}` };
      const submit = (betChoice: string) =>
        betApp.inject({
          method: 'POST',
          url: '/api/v1/craft-bet/submit',
          headers,
          payload: { betId: 1, betChoice },
        });

      // ref: T7-D3 等级门槛 Lv.41，bet 1 答案格式 4 个不重复选手 1..40
      const ok = await submit('1,2,3,4');
      expect(ok.statusCode, ok.body).toBe(200);
      expect((ok.json() as { betChoice: string }).betChoice).toBe('1,2,3,4');
      const row1 = await pgQuery<{ bet_choice: string; is_auto: string | number }>(
        'SELECT bet_choice, is_auto FROM wave7_craft_bet_entries WHERE season_key = $1 AND bet_id = 1 AND member_id = $2',
        ['2026-08-03', auth.playerId],
      );
      expect(row1).toHaveLength(1);
      expect(row1[0]!.bet_choice).toBe('1,2,3,4');
      expect(Number(row1[0]!.is_auto)).toBe(0);

      // 同赛季同注单重复提交 = 覆盖写（唯一键 uq 不产生第二行）
      const resubmit = await submit('2,3,4,5');
      expect(resubmit.statusCode, resubmit.body).toBe(200);
      expect((resubmit.json() as { betChoice: string }).betChoice).toBe('2,3,4,5');
      const row2 = await pgQuery<{ bet_choice: string; is_auto: string | number; c: string | number }>(
        'SELECT COUNT(*) OVER() AS c, bet_choice, is_auto FROM wave7_craft_bet_entries WHERE season_key = $1 AND bet_id = 1 AND member_id = $2',
        ['2026-08-03', auth.playerId],
      );
      expect(row2).toHaveLength(1);
      expect(Number(row2[0]!.c)).toBe(1);
      expect(row2[0]!.bet_choice).toBe('2,3,4,5');
      expect(Number(row2[0]!.is_auto)).toBe(0);

      // 非法答案（超出选手池）：400 且不覆盖已提交答案（回滚）
      const bad = await submit('1,2,3,99');
      expect(bad.statusCode, bad.body).toBe(400);
      const row3 = await pgQuery<{ bet_choice: string }>(
        'SELECT bet_choice FROM wave7_craft_bet_entries WHERE season_key = $1 AND bet_id = 1 AND member_id = $2',
        ['2026-08-03', auth.playerId],
      );
      expect(row3).toHaveLength(1);
      expect(row3[0]!.bet_choice).toBe('2,3,4,5');
    } finally {
      await betApp.close();
    }
  }, 120_000);

  it('57/58 团队积分状态在 PG 下可读（200）', async () => {
    const res = await live.app.inject({
      method: 'GET',
      url: '/api/v1/teamfight/points/state',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.statusCode, res.body).toBe(200);
  });
});
