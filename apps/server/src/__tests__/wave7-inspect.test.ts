/**
 * T7-C2 63 好友详情/装备/成就只读查看 —— 服务端测试（先红后绿）。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 8. 先红后绿测试清单（#1~#8）
 * ref: wave7-inspect-lookup.json（由原版 achievements 14 行 + 符石/星灵/科技/灵兽/灵兽技能表烘焙）
 * ref: 原版协议 CSInspectGenInfo_0x15a / CSInspectAchievement_0x271 只读语义
 */
import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  InspectGeneralsResponseSchema,
  InspectHonorResponseSchema,
  InspectOverviewResponseSchema,
  InspectSpiritTechResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { playerHeroes, playerTitles } from '../db/schema.js';
import { getWp10Tables } from '../db/wp10-equipment-tech.schema.js';

const TEST_JWT_SECRET = 'wave7-inspect-test-secret-0123456789';
const DEFAULT_NOW = Date.UTC(2026, 11, 29, 8, 0, 0);

interface TestContext {
  app: FastifyInstance;
  now: () => number;
}

async function createTestApp(initialNow = DEFAULT_NOW): Promise<TestContext> {
  let current = initialNow;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => current,
    seedGenerator: () => 123456,
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  return { app, now: () => current };
}

interface Player {
  token: string;
  playerId: string;
  headers: Record<string, string>;
}

async function registerPlayer(app: FastifyInstance, username: string): Promise<Player> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave7-inspect-password' },
  });
  expect(res.statusCode, res.body).toBe(201);
  const auth = AuthResponseSchema.parse(res.json());
  return {
    token: auth.token,
    playerId: auth.playerId,
    headers: { authorization: `Bearer ${auth.token}` },
  };
}

