import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BattleInputSchema,
  DEFAULT_FORMATION_TEMPLATE_ID,
  FORMATION_TEMPLATE_IDS,
  FORMATION_TEMPLATES,
  FormationsParityFileSchema,
  applyFormationEffectsToStats,
  applyFormationToBattleUnit,
  computeCombatPower,
  computeFormationCombatPower,
  evaluateFormationUnlock,
  getFormationEffects,
  getFormationTemplate,
  normalizeFormationTemplateId,
  previewFormationPower,
  simulateBattle,
  type BattleInput,
  type BattleUnitSnapshot,
  type ComputedStats,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const PARITY_PATH = resolve(here, '../../../../data/tables/seed/formations-parity.json');

function loadParity() {
  return FormationsParityFileSchema.parse(JSON.parse(readFileSync(PARITY_PATH, 'utf8')));
}

const BASE_STATS: ComputedStats = {
  hp: 1000,
  atk: 100,
  def: 50,
  speed: 100,
  critRate: 0.05,
  critDamage: 1.5,
  blockRate: 0.05,
  dodgeRate: 0.05,
  dmgBonus: 0,
  dmgReduction: 0,
  initRage: 0,
};

function makeSkill(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    type: 'NORMAL' as const,
    range: 'SINGLE_FRONT' as const,
    damageType: 'PHYSICAL' as const,
    multiplier: 1,
    ...overrides,
  };
}

function makeUnit(
  id: string,
  side: 'PLAYER' | 'ENEMY',
  slot: number,
  overrides: Partial<BattleUnitSnapshot> = {},
): BattleUnitSnapshot {
  return {
    id,
    side,
    slot,
    name: id,
    maxHp: 100000,
    atk: 100,
    def: 0,
    speed: 10,
    critRate: 0,
    critDamage: 1.5,
    blockRate: 0,
    dodgeRate: 0,
    dmgBonus: 0,
    dmgReduction: 0,
    initRage: 0,
    normalSkill: makeSkill(`${id}_normal`),
    ...overrides,
  };
}

describe('WP4 阵型 parity 数据：formation_templates(8) + newbie_formations(16)', () => {
  it('提取产物通过 Zod 校验且行数与 meta.tableCounts 一致', () => {
    const parity = loadParity();
    expect(parity.meta.schemaVersion).toBe(1);
    expect(parity.meta.tableCounts).toEqual({ formation_templates: 8, newbie_formations: 16 });
    expect(parity.formationTemplates).toHaveLength(8);
    expect(parity.newbieFormations).toHaveLength(16);
    expect(parity.formationTemplates.map((row) => row.name)).toEqual([
      '天覆阵',
      '鸟翔阵',
      '地载阵',
      '蛇蟠阵',
      '风扬阵',
      '龙飞阵',
      '虎翼阵',
      '云垂阵',
    ]);
  });

  it('共享静态表逐字段对齐原表真实数据（id/name/speciality/addition/icon/location/desc）', () => {
    const parity = loadParity();
    for (const row of parity.formationTemplates) {
      const template = getFormationTemplate(String(row.id));
      expect(template, `template ${row.id}`).not.toBeNull();
      expect(template!.id).toBe(String(row.id));
      expect(template!.name).toBe(row.name);
      expect(template!.speciality).toBe(row.speciality);
      expect(template!.addition).toBe(row.addition);
      expect(template!.icon).toBe(row.icon);
      expect(template!.locations).toEqual([
        row.location1,
        row.location2,
        row.location3,
        row.location4,
        row.location5,
        row.location6,
        row.location7,
        row.location8,
      ]);
      expect(template!.desc).toBe(row.desc);
    }
    expect(FORMATION_TEMPLATES).toHaveLength(8);
    expect(FORMATION_TEMPLATES.map((t) => t.id)).toEqual([...FORMATION_TEMPLATE_IDS]);
  });

  it('newbie_formations 保留原表缺失 spot 语义（缺失≠0），只读预览不覆盖玩家预设', () => {
    const parity = loadParity();
    const byId = new Map(parity.newbieFormations.map((row) => [row.id, row]));
    expect([...byId.keys()].sort((a, b) => a - b)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);
    expect(byId.get(2)).toMatchObject({ id: 2, spot2: 208, spot3: 1 });
    expect(byId.get(2)?.spot1).toBeUndefined();
    expect(byId.get(4)).toMatchObject({ id: 4, spot1: 1, spot2: 208 });
    for (const row of parity.newbieFormations) {
      for (let index = 1; index <= 8; index += 1) {
        const spot = row[`spot${index}` as keyof typeof row];
        if (spot !== undefined) expect(spot).toBeGreaterThan(0);
      }
    }
  });
});

