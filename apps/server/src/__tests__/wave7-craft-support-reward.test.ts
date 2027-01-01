import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BattleReportSchema,
  CraftSupportRewardClaimResponseSchema,
  CraftSupportRewardListResponseSchema,
  CraftSupportRewardReplayResponseSchema,
  teamfightSeasonKey,
  simulateBattle,
  type BattleReport,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureCraftRuntimeSchema } from '../db/wp13-craft-runtime.schema.js';
import { ensureWave7CraftBetSchema } from '../db/wave7-craft-bet.schema.js';
import {
  isSupportRoundSettledForSchedule,
  listCraftSupportRewards,
  claimCraftSupportRewards,
} from '../services/wave7-craft-support-reward.js';
import { buildConfiguredEnemyUnits } from '../services/arena.js';

const TEST_JWT_SECRET = 'wave7-craft-support-reward-test-secret-0123456789';
let app: FastifyInstance;
let tempDir: string;
let seedCounter = 40_000;
// ref: 2026-08-03 周一 17:00 (UTC+8)
const currentNow = Date.UTC(2026, 7, 3, 9, 0, 0);
const seasonKey = teamfightSeasonKey(currentNow);

interface Guest { token: string; playerId: string; headers: Record<string, string>; }

async function createGuest(level = 30): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(res.body) as unknown);
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = ?, copper = 500000, gold = 50000 WHERE id = ?',
    args: [level, auth.playerId],
  });
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function copperOf(playerId: string): Promise<number> {
  const r = await app.context.db.client.execute({ sql: 'SELECT copper FROM players WHERE id = ?', args: [playerId] });
  return Number(r.rows[0]!.copper);
}

async function currencyOf(playerId: string, currency: string): Promise<number> {
  const r = await app.context.db.client.execute({
    sql: 'SELECT amount FROM wp7_player_currencies WHERE player_id = ? AND currency = ?',
    args: [playerId, currency],
  });
  return r.rows[0] ? Number(r.rows[0].amount) : 0;
}

async function setContext(status: number, turn: number, matchType = 1): Promise<void> {
  await app.context.db.client.execute({
    sql: `INSERT INTO p9_wp13_craft_contexts (season_key, match_type, status, turn, round, idcraft, updated_at)
          VALUES (?, ?, ?, ?, 0, 1, ?)
          ON CONFLICT (season_key, match_type) DO UPDATE SET status = excluded.status, turn = excluded.turn, updated_at = excluded.updated_at`,
    args: [seasonKey, matchType, status, turn, currentNow],
  });
}

async function insertSupport(row: {
  id: string;
  playerId: string;
  targetPlayerId: string;
  targetName: string;
  turn: number;
  moneyBonus: number;
  diamondBonus: number;
}): Promise<void> {
  await app.context.db.client.execute({
    sql: `INSERT INTO p9_wp13_craft_supports
          (id, season_key, match_type, player_id, target_player_id, target_name, craft_type, turn, battle_status, money_bonus, diamond_bonus, idcraft, created_at)
          VALUES (?, ?, 1, ?, ?, ?, 1, ?, 6, ?, ?, 1, ?)`,
    args: [
      row.id,
      seasonKey,
      row.playerId,
      row.targetPlayerId,
      row.targetName,
      row.turn,
      row.moneyBonus,
      row.diamondBonus,
      currentNow,
    ],
  });
}

let winReport: BattleReport;
let lossReport: BattleReport;

