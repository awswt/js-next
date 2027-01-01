/**
 * T6C-9：quests condition_type 进度行为验收。
 *
 * 断言期望值来源（反锚定）：
 * - 在用条件类型、任务 target：原版 `js-origin/extracted/tables/device/quests.json`（镜像于 data/tables/seed/quests-parity.json）
 * - 任务 2001/2003/2006/3001 的条件与描述：原版 quests.json 对应行（condition_type 2 / 39，condition_param1）
 * - 初始快照：新注册玩家冻结初始状态（主公等级 1、初始武将 1 名、初始建筑 1 级，征战/装备/科技/竞技场进度为 0）
 * - 事件进度由 gameplay 真实接口写入，本测试经真实 HTTP 路由验证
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

/** 快照推导类（从原版 quest_condition_types 名称 + quests.json 行语义整理，仅供期望计算，非实现导出）。 */
const SNAPSHOT_DERIVED_TYPES = [3, 26, 27, 28, 40, 41, 44, 46, 47, 52, 53, 62] as const;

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
  it('新注册玩家：快照推导类按冻结初值，其余类型为 0，无未知类型告警副作用', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = await createTestApp();
    try {
      const auth = await registerPlayer(app, 't6c9_initial');
      const view = await fetchQuests(app, auth.token);
      // 原断言出处：quests-parity.json 159 条全部暴露 → 新断言出处：审计 R2-P2-02 + js-origin device/quests.json id=69..72
      // （活跃奖励一~四，condition_type=62 param1=1，由活跃宝箱专用接口发放）不进入主任务列表，159-4=155。
      expect(view.quests).toHaveLength(155);
      const chestRewardQuests = seedQuests.filter(
        (row) => row.condition_type === 62 && row.condition_param1 === 1,
      );
      expect(chestRewardQuests.map((row) => row.id)).toEqual([69, 70, 71, 72]);
      for (const row of chestRewardQuests) {
        expect(view.quests.find((quest) => quest.id === String(row.id)), `活跃宝箱奖励任务不应出现在主列表 quest=${row.id}`).toBeUndefined();
      }

      // ref: 新注册玩家初始快照（主公等级 1、初始武将 1、初始建筑 1 级；征战/装备/科技/竞技场为 0）
      const expectedFreshProgress: Record<number, number> = {
        3: 0, 26: 1, 27: 0, 28: 0, 40: 0, 41: 0, 44: 0, 46: 1, 47: 1, 52: 0, 53: 0, 62: 0,
      };
      for (const type of SNAPSHOT_DERIVED_TYPES) {
        const rows = seedQuests.filter(
          (row) => row.condition_type === type && !(row.condition_type === 62 && row.condition_param1 === 1),
        );
        const raw = expectedFreshProgress[type];
        expect(raw, `type ${type} 缺少初始期望`).toBeDefined();
        for (const row of rows) {
          // ref: 已解码种子任务 target = condition_param1（questTargetFromCondition 契约，禁止 /2）
          const target = questTargetFromCondition(row.condition_param1);
          const found = view.quests.find((quest) => quest.id === String(row.id));
          expect(found?.progress, `快照推导 type=${type} quest=${row.id}`).toBe(
            Math.min(target, raw ?? 0),
          );
        }
      }

      // ref: 其余在用条件类型均依赖 gameplay 事件写入 player_quests，无事件时进度为 0（status ACTIVE）
      for (const row of seedQuests) {
        if ((SNAPSHOT_DERIVED_TYPES as readonly number[]).includes(row.condition_type)) continue;
        const found = view.quests.find((quest) => quest.id === String(row.id));
        expect(found?.progress, `初始进度应为 0 type=${row.condition_type} quest=${row.id}`).toBe(0);
        expect(found?.status, `quest=${row.id}`).toBe('ACTIVE');
      }

      // 未知/不可达类型不再产生 [quests] 告警副作用
      const questWarns = warnSpy.mock.calls.filter((call) => String(call[0]).includes('[quests]'));
      expect(questWarns).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
      await app.close();
    }
  });

  it('事件进度写入后重进不丢，单次事件封顶在 target（任务 5011）', async () => {
    const app = await createTestApp();
    try {
      const auth = await registerPlayer(app, 't6c9_events');
      // ref: 原版 quests.json 任务 5011 condition_type=67、condition_param1=2 → target=ceil(2/2)=1
      const seed5011 = seedQuests.find((row) => row.id === 5011);
      expect(seed5011?.condition_type).toBe(67);
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await recordQuestEvent(repos, app.context.tables, auth.playerId, {
          conditionType: 67,
          delta: 1,
          now: app.context.now(),
        });
      });

      const firstView = await fetchQuests(app, auth.token);
      expect(firstView.quests.find((quest) => quest.id === '5011')).toMatchObject({
        progress: 1,
        target: 1,
        status: 'COMPLETE',
        claimable: true,
      });

      const reenterView = await fetchQuests(app, auth.token);
      expect(reenterView.quests.find((quest) => quest.id === '5011')?.progress).toBe(1);

      // ref: recordQuestEvent 以 target 封顶，重复上报不超发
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

  it('真实接口：战魂兑换特训符按 type=39 定向累加并封顶任务 2006，同类型 2003/3003 保持 0', async () => {
    const app = await createTestApp();
    try {
      const auth = await registerPlayer(app, 't6c9_exchange');
      const headers = { authorization: `Bearer ${auth.token}` };
      // 测试夹具：解锁 city-patrol（主公等级 10，同 wave6c-patrol 测试既有约定）并准备战魂钱包
      await app.context.db.client.execute({
        sql: 'UPDATE players SET level = 10 WHERE id = ?',
        args: [auth.playerId],
      });
      await app.context.db.withTransaction(async (tx) => {
        await createRepositories(tx).mainHero.upsertCurrencies(
          auth.playerId,
          6000,
          0,
          app.context.now(),
        );
      });

      // ref: 已解码种子 data/tables/seed/quests-parity.json 任务 2003/2006/3003 condition_type=39、condition_param1=1000：
      //      #2006「历练兑换」、#2003「捐献历练」、#3003「进贡历练」；目标值直接取 condition_param1=1000（禁止再 /2）；
      //      历练兑换比 1000 战魂 → 1 张特训符（wave6c-patrol.json trainingTalisman.exchange）
      for (const id of [2003, 2006, 3003] as const) {
        const row = seedQuests.find((item) => item.id === id);
        expect(row?.condition_type).toBe(39);
        expect(questTargetFromCondition(row?.condition_param1 ?? null)).toBe(1000);
      }

      // 首次兑换：消耗 1000 历练 → 仅 #2006 进度 = 1000（达 target），status COMPLETE 可领
      const first = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/training/talisman/exchange',
        headers,
        payload: { quantity: 1 },
      });
      expect(first.statusCode, first.body).toBe(200);
      const firstView = await fetchQuests(app, auth.token);
      expect(firstView.quests.find((quest) => quest.id === '2006')).toMatchObject({
        progress: 1000,
        target: 1000,
        status: 'COMPLETE',
        claimable: true,
      });
      // 兑换特训符不是「向师门/国家捐献历练」：同类型 #2003/#3003 不得推进
      for (const id of ['2003', '3003'] as const) {
        expect(firstView.quests.find((quest) => quest.id === id), `quest=${id}`).toMatchObject({
          progress: 0,
          status: 'ACTIVE',
          claimable: false,
        });
      }

      // 第二次兑换：购 2 张消耗 2000 历练（余额 5000→3000）→ #2006 进度封顶 target=1000 不超发
      const second = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/training/talisman/exchange',
        headers,
        payload: { quantity: 2 },
      });
      expect(second.statusCode, second.body).toBe(200);
      const secondView = await fetchQuests(app, auth.token);
      expect(secondView.quests.find((quest) => quest.id === '2006')?.progress).toBe(1000);
      for (const id of ['2003', '3003'] as const) {
        expect(secondView.quests.find((quest) => quest.id === id)?.progress, `quest=${id}`).toBe(0);
      }

      // 负向：余额 3000 不足以支付 4 张所需的 4000 历练 → 400 拒绝，任务进度不变
      const third = await app.inject({
        method: 'POST',
        url: '/api/v1/wp12/training/talisman/exchange',
        headers,
        payload: { quantity: 4 },
      });
      expect(third.statusCode, third.body).toBe(400);
      const thirdView = await fetchQuests(app, auth.token);
      expect(thirdView.quests.find((quest) => quest.id === '2006')?.progress).toBe(1000);

      // 负向交叉：兑换历练不得推进无关的同名 id 语义任务 2001/2002/2004（type 2/7/6 与捐献相关）及 2003/3003
      for (const id of ['2001', '2002', '2004', '2003', '3003'] as const) {
        expect(thirdView.quests.find((quest) => quest.id === id)?.progress, `quest=${id}`).toBe(0);
      }
    } finally {
      await app.close();
    }
  });

  it('同盟捐献不推进师门/国家捐献任务（type 2/6/7），活跃行为仍按次数计', async () => {
    const app = await createTestApp();
    try {
      const leader = await registerPlayer(app, 't6c9_donate_leader');
      const member = await registerPlayer(app, 't6c9_donate_member');
      // 测试夹具：为捐献准备三类货币
      await app.context.db.client.execute({
        sql: 'UPDATE players SET copper = 100000, gold = 50000, spirit = 50000 WHERE id IN (?, ?)',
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
      expect(createRes.statusCode, createRes.body).toBe(200);
      const guildId = Wp13GuildStateResponseSchema.parse(createRes.json()).guild?.id;
      expect(guildId).toBeTruthy();

      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/v1/wp13/guilds/${guildId}/join`,
        headers: memberHeaders,
        payload: {},
      });
      expect(joinRes.statusCode, joinRes.body).toBe(200);
      expect(Wp13JoinGuildResponseSchema.parse(joinRes.json()).status).toBe('JOINED');

      const donate = async (resource: 'COPPER' | 'GOLD' | 'SPIRIT', amount: number): Promise<void> => {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/wp13/guilds/me/donate',
          headers: memberHeaders,
          payload: { resource, amount },
        });
        expect(res.statusCode, res.body).toBe(200);
        expect(Wp13DonateGuildResponseSchema.parse(res.json()).amount).toBe(amount);
      };
      await donate('COPPER', 2000);
      await donate('SPIRIT', 500);
      await donate('GOLD', 300);

      // ref: 原版 activitys 20「同盟捐献」按行为次数累计
      const activityRows = await app.context.db.client.execute({
        sql: "SELECT activity_id, count FROM player_activity_events WHERE player_id = ? AND activity_id = 20 AND period_kind = 'DAILY'",
        args: [member.playerId],
      });
      expect(activityRows.rows).toHaveLength(1);
      expect(Number((activityRows.rows[0] as unknown as { count: number }).count)).toBe(3);

      const view = await fetchQuests(app, member.token);
      // ref: 原版 quests.json 2001/3001 condition_type=2 是师门/国家捐献钱币（非同盟捐献），2002/3002 type=7，2004/3004 type=6
      for (const id of ['2001', '3001', '2002', '3002', '2004', '3004'] as const) {
        const found = view.quests.find((quest) => quest.id === id);
        expect(found?.progress, `同盟捐献不得推进 quest=${id}`).toBe(0);
        expect(found?.status, `quest=${id}`).toBe('ACTIVE');
      }
    } finally {
      await app.close();
    }
  });
});
