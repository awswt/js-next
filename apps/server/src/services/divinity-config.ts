/**
 * Wave 6A · T6A-4 神格采矿配置 loader 与纯公式函数（服务端缓存 + Zod 校验）。
 *
 * 数据文件：`data/tables/seed/divinity-mine.json`（由 `tools/extractor/export-divinity-mine.mjs` 导出）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveGodYield } from '@js/shared';
import { z } from 'zod';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import { appError } from '../lib/errors.js';

const GodYieldRowSchema = z.object({
  level: z.number().int().positive(),
  stone: z.number().int().nonnegative(),
});

const GodBonusRowSchema = z.object({
  idtroop: z.number().int().nonnegative(),
  stone: z.number().int().nonnegative(),
  stoneRank: z.number().int().nonnegative(),
  levelDown: z.number().int().nonnegative(),
});

export const DivinityMineConfigSchema = z.object({
  version: z.number().int().positive(),
  currencyId: z.string().min(1),
  currencyLabel: z.string().min(1),
  cooldownMs: z.number().int().nonnegative(),
  battleMaxRounds: z.number().int().positive(),
  killallMineLevelBonus: z.number().int().nonnegative(),
  minYieldLevel: z.number().int().positive(),
  harvestGoldCosts: z.array(z.number().int().nonnegative()).length(3),
  guardHeroCount: z.number().int().min(1).max(5),
  guardFormationSlots: z.array(z.number().int().min(0).max(8)).length(5),
  vipTemplates: z
    .array(
      z.object({
        level: z.number().int().nonnegative(),
        godHarvestTimes: z.number().int().positive(),
      }),
    )
    .min(1),
  godYields: z.array(GodYieldRowSchema).min(1),
  godBonuss: z.array(GodBonusRowSchema).length(5),
  campaignTroops: z
    .array(
      z.object({
        campaignTroopId: z.number().int(),
        name: z.string(),
        position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
        nextTroops: z.string(),
        idmodel: z.number().int(),
        boss: z.boolean(),
      }),
    )
    .length(5),
});

export type DivinityMineConfig = z.infer<typeof DivinityMineConfigSchema>;
export type GodBonusRow = z.infer<typeof GodBonusRowSchema>;

const cache = new Map<string, Promise<DivinityMineConfig>>();

async function resolvePath(tablesDir: string): Promise<string> {
  const candidates = [
    path.resolve(tablesDir, 'divinity-mine.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/divinity-mine.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // 尝试下一个候选路径
    }
  }
  throw appError('INTERNAL_ERROR', '未找到神格采矿配置 divinity-mine.json');
}

export async function loadDivinityMineConfig(
  tables: Pick<LoadedTables, 'dir'>,
): Promise<DivinityMineConfig> {
  const resolved = await resolvePath(tables.dir);
  let pending = cache.get(resolved);
  if (!pending) {
    pending = (async () => {
      const raw: unknown = JSON.parse(await readFile(resolved, 'utf8'));
      return DivinityMineConfigSchema.parse(raw);
    })().catch((error: unknown) => {
      cache.delete(resolved);
      throw error;
    });
    cache.set(resolved, pending);
  }
  return pending;
}

/**
 * 矿区产量查询等级公式（全链路 state / harvest 一致）：
 * `mineLevel = clamp(player.level + (killall ? killallMineLevelBonus : 0), minYieldLevel, maxYieldLevel)`。
 * - 默认下限取 `god_yields` 最低档位 15（`god_yields` 从 15 级起）；
 * - 全清 `killall=true` 后 +5（对应原版 `DivinityUI` 全清 `god_challenge_level += 5`），跨日重置。
 */
export function resolveDivinityMineLevel(
  config: DivinityMineConfig,
  playerLevel: number,
  killall: boolean,
): number {
  const maxYieldLevel = config.godYields.reduce((max, row) => Math.max(max, row.level), config.minYieldLevel);
  const rawLevel = Math.floor(playerLevel) + (killall ? config.killallMineLevelBonus : 0);
  return Math.min(maxYieldLevel, Math.max(config.minYieldLevel, rawLevel));
}