function findReports(): { win: BattleReport; loss: BattleReport } {
  const all = buildConfiguredEnemyUnits(
    app.context.tables,
    [
      { templateId: 'hero_gen_67', level: 60, star: 4, slot: 0 },
      { templateId: 'hero_gen_69', level: 60, star: 4, slot: 1 },
      { templateId: 'hero_gen_67', level: 60, star: 4, slot: 2 },
      { templateId: 'hero_gen_69', level: 60, star: 4, slot: 3 },
    ],
    'sup_test',
  );
  const playerUnits = all.slice(0, 2).map((u) => ({ ...u, side: 'PLAYER' as const }));
  const enemyUnits = all.slice(2, 4).map((u) => ({ ...u, side: 'ENEMY' as const }));
  let win: BattleReport | null = null;
  let loss: BattleReport | null = null;
  for (let seed = 1; seed <= 200 && (!win || !loss); seed += 1) {
    const report = simulateBattle({
      mode: 'PVP',
      seed,
      firstMover: 'PLAYER',
      maxRounds: 20,
      units: [...playerUnits, ...enemyUnits],
    });
    BattleReportSchema.parse(report);
    if (report.summary.winnerSide === 'PLAYER' && !win) win = report;
    if (report.summary.winnerSide === 'ENEMY' && !loss) loss = report;
  }
  if (!win || !loss) throw new Error('未能找到正反两种战斗结果');
  return { win, loss };
}

beforeAll(async () => {
  tempDir = await mkdtemp(path.join(tmpdir(), 'js-wave7d-csr-'));
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(tempDir, 'wave7d.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    now: () => currentNow,
    seedGenerator: () => {
      seedCounter += 7919;
      return seedCounter >>> 0;
    },
    authRateLimit: false,
    gmAccount: false,
    redisUrl: null,
  });
  await ensureCraftRuntimeSchema(app.context.db);
  await ensureWave7CraftBetSchema(app.context.db);
  const found = findReports();
  winReport = found.win;
  lossReport = found.loss;
}, 30_000);

afterAll(async () => {
  try {
    await app.close();
  } catch {
    /* ignore */
  }
  await new Promise((r) => setTimeout(r, 50));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
});

