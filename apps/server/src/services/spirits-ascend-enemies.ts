import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { BattleUnitSnapshot } from '@js/shared';
import { normalizeArmyTemplateSchoolId } from '@js/shared';

interface ArmyRow {
  id: number; name?: string; idarmy_template: number; category: number;
  attack?: number; defence?: number; spell?: number; soldier?: number; soldier_add?: number;
  attack_add?: number; defence_add?: number; spell_add?: number;
  hit?: number; dodge?: number; crit?: number; crit_add?: number; dodge_add?: number; crit_resist?: number;
  fixeddamage_add?: number; fixedprotection_add?: number; activeskill?: number;
}
interface TemplateRow {
  id: number; name?: string; hitpoint?: number; damage_min?: number; damage_max?: number;
  spell_modify_grow?: number; magic_modify_grow?: number; army_school?: number; idarmy_size?: number;
}
interface TroopArmyRow { idcampaign: number; idtroop: number; location?: number; army_random?: boolean; army_categorys?: number | string; idarmy?: number; }
interface SkillRow { id: number; name?: string; damage_modify?: number; }
interface AscendEnemyData { campaigns: Array<{ id: number; idcampaign: number }>; troops: Array<{ idcampaign: number; idtroop: number }>; troopArmys: TroopArmyRow[]; armys: ArmyRow[]; templates: TemplateRow[]; skills: SkillRow[]; }

const cache = new Map<string, Promise<AscendEnemyData>>();
function load(dir: string): Promise<AscendEnemyData> {
  const file = path.resolve(dir, 'spirits-ascend-enemies.json');
  let pending = cache.get(file);
  if (!pending) {
    pending = readFile(file, 'utf8').then((raw) => JSON.parse(raw) as AscendEnemyData);
    cache.set(file, pending);
  }
  return pending;
}
function clamp01(value: number): number { return Math.max(0, Math.min(1, value)); }
function num(value: unknown): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0; }

/** 从原版升阶战役的最后军团组装敌人；随机槽位按槽位稳定选取同 category 的原版 army。 */
export async function buildSpiritAscendEnemyUnits(tablesDir: string, stage: number): Promise<BattleUnitSnapshot[]> {
  const data = await load(tablesDir);
  const campaign = data.campaigns.find((row) => row.id === stage);
  if (!campaign) throw new Error(`龙仙界关卡 ${stage} 缺少原版战役配置`);
  const troops = data.troops.filter((row) => row.idcampaign === campaign.idcampaign).sort((a, b) => a.idtroop - b.idtroop);
  const bossTroop = troops[troops.length - 1];
  if (!bossTroop) throw new Error(`龙仙界关卡 ${stage} 缺少原版军团配置`);
  const slots = data.troopArmys
    .filter((row) => row.idcampaign === campaign.idcampaign && row.idtroop === bossTroop.idtroop)
    .sort((a, b) => num(a.location) - num(b.location) || a.idcampaign - b.idcampaign);
  const armies = new Map(data.armys.map((row) => [row.id, row]));
  const templates = new Map(data.templates.map((row) => [row.id, row]));
  const skills = new Map(data.skills.map((row) => [row.id, row]));
  const byCategory = new Map<number, ArmyRow[]>();
  for (const row of data.armys) {
    const list = byCategory.get(row.category) ?? [];
    list.push(row); byCategory.set(row.category, list);
  }
  const units: BattleUnitSnapshot[] = [];
  for (const [slot, entry] of slots.entries()) {
    if (slot >= 9) break;
    const category = Number(entry.army_categorys ?? 0);
    const candidates = (byCategory.get(category) ?? []).sort((a, b) => a.id - b.id);
    const army = entry.idarmy != null ? armies.get(entry.idarmy) : candidates[Math.abs(stage * 31 + bossTroop.idtroop * 7 + slot) % candidates.length];
    if (!army) throw new Error(`龙仙界关卡 ${stage} 槽位 ${slot} 缺少原版兵种`);
    const template = templates.get(army.idarmy_template);
    if (!template) throw new Error(`龙仙界关卡 ${stage} 兵种 ${army.id} 缺少 army_template`);
    const level = 180 + stage * 2;
    const skill = skills.get(army.activeskill ?? 0);
    const physical = template.spell_modify_grow == null && template.magic_modify_grow == null;
    const averageDamage = (num(template.damage_min) + num(template.damage_max)) / 2 / 100;
    units.push({
      id: `spirit_ascend_${stage}_${bossTroop.idtroop}_${slot}_${army.id}`,
      side: 'ENEMY', slot,
      templateId: `army_${template.id}`,
      name: army.name || template.name || `龙仙界敌军${army.id}`,
      maxHp: Math.max(1, Math.round((num(template.hitpoint) || 40) * (level + 5))),
      atk: Math.max(1, (num(army.attack) + (num(army.attack_add) + num(army.spell_add)) * level / 100) / 100),
      def: Math.max(0, (num(army.defence) + num(army.defence_add) * level / 100) / 100),
      speed: 100,
      critRate: clamp01((num(army.crit) + num(army.crit_add)) / 100),
      critDamage: 1.5,
      dodgeRate: clamp01((num(army.dodge) + num(army.dodge_add)) / 100),
      hitRate: clamp01(num(army.hit) / 100),
      critResist: clamp01(num(army.crit_resist) / 100),
      dmgBonus: Math.max(0, num(army.fixeddamage_add) / 100),
      dmgReduction: clamp01(num(army.fixedprotection_add) / 100),
      initRage: 0,
      normalSkill: {
        id: `army_skill_${skill?.id ?? army.activeskill ?? template.id}`,
        name: skill?.name ?? template.name ?? '兵种攻击',
        type: 'NORMAL', range: 'SINGLE_FRONT', damageType: physical ? 'PHYSICAL' : 'MAGICAL',
        multiplier: Math.max(0.1, num(skill?.damage_modify) || averageDamage || 1),
        rageGainOnHit: 50, effects: [],
      },
      army: {
        templateId: template.id,
        schoolId: normalizeArmyTemplateSchoolId(num(template.army_school)) ?? undefined,
        id: army.id,
        sizeId: template.idarmy_size,
      },
    } as BattleUnitSnapshot);
  }
  return units;
}

