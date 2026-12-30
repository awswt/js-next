import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import { getTableConfig as getSqliteTableConfig } from 'drizzle-orm/sqlite-core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  PlayerStateResponseSchema,
  Wp9BondStateResponseSchema,
  Wp9FactionExchangeResponseSchema,
  Wp9FactionStateResponseSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
  Wp9MeditationResponseSchema,
  Wp9MeditationStateResponseSchema,
  Wp9ReputationStateResponseSchema,
  Wp9SalaryClaimResponseSchema,
  Wp9SoulMutationResponseSchema,
  Wp9SoulStateResponseSchema,
  Wp9TalentChallengeResponseSchema,
  Wp9TalentStateResponseSchema,
  Wp9TrainingResponseSchema,
  Wp9TrainingStateResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { getActiveSchemaDialect, setActiveSchemaDialect } from '../db/schema.js';
import {
  getWp9Tables,
  wp9PgTables,
  wp9SqliteTables,
} from '../db/wp9-hero-systems.schema.js';

const JWT_SECRET = 'wp9-hero-systems-e2e-test-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 22, 8, 0, 0);

const apps = new Set<FastifyInstance>();

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function createGuest(app: FastifyInstance) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/guest',
    payload: {},
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  // Ch.75：WP9 武将深度养成路由级等级门禁（Lv.20），测试账号创建后直接拉到门槛等级。
  await app.context.db.client.execute({
    sql: 'UPDATE players SET level = 20 WHERE id = ?',
    args: [auth.playerId],
  });
  return { ...auth, headers: { authorization: `Bearer ${auth.token}` } };
}

async function getHeroes(app: FastifyInstance, headers: Record<string, string>) {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(res.statusCode, res.body).toBe(200);
  return PlayerStateResponseSchema.parse(res.json()).heroes;
}

