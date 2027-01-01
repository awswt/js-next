/**
 * 从玩家持久化数据组装战斗单位快照（供 PVE 关卡与岛屿妖兽事件复用）。
 */
import {
  DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID,
  DEFAULT_MAIN_HERO_FORM_ID,
  applyFormationCoreEffectsToUnit,
  normalizeFormationTemplateId,
  resolveMainHeroBattleSkills,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
  type MainHeroTalentBonus,
  type MainHeroActiveSkillCombat,
  type Wp8ModifierSummary,
  type Wp10ComputedBonusSummary,
  type Wp10PropertyAttributeBonuses,
  type Wp14aGodBonusSummary,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  PlayerBuildingRow,
  PlayerFormationRow,
  PlayerHeroRow,
} from '../db/schema.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';
import { loadWp14aGodListBonuses } from '../domain/wp14a-godlist.js';
import { loadMainHeroTalentBonuses } from './main-hero-talents.js';
import { loadMainHeroProgressionConfig } from './main-hero-star-progression.js';
import { buildPlayerSpiritBeastSnapshot, loadSpiritsParity } from './spirits-config.js';
import { loadTeamAttributeBonuses } from './team-attribute-bonuses.js';
import { loadWp8ModifierSummary } from './wp8-modifiers.js';
import { loadWp9ModifierSet } from './wp9-modifier-loader.js';
import type { Wp9ModifierSet } from '../domain/wp9-modifiers.js';
import { loadWp10HeroBonusesMap } from './wp10-equipment-tech.js';
import { loadPlayerFormationCoreEffects } from './formation-core-effects-loader.js';
import {
  computeRoster,
  type ComputedPlayerRoster,
} from './player-state.js';
import { summarizeBuildingEffects, type TechSpiritState } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';

export interface PlayerBattleContext {
  units: BattleUnitSnapshot[];
  roster: ComputedPlayerRoster;
  heroRows: PlayerHeroRow[];
  buildings: PlayerBuildingRow[];
  formationRow: PlayerFormationRow | null;
  /** WP3：玩家当前出战灵兽（未配技能/无记录时为 undefined） */
  spiritBeast?: BattleSpiritBeastSnapshot;
  formationTemplateId: string;
}

/** 当前玩家上阵武将 → BattleUnitSnapshot[]（id = player_hero.id，slot = 0..8）。 */
export function buildPlayerBattleContext(
  tables: LoadedTables,
  buildings: readonly PlayerBuildingRow[],
  techSpirit: TechSpiritState,
  heroRows: readonly PlayerHeroRow[],
  formationRow: PlayerFormationRow | null,
  fairyId: string | null = null,
  mainHeroSelection?: { formId: string; activeSkillId: string },
  mainHeroTalentBonuses?: MainHeroTalentBonus,
  wp8ModifierSummary?: Wp8ModifierSummary,
  wp9Modifiers?: Wp9ModifierSet,
  wp10BonusesByHeroId?: ReadonlyMap<string, Wp10ComputedBonusSummary>,
  godListBonuses?: Wp14aGodBonusSummary,
  teamAttributeBonuses?: Wp10PropertyAttributeBonuses,
  mainHeroCombatConfig?: Readonly<Record<string, MainHeroActiveSkillCombat>>,
): PlayerBattleContext {
  const roster = computeRoster(
    tables,
    buildings,
    techSpirit,
    heroRows,
    formationRow,
    fairyId,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Modifiers,
    wp10BonusesByHeroId,
    godListBonuses,
    teamAttributeBonuses,
  );
  const heroRowById = new Map(heroRows.map((row) => [row.id, row]));
  const units: BattleUnitSnapshot[] = [];
  const formationTemplateId = normalizeFormationTemplateId(formationRow?.formationTemplateId);
  const mainHeroSkills = mainHeroSelection
    ? resolveMainHeroBattleSkills(
        mainHeroSelection.formId,
        mainHeroSelection.activeSkillId,
        mainHeroCombatConfig,
      )
    : null;
  if (mainHeroSelection && !mainHeroSkills?.normalSkill) {
    throw appError('PREREQUISITE_NOT_MET', '当前主角形态的战斗规则尚未接入，无法进入战斗');
  }

  for (const slot of roster.formation) {
    const heroRow = heroRowById.get(slot.heroId);
    if (!heroRow) continue;
    const hero = tables.heroesById.get(heroRow.templateId);
    if (!hero) {
      throw appError('INTERNAL_ERROR', `上阵武将引用了不存在的配置模板: ${heroRow.templateId}`);
    }
    const stats = roster.statsByHeroId.get(heroRow.id);
    if (!stats) continue;
    const applyMainOverride = Boolean(heroRow.isMainHero && mainHeroSkills?.normalSkill);
    // 兼容迁移：默认存档尚未切换过形态时，2189 的原版结算仍在迁移中。
    // 直接移除旧版绝技会破坏既有主线战力门槛，因此仅这一条未迁移默认路径
    // 明确保留旧版英雄技能组；它不代表 2189 已还原，其他未接入/非法组合绝不回退。
    const preserveLegacyDefault =
      applyMainOverride &&
      mainHeroSelection?.formId === DEFAULT_MAIN_HERO_FORM_ID &&
      mainHeroSelection.activeSkillId === DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID &&
      !mainHeroSkills?.ultimateSkill;
    const applyMigratedOverride = applyMainOverride && !preserveLegacyDefault;
    units.push(
      createBattleUnitSnapshot({
        id: heroRow.id,
        side: 'PLAYER',
        slot: slot.slot,
        hero,
        stats,
        tables,
        name: hero.name,
        formationTemplateId,
        ...(wp10BonusesByHeroId?.get(heroRow.id)?.heroicWill ? { fatalGuardOnce: true } : {}),
        ...(applyMigratedOverride
          ? {
              normalSkillOverride: mainHeroSkills!.normalSkill!,
              ultimateSkillOverride: mainHeroSkills!.ultimateSkill ?? null,
            }
          : {}),
      }),
    );
  }

  units.sort((a, b) => a.slot - b.slot);
  return { units, roster, heroRows: [...heroRows], buildings: [...buildings], formationRow, formationTemplateId };
}

