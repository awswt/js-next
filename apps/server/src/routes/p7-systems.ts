/**
 * Phase 7.5 Wave 5：
 * - 主角（hero_main / 云策）男女双性别持久化切换（GET/POST /api/v1/p7/hero-main/gender）
 * - 养成深度全量配置：兵书 83 + 武将升阶 165/18 + 神将星盘 9/450（GET /api/v1/p7/progression）
 * - 军团（16 表核心）+ 国家战（官渡之战 47 城/13 战卡）（GET /api/v1/p7/guild-nation）
 * - 天梯 + 乱斗 + 团战 47 城 + 突袭 10 关 + 营救 12 关（GET /api/v1/p7/pvp-coop）
 * - 洞天福地（14 境）/ 皇陵探宝（23 冢）权威玩法：
 *   - 地宫挑战（真实确定性战斗 + 首通/掉落/宝箱/每日次数/进度）POST /p7/dongtian-grave/explore {kind:'grave'}
 *   - 地宫开箱 POST /p7/dongtian-grave/chest/claim
 *   - 洞天探索（每日限次）POST /p7/dongtian-grave/explore {kind:'dongtian'}
 *   - 洞天派遣/领取/取消/研究 POST /p7/dongtian-grave/dongtian/{dispatch,claim,cancel,research}
 *   - 全域状态 GET /p7/dongtian-grave/state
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
import { ensureP7DongtianGraveTables } from '../db/p7-dongtian-grave.schema.js';
import {
  cancelDongtianDispatch,
  challengeGrave,
  claimDongtianDispatch,
  claimGraveChest,
  exploreDongtian,
  getP7DongtianGraveState,
  researchDongtianSchool,
  startDongtianDispatch,
} from '../services/p7-dongtian-grave.js';
import {
  autoGraveExpedition,
  battleGraveTroop,
  buyGraveTimes,
  disenchantGravePocketItem,
  getGraveStatus,
  loadGraveCampaign,
  lootAllGravePocket,
  openGraveChest,
  openGraveEventChest,
  openGraveSuperChest,
  refreshGraveChests,
  speedupDongtianDispatch,
  surrenderGrave,
} from '../services/p7-grave-ops.js';

const GenderBodySchema = z.object({
  gender: z.enum(['MALE', 'FEMALE']),
});

const ExploreBodySchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string().min(1).max(64),
});

const GraveChestClaimBodySchema = z.object({
  graveId: z.string().min(1).max(64),
});

const DongtianDispatchBodySchema = z.object({
  dongtianId: z.string().min(1).max(64),
  heroIds: z.array(z.string().min(1).max(128)).min(1).max(3),
});

const DispatchActionBodySchema = z.object({
  dispatchId: z.number().int().positive(),
});

const DongtianResearchBodySchema = z.object({
  school: z.string().min(1).max(64),
});

const GraveBattleBodySchema = z.object({
  graveId: z.string().min(1).max(64),
  idtroop: z.number().int().positive().max(16),
});

const GraveAutoBodySchema = z.object({
  graveId: z.string().min(1).max(64),
  autobuy: z.boolean().optional(),
  autosell: z.boolean().optional(),
  sellblue: z.boolean().optional(),
  times: z.number().int().positive().max(100),
});

const GraveEventChestBodySchema = z.object({
  graveId: z.string().min(1).max(64),
  draws: z.union([z.literal(1), z.literal(10)]),
});

const GravePocketDisenchantBodySchema = z.object({
  pocketId: z.number().int().positive(),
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

export const p7SystemsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
  const wp8Guard = requireAuthAndUnlock(ctx, 'wp8-progression');
  const adventureGuard = requireAuthAndUnlock(ctx, 'adventure');
  // 启动阶段完成辅助表建表，避免新账号首屏并发请求在慢事务期间裸 CREATE TABLE 触发 SQLITE_BUSY。
  await ensureSystemTables(ctx.db);
  await ensureP7DongtianGraveTables(ctx.db);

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

  // 洞天福地 / 皇陵探宝全域状态（进度、次数、可挑战冢、派遣、可领取、研究项、玩家快照）
  // 状态查询只要求登录：低等级新号也能看到锁定态与门槛（Lv.1 首屏），写操作仍走 adventure 门禁。
  app.get('/p7/dongtian-grave/state', { preHandler: authGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getP7DongtianGraveState(tx, repos, ctx.tables, auth.playerId, now);
    });
  });

  // 洞天探索（每日限次采集） / 皇陵地宫挑战（真实确定性战斗 + 首通 + 掉落 + 宝箱解锁）
  app.post('/p7/dongtian-grave/explore', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(ExploreBodySchema, request.body ?? {});
    const now = ctx.now();
    if (body.kind === 'dongtian') {
      return ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return exploreDongtian(tx, repos, ctx.tables, auth.playerId, body.id, now);
      });
    }
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return challengeGrave(tx, repos, ctx.tables, auth.playerId, body.id, now, seed);
    });
  });

  // 地宫开箱（领取通关解锁的宝箱）
  app.post('/p7/dongtian-grave/chest/claim', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveChestClaimBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimGraveChest(tx, repos, ctx.tables, auth.playerId, body.graveId, now);
    });
  });

  // 洞天派遣：派武将驻守指定洞天，按配置时长产出
  app.post('/p7/dongtian-grave/dongtian/dispatch', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DongtianDispatchBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return startDongtianDispatch(tx, repos, ctx.tables, auth.playerId, body.dongtianId, body.heroIds, now, seed);
    });
  });

  // 洞天派遣领取（到期后领取产出）
  app.post('/p7/dongtian-grave/dongtian/claim', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DispatchActionBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimDongtianDispatch(tx, repos, ctx.tables, auth.playerId, body.dispatchId, now);
    });
  });

  // 洞天派遣取消（放弃本次驻守，不返还奖励）
  app.post('/p7/dongtian-grave/dongtian/cancel', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DispatchActionBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return cancelDongtianDispatch(tx, repos, ctx.tables, auth.playerId, body.dispatchId, now);
    });
  });

  // 洞天研究：消耗铜钱/灵晶研究流派等级，提升派遣产出或缩短时长
  app.post('/p7/dongtian-grave/dongtian/research', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DongtianResearchBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return researchDongtianSchool(tx, repos, ctx.tables, auth.playerId, body.school, now);
    });
  });

  // 洞天派遣元宝加速：按剩余时间折算元宝（ceil(剩余秒/60)，至少 1），立即完成派遣。
  app.post('/p7/dongtian-grave/dongtian/speedup', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DispatchActionBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return speedupDongtianDispatch(tx, repos, ctx.tables, auth.playerId, body.dispatchId, now);
    });
  });

  /* ------------------------- 0x341~0x3DC 地宫原版协议 ------------------------- */

  // 0x343 Load：地宫全局状态（购买次数 / 宝箱 / 口袋 / 活动宝箱 / 进行中战役）。
  app.post('/p7/dongtian-grave/grave/load', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getGraveStatus(tx, repos, ctx.tables, auth.playerId, now);
    });
  });

  // 0x341 LoadCampaign：消耗 1 次今日次数进入指定皇陵战役，随机生成 5 格宝箱。
  app.post('/p7/dongtian-grave/grave/load-campaign', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveChestClaimBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return loadGraveCampaign(tx, repos, ctx.tables, auth.playerId, body.graveId, now, seed);
    });
  });

  // 0x342 Battle：挑战战役中当前部队（顺序 1..6），返回标准 battleReport 供 3D 回放。
  app.post('/p7/dongtian-grave/grave/battle', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveBattleBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return battleGraveTroop(tx, repos, ctx.tables, auth.playerId, body.graveId, body.idtroop, now, seed);
    });
  });

  // 0x344 BuyTimes：元宝购买今日地宫挑战次数。
  app.post('/p7/dongtian-grave/grave/buy-times', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    parseInput(z.object({}), request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return buyGraveTimes(tx, repos, ctx.tables, auth.playerId, now);
    });
  });

  // 0x345 Auto：自动连续出征（支持自动买次数 autobuy、自动卖白绿/蓝 autosell/sellblue）。
  app.post('/p7/dongtian-grave/grave/auto', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveAutoBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return autoGraveExpedition(
        tx,
        repos,
        ctx.tables,
        auth.playerId,
        body.graveId,
        {
          autobuy: body.autobuy ?? false,
          autosell: body.autosell ?? false,
          sellblue: body.sellblue ?? false,
          times: body.times,
        },
        now,
        seed,
      );
    });
  });

  // 0x34D Surrender：放弃当前皇陵战役。
  app.post('/p7/dongtian-grave/grave/surrender', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveChestClaimBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return surrenderGrave(tx, repos, ctx.tables, auth.playerId, body.graveId, now);
    });
  });

  // 0x34E OpenChest：花费铜钱开启当前宝箱（青铜/白银/黄金按概率表生成）。
  app.post('/p7/dongtian-grave/grave/chest/open', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveChestClaimBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return openGraveChest(tx, repos, ctx.tables, auth.playerId, body.graveId, now, seed);
    });
  });

  // 0x34F RefreshChest：3 轮后且本轮开满 5 格时花费一次购买次数价格刷新宝箱。
  app.post('/p7/dongtian-grave/grave/chest/refresh', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    parseInput(z.object({}), request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return refreshGraveChests(tx, repos, ctx.tables, auth.playerId, now, seed);
    });
  });

  // 0x35B SuperChest：按原版递增表花费元宝开启超级宝箱。
  app.post('/p7/dongtian-grave/grave/chest/super', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveChestClaimBodySchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return openGraveSuperChest(tx, repos, ctx.tables, auth.playerId, body.graveId, now, seed);
    });
  });

  // 0x3DC EventChest：活动冢（原版 origId 21~23）活动宝箱单抽/十连 + 里程碑奖励。
  app.post('/p7/dongtian-grave/grave/chest/event', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GraveEventChestBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return openGraveEventChest(tx, repos, ctx.tables, auth.playerId, body.graveId, body.draws, now);
    });
  });

  // 0x350 Disenchant：分解口袋中的宝石/护符实例为原版材料。
  app.post('/p7/dongtian-grave/grave/pocket/disenchant', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(GravePocketDisenchantBodySchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return disenchantGravePocketItem(tx, repos, ctx.tables, auth.playerId, body.pocketId, now);
    });
  });

  // 0x351 LootAll：一键拾取地宫口袋全部物品。
  app.post('/p7/dongtian-grave/grave/pocket/loot-all', { preHandler: adventureGuard }, async (request) => {
    await ensureP7DongtianGraveTables(ctx.db);
    const auth = getAuth(request);
    parseInput(z.object({}), request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return lootAllGravePocket(tx, repos, ctx.tables, auth.playerId, now);
    });
  });

  // 全量物品与装备图鉴（692 项：seed 核心 + 有效原版装备 + 原版材料 + 原版道具/符石/玉符）
  app.get('/p7/items-codex', { preHandler: authGuard }, async () => {
    return loadSeedJson<Record<string, unknown>>(ctx.tables.dir, 'p7-items-codex.json');
  });
};
