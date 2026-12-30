/**
 * PARITY-F01 名将试炼（campaign_type=3）服务端 E2E 验收。
 *
 * 真源：
 * - js-origin/extracted/tables/device/campaigns.json / campaign_copy_categorys / campaign_copy_troops / campaign_copy_troop_armys
 * - trial_battle_bonuss / server_open_trial_awards
 * - 原版 C# TrialUI.cs / TrialCampaign.cs（行号见各断言紧邻 // ref:）
 * - docs/plans/PARITY-F01-TRIAL-TASK-LIST.md §六 验收硬断言
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  TrialBattleResponseSchema,
  TrialCampaignResponseSchema,
  TrialChestResponseSchema,
  TrialRapidResponseSchema,
  TrialStateResponseSchema,
  applyPlayerExpGain,
} from '@js/shared';
import { buildApp } from '../app.js';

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

async function execSql(
  app: FastifyInstance,
  sql: string,
  args: Array<string | number | null> = [],
): Promise<void> {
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
    // ref: TrialUI.cs:135-168 重进保留状态（同一玩家再次读取一致）
    const again = await getState(h);
    expect(again).toEqual(state);
  });

  it('已解锁槽可加载战役视图（3 部队、每部队敌军满员），未解锁槽拒绝', async () => {
    const h = await openHarness();
    const state = await getState(h);
    const slot0 = state.slots[0]!;
    const view = await getCampaign(h, slot0.campaignId, slot0.categoryId);
    // ref: SCTrialLoadCampaign 下发 idtroop 0..9 中选 3 个；任务单 §六.3 全部击杀后 finish=true
    expect(view.campaignId).toBe(slot0.campaignId);
    expect(view.categoryId).toBe(slot0.categoryId);
    expect(view.finish).toBe(false);
    expect(view.troops).toHaveLength(3);
    expect(new Set(view.troops.map((t) => t.idtroop)).size).toBe(3);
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
      payload: { campaignId: slot1.campaignId, categoryId: slot1.categoryId, idtroop: 0 },
    });
    expect(locked.statusCode).toBe(400);
    expect(errorCode(locked.json())).toBe('PREREQUISITE_NOT_MET');
    expect((await getState(h)).stamina).toBe(4);
    // ref: SCTrialLoadCampaign 仅下发 idtroop 0/1/8；9 不存在 → NOT_FOUND，事务回滚不扣体力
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
  it('连领 5 次逐档发奖（公式字面值），第 6 次拒绝且不双发，第 5 次触发开服嘉奖 100000 经验', async () => {
    const h = await openHarness();
    const before = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    let simLevel = Number(before[0]!.level);
    let simExp = Number(before[0]!.exp);
    for (let n = 1; n <= 5; n += 1) {
      const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} });
      expect(res.statusCode).toBe(200);
      const body = TrialChestResponseSchema.parse(res.json());
      // ref: TrialUI.cs:447-499 领一次 chest_got++（1..5）
      expect(body.chestGot).toBe(n);
      // ref: trial_battle_bonuss 第 n 行：exp='4*l*5*l' → 20*n²；enchant=45/money=50/fruit=5 权重三选一（每档只发其中一种）
      // ref: money 区间 [100n+3600, 200n+7200]；fruit [5,15]；enchant [3,7]；stone 恒 0
      expect(body.exp).toBe(20 * n * n);
      expect(body.stone).toBe(0);
      const picks = [body.money > 0, body.gold > 0, body.enchantpick > 0].filter(Boolean).length;
      expect(picks).toBe(1);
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
      // ref: treasure_types 8=PLAYER_EXP / 37=银采石镐(CURRENCY enchant_pick) / 4=钱币(COPPER) / 7=金币(GOLD)；未抽中项为 0 不发
      const expReward = body.rewards.find((r) => r.type === 'PLAYER_EXP');
      expect(expReward?.amount).toBe(20 * n * n);
      expect(body.rewards.some((r) => r.type === 'COPPER')).toBe(body.money > 0);
      if (body.money > 0) expect(body.rewards.find((r) => r.type === 'COPPER')?.amount).toBe(body.money);
      expect(body.rewards.some((r) => r.type === 'GOLD')).toBe(body.gold > 0);
      if (body.gold > 0) expect(body.rewards.find((r) => r.type === 'GOLD')?.amount).toBe(body.gold);
      const pick = body.rewards.find((r) => r.type === 'CURRENCY' && r.currencyId === 'enchant_pick');
      expect(pick?.amount).toBe(body.enchantpick);
      expect(body.rewards.some((r) => r.type === 'CURRENCY' && r.currencyId === 'stone')).toBe(false);
      simExp += body.exp;
      // 第 5 档触发 server_open_trial_awards day 1 = 100000 经验（trial.ts recordServerOpenAwardIfReady）
      if (n === 5) simExp += 100000;
      const next = applyPlayerExpGain(simLevel, simExp, 0);
      simLevel = next.level;
      simExp = next.exp;
    }
    const afterRows = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: server_open_trial_awards day 1 exp=100000；5 档宝箱经验 20+80+180+320+500=1100
    expect(Number(afterRows[0]!.level)).toBe(simLevel);
    expect(Number(afterRows[0]!.exp)).toBe(simExp);
    const state = await getState(h);
    expect(state.chestGot).toBe(5);
    // 开服嘉奖已即时发放并记录 day=1，故 claimable=false
    expect(state.serverOpen?.day).toBe(1);
    expect(state.serverOpen?.claimable).toBe(false);
    // ref: TrialUI.cs:447-499 第 6 次领取拒绝（5 档上限），不再发奖
    const sixth = await h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} });
    expect(sixth.statusCode).toBe(409);
    expect(errorCode(sixth.json())).toBe('CONFLICT');
    const afterSixth = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(afterSixth[0]!.level)).toBe(simLevel);
    expect(Number(afterSixth[0]!.exp)).toBe(simExp);
    expect((await getState(h)).chestGot).toBe(5);
  });

  it('并发双击宝箱不双发同一档：两请求后 chestGot 恰为 2 且各档只发一次', async () => {
    const h = await openHarness();
    const before = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    const [r1, r2] = await Promise.all([
      h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} }),
      h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} }),
    ]);
    const got = [r1, r2].filter((r) => r.statusCode === 200).map((r) => TrialChestResponseSchema.parse(r.json()).chestGot).sort((a, b) => a - b);
    // ref: TrialUI.cs:447-499 chest_got 每次 +1 且档位=chest_got，并发不得两请求同发同一档
    expect(got).toEqual([1, 2]);
    const state = await getState(h);
    expect(state.chestGot).toBe(2);
    // 第 1 档 exp 20 + 第 2 档 exp 80 = 100
    const next = applyPlayerExpGain(Number(before[0]!.level), Number(before[0]!.exp) + 20 + 80, 0);
    const afterRows = await queryRows<{ level: number; exp: number }>(h.app, 'SELECT level, exp FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(afterRows[0]!.level)).toBe(next.level);
    expect(Number(afterRows[0]!.exp)).toBe(next.exp);
  });
});

describe('PARITY-F01 名将试炼：快速通关（元宝/大体力/进度/宝箱）', () => {
  it('VIP<5：扣 40 金币写消费流水、扣玩家大体力 4、试炼体力重置 4、curLevel++、chestGot++、槽位通关并解锁下一槽', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 0 WHERE id = ?', [h.auth.playerId]);
    const state0 = await getState(h);
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
    expect(res.statusCode).toBe(200);
    const body = TrialRapidResponseSchema.parse(res.json());
    // ref: TrialUI.cs:562-576 快速通关：chest_got++、试炼 stamina=4、cur_level++
    expect(body.chestGot).toBe(1);
    // ref: trial_battle_bonuss 第 1 行：exp='4*l*5*l'(l=1→20)；enchant(45)/money(50)/fruit(5) 权重三选一，区间 money [3700,7400]、gold [5,15]、enchant [3,7]
    expect(body.exp).toBe(20);
    expect(body.stone).toBe(0);
    expect([body.money > 0, body.gold > 0, body.enchantpick > 0].filter(Boolean).length).toBe(1);
    if (body.money > 0) {
      expect(body.money).toBeGreaterThanOrEqual(3700);
      expect(body.money).toBeLessThanOrEqual(7400);
    } else if (body.gold > 0) {
      expect(body.gold).toBeGreaterThanOrEqual(5);
      expect(body.gold).toBeLessThanOrEqual(15);
    } else {
      expect(body.enchantpick).toBeGreaterThanOrEqual(3);
      expect(body.enchantpick).toBeLessThanOrEqual(7);
    }
    const pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:562-576 VIP<5 扣 40 金币；大体力扣 sc.stamina=4（初始试炼体力 4）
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
    // ref: TrialUI.cs:135-168 cur_level=2 → 槽 0 已通关、槽 1 解锁、槽 2 锁定
    expect(state.slots[0]!.cleared).toBe(true);
    expect(state.slots[1]!.unlocked).toBe(true);
    expect(state.slots[2]!.unlocked).toBe(false);
    // ref: TrialUI.cs:562-576 finish=3：原槽 0 的 3 个部队全部标记已击败
    const view = await getCampaign(h, state0.slots[0]!.campaignId, state0.slots[0]!.categoryId);
    expect(view.finish).toBe(true);
    for (const t of view.troops) {
      expect(t.finished).toBe(true);
      for (const a of t.armys) expect(a.currentSoldiers).toBe(0);
    }
    // ref: TrialUI.cs:135-168 重进保留进度与已得权益
    const reenter = await getState(h);
    expect(reenter.curLevel).toBe(2);
    expect(reenter.chestGot).toBe(1);
  });

  it('VIP>=5：快速通关不扣金币、不写消费流水，但仍扣大体力并推进进度', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 5 WHERE id = ?', [h.auth.playerId]);
    await getState(h);
    const res = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
    expect(res.statusCode).toBe(200);
    const body = TrialRapidResponseSchema.parse(res.json());
    expect(body.chestGot).toBe(1);
    expect(body.exp).toBe(20);
    const pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    // ref: TrialUI.cs:562-576 VIP>=5 免金币
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(500 - 4);
    const ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(0);
    const state = await getState(h);
    expect(state.curLevel).toBe(2);
    expect(state.stamina).toBe(4);
  });

  it('金币不足 / 大体力不足 / 宝箱已满 均拒绝且整事务回滚不扣资源', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await getState(h);
    // 金币不足：VIP0 需 40，仅 10
    await execSql(h.app, 'UPDATE players SET gold = 10, vip_level = 0 WHERE id = ?', [h.auth.playerId]);
    const noGold = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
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
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 0, stamina = 2, max_stamina = 500 WHERE id = ?', [h.auth.playerId]);
    const noStamina = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
    expect(noStamina.statusCode).toBe(400);
    expect(errorCode(noStamina.json())).toBe('STAMINA_INSUFFICIENT');
    pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(2);
    const ledger = await queryRows(h.app, 'SELECT id FROM player_consume_ledger WHERE player_id = ?', [h.auth.playerId]);
    expect(ledger).toHaveLength(0);
    state = await getState(h);
    expect(state.chestGot).toBe(0);
    // 宝箱已满 5 档后快速通关拒绝
    await execSql(h.app, 'UPDATE players SET stamina = 500, max_stamina = 500 WHERE id = ?', [h.auth.playerId]);
    await execSql(h.app, 'UPDATE p9_trial_profiles SET chest_got = 5 WHERE player_id = ?', [h.auth.playerId]);
    const full = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
    expect(full.statusCode).toBe(409);
    expect(errorCode(full.json())).toBe('CONFLICT');
    pRows = await queryRows<{ gold: number; stamina: number }>(h.app, 'SELECT gold, stamina FROM players WHERE id = ?', [h.auth.playerId]);
    expect(Number(pRows[0]!.gold)).toBe(1000);
    expect(Number(pRows[0]!.stamina)).toBe(500);
  });
});

describe('PARITY-F01 名将试炼：activityId 14 埋点仅由 /trial/* 产生', () => {
  it('GET 状态与宝箱不写 activityId 14；挑战与快速通关各写 1 次', async () => {
    const h = await openHarness();
    await strongHeroes(h.app, h.auth.playerId);
    await execSql(h.app, 'UPDATE players SET gold = 1000, vip_level = 0 WHERE id = ?', [h.auth.playerId]);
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
    const state = await getState(h);
    expect(await count14()).toBe(0);
    const chest = await h.app.inject({ method: 'POST', url: '/api/v1/trial/chest', headers: h.headers, payload: {} });
    expect(chest.statusCode).toBe(200);
    expect(await count14()).toBe(0);
    const slot = state.slots[0]!;
    const view = await getCampaign(h, slot.campaignId, slot.categoryId);
    const battle = await h.app.inject({
      method: 'POST',
      url: '/api/v1/trial/battle',
      headers: h.headers,
      payload: { campaignId: slot!.campaignId, categoryId: slot!.categoryId, idtroop: view.troops[0]!.idtroop },
    });
    expect(battle.statusCode).toBe(200);
    // ref: 任务单 §六.6 activityId 14 事件仅由 /trial/* 产生
    expect(await count14()).toBe(1);
    const rapid = await h.app.inject({ method: 'POST', url: '/api/v1/trial/rapid', headers: h.headers, payload: {} });
    expect(rapid.statusCode).toBe(200);
    expect(await count14()).toBe(2);
  });
});