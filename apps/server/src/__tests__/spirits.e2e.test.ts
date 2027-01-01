import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  CampaignResultResponseSchema,
  PlayerStateResponseSchema,
  ReplayResponseSchema,
  SpiritAscendChallengeResponseSchema,
  SpiritAscendSalaryResponseSchema,
  SpiritFruitOfferResponseSchema,
  SpiritMutationResponseSchema,
  SpiritStateResponseSchema,
  SpiritTrainResponseSchema,
  createSeededRng,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'p9-wp3-spirits-e2e-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 11, 22, 8, 0, 0);

/** 找到一个让 20% 概率首次命中的确定性种子（精魄升级成功验证用）。 */
function findUpgradeSeed(): number {
  for (let seed = 1; seed < 5000; seed += 1) {
    if (createSeededRng(seed).chance(0.2)) return seed;
  }
  throw new Error('unable to find upgrade success seed');
}
const SUCCESS_SEED = findUpgradeSeed();

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => NOW,
    seedGenerator: () => SUCCESS_SEED,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

interface Guest {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function createGuest(app: FastifyInstance, level = 10, topUp = true): Promise<Guest> {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
  expect(res.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  if (level > 1 || topUp) {
    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = ?, copper = ?, gold = ?, stamina = ?, max_stamina = ? WHERE id = ?',
      args: [level, 500_000, 50_000, 500, 500, auth.playerId],
    });
  }
  return { token: auth.token, playerId: auth.playerId, headers: { authorization: `Bearer ${auth.token}` } };
}

function expectStatus(res: { statusCode: number; body: string }, code: number): void {
  if (res.statusCode !== code) {
    throw new Error(`期望 HTTP ${code}，实际 ${res.statusCode}：${res.body}`);
  }
}