/** 事务内加载玩家战斗所需数据（调用前应先 settle 完成升级/事件结算）。 */
export async function loadPlayerBattleContext(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  techSpirit: TechSpiritState,
  options: { fairyId?: string | null; formationRowOverride?: PlayerFormationRow | null } = {},
): Promise<PlayerBattleContext> {
  // PostgreSQL 事务复用同一条底层 pg.Client 连接，按顺序执行查询可避免 pg 驱动并发排队告警与错误互相污染。
  const player = await repos.players.findById(playerId);
  const buildings = await repos.buildings.listByPlayer(playerId);
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const formationRow = await repos.formations.findByPlayerId(playerId);
  const mainHeroTalentBonuses = await loadMainHeroTalentBonuses(repos, playerId);
  const spiritRow = await repos.spiritStates.findByPlayerId(playerId);
  const parity = await loadSpiritsParity(tables.dir);
  const wp8ModifierSummary = await loadWp8ModifierSummary(repos, tables, playerId);
  const wp9Modifiers = await loadWp9ModifierSet(repos, tables, playerId);
  // ref: data/tables/seed/buildings.json bld_forge effects EQUIP_ENHANCE_PCT（铁匠铺强化收益进入战前属性）
  const wp10BonusesByHeroId = await loadWp10HeroBonusesMap(repos, tables.dir, playerId, {
    equipEnhancePct: summarizeBuildingEffects(tables, buildings).equipEnhancePct,
  });
  const godListBonuses = await loadWp14aGodListBonuses(repos, tables, playerId);
  const mainHeroProgressionConfig = await loadMainHeroProgressionConfig(tables.dir);
  const effectiveFormation = options.formationRowOverride !== undefined ? options.formationRowOverride : formationRow;
  const mainHeroSelection = player
    ? { formId: player.mainHeroFormId, activeSkillId: player.mainHeroActiveSkillId }
    : undefined;
  // 全队词条加成：与主城结算共用 buildTeamAttributeBonuses，战斗单位属性与面板一致
  const teamAttributeBonuses = await loadTeamAttributeBonuses(repos, tables.dir, playerId, {
    spiritsParity: parity,
    spiritRow,
    tables,
  });
  const context = buildPlayerBattleContext(
    tables,
    buildings,
    techSpirit,
    heroRows,
    effectiveFormation,
    options.fairyId ?? null,
    mainHeroSelection,
    mainHeroTalentBonuses,
    wp8ModifierSummary,
    wp9Modifiers,
    wp10BonusesByHeroId,
    godListBonuses,
    teamAttributeBonuses,
    mainHeroProgressionConfig.activeSkillCombat,
  );
  const spiritBeast = spiritRow ? buildPlayerSpiritBeastSnapshot(parity, spiritRow) : undefined;
  const coreEffects = await loadPlayerFormationCoreEffects(repos, playerId, tables.dir);
  const mergedContext = coreEffects
    ? {
        ...context,
        units: context.units.map((u) => applyFormationCoreEffectsToUnit(u, coreEffects)),
      }
    : context;
  return spiritBeast ? { ...mergedContext, spiritBeast } : mergedContext;
}
