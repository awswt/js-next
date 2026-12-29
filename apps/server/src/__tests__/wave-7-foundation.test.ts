/**
 * 阶段 7 统一底座单测（§一）：
 * 1. 22 张 wave7 新表全部通过 ensureWave7*Schema 幂等建表（SQLite），列与 Drizzle 定义一致；
 * 2. wave7-ddl 缓存失败可从 WeakMap 移除并允许重试；
 * 3. 存档备份白名单：仅洛书阵核两张个人养成表随备份导出/恢复，其余 20 张排除；
 * 4. 11 个种子 JSON 全部可加载且关键条数符合附录 A 自检表。
 */
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { getTableColumns, getTableName, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import {
  AuthResponseSchema,
  BackupExportResponseSchema,
  BackupImportResponseSchema,
  type PlayerBackup,
} from '@js/shared';
import { buildApp } from '../app.js';
import { createDatabase, type DatabaseHandle } from '../db/client.js';
import { ensureWave7ModuleSchema } from '../db/wave7-ddl.js';
import { ensureWave7CooldownSchema, getWave7CooldownTables } from '../db/wave7-cooldown.schema.js';
import {
  ensureWave7WoodWarSchema,
} from '../db/wave7-wood-war.schema.js';
import {
  ensureWave7IdleMeditationSchema,
} from '../db/wave7-idle-meditation.schema.js';
import {
  ensureWave7FormationCoreSchema,
  getWave7FormationCoreBackupTables,
  getWave7FormationCoreTables,
} from '../db/wave7-formation-core.schema.js';
import { ensureWave7ReportCardSchema } from '../db/wave7-report-card.schema.js';
import {
  ensureWave7CompetePointsShopSchema,
  getWave7CompeteTables,
} from '../db/wave7-compete-points-shop.schema.js';
import { ensureWave7DraftDuelSchema } from '../db/wave7-draft-duel.schema.js';
import { ensureWave7CraftBetSchema } from '../db/wave7-craft-bet.schema.js';
import { ensureWave7ClubGrouponSchema } from '../db/wave7-club-groupon.schema.js';
import { ensureWave7AntiAddictionSchema } from '../db/wave7-anti-addiction.schema.js';
import { getWave7BackupTables, getWave7Tables } from '../db/wave7-drizzle.schema.js';
import { loadWave7Seed } from '../services/wave7-seeds.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(HERE, '../..');
const REPO_ROOT = path.resolve(SERVER_DIR, '../..');
const SEED_DIR = path.join(REPO_ROOT, 'data/tables/seed');
const SECRET = 'wave7-foundation-test-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 5, 1, 8, 0, 0);

/** ref: 任务单 §1.3 阶段 7 全部 22 张新数据库表总目录 */
const WAVE7_TABLES = [
  'wave7_player_cooldowns',
  'wave7_cooldown_clear_orders',
  'wave7_wood_war_profiles',
  'wave7_wood_war_daily_best',
  'wave7_wood_war_settlements',
  'wave7_idle_meditation',
  'player_formation_core_pieces',
  'player_formation_core_state',
  'wave7_formation_core_orders',
  'wave7_battle_report_chat_cards',
  'wave7_teamfight_member_points',
  'wave7_teamfight_point_logs',
  'wave7_teamfight_point_settlements',
  'wave7_shop_purchase_orders',
  'wave7_draft_sessions',
  'wave7_craft_bet_seasons',
  'wave7_craft_bet_entries',
  'wave7_craft_bet_matches',
  'wave7_craft_bet_season_settlements',
  'wave7_craft_support_reward_claims',
  'wave7_club_groupon_claims',
  'wave7_anti_addiction_daily',
] as const;

const tempDirs: string[] = [];
const cleanups: Array<{ app: FastifyInstance; dir: string }> = [];

afterEach(async () => {
  for (const entry of cleanups.splice(0)) {
    await entry.app.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await fs
      .rm(entry.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
      .catch(() => undefined);
  }
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined);
  }
}, 30_000);

async function freshSqlite(prefix: string): Promise<DatabaseHandle> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return createDatabase({ dialect: 'sqlite', url: `file:${path.join(dir, 'fresh.db')}` });
}

