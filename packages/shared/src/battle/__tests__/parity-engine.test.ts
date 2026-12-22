import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BattleInputSchema,
  BattleParityDataSchema,
  BattleReportSchema,
  applyBuffLifecycle,
  buildActiveBuff,
  createBattleParityIndex,
  dispelBuffs,
  getSpecialitySnapshot,
  resolveTurnStartTicks,
  shouldTriggerBuff,
  simulateBattle,
  type BattleInput,
  type BattleReport,
  type BattleSide,
  type BattleSkill,
  type BattleSpecialitySnapshot,
  type BattleUnitSnapshot,
  type BattleUnitState,
  type BuffType,
  type SkillEffect,
} from '../../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_PATH = resolve(here, '../../../../../data/tables/seed/battle-parity.json');
const data = BattleParityDataSchema.parse(JSON.parse(readFileSync(DATA_PATH, 'utf8')));
const index = createBattleParityIndex(data);

function makeSkill(id: string, overrides: Partial<BattleSkill> = {}): BattleSkill {
  return {
    id,
    name: id,
    type: 'NORMAL',
    range: 'SINGLE_FRONT',
    damageType: 'PHYSICAL',
    multiplier: 1,
    rageGainOnHit: 0,
    ...overrides,
  };
}

function noopSkill(id: string): BattleSkill {
  return makeSkill(id, {
    range: 'SINGLE_FRONT',
    damageType: 'NONE',
    multiplier: 0,
    rageGainOnHit: 0,
  });
}

function specialities(ids: readonly number[]): BattleSpecialitySnapshot[] {
  return ids.map((id) => {
    const snapshot = getSpecialitySnapshot(index, id);
    if (!snapshot) throw new Error(`missing speciality ${id}`);
    return snapshot;
  });
}

function makeUnit(
  id: string,
  side: BattleSide,
  slot: number,
  overrides: Partial<BattleUnitSnapshot> = {},
): BattleUnitSnapshot {
  return {
    id,
    side,
    slot,
    name: id,
    maxHp: 1000,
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
    normalSkill: noopSkill(`${id}_normal`),
    ...overrides,
  };
}

function run(input: BattleInput): BattleReport {
  return simulateBattle(BattleInputSchema.parse(input));
}

function finalUnit(report: BattleReport, id: string) {
  const unit = report.finalUnits.find((item) => item.id === id);
  if (!unit) throw new Error(`missing final unit ${id}`);
  return unit;
}

function actionOf(report: BattleReport, actorId: string) {
  for (const round of report.rounds) {
    const action = round.actions.find((item) => item.actorId === actorId);
    if (action) return action;
  }
  throw new Error(`missing action ${actorId}`);
}

const HIT: SkillEffect = {
  buffType: 'STUN',
  target: 'ENEMY',
  value: 0,
  duration: 1,
  chance: 1,
};

