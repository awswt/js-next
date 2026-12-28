/**
 * 存档全表覆盖回归（WP7~P97 / WP9 / WP10 新系统）：
 * - 任何带 playerId 的玩家私有表都自动纳入导出/导入，新系统进度不丢；
 * - 覆盖恢复会清掉备份之后新增的行（含自增主键表重新分配 id）；
 * - 旧版存档（仅含 24 个旧键）仍可导入，缺失的新表按空处理（向后兼容）；
 * - 未知表名、新表未知字段、跨玩家行均被 400 拒绝；
 * - 公共排行榜/回放/资金流水等排除表不出现在存档里。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  ApiErrorSchema,
  AuthResponseSchema,
  BackupExportResponseSchema,
  BackupImportResponseSchema,
  type PlayerBackup,
} from '@js/shared';
import { buildApp } from '../app.js';
import {
  p9Wp11Progress,
  p9Wp15Profiles,
  playerMainHeroCurrencies,
  playerQuests,
  wp7Depot,
} from '../db/schema.js';
import { getP7DongtianGraveTables } from '../db/p7-dongtian-grave.schema.js';
import { getWp10Tables } from '../db/wp10-equipment-tech.schema.js';

const SECRET = 'backup-coverage-test-secret-0123456789abcdef';
const NOW = Date.UTC(2026, 5, 1, 8, 0, 0);
const cleanups: Array<{ app: FastifyInstance; dir: string }> = [];

const LEGACY_KEYS = [
  'players',
  'buildings',
  'heroes',
  'formations',
  'inventory',
  'campaign',
  'campaignStarClaims',
  'campaignChestClaims',
  'campaignBountyClaims',
  'campaignConditionResults',
  'events',
  'techSpirit',
  'fragments',
  'equipment',
  'amulets',
  'welfare',
  'maze',
  'yabiao',
  'arenaClaims',
  'mainHeroForms',
  'mainHeroSkills',
  'mainHeroTalents',
  'mainHeroCurrencies',
  'vipClaims',
] as const;

async function open(): Promise<FastifyInstance> {
  const dir = await mkdtemp(path.join(tmpdir(), 'js-backup-cov-'));
  const app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'backup-cov.db')}`,
    jwtSecret: SECRET,
    now: () => NOW,
    gmEnabled: true,
  });
  cleanups.push({ app, dir });
  return app;
}

afterEach(async () => {
  for (const entry of cleanups.splice(0)) {
    await entry.app.close();
    await new Promise((resolve) => setTimeout(resolve, 300));
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        await rm(entry.dir, { recursive: true, force: true });
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if ((code !== 'EBUSY' && code !== 'EPERM' && code !== 'ENOTEMPTY') || attempt === 19) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  }
}, 30_000);

function tableRows(backup: PlayerBackup, key: string): Record<string, unknown>[] {
  const tables = backup.tables as unknown as Record<string, Record<string, unknown>[] | undefined>;
  return tables[key] ?? [];
}

describe('存档覆盖：WP7~P97 新系统表自动纳入', () => {
  it('新表进度导出→覆盖恢复闭环，旧版存档兼容，非法表/字段被拒', async () => {
    const app = await open();
    const registered = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username: 'backup_cov_a', password: 'backup-cov-pass-123' },
    });
    expect(registered.statusCode).toBe(201);
    const auth = AuthResponseSchema.parse(registered.json());
    const headers = { authorization: `Bearer ${auth.token}` };
    const playerId = auth.playerId;
    const wp10 = getWp10Tables();

    // 1) 预置多个波次新系统的玩家私有数据（含自增主键表、纯文本主键表、复合/单列主键表、WP10 专表）。
    await app.context.db.withTransaction(async (tx) => {
      await tx.insert(wp7Depot).values({ playerId, purchasedTiers: 3, updatedAt: NOW });
      await tx.insert(playerQuests).values({ playerId, questId: 'quest-cov-1', periodKey: '2026-06-01', progress: 7, updatedAt: NOW });
      await tx.insert(p9Wp11Progress).values({
        playerId,
        mode: 'ARENA_COVERAGE',
        targetKey: 'tier-1',
        cleared: 1,
        clears: 2,
        bestScore: 999,
        updatedAt: NOW,
      });
      await tx.insert(p9Wp15Profiles).values({ playerId, iconId: '2002', updatedAt: NOW }).catch(async () => {
        // 初始玩家可能已由建档流程写入档案行，改为原位更新。
        await tx.update(p9Wp15Profiles).set({ updatedAt: NOW }).where(eq(p9Wp15Profiles.playerId, playerId));
      });
      await tx.insert(wp10.wp10Amulets).values({
        id: 'w10-amulet-cov-1',
        playerId,
        templateId: 1001,
        name: '覆盖测试护符',
        createdAt: NOW,
        updatedAt: NOW,
      });
    });

    // 2) 导出：新系统数据全部出现，排除表不出现。
    const exportedResponse = await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers });
    expect(exportedResponse.statusCode).toBe(200);
    const exported = BackupExportResponseSchema.parse(exportedResponse.json());
    expect(tableRows(exported, 'wp7Depot')).toHaveLength(1);
    expect(tableRows(exported, 'playerQuests')[0]?.progress).toBe(7);
    expect(tableRows(exported, 'p9Wp11Progress')[0]?.bestScore).toBe(999);
    expect(tableRows(exported, 'wp10Amulets')[0]?.name).toBe('覆盖测试护符');
    expect(tableRows(exported, 'p9Wp15Profiles')[0]?.playerId).toBe(playerId);
    for (const excluded of ['battleReplays', 'arenaRankings', 'cdkRedemptions', 'p97PaymentOrderIntents', 'p97PlayerRechargeLedger', 'p9Wp13GuildMembers', 'p9Wp14bFriendLinks', 'p9Wp15ReportLinks', 'sealDevilMembers', 'sealDevilMessages']) {
      expect(tableRows(exported, excluded)).toHaveLength(0);
    }

    // 3) 改动新系统进度：改值、删行、再插入一条额外的 wp10 护符。
    await app.context.db.withTransaction(async (tx) => {
      await tx.update(wp7Depot).set({ purchasedTiers: 9, updatedAt: NOW + 1000 }).where(eq(wp7Depot.playerId, playerId));
      await tx.delete(playerQuests).where(eq(playerQuests.playerId, playerId));
      await tx.update(p9Wp11Progress).set({ bestScore: 1 }).where(eq(p9Wp11Progress.playerId, playerId));
      await tx.insert(wp10.wp10Amulets).values({
        id: 'w10-amulet-extra',
        playerId,
        templateId: 1002,
        name: '多余护符',
        createdAt: NOW,
        updatedAt: NOW,
      });
    });

    // 4) 导入原存档：新系统数据完整还原，备份之后新增的行被清掉。
    const restoredResponse = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: exported } });
    expect(restoredResponse.statusCode).toBe(200);
    const restored = BackupImportResponseSchema.parse(restoredResponse.json());
    expect(restored.counts.wp7Depot).toBe(1);
    expect(restored.counts.playerQuests).toBe(1);
    expect(restored.counts.wp10Amulets).toBe(1);
    const afterRestore = BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json());
    expect(tableRows(afterRestore, 'wp7Depot')[0]?.purchasedTiers).toBe(3);
    expect(tableRows(afterRestore, 'playerQuests')[0]?.progress).toBe(7);
    expect(tableRows(afterRestore, 'p9Wp11Progress')[0]?.bestScore).toBe(999);
    expect(tableRows(afterRestore, 'wp10Amulets').map((row) => row.name)).toEqual(['覆盖测试护符']);

    // 5) 旧版存档（仅 24 个旧键）向后兼容：导入成功，新表缺失按空处理。
    await app.context.db.withTransaction(async (tx) => {
      await tx.update(wp7Depot).set({ purchasedTiers: 5, updatedAt: NOW + 2000 }).where(eq(wp7Depot.playerId, playerId));
    });
    const legacyBackup = structuredClone(exported) as PlayerBackup;
    const legacyTables = legacyBackup.tables as unknown as Record<string, unknown>;
    for (const key of Object.keys(legacyTables)) {
      if (!(LEGACY_KEYS as readonly string[]).includes(key)) delete legacyTables[key];
    }
    const legacyResponse = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: legacyBackup } });
    expect(legacyResponse.statusCode).toBe(200);
    const legacyResult = BackupImportResponseSchema.parse(legacyResponse.json());
    expect(legacyResult.counts.players).toBe(1);
    expect(legacyResult.counts.wp7Depot).toBe(0);
    expect(tableRows(BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json()), 'wp7Depot')).toHaveLength(0);

    // 6) 非法输入：未知表名、新表未知字段、新表跨玩家行全部 400 且不改动当前数据。
    const unknownTable = structuredClone(exported) as PlayerBackup;
    (unknownTable.tables as unknown as Record<string, unknown>).evilTable = [{ a: 1 }];
    const unknownTableRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: unknownTable } });
    expect(unknownTableRes.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(unknownTableRes.json()).message).toContain('未知存档表');

    const unknownField = structuredClone(exported) as PlayerBackup;
    Object.assign(tableRows(unknownField, 'wp7Depot')[0] as object, { hacked: 1 });
    const unknownFieldRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: unknownField } });
    expect(unknownFieldRes.statusCode).toBe(400);

    const foreignRow = structuredClone(exported) as PlayerBackup;
    const foreignDepot = tableRows(foreignRow, 'wp7Depot')[0];
    expect(foreignDepot).toBeDefined();
    if (foreignDepot) foreignDepot.playerId = 'someone-else';
    const foreignRes = await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: foreignRow } });
    expect(foreignRes.statusCode).toBe(400);

    // 拒绝后当前数据保持不变（仍为旧版导入后的空新表状态）。
    const untouched = BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json());
    expect(tableRows(untouched, 'wp7Depot')).toHaveLength(0);
    expect(untouched.tables.players[0]?.id).toBe(playerId);

    // 7) 再次导入完整存档，新系统数据恢复。
    expect((await app.inject({ method: 'POST', url: '/api/v1/backup/import', headers, payload: { backup: exported } })).statusCode).toBe(200);
    const finalBackup = BackupExportResponseSchema.parse((await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json());
    expect(tableRows(finalBackup, 'wp7Depot')[0]?.purchasedTiers).toBe(3);
    expect(tableRows(finalBackup, 'p9Wp11Progress')[0]?.bestScore).toBe(999);

    // 8) 洞天派遣与派遣事件自增外键重映射 + 旧版缺失 starTechLevel 向后兼容。
    const dgTables = getP7DongtianGraveTables();
    await app.context.db.withTransaction(async (tx) => {
      await tx
        .insert(playerMainHeroCurrencies)
        .values({ playerId, practice: 500, divineSoul: 80, starTechLevel: 12, updatedAt: NOW })
        .onConflictDoUpdate({
          target: playerMainHeroCurrencies.playerId,
          set: { practice: 500, divineSoul: 80, starTechLevel: 12, updatedAt: NOW },
        });
      const inserted = await tx
        .insert(dgTables.dongtianDispatches)
        .values({
          playerId,
          dongtianId: 'dongtian_1',
          heroIdsJson: '[]',
          startedAt: NOW,
          finishAt: NOW + 60_000,
          status: 'ACTIVE',
          claimedAt: null,
          updatedAt: NOW,
        })
        .returning({ id: dgTables.dongtianDispatches.id });
      const dispatchId = inserted[0]!.id;
      await tx.insert(dgTables.dispatchEvents).values({
        dispatchId,
        playerId,
        eventType: 'EXTRA_CHEST',
        rollBp: 1000,
        extraRewardsJson: '[{"type":"COPPER","amount":500}]',
        battleReportJson: null,
        claimed: 0,
        createdAt: NOW,
      });
    });

    const dgExport = BackupExportResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json(),
    );
    expect(tableRows(dgExport, 'dongtianDispatches')).toHaveLength(1);
    expect(tableRows(dgExport, 'dispatchEvents')).toHaveLength(1);
    const oldDispatchId = Number(tableRows(dgExport, 'dongtianDispatches')[0]?.id);
    expect(Number(tableRows(dgExport, 'dispatchEvents')[0]?.dispatchId)).toBe(oldDispatchId);

    // 模拟旧版导出存档缺失 mainHeroCurrencies.starTechLevel 列
    const compatBackup = structuredClone(dgExport) as PlayerBackup;
    const mhRows = tableRows(compatBackup, 'mainHeroCurrencies');
    expect(mhRows).toHaveLength(1);
    delete mhRows[0]!.starTechLevel;

    const compatImport = await app.inject({
      method: 'POST',
      url: '/api/v1/backup/import',
      headers,
      payload: { backup: compatBackup },
    });
    expect(compatImport.statusCode, compatImport.body).toBe(200);

    const afterDgRestore = BackupExportResponseSchema.parse(
      (await app.inject({ method: 'GET', url: '/api/v1/backup/export', headers })).json(),
    );
    expect(tableRows(afterDgRestore, 'mainHeroCurrencies')[0]?.starTechLevel).toBe(0);
    expect(tableRows(afterDgRestore, 'dongtianDispatches')).toHaveLength(1);
    expect(tableRows(afterDgRestore, 'dispatchEvents')).toHaveLength(1);
    const newDispatchId = Number(tableRows(afterDgRestore, 'dongtianDispatches')[0]?.id);
    expect(newDispatchId).not.toBe(oldDispatchId);
    expect(Number(tableRows(afterDgRestore, 'dispatchEvents')[0]?.dispatchId)).toBe(newDispatchId);
  }, 60_000);
});
