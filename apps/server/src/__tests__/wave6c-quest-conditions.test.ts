/**
 * T6C-9：quests 全量 condition_type 映射与事件埋点验收。
 *
 * 断言期望值来源（反锚定）：
 * - 40 个在用 condition_type、各类型引用任务、target：原版 quests.json / quest_condition_types.json（镜像于 data/tables/seed/quests-parity.json）
 * - 分类：docs/plans/wave6c-condition-map.md（快照推导 / 事件埋点 / 原版废弃不可达）
 * - 初始进度：新注册玩家的冻结初始快照（等级 1、无征战/装备/建筑/科技/竞技场进度）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  QuestsResponseSchema,
  Wp13DonateGuildResponseSchema,
  Wp13GuildStateResponseSchema,
  Wp13JoinGuildResponseSchema,
  questTargetFromCondition,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { recordQuestEvent } from '../services/quests.js';
import {
  EVENT_DRIVEN_CONDITION_TYPES,
  SNAPSHOT_DERIVED_CONDITION_TYPES,
  UNREACHABLE_CONDITION_TYPES,
} from '../services/quests.js';

const TEST_JWT_SECRET = 'wave6c-quest-conditions-test-secret-0123456789';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_PATH = path.resolve(__dirname, '../../../../data/tables/seed/quests-parity.json');

interface SeedQuestRow {
  id: number;
  condition_type: number;
  condition_param1: number | null;
  refresh_type: number;
}

function loadSeedQuests(): SeedQuestRow[] {
  const raw = JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8')) as { quests: SeedQuestRow[] };
  return raw.quests;
}

const seedQuests = loadSeedQuests();

async function createTestApp(): Promise<FastifyInstance> {
  return buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2026, 11, 29, 10, 0, 0),
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
}

async function registerPlayer(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'wave6c-quest-conditions-password' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function fetchQuests(app: FastifyInstance, token: string) {
  const res = await app.inject({
    method: 'GET',
    url: '/api/v1/quests',
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return QuestsResponseSchema.parse(res.json());
}

describe('Wave 6C T6C-9 quest condition_type 收口', () => {
  it('分类并集等于原版在用 40 类且三类互斥', () => {
    // ref: data/tables/extracted/device/quests.json（159 条任务）实际引用 40 个 distinct condition_type
    const inUse = new Set(seedQuests.map((row) => row.condition_type));
    expect(seedQuests).toHaveLength(159);
    expect(inUse.size).toBe(40);

    // ref: docs/plans/wave6c-condition-map.md 分类统计（12 快照 + 25 事件 + 3 不可达）
    expect(SNAPSHOT_DERIVED_CONDITION_TYPES).toHaveLength(12);
    expect(EVENT_DRIVEN_CONDITION_TYPES).toHaveLength(25);
    expect(UNREACHABLE_CONDITION_TYPES).toHaveLength(3);

    const classified = [
      ...SNAPSHOT_DERIVED_CONDITION_TYPES,
      ...EVENT_DRIVEN_CONDITION_TYPES,
      ...UNREACHABLE_CONDITION_TYPES,
    ];
    // 无重复
    expect(new Set(classified).size).toBe(classified.length);
    // 未覆盖数 = 0：在用 40 类全部落类
    expect([...classified].sort((a, b) => a - b)).toEqual([...inUse].sort((a, b) => a - b));
  });

  it('初始玩家：40 类逐一校验初始进度，不可达类型 warn 一次且不抛错', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = await createTestApp();
    try {
      const auth = await registerPlayer(app, 't6c9_initial');
      const view = await fetchQuests(app, auth.token);
      expect(view.quests).toHaveLength(159);

      // ref: 新注册玩家冻结初始快照（等级 1、初始 1 名武将、初始 1 级建筑；征战/装备/科技/竞技场进度为 0）
      const expectedFreshProgress: Record<number, number> = {
        3: 0, 26: 1, 27: 0, 28: 0, 40: 0, 41: 0, 44: 0, 46: 1, 47: 1, 52: 0, 53: 0, 62: 0,
      };
      for (const type of SNAPSHOT_DERIVED_CONDITION_TYPES) {
        const rows = seedQuests.filter((row) => row.condition_type === type);
        const expected = expectedFreshProgress[type];
        expect(expected, `type ${type} 缺少初始期望`).toBeDefined();
        for (const row of rows) {
          const target = questTargetFromCondition(row.condition_param1);
          const found = view.quests.find((quest) => quest.id === String(row.id));
          // ref: deriveQuestProgress 快照推导值，截断到 target
          expect(found?.progress, `快照推导 type=${type} quest=${row.id}`).toBe(
            Math.min(target, expected ?? -1),
          );
        }
      }

      // ref: 事件埋点类与不可达类在无 gameplay 事件时初始进度为 0
      for (const type of [...EVENT_DRIVEN_CONDITION_TYPES, ...UNREACHABLE_CONDITION_TYPES]) {
        for (const row of seedQuests.filter((item) => item.condition_type === type)) {
          const found = view.quests.find((quest) => quest.id === String(row.id));
          expect(found?.progress, `初始进度应为 0 type=${type} quest=${row.id}`).toBe(0);
          if (UNREACHABLE_CONDITION_TYPES.includes(type)) {
            expect(found?.status).toBe('ACTIVE');
          }
        }
      }

      // 不可达类型（5 文物古籍 / 39 历练 / 66 原版客户端引导上报）：warn 按类型去重各一次
      for (const type of UNREACHABLE_CONDITION_TYPES) {
        const warns = warnSpy.mock.calls.filter((call) =>
          String(call[0]).includes(`condition_type=${type}`),
        );
        expect(warns, `不可达类型 ${type} 应 warn 一次`).toHaveLength(1);
        expect(String(warns[0]?.[0])).toContain('不可达');
      }
    } finally {
      warnSpy.mockRestore();
      await app.close();
    }
  });

  it('25 个事件埋点类型：recordQuestEvent 逐类型累加、落库且重进不丢', async () => {
    const app = await createTestApp();
    try {
      const auth = await registerPlayer(app, 't6c9_events');
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        for (const conditionType of EVENT_DRIVEN_CONDITION_TYPES) {
          await recordQuestEvent(repos, app.context.tables, auth.playerId, {
            conditionType,
            delta: 1,
            now: app.context.now(),
          });
        }
      });

      const firstView = await fetchQuests(app, auth.token);
      for (const type of EVENT_DRIVEN_CONDITION_TYPES) {
        const rows = seedQuests.filter((row) => row.condition_type === type);
        for (const row of rows) {
          const target = questTargetFromCondition(row.condition_param1);
          const found = firstView.quests.find((quest) => quest.id === String(row.id));
          // ref: recordQuestEvent 单次 delta=1 → player_quests 存储进度 1，截断到 target
          expect(found?.progress, `事件埋点 type=${type} quest=${row.id}`).toBe(Math.min(target, 1));
        }
      }

      // 重进（再次 GET）不丢失已累加进度
      const reenterView = await fetchQuests(app, auth.token);
      expect(reenterView.quests.map((q) => [q.id, q.progress])).toEqual(
        firstView.quests.map((q) => [q.id, q.progress]),
      );

      // 精准单任务：type 67（raise_general）quest 5011，原版 quests.json condition_param1=2
      // → questTargetFromCondition(2)=ceil(2/2)=1，单次 delta=1 即达标
      const quest5011 = firstView.quests.find((quest) => quest.id === '5011');
      expect(quest5011).toMatchObject({ progress: 1, target: 1, status: 'COMPLETE', claimable: true });
      // 第二次上报不超发：进度封顶在 target=1
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await recordQuestEvent(repos, app.context.tables, auth.playerId, {
          conditionType: 67,
          delta: 1,
          now: app.context.now(),
        });
      });
      const afterSecond = await fetchQuests(app, auth.token);
      expect(afterSecond.quests.find((quest) => quest.id === '5011')?.progress).toBe(1);
    } finally {
      await app.close();
    }
  });

  it('wp13 同盟捐献按资源上报 cost 条件（2 钱币 / 6 元宝 / 7 灵气），数量=捐献额并封顶 target', async () => {
    const app = await createTestApp();
    try {
      const leader = await registerPlayer(app, 't6c9_donate_leader');
      const member = await registerPlayer(app, 't6c9_donate_member');
      // ref: chargeRewards（phase5.ts）COPPER→copper、GOLD→gold、SPIRIT→spirit；给捐献者备足三类资源
      await app.context.db.client.execute({
        sql: `UPDATE players SET copper = 100000, gold = 50000, spirit = 50000 WHERE id IN (?, ?)`,
        args: [leader.playerId, member.playerId],
      });

      const leaderHeaders = { authorization: `Bearer ${leader.token}` };
      const memberHeaders = { authorization: `Bearer ${member.token}` };

      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/wp13/guilds',
        headers: leaderHeaders,
        payload: { name: '岐山同盟', tag: 'QS', joinPolicy: 'OPEN' },
      });
      expect(createRes.statusCode).toBe(200);
      const created = Wp13GuildStateResponseSchema.parse(createRes.json());
      const guildId = created.guild?.id;
      expect(guildId).toBeTruthy();

      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/v1/wp13/guilds/${guildId}/join`,
        headers: memberHeaders,
        payload: {},
      });
      expect(joinRes.statusCode).toBe(200);
      expect(Wp13JoinGuildResponseSchema.parse(joinRes.json()).status).toBe('JOINED');

      // ref: 原版 quests.json 2001/3001 condition_type=2 condition_param1=10000（向师门/国家捐献钱币）
      //      → questTargetFromCondition(10000)=5000
      const donate = async (resource: 'COPPER' | 'GOLD' | 'SPIRIT', amount: number): Promise<void> => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/guilds/me/donate',
          headers: memberHeaders,
          payload: { resource, amount },
        });
        expect(res.statusCode, res.body).toBe(200);
        const parsed = Wp13DonateGuildResponseSchema.parse(res.json());
        expect(parsed.resource).toBe(resource);
        expect(parsed.amount).toBe(amount);
      };
      await donate('COPPER', 2000);
      await donate('SPIRIT', 500);
      await donate('GOLD', 300);

      // bugfix-review-loop P1-2：活跃计数按「行为次数」计，不得把捐献额当 delta 放大（原版 activitys 20 按次数计分）
      const activityRows = await app.context.db.client.execute({
        sql: "SELECT activity_id, count FROM player_activity_events WHERE player_id = ? AND activity_id = 20 AND period_kind = 'DAILY'",
        args: [member.playerId],
      });
      expect(activityRows.rows).toHaveLength(1);
      expect(Number((activityRows.rows[0] as unknown as { count: number }).count)).toBe(3);

      const view = await fetchQuests(app, member.token);
      const progressOf = (id: string) => view.quests.find((quest) => quest.id === id)?.progress;
      // ref: quests.json 2001/3001 type 2 param1=10000 → target 5000；delta=2000 → 进度 2000
      expect(progressOf('2001')).toBe(2000);
      expect(progressOf('3001')).toBe(2000);
      // ref: quests.json 2002/3002 type 7 param1=10000 → target 5000；delta=500 → 进度 500
      expect(progressOf('2002')).toBe(500);
      expect(progressOf('3002')).toBe(500);
      // ref: quests.json 2004/3004 type 6 param1=2 → target 1；delta=300 封顶为 1（状态 COMPLETE）
      expect(progressOf('2004')).toBe(1);
      expect(progressOf('3004')).toBe(1);
      expect(view.quests.find((quest) => quest.id === '2004')?.status).toBe('COMPLETE');
    } finally {
      await app.close();
    }
  });
});
