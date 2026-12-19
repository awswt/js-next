/**
 * P4-0：GET /api/v1/campaign/stages 集成测试。
 * 真实 Fastify + 临时 SQLite，只读接口不依赖玩家数据；同时验证与挑战结算的单一数据源一致性。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ApiErrorResponseSchema,
  AuthResponseSchema,
  CampaignResultResponseSchema,
  CampaignStagesResponseSchema,
  CampaignSweepResponseSchema,
  type CampaignStagesResponse,
} from '@js/shared';
import { buildApp } from '../app.js';
import { loadTables } from '../config/table-loader.js';
import { createRepositories } from '../db/repositories.js';

const TEST_JWT_SECRET = 'phase4-stages-test-secret-0123456789abcdef';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

async function removeTempDir(dir: string, maxWaitMs = 15_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(dir, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

async function openApp(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-stages-e2e-'));
  cleanupDirs.add(dir);
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'stages.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 6,
    heartbeatIntervalMs: 40,
  });
  cleanupApps.add(app);
  return app;
}

afterEach(async () => {
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    try {
      await app.close();
    } catch {
      // 忽略重复关闭
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    await removeTempDir(dir);
  }
}, 30_000);

describe('GET /api/v1/campaign/stages', () => {
  it('无需登录即可读取，返回与配置表一致的两章 12 关及敌方九宫格映射', async () => {
    const app = await openApp();
    const tables = await loadTables();
    const response = await app.inject({ method: 'GET', url: '/api/v1/campaign/stages' });
    expect(response.statusCode).toBe(200);
    const body = CampaignStagesResponseSchema.parse(JSON.parse(response.body) as unknown);

    expect(body.source).toBe('seed');
    expect(body.chapters.length).toBeGreaterThanOrEqual(2);
    expect(body.chapters.slice(0, 2).map((chapter) => chapter.chapter)).toEqual([1, 2]);
    expect(body.chapters.slice(0, 2).map((chapter) => chapter.chapterName)).toEqual(['封印之地', '董卓之乱']);
    expect(body.stages).toHaveLength(tables.stages.length);
    expect(body.stages.map((stage) => stage.stageId)).toEqual(
      [...tables.stages]
        .sort((a, b) => a.chapter - b.chapter || a.index - b.index)
        .map((stage) => stage.id),
    );
    // 章节内关卡数与展开列表一致
    expect(body.chapters.reduce((sum, chapter) => sum + chapter.stages.length, 0)).toBe(body.stages.length);

    const first = body.stages.find((stage) => stage.stageId === 'stage_1_1');
    expect(first).toBeDefined();
    expect(first).toMatchObject({
      chapter: 1,
      index: 1,
      difficulty: 'NORMAL',
      recommendedPower: 800,
      staminaCost: 5,
      unlockAfter: null,
    });
    expect(first?.enemies.map((enemy) => enemy.name)).toEqual(['典韦', '貂蝉']);
    expect(first?.enemies.map((enemy) => enemy.heroId)).toEqual(['hero_dianwei', 'hero_diaochan']);
    expect(first?.enemies.every((enemy) => enemy.slot >= 0 && enemy.slot <= 8)).toBe(true);
    expect(first?.firstClearRewards.length).toBeGreaterThan(0);
    expect(first?.normalRewards.length).toBeGreaterThan(0);

    const boss = body.stages.find((stage) => stage.stageId === 'stage_1_6');
    expect(boss).toMatchObject({ difficulty: 'BOSS', unlockAfter: 'stage_1_5' });
    expect(boss?.enemies).toHaveLength(3);
    expect(boss?.enemies.every((enemy) => enemy.name.length > 0 && enemy.title.length > 0)).toBe(true);
    expect(boss?.enemies.every((enemy) => enemy.star === 2)).toBe(true);

    // 所有敌方 heroId 必须能在 heroes 表中找到对应名称（禁止占位/硬编码名）
    for (const stage of body.stages) {
      for (const enemy of stage.enemies) {
        const hero = tables.heroesById.get(enemy.heroId);
        expect(hero, `${stage.stageId} 敌方 ${enemy.heroId} 应在 heroes 表中`).toBeDefined();
        expect(enemy.name).toBe(hero?.name);
        expect(enemy.faction).toBe(hero?.faction);
      }
    }
  });

  it('返回的关卡配置可直接驱动权威挑战接口（单一数据源）', async () => {
    const app = await openApp();
    const catalog = CampaignStagesResponseSchema.parse(
      JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/campaign/stages' })).body) as unknown,
    );
    const stage = catalog.stages.find((item) => item.stageId === 'stage_1_1');
    expect(stage).toBeDefined();

    const guest = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guest.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(JSON.parse(guest.body) as unknown);

    const authHeaders = { authorization: `Bearer ${auth.token}` };
    const before = JSON.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/player/state', headers: authHeaders })).body,
    ) as { player: { stamina: number } };

    const challenge = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/challenge',
      headers: { authorization: `Bearer ${auth.token}` },
      payload: { stageId: stage?.stageId },
    });
    expect(challenge.statusCode).toBe(200);
    const result = CampaignResultResponseSchema.parse(JSON.parse(challenge.body) as unknown);
    expect(result.battleReport).not.toBeNull();
    expect(result.replayId).not.toBeNull();
    // 体力扣减与目录中的 staminaCost 一致
    const state = await app.inject({
      method: 'GET',
      url: '/api/v1/player/state',
      headers: authHeaders,
    });
    const parsed = JSON.parse(state.body) as { player: { stamina: number; maxStamina: number } };
    expect(stage?.staminaCost).toBe(5);
    expect(before.player.stamina - parsed.player.stamina).toBe(stage?.staminaCost);
  });

  it('扫荡仅对三星通关开放：1★/2★ 通关返回 400 且不扣体力不发奖，3★ 后可正常扫荡', async () => {
    const app = await openApp();
    const guest = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guest.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(JSON.parse(guest.body) as unknown);
    const headers = { authorization: `Bearer ${auth.token}` };
    const readState = async () =>
      (JSON.parse((await app.inject({ method: 'GET', url: '/api/v1/player/state', headers })).body) as {
        player: { stamina: number; copper: number };
        campaign: { stageId: string; stars: number; clears: number; dailyAttempts: number }[];
      });
    const before = await readState();
    const now = Date.now();
    const playerId = auth.playerId;

    // 直接落一条 2★ 通关记录，模拟“已通关但未满星”的玩家进度。
    await app.context.db.withTransaction(async (tx) => {
      await createRepositories(tx).campaign.create({
        playerId,
        stageId: 'stage_1_1',
        stars: 2,
        clearedAt: now,
        dailyAttempts: 1,
        clears: 1,
        updatedAt: now,
      });
    });

    for (const stars of [2, 1]) {
      await app.context.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const progress = await repos.campaign.findByPlayerAndStage(playerId, 'stage_1_1');
        if (!progress) throw new Error('测试进度未写入');
        await repos.campaign.update(progress.id, { stars });
      });
      const rejected = await app.inject({
        method: 'POST',
        url: '/api/v1/campaign/sweep',
        headers,
        payload: { stageId: 'stage_1_1', count: 1 },
      });
      expect(rejected.statusCode).toBe(400);
      const error = ApiErrorResponseSchema.parse(JSON.parse(rejected.body) as unknown);
      expect(error.code).toBe('STAGE_NOT_CLEARED');
      expect(error.details).toMatchObject({ requiredStars: 3, currentStars: stars });
      const unchanged = await readState();
      expect(unchanged.player.stamina).toBe(before.player.stamina);
      expect(unchanged.player.copper).toBe(before.player.copper);
      expect(unchanged.campaign.find((item) => item.stageId === 'stage_1_1')).toMatchObject({
        stars,
        clears: 1,
        dailyAttempts: 1,
      });
    }

    // 升到 3★ 后同一接口放行：按 1 次扫荡结算常规奖励并扣体力。
    await app.context.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const progress = await repos.campaign.findByPlayerAndStage(playerId, 'stage_1_1');
      if (!progress) throw new Error('测试进度未写入');
      await repos.campaign.update(progress.id, { stars: 3 });
    });
    const swept = await app.inject({
      method: 'POST',
      url: '/api/v1/campaign/sweep',
      headers,
      payload: { stageId: 'stage_1_1', count: 1 },
    });
    expect(swept.statusCode).toBe(200);
    const result = CampaignSweepResponseSchema.parse(JSON.parse(swept.body) as unknown);
    expect(result.stageId).toBe('stage_1_1');
    expect(result.count).toBe(1);
    expect(result.rewards.length).toBeGreaterThan(0);
    const after = await readState();
    expect(after.player.stamina).toBe(before.player.stamina - 5);
    expect(after.player.copper).toBeGreaterThan(before.player.copper);
    expect(after.campaign.find((item) => item.stageId === 'stage_1_1')).toMatchObject({
      stars: 3,
      clears: 2,
      dailyAttempts: 2,
    });
  });
});