describe('WP9 武将成长与门派 E2E', () => {
  it('覆盖羁绊/声望俸禄/天赋突破/四色聚魂/练功房/冥想/门派兑换/橙将任务', async () => {
    let currentNow = BASE_TIME;
    const app = await buildApp({
      logger: false,
      databaseUrl: ':memory:',
      jwtSecret: JWT_SECRET,
      now: () => currentNow,
      seedGenerator: () => 1,
      authRateLimit: false,
      redisUrl: null,
    });
    apps.add(app);
    const guest = await createGuest(app);
    const headers = guest.headers;
    const playerId = guest.playerId;
    const heroes = await getHeroes(app, headers);
    const mainHero = heroes.find((hero) => hero.isMainHero) ?? heroes[0]!;
    const secondHero = heroes.find((hero) => hero.id !== mainHero.id) ?? mainHero;

    // 1) 羁绊：拥有同组全部成员后自动生效并抬升战力。
    const powerBefore = PlayerStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
    ).player.combatPower;
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.heroes.createMany([
        {
          id: randomUUID(),
          playerId,
          templateId: 'hero_gen_18',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: currentNow,
          updatedAt: currentNow,
        },
        {
          id: randomUUID(),
          playerId,
          templateId: 'hero_gen_19',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: currentNow,
          updatedAt: currentNow,
        },
      ]);
    });
    const bondRes = await app.inject({
      method: 'GET',
      url: `/api/v1/heroes/${mainHero.id}/bond`,
      headers,
    });
    expect(bondRes.statusCode, bondRes.body).toBe(200);
    const bond = Wp9BondStateResponseSchema.parse(bondRes.json());
    // ref: 已解码 seed wp9-hero-systems.json general_groups：idgen 18/19 属于 idgroup=20（原未解码值 40 已除以 2）。
    expect(bond.activeGroupIds).toContain(20);
    // ref: js-origin/source/Assembly-CSharp-firstpass/Database/FormGeneral.cs:665-678（type 4=Attack 物攻固定值，type 10=Crit 暴击百分比 /100）
    // ref: 已解码 seed wp9-hero-systems.json general_group_bonuss id=20：param1_type=4(param1=200)→flat ATK=200，param2_type=10(param2=6)→critRateBonus=0.06。
    expect(bond.activeBonuses.percentage.defPct).toBe(0);
    expect(bond.activeBonuses.percentage.critRateBonus).toBe(0.06);
    expect(bond.activeBonuses.flat).toContainEqual({ stat: 'ATK', value: 200 });
    const powerAfterBond = PlayerStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
    ).player.combatPower;
    expect(powerAfterBond).toBeGreaterThan(powerBefore);

    // 2) 声望/官职俸禄：唯一领取与重复领取拦截。
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.players.update(playerId, {
        copper: 5_000_000,
        gold: 2_000,
        level: 100,
        updatedAt: currentNow,
      });
      await repos.heroes.update(mainHero.id, {
        level: 100,
        star: 10,
        updatedAt: currentNow,
      });
      await repos.wp9.reputation.insert({
        playerId,
        reputation: 1_000,
        lastSalaryDate: null,
        updatedAt: currentNow,
      });
      await repos.p5.fragments.add(playerId, mainHero.templateId, 2_000, currentNow);
    });
    const repRes = await app.inject({
      method: 'GET',
      url: '/api/v1/reputation/salary',
      headers,
    });
    expect(repRes.statusCode, repRes.body).toBe(200);
    const reputation = Wp9ReputationStateResponseSchema.parse(repRes.json());
    expect(reputation.rank.name).toBe('胥徒');
    expect(reputation.salaryClaimedToday).toBe(false);
    const salaryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/reputation/salary',
      headers,
      payload: {},
    });
    expect(salaryRes.statusCode, salaryRes.body).toBe(200);
    const salary = Wp9SalaryClaimResponseSchema.parse(salaryRes.json());
    expect(salary.claimed).toBe(true);
    expect(salary.amount).toBe(reputation.salaryAmount);
    const duplicateSalary = await app.inject({
      method: 'POST',
      url: '/api/v1/reputation/salary',
      headers,
      payload: {},
    });
    expect(duplicateSalary.statusCode).toBe(409);
    expect(duplicateSalary.json().code).toBe('EVENT_ALREADY_CLAIMED');

    // 3) 天赋突破：消耗真实铜钱/碎片，复用 simulateBattle 并落库阶数。
    const talentBefore = Wp9TalentStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/heroes/${mainHero.id}/talent`,
          headers,
        })
      ).json(),
    );
    expect(talentBefore.rank).toBe(0);
    expect(talentBefore.steps.length).toBeGreaterThan(0);
    const challengeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/heroes/${mainHero.id}/talent`,
      headers,
      payload: {},
    });
    expect(challengeRes.statusCode, challengeRes.body).toBe(200);
    const challenge = Wp9TalentChallengeResponseSchema.parse(challengeRes.json());
    expect(challenge.won).toBe(true);
    expect(challenge.rankAfter).toBe(1);
    expect(challenge.battleReport.summary.winnerSide).toBe('PLAYER');
    expect(challenge.reputationGained).toBeGreaterThan(0);
    // R3-C：天赋突破真实出战配置关卡敌方（hero_battle_stages/hero_stage_lineups 派生）。
    expect(challenge.stageKey).toBe('campaign:319:5');
    expect(challenge.enemies).toHaveLength(1);
    expect(challenge.enemies[0]?.name).toBe('乱世战神');

    // 4) 四色将魂：免费聚魂 → 聚魂成长 → 蓝换红，每次转换留痕。
    const soulRes = await app.inject({
      method: 'GET',
      url: `/api/v1/heroes/${mainHero.id}/soul`,
      headers,
    });
    expect(soulRes.statusCode, soulRes.body).toBe(200);
    const soulInitial = Wp9SoulStateResponseSchema.parse(soulRes.json());
    // ref: 已解码 seed wp9-hero-systems.json general_recruit_costs.idcost_type 真值（蓝 3 / 紫 4 / 橙 5 / 红 6）；与 shared getRecruitCosts 契约测试一致。
    expect(soulInitial.recruitCosts).toEqual({ blue: 3, purple: 4, orange: 5, red: 6 });
    const harvestRes = await app.inject({
      method: 'POST',
      url: '/api/v1/soul/harvest',
      headers,
      payload: { heroId: mainHero.id },
    });
    expect(harvestRes.statusCode, harvestRes.body).toBe(200);
    const harvested = Wp9SoulMutationResponseSchema.parse(harvestRes.json());
    expect(
      harvested.gained.blue +
        harvested.gained.purple +
        harvested.gained.orange +
        harvested.gained.red,
    ).toBe(1);
    const growRes = await app.inject({
      method: 'POST',
      url: '/api/v1/soul/grow',
      headers,
      payload: { heroId: mainHero.id, color: 'blue', mode: 2 },
    });
    expect(growRes.statusCode, growRes.body).toBe(200);
    const grown = Wp9SoulMutationResponseSchema.parse(growRes.json());
    expect(grown.success).toBe(true);
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp9.souls.update(playerId, mainHero.id, { blue: 12, orange: 3000, updatedAt: currentNow });
    });
    const exchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/soul/exchange',
      headers,
      payload: {
        mode: 'color',
        heroId: mainHero.id,
        fromColor: 'blue',
        toColor: 'red',
        amount: 6,
      },
    });
    expect(exchangeRes.statusCode, exchangeRes.body).toBe(200);
    const exchanged = Wp9SoulMutationResponseSchema.parse(exchangeRes.json());
    expect(exchanged.gained.red).toBeGreaterThan(0);
    expect(exchanged.state.transforms.some((row) => row.targetColor === 'red')).toBe(true);
    const skillExchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/soul/exchange',
      headers,
      payload: { mode: 'skill', heroId: mainHero.id, exchangeId: 2 },
    });
    expect(skillExchangeRes.statusCode, skillExchangeRes.body).toBe(200);
    expect(Wp9SoulMutationResponseSchema.parse(skillExchangeRes.json()).state.skillPoints).toBe(240);

    // 5) 练功房：训练真实写入武将经验，付费槽位可解锁。
    const training = Wp9TrainingStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/heroes/${mainHero.id}/training`,
          headers,
        })
      ).json(),
    );
    expect(training.slots).toHaveLength(5);
    const trainRes = await app.inject({
      method: 'POST',
      url: `/api/v1/heroes/${mainHero.id}/training`,
      headers,
      payload: { action: 'train', slotIndex: 1, templateId: 1, times: 2 },
    });
    expect(trainRes.statusCode, trainRes.body).toBe(200);
    const trained = Wp9TrainingResponseSchema.parse(trainRes.json());
    expect(trained.heroExpGained).toBeGreaterThan(0);
    const buySlotRes = await app.inject({
      method: 'POST',
      url: `/api/v1/heroes/${mainHero.id}/training`,
      headers,
      payload: { action: 'buy-slot', slotIndex: 2 },
    });
    expect(buySlotRes.statusCode, buySlotRes.body).toBe(200);
    expect(
      Wp9TrainingResponseSchema.parse(buySlotRes.json()).state.slots.find((slot) => slot.slot === 2)
        ?.unlocked,
    ).toBe(true);

    // 6) 冥想与巡查：离线经验/每日巡查唯一领取。
    await app.inject({ method: 'GET', url: '/api/v1/meditation', headers });
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp9.meditation.update(playerId, {
        lastClaimAt: currentNow - 2 * 3_600_000,
        updatedAt: currentNow,
      });
    });
    const medRes = await app.inject({ method: 'GET', url: '/api/v1/meditation', headers });
    expect(medRes.statusCode, medRes.body).toBe(200);
    const meditation = Wp9MeditationStateResponseSchema.parse(medRes.json());
    expect(meditation.pendingExp).toBeGreaterThan(0);
    const medClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/meditation',
      headers,
      payload: { action: 'meditate' },
    });
    expect(medClaim.statusCode, medClaim.body).toBe(200);
    const medClaimed = Wp9MeditationResponseSchema.parse(medClaim.json());
    expect(medClaimed.gainedExp).toBeGreaterThan(0);
    const patrolClaim = await app.inject({
      method: 'POST',
      url: '/api/v1/meditation',
      headers,
      payload: { action: 'patrol' },
    });
    expect(patrolClaim.statusCode, patrolClaim.body).toBe(200);
    expect(Wp9MeditationResponseSchema.parse(patrolClaim.json()).rewards.length).toBe(1);
    const patrolDuplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/meditation',
      headers,
      payload: { action: 'patrol' },
    });
    expect(patrolDuplicate.statusCode).toBe(409);

    // 7) 门派：铜钱转贡献，再兑换门派宝物；166 条全量下发。
    const factionRes = await app.inject({ method: 'GET', url: '/api/v1/factions', headers });
    expect(factionRes.statusCode, factionRes.body).toBe(200);
    const faction = Wp9FactionStateResponseSchema.parse(factionRes.json());
    expect(faction.sides.length).toBe(2);
    expect(faction.drops.length).toBe(166);
    const contributeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/factions/exchange',
      headers,
      payload: { action: 'contribute', side: 1, copper: 20_000 },
    });
    expect(contributeRes.statusCode, contributeRes.body).toBe(200);
    const contributed = Wp9FactionExchangeResponseSchema.parse(contributeRes.json());
    // ref: 已解码 seed wp9-hero-systems.json factions 默认行（初入师门，无 level/reputation）contribution_limit=10000；当前声望未达一级弟子 1500，贡献按上限封顶 10000。
    expect(contributed.state.contribution).toBe(10_000);
    const drop = faction.drops.find(
      (item) => item.factionSide === 1 && item.treasureType === 18,
    );
    expect(drop).toBeDefined();
    const factionExchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/factions/exchange',
      headers,
      payload: { action: 'exchange', side: 1, dropId: drop!.id, heroId: mainHero.id },
    });
    expect(factionExchangeRes.statusCode, factionExchangeRes.body).toBe(200);
    const factionExchange = Wp9FactionExchangeResponseSchema.parse(factionExchangeRes.json());
    expect(factionExchange.rewards.length).toBe(1);
    expect(factionExchange.state.contribution).toBeLessThan(contributed.state.contribution);

    // 8) 橙将任务链：拥有条件领取、最终缴纳橙魂解锁 hero_gen_212。
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.heroes.createMany([
        {
          id: randomUUID(),
          playerId,
          templateId: 'hero_gen_134',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: currentNow,
          updatedAt: currentNow,
        },
      ]);
    });
    const questState = Wp9GeneralQuestsResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/general-quests', headers })).json(),
    );
    // ref: 已解码 seed wp9-hero-systems.json general_quests 仅 15 行（3 条神将链 × 5 步）；高级招募旧线已由 P-01 下线为统一 /api/v1/premium-quests，不再混入 general-quests 视图。
    expect(questState.quests).toHaveLength(15);
    const claimQuest1 = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests',
      headers,
      payload: { questId: 1, action: 'claim' },
    });
    expect(claimQuest1.statusCode, claimQuest1.body).toBe(200);
    expect(
      Wp9GeneralQuestActionResponseSchema.parse(claimQuest1.json()).quest.claimed,
    ).toBe(true);
    const duplicateQuest = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests',
      headers,
      payload: { questId: 1, action: 'claim' },
    });
    expect(duplicateQuest.statusCode).toBe(409);

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      for (const questId of [1, 2, 3, 4]) {
        const exists = await repos.wp9.claims.find(playerId, 'general_quest', String(questId));
        if (!exists) {
          await repos.wp9.claims.insert({
            id: randomUUID(),
            playerId,
            claimKind: 'general_quest',
            claimKey: String(questId),
            claimedAt: currentNow,
            payloadJson: '{}',
          });
        }
      }
      const soul = await repos.wp9.souls.findByPlayerHero(playerId, mainHero.id);
      await repos.wp9.souls.update(playerId, mainHero.id, {
        orange: (soul?.orange ?? 0) + 3_000,
        updatedAt: currentNow,
      });
      await repos.wp9.reputation.update(playerId, {
        reputation: 6_000,
        updatedAt: currentNow,
      });
    });
    const finalQuest = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests',
      headers,
      payload: { questId: 5, action: 'claim' },
    });
    expect(finalQuest.statusCode, finalQuest.body).toBe(200);
    const finalBody = Wp9GeneralQuestActionResponseSchema.parse(finalQuest.json());
    expect(finalBody.unlockedHeroTemplateId).toBe('hero_gen_212');
    expect(finalBody.state.ownedGeneralIds).toContain(212);

    // 9) 全部加成进入玩家快照：官职增伤/免伤、羁绊与天赋/聚魂/训练真实影响战力。
    const finalState = PlayerStateResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).json(),
    );
    const mainAfter = finalState.heroes.find((hero) => hero.id === mainHero.id)!;
    expect(mainAfter.stats.dmgBonus).toBeGreaterThan(0);
    expect(mainAfter.stats.dmgReduction).toBeGreaterThan(0);
    expect(mainAfter.stats.atk).toBeGreaterThan(0);
    expect(secondHero.id).toBeTruthy();
    expect(currentNow).toBe(BASE_TIME);
  }, 60_000);
});

describe('WP9 SQLite / PostgreSQL 双方言 Schema', () => {
  it('10 张 WP9 表列名逐一对齐，并随活动方言动态切换', () => {
    for (const key of Object.keys(wp9SqliteTables) as Array<keyof typeof wp9SqliteTables>) {
      const sqlite = getSqliteTableConfig(wp9SqliteTables[key]);
      const pg = getPgTableConfig(wp9PgTables[key] as never);
      expect(sqlite.name, key).toBe(pg.name);
      expect(sqlite.columns.map((column) => column.name), key).toEqual(
        pg.columns.map((column) => column.name),
      );
    }
    const previous = getActiveSchemaDialect();
    try {
      setActiveSchemaDialect('postgres');
      expect(getWp9Tables()).toBe(wp9PgTables as unknown as typeof wp9SqliteTables);
      setActiveSchemaDialect('sqlite');
      expect(getWp9Tables()).toBe(wp9SqliteTables);
    } finally {
      setActiveSchemaDialect(previous);
    }
  });
});

describe('WP9 等级硬锁（Ch.75）', () => {
  it('1 级账号直调 WP9 路由返回 403 PREREQUISITE_NOT_MET，达到 Lv.20 后不再被守卫拦截', async () => {
    let currentNow = BASE_TIME;
    const app = await buildApp({
      logger: false,
      databaseUrl: ':memory:',
      jwtSecret: JWT_SECRET,
      now: () => currentNow,
      seedGenerator: () => 1,
      authRateLimit: false,
      redisUrl: null,
    });
    apps.add(app);
    // 绕过 createGuest() 的等级提升，直接创建 1 级访客验证服务端硬锁。
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(res.statusCode).toBe(201);
    const guest = AuthResponseSchema.parse(res.json());
    const headers = { authorization: `Bearer ${guest.token}` };

    const anon = await app.inject({ method: 'POST', url: '/api/v1/heroes/hero_1/bond' });
    expect(anon.statusCode).toBe(401);

    for (const [method, url] of [
      ['GET', '/api/v1/heroes/hero_1/bond'],
      ['GET', '/api/v1/heroes/hero_1/talent'],
      ['GET', '/api/v1/heroes/hero_1/soul'],
    ] as const) {
      const locked = await app.inject({ method, url, headers });
      expect(locked.statusCode, url).toBe(403);
      expect(locked.json()).toMatchObject({
        code: 'PREREQUISITE_NOT_MET',
        details: { feature: 'wp9-hero-depth', requiredLevel: 20, currentLevel: 1 },
      });
    }

    await app.context.db.client.execute({
      sql: 'UPDATE players SET level = 20 WHERE id = ?',
      args: [guest.playerId],
    });
    const unlocked = await app.inject({ method: 'GET', url: '/api/v1/heroes/hero_1/bond', headers });
    // 放行后由业务层处理（不存在的武将或非本人武将 4xx），不再是守卫的 403。
    expect(unlocked.statusCode).not.toBe(403);
    expect(unlocked.statusCode).not.toBe(401);
  });
});
