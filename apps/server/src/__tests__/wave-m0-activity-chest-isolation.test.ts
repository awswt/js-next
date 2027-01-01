import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  ActivityClaimResponseSchema,
  AuthResponseSchema,
  PlayerStateResponseSchema,
  QuestsResponseSchema,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createRepositories } from '../db/repositories.js';
import { activityBonusProgress, recordQuestEvent } from '../services/quests.js';

const TEST_JWT_SECRET = 'wave-m0-activity-chest-isolation-secret-0123456789';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_PATH = path.resolve(__dirname, '../../../../data/tables/seed/quests-parity.json');

interface ActivityRankSeed { id: number; req: number; }

function loadSeedActivityRanks(): ActivityRankSeed[] {
  const raw = JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8')) as { activityRanks: ActivityRankSeed[] };
  return raw.activityRanks;
}

const apps: FastifyInstance[] = [];
afterEach(async () => {
  while (apps.length > 0) {
    const app = apps.pop();
    if (app) await app.close();
  }
});

async function createTestApp(): Promise<FastifyInstance> {
  const app = await buildApp({
    logger: false,
    databaseUrl: ':memory:',
    jwtSecret: TEST_JWT_SECRET,
    jwtTtlSec: 30 * 86_400,
    now: () => Date.UTC(2027, 0, 2, 10, 0, 0),
    authRateLimit: false,
    gmEnabled: false,
    gmAccount: false,
    redisUrl: null,
  });
  apps.push(app);
  return app;
}

async function registerPlayer(app: FastifyInstance, username: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: { username, password: 'activity-chest-isolation-password' },
  });
  expect(res.statusCode).toBe(201);
  return AuthResponseSchema.parse(res.json());
}

async function getStamina(app: FastifyInstance, headers: Record<string, string>): Promise<number> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/player/state', headers });
  expect(res.statusCode).toBe(200);
  return PlayerStateResponseSchema.parse(res.json()).player.stamina;
}

describe('M0-05 活跃宝箱与主任务隔离（R2-P2-02）', () => {
  it('主任务列表不暴露 69..72 活跃奖励任务，10 活跃度下无法经 /quests/69..72/claim 双领体力', async () => {
    // ref: 审计 R2-P2-02（audit/bugs/2027-01-02-phase11-wave-m0-backend-hotfix-audit-round2.md）
    // ref: js-origin device/quests.json id=69/70/71/72（活跃奖励一~四，condition_type=62 param0=1..4 param1=1）由活跃宝箱专用接口发放；
    //      159 条普通任务中排除这 4 条 → 155 条；id=51 初级活跃度（condition_type=62 param0=1 param1=0）仍在主任务列表
    const app = await createTestApp();
    const auth = await registerPlayer(app, 'wave_m0_chest_isolation');
    const headers = { authorization: `Bearer ${auth.token}` };

    const initialRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers });
    expect(initialRes.statusCode).toBe(200);
    const initial = QuestsResponseSchema.parse(initialRes.json());
    expect(initial.quests).toHaveLength(155);
    for (const chestQuestId of ['69', '70', '71', '72']) {
      expect(initial.quests.find((quest) => quest.id === chestQuestId)).toBeUndefined();
    }
    // ref: quests.id=51 condition_param1=0 → questTargetFromCondition 下限 1；初始活跃度 0 < activity_ranks id=1 req=10
    expect(initial.quests.find((quest) => quest.id === '51')).toMatchObject({
      id: '51',
      target: 1,
      progress: 0,
      status: 'ACTIVE',
      claimable: false,
    });

    // ref: activitys.id=14 cond_param=10（单次记 10 分）→ 达到 activity_ranks id=1 req=10
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await recordQuestEvent(repos, app.context.tables, auth.playerId, {
        activityId: 14,
        uiButtonId: 44,
        delta: 1,
        now: app.context.now(),
      });
    });
    const afterRes = await app.inject({ method: 'GET', url: '/api/v1/quests', headers });
    expect(afterRes.statusCode).toBe(200);
    const after = QuestsResponseSchema.parse(afterRes.json());
    expect(after.quests.find((quest) => quest.id === '51')).toMatchObject({
      progress: 1,
      target: 1,
      status: 'COMPLETE',
      claimable: true,
    });

    const staminaBefore = await getStamina(app, headers);
    for (const chestQuestId of ['69', '70', '71', '72']) {
      const blocked = await app.inject({
        method: 'POST',
        url: `/api/v1/quests/${chestQuestId}/claim`,
        headers,
        payload: {},
      });
      expect(blocked.statusCode).toBe(404);
      expect(blocked.json().code).toBe('NOT_FOUND');
    }
    expect(await getStamina(app, headers)).toBe(staminaBefore);

    // 正向：活跃宝箱专用接口仍可领取一次（ref: quest_rewards idquest=69 reward_type=11 param1=1 → STAMINA×1）
    const chestRes = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/chests/1/claim',
      headers,
      payload: {},
    });
    expect(chestRes.statusCode).toBe(200);
    const chestClaimed = ActivityClaimResponseSchema.parse(chestRes.json());
    expect(chestClaimed.rewards).toEqual([{ type: 'STAMINA', amount: 1 }]);
    expect(chestClaimed.playerState.player.stamina).toBe(staminaBefore + 1);
    const duplicateChest = await app.inject({
      method: 'POST',
      url: '/api/v1/activity/chests/1/claim',
      headers,
      payload: {},
    });
    expect(duplicateChest.statusCode).toBe(409);
    // 领完真实宝箱后主任务领取入口依旧不可达
    const stillBlocked = await app.inject({ method: 'POST', url: '/api/v1/quests/69/claim', headers, payload: {} });
    expect(stillBlocked.statusCode).toBe(404);
  });

  it('condition_type=62 进度按 activity_ranks.req 门槛判定，而不是 floor(activityScore/10)', () => {
    // ref: js-origin device/activity_ranks.json req = 10/50/80/100（id=1..4）
    // ref: js-origin device/quest_condition_types.json id=62 activity_bonus param0_name=level（宝箱档位）
    const ranks = loadSeedActivityRanks();
    expect(ranks.map((row) => [row.id, row.req])).toEqual([[1, 10], [2, 50], [3, 80], [4, 100]]);
    expect(activityBonusProgress(9, 1, ranks)).toBe(0);
    expect(activityBonusProgress(10, 1, ranks)).toBe(1);
    expect(activityBonusProgress(49, 2, ranks)).toBe(0);
    expect(activityBonusProgress(50, 2, ranks)).toBe(1);
    expect(activityBonusProgress(79, 3, ranks)).toBe(0);
    expect(activityBonusProgress(80, 3, ranks)).toBe(1);
    expect(activityBonusProgress(99, 4, ranks)).toBe(0);
    expect(activityBonusProgress(100, 4, ranks)).toBe(1);
    expect(activityBonusProgress(0, 1, ranks)).toBe(0);
    expect(activityBonusProgress(-5, 1, ranks)).toBe(0);
    expect(activityBonusProgress(100, 9, ranks)).toBe(0);
  });
});
