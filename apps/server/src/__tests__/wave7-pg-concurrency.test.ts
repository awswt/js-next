/**
 * 阶段 7 PostgreSQL 真实并发回归（默认跳过；仅在提供 TEST_DATABASE_URL 时运行）。
 *
 * 用途（回应复审 P2）：SQLite 的 withTransaction 在同一条写队列上串行化，同进程 Promise.all 无法让事务交错，
 * 因此 wave7-wood-war / wave7-draft-duel 等用例只能验证业务正确性；行锁/唯一索引的真实并发语义在本文件借
 * PostgreSQL 连接池（每请求独立连接）验证。
 *
 * 运行方式（仓库根）：
 *   $env:TEST_DATABASE_URL = 'postgresql://jsnext:<password>@127.0.0.1:55432/jsnext_p7_close_test'
 *   pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave7-pg-concurrency.test.ts
 *
 * 覆盖：
 * 1) 木人桩里程碑领取并发：两请求同时进入，仅一次发经验，玩家经验按 applyPlayerExpGain 结算一次；
 * 2) 夺帅邀请并发：同 requestId 两次并发仅落一条会话且返回同一 duelId；两邀请者并发邀请同一目标仅一场开放会话。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  DraftInviteResponseSchema,
  WoodWarClaimResponseSchema,
  applyPlayerExpGain,
} from '@js/shared';

const PG_URL = process.env.TEST_DATABASE_URL ?? '';
const enabled = PG_URL.length > 0;

describe.skipIf(!enabled)('阶段 7 PostgreSQL 真并发（需要 TEST_DATABASE_URL）', () => {
  const previousDialect = process.env.DB_DIALECT;
  let app: Awaited<ReturnType<typeof import('../app.js')['buildApp']>>;

  async function sql(text: string, args: unknown[] = []): Promise<void> {
    await app.context.db.client.execute({ sql: text, args: args as Array<string | number | null> });
  }

  async function queryRows<T = Record<string, unknown>>(text: string, args: unknown[] = []): Promise<T[]> {
    const rs = await app.context.db.client.execute({ sql: text, args: args as Array<string | number | null> });
    return rs.rows as T[];
  }

  async function registerGuest(): Promise<{ playerId: string; token: string }> {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(res.statusCode, `游客注册失败：${res.body}`).toBe(201);
    const auth = AuthResponseSchema.parse(res.json());
    return { playerId: auth.playerId, token: auth.token };
  }

  beforeAll(async () => {
    if (!PG_URL) return;
    process.env.DB_DIALECT = 'postgres';
    const clientMod = await import('../db/client.js');
    const { buildApp } = await import('../app.js');
    app = await buildApp({
      logger: false,
      dialect: 'postgres',
      databaseUrl: PG_URL,
      jwtSecret: 'pg-integration-test-secret-0123456789',
      redisUrl: null,
      tablesDir: '../../data/tables/seed',
    });
    // 阶段 7 表结构（幂等）：与 wave7-pg-dialect.test.ts 同一清单。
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
    } finally {
      if (typeof handle.close === 'function') await handle.close();
    }
  }, 180_000);

  afterAll(async () => {
    if (app) await app.close();
    if (previousDialect === undefined) delete process.env.DB_DIALECT;
    else process.env.DB_DIALECT = previousDialect;
  });

  it('木人桩里程碑领取：两并发请求只发一次经验（PG 连接池真实交错）', async () => {
    const { playerId, token } = await registerGuest();
    const headers = { authorization: `Bearer ${token}` };
    // ref: wave7-wood-war.test.ts deployHeroes / setPlayerLevel（9 名高等级武将 + 30 级解锁）
    const now = Date.now();
    const templates = [
      'hero_gen_67', 'hero_gen_68', 'hero_gen_69', 'hero_gen_101', 'hero_gen_96',
      'hero_gen_102', 'hero_gen_95', 'hero_gen_76', 'hero_gen_77',
    ];
    await sql('UPDATE players SET level = 30 WHERE id = ?', [playerId]);
    await sql('DELETE FROM player_heroes WHERE player_id = ?', [playerId]);
    await sql('DELETE FROM player_formations WHERE player_id = ?', [playerId]);
    for (const templateId of templates) {
      const id = `hero-pg-${playerId}-${templateId}`;
      await sql(
        'INSERT INTO player_heroes (id, player_id, template_id, level, star, exp, is_main_hero, equipment_json, amulet_id, created_at, updated_at) VALUES (?, ?, ?, 300, 6, 0, false, ?, NULL, ?, ?)',
        [id, playerId, templateId, '{}', now, now],
      );
    }
    await sql(
      'INSERT INTO player_formations (player_id, slot0, slot1, slot2, slot3, slot4, slot5, slot6, slot7, slot8, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [playerId, ...templates.map((t) => `hero-pg-${playerId}-${t}`), now],
    );

    const challenge = await app.inject({
      method: 'POST',
      url: '/api/v1/wood-war/challenge',
      headers,
      payload: { requestId: `pg-challenge-${playerId}` },
    });
    expect(challenge.statusCode, challenge.body).toBe(200);

    const before = await queryRows<{ level: number; exp: number }>('SELECT level, exp FROM players WHERE id = ?', [playerId]);
    const levelBefore = Number(before[0]!.level);
    const expBefore = Number(before[0]!.exp);

    const fire = (tag: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/wood-war/claim',
        headers,
        payload: { requestId: `pg-claim-${tag}-${playerId}` },
      });
    const [r1, r2] = await Promise.all([fire('a'), fire('b')]);
    expect([r1.statusCode, r2.statusCode], `${r1.body} | ${r2.body}`).toEqual([200, 200]);
    const v1 = WoodWarClaimResponseSchema.parse(r1.json());
    const v2 = WoodWarClaimResponseSchema.parse(r2.json());
    const claimedFlags = [v1.claimed, v2.claimed];
    expect(claimedFlags.filter(Boolean)).toHaveLength(1);
    const granted = v1.expGranted + v2.expGranted;
    expect(granted).toBeGreaterThan(0);

    const after = await queryRows<{ level: number; exp: number }>('SELECT level, exp FROM players WHERE id = ?', [playerId]);
    // ref: 木人桩首层 8000 + 已达成波次档位之和经 Character.addExp 同构结算（applyPlayerExpGain）
    const expected = applyPlayerExpGain(levelBefore, expBefore, granted);
    expect(Number(after[0]!.level)).toBe(expected.level);
    expect(Number(after[0]!.exp)).toBe(expected.exp);

    const profile = await queryRows<{ claimed_tier_keys_json: string; claimed_wave_keys_json: string }>(
      'SELECT claimed_tier_keys_json, claimed_wave_keys_json FROM wave7_wood_war_profiles WHERE player_id = ?',
      [playerId],
    );
    expect(profile).toHaveLength(1);
    const tierKeys = JSON.parse(profile[0]!.claimed_tier_keys_json) as string[];
    expect(new Set(tierKeys).size).toBe(tierKeys.length);
    expect(tierKeys).toContain('L1');
  }, 180_000);

  it('夺帅邀请：同 requestId 两并发仅落一条会话且两次返回同一 duelId', async () => {
    const a = await registerGuest();
    const b = await registerGuest();
    await sql('UPDATE players SET level = 25, name = ? WHERE id = ?', [`pg夺帅甲${Date.now()}`, a.playerId]);
    await sql('UPDATE players SET level = 25, name = ? WHERE id = ?', [`pg夺帅乙${Date.now()}`, b.playerId]);
    const requestId = 'pg-draft-same-req-concurrent-1';
    const fire = () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/draft-duels/invite',
        headers: { authorization: `Bearer ${a.token}` },
        payload: { requestId, targetPlayerId: b.playerId },
      });
    const [r1, r2] = await Promise.all([fire(), fire()]);
    expect([r1.statusCode, r2.statusCode], `${r1.body} | ${r2.body}`).toEqual([200, 200]);
    const v1 = DraftInviteResponseSchema.parse(r1.json());
    const v2 = DraftInviteResponseSchema.parse(r2.json());
    // ref: 任务书 T7-D1 result=1 邀请成功
    expect([v1.result, v2.result]).toEqual([1, 1]);
    expect(v1.duelId).toBeTruthy();
    expect(v2.duelId).toBe(v1.duelId);
    // ref: wave7-draft-duel.schema.ts 唯一索引 uq_w7_draft_host_req(host_id, request_id)
    const cnt = await queryRows<{ c: string }>(
      'SELECT COUNT(*) AS c FROM wave7_draft_sessions WHERE host_id = ? AND request_id = ?',
      [a.playerId, requestId],
    );
    expect(Number(cnt[0]!.c)).toBe(1);
  }, 180_000);

  it('夺帅邀请：两邀请者并发邀请同一目标仅一场开放会话，另一请求返回对方正忙', async () => {
    const x = await registerGuest();
    const y = await registerGuest();
    const target = await registerGuest();
    const stamp = Date.now();
    for (const [p, tag] of [[x, '争甲'], [y, '争乙'], [target, '目标']] as const) {
      await sql('UPDATE players SET level = 25, name = ? WHERE id = ?', [`pg夺帅${tag}${stamp}`, p.playerId]);
    }
    const fire = (inviter: { token: string }, suffix: string) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/draft-duels/invite',
        headers: { authorization: `Bearer ${inviter.token}` },
        payload: { requestId: `pg-draft-race-${suffix}-${stamp}`, targetPlayerId: target.playerId },
      });
    const [r1, r2] = await Promise.all([fire(x, 'x'), fire(y, 'y')]);
    expect([r1.statusCode, r2.statusCode], `${r1.body} | ${r2.body}`).toEqual([200, 200]);
    const results = [DraftInviteResponseSchema.parse(r1.json()), DraftInviteResponseSchema.parse(r2.json())]
      .map((r) => r.result)
      .sort();
    // ref: 任务书 T7-D1 result=1 邀请成功 / result=2 对方正忙
    expect(results).toEqual([1, 2]);
    const open = await queryRows<{ c: string }>(
      `SELECT COUNT(*) AS c FROM wave7_draft_sessions
        WHERE (host_id = ? OR guest_id = ?)
          AND status IN ('INVITED','SELECT_ORDER','PICK_HERO','PICK_FORMATION','SET_FORMATION')`,
      [target.playerId, target.playerId],
    );
    expect(Number(open[0]!.c)).toBe(1);
  }, 180_000);
});
