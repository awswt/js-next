/**
 * 配置表加载器（启动时一次加载，Zod 全量校验，校验失败直接拒绝启动）。
 *
 * 默认源：TABLES_DIR=../../data/tables/seed（相对 apps/server）。
 * 加载结果 `LoadedTables` 为只读视图，所有行/数组冻结；业务代码不得修改配置。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAMPAIGN_PARITY_FILE,
  CampaignParityFileSchema,
  GAME_CONFIG_FILE,
  FormationsParityFileSchema,
  GameConfigFileSchema,
  QuestsParityFileSchema,
  TABLE_FILES,
  TableFileSchemas,
  type CampaignParityFile,
  type GameConfig,
  type FormationsParityFile,
  type QuestsParityFile,
  type BuildingTableRow,
  type BuildingType,
  type HeroTableRow,
  type ItemTableRow,
  type Reward,
  type SkillTableRow,
  type StageTableRow,
  type StarSpiritTableRow,
  type TableName,
  type TechTreeTableRow,
} from '@js/shared';

export const SERVER_ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const DEFAULT_TABLES_DIR = '../../data/tables/seed';
export const FORMATIONS_PARITY_FILE = 'formations-parity.json';

export class TableLoadError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TableLoadError';
  }
}

export interface LoadedTables {
  readonly dir: string;
  readonly heroes: readonly HeroTableRow[];
  readonly skills: readonly SkillTableRow[];
  readonly stages: readonly StageTableRow[];
  readonly buildings: readonly BuildingTableRow[];
  readonly items: readonly ItemTableRow[];
  readonly starSpirits: readonly StarSpiritTableRow[];
  readonly techTree: readonly TechTreeTableRow[];
  readonly heroesById: ReadonlyMap<string, HeroTableRow>;
  readonly skillsById: ReadonlyMap<string, SkillTableRow>;
  readonly stagesById: ReadonlyMap<string, StageTableRow>;
  readonly buildingsByType: ReadonlyMap<BuildingType, BuildingTableRow>;
  readonly itemsById: ReadonlyMap<string, ItemTableRow>;
  readonly starSpiritsById: ReadonlyMap<string, StarSpiritTableRow>;
  readonly techById: ReadonlyMap<string, TechTreeTableRow>;
  /** Phase 5 玩法数值总表（单行数组，缺省从 seed 目录加载） */
  readonly gameConfig: GameConfig;
  /** Phase 9.5 WP1/WP2：征战星级奖励、地图宝箱、首杀悬赏与特殊通关条件 */
  readonly campaignParity: CampaignParityFile;
  /** Phase 9.5 WP4 原版 8 阵与新手固定阵（formations-parity.json） */
  readonly formationsParity: FormationsParityFile;
  /** WP5 原版任务/活跃/称号 15 表快照（幂等脚本从只读 pkl 导出） */
  readonly questsParity: QuestsParityFile;
}

export interface LoadTablesOptions {
  tablesDir?: string;
}

const TABLE_NAMES = Object.keys(TABLE_FILES) as TableName[];

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

/** 不可变 Map 视图：Object.freeze 无法阻止 Map.set，这里只暴露 ReadonlyMap 读取接口。 */
function immutableMap<K, V>(source: ReadonlyMap<K, V>): ReadonlyMap<K, V> {
  const inner = new Map(source);
  const view: ReadonlyMap<K, V> = {
    get size() {
      return inner.size;
    },
    get(key: K) {
      return inner.get(key);
    },
    has(key: K) {
      return inner.has(key);
    },
    entries: () => inner.entries(),
    keys: () => inner.keys(),
    values: () => inner.values(),
    forEach(callbackfn, thisArg) {
      inner.forEach((value, key) => callbackfn.call(thisArg, value, key, view));
    },
    [Symbol.iterator]: () => inner.entries(),
  };
  return Object.freeze(view);
}

function assertUniqueIds(rows: readonly { id: string }[], tableName: TableName): Map<string, never> {
  const map = new Map<string, never>();
  for (const row of rows) {
    if (map.has(row.id)) throw new TableLoadError(`配置表 ${TABLE_FILES[tableName]} 存在重复 ID: ${row.id}`);
    map.set(row.id, row as never);
  }
  return map;
}

function validateRewards(
  rewards: readonly Reward[],
  itemsById: ReadonlyMap<string, ItemTableRow>,
  context: string,
): void {
  for (const reward of rewards) {
    if (reward.type === 'ITEM') {
      if (!reward.itemId || !itemsById.has(reward.itemId)) {
        throw new TableLoadError(`${context} 的奖励引用了不存在的道具: ${reward.itemId ?? '<missing>'}`);
      }
    }
  }
}

