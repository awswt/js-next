import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BATTLE_FIELD_BEHAVIORS,
  BATTLE_FIELD_TYPES,
  BATTLE_PARITY_EXPECTED_COUNTS,
  BATTLE_PARITY_TABLE_NAMES,
  BATTLE_VALUE_CATEGORY_KEYS,
  BattleParityDataSchema,
  KEY_PASSIVE_CATEGORIES,
  calculateArmyStarState,
  calculateStarTechState,
  classifyPassiveEffect,
  computeBattlePowerBreakdown,
  createBattleParityIndex,
  getArmyTemplateProfile,
  getBattleFieldProfile,
  getBattleValueReferenceRow,
  getExpRequirement,
  getSpecialitySnapshot,
  isValidArmySchoolAndSize,
  normalizeArmyTemplateSchoolId,
  normalizeBattleValueCategoryName,
  parsePassiveEffectType,
  parseSpecialityEffects,
  resolveSpecialityRow,
  type BattleParityData,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_PATH = resolve(here, '../../../../data/tables/seed/battle-parity.json');
const raw: unknown = JSON.parse(readFileSync(DATA_PATH, 'utf8'));
const data: BattleParityData = BattleParityDataSchema.parse(raw);
const index = createBattleParityIndex(data);

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

describe('WP0 battle-parity.json：Schema / 行数 / 唯一性 / 缺键记账', () => {
  it('30 张表全量通过 Zod 校验，meta 行数与真实数组一致', () => {
    expect(data.schemaVersion).toBe('1.0.0');
    expect(data.meta.wp).toBe('WP0');
    expect(data.meta.tableCount).toBe(30);
    expect(BATTLE_PARITY_TABLE_NAMES).toHaveLength(30);
    expect(Object.keys(data.tables)).toHaveLength(30);
    expect(data.meta.rowCount).toBe(23079);
    expect(data.meta.tableCounts).toEqual(BATTLE_PARITY_EXPECTED_COUNTS);
    expect(data.meta.payloadSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.meta.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(data.meta.missingTables).toEqual([]);
    for (const name of BATTLE_PARITY_TABLE_NAMES) {
      expect(data.tables[name].length, name).toBe(BATTLE_PARITY_EXPECTED_COUNTS[name]);
      expect(index.tableCounts[name], name).toBe(data.tables[name].length);
    }
  });

  it('每张表无重复行；有 id 的表无重复 id，其他主键（level/cooldown/armyid）唯一', () => {
    for (const name of BATTLE_PARITY_TABLE_NAMES) {
      const rows = data.tables[name] as Array<Record<string, unknown>>;
      const rowKeys = rows.map((row) => canonical(row));
      expect(new Set(rowKeys).size, `${name} 存在重复行`).toBe(rows.length);

      const ids = rows
        .map((row) => row.id)
        .filter((id): id is number => typeof id === 'number');
      expect(new Set(ids).size, `${name} 存在重复 id`).toBe(ids.length);
    }
    const uniqueField = (name: (typeof BATTLE_PARITY_TABLE_NAMES)[number], field: string) => {
      const values = (data.tables[name] as Array<Record<string, unknown>>).map((row) => row[field]);
      expect(new Set(values).size, `${name}.${field} 不唯一`).toBe(values.length);
    };
    uniqueField('cooldowns', 'idcooldown');
    uniqueField('exp_require_characters', 'level');
    uniqueField('exp_requires', 'level');
    uniqueField('army_star_starts', 'armyid');
    uniqueField('battle_value_categorys', 'name');
    uniqueField('battle_fields', 'type');
    uniqueField('passive_effect_types', 'name');
  });

  it('源行真实缺键不补造，并在 meta 中逐字段记账', () => {
    expect(data.meta.missingFieldCounts.army_categorys?.id).toBe(1);
    expect(data.meta.missingFieldCounts.skill_animations?.id).toBe(1);
    expect(data.meta.missingFieldCounts.skill_sounds?.id).toBe(1);
    expect(data.meta.missingFieldCounts.exp_requires?.exp).toBe(1);
    expect(data.meta.missingFieldCounts.battle_fields?.field).toBe(1);
    expect(data.meta.missingFieldCounts.battle_value_ranks).toBeUndefined();

    const categoryWithoutId = data.tables.army_categorys.find((row) => row.id === undefined);
    expect(categoryWithoutId).toMatchObject({ name: 'normal', desc: '普通' });
    expect(Object.prototype.hasOwnProperty.call(categoryWithoutId, 'id')).toBe(false);
    const createField = data.tables.battle_fields.find((row) => row.type === 'create');
    expect(createField).toBeDefined();
    expect(createField?.field).toBeUndefined();
    expect(data.meta.rowsWithMissingFields.army_categorys).toBeGreaterThan(0);
  });
});

describe('WP0 查询索引：兵种 / 克制 / 战斗场 / 被动', () => {
  it('10 兵种系 / 16 阵位尺寸 / 551 部队模板引用完整', () => {
    expect(data.tables.army_schools).toHaveLength(10);
    expect(new Set(data.tables.army_schools.map((row) => row.name))).toEqual(
      new Set(['刀兵系', '骑兵系', '枪兵系', '弓兵系', '机械系', '妖魔系', '仙法系', '神兽系', '辅助系', '英雄系']),
    );
    expect(data.tables.army_sizes).toHaveLength(16);
    expect(data.tables.army_sizes.find((row) => row.id === 16)).toMatchObject({ x: 8, y: 8 });
    expect(index.armyTemplatesById.size).toBe(551);
    expect(index.armysById.size).toBe(11730);

    for (const size of data.tables.army_sizes) {
      expect(size.x).toBeGreaterThanOrEqual(2);
      expect(size.x).toBeLessThanOrEqual(8);
      expect(size.y).toBeGreaterThanOrEqual(2);
      expect(size.y).toBeLessThanOrEqual(8);
      expect(size.x % 2).toBe(0);
      expect(size.y % 2).toBe(0);
    }
    const normalizedSchoolIds = new Set<number>();
    const unresolved: number[] = [];
    let validTemplates = 0;
    for (const template of data.tables.army_templates) {
      if (template.army_school === undefined || template.idarmy_size === undefined) continue;
      const normalizedSchool = normalizeArmyTemplateSchoolId(template.army_school);
      if (normalizedSchool !== null) normalizedSchoolIds.add(normalizedSchool);
      if (isValidArmySchoolAndSize(index, template.army_school, template.idarmy_size)) {
        validTemplates += 1;
      } else {
        unresolved.push(template.id);
      }
    }
    expect(normalizedSchoolIds).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(validTemplates).toBe(546);
    expect(unresolved).toEqual([2098]); // 原表 16340 哨兵行；另有 4 行真实缺 school/size
    expect(
      data.tables.army_templates
        .filter((template) => template.army_school === undefined && template.idarmy_size === undefined)
        .map((template) => template.id),
    ).toEqual([3007, 3008, 3009, 3010]);
    const profile = getArmyTemplateProfile(index, 1);
    expect(normalizeArmyTemplateSchoolId(2)).toBe(1);
    expect(profile?.school).toMatchObject({ id: 1, name: '刀兵系' });
    expect(profile?.size).toMatchObject({ id: 2, x: 2, y: 4 });
    expect(profile?.counter).toMatchObject({
      skillId: 1,
      skillType: 1,
      backSkillId: 1,
      backSkillType: 1,
    });
  });

  it('24 类 battle_fields 全覆盖，arena/duel/siege/nation/guild/patrol 使用不同钩子/参数', () => {
    expect(new Set(data.tables.battle_fields.map((row) => row.type))).toEqual(
      new Set(BATTLE_FIELD_TYPES),
    );
    expect(new Set(Object.keys(BATTLE_FIELD_BEHAVIORS))).toEqual(new Set(BATTLE_FIELD_TYPES));
    const names = [
      'arena',
      'duel',
      'siege',
      'nation_war',
      'guild_war',
      'patrol_area',
    ] as const;
    const signatures = names.map((name) => {
      const profile = getBattleFieldProfile(index, name);
      expect(profile, name).not.toBeNull();
      expect(index.battleFieldsByType.get(name), name).toBeDefined();
      return canonical({
        pre: profile!.preBattleHooks,
        in: profile!.inBattleHooks,
        tie: profile!.tieBreaker,
        params: profile!.acceptedParams,
      });
    });
    expect(new Set(signatures).size).toBe(names.length);
    expect(getBattleFieldProfile(index, 'siege')).toMatchObject({
      id: 1,
      fieldMask: 4,
      acceptedParams: ['wallHp', 'defenderDamageReduction'],
    });
    expect(getBattleFieldProfile(index, 'duel')?.tieBreaker).toBe('SEED');
    expect(getBattleFieldProfile(index, 'patrol_area')?.tieBreaker).toBe('PLAYER_ON_TIE');
  });

  it('84 项被动全部可解析，8 个关键类别都有真实行', () => {
    expect(data.tables.passive_effect_types).toHaveLength(84);
    expect(index.passiveEffectTypesById.size).toBe(84);
    const parsed = data.tables.passive_effect_types.map(parsePassiveEffectType);
    expect(parsed).toHaveLength(84);
    for (const item of parsed) {
      expect(item.category, item.name).toBe(classifyPassiveEffect(item.name));
      expect(item.conditionBits.length).toBeGreaterThan(0);
    }
    const categories = new Set(parsed.map((item) => item.category));
    for (const key of KEY_PASSIVE_CATEGORIES) {
      expect(categories.has(key), `缺少关键被动类别 ${key}`).toBe(true);
    }
  });

  it('specialitys.effect1..3 原样解析并映射关键真实行（追击/反击/复活/吸血/斩杀/护盾/控制/光环）', () => {
    let totalEffects = 0;
    for (const row of data.tables.specialitys) {
      const effects = parseSpecialityEffects(row);
      totalEffects += effects.length;
      for (const effect of effects) {
        expect([1, 2, 3]).toContain(effect.slot);
        expect(effect.kind.length).toBeGreaterThan(0);
      }
    }
    expect(totalEffects).toBeGreaterThan(1400);

    expect(resolveSpecialityRow(index, 2031)?.traits).toMatchObject({
      chaseCount: 1,
      chaseChance: 1,
    });
    expect(resolveSpecialityRow(index, 1009)?.traits.counterChance).toBeCloseTo(0.3, 8);
    expect(resolveSpecialityRow(index, 2016)?.traits.reviveFriendPct).toBeCloseTo(0.5, 8);
    expect(resolveSpecialityRow(index, 3000)?.traits.vampiricPct).toBeCloseTo(0.2, 8);
    expect(resolveSpecialityRow(index, 2048)?.traits.executionThreshold).toBeCloseTo(0.15, 8);
    expect(resolveSpecialityRow(index, 904)?.traits.immunities).toEqual(
      expect.arrayContaining(['SILENCE', 'STUN']),
    );
    expect(resolveSpecialityRow(index, 9511)?.traits.formationHpPct).toBeCloseTo(0.2, 8);

    const shieldSnapshot = getSpecialitySnapshot(index, 45);
    expect(shieldSnapshot?.startShields[0]).toMatchObject({
      amount: 20000,
      sourceSkillId: 19,
      buffTableId: 65,
      trigger: 'BATTLE_START',
    });
  });

  it('等级经验 / 冷却 / 动画等辅助索引覆盖完整', () => {
    expect(getExpRequirement(index, 1, 'character')).toBe(65);
    expect(getExpRequirement(index, 1, 'world')).toBeNull(); // exp_requires 第 1 行真实缺 exp
    expect(index.cooldownsById.size).toBe(6);
    expect(index.skillAnimations).toHaveLength(541);
    expect(index.skillAnimationsById.size).toBe(540); // 首行真实缺 id
    expect(index.skillSounds).toHaveLength(291);
    expect(index.skillSoundsById.size).toBe(290);
    expect(index.troopAnimationsById.size).toBe(222);
    expect(index.battleEffectsById.size).toBe(562);
    expect(index.battleBufferEffectsByBufferId.get(1)?.length).toBe(2);
  });
});

describe('WP0 星灵 / 主角星阶 / 战力构成纯函数', () => {
  it('star_techs 196 行逐条计算，require_practice 与 value 前置均生效', () => {
    const rows = data.tables.star_techs;
    expect(rows).toHaveLength(196);
    expect(rows.map((row) => row.value).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 196 }, (_, i) => i + 1),
    );
    const valueTwo = rows.find((row) => row.value === 2)!;
    const calc = calculateStarTechState(rows, {
      practice: 5,
      unlockedIds: rows.map((row) => row.id),
    });
    expect(calc.eligibleCount).toBe(4); // 仅 require_practice=5 的前 4 行
    expect(calc.numericTotals.spec_attack).toBe(50);
    expect(calc.numericTotals.spec_spell).toBe(50);
    expect(calc.grantedSkills).toHaveLength(1);
    expect(calc.grantedSkills[0]).toMatchObject({ sourceValue: 1, param: 2188 });

    const blocked = calculateStarTechState(rows, {
      practice: 5,
      unlockedIds: [valueTwo.id],
    });
    expect(blocked.eligibleCount).toBe(0);
    expect(blocked.rows.find((item) => item.row.value === 2)?.reason).toBe('PREREQUISITE');

    const full = calculateStarTechState(rows, {
      practice: 540,
      unlockedIds: rows.map((row) => row.id),
    });
    expect(full.eligibleCount).toBe(196);
    const expectedBonuses = rows.reduce(
      (sum, row) =>
        sum +
        (row.bonus1_type ? 1 : 0) +
        (row.bonus2_type ? 1 : 0) +
        (row.bonus3_type ? 1 : 0),
      0,
    );
    expect(full.bonuses).toHaveLength(expectedBonuses);
    const summedType = (type: string) =>
      rows.reduce((sum, row) => {
        let next = sum;
        if (row.bonus1_type === type) next += row.bonus1_param ?? 0;
        if (row.bonus2_type === type) next += row.bonus2_param ?? 0;
        if (row.bonus3_type === type) next += row.bonus3_param ?? 0;
        return next;
      }, 0);
    expect(full.numericTotals.spec_attack).toBe(summedType('spec_attack'));
    expect(full.numericTotals.spec_spell).toBe(summedType('spec_spell'));
    expect(full.numericTotals.spec_power).toBe(summedType('spec_power'));
    expect(full.numericTotals.spec_power).toBeGreaterThan(5);
  });

  it('army_stars 4 形态 × 190 阶原样计算，含 practice/reqlevel/divine_soul/isall', () => {
    expect(data.tables.army_star_starts).toHaveLength(4);
    expect(data.tables.army_stars).toHaveLength(760);
    for (const start of data.tables.army_star_starts) {
      const calc = calculateArmyStarState(data.tables.army_stars, data.tables.army_star_starts, {
        armyId: start.armyid,
        level: 190,
      });
      expect(calc.formRows).toHaveLength(190);
      expect(calc.activeRows).toHaveLength(190);
      expect(calc.maxLevel).toBe(190);
      expect(calc.effectiveLevel).toBe(190);
      expect(calc.divineSoulUnlocks.length).toBeGreaterThan(0);
      expect(calc.isAllRows.length).toBe(10);
      expect(calc.activeDivineSoulMax).toBe(14);
      const directAttack = calc.activeRows
        .filter((row) => row.type === 'spec_attack')
        .reduce((sum, row) => sum + row.param, 0);
      expect(calc.numericTotals.spec_attack).toBe(directAttack);
    }
    const firstTier = calculateArmyStarState(data.tables.army_stars, data.tables.army_star_starts, {
      armyId: 2002,
      level: 1,
    });
    expect(firstTier.activeRows).toHaveLength(1);
    expect(firstTier.currentPracticeCost).toBe(2000);
    expect(firstTier.nextRow?.value).toBe(2);
    const clamped = calculateArmyStarState(data.tables.army_stars, data.tables.army_star_starts, {
      armyId: 2002,
      level: -5,
    });
    expect(clamped.activeRows).toHaveLength(0);
  });

  it('battle_values 110 行 + 8 类 ranks 生成完整 8 类构成与 S/A/B/C 档位', () => {
    expect(data.tables.battle_values).toHaveLength(110);
    expect(data.tables.battle_value_categorys).toHaveLength(8);
    expect(data.tables.battle_value_ranks).toHaveLength(8);
    const categoryKeys = data.tables.battle_value_categorys
      .map((row) => normalizeBattleValueCategoryName(row.name))
      .sort();
    const rankKeys = data.tables.battle_value_ranks
      .map((row) => normalizeBattleValueCategoryName(row.desc))
      .sort();
    expect(categoryKeys).toEqual([...BATTLE_VALUE_CATEGORY_KEYS].sort());
    expect(rankKeys).toEqual([...BATTLE_VALUE_CATEGORY_KEYS].sort());

    const referenceRow = data.tables.battle_values.find((row) => row.id === 140)!;
    expect(referenceRow).toBeDefined();
    const exactValues = {
      startech: referenceRow.startech_value,
      equipment: referenceRow.equip_value,
      spirit: referenceRow.spirit_value,
      recruit: referenceRow.general_value,
      artifact: referenceRow.aritfact_value,
      amulet: referenceRow.amulet_value,
      divinestar: referenceRow.devinestar_value ?? 0,
      armystar: referenceRow.armystar_value ?? 0,
    };
    const exact = computeBattlePowerBreakdown(index, {
      battleValue: referenceRow.battle_value,
      tierId: 140,
      values: exactValues,
    });
    expect(exact.formulaVersion).toBe('wp0.battle-value.v1');
    expect(exact.reference.tierId).toBe(140);
    expect(exact.categories).toHaveLength(8);
    expect(exact.categories.map((item) => item.name)).toEqual([
      '星灵',
      '装备',
      '灵兽',
      '招募',
      '法宝',
      '护符',
      '神将',
      '主角星阶',
    ]);
    expect(exact.categories.every((item) => item.grade === 'S')).toBe(true);
    expect(exact.categories.reduce((sum, item) => sum + item.contribution, 0)).toBe(
      referenceRow.battle_value,
    );
    expect(exact.totalBattleValue).toBe(referenceRow.battle_value);

    const halfValues = Object.fromEntries(
      Object.entries(exactValues).map(([key, value]) => [key, value / 2]),
    ) as typeof exactValues;
    const half = computeBattlePowerBreakdown(index, {
      battleValue: referenceRow.battle_value,
      tierId: 140,
      values: halfValues,
    });
    expect(half.categories.every((item) => item.grade === 'B')).toBe(true);

    const empty = computeBattlePowerBreakdown(index, {
      battleValue: 10000,
      values: {},
    });
    expect(empty.reference.policy).toBe('floor-by-battle-value');
    expect(empty.categories.reduce((sum, item) => sum + item.contribution, 0)).toBe(10000);
    expect(empty.categories.every((item) => item.sharePct === 12.5)).toBe(true);
    const floorRef = getBattleValueReferenceRow(index, { battleValue: 10000 });
    expect(floorRef.battleValue).toBeLessThanOrEqual(10000);
    expect(floorRef.sourceRow.battle_value).toBe(floorRef.battleValue);
  });
});