describe('WP4 8 阵静态效果与解锁规则', () => {
  it('每阵真实数值映射唯一战斗属性（addition 百分数 → 0..1 小数）', () => {
    const expected: Record<string, { key: string; value: number; text: string }> = {
      '1': { key: 'critRate', value: 0.15, text: '暴击 +15%' },
      '2': { key: 'hitRate', value: 0.2, text: '命中 +20%' },
      '3': { key: 'dmgReduction', value: 0.1, text: '免伤 +10%' },
      '4': { key: 'blockRate', value: 0.2, text: '抵挡 +20%' },
      '5': { key: 'dodgeRate', value: 0.12, text: '闪避 +12%' },
      '6': { key: 'dmgBonus', value: 0.1, text: '伤害 +10%' },
      '7': { key: 'critResist', value: 0.2, text: '免爆 +20%' },
      '8': { key: 'counterRate', value: 0.2, text: '先制/反击 +20%' },
    };
    for (const template of FORMATION_TEMPLATES) {
      const effect = expected[template.id]!;
      expect(template.modifierKey).toBe(effect.key);
      expect(template.modifierValue).toBe(effect.value);
      expect(template.effectText).toBe(effect.text);
      const effects = getFormationEffects(template.id);
      expect(effects[template.modifierKey]).toBe(effect.value);
      // 只有一项主效果非零（云垂阵额外带 initiative +20%）
      const nonZero = Object.entries(effects).filter(([, value]) => value !== 0);
      expect(nonZero).toHaveLength(template.id === '8' ? 2 : 1);
      if (template.id === '8') expect(effects.initiative).toBe(0.2);
    }
    expect(getFormationEffects(null)).toEqual({
      critRate: 0,
      hitRate: 0,
      dmgReduction: 0,
      blockRate: 0,
      dodgeRate: 0,
      dmgBonus: 0,
      critResist: 0,
      counterRate: 0,
      initiative: 0,
    });
    expect(getFormationEffects('999').critRate).toBe(0);
  });

  it('属性/战斗单位注入按上限截断且不修改入参', () => {
    const original = { ...BASE_STATS };
    const crit = applyFormationEffectsToStats({ ...BASE_STATS, critRate: 0.95 }, '1');
    expect(crit.critRate).toBe(1);
    expect(BASE_STATS.critRate).toBe(0.05);

    const unit = makeUnit('p1', 'PLAYER', 0, { critRate: 0.9, dodgeRate: 0.95 });
    const withCrit = applyFormationToBattleUnit(unit, '1');
    expect(withCrit.critRate).toBe(1);
    expect(withCrit.hitRate).toBeUndefined();
    expect(unit.critRate).toBe(0.9);

    const hit = applyFormationToBattleUnit(unit, '2');
    expect(hit.hitRate).toBe(0.2);
    const cloud = applyFormationToBattleUnit(unit, '8');
    expect(cloud.counterRate).toBe(0.2);
    const tiger = applyFormationToBattleUnit(unit, '7');
    expect(tiger.critResist).toBe(0.2);
    // 无阵型/未知阵型返回原对象，保证默认战斗不变
    expect(applyFormationToBattleUnit(unit, null)).toBe(unit);
    expect(applyFormationToBattleUnit(unit, 'not-a-formation')).toBe(unit);
  });

  it('解锁规则：1 级默认天覆阵，其余按等级投影依次解锁（边界准确）', () => {
    expect(DEFAULT_FORMATION_TEMPLATE_ID).toBe('1');
    const levels: Record<string, number> = { '1': 1, '2': 8, '3': 16, '4': 24, '5': 32, '6': 40, '7': 48, '8': 56 };
    for (const [id, required] of Object.entries(levels)) {
      if (required > 1) {
        expect(evaluateFormationUnlock(id, required - 1).unlocked, `${id} below`).toBe(false);
      }
      expect(evaluateFormationUnlock(id, required).unlocked, `${id} at`).toBe(true);
      expect(evaluateFormationUnlock(id, required + 5).unlocked, `${id} above`).toBe(true);
      expect(evaluateFormationUnlock(id, 1).reason).toBe(required === 1 ? 'OK' : 'LEVEL_LOCKED');
    }
    expect(evaluateFormationUnlock('99', 999)).toMatchObject({
      valid: false,
      unlocked: false,
      requiredLevel: null,
      reason: 'UNKNOWN_TEMPLATE',
    });
    expect(normalizeFormationTemplateId('6')).toBe('6');
    expect(normalizeFormationTemplateId('bad')).toBe('1');
    expect(normalizeFormationTemplateId(undefined)).toBe('1');
  });

  it('战力/属性预览纯函数：按阵型重算战力且无阵型回退基线', () => {
    const units = [{ ...BASE_STATS }, { ...BASE_STATS, critRate: 0.3 }];
    const base = computeCombatPower(units);
    expect(computeFormationCombatPower(units, null)).toBe(base);
    expect(computeFormationCombatPower(units, '1')).toBeGreaterThan(base);
    expect(computeFormationCombatPower(units, '6')).toBeGreaterThan(base);
    const preview = previewFormationPower(units, '1');
    expect(preview).not.toBeNull();
    expect(preview!.basePower).toBe(base);
    expect(preview!.delta).toBe(preview!.power - base);
    expect(preview!.effectText).toBe('暴击 +15%');
    expect(previewFormationPower(units, 'bad')).toBeNull();
  });
});