describe('WP0 原版战斗内核扩展：数据驱动、确定性与兼容性', () => {
  it('缺省扩展输入不改变旧报告结构（无 battleField/扩展字段）且可重复', () => {
    const input: BattleInput = {
      mode: 'PVE',
      seed: 99,
      maxRounds: 3,
      units: [
        makeUnit('p', 'PLAYER', 0, { normalSkill: makeSkill('p_attack') }),
        makeUnit('e', 'ENEMY', 0, { maxHp: 500, normalSkill: makeSkill('e_attack') }),
      ],
    };
    const first = run(input);
    const second = run(input);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(Object.prototype.hasOwnProperty.call(first, 'battleField')).toBe(false);
    expect(BattleReportSchema.parse(first)).toEqual(first);
  });

  it('2 特技 + 2 种 Buff（含叠层）+ 1 次追击：同 seed 字节一致且回放细节可复现', () => {
    const input: BattleInput = {
      mode: 'PVE',
      seed: 20261222,
      maxRounds: 5,
      units: [
        makeUnit('p_finisher', 'PLAYER', 0, {
          maxHp: 2000,
          atk: 1000,
          speed: 10,
          normalSkill: makeSkill('p_finisher_normal'),
          specialities: specialities([2031, 3000]),
          initialBuffs: [
            {
              buffType: 'ATK_UP',
              value: 0.1,
              remainingTurns: 3,
              sourceId: 'p_finisher',
              shieldAmount: 0,
              tickAmount: 0,
              id: 'stack_test',
              stacks: 1,
              maxStacks: 3,
              dispellable: true,
            },
            {
              buffType: 'ATK_UP',
              value: 0.1,
              remainingTurns: 3,
              sourceId: 'p_finisher',
              shieldAmount: 0,
              tickAmount: 0,
              id: 'stack_test',
              stacks: 1,
              maxStacks: 3,
              dispellable: true,
            },
            {
              buffType: 'SHIELD',
              value: 0,
              remainingTurns: 2,
              sourceId: 'p_finisher',
              shieldAmount: 100,
              tickAmount: 0,
              id: 'guard_test',
              dispellable: true,
            },
          ],
        }),
        makeUnit('e0', 'ENEMY', 0, { maxHp: 100, atk: 0, speed: 1 }),
        makeUnit('e1', 'ENEMY', 1, { maxHp: 100, atk: 0, speed: 1 }),
      ],
    };
    const parsed = BattleInputSchema.parse(input);
    expect(parsed.units[0]!.specialities).toHaveLength(2);
    const report = simulateBattle(parsed);
    const baseline = JSON.stringify(report);
    for (let runIndex = 0; runIndex < 5; runIndex += 1) {
      expect(JSON.stringify(simulateBattle(input))).toBe(baseline);
    }
    const action = report.rounds[0]!.actions.find((item) => item.actorId === 'p_finisher')!;
    const damages = action.events.filter((event) => event.kind === 'DAMAGE');
    expect(damages).toHaveLength(2);
    expect(action.targetIds).toEqual(['e0', 'e1']);
    expect(damages.every((event) => event.kind === 'DAMAGE' && event.killed)).toBe(true);
    const player = finalUnit(report, 'p_finisher');
    const atkUp = player.buffs.find((buff) => buff.buffType === 'ATK_UP');
    const shield = player.buffs.find((buff) => buff.buffType === 'SHIELD');
    expect(atkUp).toMatchObject({ id: 'stack_test', stacks: 2, maxStacks: 3, remainingTurns: 2 });
    expect(shield).toMatchObject({ id: 'guard_test', shieldAmount: 100, remainingTurns: 1 });
    expect(report.setupEvents.filter((event) => event.kind === 'BUFF_APPLIED')).toHaveLength(3);
  });
});