describe('T7-D3 争霸助威获胜奖励', () => {
  it('助威回合是否结束以助威时 battle_status/turn 与当前阶段比较判定', () => {
    // ref: wave7-craft-support-reward isSupportRoundSettledForSchedule；status=6 本服、status=12 跨服淘汰
    expect(isSupportRoundSettledForSchedule(6, 0, { status: 6, turn: 0 })).toBe(false);
    expect(isSupportRoundSettledForSchedule(6, 0, { status: 6, turn: 1 })).toBe(true);
    expect(isSupportRoundSettledForSchedule(6, 3, { status: 6, turn: 2 })).toBe(false);
    expect(isSupportRoundSettledForSchedule(6, 0, { status: 12, turn: 0 })).toBe(true);
    expect(isSupportRoundSettledForSchedule(12, 0, { status: 6, turn: 3 })).toBe(false);
  });

  it('WP13 原助威免费落库，不扣钻石', async () => {
    const supporter = await createGuest(30);
    const target = await createGuest(30);
    await setContext(6, 0);
    await app.context.db.client.execute({
      sql: `INSERT INTO p9_wp13_craft_signups
            (season_key, match_type, player_id, battle_score, battle_initiative, general_count, formation_json, request_id, signed_at, updated_at)
            VALUES (?, 1, ?, 100, 10, 3, '[]', 'signup-1', ?, ?)`,
      args: [seasonKey, target.playerId, currentNow, currentNow],
    });
    const beforeDiamond = await currencyOf(supporter.playerId, 'diamond');
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp13/craft/support',
      headers: supporter.headers,
      payload: { targetPlayerId: target.playerId, matchType: 1, requestId: 'support-free-1' },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { support: { moneyBonus: number; diamondBonus: number; targetPlayerId: string } };
    expect(body.support.targetPlayerId).toBe(target.playerId);
    const rows = await app.context.db.client.execute({
      sql: 'SELECT id, money_bonus, diamond_bonus, turn, battle_status FROM p9_wp13_craft_supports WHERE player_id = ?',
      args: [supporter.playerId],
    });
    expect(rows.rows).toHaveLength(1);
    const supportId = String(rows.rows[0]!.id);
    await app.context.db.client.execute({ sql: 'DELETE FROM p9_wp13_craft_supports WHERE id = ?', args: [supportId] });
    expect(await currencyOf(supporter.playerId, 'diamond')).toBe(beforeDiamond);
  });

  it('未结束回合不可领，结束后胜者入账可领、败者无奖', async () => {
    const supporter = await createGuest(30);
    const target = await createGuest(30);
    await setContext(6, 0);
    await insertSupport({
      id: 'sup-pending-1',
      playerId: supporter.playerId,
      targetPlayerId: target.playerId,
      targetName: '目标甲',
      turn: 0,
      moneyBonus: 20000,
      diamondBonus: 10,
    });
    const pending = await listCraftSupportRewards(app.context, supporter.playerId, currentNow, {
      simulate: () => winReport,
    });
    CraftSupportRewardListResponseSchema.parse(pending);
    const pendingItem = pending.items.find((i) => i.supportId === 'sup-pending-1')!;
    expect(pendingItem.roundSettled).toBe(false);
    expect(pendingItem.won).toBeNull();
    expect(pendingItem.canClaim).toBe(false);
    expect(pending.claimableCount).toBe(0);

    // 回合推进后结束：支持选手获胜则入账待领
    await setContext(6, 1);
    const winList = await listCraftSupportRewards(app.context, supporter.playerId, currentNow, {
      simulate: () => winReport,
    });
    const winItem = winList.items.find((i) => i.supportId === 'sup-pending-1')!;
    expect(winItem.roundSettled).toBe(true);
    expect(winItem.won).toBe(true);
    expect(winItem.canClaim).toBe(true);
    expect(winItem.rewardPreviewText).toContain('2万钱币');
    expect(winItem.rewardPreviewText).toContain('金钻 10');
    expect(winList.claimableCount).toBe(1);

    // 败者：下一回合支持失败，won=false、claimed=1 不可领
    await insertSupport({
      id: 'sup-loss-1',
      playerId: supporter.playerId,
      targetPlayerId: target.playerId,
      targetName: '目标乙',
      turn: 1,
      moneyBonus: 30000,
      diamondBonus: 15,
    });
    await setContext(6, 2);
    const lossList = await listCraftSupportRewards(app.context, supporter.playerId, currentNow, {
      simulate: () => lossReport,
    });
    const lossItem = lossList.items.find((i) => i.supportId === 'sup-loss-1')!;
    expect(lossItem.roundSettled).toBe(true);
    expect(lossItem.won).toBe(false);
    expect(lossItem.canClaim).toBe(false);
    const lossRow = await app.context.db.client.execute({
      sql: 'SELECT won, claimed FROM wave7_craft_support_reward_claims WHERE support_id = ?',
      args: ['sup-loss-1'],
    });
    expect(Number(lossRow.rows[0]!.won)).toBe(0);
    expect(Number(lossRow.rows[0]!.claimed)).toBe(1);
    expect(lossList.items.find((i) => i.supportId === 'sup-pending-1')!.canClaim).toBe(true);
    expect(lossList.claimableCount).toBe(1);
  });

  it('领取按原值铜钱与金钻入账，重复领取与越权领取均不双发', async () => {
    const supporter = await createGuest(30);
    const other = await createGuest(30);
    const target = await createGuest(30);
    await setContext(6, 1);
    await insertSupport({
      id: 'sup-claim-1',
      playerId: supporter.playerId,
      targetPlayerId: target.playerId,
      targetName: '目标丙',
      turn: 0,
      moneyBonus: 20000,
      diamondBonus: 10,
    });
    const beforeCopper = await copperOf(supporter.playerId);
    const beforeDiamond = await currencyOf(supporter.playerId, 'diamond');
    const beforeHeroToken = await currencyOf(supporter.playerId, 'hero_token');

    // 越权：other 指定 supporter 的 supportId 领取，不发放
    const cross = await claimCraftSupportRewards(
      app.context,
      other.playerId,
      { requestId: 'cross-claim-1', supportIds: ['sup-claim-1'] },
      currentNow,
      { simulate: () => winReport },
    );
    CraftSupportRewardClaimResponseSchema.parse(cross);
    expect(cross.claimedCount).toBe(0);
    expect(cross.totalMoneyGranted).toBe(0);
    expect(await copperOf(other.playerId)).toBe(500000);
    // ref: M0-06 越权领取不得获得英雄帖（treasure_types#56 hero_token）
    expect(await currencyOf(other.playerId, 'hero_token')).toBe(0);

    const first = await claimCraftSupportRewards(
      app.context,
      supporter.playerId,
      { requestId: 'own-claim-1', claimAll: true },
      currentNow,
      { simulate: () => winReport },
    );
    expect(first.claimedCount).toBe(1);
    expect(first.totalMoneyGranted).toBe(20000);
    expect(first.totalDiamondGranted).toBe(10);
    expect(first.rewardLabels.join(',')).toContain('铜钱');
    expect((await copperOf(supporter.playerId)) - beforeCopper).toBe(20000);
    expect((await currencyOf(supporter.playerId, 'diamond')) - beforeDiamond).toBe(10);
    // ref: M0-06 争霸助威参与奖励每份发 1 张英雄帖（treasure_types#56 hero_token），走 applyRewards 账本入账
    expect(first.rewardLabels.join(',')).toContain('英雄帖 ×1');
    expect((await currencyOf(supporter.playerId, 'hero_token')) - beforeHeroToken).toBe(1);

    const second = await claimCraftSupportRewards(
      app.context,
      supporter.playerId,
      { requestId: 'own-claim-2', claimAll: true },
      currentNow,
      { simulate: () => winReport },
    );
    expect(second.claimedCount).toBe(0);
    expect(second.totalMoneyGranted).toBe(0);
    expect((await copperOf(supporter.playerId)) - beforeCopper).toBe(20000);
    // ref: M0-06 重复领取不双发英雄帖
    expect((await currencyOf(supporter.playerId, 'hero_token')) - beforeHeroToken).toBe(1);

    const claimRow = await app.context.db.client.execute({
      sql: 'SELECT claimed FROM wave7_craft_support_reward_claims WHERE support_id = ?',
      args: ['sup-claim-1'],
    });
    expect(Number(claimRow.rows[0]!.claimed)).toBe(1);
  });

  it('助威验证赛回放仅支持者可见，他人或无记录返回 404', async () => {
    const supporter = await createGuest(30);
    const other = await createGuest(30);
    const target = await createGuest(30);
    await setContext(6, 1);
    await insertSupport({
      id: 'sup-replay-1',
      playerId: supporter.playerId,
      targetPlayerId: target.playerId,
      targetName: '目标丁',
      turn: 0,
      moneyBonus: 20000,
      diamondBonus: 10,
    });
    await listCraftSupportRewards(app.context, supporter.playerId, currentNow, { simulate: () => winReport });
    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/craft-bet/support-rewards/sup-replay-1/replay',
      headers: supporter.headers,
    });
    expect(ok.statusCode).toBe(200);
    const parsed = CraftSupportRewardReplayResponseSchema.parse(JSON.parse(ok.body) as unknown);
    expect(parsed.won).toBe(true);
    BattleReportSchema.parse(parsed.report);

    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/craft-bet/support-rewards/sup-replay-1/replay',
      headers: other.headers,
    });
    expect(denied.statusCode).toBe(404);
    const missing = await app.inject({
      method: 'GET',
      url: '/api/v1/craft-bet/support-rewards/sup-not-exist/replay',
      headers: supporter.headers,
    });
    expect(missing.statusCode).toBe(404);
  });
});