export async function loadTables(options: LoadTablesOptions = {}): Promise<LoadedTables> {
  const configuredDir = options.tablesDir ?? process.env.TABLES_DIR ?? DEFAULT_TABLES_DIR;
  const dir = path.isAbsolute(configuredDir) ? configuredDir : path.resolve(SERVER_ROOT, configuredDir);

  const parsed: Partial<Record<TableName, unknown[]>> = {};
  for (const name of TABLE_NAMES) {
    const file = path.join(dir, TABLE_FILES[name]);
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${TABLE_FILES[name]}（${file}）`, { cause: error });
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      throw new TableLoadError(`配置表 ${TABLE_FILES[name]} JSON 解析失败`, { cause: error });
    }
    const result = TableFileSchemas[name].safeParse(json);
    if (!result.success) {
      const issues = result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
        .join('; ');
      throw new TableLoadError(`配置表 ${TABLE_FILES[name]} 格式校验失败：${issues}`);
    }
    if (result.data.length === 0) throw new TableLoadError(`配置表 ${TABLE_FILES[name]} 不得为空`);
    parsed[name] = result.data;
  }

  const heroes = parsed.heroes as HeroTableRow[];
  const skills = parsed.skills as SkillTableRow[];
  const stages = parsed.stages as StageTableRow[];
  const buildings = parsed.buildings as BuildingTableRow[];
  const items = parsed.items as ItemTableRow[];
  const starSpirits = parsed.starSpirits as StarSpiritTableRow[];
  const techTree = parsed.techTree as TechTreeTableRow[];

  const heroesById = assertUniqueIds(heroes, 'heroes') as unknown as Map<string, HeroTableRow>;
  const skillsById = assertUniqueIds(skills, 'skills') as unknown as Map<string, SkillTableRow>;
  const stagesById = assertUniqueIds(stages, 'stages') as unknown as Map<string, StageTableRow>;
  const itemsById = assertUniqueIds(items, 'items') as unknown as Map<string, ItemTableRow>;
  const starSpiritsById = assertUniqueIds(starSpirits, 'starSpirits') as unknown as Map<string, StarSpiritTableRow>;
  const techById = assertUniqueIds(techTree, 'techTree') as unknown as Map<string, TechTreeTableRow>;

  // Phase 9.5 WP4：阵型 parity 文件（对象结构，不放进 TABLE_FILES 的数组表集合）
  const formationsParityPath = path.join(dir, FORMATIONS_PARITY_FILE);
  let formationsParityRaw: string;
  try {
    formationsParityRaw = await readFile(formationsParityPath, 'utf8');
  } catch (error) {
    throw new TableLoadError(`无法读取配置表 ${FORMATIONS_PARITY_FILE}（${formationsParityPath}）`, { cause: error });
  }
  let formationsParityJson: unknown;
  try {
    formationsParityJson = JSON.parse(formationsParityRaw);
  } catch {
    throw new TableLoadError(`配置表 ${FORMATIONS_PARITY_FILE} JSON 解析失败`);
  }
  const formationsParityResult = FormationsParityFileSchema.safeParse(formationsParityJson);
  if (!formationsParityResult.success) {
    const issues = formationsParityResult.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${FORMATIONS_PARITY_FILE} 格式校验失败：${issues}`);
  }
  const formationsParity = formationsParityResult.data;

  // WP5 原版任务/活跃/称号 15 表：独立对象文件，严格校验原始行数与字段。
  const questsParityPath = path.join(dir, 'quests-parity.json');
  let questsParityRaw: string;
  try {
    questsParityRaw = await readFile(questsParityPath, 'utf8');
  } catch (error) {
    throw new TableLoadError(`无法读取配置表 quests-parity.json（${questsParityPath}）`, { cause: error });
  }
  let questsParityJson: unknown;
  try {
    questsParityJson = JSON.parse(questsParityRaw);
  } catch (error) {
    throw new TableLoadError(`配置表 quests-parity.json JSON 解析失败`, { cause: error });
  }
  const questsParityResult = QuestsParityFileSchema.safeParse(questsParityJson);
  if (!questsParityResult.success) {
    const issues = questsParityResult.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 quests-parity.json 格式校验失败：${issues}`);
  }
  const questsParity = questsParityResult.data;

  const buildingsByType = new Map<BuildingType, BuildingTableRow>();
  for (const building of buildings) {
    if (buildingsByType.has(building.type)) {
      throw new TableLoadError(`配置表 buildings.json 的 type 重复: ${building.type}`);
    }
    buildingsByType.set(building.type, building);
  }

  // 跨表引用一致性校验
  for (const hero of heroes) {
    for (const skillId of hero.skillIds) {
      if (!skillsById.has(skillId)) {
        throw new TableLoadError(`heroes.json: 武将 ${hero.id} 引用了不存在的技能 ${skillId}`);
      }
    }
  }
  for (const stage of stages) {
    if (stage.unlockAfter && !stagesById.has(stage.unlockAfter)) {
      throw new TableLoadError(`stages.json: 关卡 ${stage.id} 的 unlockAfter 不存在: ${stage.unlockAfter}`);
    }
    const slots = new Set<number>();
    for (const enemy of stage.enemies) {
      if (!heroesById.has(enemy.heroId)) {
        throw new TableLoadError(`stages.json: 关卡 ${stage.id} 引用了不存在的敌方武将 ${enemy.heroId}`);
      }
      if (slots.has(enemy.slot)) {
        throw new TableLoadError(`stages.json: 关卡 ${stage.id} 敌方槽位重复: ${enemy.slot}`);
      }
      slots.add(enemy.slot);
    }
    validateRewards(stage.firstClearRewards, itemsById, `stages.json: 关卡 ${stage.id} firstClearRewards`);
    validateRewards(stage.clearRewards, itemsById, `stages.json: 关卡 ${stage.id} clearRewards`);
  }
  for (const spirit of starSpirits) {
    if (spirit.prerequisiteId && !starSpiritsById.has(spirit.prerequisiteId)) {
      throw new TableLoadError(`star-spirits.json: 星灵 ${spirit.id} 的前置不存在: ${spirit.prerequisiteId}`);
    }
    if (spirit.levels.length !== spirit.maxLevel) {
      throw new TableLoadError(`star-spirits.json: 星灵 ${spirit.id} 的等级数量必须等于 maxLevel`);
    }
    spirit.levels.forEach((level, index) => {
      if (level.level !== index + 1) {
        throw new TableLoadError(`star-spirits.json: 星灵 ${spirit.id} 的等级必须从 1 连续递增`);
      }
    });
  }
  for (const tech of techTree) {
    if (tech.prerequisiteId && !techById.has(tech.prerequisiteId)) {
      throw new TableLoadError(`tech-tree.json: 科技 ${tech.id} 的前置不存在: ${tech.prerequisiteId}`);
    }
    if (tech.levels.length !== tech.maxLevel) {
      throw new TableLoadError(`tech-tree.json: 科技 ${tech.id} 的等级数量必须等于 maxLevel`);
    }
    tech.levels.forEach((level, index) => {
      if (level.level !== index + 1) {
        throw new TableLoadError(`tech-tree.json: 科技 ${tech.id} 的等级必须从 1 连续递增`);
      }
    });
  }

  // Phase 9.5 WP1/WP2：征战原版对齐表（星级奖励 / 宝箱 / 首杀悬赏 / 特殊条件）
  const parityFile = path.join(dir, CAMPAIGN_PARITY_FILE);
  let parityRaw: string;
  try {
    parityRaw = await readFile(parityFile, 'utf8');
  } catch (error) {
    throw new TableLoadError(`无法读取配置表 ${CAMPAIGN_PARITY_FILE}（${parityFile}）`, { cause: error });
  }
  let parityJson: unknown;
  try {
    parityJson = JSON.parse(parityRaw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${CAMPAIGN_PARITY_FILE} JSON 解析失败`, { cause: error });
  }
  const parityResult = CampaignParityFileSchema.safeParse(parityJson);
  if (!parityResult.success) {
    const issues = parityResult.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${CAMPAIGN_PARITY_FILE} 格式校验失败：${issues}`);
  }
  const campaignParity = parityResult.data;
  const validateParityReward = (reward: Reward, context: string): void => {
    if (reward.type === 'ITEM' && (!reward.itemId || !itemsById.has(reward.itemId))) {
      throw new TableLoadError(`${context} 引用了不存在的道具: ${reward.itemId ?? '<missing>'}`);
    }
  };
  campaignParity.starAwards.forEach((award) =>
    validateParityReward(award.reward, `campaign-parity.json: starAwards ${award.id}`),
  );
  campaignParity.chests.forEach((chest) => {
    chest.rewards.forEach((reward) => validateParityReward(reward, `campaign-parity.json: chests ${chest.id}`));
  });
  campaignParity.chestDrops.forEach((drop) =>
    validateParityReward(drop.reward, `campaign-parity.json: chestDrops ${drop.id}`),
  );
  campaignParity.bounties.forEach((bounty) => {
    validateParityReward(bounty.reward, `campaign-parity.json: bounties ${bounty.id}`);
    if (!stagesById.has(bounty.stageId)) {
      throw new TableLoadError(
        `campaign-parity.json: 首杀悬赏 ${bounty.id} 引用了不存在的关卡 ${bounty.stageId}`,
      );
    }
  });
  for (const condition of campaignParity.specialConditions) {
    if (condition.stageId !== null && !stagesById.has(condition.stageId)) {
      throw new TableLoadError(
        `campaign-parity.json: 特殊条件 ${condition.id} 引用了不存在的关卡 ${condition.stageId}`,
      );
    }
  }
  for (const mapping of campaignParity.equipmentMappings) {
    const item = itemsById.get(mapping.itemId);
    if (!item || item.category !== 'EQUIPMENT') {
      throw new TableLoadError(
        `campaign-parity.json: 原版装备 ${mapping.originalEquipmentId} 映射的 ${mapping.itemId} 不是有效装备`,
      );
    }
  }

  // Phase 5 玩法总表：优先读取 tablesDir 下的 game-config.json，缺失时回退到 seed 目录
  let configRaw: string | undefined;
  let configSource = path.join(dir, GAME_CONFIG_FILE);
  try {
    configRaw = await readFile(configSource, 'utf8');
  } catch (error) {
    const fallback = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, GAME_CONFIG_FILE);
    configSource = fallback;
    try {
      configRaw = await readFile(fallback, 'utf8');
    } catch {
      throw new TableLoadError(`无法读取配置表 ${GAME_CONFIG_FILE}（${configSource}）`, { cause: error });
    }
  }
  let configJson: unknown;
  try {
    configJson = JSON.parse(configRaw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${GAME_CONFIG_FILE} JSON 解析失败`, { cause: error });
  }
  const configResult = GameConfigFileSchema.safeParse(configJson);
  if (!configResult.success) {
    const issues = configResult.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${GAME_CONFIG_FILE} 格式校验失败：${issues}`);
  }
  const gameConfig = configResult.data[0];
  if (!gameConfig) throw new TableLoadError('配置表 game-config.json 为空');
  for (const itemId of gameConfig.equipment.starterItems) {
    const item = itemsById.get(itemId);
    if (!item || item.category !== 'EQUIPMENT') {
      throw new TableLoadError(`game-config.json: starterItems 引用了不存在的装备模板: ${itemId}`);
    }
  }
  for (const npc of gameConfig.arena.npcMirrors) {
    for (const hero of npc.heroes) {
      if (!heroesById.has(hero.templateId)) {
        throw new TableLoadError(`game-config.json: 神将榜镜像 ${npc.id} 引用了不存在的武将 ${hero.templateId}`);
      }
    }
  }
  for (const guard of gameConfig.maze.guardPool) {
    if (!heroesById.has(guard.templateId)) {
      throw new TableLoadError(`game-config.json: 迷宫守卫引用了不存在的武将 ${guard.templateId}`);
    }
  }
  validateRewards(gameConfig.arena.winRewards, itemsById, 'game-config.json: arena.winRewards');
  validateRewards(gameConfig.arena.lossRewards, itemsById, 'game-config.json: arena.lossRewards');
  for (const tier of gameConfig.arena.dailyRewards) validateRewards(tier.rewards, itemsById, 'game-config.json: arena.dailyRewards');
  for (const ach of gameConfig.achievements) validateRewards(ach.rewards, itemsById, `game-config.json: ${ach.id}`);
  for (const key of ['treasureRewards', 'blessingRewards', 'guardRewards', 'clearRewards'] as const) {
    validateRewards(gameConfig.maze[key], itemsById, `game-config.json: maze.${key}`);
  }

  // 运行时只读快照：深度冻结所有配置行与数组
  deepFreeze(heroes);
  deepFreeze(skills);
  deepFreeze(stages);
  deepFreeze(buildings);
  deepFreeze(items);
  deepFreeze(starSpirits);
  deepFreeze(techTree);
  deepFreeze(campaignParity);
  deepFreeze(questsParity);
  deepFreeze(gameConfig);
  deepFreeze(formationsParity);

  return Object.freeze({
    dir,
    heroes,
    skills,
    stages,
    buildings,
    items,
    starSpirits,
    techTree,
    heroesById: immutableMap(heroesById),
    skillsById: immutableMap(skillsById),
    stagesById: immutableMap(stagesById),
    buildingsByType: immutableMap(buildingsByType),
    itemsById: immutableMap(itemsById),
    starSpiritsById: immutableMap(starSpiritsById),
    techById: immutableMap(techById),
    gameConfig,
    campaignParity,
    formationsParity,
    questsParity,
  });
}