describe('WP0 原版战斗场钩子（battle_fields 24 类路由）', () => {
  it('duel/arena 同速按 seed，patrol PVE 玩家先手；旧 PVE 无字段仍玩家先手', () => {
    const baseUnits = [
      makeUnit('p', 'PLAYER', 0, { speed: 10 }),
      makeUnit('e', 'ENEMY', 0, { speed: 10 }),
    ];
    const noField = run({ mode: 'PVE', seed: 7, maxRounds: 1, units: baseUnits });
    expect(noField.firstMover).toBe('PLAYER');

    const duel = run({
      mode: 'PVE',
      seed: 7,
      maxRounds: 1,
      units: baseUnits,
      battleField: { type: 'duel', fieldMask: 3 },
    });
    expect(duel.firstMover).toBe('ENEMY');
    expect(duel.battleField).toMatchObject({
      type: 'duel',
      fieldMask: 3,
      applied: { tieBreaker: 'SEED' },
    });
    expect(duel.battleField?.preBattleHooks).toContain('seed_tiebreak');

    const arena = run({
      mode: 'PVE',
      seed: 7,
      maxRounds: 1,
      units: baseUnits,
      battleField: { type: 'arena', fieldMask: 12 },
    });
    expect(arena.firstMover).toBe('ENEMY');
    expect(arena.battleField?.inBattleHooks).toContain('arena_ranking_rule');

    const patrol = run({
      mode: 'PVE',
      seed: 7,
      maxRounds: 1,
      units: baseUnits,
      battleField: { type: 'patrol_area', fieldMask: 8 },
    });
    expect(patrol.firstMover).toBe('PLAYER');
    expect(patrol.battleField?.preBattleHooks).toContain('pve_player_tiebreak');
  });

  it('siege 城墙护盾/守军减伤实际吸收伤害，nation_war 援军怒气生效且报告记录钩子', () => {
    const siegeInput: BattleInput = {
      mode: 'PVE',
      seed: 11,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, {
          atk: 100,
          speed: 10,
          normalSkill: makeSkill('p_ram', { multiplier: 10 }),
        }),
        makeUnit('e', 'ENEMY', 0, { maxHp: 100, atk: 0, speed: 1 }),
      ],
    };
    const vanilla = run(siegeInput);
    expect(finalUnit(vanilla, 'e').alive).toBe(false);

    const siege = run({
      ...siegeInput,
      battleField: {
        type: 'siege',
        fieldMask: 4,
        params: { wallHp: 5000, defenderDamageReduction: 0.2 },
      },
    });
    const defender = finalUnit(siege, 'e');
    expect(defender.alive).toBe(true);
    expect(defender.hp).toBe(100);
    expect(defender.buffs.find((buff) => buff.id === 'battle_field_wall:siege')?.shieldAmount).toBeGreaterThan(
      3000,
    );
    expect(siege.battleField).toMatchObject({
      type: 'siege',
      fieldMask: 4,
      preBattleHooks: ['defender_wall'],
      inBattleHooks: ['wall_shield_absorb', 'defender_entrenchment'],
      applied: { wallHp: 5000, defenderDamageReduction: 0.2, tieBreaker: 'PLAYER_ON_TIE' },
    });

    const dispatch = run({
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, { speed: 10 }),
        makeUnit('e', 'ENEMY', 0, { speed: 10 }),
      ],
      battleField: { type: 'nation_war', fieldMask: 1, params: { reinforcementRage: 10 } },
    });
    expect(dispatch.battleField).toMatchObject({
      type: 'nation_war',
      preBattleHooks: expect.arrayContaining(['seed_tiebreak', 'reinforcement_slots']),
      applied: { reinforcementRage: 10, tieBreaker: 'SEED' },
    });
    expect(
      dispatch.setupEvents.filter(
        (event) => event.kind === 'RAGE_CHANGED' && event.reason === 'PASSIVE' && event.amount === 10,
      ),
    ).toHaveLength(2);

    const guild = run({
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, { speed: 10 }),
        makeUnit('e', 'ENEMY', 0, { speed: 10 }),
      ],
      battleField: { type: 'guild_war', fieldMask: 2, params: { reinforcementRage: 5 } },
    });
    expect(guild.battleField?.inBattleHooks).toContain('guild_objective');
    expect(() =>
      simulateBattle({
        ...siegeInput,
        battleField: { type: 'duel', params: { wallHp: 10 } },
      }),
    ).toThrow(RangeError);
  });
});

