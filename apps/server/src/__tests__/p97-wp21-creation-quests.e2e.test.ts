import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthResponseSchema,
  P97CreationWelcomeResponseSchema,
  P97PlayerRenameResponseSchema,
  P97RandomNamesResponseSchema,
  PlayerStateResponseSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';

const JWT_SECRET = 'p97-wp21-creation-quests-e2e-secret-0123456789';
const BASE_TIME = Date.UTC(2026, 11, 23, 8, 0, 0);
const apps = new Set<FastifyInstance>();

afterEach(async () => {
  for (const app of [...apps]) {
    apps.delete(app);
    await app.close().catch(() => undefined);
  }
});

async function makeApp() {
  let seed = 101;
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: JWT_SECRET,
    now: () => BASE_TIME,
    seedGenerator: () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    },
    authRateLimit: false,
    redisUrl: null,
  });
  apps.add(app);
  return app;
}

async function createGuest(app: FastifyInstance) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/guest',
    payload: {},
  });
  expect(response.statusCode, response.body).toBe(201);
  const auth = AuthResponseSchema.parse(response.json());
  return { ...auth, headers: { authorization: `Bearer ${auth.token}` } };
}

describe('P9.7 WP21 创角表与随机起名/系统播报', () => {
  it('随机名全量来自 319 行原表，改名持久化并生成可重复的系统播报', async () => {
    const app = await makeApp();

    const namesRes = await app.inject({
      method: 'GET',
      url: '/api/v1/player/random-names?count=8',
    });
    expect(namesRes.statusCode, namesRes.body).toBe(200);
    const names = P97RandomNamesResponseSchema.parse(namesRes.json());
    expect(names.names).toHaveLength(8);
    expect(new Set(names.names).size).toBe(8);
    expect(names.total).toBe(319);
    expect(names.source).toBe('create_namess');

    const invalidRes = await app.inject({
      method: 'GET',
      url: '/api/v1/player/random-names?count=21',
    });
    expect(invalidRes.statusCode).toBe(400);
    expect(invalidRes.json().code).toBe('VALIDATION_ERROR');

    const guest = await createGuest(app);
    const renameRes = await app.inject({
      method: 'PATCH',
      url: '/api/v1/player/name',
      headers: guest.headers,
      payload: { name: '  常山小将  ' },
    });
    expect(renameRes.statusCode, renameRes.body).toBe(200);
    const renamed = P97PlayerRenameResponseSchema.parse(renameRes.json());
    expect(renamed).toMatchObject({
      previousName: '新手指挥官',
      name: '常山小将',
      updatedAt: BASE_TIME,
    });
    const state = PlayerStateResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/player/state',
          headers: guest.headers,
        })
      ).json(),
    );
    expect(state.player.name).toBe('常山小将');

    const welcomeRes = await app.inject({
      method: 'GET',
      url: '/api/v1/player/welcome-event',
      headers: guest.headers,
    });
    expect(welcomeRes.statusCode, welcomeRes.body).toBe(200);
    const welcome = P97CreationWelcomeResponseSchema.parse(welcomeRes.json());
    expect(welcome.loadedEventCount).toBe(34);
    expect(welcome.playerName).toBe('常山小将');
    expect(welcome.dateKey).toBe('2026-12-23');
    expect(welcome.announcements.length).toBeGreaterThanOrEqual(1);
    expect(welcome.announcements.some((entry) => entry.eventId === 2)).toBe(true);
    for (const announcement of welcome.announcements) {
      expect(announcement.text.startsWith('常山小将')).toBe(true);
      expect(announcement.segments.map((segment) => segment.text).join('')).toBe(
        announcement.text,
      );
    }
    const welcomeAgain = P97CreationWelcomeResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/player/welcome-event',
          headers: guest.headers,
        })
      ).json(),
    );
    expect(welcomeAgain.announcements).toEqual(welcome.announcements);
  });
});