describe('Phase 9.5 WP3 — 原版灵兽系统 E2E', () => {
  it('培养升级→满级升阶→龙珠领悟技能→装配 1 号槽→征战战斗与回放', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);

      // 1. 初始状态：25 表配置投影完整，5 槽能量与默认技能就绪
      const initRes = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers });
      expectStatus(initRes, 200);
      const init = SpiritStateResponseSchema.parse(initRes.json());
      expect(init.level).toBe(1);
      expect(init.tier).toBe(1);
      expect(init.beasts).toHaveLength(10);
      expect(init.skillCatalog).toHaveLength(365);
      expect(init.energyLevels).toEqual([1, 1, 1, 1, 1]);
      expect(init.energyCaps).toEqual([11, 11, 11, 11, 11]);
      expect(init.equippedSkillIds).toEqual([2, 3, null, null, null]);
      expect(init.specs).toHaveLength(8);
      expect(init.ascendStages).toHaveLength(25);
      expect(init.fruitTransforms.length).toBeGreaterThanOrEqual(3);

      // 2. 仙果培养：获得经验并自动升级
      const trainRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/train',
        headers: guest.headers,
        payload: { mode: 'NORMAL', count: 1 },
      });
      expectStatus(trainRes, 200);
      const trained = SpiritTrainResponseSchema.parse(trainRes.json());
      // ref: spirit_trainings.json type=1(仙果培养) exp_min=900
      expect(trained.gainedExp).toBeGreaterThanOrEqual(900);
      expect(trained.levelsGained).toBeGreaterThanOrEqual(1);
      expect(trained.state.level).toBeGreaterThan(1);
      expect(trained.state.spiritFruit).toBe(29);

      // 3. 满级升阶（测试夹具把灵兽推进至 100 级临界经验，再通过真实接口培养）
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await repos.spiritStates.update(guest.playerId, { level: 100, exp: 199_990, tier: 1, beastId: 1 });
      });
      const stateBeforeAward = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      const tierRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/train',
        headers: guest.headers,
        payload: { mode: 'NORMAL', count: 1 },
      });
      expectStatus(tierRes, 200);
      const tierUp = SpiritTrainResponseSchema.parse(tierRes.json());
      expect(tierUp.tierUp).toBe(true);
      expect(tierUp.state.tier).toBe(2);
      expect(tierUp.state.level).toBe(1);
      // ref: spirit_beast_awards.json rank=2 money=40000
      expect(tierUp.awards.some((award) => award.type === 'COPPER' && award.amount === 40000)).toBe(true);
      const stateAfterAward = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      );
      expect(stateAfterAward.player.copper - stateBeforeAward.player.copper).toBe(40000);
      expect(tierUp.state.beasts.find((beast) => beast.id === 2)?.unlocked).toBe(true);

      // 4. 切换出战灵兽（保留自身养成进度，不复制属性）
      const deployRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/deploy',
        headers: guest.headers,
        payload: { beastId: 2 },
      });
      expectStatus(deployRes, 200);
      const deployed = SpiritMutationResponseSchema.parse(deployRes.json());
      expect(deployed.state.activeBeastId).toBe(2);
      expect(deployed.state.tierName).toBe('蛟龙');
      expect(deployed.state.tier).toBe(2);

      // 5. 龙珠上供：获得特技经验并领悟技能
      const offerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/fruit/offer',
        headers: guest.headers,
        payload: { fruitType: 1, count: 1 },
      });
      expectStatus(offerRes, 200);
      const offered = SpiritFruitOfferResponseSchema.parse(offerRes.json());
      expect(offered.learnedSkillIds.length).toBeGreaterThanOrEqual(1);
      const learnedId = offered.learnedSkillIds[0]!;
      expect(offered.state.ownedSkillIds).toContain(learnedId);
      expect(offered.state.fruitInventory[0]).toBe(4);
      const learnedSkill = offered.state.skillCatalog.find((skill) => skill.id === learnedId);
      expect(learnedSkill).toBeDefined();
      expect(['FIXED', 'PHYSICAL', 'MAGICAL']).toContain(learnedSkill!.damageKind);
      const specOne = offered.state.specs.find((spec) => spec.specTypeId === 1);
      expect(specOne?.exp).toBeGreaterThan(0);

      // 6. 升级第 1 槽灵格：消耗龙灵提升单槽灵格上限
      const energyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/energy/upgrade',
        headers: guest.headers,
        payload: { slot: 1 },
      });
      expectStatus(energyRes, 200);
      const energy = SpiritMutationResponseSchema.parse(energyRes.json());
      expect(energy.state.energyLevels[0]).toBe(2);
      expect(energy.state.energyCaps[0]).toBe(12);
      expect(energy.state.dragonSoul).toBe(1800);

      // 7. 装配 5 槽技能：新领悟技能放 1 号槽，槽 2 放治疗技能
      const equipRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/skills/equip',
        headers: guest.headers,
        payload: { slots: [learnedId, 3, null, null, null] },
      });
      expectStatus(equipRes, 200);
      const equipped = SpiritMutationResponseSchema.parse(equipRes.json());
      expect(equipped.state.equippedSkillIds).toEqual([learnedId, 3, null, null, null]);

      // 重复槽位应被拒绝
      const duplicateRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/skills/equip',
        headers: guest.headers,
        payload: { slots: [learnedId, learnedId, null, null, null] },
      });
      expect(duplicateRes.statusCode).toBe(400);
      expect(duplicateRes.json().code).toBe('VALIDATION_ERROR');

      // 8. 进征战战斗：战报 rounds[0].spiritActions[0] 命中并结算伤害
      const challengeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/campaign/challenge',
        headers: guest.headers,
        payload: { stageId: 'stage_1_1' },
      });
      expectStatus(challengeRes, 200);
      const battle = CampaignResultResponseSchema.parse(challengeRes.json());
      expect(battle.battleReport).not.toBeNull();
      const report = battle.battleReport!;
      expect(report.rounds[0]?.spiritActions?.length).toBeGreaterThanOrEqual(1);
      const cast = report.rounds[0]!.spiritActions![0]!;
      expect(cast.side).toBe('PLAYER');
      expect(cast.skillId).toBe(learnedId);
      expect(cast.slotIndex).toBe(0);
      expect(cast.targetIds.length).toBeGreaterThan(0);
      expect(cast.events.some((event) => event.kind === 'DAMAGE')).toBe(true);
      expect(report.summary.playerTotalDamage).toBeGreaterThan(0);
      expect(battle.replayId).not.toBeNull();

      // 9. 回放接口完整重演灵兽开场技能
      const replayRes = await app.inject({
        method: 'GET',
        url: `/api/v1/replays/${battle.replayId}`,
        headers: guest.headers,
      });
      expectStatus(replayRes, 200);
      const replay = ReplayResponseSchema.parse(replayRes.json());
      expect(replay.report.rounds[0]?.spiritActions?.[0]?.skillId).toBe(learnedId);
      expect(replay.report.rounds[0]?.spiritActions?.[0]?.side).toBe('PLAYER');
    } finally {
      await app.close();
    }
  });

  it('龙珠转化、购买技能、精魄升级、切换限制与等级解锁门禁', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);
      const init = SpiritStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers })).json(),
      );

      // 龙珠转化：3 号龙珠(2 颗) 以 1:1 转化为 4 号龙珠
      const transform = init.fruitTransforms.find((item) => item.source === 3);
      expect(transform?.target).toBe(4);
      const transformRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/fruit/transform',
        headers: guest.headers,
        payload: { sourceType: 3, count: 1 },
      });
      expectStatus(transformRes, 200);
      const transformed = SpiritMutationResponseSchema.parse(transformRes.json());
      expect(transformed.state.fruitInventory[2]).toBe(init.fruitInventory[2]! - 1);
      expect(transformed.state.fruitInventory[3]).toBe(init.fruitInventory[3]! + 1);

      // 购买可学技能：ref: js-origin SpiritBuySkillUI.cs:233-241/292-307/424-444 → 售价即 spirit_skill.price 原价（id=4 price=20）；spirit_exchanges.price=30 仅用于 SpiritExchangeUI 龙珠兑换
      const buyCandidate = init.skillCatalog
        .filter((skill) => skill.buyable && !skill.owned && skill.comprehendLevel <= 1 && skill.price != null)
        .sort((a, b) => a.id - b.id)[0]!;
      const copperBefore = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      ).player.copper;
      const buyRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/skills/buy',
        headers: guest.headers,
        payload: { skillId: buyCandidate.id },
      });
      expectStatus(buyRes, 200);
      const bought = SpiritMutationResponseSchema.parse(buyRes.json());
      expect(bought.state.ownedSkillIds).toContain(buyCandidate.id);
      const copperAfter = PlayerStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: guest.headers })).json(),
      ).player.copper;
      expect(copperBefore - copperAfter).toBe(buyCandidate.price ?? 0);

      // 不可升级技能：下一阶模板无 need_treasure_level（ref: spirit_skills.json id=163 该字段为空）应拒绝
      const blockedUpgrade = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/skills/upgrade',
        headers: guest.headers,
        payload: { skillId: buyCandidate.id },
      });
      expect(blockedUpgrade.statusCode).toBe(400);
      expect(blockedUpgrade.json().code).toBe('PREREQUISITE_NOT_MET');

      // 可升级链起点技能（ref: spirit_skills.json id=183 → next_id=184，need_treasure_level=1 → 蓝精魄 75）
      await app.context.db.client.execute({
        sql: "UPDATE player_spirit_state SET owned_skills_json = '[1,2,3,183]' WHERE player_id = ?",
        args: [guest.playerId],
      });
      const upgradeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/skills/upgrade',
        headers: guest.headers,
        payload: { skillId: 183 },
      });
      expectStatus(upgradeRes, 200);
      const upgraded = SpiritMutationResponseSchema.parse(upgradeRes.json());
      const upgradedSkill = upgraded.state.skillCatalog.find((skill) => skill.id === 183)!;
      expect(upgradedSkill.upgradeLevel).toBe(1);
      expect(upgraded.state.treasures.find((item) => item.treasureType === 75)?.count).toBe(4);

      // 未解锁的高阶灵兽不可切换
      const lockedDeploy = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/deploy',
        headers: guest.headers,
        payload: { beastId: 5 },
      });
      expect(lockedDeploy.statusCode).toBe(400);
      expect(lockedDeploy.json().code).toBe('PREREQUISITE_NOT_MET');

      // 未达到成长玩法解锁等级（Lv.4）的新账号返回 403
      const lowGuest = await createGuest(app, 1, false);
      const lockedState = await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: lowGuest.headers });
      expect(lockedState.statusCode).toBe(403);
      expect(lockedState.json().code).toBe('PREREQUISITE_NOT_MET');
    } finally {
      await app.close();
    }
  });

  it('龙仙界飞升：顺序挑战、灵兽开场参战、战报落库与每日俸禄防重领', async () => {
    const app = await createTestApp();
    try {
      const guest = await createGuest(app);

      // 越层挑战被拒绝
      const skipRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/ascend/challenge',
        headers: guest.headers,
        payload: { stage: 3 },
      });
      expect(skipRes.statusCode).toBe(400);
      expect(skipRes.json().code).toBe('PREREQUISITE_NOT_MET');

      const challengeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/ascend/challenge',
        headers: guest.headers,
        payload: { stage: 1 },
      });
      expectStatus(challengeRes, 200);
      const challenged = SpiritAscendChallengeResponseSchema.parse(challengeRes.json());
      expect(challenged.battleReport.rounds[0]?.spiritActions?.[0]?.side).toBe('PLAYER');
      expect(challenged.replayId.length).toBeGreaterThan(0);
      expect(challenged.rewards.length).toBeGreaterThanOrEqual(challenged.won ? 1 : 0);

      // 无论首战是否胜利，保证已通关第 1 层用于验证俸禄领取
      if (!challenged.won) {
        await app.context.db.withTransaction(async (tx) => {
          const repos = createRepositories(tx);
          await repos.spiritStates.update(guest.playerId, { ascendStage: 1 });
        });
      } else {
        expect(challenged.state.ascendStage).toBe(1);
      }
      const beforeSalary = SpiritStateResponseSchema.parse(
        (await app.inject({ method: 'GET', url: '/api/v1/spirits/state', headers: guest.headers })).json(),
      );
      const salaryRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/ascend/salary',
        headers: guest.headers,
        payload: {},
      });
      expectStatus(salaryRes, 200);
      const salary = SpiritAscendSalaryResponseSchema.parse(salaryRes.json());
      expect(salary.state.ascendSalaryClaimedToday).toBe(true);
      expect(salary.rewards.length).toBeGreaterThanOrEqual(1);
      expect(salary.state.dragonSoul).toBeGreaterThan(beforeSalary.dragonSoul);

      const repeatRes = await app.inject({
        method: 'POST',
        url: '/api/v1/spirits/ascend/salary',
        headers: guest.headers,
        payload: {},
      });
      expect(repeatRes.statusCode).toBe(409);
      expect(repeatRes.json().code).toBe('CONFLICT');
    } finally {
      await app.close();
    }
  });
});