async function ensureAllWave7(handle: DatabaseHandle): Promise<void> {
  await ensureWave7CooldownSchema(handle);
  await ensureWave7WoodWarSchema(handle);
  await ensureWave7IdleMeditationSchema(handle);
  await ensureWave7FormationCoreSchema(handle);
  await ensureWave7ReportCardSchema(handle);
  await ensureWave7CompetePointsShopSchema(handle);
  await ensureWave7DraftDuelSchema(handle);
  await ensureWave7CraftBetSchema(handle);
  await ensureWave7ClubGrouponSchema(handle);
  await ensureWave7AntiAddictionSchema(handle);
}

function tableRows(backup: PlayerBackup, key: string): Record<string, unknown>[] {
  const tables = backup.tables as unknown as Record<string, Record<string, unknown>[] | undefined>;
  return tables[key] ?? [];
}

function hasTableKey(backup: PlayerBackup, key: string): boolean {
  const tables = backup.tables as unknown as Record<string, unknown>;
  return Object.prototype.hasOwnProperty.call(tables, key);
}

describe('wave7 数据库底座：22 张表与 DDL 缓存', () => {
  it('全部 ensureWave7*Schema 在空 SQLite 幂等建表，恰好覆盖 22 张表且列与 Drizzle 定义一致', async () => {
    const handle = await freshSqlite('js-w7-ddl-');
    try {
      await ensureAllWave7(handle);
      // ref: 任务单 §1.1 铁律 3：同一 handle 重复调用幂等
      await ensureAllWave7(handle);

      const rows = (await handle.db.all(
        sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
      )) as Array<{ name: string }>;
      const names = new Set(rows.map((r) => r.name));
      for (const table of WAVE7_TABLES) {
        expect(names.has(table), `ensure 未创建表 ${table}`).toBe(true);
      }

      const wave7Tables = getWave7Tables();
      const drizzleTableNames = Object.values(wave7Tables).map((t) => getTableName(t)).sort();
      expect(drizzleTableNames).toEqual([...WAVE7_TABLES].sort());

      for (const tableObj of Object.values(wave7Tables)) {
        const tableName = getTableName(tableObj);
        const drizzleColumns = Object.values(getTableColumns(tableObj) as Record<string, unknown>)
          .map((column) => (column as { name: string }).name)
          .sort();
        const pragmaRows = (await handle.db.all(sql.raw(`PRAGMA table_info(${tableName})`))) as Array<{
          name: string;
        }>;
        expect(
          pragmaRows.map((r) => r.name).sort(),
          `表 ${tableName} 的 DDL 列与 Drizzle 定义不一致`,
        ).toEqual(drizzleColumns);
      }
    } finally {
      await handle.close();
    }
  });

  it('ensureWave7ModuleSchema 失败时清除缓存 Promise，允许下次调用重试，成功后同 handle 不再重复执行', async () => {
    // ref: 任务单 §1.1 `WeakMap<DatabaseHandle, Promise<void>>`，失败时从 WeakMap 删除 Promise 以允许重试
    let calls = 0;
    const handle = {
      dialect: 'sqlite',
      client: {
        execute: async () => {
          calls += 1;
          if (calls === 1) throw new Error('boom-ddl');
        },
      },
    } as unknown as DatabaseHandle;
    const build = () => ['CREATE TABLE IF NOT EXISTS t_x (id TEXT NOT NULL PRIMARY KEY)'];
    await expect(ensureWave7ModuleSchema(handle, 'retry-key', build)).rejects.toThrow('boom-ddl');
    await expect(ensureWave7ModuleSchema(handle, 'retry-key', build)).resolves.toBeUndefined();
    expect(calls).toBe(2);
    // 成功后缓存命中：第三次调用不再执行 DDL
    await ensureWave7ModuleSchema(handle, 'retry-key', build);
    expect(calls).toBe(2);
  });
});