describe('P9.7 WP21 四橙将任务链与赵子龙精彩活动全流程', () => {
  it('四链完整下发，赵子龙九阶段按真实资源/254-255 钱包与进度逐段可领', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    const headers = guest.headers;
    const playerId = guest.playerId;

    const initial = Wp9GeneralQuestsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/general-quests',
          headers,
        })
      ).json(),
    );
    expect(initial.chains.map((chain) => chain.generalName)).toEqual([
      '关羽',
      '杨戬',
      '赵子龙',
      '斗姆元君',
    ]);
    expect(initial.chains.map((chain) => chain.uiButtonId)).toEqual([56, 66, 73, 84]);
    expect(initial.quests).toHaveLength(24);
    expect(initial.chains.find((chain) => chain.key === 'zhaozilong')?.questIds).toEqual([
      100002, 100004, 100006, 100008, 100010, 100012, 100014, 100016, 100018,
    ]);
    const zhaoStep4 = initial.quests.find((quest) => quest.id === 100008)!;
    expect(zhaoStep4).toMatchObject({
      chainKey: 'zhaozilong',
      chainGeneralName: '赵子龙',
      isPremium: true,
      requiresBattle: true,
    });
    expect(zhaoStep4.conditionText).toContain('premium_quest_points');
    expect(zhaoStep4.conditionText).toContain('140');
    const zhaoStep5 = initial.quests.find((quest) => quest.id === 100010)!;
    expect(zhaoStep5.conditionText).toContain('累计活动进度');
    expect(initial.premiumQuestProgress).toBe(0);
    expect(initial.premiumQuestPoints).toBe(0);

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.players.update(playerId, {
        copper: 2_000_000,
        gold: 20_000,
        level: 100,
        stamina: 1_000,
        updatedAt: BASE_TIME,
      });
      const heroes = await repos.heroes.listByPlayer(playerId);
      for (const hero of heroes) {
        await repos.heroes.update(hero.id, {
          level: 100,
          star: 10,
          updatedAt: BASE_TIME,
        });
      }
      await repos.wp9.souls.insert({
        id: randomUUID(),
        playerId,
        heroId: heroes[0]!.id,
        blue: 0,
        purple: 15_000,
        orange: 5_000,
        red: 0,
        soulLevel: 1,
        soulExp: 0,
        skillPoints: 0,
        gatherLevel: 1,
        gatherUsedToday: 0,
        gatherDate: null,
        updatedAt: BASE_TIME,
      });
      await repos.wp9.quests.insert({
        id: randomUUID(),
        playerId,
        questId: 100_999,
        progress: 200,
        completedAt: BASE_TIME,
        updatedAt: BASE_TIME,
      });
    });
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp7.currencies.add(playerId, 'premium_quest_points', 130, BASE_TIME);
      await repos.inventory.add(playerId, 'item_mat_enhance_stone', 10_000, BASE_TIME);
    });

    const claim = async (questId: number) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/general-quests',
        headers,
        payload: { questId, action: 'claim' },
      });
      expect(response.statusCode, response.body).toBe(200);
      return Wp9GeneralQuestActionResponseSchema.parse(response.json());
    };

    const step1 = await claim(100002);
    expect(step1.reputationGained).toBe(1_000);
    expect(step1.rewards[0]).toMatchObject({
      type: 'CURRENCY',
      currencyId: 'reputation',
      amount: 1_000,
    });

    const step2 = await claim(100004);
    expect(step2.rewards[0]).toMatchObject({ type: 'PLAYER_EXP', amount: 300_000 });

    const step3 = await claim(100006);
    expect(step3.rewards).toContainEqual({
      type: 'FRIENDSHIP',
      amount: 20,
    });
    // 原表缺 award_treasure 按 0=general 读取：award_param=422 → army_templates#422 孙尚香 →
    // general_templates#3003（hero_gen_3003）；amount=2 首份解锁本体，重复 1 份折算为碎片。
    expect(step3.unappliedRewards).toEqual([]);
    expect(step3.unlockedHeroTemplateId).toBe('hero_gen_3003');
    expect(step3.rewards).toContainEqual({
      type: 'CURRENCY',
      currencyId: 'hero:hero_gen_3003',
      currencyLabel: '孙尚香',
      amount: 1,
    });
    expect(step3.quest.rewardText).toContain('武将 孙尚香 ×2');
    expect(step3.quest.rewardText).not.toContain('额外奖励 #422');
    expect(step3.state.ownedGeneralIds).toContain(3003);

    let step4Challenge: ReturnType<typeof Wp9GeneralQuestActionResponseSchema.parse> | null =
      null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/general-quests',
        headers,
        payload: { questId: 100008, action: 'challenge' },
      });
      expect(response.statusCode, response.body).toBe(200);
      const parsed = Wp9GeneralQuestActionResponseSchema.parse(response.json());
      if (parsed.won) {
        step4Challenge = parsed;
        break;
      }
    }
    expect(step4Challenge, '活动战斗应在 10 次内取得一次胜利').not.toBeNull();
    expect(step4Challenge!.state.premiumQuestPoints).toBe(140);
    expect(step4Challenge!.state.premiumQuestProgress).toBe(210);
    expect(step4Challenge!.quest.status).toBe('completed');

    const step4 = await claim(100008);
    expect(step4.reputationGained).toBe(2_000);
    expect(step4.state.premiumQuestPoints).toBe(0);

    const step5 = await claim(100010);
    expect(step5.reputationGained).toBe(2_000);
    const step6 = await claim(100012);
    expect(step6.reputationGained).toBe(10_000);
    const step7 = await claim(100014);
    expect(step7.rewards).toEqual([]);
    expect(step7.unappliedRewards).toEqual([]);
    expect(step7.quest.rewardText).toContain('无直接奖励');

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp7.currencies.add(playerId, 'premium_quest_points', 140, BASE_TIME);
    });
    const step8 = await claim(100016);
    expect(step8.rewards).toEqual([]);
    expect(step8.unappliedRewards).toEqual([]);

    const step9 = await claim(100018);
    expect(step9.unlockedHeroTemplateId).toBe('hero_gen_234');
    expect(step9.unappliedRewards).toEqual([]);
    expect(step9.rewards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'CURRENCY', currencyId: 'wp10_artifact:62', amount: 1 }),
      ]),
    );
    expect(step9.state.ownedGeneralIds).toContain(234);
    expect(step9.state.chains.find((chain) => chain.key === 'zhaozilong')).toMatchObject({
      targetOwned: true,
      claimedCount: 9,
      completedCount: 9,
    });
    expect(step9.state.premiumQuestProgress).toBe(210);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/v1/general-quests',
      headers,
      payload: { questId: 100018, action: 'claim' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('EVENT_ALREADY_CLAIMED');

    const finalState = await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return {
        player: await repos.players.findById(playerId),
        enhanceStone: await repos.inventory.findByPlayerItem(
          playerId,
          'item_mat_enhance_stone',
        ),
        points: await repos.wp7.currencies.get(playerId, 'premium_quest_points'),
        // Ch.03：法宝类奖励（treasure_type 36）不再进钱包，改为 wp10 实例法宝。
        artifactWallet: await repos.wp7.currencies.get(playerId, 'artifact'),
        artifacts: await repos.wp10.artifacts.listByPlayer(playerId),
        souls: await repos.wp9.souls.listByPlayer(playerId),
        sunShangxiangFragment: await repos.p5.fragments.findByPlayerTemplate(
          playerId,
          'hero_gen_3003',
        ),
        heroes: await repos.heroes.listByPlayer(playerId),
      };
    });
    expect(finalState.player?.copper).toBe(1_800_000);
    expect(finalState.player?.gold).toBe(8_500);
    expect(finalState.enhanceStone?.quantity).toBe(3_600);
    expect(finalState.points).toBe(0);
    expect(finalState.artifactWallet).toBe(0);
    expect(finalState.artifacts).toHaveLength(2);
    for (const artifact of finalState.artifacts) {
      expect(artifact.templateId).toBeGreaterThan(0);
      expect(artifact.name.length).toBeGreaterThan(0);
      expect(artifact.equippedHeroId).toBeNull();
    }
    expect(finalState.souls.reduce((sum, row) => sum + row.purple, 0)).toBe(3_000);
    expect(finalState.souls.reduce((sum, row) => sum + row.orange, 0)).toBe(1_000);
    expect(finalState.sunShangxiangFragment?.quantity).toBe(1);
    expect(
      finalState.heroes.filter((hero) => hero.templateId === 'hero_gen_3003'),
    ).toHaveLength(1);
  }, 120_000);
});

