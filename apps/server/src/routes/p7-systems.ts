/**
 * Phase 7.5 Wave 5：
 * - 主角（hero_main / 云策）男女双性别持久化切换（GET/POST /api/v1/p7/hero-main/gender）
 * - 养成深度全量配置：兵书 83 + 武将升阶 165/18 + 神将星盘 9/450（GET /api/v1/p7/progression）
 * - 军团（16 表核心）+ 国家战（官渡之战 47 城/13 战卡）（GET /api/v1/p7/guild-nation）
 * - 天梯 + 乱斗 + 团战 47 城 + 突袭 10 关 + 营救 12 关（GET /api/v1/p7/pvp-coop）
 * - 洞天福地（14 境）/ 皇陵探宝（23 冢）权威探索结算（POST /api/v1/p7/dongtian-grave/explore）
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { settlePlayerState, utcDateString } from '../services/player-state.js';
import { recordQuestEvent } from '../services/quests.js';

const DAILY_EXPLORE_LIMIT = 10;

const GenderBodySchema = z.object({
  gender: z.enum(['MALE', 'FEMALE']),
});

const ExploreBodySchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string().min(1).max(64),
});

const systemTablesInitialized = new WeakSet<DatabaseHandle>();
const jsonCache = new Map<string, Promise<unknown>>();

async function resolveSeedPath(tablesDir: string, filename: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, filename),
    path.resolve(SERVER_ROOT, '../../data/tables/seed', filename),
  ];
  for (const p of candidates) {
    try {
      await readFile(p, 'utf8');
      return p;
    } catch {
      // try next
    }
  }
  throw appError('INTERNAL_ERROR', `未找到配置表 ${filename}`);
}

function loadSeedJson<T>(tablesDir: string, filename: string): Promise<T> {
  const key = `${tablesDir}::${filename}`;
  let promise = jsonCache.get(key);
  if (!promise) {
    promise = (async () => {
      const p = await resolveSeedPath(tablesDir, filename);
      return JSON.parse(await readFile(p, 'utf8')) as unknown;
    })().catch((err: unknown) => {
      jsonCache.delete(key);
      throw err;
    });
    jsonCache.set(key, promise);
  }
  return promise as Promise<T>;
}

async function ensureSystemTables(db: DatabaseHandle): Promise<void> {
  if (systemTablesInitialized.has(db)) return;
  const intType = db.dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
  await db.client.execute({
    sql: `
      CREATE TABLE IF NOT EXISTS p7_player_profile (
        player_id TEXT PRIMARY KEY,
        hero_gender TEXT NOT NULL DEFAULT 'MALE',
        updated_at ${intType} NOT NULL
      )
    `,
    args: [],
  });
  await db.client.execute({
    sql: `
      CREATE TABLE IF NOT EXISTS p7_explore_daily (
        player_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        used_count ${intType} NOT NULL DEFAULT 0,
        updated_at ${intType} NOT NULL,
        PRIMARY KEY (player_id, date_key)
      )
    `,
    args: [],
  });
  systemTablesInitialized.add(db);
}

interface DongtianEntry {
  id: string;
  name: string;
  unlockLevel?: number;
  dimension?: number;
}

interface GraveEntry {
  id: string;
  name: string;
  minLevel?: number;
  maxLevel?: number;
  unlockLevel?: number;
}

interface DongtianGraveCatalog {
  dongtians: DongtianEntry[];
  graves: GraveEntry[];
}

export const p7SystemsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
  const wp8Guard = requireAuthAndUnlock(ctx, 'wp8-progression');
  // 启动阶段完成辅助表建表，避免新账号首屏并发请求在慢事务期间裸 CREATE TABLE 触发 SQLITE_BUSY。
  await ensureSystemTables(ctx.db);

  // 主角性别读取
  app.get('/p7/hero-main/gender', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    await ensureSystemTables(ctx.db);
    const res = await ctx.db.client.execute({
      sql: 'SELECT hero_gender FROM p7_player_profile WHERE player_id = ?',
      args: [auth.playerId],
    });
    const raw = res.rows[0]?.hero_gender;
    const gender = raw === 'FEMALE' ? 'FEMALE' : 'MALE';
    return { gender };
  });

  // 主角性别切换（男主云策 <-> 女主云策，对应原版 hero1/heroine02 双模型与 face10/face11 双立绘）
  app.post('/p7/hero-main/gender', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(GenderBodySchema, request.body ?? {});
    const now = ctx.now();
    await ctx.db.serializeWrite(async () => {
      await ctx.db.client.execute({
        sql: `
          INSERT INTO p7_player_profile (player_id, hero_gender, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT (player_id) DO UPDATE SET
            hero_gender = excluded.hero_gender,
            updated_at = excluded.updated_at
        `,
        args: [auth.playerId, body.gender, now],
      });
    });
    return { gender: body.gender, updatedAt: now };
  });

  // Wave 5A: 兵书 + 升阶 + 神将星盘全量配置
  app.get('/p7/progression', { preHandler: wp8Guard }, async () => {
    return loadSeedJson(ctx.tables.dir, 'p7-progression.json');
  });

  // Wave 5B: 军团 + 国家战（官渡之战 47 城）
  app.get('/p7/guild-nation', { preHandler: authGuard }, async () => {
    return loadSeedJson(ctx.tables.dir, 'p7-guild-nation.json');
  });

  // Wave 5C: 天梯 + 乱斗 + 团战 + 突袭 + 营救
  app.get('/p7/pvp-coop', { preHandler: authGuard }, async () => {
    return loadSeedJson(ctx.tables.dir, 'p7-pvp-coop.json');
  });

  // 洞天福地 / 皇陵探宝权威探索结算（每日限 10 次 + 防越级奖励缩放）
  app.post('/p7/dongtian-grave/explore', { preHandler: requireAuthAndUnlock(ctx, 'adventure') }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ExploreBodySchema, request.body ?? {});
    const catalog = await loadSeedJson<DongtianGraveCatalog>(ctx.tables.dir, 'p7-dongtian-grave.json');
    const target =
      body.kind === 'dongtian'
        ? catalog.dongtians.find((d) => d.id === body.id)
        : catalog.graves.find((g) => g.id === body.id);
    if (!target) {
      throw appError('NOT_FOUND', `未找到目标秘境：${body.id}`);
    }

    const now = ctx.now();
    const dateKey = utcDateString(now);
    // 原子扣减当日探索次数，杜绝并发刷资源；裸写与普通事务共用 DB 写队列。
    const dailyUsed = await ctx.db.serializeWrite(async () => {
      await ctx.db.client.execute({
        sql: `
          INSERT INTO p7_explore_daily (player_id, date_key, used_count, updated_at)
          VALUES (?, ?, 0, ?)
          ON CONFLICT (player_id, date_key) DO NOTHING
        `,
        args: [auth.playerId, dateKey, now],
      });
      const incRes = await ctx.db.client.execute({
        sql: `
          UPDATE p7_explore_daily
          SET used_count = used_count + 1, updated_at = ?
          WHERE player_id = ? AND date_key = ? AND used_count < ?
        `,
        args: [now, auth.playerId, dateKey, DAILY_EXPLORE_LIMIT],
      });
      if ((incRes.rowsAffected ?? 0) === 0) return null;
      const usedRes = await ctx.db.client.execute({
        sql: 'SELECT used_count FROM p7_explore_daily WHERE player_id = ? AND date_key = ?',
        args: [auth.playerId, dateKey],
      });
      return Number(usedRes.rows[0]?.used_count ?? 1);
    });
    if (dailyUsed === null) {
      throw appError('CONFLICT', `今日洞天/皇陵探索次数已用完（每日限 ${DAILY_EXPLORE_LIMIT} 次）`);
    }

    const rawTier =
      body.kind === 'dongtian'
        ? Math.max(1, Number((target as DongtianEntry).unlockLevel ?? 10))
        : Math.max(1, Number((target as GraveEntry).minLevel ?? (target as GraveEntry).unlockLevel ?? 20));

    let rewardCopper = 0;
    let rewardSpirit = 0;
    const playerState = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const row = await repos.players.findByIdForUpdate(auth.playerId);
      if (!row) throw appError('NOT_FOUND', '玩家不存在');
      // 防越级白嫖高阶秘境满额奖励：按玩家等级动态限制有效阶梯
      const effectiveTier = Math.min(rawTier, Math.max(15, row.level + 15));
      rewardCopper = body.kind === 'dongtian' ? effectiveTier * 180 + 1200 : effectiveTier * 240 + 1500;
      rewardSpirit = body.kind === 'dongtian' ? Math.round(effectiveTier * 1.6) + 15 : Math.round(effectiveTier * 2.1) + 20;
      await repos.players.update(auth.playerId, {
        copper: row.copper + rewardCopper,
        spirit: row.spirit + rewardSpirit,
        updatedAt: now,
      });
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        activityId: 17,
        uiButtonId: 50,
        conditionType: 36,
        now,
      });
      return settlePlayerState(repos, ctx.tables, auth.playerId, now);
    });

    return {
      kind: body.kind,
      id: target.id,
      name: target.name,
      rewardCopper,
      rewardSpirit,
      dailyUsed,
      dailyLimit: DAILY_EXPLORE_LIMIT,
      playerState,
    };
  });

  // 全量物品与装备图鉴（692 项：seed 核心 + 有效原版装备 + 原版材料 + 原版道具/符石/玉符）
  app.get('/p7/items-codex', { preHandler: authGuard }, async () => {
    return loadSeedJson<Record<string, unknown>>(ctx.tables.dir, 'p7-items-codex.json');
  });
};
