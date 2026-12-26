/**
 * Phase 7 WT-1 服务端路由集成测试：验证 919 段剧情只读查询与玩家进度落库（不改动公共 routes/index.ts）。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import {
  ChapterScenariosResponseSchema,
  ScenarioMarkReadResponseSchema,
  ScenarioProgressListResponseSchema,
  ScenarioSummaryResponseSchema,
  StageScenariosResponseSchema,
} from '@js/shared';

const TEST_JWT_SECRET = 'p7-scenarios-test-secret-0123456789abcdef';
const cleanupApps = new Set<FastifyInstance>();
const cleanupDirs = new Set<string>();

async function openTestApp(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-p7-story-'));
  cleanupDirs.add(dir);
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'p7-story.db')}`,
    jwtSecret: TEST_JWT_SECRET,
    seedGenerator: () => 1,
    heartbeatIntervalMs: 40,
  });
  cleanupApps.add(app);
  return app;
}

afterEach(async () => {
  for (const app of [...cleanupApps]) {
    cleanupApps.delete(app);
    await app.close().catch(() => undefined);
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
  for (const dir of [...cleanupDirs]) {
    cleanupDirs.delete(dir);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}, 30_000);

describe('p7-scenarios 服务端路由', () => {
  it('只读摘要、章节查询与关卡查询需登录（匿名 401），登录后返回完整 919 段 / 4,245 条对白', async () => {
    const app = await openTestApp();

    // Ch.76 P1-3：剧情查询携带玩家私有已阅进度，不再允许匿名访问。
    for (const url of [
      '/api/v1/p7/scenarios/summary',
      '/api/v1/p7/scenarios/chapters/4?trigger=PRE_BATTLE',
      '/api/v1/p7/scenarios/stages/stage_1_1',
    ]) {
      const anon = await app.inject({ method: 'GET', url });
      expect(anon.statusCode, `${url} 匿名必须 401`).toBe(401);
    }

    const guestRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guestRes.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(JSON.parse(guestRes.body) as unknown);
    const headers = { authorization: `Bearer ${auth.token}` };

    const summaryRes = await app.inject({ method: 'GET', url: '/api/v1/p7/scenarios/summary', headers });
    expect(summaryRes.statusCode).toBe(200);
    const summary = ScenarioSummaryResponseSchema.parse(JSON.parse(summaryRes.body) as unknown);
    expect(summary.totalScenarios).toBe(919);
    expect(summary.totalLines).toBe(4245);
    expect(summary.chaptersCovered).toBe(75);
    expect(summary.viewedScenarioIds).toEqual([]);

    const ch4Res = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/scenarios/chapters/4?trigger=PRE_BATTLE',
      headers,
    });
    expect(ch4Res.statusCode).toBe(200);
    const ch4 = ChapterScenariosResponseSchema.parse(JSON.parse(ch4Res.body) as unknown);
    expect(ch4.chapter).toBe(4);
    expect(ch4.totalScenarios).toBeGreaterThan(0);
    expect(ch4.scenarios.every((item) => item.trigger === 'PRE_BATTLE')).toBe(true);

    const stage11Res = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/scenarios/stages/stage_1_1',
      headers,
    });
    expect(stage11Res.statusCode).toBe(200);
    const stage11 = StageScenariosResponseSchema.parse(JSON.parse(stage11Res.body) as unknown);
    expect(stage11.stageId).toBe('stage_1_1');
    expect(stage11.preBattle.length).toBeGreaterThan(0);
    expect(stage11.postBattle.length).toBeGreaterThan(0);
    expect(stage11.preBattle[0]?.category).toBe('PROLOGUE');

    const badStage = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/scenarios/stages/stage_999_1',
      headers,
    });
    expect(badStage.statusCode).toBe(404);
  });

  it('进度记录接口要求登录，且能幂等落库并回显到只读查询', async () => {
    const app = await openTestApp();

    const unauthGet = await app.inject({ method: 'GET', url: '/api/v1/p7/scenarios/progress' });
    expect(unauthGet.statusCode).toBe(401);

    const guestRes = await app.inject({ method: 'POST', url: '/api/v1/auth/guest', payload: {} });
    expect(guestRes.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(JSON.parse(guestRes.body) as unknown);
    const headers = { authorization: `Bearer ${auth.token}` };

    const missingScenario = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/scenarios/progress',
      headers,
      payload: { scenarioId: 'scen_not_exists', skipped: false },
    });
    expect(missingScenario.statusCode).toBe(404);

    const mark1 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/scenarios/progress',
      headers,
      payload: { scenarioId: 'scen_1130', skipped: false },
    });
    expect(mark1.statusCode).toBe(200);
    const marked1 = ScenarioMarkReadResponseSchema.parse(JSON.parse(mark1.body) as unknown);
    expect(marked1.record).toMatchObject({ scenarioId: 'scen_1130', stageId: 'stage_1_1', skipped: false });
    expect(marked1.viewedScenarioIds).toEqual(['scen_1130']);

    // 同一段再次提交 skipped=true，应幂等覆盖而非重复插入
    const mark2 = await app.inject({
      method: 'POST',
      url: '/api/v1/p7/scenarios/progress',
      headers,
      payload: { scenarioId: 'scen_1130', skipped: true },
    });
    expect(mark2.statusCode).toBe(200);
    const marked2 = ScenarioMarkReadResponseSchema.parse(JSON.parse(mark2.body) as unknown);
    expect(marked2.record.skipped).toBe(true);
    expect(marked2.viewedScenarioIds).toEqual(['scen_1130']);

    const progressRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/scenarios/progress',
      headers,
    });
    expect(progressRes.statusCode).toBe(200);
    const progress = ScenarioProgressListResponseSchema.parse(JSON.parse(progressRes.body) as unknown);
    expect(progress.records).toHaveLength(1);
    expect(progress.records[0]?.skipped).toBe(true);

    // 携带登录态再拉取关卡剧情时，自动附带 viewedScenarioIds
    const stage11AuthedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/p7/scenarios/stages/stage_1_1',
      headers,
    });
    const stage11Authed = StageScenariosResponseSchema.parse(JSON.parse(stage11AuthedRes.body) as unknown);
    expect(stage11Authed.viewedScenarioIds).toContain('scen_1130');
  });
});