describe('P9.7 WP21 至尊任务 id=6 武将奖励重复份数', () => {
  it('已拥有孙尚香时 id=6 的两份武将奖励全部折算为碎片', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);
    const headers = guest.headers;
    const playerId = guest.playerId;

    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.players.update(playerId, {
        copper: 2_000_000,
        gold: 20_000,
        level: 100,
        stamina: 1_000,
        updatedAt: BASE_TIME,
      });
      const heroes = await repos.heroes.listByPlayer(playerId);
      for (const hero of heroes) {
        await repos.heroes.update(hero.id, {
          level: 100,
          star: 10,
          updatedAt: BASE_TIME,
        });
      }
      await repos.wp9.souls.insert({
        id: randomUUID(),
        playerId,
        heroId: heroes[0]!.id,
        blue: 0,
        purple: 15_000,
        orange: 5_000,
        red: 0,
        soulLevel: 1,
        soulExp: 0,
        skillPoints: 0,
        gatherLevel: 1,
        gatherUsedToday: 0,
        gatherDate: null,
        updatedAt: BASE_TIME,
      });
      await repos.wp9.quests.insert({
        id: randomUUID(),
        playerId,
        questId: 100_999,
        progress: 200,
        completedAt: BASE_TIME,
        updatedAt: BASE_TIME,
      });
      await repos.heroes.createMany([
        {
          id: randomUUID(),
          playerId,
          templateId: 'hero_gen_3003',
          level: 1,
          star: 1,
          exp: 0,
          isMainHero: false,
          equipmentJson: '{}',
          amuletId: null,
          createdAt: BASE_TIME,
          updatedAt: BASE_TIME,
        },
      ]);
    });
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await repos.wp7.currencies.add(playerId, 'premium_quest_points', 130, BASE_TIME);
      await repos.inventory.add(playerId, 'item_mat_enhance_stone', 10_000, BASE_TIME);
    });

    const claim = async (questId: number) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/general-quests',
        headers,
        payload: { questId, action: 'claim' },
      });
      expect(response.statusCode, response.body).toBe(200);
      return Wp9GeneralQuestActionResponseSchema.parse(response.json());
    };

    await claim(100002);
    await claim(100004);
    const step3 = await claim(100006);
    expect(step3.unlockedHeroTemplateId).toBeNull();
    expect(step3.unappliedRewards).toEqual([]);
    expect(step3.rewards).toContainEqual({ type: 'FRIENDSHIP', amount: 20 });
    expect(step3.rewards).toContainEqual({
      type: 'CURRENCY',
      currencyId: 'hero_fragment:hero_gen_3003',
      currencyLabel: '孙尚香碎片',
      amount: 2,
    });
    expect(step3.state.ownedGeneralIds.filter((id) => id === 3003)).toEqual([3003]);

    const fragments = await app.context.db.withTransaction(async (tx) =>
      createRepositories(tx).p5.fragments.findByPlayerTemplate(playerId, 'hero_gen_3003'),
    );
    expect(fragments?.quantity).toBe(2);
  }, 120_000);
});
