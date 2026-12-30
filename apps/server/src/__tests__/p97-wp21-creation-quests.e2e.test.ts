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

describe('P9.7 WP21 橙将任务链（高级招募旧线已下线）', () => {
  it('GET /general-quests 仅下发三条普通橙将链，不再包含 zhaozilong 伪链与 100000+ 旧任务', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/general-quests',
      headers: guest.headers,
    });
    expect(res.statusCode, res.body).toBe(200);
    const state = Wp9GeneralQuestsResponseSchema.parse(res.json());

    // ref: P-01 下线旧高级招募（明月/赵云）链路 + Q-01 第 5 条：WP21_ORANGE_QUEST_CHAINS 仅保留三条真链，展示名取各自 quest_gens 将领名（关圣帝君/二郎真君/斗姆元君）。
    expect(state.chains.map((chain) => chain.generalName)).toEqual(['关圣帝君', '二郎真君', '斗姆元君']);
    // key 枚举已收紧为三条真链；旧伪链 zhaozilong 不得出现在下发结果中。
    const chainKeys: string[] = state.chains.map((chain) => chain.key as string);
    expect(chainKeys).toEqual(['guanyu', 'yangjian', 'doumuyuanjun']);
    expect(chainKeys).not.toContain('zhaozilong');
    expect(state.quests.some((quest) => quest.id >= 100000)).toBe(false);
  });

  it('旧高级招募入口 100000+id 返回 409 且不推进进度、不发孙尚香或碎片', async () => {
    const app = await makeApp();
    const guest = await createGuest(app);

    for (const questId of [100002, 100006]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/general-quests',
        headers: guest.headers,
        payload: { questId, action: 'claim' },
      });
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().code).toBe('PREREQUISITE_NOT_MET');
      expect(res.json().message).toContain('/api/v1/premium-quests');
    }

    const playerRes = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: guest.headers,
    });
    expect(playerRes.statusCode, playerRes.body).toBe(200);
    const player = PlayerStateResponseSchema.parse(playerRes.json());
    expect(player.heroes.some((hero) => hero.templateId === 'hero_gen_3003')).toBe(false);
    expect(player.heroes.some((hero) => hero.templateId === 'hero_gen_211')).toBe(false);
  });
});