describe('wave7 存档备份白名单（§1.2 / T7-CLOSE §5）', () => {
  it('仅洛书阵核两张养成表进入备份并支持导出→改动→导入恢复；20 张排除表既不出现也不被回滚', async () => {
    // ref: 任务单 §1.2 `getWave7BackupTables()` 只含 playerFormationCorePieces / playerFormationCoreState
    expect(Object.keys(getWave7FormationCoreBackupTables()).sort()).toEqual([
      'playerFormationCorePieces',
      'playerFormationCoreState',
    ]);
    expect(Object.keys(getWave7BackupTables()).sort()).toEqual([
      'playerFormationCorePieces',
      'playerFormationCoreState',
    ]);

    const dir = await fs.mkdtemp(path.join(tmpdir(), 'js-w7-backup-'));
    const app = await buildApp({
      logger: false,
      databaseUrl: `file:${path.join(dir, 'backup.db')}`,
      jwtSecret: SECRET,
      now: () => NOW,
      gmEnabled: true,
    });
    cleanups.push({ app, dir });

    await ensureAllWave7(app.context.db);

    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'wave7_backup_a', password: 'wave7-backup-pass-123' },
    });
    expect(registered.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(registered.json());
    const headers = { authorization: `Bearer ${auth.token}` };
    const playerId = auth.playerId;

    const formation = getWave7FormationCoreTables();
    const cooldown = getWave7CooldownTables();
    const compete = getWave7CompeteTables();

    // 1) 产生 personal 养成状态（备份白名单内）+ 排除表数据。
    await app.context.db.withTransaction(async (tx) => {
      await tx.insert(formation.playerFormationCoreState).values({
        playerId,
        level: 3,
        activeLimitBreak: 1,
        initialized: 1,
        updatedAt: NOW,
      });
      await tx.insert(formation.playerFormationCorePieces).values({
        playerId,
        pieceUid: 'core-piece-1',
        pieceId: 101,
        pieceType: 1,
        level: 2,
        nodeX: 1,
        nodeY: 2,
        rotated: 1,
        placed: 1,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await tx.insert(cooldown.wave7PlayerCooldowns).values({
        playerId,
        scope: 'ACCOUNT',
        cooldownId: 1,
        subKey: '',
        failCount: 0,
        untilMs: NOW + 60_000,
        dayKey: '2026-06-01',
        updatedAt: NOW,
      });
      await tx.insert(compete.wave7ShopPurchaseOrders).values({
        playerId,
        shopKind: 'SIMPLE_SHOP',
        requestId: 'req-1',
        itemId: 1,
        costJson: '{"copper":100}',
        rewardsJson: '[{"id":"1","amount":1}]',
        resultJson: '{}',
        createdAt: NOW,
      });
    });

    // 2) 导出：两张养成表在，20 张排除表 key 不在（含带 playerId 的冷却/商店订单表）。
    const exportedResponse = await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers });
    expect(exportedResponse.statusCode).toBe(200);
    const exported = BackupExportResponseSchema.parse(exportedResponse.json());
    expect(tableRows(exported, 'playerFormationCoreState')).toHaveLength(1);
    expect(tableRows(exported, 'playerFormationCorePieces')).toHaveLength(1);
    expect(hasTableKey(exported, 'wave7PlayerCooldowns')).toBe(false);
    expect(hasTableKey(exported, 'wave7ShopPurchaseOrders')).toBe(false);
    expect(hasTableKey(exported, 'wave7FormationCoreOrders')).toBe(false);

    // 3) 改动养成状态与排除表状态（并新增一条养成行）。
    await app.context.db.withTransaction(async (tx) => {
      await tx
        .update(formation.playerFormationCoreState)
        .set({ level: 9, activeLimitBreak: 3, updatedAt: NOW + 1000 })
        .where(sql`${formation.playerFormationCoreState.playerId} = ${playerId}`);
      await tx
        .update(formation.playerFormationCorePieces)
        .set({ placed: 0, nodeX: -1, nodeY: -1 })
        .where(sql`${formation.playerFormationCorePieces.playerId} = ${playerId}`);
      await tx.insert(formation.playerFormationCorePieces).values({
        playerId,
        pieceUid: 'core-piece-extra',
        pieceId: 102,
        pieceType: 1,
        level: 1,
        nodeX: -1,
        nodeY: -1,
        rotated: 0,
        placed: 0,
        createdAt: NOW + 500,
        updatedAt: NOW + 500,
      });
      await tx
        .update(cooldown.wave7PlayerCooldowns)
        .set({ untilMs: NOW + 999_000 })
        .where(sql`${cooldown.wave7PlayerCooldowns.playerId} = ${playerId}`);
    });

    // 4) 导入旧备份：养成表恢复为备份时刻值，额外行被清掉；排除表不随导入回滚。
    const restoredResponse = await app.inject({
      method: 'POST',
      url: '/api/v1/backup/import',
      headers,
      payload: { backup: exported },
    });
    expect(restoredResponse.statusCode, restoredResponse.body).toBe(200);
    const restored = BackupImportResponseSchema.parse(restoredResponse.json());
    expect(restored.counts.playerFormationCoreState).toBe(1);
    expect(restored.counts.playerFormationCorePieces).toBe(1);

    const afterRestore = BackupExportResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json(),
    );
    const stateRow = tableRows(afterRestore, 'playerFormationCoreState')[0];
    expect(stateRow?.level).toBe(3);
    expect(stateRow?.activeLimitBreak).toBe(1);
    const pieceRows = tableRows(afterRestore, 'playerFormationCorePieces');
    expect(pieceRows).toHaveLength(1);
    expect(pieceRows[0]?.pieceUid).toBe('core-piece-1');
    expect(pieceRows[0]?.placed).toBe(1);
    expect(pieceRows[0]?.nodeX).toBe(1);

    // 排除表数据未被导入清空/回滚：冷却仍为改动后的 untilMs，商店订单仍在。
    const cooldownRows = await app.context.db.db.all(
      sql`SELECT until_ms FROM wave7_player_cooldowns WHERE player_id = ${playerId}`,
    ) as Array<{ until_ms: number }>;
    expect(cooldownRows).toHaveLength(1);
    expect(Number(cooldownRows[0]?.until_ms)).toBe(NOW + 999_000);
    const orderRows = await app.context.db.db.all(
      sql`SELECT request_id FROM wave7_shop_purchase_orders WHERE player_id = ${playerId}`,
    ) as Array<{ request_id: string }>;
    expect(orderRows.map((r) => r.request_id)).toEqual(['req-1']);
  }, 60_000);
});

