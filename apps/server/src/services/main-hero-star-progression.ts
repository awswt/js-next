/**
 * R3-C 主角进阶：星灵科技（star_techs）配置加载与进度服务。
 *
 * - 配置唯一来源：`data/tables/seed/main-hero-progression.json`（Zod 校验，按路径缓存）；
 * - 修为复用主角货币 `player_main_hero_currencies.practice`（初始值同天赋页）；
 * - 解锁不扣修为：达到等级 + require_practice 阈值即解锁形态 / 发放星灵技能。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  MAIN_HERO_PROGRESSION_CONFIG_FILE,
  MainHeroProgressionConfigSchema,
  buildMainHeroStarTechSummary,
  calcMainHeroFormUnlockProgress,
  calcMainHeroStarTechPractice,
  calcTotalMainHeroTalentSpentPractice,
  type MainHeroProgressionConfig,
  type MainHeroFormUnlockProgress,
  type MainHeroStarTechSummary,
  type MainHeroTalentBonus,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';

const DEFAULT_TABLES_DIR = path.resolve(SERVER_ROOT, '../../data/tables/seed');
const configCache = new Map<string, Promise<MainHeroProgressionConfig>>();

export function defaultMainHeroTablesDir(tablesDir?: string): string {
  return path.resolve(tablesDir ?? DEFAULT_TABLES_DIR);
}

/** 加载并校验主角进阶配置（同一路径只读一次）。 */
export function loadMainHeroProgressionConfig(tablesDir?: string): Promise<MainHeroProgressionConfig> {
  const file = path.join(defaultMainHeroTablesDir(tablesDir), MAIN_HERO_PROGRESSION_CONFIG_FILE);
  let pending = configCache.get(file);
  if (!pending) {
    pending = readFile(file, 'utf-8').then((raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        throw new Error(`主角进阶配置 JSON 解析失败: ${file}`, { cause: error });
      }
      return MainHeroProgressionConfigSchema.parse(parsed);
    });
    pending.catch(() => {
      configCache.delete(file);
    });
    configCache.set(file, pending);
  }
  return pending;
}

export interface MainHeroPracticeSnapshot {
  /** 供星灵科技与形态解锁使用的累计修为（剔除初始天赋赠送，不随天赋升星倒退）。 */
  practice: number;
  /** 玩家当前可用修为余额（天赋升星扣费口径）。 */
  walletPractice: number;
  divineSoul: number;
  starTech: MainHeroStarTechSummary;
  config: MainHeroProgressionConfig;
}

/** 根据钱包余额与天赋行计算星灵科技累计修为。 */
export function resolveMainHeroStarTechPractice(
  walletPractice: number,
  talentRows: ReadonlyArray<{ stars: number }>,
): number {
  return calcMainHeroStarTechPractice(
    walletPractice,
    calcTotalMainHeroTalentSpentPractice(talentRows),
    INITIAL_MAIN_HERO_PRACTICE,
  );
}

/** 读取当前主角修为并计算星灵科技总览（不写库、不扣费）。 */
export async function getMainHeroPracticeSnapshot(
  repos: Repositories,
  playerId: string,
  tablesDir?: string,
): Promise<MainHeroPracticeSnapshot> {
  const [config, currencies, talentRows] = await Promise.all([
    loadMainHeroProgressionConfig(tablesDir),
    repos.mainHero.getCurrencies(playerId),
    repos.mainHero.listTalents(playerId),
  ]);
  const walletPractice = currencies?.practice ?? INITIAL_MAIN_HERO_PRACTICE;
  const practice = resolveMainHeroStarTechPractice(walletPractice, talentRows);
  const divineSoul = currencies?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL;
  const starTech = buildMainHeroStarTechSummary(config, practice);
  return { practice, walletPractice, divineSoul, starTech, config };
}

/** 形态解锁进度集合（供 /main-hero/forms 与天赋页预览门槛使用）。 */
export function buildMainHeroUnlockProgressMap(
  config: MainHeroProgressionConfig,
  formDefs: ReadonlyArray<{
    id: string;
    unlock: { kind: 'initial' } | { kind: 'star-tech'; level: number; requirePractice: number };
  }>,
  playerLevel: number,
  practice: number,
  ownedFormIds: ReadonlySet<string>,
): MainHeroUnlockProgressMap {
  const map: MainHeroUnlockProgressMap = new Map();
  for (const def of formDefs) {
    map.set(
      def.id,
      calcMainHeroFormUnlockProgress(
        def.id,
        def.unlock,
        playerLevel,
        practice,
        ownedFormIds.has(def.id),
        config.talentPagePreviewThreshold,
      ),
    );
  }
  return map;
}

export type MainHeroUnlockProgressMap = Map<string, MainHeroFormUnlockProgress>;

/** 星灵科技平战属性（折入主角天赋加成，保持旧字段默认 0）。 */
export function starTechFlatBonus(starTech: MainHeroStarTechSummary): Partial<MainHeroTalentBonus> {
  const totals = starTech.numericTotals;
  const num = (key: string): number => (typeof totals[key] === 'number' ? totals[key]! : 0);
  return {
    hpFlat: num('spec_hp'),
    atkFlat: num('spec_attack') + num('spec_spell'),
    defFlat: num('spec_defence'),
  };
}
