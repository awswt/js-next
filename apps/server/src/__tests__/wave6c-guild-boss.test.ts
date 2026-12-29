/**
 * Wave 6C · T6C-5 帮派 Boss 服务端验收测试。
 * 权威出处：data/tables/seed/wave6c-guild-boss.json（原表 guild_campaigns / guild_campaign_bosss /
 * guild_raid_bonuss / guild_raid_win_bonuss）与 docs/plans/WAVE-6C-TASK-LIST.md T6C-5。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BattleReportSchema,
  GuildBossChallengeResponseSchema,
  GuildBossClaimResponseSchema,
  GuildBossStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { wave6cGuildBossRoutes } from '../routes/wave6c-guild-boss.js';

const TEST_SECRET = 'wave6c-guild-boss-test-secret-0123456789';
const BASE_NOW = Date.UTC(2026, 11, 29, 8, 0, 0);
const GUILD_ID = 'guild-wave6c-boss';

const apps = new Set<FastifyInstance>();

interface Harness {
  app: FastifyInstance;
  playerId: string;
  headers: Record<string, string>;
  advance: (ms: number) => void;
}

async function login(app: FastifyInstance): Promise<{ playerId: string; headers: Record<string, string> }> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function execSql(app: FastifyInstance, sqlText: string, args: Array<string | number | null> = []): Promise<void> {
  await app.context.db.client.execute({ sql: sqlText, args });
}

async function openHarness(): Promise<Harness> {
  const clock = { now: BASE_NOW };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => clock.now,
    seedGenerator: () => 4242,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  await ensureWave6cGuildCitySchema(app.context.db);
  if (!app.hasRoute({ method: 'GET', url: '/api/v1/guild/boss/state' })) {
    await app.register(wave6cGuildBossRoutes, { prefix: '/api/v1' });
  }
  const { playerId, headers } = await login(app);
  return {
    app,
    playerId,
    headers,
    advance: (ms: number) => {
      clock.now += ms;
    },
  };
}

async function joinGuild(app: FastifyInstance, playerId: string): Promise<void> {
  await execSql(
    app,
    `INSERT INTO p9_wp13_guilds (id, name, name_key, tag, description, leader_player_id, join_policy, level, exp, contribution, reputation, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [GUILD_ID, '西岐同盟', GUILD_ID, 'XQ', '测试用同盟', playerId, 'open', 5, 0, 0, 0, BASE_NOW, BASE_NOW],
  );
  await execSql(
    app,
    `INSERT INTO p9_wp13_guild_members (guild_id, player_id, role, contribution, donations_today, last_donate_date, joined_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [GUILD_ID, playerId, 'leader', 0, 0, '', BASE_NOW, BASE_NOW],
  );
}

async function addMember(app: FastifyInstance, playerId: string): Promise<void> {
  await execSql(
    app,
    `INSERT INTO p9_wp13_guild_members (guild_id, player_id, role, contribution, donations_today, last_donate_date, joined_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [GUILD_ID, playerId, 'member', 0, 0, '', BASE_NOW, BASE_NOW],
  );
}

async function strengthenHero(app: FastifyInstance, playerId: string, level = 200, star = 5): Promise<void> {
  await execSql(app, 'UPDATE player_heroes SET level = ?, star = ? WHERE player_id = ?', [level, star, playerId]);
}

function errorCode(res: { body: string }): string {
  return (JSON.parse(res.body) as { code: string }).code;
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

describe('Wave 6C T6C-5 帮派 Boss', () => {
  it('未登录/非同盟成员被拒绝，成员可读取状态并初始化共享血量', async () => {
    const h = await openHarness();
    const anon = await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state' });
    expect(anon.statusCode).toBe(401);

    const outsider = await login(h.app);
    const rejected = await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: outsider.headers });
    expect(rejected.statusCode).toBe(403);
    // ref: WAVE-6C-TASK-LIST T6C-5「越权/非帮派成员拒绝」
    expect(errorCode(rejected)).toBe('FORBIDDEN');

    await joinGuild(h.app, h.playerId);
    const res = await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers });
    expect(res.statusCode).toBe(200);
    const state = GuildBossStateResponseSchema.parse(res.json());
    // ref: wave6c-guild-boss.json guild_campaigns(2): id ∈ {1,2}；guild_campaign_bosss hp ∈ {2000,5000,9000,9500,14000}（原表 ZigZag 解码真值）
    expect(state.campaignIds).toEqual([1, 2]);
    expect([1, 2]).toContain(state.campaignId);
    expect([2000, 5000, 9000, 9500, 14000]).toContain(state.maxHp);
    expect(state.hp).toBe(state.maxHp);
    expect(state.killed).toBe(false);
    expect(state.dailyChallenges).toBe(3);
    expect(state.remainingChallenges).toBe(3);
    expect(state.myDamage).toBe(0);
    expect(state.canClaim).toBe(false);
    expect(state.claimed).toBe(false);
  });

  it('challenge 扣次数、按共享血量结算且不为负、写战报与加权掉落；claim/refresh 正反成双', async () => {
    const h = await openHarness();
    await joinGuild(h.app, h.playerId);
    // 原表解码后 Boss 血量为 2000~14000；首击使用适中等级避免一击秒杀，从而完整验证未击杀→压至 1 血击杀链路
    await strengthenHero(h.app, h.playerId, 1, 1);

    const initial = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    // ref: WAVE-6C-TASK-LIST T6C-5 refresh 有效期校验：活动进行中且未击杀不可刷新
    const earlyRefresh = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/refresh', headers: h.headers, payload: {} });
    expect(earlyRefresh.statusCode).toBe(400);
    expect(errorCode(earlyRefresh)).toBe('PREREQUISITE_NOT_MET');

    const challengeUrl = '/api/v1/guild/boss/challenge';
    const res1 = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
    expect(res1.statusCode).toBe(200);
    const first = GuildBossChallengeResponseSchema.parse(res1.json());
    // ref: WAVE-6C-TASK-LIST T6C-5 challenge 扣次数（每日 3 次）
    expect(first.remainingChallenges).toBe(2);
    expect(first.campaignId).toBe(initial.campaignId);
    expect(first.hpBefore).toBe(initial.hp);
    expect(first.hpAfter).toBe(Math.max(0, initial.hp - first.damage));
    expect(first.damage).toBeGreaterThan(0);
    expect(first.killed).toBe(false);
    expect(BattleReportSchema.parse(first.report)).toBeTruthy();
    // ref: wave6c-guild-boss.json guild_raid_bonuss 5 行 count=1、treasure_type ∈ {15,16,17,9,10}（原表 ZigZag 解码真值）
    expect(first.rewards).toHaveLength(1);
    expect(first.rewards[0]?.amount).toBe(1);
    expect(['jade', 'iron', 'glass', 'spirit_food', 'enchant_stone']).toContain(first.rewards[0]?.currencyId);

    // 战报持久化供 3D 回放
    const rec = await h.app.context.db.client.execute({
      sql: 'SELECT report_json, damage, killed FROM guild_boss_records WHERE id = ?',
      args: [first.recordId],
    });
    expect(rec.rows).toHaveLength(1);
    expect(BattleReportSchema.parse(JSON.parse(String(rec.rows[0]?.report_json)))).toBeTruthy();
    expect(Number(rec.rows[0]?.damage)).toBe(first.damage);
    expect(Number(rec.rows[0]?.killed)).toBe(0);

    const stateAfter = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    expect(stateAfter.hp).toBe(first.hpAfter);
    expect(stateAfter.remainingChallenges).toBe(2);
    expect(stateAfter.myDamage).toBe(first.damage);
    expect(stateAfter.myHits).toBe(1);
    expect(stateAfter.ranks[0]).toEqual({ rank: 1, playerId: h.playerId, damage: first.damage });
    expect(stateAfter.lastRecordId).toBe(first.recordId);
    expect(stateAfter.canClaim).toBe(false);

    // 未击杀拒绝领取
    const claimBeforeKill = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} });
    expect(claimBeforeKill.statusCode).toBe(400);
    expect(errorCode(claimBeforeKill)).toBe('PREREQUISITE_NOT_MET');

    // 将共享血量压到 1，下一击伤害钳制到剩余血量并标记击杀（不得为负）
    await strengthenHero(h.app, h.playerId, 200, 5);
    await execSql(h.app, 'UPDATE guild_boss_state SET hp = 1 WHERE guild_id = ? AND campaign_id = ?', [GUILD_ID, initial.campaignId]);
    const res2 = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
    expect(res2.statusCode).toBe(200);
    const second = GuildBossChallengeResponseSchema.parse(res2.json());
    expect(second.hpBefore).toBe(1);
    expect(second.hpAfter).toBe(0);
    expect(second.damage).toBe(1);
    expect(second.killed).toBe(true);
    expect(second.remainingChallenges).toBe(1);

    // 已击杀后不可继续挑战
    const blocked = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
    expect(blocked.statusCode).toBe(409);
    expect(errorCode(blocked)).toBe('CONFLICT');

    const claim1 = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} });
    expect(claim1.statusCode).toBe(200);
    const claimed = GuildBossClaimResponseSchema.parse(claim1.json());
    // ref: wave6c-guild-boss.json guild_raid_win_bonuss：campaign 每行 param1=1（非 reserve）；reserve 行 param1=10/20（原表 ZigZag 解码真值）
    expect(claimed.campaignId).toBe(initial.campaignId);
    expect(claimed.rewards).toHaveLength(1);
    expect([1, 10, 20]).toContain(claimed.rewards[0]?.amount);
    expect(claimed.claimedAt).toBe(BASE_NOW);

    const claimDup = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} });
    expect(claimDup.statusCode).toBe(409);
    expect(errorCode(claimDup)).toBe('EVENT_ALREADY_CLAIMED');

    const stateKilled = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    expect(stateKilled.killed).toBe(true);
    expect(stateKilled.claimed).toBe(true);
    expect(stateKilled.canClaim).toBe(false);
    expect(stateKilled.ranks[0]?.damage).toBe(first.damage + 1);

    // 击杀后冷却未到拒绝刷新
    const refreshBlocked = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/refresh', headers: h.headers, payload: {} });
    expect(refreshBlocked.statusCode).toBe(429);
    expect(errorCode(refreshBlocked)).toBe('RATE_LIMITED');

    // 超过 refresh_cd（campaign1=86400s / campaign2=604800s，原表解码真值）后刷新成功并重置共享血量/次数
    h.advance(604800 * 1000 + 1);
    // 令牌有效期短于 7 天冷却，跨天推进后重新登录取新令牌
    const relogin = await login(h.app);
    await addMember(h.app, relogin.playerId);
    h.headers = relogin.headers;
    const refresh = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/refresh', headers: h.headers, payload: {} });
    expect(refresh.statusCode).toBe(200);
    const refreshed = GuildBossStateResponseSchema.parse(refresh.json());
    expect([2000, 5000, 9000, 9500, 14000]).toContain(refreshed.maxHp);
    expect(refreshed.hp).toBe(refreshed.maxHp);
    expect(refreshed.killed).toBe(false);
    expect(refreshed.claimed).toBe(false);
    expect(refreshed.myDamage).toBe(0);
    expect(refreshed.remainingChallenges).toBe(3);
    expect(refreshed.canRefresh).toBe(false);
  });

  it('每日挑战次数耗尽后拒绝，次日恢复', async () => {
    const h = await openHarness();
    await joinGuild(h.app, h.playerId);
    await strengthenHero(h.app, h.playerId);
    const challengeUrl = '/api/v1/guild/boss/challenge';
    for (let i = 0; i < 3; i += 1) {
      // 保持 Boss 存活以只验证次数门槛
      await execSql(h.app, 'UPDATE guild_boss_state SET hp = max_hp WHERE guild_id = ?', [GUILD_ID]);
      const ok = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
      expect(ok.statusCode).toBe(200);
    }
    await execSql(h.app, 'UPDATE guild_boss_state SET hp = max_hp WHERE guild_id = ?', [GUILD_ID]);
    const fourth = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
    // ref: WAVE-6C-TASK-LIST T6C-5 每日次数 + wave6c-guild-boss.schema daily_challenges=3
    expect(fourth.statusCode).toBe(400);
    expect(errorCode(fourth)).toBe('PREREQUISITE_NOT_MET');

    h.advance(86_400_000);
    // 原表 campaign 1 valid_time=86400s（1 天），跨日测试需同时延长夹具活动有效期以隔离测试“次日次数重置”
    await execSql(
      h.app,
      'UPDATE guild_boss_state SET hp = max_hp, valid_until = ? WHERE guild_id = ?',
      [BASE_NOW + 3 * 86_400_000, GUILD_ID],
    );
    const nextDay = await h.app.inject({ method: 'POST', url: challengeUrl, headers: h.headers, payload: {} });
    expect(nextDay.statusCode).toBe(200);
    expect(GuildBossChallengeResponseSchema.parse(nextDay.json()).remainingChallenges).toBe(2);
  });

  it('指定非当前活动 campaignId 被拒绝', async () => {
    const h = await openHarness();
    await joinGuild(h.app, h.playerId);
    await strengthenHero(h.app, h.playerId);
    const state = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    const wrongCampaign = state.campaignId === 1 ? 2 : 1;
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/v1/guild/boss/challenge',
      headers: h.headers,
      payload: { campaignId: wrongCampaign },
    });
    expect(res.statusCode).toBe(409);
    expect(errorCode(res)).toBe('CONFLICT');
  });

  it('P2-1 guild_boss_damage.date_key 为 UTC ISO YYYY-MM-DD（utcDay），跨 UTC 日后随挑战更新', async () => {
    const h = await openHarness();
    await joinGuild(h.app, h.playerId);
    await strengthenHero(h.app, h.playerId);
    const state = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    const readDateKey = async (): Promise<string> => {
      const r = await h.app.context.db.client.execute({
        sql: 'SELECT date_key FROM guild_boss_damage WHERE guild_id = ? AND campaign_id = ? AND player_id = ?',
        args: [GUILD_ID, state.campaignId, h.playerId],
      });
      expect(r.rows).toHaveLength(1);
      return String(r.rows[0]?.date_key ?? '');
    };
    const challenge = async (): Promise<void> => {
      // 仅保持 BOSS 存活且未过期以连续观察 date_key，不涉及货币/进度注入（原表 campaign 1 valid_time=86400s）
      await execSql(
        h.app,
        'UPDATE guild_boss_state SET hp = max_hp, valid_until = ? WHERE guild_id = ?',
        [BASE_NOW + 3 * 86_400_000, GUILD_ID],
      );
      const res = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/challenge', headers: h.headers, payload: {} });
      expect(res.statusCode, res.body).toBe(200);
    };

    // ref: BASE_NOW = Date.UTC(2026, 11, 29, 8, 0, 0)；date_key 契约 UTC ISO YYYY-MM-DD
    await challenge();
    expect(await readDateKey()).toBe('2026-12-29');

    // 同日 +12h（20:00 UTC）仍为 2026-12-29，不得变成时间戳数字
    h.advance(12 * 3600 * 1000);
    await challenge();
    expect(await readDateKey()).toBe('2026-12-29');

    // 再 +12h 跨入 2026-12-30（08:00 UTC）
    h.advance(12 * 3600 * 1000);
    await challenge();
    const nextDayKey = await readDateKey();
    expect(nextDayKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(nextDayKey).toBe('2026-12-30');
  });

  it('P1-5 并发领奖原子预占不报 500，且刷新切换战役时清理旧战役残留记录', async () => {
    const h = await openHarness();
    await joinGuild(h.app, h.playerId);
    await strengthenHero(h.app, h.playerId);

    const state = GuildBossStateResponseSchema.parse(
      (await h.app.inject({ method: 'GET', url: '/api/v1/guild/boss/state', headers: h.headers })).json(),
    );
    await execSql(h.app, 'UPDATE guild_boss_state SET hp = 1 WHERE guild_id = ? AND campaign_id = ?', [GUILD_ID, state.campaignId]);
    const kill = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/challenge', headers: h.headers, payload: {} });
    expect(kill.statusCode, kill.body).toBe(200);

    // 模拟另一个同盟战役的残留旧数据，验证刷新会清理全部自有战役（1/2）
    const otherCampaign = state.campaignId === 1 ? 2 : 1;
    await execSql(
      h.app,
      `INSERT INTO guild_boss_damage (guild_id, campaign_id, player_id, damage, hits, date_key, updated_at)
       VALUES (?, ?, ?, 500, 1, '2026-12-28', ?)`,
      [GUILD_ID, otherCampaign, h.playerId, BASE_NOW],
    );
    await execSql(
      h.app,
      `INSERT INTO guild_boss_claims (guild_id, campaign_id, player_id, claim_kind, claimed_at)
       VALUES (?, ?, ?, 'win', ?)`,
      [GUILD_ID, otherCampaign, h.playerId, BASE_NOW],
    );

    // 并发领奖：恰好 1 次 200 成功，其余 409 EVENT_ALREADY_CLAIMED（绝不触发主键冲突 500）
    const claims = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} }),
      h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} }),
      h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/claim', headers: h.headers, payload: {} }),
    ]);
    expect(claims.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(claims.filter((r) => r.statusCode === 409 && errorCode(r) === 'EVENT_ALREADY_CLAIMED')).toHaveLength(2);

    // 超过冷却刷新：旧战役 otherCampaign 的 damage / claims 残留记录应被清理
    h.advance(604800 * 1000 + 1);
    const relogin = await login(h.app);
    await addMember(h.app, relogin.playerId);
    const refresh = await h.app.inject({ method: 'POST', url: '/api/v1/guild/boss/refresh', headers: relogin.headers, payload: {} });
    expect(refresh.statusCode, refresh.body).toBe(200);

    const dmgLeft = await h.app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM guild_boss_damage WHERE guild_id = ? AND campaign_id IN (1, 2)',
      args: [GUILD_ID],
    });
    const claimLeft = await h.app.context.db.client.execute({
      sql: 'SELECT COUNT(*) AS c FROM guild_boss_claims WHERE guild_id = ? AND campaign_id IN (1, 2)',
      args: [GUILD_ID],
    });
    expect(Number(dmgLeft.rows[0]?.c)).toBe(0);
    expect(Number(claimLeft.rows[0]?.c)).toBe(0);
  });
});