describe('wave7 种子加载（附录 A 11 个种子）', () => {
  it('11 个种子 JSON 均可由 loadWave7Seed 加载，关键条数与附录 A 自检表一致', async () => {
    // ref: 任务单 附录 A（2）11 个种子清单与条数自检对照表
    const load = async (filename: string): Promise<Record<string, unknown>> =>
      (await loadWave7Seed(SEED_DIR, filename, z.unknown())) as Record<string, unknown>;

    const anti = await load('wave7-anti-addiction.json');
    expect((anti.adviceRows as unknown[]).length).toBe(4);

    const club = await load('wave7-club-groupon.json');
    expect((club.newTemplates as unknown[]).length).toBe(40);
    expect((club.legacyTemplates as unknown[]).length).toBe(11);

    const cooldowns = await load('wave7-cooldowns.json');
    expect((cooldowns.cooldowns as unknown[]).length).toBe(6);
    expect((cooldowns.battleCds as unknown[]).length).toBe(15);

    const craftBet = await load('wave7-craft-bet.json');
    expect((craftBet.betDefs as unknown[]).length).toBe(7);
    expect((craftBet.betBonusRows as unknown[]).length).toBe(30);
    expect((craftBet.betPointParams as unknown[]).length).toBe(15);
    expect((craftBet.craftSupportBonusRows as unknown[]).length).toBe(45);

    const draft = await load('wave7-draft-duel.json');
    expect(draft.pickCountPerPlayer).toBe(3);
    expect(draft.minPlayerLevel).toBe(20);
    expect(draft.rewardCopper).toBe(0);
    expect(draft.rejectOfflineInvite).toBe(false);

    const formation = await load('wave7-formation-core.json');
    expect((formation.pieces as unknown[]).length).toBe(10);
    expect((formation.upgrades as unknown[]).length).toBe(100);
    expect((formation.upgradeResources as unknown[]).length).toBe(18);

    const inspect = await load('wave7-inspect-lookup.json');
    expect((inspect.achievements as unknown[]).length).toBe(14);

    const meditation = await load('wave7-meditation.json');
    expect((meditation.meditationExps as unknown[]).length).toBe(110);

    const shops = await load('wave7-simple-shops.json');
    expect((shops.items as unknown[]).length).toBe(6);

    const teamfight = await load('wave7-teamfight-points.json');
    const points = teamfight.teamfightPoints as Array<{ type: number; point: number }>;
    expect(points.length).toBe(18);
    expect((teamfight.teamfightBonuses as unknown[]).length).toBe(52);
    // ref: 任务单 §T7-D2 第 2 节 teamfight_points 18 行真值表（type 1..18）
    expect(points.map((r) => r.type)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(points.map((r) => r.point)).toEqual([
      10, 1, 100, 12, 4, 20, 1, 5, 10, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);

    const woodWar = await load('wave7-wood-war.json');
    expect((woodWar.templates as unknown[]).length).toBe(32);
  });
});