describe('WP4 战斗引擎接入：可选阵型、默认零影响、确定性', () => {
  function battleInput(overrides: Partial<BattleInput> = {}): BattleInput {
    return {
      mode: 'PVE',
      seed: 20261222,
      maxRounds: 3,
      units: [
        makeUnit('p1', 'PLAYER', 0, { atk: 200 }),
        makeUnit('e1', 'ENEMY', 0, { atk: 50, maxHp: 50000 }),
      ],
      ...overrides,
    };
  }

  it('BattleInputSchema 校验可选 formationId / formations，并拒绝重复阵营', () => {
    expect(BattleInputSchema.safeParse(battleInput({ formationId: '1' })).success).toBe(true);
    expect(BattleInputSchema.safeParse(battleInput({ formations: [{ side: 'ENEMY', templateId: '8' }] })).success).toBe(true);
    expect(BattleInputSchema.safeParse(battleInput({ formationId: '9' })).success).toBe(false);
    expect(
      BattleInputSchema.safeParse(
        battleInput({
          formations: [
            { side: 'PLAYER', templateId: '1' },
            { side: 'PLAYER', templateId: '2' },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      BattleInputSchema.safeParse(
        battleInput({ formationId: '1', formations: [{ side: 'PLAYER', templateId: '2' }] }),
      ).success,
    ).toBe(false);
  });

  it('同输入 + 同 seed + 同阵型 → 战报字节级一致；无阵型原样不受影响', () => {
    const plain = battleInput();
    const a = simulateBattle(plain);
    const b = simulateBattle(plain);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.setupEvents).toEqual([]);

    const formed = battleInput({ formationId: '6' });
    const c = simulateBattle(formed);
    const d = simulateBattle(formed);
    expect(JSON.stringify(c)).toBe(JSON.stringify(d));
    // 龙飞阵 +10% 伤害：同 seed 下总伤害严格更高，且未引入额外 RNG 调用
    expect(c.summary.playerTotalDamage).toBeGreaterThan(a.summary.playerTotalDamage);
  });

  it('龙飞阵伤害 +10%、天覆阵暴击 +15%、云垂阵先制 +20% 在战斗结算中真实生效', () => {
    const baseInput = battleInput({ seed: 7, maxRounds: 1 });
    const base = simulateBattle(baseInput);
    const dragon = simulateBattle({ ...baseInput, formationId: '6' });
    expect(dragon.summary.playerTotalDamage).toBeGreaterThan(base.summary.playerTotalDamage);

    // 总速度：ENEMY 通过云垂阵先制获得 +20% → 同速 PVE 改为敌方先手
    const equalSpeedUnits = [
      makeUnit('p1', 'PLAYER', 0, { speed: 100, atk: 10 }),
      makeUnit('e1', 'ENEMY', 0, { speed: 100, atk: 10 }),
    ];
    expect(simulateBattle({ mode: 'PVE', seed: 1, maxRounds: 1, units: equalSpeedUnits }).firstMover).toBe('PLAYER');
    expect(
      simulateBattle({
        mode: 'PVE',
        seed: 1,
        maxRounds: 1,
        units: equalSpeedUnits,
        formations: [{ side: 'ENEMY', templateId: '8' }],
      }).firstMover,
    ).toBe('ENEMY');
  });

  it('命中/免爆/反击字段改变对应概率，但缺省 0 时随机序列完全不变', () => {
    // 命中 +20%：目标闪避率 1 时，无命中必闪避；有命中时存在命中可能的 seed
    const dodgeUnits = [
      makeUnit('p1', 'PLAYER', 0, { atk: 50 }),
      makeUnit('e1', 'ENEMY', 0, { dodgeRate: 1, atk: 1, maxHp: 100000 }),
    ];
    let hitSomeSeed = false;
    for (let seed = 1; seed <= 64; seed += 1) {
      const plain = simulateBattle({ mode: 'PVE', seed, maxRounds: 1, units: dodgeUnits });
      expect(plain.summary.playerTotalDamage).toBe(0);
      const aimed = simulateBattle({ mode: 'PVE', seed, maxRounds: 1, units: dodgeUnits, formationId: '2' });
      if (aimed.summary.playerTotalDamage > 0) hitSomeSeed = true;
    }
    expect(hitSomeSeed).toBe(true);

    // 免爆 +20%：攻击方 critRate=1 时无免爆必暴击；虎翼阵下存在未暴击的 seed
    const critUnits = [
      makeUnit('p1', 'PLAYER', 0, { atk: 100, critRate: 1 }),
      makeUnit('e1', 'ENEMY', 0, { atk: 1, maxHp: 100000 }),
    ];
    let resistedSomeSeed = false;
    for (let seed = 1; seed <= 64; seed += 1) {
      const plain = simulateBattle({ mode: 'PVE', seed, maxRounds: 1, units: critUnits });
      const plainDamage = plain.rounds[0]!.actions[0]!.events.find((event) => event.kind === 'DAMAGE');
      expect(plainDamage?.kind === 'DAMAGE' && plainDamage.critical).toBe(true);
      const resisted = simulateBattle({
        mode: 'PVE',
        seed,
        maxRounds: 1,
        units: critUnits,
        formations: [{ side: 'ENEMY', templateId: '7' }],
      });
      const resistedDamage = resisted.rounds[0]!.actions[0]!.events.find((event) => event.kind === 'DAMAGE');
      if (resistedDamage?.kind === 'DAMAGE' && !resistedDamage.critical) resistedSomeSeed = true;
    }
    expect(resistedSomeSeed).toBe(true);

    // 反击 +20%：受击存活后可能在同一行动帧内反击（sourceId=受击方）
    const counterUnits = [
      makeUnit('p1', 'PLAYER', 0, { atk: 20, maxHp: 100000 }),
      makeUnit('e1', 'ENEMY', 0, { atk: 20, maxHp: 100000 }),
    ];
    let countered = false;
    for (let seed = 1; seed <= 64; seed += 1) {
      const plain = simulateBattle({ mode: 'PVE', seed, maxRounds: 1, units: counterUnits });
      for (const action of plain.rounds[0]!.actions) {
        expect(action.events.some((event) => event.kind === 'DAMAGE' && event.sourceId === 'e1' && action.actorId === 'p1')).toBe(false);
      }
      const cloud = simulateBattle({
        mode: 'PVE',
        seed,
        maxRounds: 1,
        units: counterUnits,
        formations: [{ side: 'ENEMY', templateId: '8' }],
      });
      const playerAction = cloud.rounds[0]!.actions.find((action) => action.actorId === 'p1');
      if (playerAction?.events.some((event) => event.kind === 'DAMAGE' && event.sourceId === 'e1')) countered = true;
    }
    expect(countered).toBe(true);
  });
});