describe('WP0 原版被动/特技行为（真实 specialitys 行驱动）', () => {
  it('反击：受击存活后按 spec_counter 对攻击者反击', () => {
    const report = run({
      mode: 'PVE',
      seed: 5,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, {
          maxHp: 5000,
          atk: 100,
          speed: 10,
          normalSkill: makeSkill('p_hit'),
        }),
        makeUnit('e', 'ENEMY', 0, {
          maxHp: 5000,
          atk: 100,
          speed: 1,
          normalSkill: makeSkill('e_counter_hit'),
          specialities: specialities([1098]),
        }),
      ],
    });
    const action = actionOf(report, 'p');
    expect(
      action.events.some(
        (event) =>
          event.kind === 'DAMAGE' && event.sourceId === 'e' && event.targetId === 'p',
      ),
    ).toBe(true);
  });

  it('吸血：按造成伤害的原表比例回复自身（3000=20%）', () => {
    const report = run({
      mode: 'PVE',
      seed: 17,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, {
          maxHp: 5000,
          atk: 5000,
          speed: 1,
          normalSkill: makeSkill('p_drain'),
          specialities: specialities([3000]),
        }),
        makeUnit('e', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 500,
          speed: 10,
          normalSkill: makeSkill('e_hit'),
        }),
      ],
    });
    const action = actionOf(report, 'p');
    expect(
      action.events.some(
        (event) =>
          event.kind === 'HEAL' &&
          event.sourceId === 'p' &&
          event.targetId === 'p' &&
          event.amount === 200,
      ),
    ).toBe(true);
  });

  it('斩杀：目标低于 15% 兵力时直接阵亡（2048），无特技时保留残血', () => {
    const baseUnits = (withExecution: boolean) => [
      makeUnit('p', 'PLAYER', 0, {
        atk: 100,
        speed: 10,
        normalSkill: makeSkill('p_execute_hit', { multiplier: 9 }),
        ...(withExecution ? { specialities: specialities([2048]) } : {}),
      }),
      makeUnit('e', 'ENEMY', 0, { maxHp: 1000, atk: 0, speed: 1 }),
    ];
    const executed = run({ mode: 'PVE', seed: 3, maxRounds: 1, units: baseUnits(true) });
    expect(finalUnit(executed, 'e')).toMatchObject({ alive: false, hp: 0 });
    const damage = actionOf(executed, 'p').events.find((event) => event.kind === 'DAMAGE');
    expect(damage).toMatchObject({ kind: 'DAMAGE', killed: true, hpAfter: 0 });

    const plain = run({ mode: 'PVE', seed: 3, maxRounds: 1, units: baseUnits(false) });
    const survivor = finalUnit(plain, 'e');
    expect(survivor.alive).toBe(true);
    expect(survivor.hp).toBeGreaterThan(0);
    expect(survivor.hp / survivor.maxHp).toBeLessThan(0.15);
  });

  it('复活：部队阵亡时随机复活一名友军（2016=50% 兵力）', () => {
    const report = run({
      mode: 'PVE',
      seed: 21,
      maxRounds: 2,
      units: [
        makeUnit('p_weak', 'PLAYER', 0, { maxHp: 100, atk: 0, speed: 0 }),
        makeUnit('p_reviver', 'PLAYER', 1, {
          maxHp: 200,
          atk: 0,
          speed: 1,
          specialities: specialities([2016]),
        }),
        makeUnit('e_killer', 'ENEMY', 0, {
          maxHp: 5000,
          atk: 1000,
          speed: 10,
          normalSkill: makeSkill('e_killer_hit'),
        }),
      ],
    });
    expect(finalUnit(report, 'p_reviver').alive).toBe(false);
    expect(finalUnit(report, 'p_weak')).toMatchObject({ alive: true, hp: 50 });
    const killerActions = report.rounds
      .flatMap((round) => round.actions)
      .filter((action) => action.actorId === 'e_killer');
    expect(
      killerActions.some((action) =>
        action.events.some(
          (event) =>
            event.kind === 'HEAL' &&
            event.sourceId === 'p_reviver' &&
            event.targetId === 'p_weak' &&
            event.amount === 50,
        ),
      ),
    ).toBe(true);
  });

  it('致命守护：6004 受致死伤害保留 1 兵不倒（每场一次）', () => {
    const report = run({
      mode: 'PVE',
      seed: 4,
      maxRounds: 1,
      units: [
        makeUnit('p_guard', 'PLAYER', 0, {
          maxHp: 100,
          atk: 0,
          speed: 1,
          specialities: specialities([6004]),
        }),
        makeUnit('e_killer', 'ENEMY', 0, {
          atk: 1000,
          speed: 10,
          normalSkill: makeSkill('e_killer_guard_hit'),
        }),
      ],
    });
    expect(finalUnit(report, 'p_guard')).toMatchObject({ alive: true, hp: 1 });
    const hit = actionOf(report, 'e_killer').events.find((event) => event.kind === 'DAMAGE');
    expect(hit).toMatchObject({ kind: 'DAMAGE', killed: false, hpAfter: 1 });
  });

  it('登场护盾：speciality 45 经 linked skill 19/buff 65 真表解析出 20000 吸收盾', () => {
    const report = run({
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p_shield', 'PLAYER', 0, {
          speed: 0,
          specialities: specialities([45]),
        }),
        makeUnit('e_noop', 'ENEMY', 0, { speed: 1 }),
      ],
    });
    expect(
      report.setupEvents.some(
        (event) =>
          event.kind === 'BUFF_APPLIED' &&
          event.buffType === 'SHIELD' &&
          event.duration === 6,
      ),
    ).toBe(true);
    expect(
      finalUnit(report, 'p_shield').buffs.find((buff) => buff.id === 'start_shield:45:0'),
    ).toMatchObject({
      buffType: 'SHIELD',
      shieldAmount: 20000,
      dispellable: false,
      sourceSpecialityId: 45,
    });
  });

  it('控制免疫：904 免疫封技/束缚，STUN 不生效且目标照常行动', () => {
    const report = run({
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p_immune', 'PLAYER', 0, {
          maxHp: 5000,
          atk: 100,
          speed: 1,
          normalSkill: makeSkill('p_immune_hit'),
          specialities: specialities([904]),
        }),
        makeUnit('e_control', 'ENEMY', 0, {
          maxHp: 5000,
          atk: 0,
          speed: 10,
          normalSkill: makeSkill('e_control', {
            damageType: 'NONE',
            multiplier: 0,
            effects: [HIT],
          }),
        }),
      ],
    });
    expect(actionOf(report, 'p_immune').actionType).toBe('NORMAL_ATTACK');
    expect(
      actionOf(report, 'e_control').events.some((event) => event.kind === 'BUFF_APPLIED'),
    ).toBe(false);
    expect(finalUnit(report, 'p_immune').buffs.some((buff) => buff.buffType === 'STUN')).toBe(false);
  });

  it('光环：9511 上阵所有友方最大兵力 +20%', () => {
    const report = run({
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p_aura', 'PLAYER', 0, {
          maxHp: 1000,
          speed: 3,
          specialities: specialities([9511]),
        }),
        makeUnit('p_ally', 'PLAYER', 1, { maxHp: 1000, speed: 2 }),
        makeUnit('e_plain', 'ENEMY', 0, { maxHp: 1000, speed: 1 }),
      ],
    });
    expect(finalUnit(report, 'p_aura')).toMatchObject({ maxHp: 1200, hp: 1200 });
    expect(finalUnit(report, 'p_ally')).toMatchObject({ maxHp: 1200, hp: 1200 });
    expect(finalUnit(report, 'e_plain')).toMatchObject({ maxHp: 1000, hp: 1000 });
  });
});

