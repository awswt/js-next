/**
 * 配置表 → 战斗单位快照。战斗引擎只接收纯数据快照，不接触数据库/配置加载器。
 */
import {
  applyFormationToBattleUnit,
  computeHeroStats,
  resolveFormationGridCoord,
  type BattleSide,
  type BattleSkill,
  type BattleUnitSnapshot,
  type ComputedStats,
  type HeroTableRow,
  type SkillTableRow,
  type StageEnemy,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';

export function toBattleSkill(skill: SkillTableRow): BattleSkill {
  return {
    id: skill.id,
    name: skill.name,
    type: skill.type,
    range: skill.range,
    damageType: skill.damageType,
    multiplier: skill.multiplier,
    ...(skill.maxTargets !== undefined ? { maxTargets: skill.maxTargets } : {}),
    rageCost: skill.rageCost,
    rageGainOnHit: skill.rageGainOnHit,
    effects: skill.effects.map((effect) => ({ ...effect })),
    description: skill.description,
  };
}

export interface CreateBattleUnitInput {
  id: string;
  side: BattleSide;
  slot: number;
  hero: HeroTableRow;
  stats: ComputedStats;
  tables: LoadedTables;
  name?: string;
  /** Phase 9 WP7: 主角流派/形态注入的普攻与唯一主动战技覆盖。 */
  normalSkillOverride?: BattleSkill;
  /** `null` 表示显式禁用终极技，不能回退到英雄表里的通用技能。 */
  ultimateSkillOverride?: BattleSkill | null;
  /** Phase 9.5 WP4：我方阵型模板 ID（1..8）；缺省不施加阵型效果。 */
  formationTemplateId?: string;
  /** WP10「英雄意志」套装：每场首次致命伤害保留 1 HP。 */
  fatalGuardOnce?: boolean;
}

export function createBattleUnitSnapshot(input: CreateBattleUnitInput): BattleUnitSnapshot {
  const { hero, stats, tables } = input;
  const skills = hero.skillIds
    .map((skillId) => tables.skillsById.get(skillId))
    .filter((skill): skill is SkillTableRow => skill !== undefined);
  const normal = skills.find((skill) => skill.type === 'NORMAL') ?? skills[0];
  if (!normal && !input.normalSkillOverride) throw new Error(`武将 ${hero.id} 未配置可用技能`);
  const ultimate = skills.find((skill) => skill.type === 'ULTIMATE');
  const passives = skills.filter((skill) => skill.type === 'PASSIVE');

  const resolvedNormal = input.normalSkillOverride ?? toBattleSkill(normal!);
  const resolvedUltimate =
    input.ultimateSkillOverride === null
      ? undefined
      : (input.ultimateSkillOverride ?? (ultimate ? toBattleSkill(ultimate) : undefined));

  const snapshot: BattleUnitSnapshot = {
    id: input.id,
    side: input.side,
    slot: input.slot,
    attackKind:
      hero.heroClass === 'ARCHER' || hero.heroClass === 'STRATEGIST' || hero.heroClass === 'SUPPORT'
        ? 'RANGED'
        : 'MELEE',
    ...(input.formationTemplateId
      ? (() => {
          const grid = resolveFormationGridCoord(input.formationTemplateId, input.slot);
          return { gridRow: grid.row, gridCol: grid.col };
        })()
      : {}),
    templateId: hero.id,
    name: input.name ?? hero.name,
    maxHp: stats.hp,
    atk: stats.atk,
    def: stats.def,
    speed: stats.speed,
    critRate: stats.critRate,
    critDamage: stats.critDamage,
    blockRate: stats.blockRate,
    dodgeRate: stats.dodgeRate,
    dmgBonus: stats.dmgBonus,
    dmgReduction: stats.dmgReduction,
    initRage: stats.initRage,
    normalSkill: resolvedNormal,
    ...(resolvedUltimate ? { ultimateSkill: resolvedUltimate } : {}),
    ...(passives.length > 0 ? { passiveSkills: passives.map(toBattleSkill) } : {}),
    ...(input.fatalGuardOnce ? { fatalGuardOnce: true } : {}),
  };
  return input.formationTemplateId ? applyFormationToBattleUnit(snapshot, input.formationTemplateId) : snapshot;
}

export function buildEnemyUnits(enemies: readonly StageEnemy[], tables: LoadedTables): BattleUnitSnapshot[] {
  return enemies.map((enemy) => {
    const hero = tables.heroesById.get(enemy.heroId);
    if (!hero) throw new Error(`关卡敌方武将不存在: ${enemy.heroId}`);
    const stats = computeHeroStats({
      hero,
      level: Math.max(1, enemy.level),
      star: Math.max(1, enemy.star),
    });
    return createBattleUnitSnapshot({
      id: `enemy_${enemy.slot}_${enemy.heroId}`,
      side: 'ENEMY',
      slot: enemy.slot,
      hero,
      stats,
      tables,
    });
  });
}
