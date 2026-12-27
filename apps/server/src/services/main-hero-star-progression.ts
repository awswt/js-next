/**
 * Wave R5 主角进阶：星灵科技（star_techs）配置加载与扣费参悟进度服务。
 *
 * - 配置唯一来源：`data/tables/seed/main-hero-progression.json`（Zod 校验，按路径缓存）；
 * - 修为复用主角货币 `player_main_hero_currencies.practice`（星灵参悟与天赋升星共用钱包）；
 * - `player_main_hero_currencies.star_tech_level` 持久化已点亮节点 id（原版 CSStarTechUpgrade
 *   扣 require_practice 修为后返回新节点与新余额的扣费模式）。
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
  type MainHeroFormUnlockProgress,
  type MainHeroProgressionConfig,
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
  /** 当前可用修为余额（星灵参悟与天赋升星共用钱包）。 */
  practice: number;
  divineSoul: number;
  /** 已点亮的最高星灵节点 id（0 表示尚未点亮）。 */
  starTechLevel: number;
  starTech: MainHeroStarTechSummary;
  config: MainHeroProgressionConfig;
}

export interface MainHeroCurrencySnapshot {
  practice: number;
  divineSoul: number;
  starTechLevel: number;
}

/** 首次访问初始化主角货币（修为 200 / 神魂 50 / 星灵节点 0）。 */
export async function ensureMainHeroCurrencies(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<MainHeroCurrencySnapshot> {
  const existing = await repos.mainHero.getCurrencies(playerId);
  if (existing) {
    return {
      practice: existing.practice,
      divineSoul: existing.divineSoul,
      starTechLevel: existing.starTechLevel,
    };
  }
  const created = await repos.mainHero.upsertCurrencies(
    playerId,
    INITIAL_MAIN_HERO_PRACTICE,
    INITIAL_MAIN_HERO_DIVINE_SOUL,
    now,
  );
  return {
    practice: created.practice,
    divineSoul: created.divineSoul,
    starTechLevel: created.starTechLevel,
  };
}

/** 读取当前主角余额与星灵科技总览（不写库、不扣费）。 */
export async function getMainHeroPracticeSnapshot(
  repos: Repositories,
  playerId: string,
  tablesDir?: string,
): Promise<MainHeroPracticeSnapshot> {
  const [config, currencies] = await Promise.all([
    loadMainHeroProgressionConfig(tablesDir),
    repos.mainHero.getCurrencies(playerId),
  ]);
  const practice = currencies?.practice ?? INITIAL_MAIN_HERO_PRACTICE;
  const divineSoul = currencies?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL;
  const starTechLevel = currencies?.starTechLevel ?? 0;
  const starTech = buildMainHeroStarTechSummary(config, { level: starTechLevel, practice });
  return { practice, divineSoul, starTechLevel, starTech, config };
}

export type MainHeroUnlockProgressMap = Map<string, MainHeroFormUnlockProgress>;

/** 形态解锁进度集合（供 /main-hero/forms 与天赋页预览门槛使用）。 */
export function buildMainHeroUnlockProgressMap(
  config: MainHeroProgressionConfig,
  formDefs: ReadonlyArray<{
    id: string;
    unlock: { kind: 'initial' } | { kind: 'star-tech'; level: number; requirePractice: number };
  }>,
  starTechLevel: number,
  ownedFormIds: ReadonlySet<string>,
): MainHeroUnlockProgressMap {
  const map: MainHeroUnlockProgressMap = new Map();
  for (const def of formDefs) {
    map.set(
      def.id,
      calcMainHeroFormUnlockProgress(
        def.id,
        def.unlock,
        starTechLevel,
        ownedFormIds.has(def.id),
        config.talentPagePreviewThreshold,
      ),
    );
  }
  return map;
}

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