describe('WP0 Buff 生命周期扩展（来源/叠层/持续/驱散/免疫/触发）', () => {
  function makeState(): BattleUnitState {
    return {
      id: 'unit',
      side: 'PLAYER',
      slot: 0,
      name: 'unit',
      maxHp: 1000,
      hp: 1000,
      atk: 100,
      def: 50,
      speed: 10,
      critRate: 0,
      critDamage: 1.5,
      blockRate: 0,
      dodgeRate: 0,
      hitRate: 0,
      critResist: 0,
      counterRate: 0,
      dmgBonus: 0,
      dmgReduction: 0,
      initRage: 0,
      rage: 0,
      alive: true,
      buffs: [],
      normalSkill: noopSkill('unit_normal'),
      passiveSkills: [],
      specialities: [],
      reviveTriggered: false,
      fatalGuardUsed: false,
    };
  }

  it('同 id 护盾/增益叠层至上限、免疫拦截与驱散（保留不可驱散）', () => {
    const state = makeState();
    const shield = buildActiveBuff('SHIELD', 0.1, 2, 'src', 100, 1000, {
      id: 'guard',
      stacks: 1,
      maxStacks: 2,
    });
    expect(applyBuffLifecycle(state, shield)).toMatchObject({ applied: true, outcome: 'APPLIED' });
    expect(applyBuffLifecycle(state, shield)).toMatchObject({ applied: true, outcome: 'STACKED' });
    expect(state.buffs.find((buff) => buff.id === 'guard')).toMatchObject({
      shieldAmount: 200,
      stacks: 2,
      maxStacks: 2,
    });

    const warcry = buildActiveBuff('ATK_UP', 0.1, 3, 'self', 100, 1000, {
      id: 'warcry',
      stacks: 1,
      maxStacks: 3,
    });
    expect(applyBuffLifecycle(state, warcry).outcome).toBe('APPLIED');
    expect(applyBuffLifecycle(state, warcry).outcome).toBe('STACKED');
    expect(applyBuffLifecycle(state, warcry).outcome).toBe('STACKED');
    expect(applyBuffLifecycle(state, warcry).outcome).toBe('REFRESHED');
    expect(state.buffs.find((buff) => buff.id === 'warcry')?.stacks).toBe(3);

    const immune = buildActiveBuff('STUN', 0, 1, 'enemy', 100, 1000, { id: 'stun' });
    expect(applyBuffLifecycle(state, immune, { immunities: ['STUN'] })).toMatchObject({
      applied: false,
      outcome: 'IMMUNE',
    });

    const curse = buildActiveBuff('ATK_DOWN', 0.2, 2, 'enemy', 100, 1000, {
      id: 'curse',
      dispellable: false,
    });
    const armorBreak = buildActiveBuff('DEF_DOWN', 0.2, 2, 'enemy', 100, 1000, {
      id: 'break',
      dispellable: true,
    });
    applyBuffLifecycle(state, curse);
    applyBuffLifecycle(state, armorBreak);
    const removed = dispelBuffs(state, { polarity: 'NEGATIVE' });
    expect(removed.map((buff) => buff.id)).toEqual(['break']);
    expect(state.buffs.some((buff) => buff.id === 'curse')).toBe(true);
    expect(state.buffs.some((buff) => buff.id === 'guard')).toBe(true);
    expect(state.buffs.some((buff) => buff.id === 'warcry')).toBe(true);
  });

  it('trigger 元数据控制回合初跳伤：TURN_END 毒不提前在 TURN_START 结算', () => {
    const state = makeState();
    const poison = buildActiveBuff('POISON', 0.1, 2, 'src', 100, 1000, {
      id: 'delayed_poison',
      trigger: 'TURN_END',
    });
    applyBuffLifecycle(state, poison);
    expect(shouldTriggerBuff(state.buffs[0]!, 'TURN_END')).toBe(true);
    expect(shouldTriggerBuff(state.buffs[0]!, 'TURN_START')).toBe(false);
    expect(resolveTurnStartTicks(state)).toEqual([]);
    expect(state.hp).toBe(1000);
  });

  it('BUFF_TYPES 扩展未改变原有即时怒气与持续伤害语义', () => {
    const state = makeState();
    const rageBuff = buildActiveBuff('RAGE_UP' as BuffType, 50, 0, 'src', 100, 1000);
    expect(rageBuff).toMatchObject({ buffType: 'RAGE_UP', remainingTurns: 0, value: 50 });
    const dot = buildActiveBuff('BURN_DOT', 0.1, 2, 'src', 100, 1000);
    applyBuffLifecycle(state, dot);
    const ticks = resolveTurnStartTicks(state);
    expect(ticks).toHaveLength(1);
    expect(ticks[0]).toMatchObject({ kind: 'DOT', amount: 10, hpAfter: 990 });
  });
});

