/**
 * Wave 6C T6C-1 / T6C-2 服务端 E2E：
 * - 巡查槽位四档递增购买、扣费、消费账本、重复/越档/不足拒绝、巡查派发上限即时提升与旧存档默认行为；
 * - 练功房特训每日前 N 次免费、特训符消耗/不足拒绝、战魂→特训符兑换正反；
 * - 商店黑市确定性刷新、折扣价购买、限购售罄拒绝、配置缺失 fail-closed 回退。
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AuthResponseSchema,
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  P97ActionResponseSchema,
  P97LiveOpsStateResponseSchema,
  Wp12PatrolStateResponseSchema,
  Wp12PatrolStartResponseSchema,
  Wave6cPatrolSlotBuyResponseSchema,
  Wave6cTalismanExchangeResultSchema,
  Wave6cTrainingStateSchema,
  Wp9TrainingResponseSchema,
  Wp7BuyResponseSchema,
  Wp7ShopActionResponseSchema,
  Wp7ShopCatalogResponseSchema,
  type Wave6cPatrolConfig,
  type Wp7RewardGrantView,
  type Wp7ShopCatalogResponse,
  type Wp7WalletSnapshot,
} from '@js/shared';
import { buildApp } from '../app.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { createRepositories } from '../db/repositories.js';
import { createWp7Repositories } from '../db/wp7-repositories.js';
import { p97PlayerConsumeLedger, p9Wp12PatrolSessions, playerQuests } from '../db/schema.js';
import { WAVE6C_PATROL_SLOT_KEY, clearWave6cPatrolConfigCache } from '../services/wp12-content.js';
import { applyRewards } from '../services/rewards.js';
import { p97MonetizationEventsRoutes } from '../routes/p97-monetization-events.js';

const TEST_JWT_SECRET = 'wave6c-patrol-test-secret-0123456789';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SEED_CONFIG_PATH = path.resolve(HERE, '../../../../data/tables/seed/wave6c-patrol.json');
const DEFAULT_CONFIG = JSON.parse(readFileSync(SEED_CONFIG_PATH, 'utf8')) as Wave6cPatrolConfig;
const apps = new Set<FastifyInstance>();
const tempDirs: string[] = [];
const ENV_BACKUP = process.env.WAVE6C_PATROL_FILE;

interface TestEnv {
  app: FastifyInstance;
  now: { value: number };
  seed: { value: number };
}

async function createTestApp(seed = 0): Promise<TestEnv> {
  const now = { value: Date.UTC(2026, 11, 22, 8, 0, 0) };
  // 与真实 ctx.nextSeed() 一致：每次推进种子（LCG），首个种子仍为入参 seed。
  const seedState = { value: seed >>> 0 };
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => now.value,
    seedGenerator: () => {
      const current = seedState.value;
      seedState.value = (Math.imul(current, 1664525) + 1013904223) >>> 0;
      return current;
    },
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
    heartbeatIntervalMs: 60_000,
  });
  apps.add(app);
  await ensureWave6cGuildCitySchema(app.context.db);
  return { app, now, seed: seedState };
}

function useTempConfig(mutate: (config: Wave6cPatrolConfig) => void): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'wave6c-patrol-'));
  tempDirs.push(dir);
  const filePath = path.join(dir, 'wave6c-patrol.json');
  const config = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as Wave6cPatrolConfig;
  mutate(config);
  writeFileSync(filePath, JSON.stringify(config, null, 2), 'utf8');
  process.env.WAVE6C_PATROL_FILE = filePath;
  clearWave6cPatrolConfigCache();
  return filePath;
}

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
  if (ENV_BACKUP === undefined) delete process.env.WAVE6C_PATROL_FILE;
  else process.env.WAVE6C_PATROL_FILE = ENV_BACKUP;
  clearWave6cPatrolConfigCache();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function register(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave6c-password' },
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return { playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

async function patchPlayer(
  app: FastifyInstance,
  playerId: string,
  patch: Record<string, number>,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).players.update(playerId, patch);
  });
}

async function addCurrency(
  app: FastifyInstance,
  playerId: string,
  currency: string,
  amount: number,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createWp7Repositories(tx).currencies.add(
      playerId,
      currency,
      amount,
      Date.UTC(2026, 11, 22, 8, 0, 0),
    );
  });
}

async function setHeroCurrencies(
  app: FastifyInstance,
  playerId: string,
  practice: number,
  divineSoul = INITIAL_MAIN_HERO_DIVINE_SOUL,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await createRepositories(tx).mainHero.upsertCurrencies(
      playerId,
      practice,
      divineSoul,
      Date.UTC(2026, 11, 22, 8, 0, 0),
    );
  });
}

async function readConsumeLedger(app: FastifyInstance, playerId: string) {
  return app.context.db.db
    .select()
    .from(p97PlayerConsumeLedger)
    .where(eq(p97PlayerConsumeLedger.playerId, playerId));
}

async function finishPatrolSession(
  app: FastifyInstance,
  sessionId: number,
  now: number,
): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    await tx
      .update(p9Wp12PatrolSessions)
      .set({ status: 'DONE', choice: 1, rewardKind: 'test', rewardAmount: 0, resolvedAt: now })
      .where(eq(p9Wp12PatrolSessions.id, sessionId));
  });
}

async function fundForCosts(
  app: FastifyInstance,
  playerId: string,
  costs: readonly Wp7RewardGrantView[],
): Promise<void> {
  const BIG = 1_000_000_000;
  await patchPlayer(app, playerId, {
    copper: BIG,
    gold: BIG,
    spirit: BIG,
    stamina: BIG,
    friendship: BIG,
    exp: BIG,
  });
  await setHeroCurrencies(app, playerId, BIG, BIG);
  for (const grant of costs) {
    if (grant.kind === 'CURRENCY') {
      await addCurrency(app, playerId, grant.key, BIG);
    }
  }
}

function walletAmount(wallet: Wp7WalletSnapshot, grant: Wp7RewardGrantView): number {
  switch (grant.kind) {
    case 'COPPER':
      return wallet.copper;
    case 'GOLD':
      return wallet.gold;
    case 'SPIRIT':
      return wallet.spirit;
    case 'STAMINA':
      return wallet.stamina;
    case 'FRIENDSHIP':
      return wallet.friendship;
    case 'PLAYER_EXP':
      return wallet.exp;
    case 'PRACTICE':
      return wallet.practice;
    case 'DIVINE_SOUL':
      return wallet.divineSoul;
    case 'CURRENCY':
      return wallet.currencies[grant.key] ?? 0;
    default:
      return 0;
  }
}

describe('Wave 6C T6C-1 巡查槽位购买与练功房特训', () => {
  it('巡查槽位四档按序购买：扣铜钱准确、不写消费返利账本、已购槽位持久化，重复/越档/非法档位拒绝', async () => {
    const { app } = await createTestApp(7);
    const { playerId, headers } = await register(app, 'wave6c_slot_buyer');
    await patchPlayer(app, playerId, { level: 10, copper: 5000 });

    // ref: docs/plans/WAVE-6C-TASK-LIST.md T6C-1 + data/tables/seed/wave6c-patrol.json buyPatrolSlots（原表 ZigZag 解码真值）
    // 初始状态：基础槽位 1，四档期望 1/50、2/100、3/200、4/400
    const initialRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers });
    expect(initialRes.statusCode, initialRes.body).toBe(200);
    const initial = Wp12PatrolStateResponseSchema.parse(initialRes.json());
    expect(initial.patrolSlots).toBeDefined();
    expect(initial.patrolSlots?.baseSlots).toBe(1);
    expect(initial.patrolSlots?.currentSlots).toBe(1);
    expect(initial.patrolSlots?.purchasedSlot).toBeNull();
    expect(initial.patrolSlots?.currency).toBe('copper');
    expect(initial.patrolSlots?.tiers.map((tier) => [tier.slot, tier.cost])).toEqual([
      [1, 50],
      [2, 100],
      [3, 200],
      [4, 400],
    ]);
    expect(initial.patrolSlots?.tiers.map((tier) => tier.status)).toEqual([
      'next',
      'locked',
      'locked',
      'locked',
    ]);
    expect(initial.patrolSlots?.nextSlot).toBe(1);
    expect(initial.patrolSlots?.nextCost).toBe(50);

    // ref: 配置仅含 1/2/3/4 四档 → 非法档位 5 返回 VALIDATION_ERROR
    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 5 },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json().code).toBe('VALIDATION_ERROR');

    // ref: T6C-1 必须按档位递增购买 → 未购 1 直接买 2 越档拒绝 409 CONFLICT，且不扣费
    const skipRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 2 },
    });
    expect(skipRes.statusCode).toBe(409);
    expect(skipRes.json().code).toBe('CONFLICT');
    await app.context.db.withTransaction(async (tx) => {
      const player = await createRepositories(tx).players.findById(playerId);
      expect(player?.copper).toBe(5000);
      expect(await createRepositories(tx).wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY)).toBe(0);
    });

    // ref: 依次购买 1/2/3/4，扣费 50/100/200/400（合计 750）
    let expectedCopper = 5000;
    const grantedAmounts: number[] = [];
    for (const tier of DEFAULT_CONFIG.buyPatrolSlots) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/patrol/slots/buy',
        headers,
        payload: { slot: tier.slot },
      });
      expect(res.statusCode, res.body).toBe(200);
      const bought = Wave6cPatrolSlotBuyResponseSchema.parse(res.json());
      expectedCopper -= tier.cost;
      grantedAmounts.push(tier.cost);
      expect(bought.slot).toBe(tier.slot);
      expect(bought.cost).toBe(tier.cost);
      expect(bought.currency).toBe('copper');
      expect(bought.currentSlots).toBe(tier.slot);
      expect(bought.patrolSlots.currentSlots).toBe(tier.slot);
      expect(bought.patrolSlots.purchasedSlot).toBe(tier.slot);
      expect(bought.patrolSlots.tiers.find((t) => t.slot === tier.slot)?.status).toBe('owned');
      await app.context.db.withTransaction(async (tx) => {
        const player = await createRepositories(tx).players.findById(playerId);
        expect(player?.copper).toBe(expectedCopper);
        expect(
          await createRepositories(tx).wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY),
        ).toBe(tier.slot);
      });
    }
    expect(expectedCopper).toBe(4250);

    // ref: 重复购买已拥有档位 → CONFLICT；全部档位购毕后再购 → CONFLICT，不扣费
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 1 },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().code).toBe('CONFLICT');
    const allRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 4 },
    });
    expect(allRes.statusCode).toBe(409);
    expect(allRes.json().code).toBe('CONFLICT');

    // ref: 审计 P1-1 — 铜钱是非元宝资源，购买巡查槽位不得写入元宝消费返利账本 player_consume_ledger
    const ledger = await readConsumeLedger(app, playerId);
    expect(ledger).toHaveLength(0);
    expect(grantedAmounts).toEqual([50, 100, 200, 400]);
  });

  it('巡查槽位购买：铜钱不足拒绝且不落库、不写账本', async () => {
    const { app } = await createTestApp(7);
    const { playerId, headers } = await register(app, 'wave6c_slot_poor');
    await patchPlayer(app, playerId, { level: 10, copper: 49 });

    // ref: data/tables/seed/wave6c-patrol.json buyPatrolSlots[0].cost=50 > 当前 49 → INSUFFICIENT_RESOURCES
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('INSUFFICIENT_RESOURCES');
    await app.context.db.withTransaction(async (tx) => {
      const player = await createRepositories(tx).players.findById(playerId);
      expect(player?.copper).toBe(49);
      expect(await createRepositories(tx).wp7.currencies.get(playerId, WAVE6C_PATROL_SLOT_KEY)).toBe(0);
    });
    const ledger = await readConsumeLedger(app, playerId);
    expect(ledger).toHaveLength(0);
  });

  it('巡查派发上限：未购槽位旧存档保持无每日上限基线；购买槽位后按已购槽位即时限次（1→2）', async () => {
    const { app, now } = await createTestApp(11);
    // ref: 审计 P1-4 + T6C-1「未购时保持现有默认槽位行为，兼容旧存档」：
    // 未购槽位玩家不启用新增每日派发上限，当天可顺序完成多次派发（基线仅约束同一时间只有 1 个进行中巡查）
    const legacy = await register(app, 'wave6c_patrol_legacy');
    await patchPlayer(app, legacy.playerId, { level: 10, copper: 100 });
    for (let round = 1; round <= 3; round += 1) {
      const startRes = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/patrol/start',
        headers: legacy.headers,
      });
      expect(startRes.statusCode, startRes.body).toBe(200);
      const started = Wp12PatrolStartResponseSchema.parse(startRes.json());
      await finishPatrolSession(app, started.session.id, now.value);
      const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers: legacy.headers });
      const state = Wp12PatrolStateResponseSchema.parse(stateRes.json());
      expect(state.patrolSlots?.currentSlots).toBe(1);
      expect(state.patrolSlots?.purchasedSlot).toBeNull();
      expect(state.patrolSlots?.dailyLimitEnabled).toBe(false);
      expect(state.patrolSlots?.dispatchesUsedToday).toBe(round);
    }

    // ref: T6C-1「购买槽位后派发上限即时提升」+ data/tables/seed/wave6c-patrol.json buyPatrolSlots 1/2/3/4
    const buyer = await register(app, 'wave6c_patrol_limit');
    await patchPlayer(app, buyer.playerId, { level: 10, copper: 500 });
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers: buyer.headers,
      payload: { slot: 1 },
    });
    expect(buyRes.statusCode, buyRes.body).toBe(200);

    // ref: 已购 1 槽位 → 每日派发上限 1；第 1 次派发成功，剩余次数 0
    const start1 = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/start',
      headers: buyer.headers,
    });
    expect(start1.statusCode, start1.body).toBe(200);
    await finishPatrolSession(app, Wp12PatrolStartResponseSchema.parse(start1.json()).session.id, now.value);
    const state1 = Wp12PatrolStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers: buyer.headers })).json(),
    );
    expect(state1.patrolSlots?.currentSlots).toBe(1);
    expect(state1.patrolSlots?.purchasedSlot).toBe(1);
    expect(state1.patrolSlots?.dailyLimitEnabled).toBe(true);
    expect(state1.patrolSlots?.dispatchesUsedToday).toBe(1);
    expect(state1.patrolSlots?.dispatchesRemainingToday).toBe(0);

    // ref: 第 2 次达到已购槽位上限 1 → 409 CONFLICT
    const blockedRes = await app.inject({ method: 'POST', url: '/api/v1/wp12/patrol/start', headers: buyer.headers });
    expect(blockedRes.statusCode).toBe(409);
    expect(blockedRes.json().code).toBe('CONFLICT');
    expect(String(blockedRes.json().message)).toContain('今日巡查派发次数已达上限（1 次）');

    // ref: T6C-1「购买后派发上限即时增加」：再购 2 槽位（100 铜钱）→ 上限 1→2，第 2 次派发恢复成功
    const buyNextRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers: buyer.headers,
      payload: { slot: 2 },
    });
    expect(buyNextRes.statusCode, buyNextRes.body).toBe(200);
    const secondRes = await app.inject({ method: 'POST', url: '/api/v1/wp12/patrol/start', headers: buyer.headers });
    expect(secondRes.statusCode, secondRes.body).toBe(200);
    const secondStarted = Wp12PatrolStartResponseSchema.parse(secondRes.json());
    await finishPatrolSession(app, secondStarted.session.id, now.value);
    const raisedRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers: buyer.headers });
    const raised = Wp12PatrolStateResponseSchema.parse(raisedRes.json());
    expect(raised.patrolSlots?.currentSlots).toBe(2);
    expect(raised.patrolSlots?.dispatchesUsedToday).toBe(2);
    expect(raised.patrolSlots?.dispatchesRemainingToday).toBe(0);
  });

  it('练功房特训：真实练功房训练入口每日前 N=3 次免费，第 4 次起每次消耗 1 张特训符，不足拒绝', async () => {
    const { app, now } = await createTestApp(5);
    const { playerId, headers } = await register(app, 'wave6c_train_free');
    // ref: 武将深度养成 wp9-hero-depth 解锁门槛 requiredLevel=20（gameplay-unlock）→ 主公等级补到 30
    await patchPlayer(app, playerId, { level: 30, copper: 500_000 });

    const mainHeroId = await app.context.db.withTransaction(async (tx) => {
      const heroes = await createRepositories(tx).heroes.listByPlayer(playerId);
      const hero = heroes.find((row) => row.isMainHero) ?? heroes[0];
      if (!hero) throw new Error('register 未生成主将');
      return hero.id;
    });
    const readState = async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/wp12/training/state', headers });
      expect(res.statusCode, res.body).toBe(200);
      return Wave6cTrainingStateSchema.parse(res.json());
    };
    // ref: 真实练功房入口 POST /heroes/:id/training（T6C-2 第 3 条 / D3）
    const train = (times = 1) =>
      app.inject({
        method: 'POST',
        url: `/api/v1/heroes/${mainHeroId}/training`,
        headers,
        payload: { action: 'train', slotIndex: 1, templateId: 1, times },
      });

    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman.freePerDay=3, perTrainingCost=1
    const initial = await readState();
    expect(initial.freePerDay).toBe(3);
    expect(initial.freeUsed).toBe(0);
    expect(initial.freeRemaining).toBe(3);
    expect(initial.talismanOwned).toBe(0);
    expect(initial.talismanItemId).toBe('item_training_talisman');
    expect(initial.perTrainingCost).toBe(1);
    expect(initial.practiceBalance).toBe(INITIAL_MAIN_HERO_PRACTICE);
    expect(initial.exchange.costCurrency).toBe('practice');
    expect(initial.exchange.costAmount).toBe(1000);
    expect(initial.exchange.receive).toBe(1);

    for (let i = 0; i < 3; i += 1) {
      const res = await train();
      expect(res.statusCode, res.body).toBe(200);
      const trained = Wp9TrainingResponseSchema.parse(res.json());
      // ref: 真实练功房训练发武将经验（wp9-hero-systems handleTrainingAction），不发放主将战魂
      expect(trained.heroExpGained).toBeGreaterThan(0);
      const state = await readState();
      expect(state.freeUsed).toBe(i + 1);
      expect(state.freeRemaining).toBe(2 - i);
      expect(state.talismanOwned).toBe(0);
      expect(state.practiceBalance).toBe(INITIAL_MAIN_HERO_PRACTICE);
    }
    expect(
      (await readConsumeLedger(app, playerId)).filter((row) => row.productKind === 'wp9_training'),
    ).toHaveLength(0);

    // ref: T6C-2「免费次数耗尽后必须消耗特训符，否则返回 INSUFFICIENT_RESOURCES」；事务回滚不推进免费计数
    const deniedRes = await train();
    expect(deniedRes.statusCode).toBe(400);
    expect(deniedRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect((await readState()).freeUsed).toBe(3);

    // 通过统一奖励通道发放 1 张 item_training_talisman（与活动/任务发奖同路径）
    await app.context.db.withTransaction(async (tx) => {
      await applyRewards(
        createRepositories(tx),
        app.context.tables,
        playerId,
        [{ type: 'ITEM', itemId: 'item_training_talisman', amount: 1 }],
        now.value,
      );
    });
    const fourthRes = await train();
    expect(fourthRes.statusCode, fourthRes.body).toBe(200);
    expect(Wp9TrainingResponseSchema.parse(fourthRes.json()).heroExpGained).toBeGreaterThan(0);
    const fourthState = await readState();
    expect(fourthState.talismanOwned).toBe(0);
    expect(fourthState.freeUsed).toBe(3);
    expect(fourthState.freeRemaining).toBe(0);
    expect(fourthState.practiceBalance).toBe(INITIAL_MAIN_HERO_PRACTICE);

    // ref: 审计 P1-1 — 特训符是道具（非元宝），消耗不得写入元宝消费返利账本 player_consume_ledger
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);

    // 再次无符拒绝，免费计数不变
    const deniedAgain = await train();
    expect(deniedAgain.statusCode).toBe(400);
    expect(deniedAgain.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect((await readState()).freeUsed).toBe(3);

    // ref: 次日 UTC 日切后免费次数重置为 3；times=4 跨界训练（3 免费 + 1 付费）需 1 张特训符
    now.value += 86_400_000;
    const partialDenied = await train(4);
    expect(partialDenied.statusCode).toBe(400);
    expect(partialDenied.json().code).toBe('INSUFFICIENT_RESOURCES');
    // 整事务回滚：免费计数未推进、未写账本
    const afterDenied = await readState();
    expect(afterDenied.freeUsed).toBe(0);
    expect(afterDenied.freeRemaining).toBe(3);
    expect(afterDenied.talismanOwned).toBe(0);
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);
    // 持有 1 张后 times=4 成功：免费 3 次 + 消耗 1 张
    await app.context.db.withTransaction(async (tx) => {
      await applyRewards(
        createRepositories(tx),
        app.context.tables,
        playerId,
        [{ type: 'ITEM', itemId: 'item_training_talisman', amount: 1 }],
        now.value,
      );
    });
    const day2Res = await train(4);
    expect(day2Res.statusCode, day2Res.body).toBe(200);
    const day2State = await readState();
    expect(day2State.freeUsed).toBe(3);
    expect(day2State.freeRemaining).toBe(0);
    expect(day2State.talismanOwned).toBe(0);
    // ref: 审计 P1-1 — 两日共消耗 2 张特训符（道具）仍不产生元宝消费返利账本记录
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);
  });

  it('特训符兑换：战魂不足拒绝，战魂 2000 兑换 1 张扣 1000 战魂并获得道具，数量越界拒绝', async () => {
    const { app } = await createTestApp(5);
    const { playerId, headers } = await register(app, 'wave6c_talisman_exchange');
    await patchPlayer(app, playerId, { level: 10 });

    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman.exchange = 1000 战魂 → 1 特训符
    // 初始战魂 200 < 1000 → INSUFFICIENT_RESOURCES
    const poorRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 1 },
    });
    expect(poorRes.statusCode).toBe(400);
    expect(poorRes.json().code).toBe('INSUFFICIENT_RESOURCES');

    // ref: maxPerCall=10，quantity 0 与 11 均 VALIDATION_ERROR
    for (const quantity of [0, 11]) {
      const badRes = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/training/talisman/exchange',
        headers,
        payload: { quantity },
      });
      expect(badRes.statusCode).toBe(400);
      expect(badRes.json().code).toBe('VALIDATION_ERROR');
    }

    await setHeroCurrencies(app, playerId, 2000);
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 1 },
    });
    expect(okRes.statusCode, okRes.body).toBe(200);
    const exchanged = Wave6cTalismanExchangeResultSchema.parse(okRes.json());
    expect(exchanged.quantity).toBe(1);
    expect(exchanged.costPaid).toBe(1000);
    expect(exchanged.received).toBe(1);
    expect(exchanged.training.practiceBalance).toBe(1000);
    expect(exchanged.training.talismanOwned).toBe(1);

    // ref: 审计 P1-1 — 战魂（practice）是非元宝资源，兑换不得写入元宝消费返利账本
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);

    // ref: 审计 P1-6 + data/tables/seed/quests-parity.json quest 2006（condition_type=39，condition_param1=2000）：
    // 成功兑换实际消耗 1000 战魂 → 任务进度 +1000（失败/校验拒绝时不累计）
    const progressRows = async () =>
      app.context.db.db
        .select()
        .from(playerQuests)
        .where(and(eq(playerQuests.playerId, playerId), eq(playerQuests.questId, '2006')));
    const afterExchange = await progressRows();
    expect(afterExchange).toHaveLength(1);
    expect(afterExchange[0]?.progress).toBe(1000);

    // 数量越界（quantity=11）失败的兑换不得累计任务 39 事件
    const invalidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 11 },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json().code).toBe('VALIDATION_ERROR');
    expect((await progressRows())[0]?.progress).toBe(1000);

    // 再次成功兑换 quantity=1（战魂余额 1000 → 0）：再次上报 39 事件 1000，进度封顶于目标值
    // ref: packages/shared/src/formulas/quests.ts questTargetFromCondition = condition_param1 = 1000
    const secondRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 1 },
    });
    expect(secondRes.statusCode, secondRes.body).toBe(200);
    const secondExchanged = Wave6cTalismanExchangeResultSchema.parse(secondRes.json());
    expect(secondExchanged.costPaid).toBe(1000);
    expect(secondExchanged.received).toBe(1);
    expect(secondExchanged.training.practiceBalance).toBe(0);
    expect(secondExchanged.training.talismanOwned).toBe(2);
    expect((await progressRows())[0]?.progress).toBe(1000);

    // 战魂余额 0 时兑换失败（INSUFFICIENT_RESOURCES）不得累计 39 事件、不得发符
    const brokeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 1 },
    });
    expect(brokeRes.statusCode).toBe(400);
    expect(brokeRes.json().code).toBe('INSUFFICIENT_RESOURCES');
    expect((await progressRows())[0]?.progress).toBe(1000);

    // ref: 道具真实入库（inventory item_training_talisman 数量 1）
    await app.context.db.withTransaction(async (tx) => {
      const row = await createRepositories(tx).inventory.findByPlayerItem(
        playerId,
        'item_training_talisman',
        0,
      );
      expect(row?.quantity).toBe(2);
    });
  });

  it('P2-7 特训状态读取仅需登录：Lv1 玩家 GET /wp12/training/state 返回 200 与正确免费次数', async () => {
    const { app } = await createTestApp(17);
    const { playerId, headers } = await register(app, 'wave6c_training_lv1');
    const level = await app.context.db.withTransaction(async (tx) => {
      const player = await createRepositories(tx).players.findById(playerId);
      return player?.level ?? -1;
    });
    expect(level).toBe(1);
    // ref: 审计 P2-7 — GET /wp12/training/state 与练功房训练路由一致仅挂登录鉴权（requireAuth），不要求 city-patrol Lv5 解锁
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/training/state', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = Wave6cTrainingStateSchema.parse(stateRes.json());
    // ref: data/tables/seed/wave6c-patrol.json trainingTalisman.freePerDay=3
    expect(state.freePerDay).toBe(3);
    expect(state.freeUsed).toBe(0);
    expect(state.freeRemaining).toBe(3);
    expect(state.talismanOwned).toBe(0);
  });

  it('P2-2 特训符门禁：剩余 1 张符且免费次数用尽时并发两次训练仅 1 次成功，库存不为负且账本为空', async () => {
    const { app, now } = await createTestApp(13);
    const { playerId, headers } = await register(app, 'wave6c_train_race');
    await patchPlayer(app, playerId, { level: 30, copper: 500_000 });
    const mainHeroId = await app.context.db.withTransaction(async (tx) => {
      const heroes = await createRepositories(tx).heroes.listByPlayer(playerId);
      const hero = heroes.find((row) => row.isMainHero) ?? heroes[0];
      if (!hero) throw new Error('register 未生成主将');
      return hero.id;
    });
    const train = () =>
      app.inject({
        method: 'POST',
        url: `/api/v1/heroes/${mainHeroId}/training`,
        headers,
        payload: { action: 'train', slotIndex: 1, templateId: 1, times: 1 },
      });

    // 耗尽每日 3 次免费（ref: wave6c-patrol.json trainingTalisman.freePerDay=3）
    for (let i = 0; i < 3; i += 1) {
      const res = await train();
      expect(res.statusCode, res.body).toBe(200);
    }
    await app.context.db.withTransaction(async (tx) => {
      await applyRewards(
        createRepositories(tx),
        app.context.tables,
        playerId,
        [{ type: 'ITEM', itemId: 'item_training_talisman', amount: 1 }],
        now.value,
      );
    });

    // ref: 审计 P2-2 — 门禁在玩家行锁内读写库存/计数，扣减为条件式相对原子更新（quantity >= N）；
    // 1 张符并发 2 次训练只能 1 次成功，另 1 次 INSUFFICIENT_RESOURCES
    const results = await Promise.all([train(), train()]);
    const statuses = results.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(statuses).toEqual([200, 400]);
    const failed = results.find((res) => res.statusCode === 400)!;
    expect(failed.json().code).toBe('INSUFFICIENT_RESOURCES');
    const succeeded = results.find((res) => res.statusCode === 200)!;
    expect(Wp9TrainingResponseSchema.parse(succeeded.json()).heroExpGained).toBeGreaterThan(0);

    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/training/state', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = Wave6cTrainingStateSchema.parse(stateRes.json());
    expect(state.talismanOwned).toBe(0);
    expect(state.freeUsed).toBe(3);
    expect(state.freeRemaining).toBe(0);
    const inv = await app.context.db.withTransaction(async (tx) =>
      createRepositories(tx).inventory.findByPlayerItem(playerId, 'item_training_talisman', 0),
    );
    expect(inv?.quantity ?? 0).toBe(0);
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);
  });

  it('P2-4 特训符配置与道具描述：无未消费字段 practiceReward/sourceQuestId，道具描述如实且不提任务 2006', async () => {
    // ref: 审计 P2-4 — 删除无消费方的 practiceReward 与 2006 来源字段；items.json 描述如实
    const trainingCfg = DEFAULT_CONFIG.trainingTalisman as unknown as Record<string, unknown>;
    expect('practiceReward' in trainingCfg).toBe(false);
    expect('sourceQuestId' in trainingCfg).toBe(false);
    const itemsPath = path.resolve(HERE, '../../../../data/tables/seed/items.json');
    const items = JSON.parse(readFileSync(itemsPath, 'utf8')) as Array<Record<string, unknown>>;
    const item = items.find((row) => row.id === 'item_training_talisman');
    expect(item).toBeDefined();
    const description = String(item?.description ?? '');
    expect(description).toContain('每日免费特训次数用完后消耗');
    expect(description).toContain('战魂兑换');
    expect(description).not.toContain('任务');
    expect(description).not.toContain('2006');
  });

  it('P1-1 消费返利账本仅记元宝：非元宝兑换/购槽不增消费也不可领档；元宝消费达档后可领且不可重复领', async () => {
    const { app } = await createTestApp(5);
    if (!app.hasRoute({ method: 'GET', url: '/api/v1/events/liveops/state' })) {
      await app.register(p97MonetizationEventsRoutes, { prefix: '/api/v1' });
    }
    const { playerId, headers } = await register(app, 'wave6c_p11_rebate');
    await patchPlayer(app, playerId, { level: 10, copper: 1000, gold: 500 });
    await setHeroCurrencies(app, playerId, 12000, INITIAL_MAIN_HERO_DIVINE_SOUL);

    // 非元宝消费 1：真实接口兑换 10 张特训符，扣 10000 战魂（wave6c-patrol.json trainingTalisman.exchange 1000:1, maxPerCall=10）
    const exchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 10 },
    });
    expect(exchangeRes.statusCode, exchangeRes.body).toBe(200);
    const exchanged = Wave6cTalismanExchangeResultSchema.parse(exchangeRes.json());
    expect(exchanged.costPaid).toBe(10000);
    expect(exchanged.received).toBe(10);

    // 非元宝消费 2：真实接口用铜钱购买巡查槽位 1（50 铜钱）
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/patrol/slots/buy',
      headers,
      payload: { slot: 1 },
    });
    expect(buyRes.statusCode, buyRes.body).toBe(200);

    // ref: 审计 P1-1 — 非元宝资源（战魂/道具、铜钱）不得写入元宝消费返利账本
    expect(await readConsumeLedger(app, playerId)).toHaveLength(0);
    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/events/liveops/state', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);
    const state = P97LiveOpsStateResponseSchema.parse(stateRes.json());
    expect(state.wallet.periodConsumeUnits).toBe(0);
    expect(state.wallet.periodConsumeCount).toBe(0);

    // ref: data/tables/seed/p97-monetization-events.json consume_activity_templates[0].require_consume=200
    const deniedClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(deniedClaim.statusCode).toBe(400);
    expect(deniedClaim.json().code).toBe('PREREQUISITE_NOT_MET');

    // ref: data/tables/seed/p97-monetization-events.json groupon_new_templates（已解码）groupon_type=3 档位 self_need_num 2/3（上限 3，可助力 2 次）；
    // p97-monetization-events.ts P97_GROUPON_JOIN_GOLD_COST=100：2 次真实元宝消费累计 200 达 consume_activity_templates 第 1 档
    for (let i = 0; i < 2; i += 1) {
      const joinRes = await app.inject({
        method: 'POST',
        url: '/api/v1/events/liveops/groupon/join',
        headers,
        payload: { grouponType: 3 },
      });
      expect(joinRes.statusCode, joinRes.body).toBe(200);
    }
    const afterRes = await app.inject({ method: 'GET', url: '/api/v1/events/liveops/state', headers });
    expect(afterRes.statusCode, afterRes.body).toBe(200);
    const afterState = P97LiveOpsStateResponseSchema.parse(afterRes.json());
    expect(afterState.wallet.periodConsumeUnits).toBe(200);
    expect(afterState.wallet.periodConsumeCount).toBe(2);

    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(claimRes.statusCode, claimRes.body).toBe(200);
    P97ActionResponseSchema.parse(claimRes.json());

    // ref: 重复领取同一档 → 409 EVENT_ALREADY_CLAIMED
    const dupClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(dupClaim.statusCode).toBe(409);
    expect(dupClaim.json().code).toBe('EVENT_ALREADY_CLAIMED');
  });

  it('P1-1 账本口径过滤：历史非元宝行不计入钱包/返利档位，唯 spend_kind=gold 元宝行计入', async () => {
    const { app } = await createTestApp(6);
    if (!app.hasRoute({ method: 'GET', url: '/api/v1/events/liveops/state' })) {
      await app.register(p97MonetizationEventsRoutes, { prefix: '/api/v1' });
    }
    const { playerId, headers } = await register(app, 'wave6c_p11_ledger_filter');
    const now = app.context.now();
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md P-05（消费返利只统计真实元宝消耗）；
    // audit/bugs/2026-12-29-phase10-wave6c-bugfix-review-audit.md P1-1（consumeStatsInTx / claimConsumeRank 必须过滤 spendKind）
    // 防御性夹具：模拟历史遗留的非元宝消耗行（战魂特训/铜钱购槽），金额远高于返利第 1 档门槛 200 元宝。
    await app.context.db.db.insert(p97PlayerConsumeLedger).values([
      {
        id: 'legacy-non-gold-practice',
        playerId,
        amount: 10000,
        spendKind: 'practice',
        productKind: 'practice',
        productRefId: 'training-talisman',
        idempotencyKey: 'legacy:practice:10000',
        createdAt: now,
      },
      {
        id: 'legacy-non-gold-copper',
        playerId,
        amount: 50,
        spendKind: 'copper',
        productKind: 'slot',
        productRefId: 'patrol-slot-1',
        idempotencyKey: 'legacy:copper:50',
        createdAt: now,
      },
    ]);

    // 非元宝行全部被过滤：钱包消费口径与返利档位判定均为 0
    const nonGoldStateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/liveops/state',
      headers,
    });
    expect(nonGoldStateRes.statusCode, nonGoldStateRes.body).toBe(200);
    const nonGoldState = P97LiveOpsStateResponseSchema.parse(nonGoldStateRes.json());
    expect(nonGoldState.wallet.consumeUnits).toBe(0);
    expect(nonGoldState.wallet.periodConsumeUnits).toBe(0);
    expect(nonGoldState.wallet.periodConsumeCount).toBe(0);
    expect(nonGoldState.wallet.dayConsumeUnits).toBe(0);
    expect(nonGoldState.wallet.dayConsumeCount).toBe(0);
    const nonGoldClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(nonGoldClaim.statusCode).toBe(400);
    expect(nonGoldClaim.json().code).toBe('PREREQUISITE_NOT_MET');

    // ref: data/tables/seed/p97-monetization-events.json consume_activity_templates[0].require_consume=200
    // 元宝消费 100：精确计入 1 笔 100 单位，但未达第 1 档 200 仍拒绝领取
    await app.context.db.db.insert(p97PlayerConsumeLedger).values({
      id: 'gold-row-1',
      playerId,
      amount: 100,
      spendKind: 'gold',
      productKind: 'groupon',
      productRefId: 'groupon-10-1',
      idempotencyKey: 'gold:100:1',
      createdAt: now,
    });
    const halfStateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/liveops/state',
      headers,
    });
    expect(halfStateRes.statusCode, halfStateRes.body).toBe(200);
    const halfState = P97LiveOpsStateResponseSchema.parse(halfStateRes.json());
    expect(halfState.wallet.consumeUnits).toBe(100);
    expect(halfState.wallet.periodConsumeUnits).toBe(100);
    expect(halfState.wallet.periodConsumeCount).toBe(1);
    expect(halfState.wallet.dayConsumeUnits).toBe(100);
    expect(halfState.wallet.dayConsumeCount).toBe(1);
    const halfClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(halfClaim.statusCode).toBe(400);
    expect(halfClaim.json().code).toBe('PREREQUISITE_NOT_MET');

    // 再记 1 笔元宝消费 100：合计 2 笔 200 单位，达到第 1 档门槛可领取（非元宝的 10000 仍未混入）
    await app.context.db.db.insert(p97PlayerConsumeLedger).values({
      id: 'gold-row-2',
      playerId,
      amount: 100,
      spendKind: 'gold',
      productKind: 'groupon',
      productRefId: 'groupon-10-2',
      idempotencyKey: 'gold:100:2',
      createdAt: now,
    });
    const fullStateRes = await app.inject({
      method: 'GET',
      url: '/api/v1/events/liveops/state',
      headers,
    });
    expect(fullStateRes.statusCode, fullStateRes.body).toBe(200);
    const fullState = P97LiveOpsStateResponseSchema.parse(fullStateRes.json());
    expect(fullState.wallet.consumeUnits).toBe(200);
    expect(fullState.wallet.periodConsumeUnits).toBe(200);
    expect(fullState.wallet.periodConsumeCount).toBe(2);
    expect(fullState.wallet.dayConsumeUnits).toBe(200);
    expect(fullState.wallet.dayConsumeCount).toBe(2);
    const fullClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/events/liveops/consume-activity/claim',
      headers,
      payload: { tierId: 1 },
    });
    expect(fullClaim.statusCode, fullClaim.body).toBe(200);
    P97ActionResponseSchema.parse(fullClaim.json());
  });
});

describe('Wave 6C T6C-2 商店黑市刷新与限购', () => {
  it('黑市确定性：同 rollSeed 状态查询两次一致；同种子两实例产出同一黑市货架与折扣价', async () => {
    useTempConfig((config) => {
      config.blackMarket = {
        enabled: true,
        trigger: 'shop-refresh',
        discountRate: 0.8,
        stockLimit: 2,
        refreshHours: 24,
        triggerRate: 1,
        shelfSize: 2,
      };
    });
    const first = await createTestApp(123);
    const second = await createTestApp(123);
    const a = await register(first.app, 'wave6c_black_det');
    const b = await register(second.app, 'wave6c_black_det');

    const getCatalog = async (app: FastifyInstance, headers: Record<string, string>) => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
      expect(res.statusCode, res.body).toBe(200);
      return Wp7ShopCatalogResponseSchema.parse(res.json());
    };
    const catA1 = await getCatalog(first.app, a.headers);
    const catA2 = await getCatalog(first.app, a.headers);
    const catB = await getCatalog(second.app, b.headers);

    // ref: data/tables/seed/wave6c-patrol.json blackMarket（triggerRate=1 必触发，discountRate 0.8，stockLimit 2，shelfSize 2）
    expect(catA1.blackMarket).toBeDefined();
    const bm = catA1.blackMarket!;
    expect(bm.active).toBe(true);
    expect(bm.discountRate).toBe(0.8);
    expect(bm.stockLimit).toBe(2);
    expect(bm.refreshHours).toBe(24);
    expect(bm.offers.length).toBeGreaterThanOrEqual(1);
    expect(bm.offers.length).toBeLessThanOrEqual(2);
    // ref: 任务单 T6C-2「价格服务端权威核算」；自设取整规则 ceil(原价 × discountRate)，下限 1（交付报告登记）
    for (const offer of bm.offers) {
      expect(offer.originalCost.length).toBe(offer.cost.length);
      offer.cost.forEach((grant, index) => {
        const original = offer.originalCost[index]!;
        expect(grant.kind).toBe(original.kind);
        expect(grant.amount).toBe(Math.max(1, Math.ceil(original.amount * 0.8)));
      });
      expect(offer.stockLimit).toBe(2);
      expect(offer.purchased).toBe(0);
      expect(offer.remaining).toBe(2);
      expect(offer.soldOut).toBe(false);
    }
    // ref: 同一 list/get 状态查询确定性：两次响应完全一致
    expect(catA2.blackMarket).toEqual(bm);
    // ref: 相同种子实例产生相同 rollSeed 与黑市货架
    expect(catB.blackMarket?.rollSeed).toBe(bm.rollSeed);
    expect(catB.blackMarket?.offers).toEqual(bm.offers);
  });

  it('黑市折扣购买：按折扣价扣费、限购库存递减、售罄/超额拒绝、requestId 幂等重放', async () => {
    useTempConfig((config) => {
      config.blackMarket = {
        enabled: true,
        trigger: 'shop-refresh',
        discountRate: 0.8,
        stockLimit: 2,
        refreshHours: 24,
        triggerRate: 1,
        shelfSize: 2,
      };
    });
    const { app } = await createTestApp(123);
    const { playerId, headers } = await register(app, 'wave6c_black_buyer');

    const catRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
    expect(catRes.statusCode, catRes.body).toBe(200);
    const catalog = Wp7ShopCatalogResponseSchema.parse(catRes.json());
    const bm = catalog.blackMarket!;
    expect(bm.active).toBe(true);
    const target = bm.offers[0]!;
    await fundForCosts(app, playerId, target.cost);

    // 购买前钱包基准
    const preRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
    const preWallet = Wp7ShopCatalogResponseSchema.parse(preRes.json()).wallet;

    // ref: T6C-2 购买折扣商品按 cost（折扣价 × 数量）结算、奖励按 rewards 发放
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: target.offerId, requestId: 'wave6c-bm-buy-0001' },
    });
    expect(buyRes.statusCode, buyRes.body).toBe(200);
    const bought = Wp7BuyResponseSchema.parse(buyRes.json());
    expect(bought.offerId).toBe(target.offerId);
    expect(bought.quantity).toBe(1);
    expect(bought.cost).toEqual(target.cost);
    expect(bought.rewards).toEqual(target.rewards);
    expect(bought.purchasedToday).toBe(1);
    expect(bought.remainingToday).toBe(1);
    for (const grant of target.cost) {
      expect(walletAmount(bought.wallet, grant)).toBe(walletAmount(preWallet, grant) - grant.amount);
    }
    for (const grant of target.rewards) {
      if (grant.kind !== 'ITEM') {
        expect(walletAmount(bought.wallet, grant)).toBe(walletAmount(preWallet, grant) + grant.amount);
      }
    }
    const afterBuyOffer = bought.blackMarket?.offers.find((item) => item.offerId === target.offerId);
    expect(afterBuyOffer?.purchased).toBe(1);
    expect(afterBuyOffer?.remaining).toBe(1);
    expect(afterBuyOffer?.soldOut).toBe(false);

    // ref: 同 requestId 幂等重放：不二次扣费/扣限购
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: target.offerId, requestId: 'wave6c-bm-buy-0001' },
    });
    expect(replayRes.statusCode, replayRes.body).toBe(200);
    const replayed = Wp7BuyResponseSchema.parse(replayRes.json());
    expect(replayed.idempotentReplay).toBe(true);
    expect(replayed.purchaseId).toBe(bought.purchaseId);
    expect(replayed.wallet).toEqual(bought.wallet);

    // ref: 剩余限购 1，quantity=2 超额拒绝 409 SHOP_LIMIT_REACHED（不扣费）
    const overRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: target.offerId, quantity: 2, requestId: 'wave6c-bm-buy-0002' },
    });
    expect(overRes.statusCode).toBe(409);
    expect(overRes.json().code).toBe('SHOP_LIMIT_REACHED');

    // ref: 第 2 件购买成功 → purchased=2, remaining=0, soldOut=true
    const secondRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: target.offerId, requestId: 'wave6c-bm-buy-0003' },
    });
    expect(secondRes.statusCode, secondRes.body).toBe(200);
    const secondBought = Wp7BuyResponseSchema.parse(secondRes.json());
    expect(secondBought.purchasedToday).toBe(2);
    expect(secondBought.remainingToday).toBe(0);
    const soldOutOffer = secondBought.blackMarket?.offers.find((item) => item.offerId === target.offerId);
    expect(soldOutOffer?.soldOut).toBe(true);
    expect(soldOutOffer?.remaining).toBe(0);
    for (const grant of target.cost) {
      expect(walletAmount(secondBought.wallet, grant)).toBe(
        walletAmount(bought.wallet, grant) - grant.amount,
      );
    }

    // ref: 售罄后再次购买拒绝 409 SHOP_LIMIT_REACHED
    const soldOutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: target.offerId, requestId: 'wave6c-bm-buy-0004' },
    });
    expect(soldOutRes.statusCode).toBe(409);
    expect(soldOutRes.json().code).toBe('SHOP_LIMIT_REACHED');

    // ref: 状态查询返回黑市访问信息（offers 中该商品售罄）
    const afterRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
    const afterCatalog = Wp7ShopCatalogResponseSchema.parse(afterRes.json());
    const afterOffer = afterCatalog.blackMarket?.offers.find((item) => item.offerId === target.offerId);
    expect(afterOffer?.soldOut).toBe(true);
    expect(afterOffer?.remaining).toBe(0);
  });

  it('黑市刷新：刷新后产出新 rollSeed 与折扣货架，相同 requestId 幂等重放', async () => {
    useTempConfig((config) => {
      config.blackMarket = {
        enabled: true,
        trigger: 'shop-refresh',
        discountRate: 0.8,
        stockLimit: 2,
        refreshHours: 24,
        triggerRate: 1,
        shelfSize: 2,
      };
    });
    const { app } = await createTestApp(321);
    const { headers } = await register(app, 'wave6c_black_refresh');

    const beforeRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
    const before = Wp7ShopCatalogResponseSchema.parse(beforeRes.json());
    expect(before.blackMarket?.active).toBe(true);

    // ref: T6C-2 刷新时触发黑市确定性产出（refreshCount 1、新 rollSeed、折扣货架）
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/refresh',
      headers,
      payload: { requestId: 'wave6c-bm-refresh-0001' },
    });
    expect(refreshRes.statusCode, refreshRes.body).toBe(200);
    const refreshed = Wp7ShopActionResponseSchema.parse(refreshRes.json());
    const bm = refreshed.catalog.blackMarket;
    expect(bm).toBeDefined();
    expect(bm?.active).toBe(true);
    expect(bm?.refreshCount).toBe(1);
    expect(bm?.rollSeed).not.toBe(before.blackMarket?.rollSeed);
    expect(bm?.offers.length).toBeGreaterThanOrEqual(1);
    for (const offer of bm?.offers ?? []) {
      expect(offer.purchased).toBe(0);
      expect(offer.remaining).toBe(2);
      offer.cost.forEach((grant, index) => {
        expect(grant.amount).toBe(Math.max(1, Math.ceil(offer.originalCost[index]!.amount * 0.8)));
      });
    }

    // ref: 相同 requestId 幂等重放：返回同一刷新结果且不重复刷新
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/refresh',
      headers,
      payload: { requestId: 'wave6c-bm-refresh-0001' },
    });
    expect(replayRes.statusCode, replayRes.body).toBe(200);
    const replayed = Wp7ShopActionResponseSchema.parse(replayRes.json());
    expect(replayed.idempotentReplay).toBe(true);
    expect(replayed.catalog.blackMarket).toEqual(bm);
  });

  it('配置缺失 fail-closed：黑市字段不返回且保持原有商店/巡查行为', async () => {
    process.env.WAVE6C_PATROL_FILE = path.join(os.tmpdir(), `wave6c-missing-${Date.now()}.json`);
    clearWave6cPatrolConfigCache();
    const { app } = await createTestApp(9);
    const { headers } = await register(app, 'wave6c_black_fallback');
    await patchPlayer(app, (await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers,
    })).json().player.id, { level: 10 });

    // ref: T6C-2 配置缺失不激活黑市，目录响应不含 blackMarket（向后兼容）
    const catRes = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
    expect(catRes.statusCode, catRes.body).toBe(200);
    const catalog = Wp7ShopCatalogResponseSchema.parse(catRes.json());
    expect(catalog.blackMarket).toBeUndefined();
    expect(Array.isArray(catalog.offers)).toBe(true);
    expect('blackMarket' in (catRes.json() as Record<string, unknown>)).toBe(false);

    // ref: 配置缺失时巡查状态不附带 Wave 6C 字段（旧行为）
    const patrolRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/patrol', headers });
    expect(patrolRes.statusCode, patrolRes.body).toBe(200);
    const patrolBody = patrolRes.json() as Record<string, unknown>;
    expect(patrolBody.patrolSlots).toBeUndefined();
    expect(patrolBody.training).toBeUndefined();

    // ref: 配置缺失时购买黑市商品不可用（SHOP_ITEM_UNAVAILABLE 或 NOT_FOUND）
    const buyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: 'black:missing', requestId: 'wave6c-bm-missing-0001' },
    });
    expect([400, 404]).toContain(buyRes.statusCode);
  });

  it('P2-5 黑市周期：refreshHours=6 驱动 expiresAt/换货/限购重置，跨周期后旧商品拒绝购买、新周期重新可购', async () => {
    useTempConfig((config) => {
      config.blackMarket = {
        enabled: true,
        trigger: 'shop-refresh',
        discountRate: 0.8,
        stockLimit: 1,
        refreshHours: 6,
        triggerRate: 1,
        shelfSize: 3,
      };
    });
    const { app, now } = await createTestApp(321);
    const { playerId, headers } = await register(app, 'wave6c_black_cycle');
    const periodMs = 6 * 3_600_000;
    const expectedPeriodIndex = Math.floor(now.value / periodMs);
    const expectedExpiresAt = (expectedPeriodIndex + 1) * periodMs;
    const readBlackMarket = async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/shop/mystery', headers });
      expect(res.statusCode, res.body).toBe(200);
      const catalog = Wp7ShopCatalogResponseSchema.parse(res.json());
      expect(catalog.blackMarket).toBeDefined();
      return catalog.blackMarket!;
    };

    // ref: 审计 P2-5 — 周期 start=floor(now/periodMs)*periodMs、expiresAt=start+periodMs，恒有 now<expiresAt
    expect(now.value).toBeLessThan(expectedExpiresAt);
    const before = await readBlackMarket();
    expect(before.active).toBe(true);
    expect(before.refreshHours).toBe(6);
    expect(before.dateKey).toBe(`cycle-${expectedPeriodIndex}`);
    expect(before.expiresAt).toBe(expectedExpiresAt);
    expect(before.offers.length).toBeGreaterThanOrEqual(1);
    const oldTarget = before.offers[0]!;
    await fundForCosts(app, playerId, oldTarget.cost);

    // 本周期内买满限购（stockLimit=1 → 售罄）
    const buyOldRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: oldTarget.offerId, requestId: 'wave6c-cycle-old-0001' },
    });
    expect(buyOldRes.statusCode, buyOldRes.body).toBe(200);
    const boughtOld = Wp7BuyResponseSchema.parse(buyOldRes.json());
    const soldOld = boughtOld.blackMarket?.offers.find((offer) => offer.offerId === oldTarget.offerId);
    expect(soldOld?.purchased).toBe(1);
    expect(soldOld?.remaining).toBe(0);
    expect(soldOld?.soldOut).toBe(true);
    // 同一周期内重复查询：周期与售罄状态稳定，now 仍早于 expiresAt
    const samePeriod = await readBlackMarket();
    expect(samePeriod.expiresAt).toBe(expectedExpiresAt);
    expect(samePeriod.offers.find((offer) => offer.offerId === oldTarget.offerId)?.soldOut).toBe(true);
    expect(now.value).toBeLessThan(samePeriod.expiresAt);

    // 跨周期边界：now 推进到上一周期结束时刻（PeriodIndex+1 起点）→ 触发换货与限购重置
    now.value = expectedExpiresAt;
    const after = await readBlackMarket();
    expect(after.dateKey).toBe(`cycle-${expectedPeriodIndex + 1}`);
    expect(after.expiresAt).toBe(expectedExpiresAt + periodMs);
    expect(now.value).toBeLessThan(after.expiresAt);
    expect(after.offers.length).toBeGreaterThanOrEqual(1);
    expect(after.offers.every((offer) => offer.offerId !== oldTarget.offerId)).toBe(true);
    expect(after.offers.every((offer) => offer.purchased === 0 && offer.remaining === 1 && !offer.soldOut)).toBe(true);

    // 旧周期 offerId 在当前周期购买被拒（NOT_FOUND）
    const buyOldAfter = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: oldTarget.offerId, requestId: 'wave6c-cycle-old-0002' },
    });
    expect(buyOldAfter.statusCode).toBe(404);
    expect(buyOldAfter.json().code).toBe('NOT_FOUND');

    // 新周期限购已重置：同模板新 offerId 可购买成功并再次售罄
    const newTarget = after.offers[0]!;
    const buyNewRes = await app.inject({
      method: 'POST',
      url: '/api/v1/shop/mystery/buy',
      headers,
      payload: { offerId: newTarget.offerId, requestId: 'wave6c-cycle-new-0001' },
    });
    expect(buyNewRes.statusCode, buyNewRes.body).toBe(200);
    const boughtNew = Wp7BuyResponseSchema.parse(buyNewRes.json());
    const soldNew = boughtNew.blackMarket?.offers.find((offer) => offer.offerId === newTarget.offerId);
    expect(soldNew?.purchased).toBe(1);
    expect(soldNew?.remaining).toBe(0);
    expect(soldNew?.soldOut).toBe(true);
  });

  it('P1-4 Lv1 玩家也可兑换特训符（门禁与 /wp12/training/state 及 /heroes/:id/training 一致）', async () => {
    const { app } = await createTestApp(13);
    const { playerId, headers } = await register(app, 'wave6c_lv1_exchange');
    await patchPlayer(app, playerId, { level: 1 });
    await setHeroCurrencies(app, playerId, 1000, INITIAL_MAIN_HERO_DIVINE_SOUL);

    const stateRes = await app.inject({ method: 'GET', url: '/api/v1/wp12/training/state', headers });
    expect(stateRes.statusCode, stateRes.body).toBe(200);

    const exchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/wp12/training/talisman/exchange',
      headers,
      payload: { quantity: 1 },
    });
    expect(exchangeRes.statusCode, exchangeRes.body).toBe(200);
    const exchanged = Wave6cTalismanExchangeResultSchema.parse(exchangeRes.json());
    expect(exchanged.costPaid).toBe(1000);
    expect(exchanged.received).toBe(1);
    expect(exchanged.training.talismanOwned).toBe(1);
  });
});
