/**
 * T7-C2 63 好友详情/装备/成就只读查看 —— 服务端权威只读服务。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 4. Service（3127-3163 行）
 * ref: 原版协议 CSInspectInfo_0x159 / CSInspectGenInfo_0x15a / CSInspectAchievement_0x271（只读，不写库）
 */
import { eq } from 'drizzle-orm';
import {
  getFormationTemplate,
  INSPECT_QUALITY_LABELS,
  Wave7InspectLookupSchema,
  type InspectGeneralsResponse,
  type InspectHonorResponse,
  type InspectOverviewResponse,
  type InspectSpiritTechResponse,
  type Wave7InspectLookup,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import type { Repositories } from '../db/repositories.js';
import { playerTitles } from '../db/schema.js';
import { getWp10Tables } from '../db/wp10-equipment-tech.schema.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext, type PlayerBattleContext } from './battle-context.js';
import { formationSlotsToArray } from './player-state.js';
import { loadWave7Seed } from './wave7-seeds.js';

/** ref: 任务卡 3135 行 WP10 品质整数 → 中文品质档位 */
const WP10_QUALITY_TEXT: Record<number, string> = {
  1: '普通',
  2: '精良',
  3: '稀有',
  4: '史诗',
  5: '传说',
  6: '神铸',
};

/** ref: 任务卡 3136 行 装备部位英文 → 中文（未知兜底「装备部位」） */
const EQUIPMENT_SLOT_TEXT: Record<string, string> = {
  WEAPON: '武器',
  ARMOR: '铠甲',
  HELMET: '头盔',
  BOOTS: '战靴',
  NECKLACE: '项链',
  RING: '戒指',
  TREASURE: '宝物',
  ACCESSORY: '饰品',
  EQUIPMENT: '装备',
};

/** ref: 任务卡 3157 行 灵兽技能品阶数字 → 中文品阶 */
const SPIRIT_SKILL_QUALITY_TEXT: Record<number, string> = {
  1: '普通',
  2: '良品',
  3: '上品',
  4: '极品',
  5: '神品',
};

const INSPECT_LOOKUP_FILE = 'wave7-inspect-lookup.json';

/** 按 tables.dir 缓存校验后的种子，避免每次请求重复读盘。 */
const seedCache = new Map<string, Promise<Wave7InspectLookup>>();

function loadInspectSeed(tablesDir: string): Promise<Wave7InspectLookup> {
  const cached = seedCache.get(tablesDir);
  if (cached) return cached;
  const pending = loadWave7Seed(tablesDir, INSPECT_LOOKUP_FILE, Wave7InspectLookupSchema);
  seedCache.set(tablesDir, pending);
  pending.catch(() => {
    seedCache.delete(tablesDir);
  });
  return pending;
}

/** ref: 任务卡 3133 行 目标玩家不存在 → NOT_FOUND「玩家不存在」 */
async function ensureTargetExists(repos: Repositories, targetPlayerId: string) {
  const player = await repos.players.findById(targetPlayerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在', { playerId: targetPlayerId });
  return player;
}

/** ref: 任务卡 3134 行 品质映射（未知兜底「良品」） */
function qualityLabel(quality: string | undefined): string {
  if (!quality) return '良品';
  return INSPECT_QUALITY_LABELS[quality] ?? '良品';
}

/** ref: 任务卡 3135 行 WP10 数值品质转中文（缺省「普通」） */
function wp10QualityText(quality: number): string {
  return WP10_QUALITY_TEXT[quality] ?? '普通';
}

/** ref: 任务卡 3136 行 部位英文转中文（缺省「装备部位」） */
function slotLabel(slot: string): string {
  return EQUIPMENT_SLOT_TEXT[slot] ?? '装备部位';
}

/** ref: 任务卡 3157 行 灵兽技能品阶中文（缺省「普通」） */
function spiritSkillQualityText(quality: number | undefined): string {
  if (quality === undefined) return '普通';
  return SPIRIT_SKILL_QUALITY_TEXT[quality] ?? '普通';
}

function sumLevels(levels: Readonly<Record<string, number>>): number {
  let total = 0;
  for (const value of Object.values(levels)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) total += value;
  }
  return Math.max(0, Math.floor(total));
}

function parseSkillSlots(json: string): unknown[] {
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function isEquippedFlag(value: unknown): boolean {
  return value === true || (value as number) === 1;
}

async function loadCtxSafe(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  techSpirit: ReturnType<typeof parseTechSpiritRow>,
): Promise<PlayerBattleContext | null> {
  try {
    return await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
  } catch {
    // ref: 任务卡 3143 行：目标玩家坏数据不得拖垮总览，降级为基础数据拼装
    return null;
  }
}

function deployedSlots(
  ctx: PlayerBattleContext | null,
  slots: ReadonlyArray<string | null>,
): Map<string, number> {
  const map = new Map<string, number>();
  if (ctx) {
    for (const item of ctx.roster.formation) map.set(item.heroId, item.slot);
    return map;
  }
  slots.forEach((heroId, slot) => {
    if (heroId) map.set(heroId, slot);
  });
  return map;
}

/* -------------------------------------------------------------------------- */
/* 1. 总览                                                                    */
/* -------------------------------------------------------------------------- */

export async function getInspectOverview(
  _exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  targetPlayerId: string,
): Promise<InspectOverviewResponse> {
  const player = await ensureTargetExists(repos, targetPlayerId);
  const seed = await loadInspectSeed(tables.dir);
  const heroRows = await repos.heroes.listByPlayer(targetPlayerId);

  let blue = 0;
  let purple = 0;
  let orange = 0;
  for (const row of heroRows) {
    const q = tables.heroesById.get(row.templateId)?.quality;
    // ref: 任务卡 3142 行：BLUE→blue、PURPLE→purple、GOLD/GOD/RED→orange
    if (q === 'BLUE') blue += 1;
    else if (q === 'PURPLE') purple += 1;
    else if (q === 'GOLD' || q === 'GOD' || q === 'RED') orange += 1;
  }

  const techSpiritRow = await repos.techSpirit.findByPlayerId(targetPlayerId).catch(() => null);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  const ctx = await loadCtxSafe(repos, tables, targetPlayerId, techSpirit);
  const formationRow =
    ctx?.formationRow ?? (await repos.formations.findByPlayerId(targetPlayerId).catch(() => null));
  const formationTemplateId = ctx?.formationTemplateId ?? formationRow?.formationTemplateId ?? '1';
  const formationName = getFormationTemplate(formationTemplateId)?.name ?? '默认阵型';

  const slots = formationSlotsToArray(formationRow);
  const slotByHeroId = deployedSlots(ctx, slots);
  const unitById = new Map((ctx?.units ?? []).map((unit) => [unit.id, unit]));
  const statsByHeroId = ctx?.roster.statsByHeroId;

  const formationHeroes: InspectOverviewResponse['formationHeroes'] = [];
  for (const heroRow of heroRows) {
    const slot = slotByHeroId.get(heroRow.id);
    if (slot === undefined) continue;
    const def = tables.heroesById.get(heroRow.templateId);
    const unit = unitById.get(heroRow.id);
    const stats = statsByHeroId?.get(heroRow.id);
    formationHeroes.push({
      heroRowId: heroRow.id,
      templateId: heroRow.templateId,
      name: def?.name ?? heroRow.templateId,
      level: heroRow.level,
      star: heroRow.star,
      slot,
      qualityLabel: qualityLabel(def?.quality),
      maxHp: unit?.maxHp ?? stats?.hp ?? 0,
      atk: unit?.atk ?? stats?.atk ?? 0,
      def: unit?.def ?? stats?.def ?? 0,
      speed: unit?.speed ?? stats?.speed ?? 0,
    });
  }
  formationHeroes.sort((a, b) => a.slot - b.slot);

  const arenaRow = await repos.p5.arena.findByPlayerId(targetPlayerId).catch(() => null);
  const spiritRow = await repos.spiritStates.findByPlayerId(targetPlayerId).catch(() => null);

  const titleRows = await _exec
    .select()
    .from(playerTitles)
    .where(eq(playerTitles.playerId, targetPlayerId));
  const equippedTitleRow = titleRows.find((row) => isEquippedFlag(row.isEquipped));
  const activeTitle = equippedTitleRow
    ? {
        titleId: equippedTitleRow.titleId,
        name:
          seed.achievements.find((a) => a.idachievement === equippedTitleRow.titleId)?.name ??
          '特殊称号',
      }
    : null;

  const firstFormationHero = formationHeroes[0];
  const mainHeroRow = heroRows.find((row) => row.isMainHero);

  return {
    playerId: player.id,
    name: player.name,
    level: player.level,
    combatPower: player.combatPower,
    arenaRank: arenaRow?.rank ?? 0,
    // ref: 任务卡 3146 行：brawlRank 未接入天梯数据源恒 0（UI 显示未上榜）
    brawlRank: 0,
    heroCounts: { blue, purple, orange, total: heroRows.length },
    formationTemplateId,
    formationName,
    formationHeroes,
    spiritSummary: spiritRow
      ? {
          unlocked: true,
          beastId: spiritRow.beastId,
          name: seed.spiritBeastNames[String(spiritRow.beastId)] ?? '灵兽',
          tier: spiritRow.tier,
          level: spiritRow.level,
        }
      : { unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0 },
    // ref: 任务卡 3148 行：已研习科技总等级 + 已激活星灵节点总等级
    startech: sumLevels(techSpirit.techLevels) + sumLevels(techSpirit.starSpiritNodes),
    activeTitle,
    icon: firstFormationHero?.templateId ?? mainHeroRow?.templateId ?? '',
  };
}

/* -------------------------------------------------------------------------- */
/* 2. 武将 + WP10 装备/护符/宝石/符文                                         */
/* -------------------------------------------------------------------------- */

export async function getInspectGenerals(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  targetPlayerId: string,
): Promise<InspectGeneralsResponse> {
  await ensureTargetExists(repos, targetPlayerId);
  const seed = await loadInspectSeed(tables.dir);
  const heroRows = await repos.heroes.listByPlayer(targetPlayerId);
  const techSpiritRow = await repos.techSpirit.findByPlayerId(targetPlayerId).catch(() => null);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  const ctx = await loadCtxSafe(repos, tables, targetPlayerId, techSpirit);
  const formationRow =
    ctx?.formationRow ?? (await repos.formations.findByPlayerId(targetPlayerId).catch(() => null));
  const formationTemplateId = ctx?.formationTemplateId ?? formationRow?.formationTemplateId ?? '1';
  const formationName = getFormationTemplate(formationTemplateId)?.name ?? '默认阵型';
  const slots = formationSlotsToArray(formationRow);
  const slotByHeroId = deployedSlots(ctx, slots);
  const unitById = new Map((ctx?.units ?? []).map((unit) => [unit.id, unit]));
  const statsByHeroId = ctx?.roster.statsByHeroId;

  // ref: 任务卡 3153 行：WP10 四表并行一次查询后在内存按 equippedHeroId/equippedAmuletId 分组
  const wp10 = getWp10Tables();
  const [equipmentRows, amuletRows, gemRows, runeRows] = await Promise.all([
    exec.select().from(wp10.wp10Equipment).where(eq(wp10.wp10Equipment.playerId, targetPlayerId)),
    exec.select().from(wp10.wp10Amulets).where(eq(wp10.wp10Amulets.playerId, targetPlayerId)),
    exec.select().from(wp10.wp10Gems).where(eq(wp10.wp10Gems.playerId, targetPlayerId)),
    exec.select().from(wp10.wp10Runes).where(eq(wp10.wp10Runes.playerId, targetPlayerId)),
  ]);

  type GeneralCard = InspectGeneralsResponse['heroes'][number];
  const equipmentByHero = new Map<string, GeneralCard['equipment']>();
  const amuletsByHero = new Map<string, GeneralCard['amulets']>();
  const runesByHero = new Map<string, GeneralCard['runes']>();
  const gemsByAmulet = new Map<string, GeneralCard['amulets'][number]['gems']>();

  for (const row of gemRows) {
    const amuletId = row.equippedAmuletId;
    if (!amuletId) continue;
    const list = gemsByAmulet.get(amuletId) ?? [];
    list.push({
      id: String(row.id),
      name: row.name,
      qualityText: wp10QualityText(row.quality),
      levelText: `等级 ${row.level}`,
    });
    gemsByAmulet.set(amuletId, list);
  }

  for (const row of equipmentRows) {
    const heroId = row.equippedHeroId;
    if (!heroId) continue;
    const list = equipmentByHero.get(heroId) ?? [];
    list.push({
      id: String(row.id),
      name: row.name,
      qualityText: wp10QualityText(row.quality),
      slotText: slotLabel(row.slot),
      enhanceText: `强化 +${row.enhanceLevel}`,
    });
    equipmentByHero.set(heroId, list);
  }

  for (const row of amuletRows) {
    const heroId = row.equippedHeroId;
    if (!heroId) continue;
    const list = amuletsByHero.get(heroId) ?? [];
    list.push({
      id: String(row.id),
      name: row.name,
      qualityText: wp10QualityText(row.quality),
      rankText: `等阶 ${row.rank}`,
      gems: gemsByAmulet.get(row.id) ?? [],
    });
    amuletsByHero.set(heroId, list);
  }

  for (const row of runeRows) {
    const heroId = row.equippedHeroId;
    if (!heroId) continue;
    const list = runesByHero.get(heroId) ?? [];
    list.push({
      id: String(row.id),
      name: seed.runeTemplateNames[String(row.templateId)] ?? `${row.rank}级符文`,
      levelText: `等级 ${row.level}`,
    });
    runesByHero.set(heroId, list);
  }

  const heroes: GeneralCard[] = heroRows.map((heroRow) => {
    const def = tables.heroesById.get(heroRow.templateId);
    const slot = slotByHeroId.get(heroRow.id);
    const unit = unitById.get(heroRow.id);
    const stats = statsByHeroId?.get(heroRow.id);
    return {
      heroRowId: heroRow.id,
      templateId: heroRow.templateId,
      name: def?.name ?? heroRow.templateId,
      level: heroRow.level,
      star: heroRow.star,
      quality: def?.quality ?? '',
      qualityLabel: qualityLabel(def?.quality),
      deployed: slot !== undefined,
      slot: slot ?? null,
      maxHp: unit?.maxHp ?? stats?.hp ?? 0,
      atk: unit?.atk ?? stats?.atk ?? 0,
      def: unit?.def ?? stats?.def ?? 0,
      speed: unit?.speed ?? stats?.speed ?? 0,
      // ref: 任务卡 3144 行：不伪造单武将战力数字
      combatPower: 0,
      equipment: equipmentByHero.get(heroRow.id) ?? [],
      amulets: amuletsByHero.get(heroRow.id) ?? [],
      runes: runesByHero.get(heroRow.id) ?? [],
    };
  });

  // ref: 任务卡 3151 行：上阵优先、等级降序
  heroes.sort(
    (a, b) =>
      Number(b.deployed) - Number(a.deployed) ||
      b.level - a.level ||
      a.heroRowId.localeCompare(b.heroRowId),
  );

  return { playerId: targetPlayerId, formationName, heroes };
}

/* -------------------------------------------------------------------------- */
/* 3. 灵兽 + 科技树 + 星灵                                                    */
/* -------------------------------------------------------------------------- */

export async function getInspectSpiritTech(
  _exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  targetPlayerId: string,
): Promise<InspectSpiritTechResponse> {
  await ensureTargetExists(repos, targetPlayerId);
  const seed = await loadInspectSeed(tables.dir);
  const techSpiritRow = await repos.techSpirit.findByPlayerId(targetPlayerId).catch(() => null);
  const techSpirit = parseTechSpiritRow(techSpiritRow);
  const spiritRow = await repos.spiritStates.findByPlayerId(targetPlayerId).catch(() => null);

  const skills: InspectSpiritTechResponse['spirit']['skills'] = [];
  if (spiritRow) {
    const skillArray = parseSkillSlots(spiritRow.equippedSkillsJson);
    // ref: 任务卡 3157 行：槽位索引 0..4，非 null 技能 id 映射中文名/类型/品阶
    for (let slotIndex = 0; slotIndex < 5; slotIndex += 1) {
      const raw = skillArray[slotIndex];
      if (typeof raw !== 'number' || !Number.isInteger(raw)) continue;
      const info = seed.spiritSkillInfo[String(raw)];
      skills.push({
        slotIndex,
        skillId: raw,
        name: info?.name ?? '灵兽技能',
        qualityText: spiritSkillQualityText(info?.quality),
        typeLabel: info?.skillTypeName ?? '灵兽技能',
      });
    }
  }

  const techTree = Object.entries(techSpirit.techLevels)
    .filter(([techId, level]) => level > 0 && seed.techTreeNodeNames[techId] !== undefined)
    .map(([techId, level]) => ({
      techId,
      name: seed.techTreeNodeNames[techId] ?? techId,
      level: Math.trunc(level),
    }))
    .sort((a, b) => b.level - a.level || a.techId.localeCompare(b.techId));

  const starSpiritNodes = Object.entries(techSpirit.starSpiritNodes)
    .filter(([nodeId, level]) => level > 0 && seed.starSpiritNodeNames[nodeId] !== undefined)
    .map(([nodeId, level]) => ({
      nodeId,
      name: seed.starSpiritNodeNames[nodeId] ?? nodeId,
      level: Math.trunc(level),
    }))
    .sort((a, b) => b.level - a.level || a.nodeId.localeCompare(b.nodeId));

  return {
    playerId: targetPlayerId,
    spirit: spiritRow
      ? {
          unlocked: true,
          beastId: spiritRow.beastId,
          name: seed.spiritBeastNames[String(spiritRow.beastId)] ?? '灵兽',
          tier: spiritRow.tier,
          level: spiritRow.level,
          exp: spiritRow.exp,
          skills,
        }
      : { unlocked: false, beastId: 0, name: '未契约灵兽', tier: 0, level: 0, exp: 0, skills: [] },
    techTree,
    starSpiritNodes,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 荣耀称号                                                                */
/* -------------------------------------------------------------------------- */

export async function getInspectHonor(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  targetPlayerId: string,
): Promise<InspectHonorResponse> {
  await ensureTargetExists(repos, targetPlayerId);
  const seed = await loadInspectSeed(tables.dir);
  const rows = await exec
    .select()
    .from(playerTitles)
    .where(eq(playerTitles.playerId, targetPlayerId));

  const titles: InspectHonorResponse['titles'] = rows.map((row) => {
    const found = seed.achievements.find((a) => a.idachievement === row.titleId);
    return {
      titleId: row.titleId,
      // ref: 任务卡 3162 行：未收录 titleId 不显示裸数字
      name: found?.name ?? '专属纪念称号',
      desc: found?.desc ?? '特殊活动荣誉纪念',
      acquired: true,
      equipped: isEquippedFlag(row.isEquipped),
      claimedAt: row.claimedAt,
      timeLimitSec: found?.time_limit ?? 0,
    };
  });
  titles.sort(
    (a, b) =>
      Number(b.equipped) - Number(a.equipped) ||
      b.claimedAt - a.claimedAt ||
      a.titleId - b.titleId,
  );

  const equipped = titles.find((t) => t.equipped);
  return {
    playerId: targetPlayerId,
    activeTitle: equipped ? { titleId: equipped.titleId, name: equipped.name } : null,
    titles,
  };
}