/** 按 mineLevel 匹配 god_yields 档位（不超过 mineLevel 的最大 level 行，兜底首行）。 */
export function resolveDivinityYieldRow(config: DivinityMineConfig, mineLevel: number) {
  return resolveGodYield(config.godYields, mineLevel) ?? config.godYields[0]!;
}

/** VIP 每日收获次数上限：取不超过 vipLevel 的最高 vipTemplates 行 `godHarvestTimes`。 */
export function resolveDivinityDailyHarvestLimit(config: DivinityMineConfig, vipLevel: number): number {
  let best = config.vipTemplates[0]!;
  for (const row of config.vipTemplates) {
    if (row.level <= vipLevel && row.level >= best.level) best = row;
  }
  return Math.max(1, best.godHarvestTimes);
}

/** 守军等级公式：`max(1, player.level - levelDown)`（levelDown 来自 god_bonuss.level_down）。 */
export function resolveDivinityGuardLevel(playerLevel: number, levelDown: number): number {
  return Math.max(1, Math.floor(playerLevel) - levelDown);
}

/**
 * 挑战请求的槽位规范化：
 * 1. 显式 `slotIndex`（0..4）必须有效；若同时提供 `idtroop`，必须与该槽位的 `godBonuss.idtroop` 精确一致；
 * 2. 仅提供 `idtroop` 时精确匹配 `godBonuss` 的 `idtroop`（解码后 seed 为 0/1/2/3/4），不做易碰撞的模糊回退。
 * 3. 旧版未解码 `idtroop` 6/8 不再匹配任何槽位（请求安全落空）；矿区当日进度随版本升级重置，按 `date_key` 日切，不保留跨版本进度。
 */
export function normalizeDivinitySlotIndex(
  config: DivinityMineConfig,
  input: { idtroop?: number | undefined; slotIndex?: number | undefined },
): number {
  if (input.slotIndex !== undefined) {
    if (!Number.isInteger(input.slotIndex) || input.slotIndex < 0 || input.slotIndex >= config.godBonuss.length) {
      throw appError('VALIDATION_ERROR', '无效的守军 slotIndex', { slotIndex: input.slotIndex });
    }
    if (input.idtroop !== undefined) {
      const expectedTroop = config.godBonuss[input.slotIndex]?.idtroop;
      if (expectedTroop !== input.idtroop) {
        throw appError('VALIDATION_ERROR', 'slotIndex 与 idtroop 不匹配', {
          slotIndex: input.slotIndex,
          idtroop: input.idtroop,
          expectedIdtroop: expectedTroop,
        });
      }
    }
    return input.slotIndex;
  }
  const idtroop = input.idtroop;
  if (idtroop !== undefined) {
    const exact = config.godBonuss.findIndex((row) => row.idtroop === idtroop);
    if (exact >= 0) return exact;
  }
  throw appError('VALIDATION_ERROR', '未知的神格守军 idtroop', { idtroop: idtroop ?? null });
}

/** 确定性守军武将阵容：从非主角武将按 id 排序后，按槽位固定偏移取 guardHeroCount 名。 */
export function resolveDivinityGuardHeroIds(
  tables: Pick<LoadedTables, 'heroes'>,
  config: DivinityMineConfig,
  slotIndex: number,
): string[] {
  const pool = tables.heroes
    .filter((hero) => !hero.isMainHero)
    .map((hero) => hero.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (pool.length === 0) {
    throw appError('INTERNAL_ERROR', '武将表为空，无法生成神格守军阵容');
  }
  const count = Math.min(config.guardHeroCount, pool.length);
  const start = (slotIndex * 7) % pool.length;
  return Array.from({ length: count }, (_, offset) => pool[(start + offset) % pool.length]!);
}
