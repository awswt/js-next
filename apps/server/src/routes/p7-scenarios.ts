/**
 * Phase 7 WT-1：原版 919 段剧情只读查询与玩家进度记录路由（独立插件，待 DSH 挂载至 routes/index.ts）。
 *
 * 合并提醒：若已将 `p7-scenarios.schema.ts` 纳入 `packages/shared/src/index.ts` 统一导出，
 * 可将下方 Schema 导入路径从相对路径收拢为 `'@js/shared'`。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import { authenticateToken, extractBearerToken, getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import {
  ChapterScenariosResponseSchema,
  ScenarioChapterParamsSchema,
  ScenarioFileSchema,
  ScenarioFilterQuerySchema,
  ScenarioMarkReadRequestSchema,
  ScenarioMarkReadResponseSchema,
  ScenarioProgressListResponseSchema,
  ScenarioStageParamsSchema,
  ScenarioSummaryResponseSchema,
  StageScenariosResponseSchema,
  type ScenarioEntry,
  type ScenarioProgressRecord,
} from '../../../../packages/shared/src/schemas/p7-scenarios.schema.js';

interface ScenarioIndex {
  readonly all: readonly ScenarioEntry[];
  readonly byId: ReadonlyMap<string, ScenarioEntry>;
  readonly byChapter: ReadonlyMap<number, readonly ScenarioEntry[]>;
  readonly byStageId: ReadonlyMap<string, readonly ScenarioEntry[]>;
  readonly totalScenarios: number;
  readonly totalLines: number;
  readonly chaptersSummary: readonly {
    chapter: number;
    scenarioCount: number;
    lineCount: number;
  }[];
}

const scenarioIndexCache = new Map<string, Promise<ScenarioIndex>>();
const progressTableInitialized = new WeakSet<DatabaseHandle>();

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) {
      freezeDeep(child);
    }
  }
  return value;
}

async function resolveScenariosFilePath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'p7-scenarios.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/p7-scenarios.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, { encoding: 'utf8' });
      return candidate;
    } catch {
      // 继续尝试兜底路径
    }
  }
  throw appError('INTERNAL_ERROR', '未找到剧情数据表 p7-scenarios.json');
}

async function loadScenarioIndexInternal(tablesDir: string): Promise<ScenarioIndex> {
  const filePath = await resolveScenariosFilePath(tablesDir);
  const rawText = await readFile(filePath, 'utf8');
  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawText);
  } catch {
    throw appError('INTERNAL_ERROR', '剧情数据表 p7-scenarios.json JSON 解析失败');
  }

  const parsed = ScenarioFileSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw appError('INTERNAL_ERROR', '剧情数据表 p7-scenarios.json 校验失败', {
      issue: parsed.error.issues[0]?.message,
    });
  }

  const all = freezeDeep(parsed.data);
  const byId = new Map<string, ScenarioEntry>();
  const byChapter = new Map<number, ScenarioEntry[]>();
  const byStageId = new Map<string, ScenarioEntry[]>();
  let totalLines = 0;

  for (const entry of all) {
    byId.set(entry.id, entry);
    totalLines += entry.lines.length;

    const chList = byChapter.get(entry.chapter);
    if (chList) chList.push(entry);
    else byChapter.set(entry.chapter, [entry]);

    const stList = byStageId.get(entry.stageId);
    if (stList) stList.push(entry);
    else byStageId.set(entry.stageId, [entry]);
  }

  for (const list of byChapter.values()) Object.freeze(list);
  for (const list of byStageId.values()) Object.freeze(list);

  const chaptersSummary = Array.from(byChapter.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([chapter, list]) => ({
      chapter,
      scenarioCount: list.length,
      lineCount: list.reduce((sum, item) => sum + item.lines.length, 0),
    }));

  return Object.freeze({
    all,
    byId,
    byChapter,
    byStageId,
    totalScenarios: all.length,
    totalLines,
    chaptersSummary: Object.freeze(chaptersSummary),
  });
}

export function getScenarioIndex(tablesDir: string): Promise<ScenarioIndex> {
  const existing = scenarioIndexCache.get(tablesDir);
  if (existing) return existing;
  const promise = loadScenarioIndexInternal(tablesDir).catch((error: unknown) => {
    scenarioIndexCache.delete(tablesDir);
    throw error;
  });
  scenarioIndexCache.set(tablesDir, promise);
  return promise;
}

async function ensureProgressTable(db: DatabaseHandle): Promise<void> {
  if (progressTableInitialized.has(db)) return;
  await db.client.execute({
    sql: `
      CREATE TABLE IF NOT EXISTS p7_scenario_progress (
        player_id TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        stage_id TEXT NOT NULL,
        trigger TEXT NOT NULL,
        skipped INTEGER NOT NULL DEFAULT 0,
        read_at BIGINT NOT NULL,
        PRIMARY KEY (player_id, scenario_id)
      )
    `,
    args: [],
  });
  progressTableInitialized.add(db);
}

function tryOptionalPlayerId(ctx: AppContext, request: FastifyRequest): string | null {
  const token = extractBearerToken(request.headers.authorization);
  if (!token) return null;
  try {
    return authenticateToken(ctx, token).playerId;
  } catch {
    return null;
  }
}

async function listPlayerProgress(
  db: DatabaseHandle,
  playerId: string,
): Promise<ScenarioProgressRecord[]> {
  await ensureProgressTable(db);
  const res = await db.client.execute({
    sql: `
      SELECT scenario_id, stage_id, trigger, skipped, read_at
      FROM p7_scenario_progress
      WHERE player_id = ?
      ORDER BY read_at ASC, scenario_id ASC
    `,
    args: [playerId],
  });
  return res.rows.map((row) => ({
    scenarioId: String(row.scenario_id),
    stageId: String(row.stage_id),
    trigger: row.trigger === 'POST_BATTLE' ? 'POST_BATTLE' : 'PRE_BATTLE',
    skipped: Boolean(Number(row.skipped ?? 0)),
    readAt: Number(row.read_at ?? 0),
  }));
}

async function listPlayerViewedIds(
  ctx: AppContext,
  request: FastifyRequest,
): Promise<string[]> {
  const playerId = tryOptionalPlayerId(ctx, request);
  if (!playerId) return [];
  const records = await listPlayerProgress(ctx.db, playerId);
  return records.map((item) => item.scenarioId);
}

export const p7ScenariosRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  // 只读全量剧情统计摘要
  app.get('/p7/scenarios/summary', async (request) => {
    const index = await getScenarioIndex(ctx.tables.dir);
    const viewedScenarioIds = await listPlayerViewedIds(ctx, request);
    return ScenarioSummaryResponseSchema.parse({
      totalScenarios: index.totalScenarios,
      totalLines: index.totalLines,
      chaptersCovered: index.chaptersSummary.length,
      chapters: index.chaptersSummary,
      viewedScenarioIds,
    });
  });

  // 按章节查询剧情（支持 trigger/category/includeFailure 筛选）
  app.get('/p7/scenarios/chapters/:chapter', async (request) => {
    const { chapter } = parseInput(ScenarioChapterParamsSchema, request.params);
    const query = parseInput(ScenarioFilterQuerySchema, request.query ?? {});
    const index = await getScenarioIndex(ctx.tables.dir);
    const rawList = index.byChapter.get(chapter) ?? [];

    const filtered = rawList.filter((item) => {
      if (query.trigger && item.trigger !== query.trigger) return false;
      if (query.category && item.category !== query.category) return false;
      if (query.includeFailure === false && item.rawTrigger === 'failure') return false;
      return true;
    });

    const totalLines = filtered.reduce((sum, item) => sum + item.lines.length, 0);
    const viewedScenarioIds = await listPlayerViewedIds(ctx, request);
    return ChapterScenariosResponseSchema.parse({
      chapter,
      totalScenarios: filtered.length,
      totalLines,
      scenarios: filtered,
      viewedScenarioIds,
    });
  });

  // 按关卡查询战前 / 战后剧情对白
  app.get('/p7/scenarios/stages/:stageId', async (request) => {
    const { stageId } = parseInput(ScenarioStageParamsSchema, request.params);
    const stage = ctx.tables.stagesById.get(stageId);
    if (!stage) {
      throw appError('NOT_FOUND', '关卡不存在', { stageId });
    }

    const query = parseInput(ScenarioFilterQuerySchema, request.query ?? {});
    const index = await getScenarioIndex(ctx.tables.dir);
    const rawList = index.byStageId.get(stageId) ?? [];

    const filtered = rawList.filter((item) => {
      if (query.trigger && item.trigger !== query.trigger) return false;
      if (query.category && item.category !== query.category) return false;
      if (query.includeFailure === false && item.rawTrigger === 'failure') return false;
      return true;
    });

    const preBattle = filtered.filter((item) => item.trigger === 'PRE_BATTLE');
    const postBattle = filtered.filter((item) => item.trigger === 'POST_BATTLE');
    const viewedScenarioIds = await listPlayerViewedIds(ctx, request);

    return StageScenariosResponseSchema.parse({
      stageId,
      chapter: stage.chapter,
      preBattle,
      postBattle,
      all: filtered,
      viewedScenarioIds,
    });
  });

  // 读取玩家已阅/已跳过剧情进度（需登录）
  app.get('/p7/scenarios/progress', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const records = await listPlayerProgress(ctx.db, auth.playerId);
    return ScenarioProgressListResponseSchema.parse({
      records,
      viewedScenarioIds: records.map((item) => item.scenarioId),
    });
  });

  // 记录剧情已阅 / 一键跳过（需登录，幂等 upsert）
  app.post('/p7/scenarios/progress', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const input = parseInput(ScenarioMarkReadRequestSchema, request.body ?? {});
    const index = await getScenarioIndex(ctx.tables.dir);
    const scenario = index.byId.get(input.scenarioId);
    if (!scenario) {
      throw appError('NOT_FOUND', '剧情段落不存在', { scenarioId: input.scenarioId });
    }

    const now = ctx.now();
    await ensureProgressTable(ctx.db);
    await ctx.db.client.execute({
      sql: `
        INSERT INTO p7_scenario_progress (player_id, scenario_id, stage_id, trigger, skipped, read_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (player_id, scenario_id) DO UPDATE SET
          skipped = excluded.skipped,
          read_at = excluded.read_at
      `,
      args: [
        auth.playerId,
        scenario.id,
        scenario.stageId,
        scenario.trigger,
        input.skipped ? 1 : 0,
        now,
      ],
    });

    const records = await listPlayerProgress(ctx.db, auth.playerId);
    const record: ScenarioProgressRecord = {
      scenarioId: scenario.id,
      stageId: scenario.stageId,
      trigger: scenario.trigger,
      skipped: input.skipped,
      readAt: now,
    };

    return ScenarioMarkReadResponseSchema.parse({
      record,
      viewedScenarioIds: records.map((item) => item.scenarioId),
    });
  });
};