function get(app: FastifyInstance, url: string, token?: string) {
  return app.inject({
    method: 'GET',
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

/** 目标玩家标准夹具：3 武将（蓝/紫/金）、2 上阵、WP10 装备/护符/宝石/符文、灵兽、科技、称号、竞技排名。 */
async function seedInspectTarget(app: FastifyInstance, target: Player, now: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.update(target.playerId, {
      name: '云游剑客',
      level: 37,
      combatPower: 98_765,
      updatedAt: now,
    });
    await tx.delete(playerHeroes).where(eq(playerHeroes.playerId, target.playerId));
    // ref: data/tables/seed/heroes.json quality 实测 hero_gen_3=BLUE、hero_gen_95=PURPLE、hero_gen_67=GOLD
    await repos.heroes.createMany([
      {
        id: 'ph-blue',
        playerId: target.playerId,
        templateId: 'hero_gen_3',
        level: 5,
        star: 2,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ph-purple',
        playerId: target.playerId,
        templateId: 'hero_gen_95',
        level: 15,
        star: 4,
        exp: 0,
        isMainHero: false,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'ph-gold',
        playerId: target.playerId,
        templateId: 'hero_gen_67',
        level: 20,
        star: 5,
        exp: 0,
        isMainHero: true,
        equipmentJson: '{}',
        amuletId: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    // 上阵槽位 0=金将、槽位 2=紫将；槽位 1 空；蓝将未上阵
    await repos.formations.upsert(
      target.playerId,
      ['ph-gold', null, 'ph-purple', null, null, null, null, null, null],
      now,
      { formationTemplateId: '1' },
    );
    // 科技：兵器锻造 5 + 甲胄工艺 2 + 未知键 9 = 16；星灵：青龙星灵 4 + 未知键 7 = 11；startech 合计 27
    await repos.techSpirit.upsert(
      target.playerId,
      JSON.stringify({ tech_military_atk: 5, tech_military_def: 2, tech_not_exist_key: 9 }),
      JSON.stringify({ spirit_qinglong: 4, spirit_not_exist_key: 7 }),
      now,
    );
    // 灵兽：beastId=2（蛟龙）、3 阶 Lv.12 exp 345、5 槽技能 [2, null, 3, null, 1]
    await repos.spiritStates.insert({
      playerId: target.playerId,
      beastId: 2,
      tier: 3,
      level: 12,
      exp: 345,
      energyLevelsJson: '[1,1,1,1,1]',
      equippedSkillsJson: '[2,null,3,null,1]',
      ownedSkillsJson: '[1,2,3]',
      specsJson: '{}',
      fruitTrainingCount: 0,
      goldTrainingCount: 0,
      ascendStage: 0,
      spiritFruit: 0,
      goldFruit: 0,
      dragonSoul: 0,
      fruitInventoryJson: '{}',
      treasuresJson: '{}',
      skillUpgradesJson: '{}',
      ascendSalaryDate: null,
      updatedAt: now,
    });
    await repos.arena.upsert({
      playerId: target.playerId,
      rank: 7,
      defenseFormationJson: '[]',
      combatPower: 98_765,
      updatedAt: now,
    });
    // 称号：idachievement=1 天下第一（佩戴）+ 未收录 titleId=999（未佩戴）
    await tx.insert(playerTitles).values([
      {
        playerId: target.playerId,
        titleId: 1,
        claimedAt: now - 2_000,
        equippedAt: now - 1_000,
        isEquipped: true,
      },
      {
        playerId: target.playerId,
        titleId: 999,
        claimedAt: now - 500,
        equippedAt: null,
        isEquipped: false,
      },
    ]);
    const wp10 = getWp10Tables();
    await tx.insert(wp10.wp10Equipment).values([
      {
        id: 'eq-gold-1',
        playerId: target.playerId,
        templateId: 'eq-tpl-1',
        name: '青龙偃月刀',
        slot: 'WEAPON',
        quality: 5,
        enhanceLevel: 7,
        equippedHeroId: 'ph-gold',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'eq-unattached',
        playerId: target.playerId,
        templateId: 'eq-tpl-2',
        name: '未穿戴战靴',
        slot: 'BOOTS',
        quality: 2,
        enhanceLevel: 0,
        equippedHeroId: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await tx.insert(wp10.wp10Amulets).values([
      {
        id: 'amu-gold-1',
        playerId: target.playerId,
        templateId: 1001,
        name: '盘龙护符',
        quality: 4,
        rank: 3,
        equippedHeroId: 'ph-gold',
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await tx.insert(wp10.wp10Gems).values([
      {
        id: 'gem-1',
        playerId: target.playerId,
        templateId: 2001,
        name: '暴击宝石',
        quality: 5,
        level: 4,
        equippedAmuletId: 'amu-gold-1',
        socketIndex: 0,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await tx.insert(wp10.wp10Runes).values([
      {
        id: 'rune-1',
        playerId: target.playerId,
        templateId: 5,
        runeType: 2,
        rank: 3,
        level: 6,
        equippedHeroId: 'ph-gold',
        slotIndex: 0,
        createdAt: now,
        updatedAt: now,
      },
    ]);
  });
}

/** 空白玩家边界夹具：无武将、无阵容、无灵兽、无科技、无称号。 */
async function makeBarePlayer(app: FastifyInstance, player: Player, now: number): Promise<void> {
  await app.context.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await tx.delete(playerHeroes).where(eq(playerHeroes.playerId, player.playerId));
    await repos.formations.upsert(player.playerId, [null, null, null, null, null, null, null, null, null], now);
    await repos.players.update(player.playerId, { name: '空白旅人', level: 1, combatPower: 0, updatedAt: now });
  });
}

describe('T7-C2 只读查看玩家接口', () => {
  it('#2 未登录返回 401，不存在的玩家返回 404（四个端点正反成对）', async () => {
    const { app } = await createTestApp();
    try {
      const anon = await get(app, '/api/v1/inspect/someone/overview');
      expect(anon.statusCode).toBe(401);

      const viewer = await registerPlayer(app, 'viewer_auth');
      for (const suffix of ['overview', 'generals', 'spirit-tech', 'honor']) {
        const res = await get(app, `/api/v1/inspect/no-such-player/${suffix}`, viewer.token);
        expect(res.statusCode, `${suffix}: ${res.body}`).toBe(404);
        expect(res.json().code).toBe('NOT_FOUND');
      }
    } finally {
      await app.close();
    }
  });

  it('#3 只读铁律：四个端点调用前后数据库零变更，响应不泄露隐私字段', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_ro');
      const target = await registerPlayer(app, 'target_ro');
      await seedInspectTarget(app, target, now());
      const repos = createRepositories(app.context.db.db);
      const beforePlayer = await repos.players.findById(target.playerId);
      const beforeHeroes = await repos.heroes.listByPlayer(target.playerId);
      expect(beforePlayer).not.toBeNull();

      for (const suffix of ['overview', 'generals', 'spirit-tech', 'honor']) {
        const res = await get(app, `/api/v1/inspect/${target.playerId}/${suffix}`, viewer.token);
        expect(res.statusCode, `${suffix}: ${res.body}`).toBe(200);
        // ref: 只读查看不得返回 userId/passwordHash/token 等账号隐私字段
        expect(res.body).not.toMatch(/userId|passwordHash|password|token|jwtSecret/i);
      }

      const afterPlayer = await repos.players.findById(target.playerId);
      const afterHeroes = await repos.heroes.listByPlayer(target.playerId);
      expect(afterPlayer).toEqual(beforePlayer);
      expect(afterHeroes).toEqual(beforeHeroes);
    } finally {
      await app.close();
    }
  });

  it('#1 总览正向：全字段、武将品质统计、上阵阵容、灵兽概要、科技总值、佩戴称号', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_overview');
      const target = await registerPlayer(app, 'target_overview');
      await seedInspectTarget(app, target, now());

      const res = await get(app, `/api/v1/inspect/${target.playerId}/overview`, viewer.token);
      expect(res.statusCode, res.body).toBe(200);
      const data = InspectOverviewResponseSchema.parse(res.json());
      expect(data.playerId).toBe(target.playerId);
      // ref: seedInspectTarget 写入 players.name/level/combatPower
      expect(data.name).toBe('云游剑客');
      expect(data.level).toBe(37);
      expect(data.combatPower).toBe(98_765);
      // ref: arena_rankings.rank=7；brawlRank 无数据恒 0（任务卡 §四 T7-C2）
      expect(data.arenaRank).toBe(7);
      expect(data.brawlRank).toBe(0);
      // ref: 任务卡 3142 行：BLUE→blue、PURPLE→purple、GOLD/GOD/RED→orange、total=heroRows.length
      expect(data.heroCounts).toEqual({ blue: 1, purple: 1, orange: 1, total: 3 });
      // ref: 任务卡 3066 行：formationTemplateId '1' → 天覆阵
      expect(data.formationTemplateId).toBe('1');
      expect(data.formationName).toBe('天覆阵');
      // ref: 任务卡 3144 行：ctx.roster.formation 槽位 0/2 上阵
      expect(data.formationHeroes.map((h) => h.heroRowId)).toEqual(['ph-gold', 'ph-purple']);
      const gold = data.formationHeroes[0]!;
      const purple = data.formationHeroes[1]!;
      expect(gold).toMatchObject({
        templateId: 'hero_gen_67',
        name: '关羽',
        level: 20,
        star: 5,
        slot: 0,
        qualityLabel: '金品',
      });
      expect(purple).toMatchObject({
        templateId: 'hero_gen_95',
        name: '典韦',
        level: 15,
        star: 4,
        slot: 2,
        qualityLabel: '紫品',
      });
      // ref: 真实战斗快照属性为正有限数字（原版战斗属性）
      expect(Number.isFinite(gold.maxHp) && gold.maxHp > 0).toBe(true);
      expect(Number.isFinite(gold.atk) && gold.atk > 0).toBe(true);
      expect(Number.isFinite(gold.def) && gold.def >= 0).toBe(true);
      expect(Number.isFinite(gold.speed) && gold.speed > 0).toBe(true);
      // ref: 任务卡 3147 行：spiritSummary 来自 player_spirit_state（beastId=2→蛟龙）
      expect(data.spiritSummary).toEqual({ unlocked: true, beastId: 2, name: '蛟龙', tier: 3, level: 12 });
      // ref: 任务卡 3148 行：techLevels(5+2+9) + starSpiritNodes(4+7) = 27
      expect(data.startech).toBe(27);
      // ref: 任务卡 3149 行：佩戴称号 idachievement=1 去 seed 查中文名「天下第一」
      expect(data.activeTitle).toEqual({ titleId: 1, name: '天下第一' });
      // ref: 任务卡 3104 行：icon = 首选上阵（槽位 0）武将 templateId
      expect(data.icon).toBe('hero_gen_67');
    } finally {
      await app.close();
    }
  });

  it('#4 武将装备正向：上阵优先排序、四维属性、装备/护符/宝石/符文分组，未穿戴装备不挂载', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_generals');
      const target = await registerPlayer(app, 'target_generals');
      await seedInspectTarget(app, target, now());

      const res = await get(app, `/api/v1/inspect/${target.playerId}/generals`, viewer.token);
      expect(res.statusCode, res.body).toBe(200);
      const data = InspectGeneralsResponseSchema.parse(res.json());
      expect(data.playerId).toBe(target.playerId);
      expect(data.formationName).toBe('天覆阵');
      expect(data.heroes).toHaveLength(3);
      // ref: 任务卡 3151 行：上阵优先、等级降序 → 金将(20/Lv0 槽0) → 紫将(15/Lv2) → 蓝将(5/未上阵)
      expect(data.heroes.map((h) => h.heroRowId)).toEqual(['ph-gold', 'ph-purple', 'ph-blue']);

      const gold = data.heroes[0]!;
      expect(gold).toMatchObject({
        templateId: 'hero_gen_67',
        name: '关羽',
        level: 20,
        star: 5,
        quality: 'GOLD',
        qualityLabel: '金品',
        deployed: true,
        slot: 0,
      });
      expect(Number.isFinite(gold.maxHp) && gold.maxHp > 0).toBe(true);
      expect(Number.isFinite(gold.atk) && gold.atk > 0).toBe(true);
      // ref: 任务卡 3135 行 wp10QualityText：5→传说、4→史诗；3136 行 slotLabel：WEAPON→武器
      expect(gold.equipment).toEqual([
        {
          id: 'eq-gold-1',
          name: '青龙偃月刀',
          qualityText: '传说',
          slotText: '武器',
          enhanceText: '强化 +7',
        },
      ]);
      expect(gold.amulets).toHaveLength(1);
      expect(gold.amulets[0]).toMatchObject({
        id: 'amu-gold-1',
        name: '盘龙护符',
        qualityText: '史诗',
        rankText: '等阶 3',
      });
      expect(gold.amulets[0]!.gems).toEqual([
        { id: 'gem-1', name: '暴击宝石', qualityText: '传说', levelText: '等级 4' },
      ]);
      // ref: 任务卡 3155 行：符文名取 seed.runeTemplateNames['5']=「5级伤害符石」，等级文字「等级 6」
      expect(gold.runes).toEqual([
        { id: 'rune-1', name: '5级伤害符石', levelText: '等级 6' },
      ]);

      const purple = data.heroes[1]!;
      expect(purple.deployed).toBe(true);
      expect(purple.slot).toBe(2);
      expect(purple.equipment).toEqual([]);
      expect(purple.amulets).toEqual([]);
      expect(purple.runes).toEqual([]);

      const blue = data.heroes[2]!;
      expect(blue.deployed).toBe(false);
      expect(blue.slot).toBeNull();
      expect(blue.qualityLabel).toBe('蓝品');
      // ref: 任务卡 3154 行：只挂 equippedHeroId 非空的穿戴；未穿戴行 eq-unattached 不出现
      const allEquipmentIds = data.heroes.flatMap((h) => h.equipment.map((e) => e.id));
      expect(allEquipmentIds).toEqual(['eq-gold-1']);
      const allAmuletIds = data.heroes.flatMap((h) => h.amulets.map((a) => a.id));
      expect(allAmuletIds).toEqual(['amu-gold-1']);
    } finally {
      await app.close();
    }
  });

  it('#5 灵兽科技正向：5 技能槽非空映射中文、科技/星灵过滤未知键并按等级降序', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_spirit');
      const target = await registerPlayer(app, 'target_spirit');
      await seedInspectTarget(app, target, now());

      const res = await get(app, `/api/v1/inspect/${target.playerId}/spirit-tech`, viewer.token);
      expect(res.statusCode, res.body).toBe(200);
      const data = InspectSpiritTechResponseSchema.parse(res.json());
      expect(data.playerId).toBe(target.playerId);
      // ref: seedInspectTarget 灵兽行 beastId=2/tier=3/level=12/exp=345，种子映射 2→蛟龙
      expect(data.spirit).toMatchObject({
        unlocked: true,
        beastId: 2,
        name: '蛟龙',
        tier: 3,
        level: 12,
        exp: 345,
      });
      // ref: 任务卡 3157 行：equippedSkillsJson [2,null,3,null,1] 非空槽位索引 0/2/4；种子 quality=2→良品
      expect(data.spirit.skills).toEqual([
        { slotIndex: 0, skillId: 2, name: '毁灭波动', qualityText: '良品', typeLabel: '固定伤害' },
        { slotIndex: 2, skillId: 3, name: '再生神术', qualityText: '良品', typeLabel: '全体回血' },
        { slotIndex: 4, skillId: 1, name: '全军鼓舞', qualityText: '良品', typeLabel: '鼓舞' },
      ]);
      // ref: 任务卡 3158 行：过滤 level<=0 与无中文名项（tech_not_exist_key 被过滤），等级降序
      expect(data.techTree).toEqual([
        { techId: 'tech_military_atk', name: '兵器锻造', level: 5 },
        { techId: 'tech_military_def', name: '甲胄工艺', level: 2 },
      ]);
      // ref: 任务卡 3159 行：过滤无中文名项（spirit_not_exist_key 被过滤）
      expect(data.starSpiritNodes).toEqual([
        { nodeId: 'spirit_qinglong', name: '青龙星灵', level: 4 },
      ]);
    } finally {
      await app.close();
    }
  });

  it('#6 边界：未契约灵兽 / 无科技无星灵 / 无武将的空玩家返回空态不报错', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_bare');
      const bare = await registerPlayer(app, 'target_bare');
      await makeBarePlayer(app, bare, now());

      const st = await get(app, `/api/v1/inspect/${bare.playerId}/spirit-tech`, viewer.token);
      expect(st.statusCode, st.body).toBe(200);
      const stData = InspectSpiritTechResponseSchema.parse(st.json());
      // ref: 任务卡 3147 行：无灵兽行 → unlocked false/beastId 0/「未契约灵兽」/tier 0/level 0
      expect(stData.spirit).toEqual({
        unlocked: false,
        beastId: 0,
        name: '未契约灵兽',
        tier: 0,
        level: 0,
        exp: 0,
        skills: [],
      });
      expect(stData.techTree).toEqual([]);
      expect(stData.starSpiritNodes).toEqual([]);

      const ov = await get(app, `/api/v1/inspect/${bare.playerId}/overview`, viewer.token);
      expect(ov.statusCode, ov.body).toBe(200);
      const ovData = InspectOverviewResponseSchema.parse(ov.json());
      expect(ovData.heroCounts).toEqual({ blue: 0, purple: 0, orange: 0, total: 0 });
      expect(ovData.formationHeroes).toEqual([]);
      expect(ovData.spiritSummary).toEqual({ unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0 });
      expect(ovData.startech).toBe(0);
      expect(ovData.arenaRank).toBe(0);
      expect(ovData.brawlRank).toBe(0);
      expect(ovData.activeTitle).toBeNull();
      expect(ovData.icon).toBe('');

      const gn = await get(app, `/api/v1/inspect/${bare.playerId}/generals`, viewer.token);
      expect(gn.statusCode, gn.body).toBe(200);
      const gnData = InspectGeneralsResponseSchema.parse(gn.json());
      expect(gnData.heroes).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('#7 荣耀称号正向与边界：seed 14 行映射中文名/限时，未收录 titleId 不露裸数字，无称号 activeTitle=null', async () => {
    const { app, now } = await createTestApp();
    try {
      const viewer = await registerPlayer(app, 'viewer_honor');
      const target = await registerPlayer(app, 'target_honor');
      const at = now();
      await seedInspectTarget(app, target, at);

      const res = await get(app, `/api/v1/inspect/${target.playerId}/honor`, viewer.token);
      expect(res.statusCode, res.body).toBe(200);
      const data = InspectHonorResponseSchema.parse(res.json());
      expect(data.playerId).toBe(target.playerId);
      // ref: 种子 achievements idachievement=1 → 天下第一/赢得争霸赛冠军/time_limit=2592000
      expect(data.activeTitle).toEqual({ titleId: 1, name: '天下第一' });
      expect(data.titles).toHaveLength(2);
      const first = data.titles.find((t) => t.titleId === 1);
      expect(first).toEqual({
        titleId: 1,
        name: '天下第一',
        desc: '赢得争霸赛冠军',
        acquired: true,
        equipped: true,
        claimedAt: at - 2_000,
        timeLimitSec: 2_592_000,
      });
      // ref: 任务卡 3162 行：不在 achievements 14 行内的 titleId 显示「专属纪念称号」/「特殊活动荣誉纪念」
      const custom = data.titles.find((t) => t.titleId === 999);
      expect(custom).toEqual({
        titleId: 999,
        name: '专属纪念称号',
        desc: '特殊活动荣誉纪念',
        acquired: true,
        equipped: false,
        claimedAt: at - 500,
        timeLimitSec: 0,
      });

      const bare = await registerPlayer(app, 'target_bare_honor');
      const bareRes = await get(app, `/api/v1/inspect/${bare.playerId}/honor`, viewer.token);
      expect(bareRes.statusCode, bareRes.body).toBe(200);
      const bareData = InspectHonorResponseSchema.parse(bareRes.json());
      expect(bareData.activeTitle).toBeNull();
      expect(bareData.titles).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('#8 响应 schema 校验：正例通过、非法值（负数/非整数）被 Zod 拒绝', () => {
    // ref: 任务卡 3084-3124 行 Schema 定义（非负整数约束）
    expect(() =>
      InspectOverviewResponseSchema.parse({
        playerId: 'p1',
        name: '甲',
        level: 1,
        combatPower: 0,
        arenaRank: 0,
        brawlRank: 0,
        heroCounts: { blue: 0, purple: 0, orange: 0, total: 0 },
        formationTemplateId: '1',
        formationName: '天覆阵',
        formationHeroes: [],
        spiritSummary: { unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0 },
        startech: 0,
        activeTitle: null,
        icon: '',
      }),
    ).not.toThrow();
    expect(
      InspectOverviewResponseSchema.safeParse({
        playerId: 'p1',
        name: '甲',
        level: 0,
        combatPower: -1,
        arenaRank: 0,
        brawlRank: 0,
        heroCounts: { blue: 0, purple: 0, orange: 0, total: 0 },
        formationTemplateId: '1',
        formationName: '天覆阵',
        formationHeroes: [],
        spiritSummary: { unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0 },
        startech: 0,
        activeTitle: null,
        icon: '',
      }).success,
    ).toBe(false);
    expect(
      InspectSpiritTechResponseSchema.safeParse({
        playerId: 'p1',
        spirit: { unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0, exp: 0, skills: [] },
        techTree: [{ techId: 'x', name: '甲', level: 1.5 }],
        starSpiritNodes: [],
      }).success,
    ).toBe(false);
  });
});