describe('WP0 500 组随机队伍：确定性引擎不崩溃且报告全部通过 Schema', () => {
  it('500 组随机阵型/特技/Buff/战场/seed 全部产出合法 BattleReport', () => {
    let state = 0x20261222;
    const next = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state;
    };
    const pick = <T,>(items: readonly T[]): T => items[next() % items.length]!;
    const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const specialityPool = [2031, 1009, 2016, 3000, 2048, 45, 904, 9511, 6004, 8186, 5139];
    const fieldTemplates: ReadonlyArray<NonNullable<BattleInput['battleField']> | undefined> = [
      undefined,
      { type: 'arena' },
      { type: 'duel' },
      { type: 'siege', fieldMask: 4, params: { wallHp: 300, defenderDamageReduction: 0.1 } },
      { type: 'nation_war', params: { reinforcementRage: 5 } },
      { type: 'guild_war', params: { reinforcementRage: 7 } },
      { type: 'patrol_area', params: { attackerDamageBonus: 0.15 } },
      { type: 'resource', params: { attackerDamageBonus: 0.1 } },
    ];

    const buildUnit = (suffix: string, side: BattleSide, slot: number): BattleUnitSnapshot => {
      const damageType = pick(['PHYSICAL', 'MAGICAL', 'NONE'] as const);
      const range = damageType === 'NONE' ? 'SINGLE_FRONT' : pick(['SINGLE_FRONT', 'SINGLE_BACK', 'ALL'] as const);
      const chosenSpecialities = next() % 3 === 0
        ? specialities([pick(specialityPool)])
        : undefined;
      const init: BattleUnitSnapshot = makeUnit(`${side}_${suffix}`, side, slot, {
        maxHp: 200 + (next() % 1800),
        atk: 20 + (next() % 300),
        def: next() % 80,
        speed: next() % 30,
        critRate: (next() % 30) / 100,
        blockRate: (next() % 30) / 100,
        dodgeRate: (next() % 20) / 100,
        normalSkill: makeSkill(`${side}_${suffix}_skill`, {
          range,
          damageType,
          multiplier: damageType === 'NONE' ? 0 : 0.5 + (next() % 200) / 100,
        }),
        ...(chosenSpecialities ? { specialities: chosenSpecialities } : {}),
      });
      if (next() % 4 === 0) {
        init.initialBuffs = [
          {
            buffType: 'ATK_UP',
            value: 0.1,
            remainingTurns: 1 + (next() % 3),
            sourceId: init.id,
            shieldAmount: 0,
            tickAmount: 0,
            id: `init_${init.id}`,
            stacks: 1 + (next() % 2),
            maxStacks: 3,
            dispellable: next() % 2 === 0,
          },
        ];
      }
      return init;
    };

    for (let trial = 0; trial < 500; trial += 1) {
      const playerCount = 1 + (next() % 3);
      const enemyCount = 1 + (next() % 3);
      const shuffled = [...slots];
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = next() % (i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
      }
      const playerSlots = shuffled.slice(0, playerCount);
      const enemySlots = shuffled.slice(playerCount, playerCount + enemyCount);
      const units = [
        ...playerSlots.map((slot, i) => buildUnit(`p${i}`, 'PLAYER', slot)),
        ...enemySlots.map((slot, i) => buildUnit(`e${i}`, 'ENEMY', slot)),
      ];
      const field = pick(fieldTemplates);
      const input: BattleInput = {
        mode: next() % 2 === 0 ? 'PVE' : 'PVP',
        seed: next(),
        maxRounds: 1 + (next() % 4),
        units,
        ...(field ? { battleField: field } : {}),
      };
      const parsed = BattleInputSchema.parse(input);
      const report = simulateBattle(parsed);
      const validated = BattleReportSchema.safeParse(report);
      expect(validated.success, `trial=${trial} seed=${input.seed}`).toBe(true);
      expect(report.rounds.length).toBeLessThanOrEqual(input.maxRounds!);
      expect(report.summary.roundsPlayed).toBe(report.rounds.length);
      expect(report.finalUnits).toHaveLength(units.length);
    }
  });
});

