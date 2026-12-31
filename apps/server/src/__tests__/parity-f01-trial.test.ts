/**
 * PARITY-F01 名将试炼（campaign_type=3）服务端 E2E 验收。
 *
 * 真源：
 * - js-origin/extracted/tables/device/campaigns.json / campaign_copy_categorys / campaign_copy_troops / campaign_copy_troop_armys
 * - trial_battle_bonuss / server_open_trial_awards
 * - 原版 C# TrialUI.cs / TrialCampaign.cs（行号见各断言紧邻 // ref:）
 * - docs/plans/PARITY-F01-TRIAL-TASK-LIST.md §六 验收硬断言
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  TrialBattleResponseSchema,
  TrialBossBattleResponseSchema,
  TrialCampaignResponseSchema,
  TrialChestResponseSchema,
  TrialRapidResponseSchema,
  TrialServerOpenClaimResponseSchema,
  TrialStateResponseSchema,
  applyPlayerExpGain,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createDatabase, migrateDatabase } from '../db/client.js';
import { claimTrialChest, getTrialCampaign, getTrialState } from '../services/trial.js';

const TEST_SECRET = 'parity-f01-trial-e2e-secret-0123456789abcdef';
const BASE_NOW = Date.UTC(2026, 11, 30, 2, 0, 0);
const apps = new Set<FastifyInstance>();

interface TestHarness {
  app: FastifyInstance;
  auth: { token: string; playerId: string };
  headers: Record<string, string>;
}

async function openHarness(): Promise<TestHarness> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_SECRET,
    now: () => BASE_NOW,
    seedGenerator: () => 42,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.add(app);
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { app, auth, headers: { authorization: `Bearer ${auth.token}` } };
}

afterEach(async () => {
  for (const app of apps) {
    await app.close().catch(() => undefined);
  }
  apps.clear();
});

const TEST_DAY_KEY = new Date(BASE_NOW - 21 * 3_600_000).toISOString().slice(0, 10);

async function execSql(
  app: FastifyInstance,
  sql: string,
  args: Array<string | number | null> = [],
): Promise<void> {
  // GET /trial/state 已改为只读投影不再隐式建档案行；测试直接 UPDATE 档案前先确保行存在（与正常写路径首写建行一致）。
  if (sql.startsWith('UPDATE p9_trial_profiles')) {
    const playerId = String(args[args.length - 1] ?? '');
    if (playerId) {
      await app.context.db.client.execute({
        sql: 'INSERT INTO p9_trial_profiles (player_id, refresh_date_key, updated_at) VALUES (?, ?, ?) ON CONFLICT (player_id) DO NOTHING',
        args: [playerId, TEST_DAY_KEY, BASE_NOW],
      });
    }
  }
  await app.context.db.client.execute({ sql, args });
}

async function queryRows<T = Record<string, unknown>>(
  app: FastifyInstance,
  sql: string,
  args: Array<string | number | null> = [],
): Promise<T[]> {
  const res = await app.context.db.client.execute({ sql, args });
  return res.rows as T[];
}

function errorCode(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  const b = body as Record<string, unknown>;
  if (typeof b.code === 'string') return b.code;
  const err = b.error;
  if (err && typeof err === 'object' && typeof (err as Record<string, unknown>).code === 'string') {
    return (err as Record<string, unknown>).code as string;
  }
  return '';
}

async function getState(h: TestHarness) {
  const res = await h.app.inject({ method: 'GET', url: '/api/v1/trial/state', headers: h.headers });
  expect(res.statusCode).toBe(200);
  return TrialStateResponseSchema.parse(res.json());
}

async function getCampaign(h: TestHarness, campaignId: number, categoryId: number) {
  const res = await h.app.inject({
    method: 'GET',
    url: `/api/v1/trial/campaigns/${campaignId}/categories/${categoryId}`,
    headers: h.headers,
  });
  expect(res.statusCode).toBe(200);
  return TrialCampaignResponseSchema.parse(res.json());
}

async function strongHeroes(app: FastifyInstance, playerId: string): Promise<void> {
  // 战力拉满：主将 200 级 5 星，保证挑战必胜，便于验证击杀/进度推进
  await execSql(app, 'UPDATE player_heroes SET level = 200, star = 5 WHERE player_id = ?', [playerId]);
  await execSql(app, 'UPDATE players SET stamina = 500, max_stamina = 500 WHERE id = ?', [playerId]);
}

async function clearCurrentStage(h: TestHarness, requestPrefix: string): Promise<void> {
  await getState(h);
  await execSql(h.app, 'UPDATE p9_trial_profiles SET stamina = 30 WHERE player_id = ?', [h.auth.playerId]);
  const before = await getState(h);
  const slot = before.slots[before.curLevel - 1]!;
  const view = await getCampaign(h, slot.campaignId, slot.categoryId);
  // ref: TrialLevelUI.cs:231 原版只允许按顺序挑战下一支 troop，清完 3 支后 cur_level++。
  for (const troop of view.troops) {
    let killall = false;
    for (let attempt = 0; attempt < 12 && !killall; attempt += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/trial/battle',
        headers: h.headers,
        payload: {
          campaignId: slot.campaignId,
          categoryId: slot.categoryId,
          idtroop: troop.idtroop,
          requestId: `${requestPrefix}-${troop.idtroop}-${attempt}`,
        },
      });
      expect(res.statusCode).toBe(200);
      const body = TrialBattleResponseSchema.parse(res.json());
      expect(body.iswin).toBe(true);
      killall = body.killall;
    }
    expect(killall).toBe(true);
  }
  const after = await getState(h);
  expect(after.curLevel).toBe(Math.min(6, before.curLevel + 1));
  expect(after.chestGot).toBe(before.chestGot);
}

describe('PARITY-F01 名将试炼：初始状态与解锁', () => {
  it('初始 curLevel=1 / stamina=4 / chestGot=0，5 槽解锁位与首档公式预览按原表字面值', async () => {
    const h = await openHarness();
    const state = await getState(h);
    // ref: TrialUI.cs:135-168（5 槽：i===cur_level-1 解锁、i<cur_level-1 已通关、i>cur_level-1 锁定）
    // ref: 任务单 §六.3 初始 curLevel=1、stamina=4
    expect(state.curLevel).toBe(1);
    expect(state.trialRank).toBe(0);
    expect(state.stamina).toBe(4);
    expect(state.staminaMax).toBe(4);
    expect(state.chestGot).toBe(0);
    expect(state.slots).toHaveLength(5);
    expect(state.slots[0]!.unlocked).toBe(true);
    expect(state.slots[0]!.cleared).toBe(false);
    for (const i of [1, 2, 3, 4]) {
      expect(state.slots[i]!.unlocked).toBe(false);
      expect(state.slots[i]!.cleared).toBe(false);
    }
    // ref: trial_battle_bonuss 第 1 行：exp='4*l*5*l'(l=1→20)、enchant_amount='3'/max='7'、money_amount='100*l+3600'/'200*l+7200'、fruit_amount='5'/'15'、stone_amount='0'
    expect(state.bonus.level).toBe(1);
    expect(state.bonus.exp).toBe(20);
    expect(state.bonus.enchantpick).toBe('3~7');
    expect(state.bonus.money).toBe('100*l+3600~200*l+7200');
    expect(state.bonus.gold).toBe('5~15');
    expect(state.bonus.stone).toBe('0~0');
    // ref: server_open_trial_awards day 1 → exp 100000；MainUI.cs:5525-5530 05:00 日切，BASE_NOW=10:00 → day=1
    expect(state.serverOpen).not.toBeNull();
    expect(state.serverOpen!.day).toBe(1);
    expect(state.serverOpen!.exp).toBe(100000);
    expect(state.serverOpen!.claimable).toBe(false);
    expect(state.serverOpen!.qualified).toBe(false);
    expect(state.serverOpen!.claimed).toBe(false);
    // ref: TrialUI.cs:135-168 重进保留状态（同一玩家再次读取一致）
    const again = await getState(h);
    expect(again).toEqual(state);
  });

  it('已解锁槽可加载战役视图（3 部队、每部队敌军满员），未解锁槽拒绝', async () => {
    const h = await openHarness();
    const state = await getState(h);
    const slot0 = state.slots[0]!;
    const view = await getCampaign(h, slot0.campaignId, slot0.categoryId);
    // ref: TrialCampaign.cs:45-47 三支部队在客户端依次编号 1/2/3；任务单 §六.3 全部击杀后 finish=true
    expect(view.campaignId).toBe(slot0.campaignId);
    expect(view.categoryId).toBe(slot0.categoryId);
    expect(view.finish).toBe(false);
    expect(view.troops).toHaveLength(3);
    expect(new Set(view.troops.map((t) => t.idtroop)).size).toBe(3);
    expect(view.troops.map((t) => t.idtroop)).toEqual([1, 2, 3]);
    for (const t of view.troops) {
      expect(t.finished).toBe(false);
      expect(t.armys.length).toBeGreaterThan(0);
      for (const a of t.armys) {
        // ref: campaign_copy_troop_armys soldiers=200（前序笔记：选中行 soldiers 200）
        expect(a.currentSoldiers).toBe(200);
        expect(a.heroId.length).toBeGreaterThan(0);
      }
    }
    // ref: TrialUI.cs:135-168 未解锁槽（i>cur_level-1）不可进入
    const locked = state.slots[1]!;
    const res = await h.app.inject({
      method: 'GET',
      url: `/api/v1/trial/campaigns/${locked.campaignId}/categories/${locked.categoryId}`,
      headers: h.headers,
    });
    expect(res.statusCode).toBe(400);
    expect(errorCode(res.json())).toBe('PREREQUISITE_NOT_MET');
  });
});

describe('PARITY-F01 名将试炼：挑战、扣体力与击杀进度', () => {
  it('挑战已解锁槽：扣 1 试炼体力、胜利发经验、敌军剩余兵力持久保留且全部击杀后 finish=true', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    const state0 = await getState(h);
    // 给足试炼体力便于多回合击杀（原版每次挑战扣 1）
    await execSql(h.app, 'UPDATE p9_trial_profiles SET stamina = 30 WHERE player_id = ?', [h.auth.playerId]);
    const slot = state0.slots[0]!;
    const view0 = await getCampaign(h, slot.campaignId, slot.categoryId);
    const troop = view0.troops[0]!;
    let prevRemaining = new Map<number, number>(troop.armys.map((a) => [a.location, a.currentSoldiers]));
    let stamina = 30;
    let killall = false;
    let battles = 0;
    while (!killall && battles < 12) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/trial/battle',
        headers: h.headers,
        payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: troop.idtroop },
      });
      expect(res.statusCode).toBe(200);
      const body = TrialBattleResponseSchema.parse(res.json());
      // ref: TrialUI.cs: 每次挑战扣 1 试炼体力；任务单 §六.3
      stamina -= 1;
      expect(body.stamina).toBe(stamina);
      // ref: TrialCampaign.cs:58 敌方等级 trial_rank+cur_level*2-2（l=1 → 1）；强将必胜
      expect(body.iswin).toBe(true);
      // ref: trial_battle_bonuss 第 1 行 exp='4*l*5*l'(l=1→20)，/10 → 2（服务端 trial.ts expReward）
      expect(body.exp).toBe(2);
      battles += 1;
      const view = await getCampaign(h, slot.campaignId, slot.categoryId);
      const tv = view.troops.find((t) => t.idtroop === troop.idtroop)!;
      for (const a of tv.armys) {
        const fromBody = body.soldiers.find((s) => s.location === a.location);
        expect(fromBody).toBeDefined();
        // ref: SCTrialBattle soldiers 剩余兵力 = 战役视图 currentSoldiers（战败/未全灭不回复）
        expect(a.currentSoldiers).toBe(fromBody!.currentSoldiers);
        // ref: 任务单 §六.3 战败后敌方 currentSoldiers 保持上次剩余（不回复）：本次剩余不得超过上次
        expect(a.currentSoldiers).toBeLessThanOrEqual(prevRemaining.get(a.location) ?? 200);
      }
      prevRemaining = new Map(tv.armys.map((a) => [a.location, a.currentSoldiers]));
      killall = body.killall;
      expect(killall).toBe(body.soldiers.every((s) => s.currentSoldiers <= 0));
    }
    // ref: 任务单 §六.3 全部击杀后 finish=true
    expect(killall).toBe(true);
    expect(battles).toBeLessThanOrEqual(12);
    const viewFinal = await getCampaign(h, slot.campaignId, slot.categoryId);
    const tvFinal = viewFinal.troops.find((t) => t.idtroop === troop.idtroop)!;
    expect(tvFinal.finished).toBe(true);
    for (const a of tvFinal.armys) expect(a.currentSoldiers).toBe(0);
    const after = await getState(h);
    expect(after.stamina).toBe(30 - battles);
    // ref: 重复挑战已击败部队拒绝（不重复发奖、不扣体力）
    const dup = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: troop.idtroop },
    });
    expect(dup.statusCode).toBe(409);
    expect(errorCode(dup.json())).toBe('CONFLICT');
    expect((await getState(h)).stamina).toBe(30 - battles);
  });

  it('按原版顺序只允许挑战下一支 troop：跳过前军攻击中军被拒且不扣资源', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    const state = await getState(h);
    const slot = state.slots[0]!;
    const view = await getCampaign(h, slot.campaignId, slot.categoryId);
    const firstTroop = view.troops[0]!;
    const secondTroop = view.troops[1]!;
    const skipped = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: secondTroop.idtroop, requestId: 'skip-troop' },
    });
    // ref: TrialLevelUI.cs:231 仅当 troop.idtroop == trial_campaign.finish + 1 可发起
    expect(skipped.statusCode).toBe(400);
    expect(errorCode(skipped.json())).toBe('PREREQUISITE_NOT_MET');
    expect((await getState(h)).stamina).toBe(4);
    let rows = await queryRows<{ stamina: number }>(h.app, 'SELECT stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(rows[0]!.stamina)).toBe(500);
    const untouched = await getCampaign(h, slot.campaignId, slot.categoryId);
    expect(untouched.troops[1]!.armys.every((a) => a.currentSoldiers === 200)).toBe(true);

    const ok = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: firstTroop.idtroop, requestId: 'first-troop' },
    });
    expect(ok.statusCode).toBe(200);
    expect(TrialBattleResponseSchema.parse(ok.json()).iswin).toBe(true);
    expect((await getState(h)).stamina).toBe(3);
    rows = await queryRows<{ stamina: number }>(h.app, 'SELECT stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(rows[0]!.stamina)).toBe(499);
  });

  it('试炼战斗校验并扣减玩家大体力：大体力 0 被拒且不扣试炼体力；大体力 1 战斗后归零', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    const state = await getState(h);
    const slot = state.slots[0]!;
    const view = await getCampaign(h, slot.campaignId, slot.categoryId);
    const troop = view.troops[0]!;
    await execSql(h.app, 'UPDATE players SET stamina = 0 WHERE id = ?', [h.auth.playerId]);
    const noStamina = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: troop.idtroop, requestId: 'battle-no-big-stamina' },
    });
    // ref: TrialLevelUI.cs:256 战前校验 character_.stamina < 1 拒绝
    expect(noStamina.statusCode).toBe(400);
    expect(errorCode(noStamina.json())).toBe('STAMINA_INSUFFICIENT');
    expect((await getState(h)).stamina).toBe(4);
    const untouched = await getCampaign(h, slot.campaignId, slot.categoryId);
    expect(untouched.troops[0]!.armys.every((a) => a.currentSoldiers === 200)).toBe(true);

    await execSql(h.app, 'UPDATE players SET stamina = 1 WHERE id = ?', [h.auth.playerId]);
    const ok = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: troop.idtroop, requestId: 'battle-one-big-stamina' },
    });
    expect(ok.statusCode).toBe(200);
    const rows = await queryRows<{ stamina: number }>(h.app, 'SELECT stamina FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialLevelUI.cs:329 战斗结算后固定 character_.stamina--
    expect(Number(rows[0]!.stamina)).toBe(0);
    expect((await getState(h)).stamina).toBe(3);
  });

  it('未解锁槽、非法部队、体力为 0 均拒绝且不扣体力不改进度', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    const state = await getState(h);
    const slot0 = state.slots[0]!;
    const slot1 = state.slots[1]!;
    // ref: TrialUI.cs:135-168 未解锁槽拒绝
    const locked = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot1.campaignId, categoryId: slot1.categoryId, idtroop: 1 },
    });
    expect(locked.statusCode).toBe(400);
    expect(errorCode(locked.json())).toBe('PREREQUISITE_NOT_MET');
    expect((await getState(h)).stamina).toBe(4);
    // ref: TrialCampaign.cs:45-47 本地仅存在 idtroop 1/2/3；9 不存在 → NOT_FOUND，事务回滚不扣体力
    const bad = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot0.campaignId, categoryId: slot0.categoryId, idtroop: 9 },
    });
    expect(bad.statusCode).toBe(404);
    expect(errorCode(bad.json())).toBe('NOT_FOUND');
    expect((await getState(h)).stamina).toBe(4);
    const viewBefore = await getCampaign(h, slot0.campaignId, slot0.categoryId);
    expect(viewBefore.troops[0]!.armys.every((a) => a.currentSoldiers === 200)).toBe(true);
    // ref: 任务单 §六.3 体力 0 返回 CONFLICT
    await execSql(h.app, 'UPDATE p9_trial_profiles SET stamina = 0 WHERE player_id = ?', [h.auth.playerId]);
    const noStamina = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot0.campaignId, categoryId: slot0.categoryId, idtroop: viewBefore.troops[0]!.idtroop },
    });
    expect(noStamina.statusCode).toBe(409);
    expect(errorCode(noStamina.json())).toBe('CONFLICT');
    expect((await getState(h)).stamina).toBe(0);
    const viewAfter = await getCampaign(h, slot0.campaignId, slot0.categoryId);
    expect(viewAfter.troops[0]!.armys.every((a) => a.currentSoldiers === 200)).toBe(true);
  });
});

describe('PARITY-F01 名将试炼：5 档经验宝箱与开服嘉奖', () => {
  it('未清当前层不可领箱；通关 5 层后逐档发奖，第 5 箱仅记资格，独立领取开服嘉奖 100000 经验', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    const initial = await getState(h);
    const before = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:396 只有 chest_got < cur_level - 1 才可领箱；新号 cur_level=1/chest_got=0 应拒绝
    const tooEarly = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/chest',
      headers: h.headers,
      payload: { requestId: 'chest-too-early' },
    });
    expect(tooEarly.statusCode).toBe(400);
    expect(errorCode(tooEarly.json())).toBe('PREREQUISITE_NOT_MET');
    const unchanged = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(unchanged[0]!.exp)).toBe(Number(before[0]!.exp));
    expect((await getState(h)).chestGot).toBe(0);

    for (let level = initial.curLevel; level <= 5; level += 1) {
      await clearCurrentStage(h, `clear-${level}`);
    }
    const beforeChests = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    let simLevel = Number(beforeChests[0]!.level);
    let simExp = Number(beforeChests[0]!.exp);
    for (let n = 1; n <= 5; n += 1) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/v1/trial/chest',
        headers: h.headers,
        payload: { requestId: `chest-${n}` },
      });
      expect(res.statusCode).toBe(200);
      const body = TrialChestResponseSchema.parse(res.json());
      // ref: TrialUI.cs:447-499 每层通关后 chest_got++（1..5），档位=chest_got
      expect(body.chestGot).toBe(n);
      // ref: trial_battle_bonuss 第 n 行：exp='4*l*5*l' → 20*n²；enchant=45/money=50/fruit=5 三选一
      expect(body.exp).toBe(20 * n * n);
      expect(body.stone).toBe(0);
      expect([body.money > 0, body.gold > 0, body.enchantpick > 0].filter(Boolean).length).toBe(1);
      if (body.money > 0) {
        expect(body.money).toBeGreaterThanOrEqual(100 * n + 3600);
        expect(body.money).toBeLessThanOrEqual(200 * n + 7200);
        expect(body.gold).toBe(0);
        expect(body.enchantpick).toBe(0);
      } else if (body.gold > 0) {
        expect(body.gold).toBeGreaterThanOrEqual(5);
        expect(body.gold).toBeLessThanOrEqual(15);
        expect(body.money).toBe(0);
        expect(body.enchantpick).toBe(0);
      } else {
        expect(body.enchantpick).toBeGreaterThanOrEqual(3);
        expect(body.enchantpick).toBeLessThanOrEqual(7);
        expect(body.money).toBe(0);
        expect(body.gold).toBe(0);
      }
      const expReward = body.rewards.find((r) => r.type === 'PLAYER_EXP');
      expect(expReward?.amount).toBe(20 * n * n);
      const pick = body.rewards.find((r) => r.type === 'CURRENCY' && r.currencyId === 'enchant_pick');
      expect(pick?.amount).toBe(body.enchantpick);
      simExp += body.exp;
      const next = applyPlayerExpGain(simLevel, simExp, 0);
      simLevel = next.level;
      simExp = next.exp;
    }
    const afterChests = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:494-502 第5箱只记录 trialawards[day]={finished:1}，不立即发 100000 经验
    expect(Number(afterChests[0]!.level)).toBe(simLevel);
    expect(Number(afterChests[0]!.exp)).toBe(simExp);
    const ready = await getState(h);
    expect(ready.curLevel).toBe(6);
    expect(ready.chestGot).toBe(5);
    expect(ready.serverOpen?.day).toBe(1);
    expect(ready.serverOpen?.claimable).toBe(true);
    expect(ready.serverOpen?.qualified).toBe(true);
    expect(ready.serverOpen?.claimed).toBe(false);

    // 同 requestId 重放返回首次结果，不再发奖
    const replay = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/chest',
      headers: h.headers,
      payload: { requestId: 'chest-5' },
    });
    expect(replay.statusCode).toBe(200);
    expect(TrialChestResponseSchema.parse(replay.json()).chestGot).toBe(5);
    const afterReplay = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(afterReplay[0]!.exp)).toBe(simExp);

    // ref: TrialUI.cs:447-499 第 6 次要新请求领取应拒绝
    const sixth = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/chest',
      headers: h.headers,
      payload: { requestId: 'chest-6' },
    });
    expect(sixth.statusCode).toBe(409);
    expect(errorCode(sixth.json())).toBe('CONFLICT');

    const claim = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/server-open/claim',
      headers: h.headers,
      payload: { requestId: 'claim-1' },
    });
    expect(claim.statusCode).toBe(200);
    const claimed = TrialServerOpenClaimResponseSchema.parse(claim.json());
    // ref: server_open_trial_awards day1 exp=100000；PremiumUI.cs:6511-6554 独立领取后才发奖
    expect(claimed).toEqual({ operate: 0, day: 1, exp: 100000, claimed: true });
    const finalReward = applyPlayerExpGain(simLevel, simExp + 100000, 0);
    const afterClaim = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(afterClaim[0]!.level)).toBe(finalReward.level);
    expect(Number(afterClaim[0]!.exp)).toBe(finalReward.exp);
    const afterClaimState = await getState(h);
    expect(afterClaimState.serverOpen?.claimable).toBe(false);
    expect(afterClaimState.serverOpen?.qualified).toBe(true);
    expect(afterClaimState.serverOpen?.claimed).toBe(true);
    const claimReplay = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/server-open/claim',
      headers: h.headers,
      payload: { requestId: 'claim-1' },
    });
    expect(claimReplay.statusCode).toBe(200);
    const again = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/server-open/claim',
      headers: h.headers,
      payload: { requestId: 'claim-2' },
    });
    expect(again.statusCode).toBe(409);
    expect(errorCode(again.json())).toBe('CONFLICT');
    const afterAgain = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(afterAgain[0]!.exp)).toBe(finalReward.exp);
  });

  it('同一 requestId 并发领箱只发一次，未带 requestId 的重复请求被当前层门槛拒绝', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await clearCurrentStage(h, 'open-layer');
    const before = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    const [first, second] = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: { requestId: 'chest-same' } }),
      h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: { requestId: 'chest-same' } }),
    ]);
    const bodies = [first, second].map((res) => ({ status: res.statusCode, body: TrialChestResponseSchema.parse(res.json()) }));
    expect(bodies.map((x) => x.status)).toEqual([200, 200]);
    expect(bodies[0]!.body).toEqual(bodies[1]!.body);
    expect(bodies[0]!.body.chestGot).toBe(1);
    expect((await getState(h)).chestGot).toBe(1);
    // ref: trial_battle_bonuss 第1档 exp=20；同键重试不得双发
    const next = applyPlayerExpGain(Number(before[0]!.level), Number(before[0]!.exp) + 20, 0);
    const after = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(after[0]!.level)).toBe(next.level);
    expect(Number(after[0]!.exp)).toBe(next.exp);
    const dup = await h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} });
    expect(dup.statusCode).toBe(400);
    expect(errorCode(dup.json())).toBe('PREREQUISITE_NOT_MET');
    expect((await getState(h)).chestGot).toBe(1);
  });
});

describe('PARITY-F01 名将试炼：快速通关（VIP 门槛/元宝/大体力/进度/幂等）', () => {
  it('VIP<4 不可快速通关；VIP4 扣 40 金币写消费流水、扣大体力 4、推进层与宝箱', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 3 WHERE id = ?', [h.auth.playerId]);
    await getState(h);
    // ref: TrialUI.cs:140-165 VIPLEVEL < 4 不显示快速通关
    const low = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-low' } });
    expect(low.statusCode).toBe(400);
    expect(errorCode(low.json())).toBe('PREREQUISITE_NOT_MET');
    let profile = await getState(h);
    expect(profile.curLevel).toBe(1);
    expect(profile.chestGot).toBe(0);
    let pRows = await queryRows<{ gold: number; stamina: number; vip_level: number }>(h.app, 'SELECT gold, stamina, vip_level FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(500);

    await execSql(h.app, 'UPDATE players SET vip_level = 4 WHERE id = ?', [h.auth.playerId]);
    const state0 = await getState(h);
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-vip4' } });
    expect(res.statusCode).toBe(200);
    const body = TrialRapidResponseSchema.parse(res.json());
    expect(body.chestGot).toBe(1);
    expect(body.exp).toBe(20);
    expect(body.stone).toBe(0);
    expect([body.money > 0, body.gold > 0, body.enchantpick > 0].filter(Boolean).length).toBe(1);
    pRows = await queryRows<{ gold: number; stamina: number; vip_level: number }>(h.app, 'SELECT gold, stamina, vip_level FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:149-158 VIP<5 扣 40 金币，大体力消耗 sc.stamina=4
    expect(Number(pRows[0]!.gold)).toBe(1000 - 40);
    expect(Number(pRows[0]!.stamina)).toBe(500 - 4);
    const ledger = await queryRows<{ amount: number; spend_kind: string; product_kind: string; product_ref_id: string }>(
      h.app,
      'SELECT amount, spend_kind, product_kind, product_ref_id FROM player_consume_ledger WHERE player_id = ?',
      [h.auth.playerId],
    );
    expect(ledger).toHaveLength(1);
    expect(Number(ledger[0]!.amount)).toBe(40);
    expect(ledger[0]!.spend_kind).toBe('gold_trial_rapid');
    expect(ledger[0]!.product_kind).toBe('trial_rapid');
    expect(ledger[0]!.product_ref_id).toBe('level_1');
    const state = await getState(h);
    expect(state.curLevel).toBe(2);
    expect(state.stamina).toBe(4);
    expect(state.chestGot).toBe(1);
    expect(state.slots[0]!.cleared).toBe(true);
    expect(state.slots[1]!.unlocked).toBe(true);
    expect(state.slots[2]!.unlocked).toBe(false);
    const view = await getCampaign(h, state0.slots[0]!.campaignId, state0.slots[0]!.categoryId);
    expect(view.finish).toBe(true);
    for (const t of view.troops) {
      expect(t.finished).toBe(true);
      for (const a of t.armys) expect(a.currentSoldiers).toBe(0);
    }
  });

  it('VIP>=5：快速通关不扣金币、不写消费流水，但仍扣大体力并推进进度', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 5 WHERE id = ?', [h.auth.playerId]);
    await getState(h);
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-vip5' } });
    expect(res.statusCode).toBe(200);
    const body = TrialRapidResponseSchema.parse(res.json());
    expect(body.chestGot).toBe(1);
    expect(body.exp).toBe(20);
    const pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:149-158 VIP>=5 走免金币分支
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(500 - 4);
    const ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(0);
    const state = await getState(h);
    expect(state.curLevel).toBe(2);
    expect(state.stamina).toBe(4);
  });

  it('同一 requestId 在不同写接口间不串用幂等响应', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 4 WHERE id = ?', [h.auth.playerId]);
    await getState(h);
    const rapid = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/rapid',
      headers: h.headers,
      payload: { requestId: 'same-across-actions' },
    });
    expect(rapid.statusCode).toBe(200);
    expect(TrialRapidResponseSchema.parse(rapid.json()).chestGot).toBe(1);
    // 快速通关推进到第 2 层后，用同一个请求号发起一次合法挑战；幂等键必须按接口隔离。
    const state = await getState(h);
    const nextSlot = state.slots[1]!;
    const battle = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: nextSlot.campaignId, categoryId: nextSlot.categoryId, idtroop: 1, requestId: 'same-across-actions' },
    });
    expect(battle.statusCode).toBe(200);
    expect(TrialBattleResponseSchema.parse(battle.json()).idtroop).toBe(1);
    expect((await getState(h)).curLevel).toBe(2);
  });

  it('同 requestId 并发快速通关仅扣一次；新请求可正常推进下一层', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 4 WHERE id = ?', [h.auth.playerId]);
    await getState(h);
    const [r1, r2] = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-same' } }),
      h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-same' } }),
    ]);
    expect([r1.statusCode, r2.statusCode]).toEqual([200, 200]);
    expect(TrialRapidResponseSchema.parse(r1.json())).toEqual(TrialRapidResponseSchema.parse(r2.json()));
    let rows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(rows[0]!.gold)).toBe(1000 - 40);
    expect(Number(rows[0]!.stamina)).toBe(500 - 4);
    let ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(1);
    let state = await getState(h);
    expect(state.curLevel).toBe(2);
    expect(state.chestGot).toBe(1);

    const next = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-next' } });
    expect(next.statusCode).toBe(200);
    rows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(rows[0]!.gold)).toBe(1000 - 80);
    expect(Number(rows[0]!.stamina)).toBe(500 - 8);
    ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(2);
    state = await getState(h);
    expect(state.curLevel).toBe(3);
    expect(state.chestGot).toBe(2);
  });

  it('金币不足 / 大体力不足 / 宝箱已满 / 第 5 层完成后新请求 均拒绝且整事务回滚不扣资源', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await getState(h);
    // 金币不足：VIP4 需 40，仅 10
    await execSql(h.app, 'UPDATE players SET gold = 10, vip_level = 4 WHERE id = ?', [h.auth.playerId]);
    const noGold = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-nogold' } });
    expect(noGold.statusCode).toBe(400);
    expect(errorCode(noGold.json())).toBe('INSUFFICIENT_RESOURCES');
    let pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(10);
    expect(Number(pRows[0]!.stamina)).toBe(500);
    let state = await getState(h);
    expect(state.curLevel).toBe(1);
    expect(state.chestGot).toBe(0);
    expect(state.stamina).toBe(4);
    // 大体力不足：试炼体力 4 需扣 4，玩家仅 2 → 拒绝且金币不被扣（事务回滚）
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 4, stamina = 2, max_stamina = 500 WHERE id = ?', [h.auth.playerId]);
    const noStamina = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-nostamina' } });
    expect(noStamina.statusCode).toBe(400);
    expect(errorCode(noStamina.json())).toBe('STAMINA_INSUFFICIENT');
    pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(2);
    let ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(0);
    state = await getState(h);
    expect(state.chestGot).toBe(0);
    // 宝箱已满 5 档后快速通关拒绝
    await execSql(h.app, 'UPDATE players SET stamina = 500, max_stamina = 500 WHERE id = ?', [h.auth.playerId]);
    await execSql(h.app, 'UPDATE p9_trial_profiles SET chest_got = 5 WHERE player_id = ?', [h.auth.playerId]);
    const full = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-full' } });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full.json())).toBe('CONFLICT');
    pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(500);
    // cur_level=6（五层完成）后快速通关应拒绝（原版快速通关只在当前待挑战槽显示，完成五层后只余 BOSS）
    await execSql(h.app, 'UPDATE p9_trial_profiles SET cur_level = 6, chest_got = 0 WHERE player_id = ?', [h.auth.playerId]);
    const done = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-done' } });
    expect(done.statusCode).toBe(409);
    expect(errorCode(done.json())).toBe('CONFLICT');
    ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(0);
  });
});

describe('PARITY-F01 名将试炼：BOSS 试炼', () => {
  it('未完成五层或段位高于主公等级 5 级时拒绝；击杀后当日不可再战、晋级并发放试炼经验，同请求可重放', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await getState(h);
    await execSql(h.app, 'UPDATE p9_trial_profiles SET cur_level = 5 WHERE player_id = ?', [h.auth.playerId]);
    const early = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/boss-battle',
      headers: h.headers,
      payload: { requestId: 'boss-early' },
    });
    expect(early.statusCode).toBe(400);
    expect(errorCode(early.json())).toBe('PREREQUISITE_NOT_MET');
    // ref: TrialUI.cs:239-242 trial_rank > character.level + 5 时拒绝 BOSS 试炼
    await execSql(h.app, 'UPDATE p9_trial_profiles SET cur_level = 6, trial_rank = 100 WHERE player_id = ?', [h.auth.playerId]);
    const overRank = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/boss-battle',
      headers: h.headers,
      payload: { requestId: 'boss-over-rank' },
    });
    expect(overRank.statusCode).toBe(400);
    expect(errorCode(overRank.json())).toBe('PREREQUISITE_NOT_MET');
    expect((await getState(h)).boss?.killed).toBe(false);

    await execSql(h.app, 'UPDATE p9_trial_profiles SET trial_rank = 0 WHERE player_id = ?', [h.auth.playerId]);
    const first = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/boss-battle',
      headers: h.headers,
      payload: { requestId: 'boss-win' },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = TrialBossBattleResponseSchema.parse(first.json());
    expect(firstBody.iswin).toBe(true);
    // BOSS 胜利：试炼段位 +1（inferred 每次晋级 1 级），并发放试炼胜利经验（4*l*5*l/10，l=5 → 50）
    expect(firstBody.trialRank).toBe(1);
    expect(firstBody.rewards).toEqual([{ type: 'PLAYER_EXP', amount: 50 }]);
    const afterWin = await getState(h);
    expect(afterWin.boss?.killed).toBe(true);
    expect(afterWin.trialRank).toBe(1);
    const replay = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/boss-battle',
      headers: h.headers,
      payload: { requestId: 'boss-win' },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(first.json());
    expect((await getState(h)).trialRank).toBe(1);
    const again = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/boss-battle',
      headers: h.headers,
      payload: { requestId: 'boss-again' },
    });
    expect(again.statusCode).toBe(409);
    expect(errorCode(again.json())).toBe('CONFLICT');
  });
});

describe('PARITY-F01 名将试炼：手动跨层与只读投影回归', () => {
  it('纯手动连续通关 1→5 层：每层清完恢复试炼体力 4，不因体力耗尽卡死', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    // 不调用 trialRapid、不改表补体力：仅靠每日 4 点 + 升层恢复完成 5 层共 15 场战斗。
    for (let layer = 1; layer <= 5; layer += 1) {
      const before = await getState(h);
      expect(before.curLevel).toBe(layer);
      expect(before.stamina).toBe(4);
      const slot = before.slots[layer - 1]!;
      const view = await getCampaign(h, slot.campaignId, slot.categoryId);
      for (const troop of view.troops) {
        const res = await h.app.inject({
          method: 'POST',
          url: '/api/v1/trial/battle',
          headers: h.headers,
          payload: {
            campaignId: slot.campaignId,
            categoryId: slot.categoryId,
            idtroop: troop.idtroop,
            requestId: `manual-${layer}-${troop.idtroop}`,
          },
        });
        expect(res.statusCode).toBe(200);
        expect(TrialBattleResponseSchema.parse(res.json()).iswin).toBe(true);
      }
      const after = await getState(h);
      expect(after.curLevel).toBe(layer + 1);
      expect(after.stamina).toBe(4);
    }
    const done = await getState(h);
    expect(done.curLevel).toBe(6);
    expect(done.boss?.killed).toBe(false);
  });

  it('GET state / campaign 为无锁只读投影：不开启写事务、不落库档案与敌军状态', async () => {
    const h = await openHarness();
    const deps = { db: h.app.context.db, tables: h.app.context.tables, serverOpenTime: h.app.context.serverOpenTime };
    const txSpy = vi.spyOn(h.app.context.db, 'withTransaction');
    const state = await getTrialState(deps, h.auth.playerId, BASE_NOW);
    const slot = state.slots[0]!;
    const view = await getTrialCampaign(deps, h.auth.playerId, slot.campaignId, slot.categoryId, BASE_NOW);
    expect(view.troops).toHaveLength(3);
    expect(txSpy).not.toHaveBeenCalled();
    txSpy.mockRestore();
    // HTTP 路由同样不写档案/敌军表（无锁验证在上方服务层直接调用完成，避免把 auth 中间件事务误计为业务锁）
    await getState(h);
    const profiles = await queryRows<{ c: number }>(h.app, 'SELECT COUNT(*) AS c FROM p9_trial_profiles WHERE player_id = ?', [h.auth.playerId]);
    expect(Number(profiles[0]?.c)).toBe(0);
    const enemies = await queryRows<{ c: number }>(h.app, 'SELECT COUNT(*) AS c FROM p9_trial_enemy_state WHERE player_id = ?', [h.auth.playerId]);
    expect(Number(enemies[0]?.c)).toBe(0);
  });

  it('手通后存在未领历史宝箱（chest_got < cur_level - 1）时快速通关拒绝，不扣金币/体力/写流水', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await getState(h);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 4, stamina = 500 WHERE id = ?', [h.auth.playerId]);
    await execSql(h.app, 'UPDATE p9_trial_profiles SET cur_level = 2, chest_got = 0, stamina = 4 WHERE player_id = ?', [h.auth.playerId]);
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'rapid-gap' } });
    expect(res.statusCode).toBe(400);
    expect(errorCode(res.json())).toBe('PREREQUISITE_NOT_MET');
    const rows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(rows[0]?.gold)).toBe(1000);
    expect(Number(rows[0]?.stamina)).toBe(500);
    const ledger = await queryRows<{ c: number }>(h.app, 'SELECT COUNT(*) AS c FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(Number(ledger[0]?.c)).toBe(0);
    const state = await getState(h);
    expect(state.curLevel).toBe(2);
    expect(state.chestGot).toBe(0);
  });

  it('claimTrialChest 对不存在玩家返回 NOT_FOUND 且不建档案行', async () => {
    const h = await openHarness();
    const deps = { db: h.app.context.db, tables: h.app.context.tables, serverOpenTime: h.app.context.serverOpenTime };
    await expect(claimTrialChest(deps, 'ghost-player', 42, BASE_NOW, 'req-ghost')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const rows = await queryRows<{ c: number }>(h.app, 'SELECT COUNT(*) AS c FROM p9_trial_profiles WHERE player_id = ?', ['ghost-player']);
    expect(Number(rows[0]?.c)).toBe(0);
  });

  it('新库仅执行 migrateDatabase 即创建 4 张 p9_trial_* 表（SQLite 与 PG 分支同源登记）', async () => {
    const handle = await createDatabase({ dialect: 'sqlite', url: ':memory:' });
    try {
      await migrateDatabase(handle);
      const res = await handle.client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'p9_trial_%' ORDER BY name",
      );
      const names = (res.rows as unknown as Array<{ name: string }>).map((r) => String(r.name));
      expect(names).toEqual([
        'p9_trial_enemy_state',
        'p9_trial_profiles',
        'p9_trial_requests',
        'p9_trial_server_open_claims',
      ]);
    } finally {
      await handle.close();
    }
  });
});

describe('PARITY-F01 名将试炼：activityId 14 埋点仅由 /trial/* 产生', () => {
  it('GET 状态与宝箱不写 activityId 14；挑战与快速通关各写 1 次', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 4 WHERE id = ?', [h.auth.playerId]);
    const count14 = async () => {
      const rows = await queryRows<{ c: number }>(
        h.app,
        // ref: recordQuestEvent 每个活动事件写 DAILY + WEEKLY 两条（services/quests.ts:890-905），按 DAILY 行 count 累加计事件次数
        "SELECT COALESCE(SUM(count), 0) AS c FROM player_activity_events WHERE player_id = ? AND activity_id = 14 AND period_kind = 'DAILY'",
        [h.auth.playerId],
      );
      return Number(rows[0]!.c);
    };
    expect(await count14()).toBe(0);
    await getState(h);
    expect(await count14()).toBe(0);
    await execSql(h.app, 'UPDATE p9_trial_profiles SET cur_level = 2 WHERE player_id = ?', [h.auth.playerId]);
    const state = await getState(h);
    const slot = state.slots[1]!;
    const view = await getCampaign(h, slot.campaignId, slot.categoryId);
    const chest = await h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: { requestId: 'activity-chest' } });
    expect(chest.statusCode).toBe(200);
    expect(await count14()).toBe(0);
    const battle = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot.campaignId, categoryId: slot.categoryId, idtroop: view.troops[0]!.idtroop, requestId: 'activity-battle' },
    });
    expect(battle.statusCode).toBe(200);
    // ref: 任务单 §六.6 activityId 14 事件仅由 /trial/* 产生
    expect(await count14()).toBe(1);
    const rapid = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: { requestId: 'activity-rapid' } });
    expect(rapid.statusCode).toBe(200);
    expect(await count14()).toBe(2);
  });
});
