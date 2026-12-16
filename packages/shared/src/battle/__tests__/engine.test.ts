/**
 * 九宫格怒气回合制战斗引擎 — 验收回归测试。
 *
 * 设计约定：
 * - 所有夹具都是自构造的确定性 BattleUnitSnapshot，不依赖 data/tables 或随机数据；
 * - 断言公开契约（BattleReport / BattleInputSchema / 常量），不写全量快照；
 * - id / slot / side / 技能 id 由夹具构造器统一保证，runBattle 再做一次 Zod 与技能唯一性自检。
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BattleInputSchema,
  BattleReportSchema,
  DEFAULT_MAX_RAGE,
  DEFAULT_MAX_ROUNDS,
  RAGE_ON_HIT_TAKEN,
  RAGE_ON_NORMAL_ATTACK_HIT,
  ULTIMATE_RAGE_THRESHOLD,
  simulateBattle,
  type BattleEvent,
  type BattleInput,
  type BattleMode,
  type BattleReport,
  type BattleSide,
  type BattleSkill,
  type BattleUnitResult,
  type BattleUnitSnapshot,
  type SkillEffect,
  type TurnActionFrame,
} from '../../index.js';

/* -------------------------------------------------------------------------- */
/* 夹具构造器                                                                  */
/* -------------------------------------------------------------------------- */

function makeSkill(id: string, overrides: Partial<BattleSkill> = {}): BattleSkill {
  return {
    id,
    name: id,
    type: 'NORMAL',
    range: 'SINGLE_FRONT',
    damageType: 'PHYSICAL',
    multiplier: 1,
    ...overrides,
  };
}

function noopSkill(id: string): BattleSkill {
  return makeSkill(id, { range: 'SINGLE_FRONT', damageType: 'NONE', multiplier: 0 });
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
    normalSkill: makeSkill(`${id}_normal`),
    ...overrides,
  };
}

function noopUnit(
  id: string,
  side: BattleSide,
  slot: number,
  overrides: Partial<BattleUnitSnapshot> = {},
): BattleUnitSnapshot {
  return makeUnit(id, side, slot, {
    atk: 0,
    speed: 1,
    normalSkill: noopSkill(`${id}_normal`),
    ...overrides,
  });
}

function shieldPassive(id: string, value: number): BattleSkill {
  return makeSkill(id, {
    type: 'PASSIVE',
    range: 'SELF',
    damageType: 'NONE',
    multiplier: 0,
    effects: [{ buffType: 'SHIELD', target: 'SELF', value, duration: 0, chance: 1 }],
  });
}

function selfDotPassive(id: string): BattleSkill {
  return makeSkill(id, {
    type: 'PASSIVE',
    range: 'SELF',
    damageType: 'NONE',
    multiplier: 0,
    effects: [{ buffType: 'POISON', target: 'SELF', value: 10, duration: 0, chance: 1 }],
  });
}

/** 统一入口：先验证夹具合法 + 技能 id 全局唯一，再调用被测函数。 */
function runBattle(input: BattleInput): BattleReport {
  const parsed = BattleInputSchema.parse(input);
  const skillIds = parsed.units.flatMap((unit) => [
    unit.normalSkill.id,
    ...(unit.ultimateSkill ? [unit.ultimateSkill.id] : []),
    ...(unit.passiveSkills ?? []).map((skill) => skill.id),
  ]);
  expect(new Set(skillIds).size, `夹具技能 id 必须唯一: ${skillIds.join(', ')}`).toBe(skillIds.length);
  return simulateBattle(parsed);
}

function actionOf(report: BattleReport, roundNumber: number, actorId: string): TurnActionFrame {
  const round = report.rounds.find((item) => item.round === roundNumber);
  expect(round, `缺少第 ${roundNumber} 回合`).toBeDefined();
  const action = round!.actions.find((item) => item.actorId === actorId);
  expect(action, `第 ${roundNumber} 回合缺少 ${actorId} 的行动帧`).toBeDefined();
  return action!;
}

function finalUnit(report: BattleReport, id: string): BattleUnitResult {
  const found = report.finalUnits.find((unit) => unit.id === id);
  expect(found, `缺少终局单位 ${id}`).toBeDefined();
  return found!;
}

type DamageEvent = Extract<BattleEvent, { kind: 'DAMAGE' }>;
type HealEvent = Extract<BattleEvent, { kind: 'HEAL' }>;
type DotEvent = Extract<BattleEvent, { kind: 'DOT' }>;
type BuffAppliedEvent = Extract<BattleEvent, { kind: 'BUFF_APPLIED' }>;
type RageChangedEvent = Extract<BattleEvent, { kind: 'RAGE_CHANGED' }>;

const damageEventsOf = (action: TurnActionFrame): DamageEvent[] =>
  action.events.filter((event): event is DamageEvent => event.kind === 'DAMAGE');
const healEventsOf = (action: TurnActionFrame): HealEvent[] =>
  action.events.filter((event): event is HealEvent => event.kind === 'HEAL');
const dotEventsOf = (action: TurnActionFrame): DotEvent[] =>
  action.events.filter((event): event is DotEvent => event.kind === 'DOT');
const buffAppliedEventsOf = (action: TurnActionFrame): BuffAppliedEvent[] =>
  action.events.filter((event): event is BuffAppliedEvent => event.kind === 'BUFF_APPLIED');
const rageEventsOf = (action: TurnActionFrame): RageChangedEvent[] =>
  action.events.filter((event): event is RageChangedEvent => event.kind === 'RAGE_CHANGED');

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** 含多单位、多范围、分数概率与 Buff/DOT 的通用夹具（确定性由 seed 驱动）。 */
function diverseInput(seed: number): BattleInput {
  const burn: SkillEffect = {
    buffType: 'BURN_DOT',
    target: 'ENEMY',
    value: 0.2,
    duration: 2,
    chance: 0.4,
  };
  return {
    mode: 'PVE',
    seed,
    maxRounds: 20,
    units: [
      makeUnit('p_tank', 'PLAYER', 0, {
        maxHp: 1200,
        atk: 80,
        def: 30,
        speed: 8,
        critRate: 0.1,
        critDamage: 1.8,
        blockRate: 0.2,
        dodgeRate: 0.05,
        dmgReduction: 0.05,
        normalSkill: makeSkill('p_tank_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
          effects: [{ buffType: 'ATK_DOWN', target: 'ENEMY', value: 0.1, duration: 2, chance: 0.5 }],
        }),
        ultimateSkill: makeSkill('p_tank_ult', {
          type: 'ULTIMATE',
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 2,
          rageCost: 100,
        }),
      }),
      makeUnit('p_sin', 'PLAYER', 4, {
        maxHp: 700,
        atk: 140,
        def: 10,
        speed: 14,
        critRate: 0.25,
        dodgeRate: 0.1,
        initRage: 40,
        normalSkill: makeSkill('p_sin_normal', {
          range: 'SINGLE_BACK',
          damageType: 'PHYSICAL',
          multiplier: 1.1,
        }),
        ultimateSkill: makeSkill('p_sin_ult', {
          type: 'ULTIMATE',
          range: 'LANE',
          damageType: 'PHYSICAL',
          multiplier: 1.6,
          rageCost: 100,
        }),
      }),
      makeUnit('p_sup', 'PLAYER', 8, {
        maxHp: 900,
        atk: 90,
        def: 15,
        speed: 10,
        normalSkill: makeSkill('p_sup_normal', {
          range: 'HEAL_ALLY',
          damageType: 'HEAL',
          multiplier: 0.8,
        }),
        ultimateSkill: makeSkill('p_sup_ult', {
          type: 'ULTIMATE',
          range: 'BUFF_ALLY',
          damageType: 'NONE',
          multiplier: 0,
          rageCost: 100,
          effects: [{ buffType: 'ATK_UP', target: 'ALLY', value: 0.2, duration: 2, chance: 1 }],
        }),
      }),
      makeUnit('e_tank', 'ENEMY', 0, {
        maxHp: 1300,
        atk: 85,
        def: 25,
        speed: 9,
        blockRate: 0.15,
        normalSkill: makeSkill('e_tank_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
          effects: [{ buffType: 'STUN', target: 'ENEMY', value: 0, duration: 1, chance: 0.2 }],
        }),
        ultimateSkill: makeSkill('e_tank_ult', {
          type: 'ULTIMATE',
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1.8,
          rageCost: 100,
        }),
      }),
      makeUnit('e_ass', 'ENEMY', 7, {
        maxHp: 750,
        atk: 135,
        def: 8,
        speed: 13,
        critRate: 0.2,
        dodgeRate: 0.08,
        normalSkill: makeSkill('e_ass_normal', {
          range: 'SINGLE_BACK',
          damageType: 'PHYSICAL',
          multiplier: 1.1,
          effects: [burn],
        }),
        ultimateSkill: makeSkill('e_ass_ult', {
          type: 'ULTIMATE',
          range: 'SINGLE_BACK',
          damageType: 'PHYSICAL',
          multiplier: 1.7,
          rageCost: 100,
        }),
      }),
      makeUnit('e_mage', 'ENEMY', 6, {
        maxHp: 800,
        atk: 120,
        def: 10,
        speed: 11,
        normalSkill: makeSkill('e_mage_normal', {
          range: 'ALL',
          damageType: 'MAGICAL',
          multiplier: 0.8,
        }),
        ultimateSkill: makeSkill('e_mage_ult', {
          type: 'ULTIMATE',
          range: 'ALL',
          damageType: 'MAGICAL',
          multiplier: 1.3,
          rageCost: 100,
        }),
      }),
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* 1. 确定性、纯函数与输入契约                                                 */
/* -------------------------------------------------------------------------- */

describe('确定性与纯函数契约', () => {
  it('同输入同 seed 连续 simulateBattle 10 次，JSON 序列化字节级一致', () => {
    const input = diverseInput(0x1a2b3c4d);
    const baseline = JSON.stringify(simulateBattle(input));
    for (let run = 1; run < 10; run += 1) {
      expect(JSON.stringify(simulateBattle(input)), `第 ${run + 1} 次运行偏离基线`).toBe(baseline);
    }
    // 输入经 JSON 往返（纯可序列化数据）后仍应得到同一字节序列
    const roundTrippedInput = JSON.parse(JSON.stringify(input)) as BattleInput;
    expect(JSON.stringify(simulateBattle(roundTrippedInput))).toBe(baseline);
  });

  it('不同 seed 均产出通过 BattleReportSchema 的合法且可 JSON 往返的报告', () => {
    const seeds = [0, 1, 2, 7, 42, 99, 123456, 0xffffffff];
    for (const seed of seeds) {
      const report = simulateBattle(diverseInput(seed));
      expect(BattleReportSchema.safeParse(report).success, `seed=${seed} 报告未通过 Schema`).toBe(true);
      expect(report.seed).toBe(seed);
      expect(report.summary.roundsPlayed).toBe(report.rounds.length);
      expect(report.summary.roundsPlayed).toBeLessThanOrEqual(report.maxRounds);
      expect(report.summary.loserSide).not.toBe(report.summary.winnerSide);
      expect(report.summary.stars).toBeGreaterThanOrEqual(0);
      expect(report.summary.stars).toBeLessThanOrEqual(3);
      expect(jsonClone(report)).toEqual(report);
    }
  });

  it('输入深度不可变：冻结输入可正常演算且不被改写', () => {
    const input = diverseInput(2026);
    const frozen = deepFreeze(jsonClone(input));
    const snapshot = JSON.stringify(frozen);
    const report = simulateBattle(frozen);
    expect(JSON.stringify(frozen)).toBe(snapshot);
    // 同一输入未冻结时结果一致，证明冻结没有改变演算路径
    expect(JSON.stringify(report)).toBe(JSON.stringify(simulateBattle(input)));
  });

  it('演算全程不调用 Math.random（确定性 RNG 路径）', () => {
    const spy = vi.spyOn(Math, 'random');
    try {
      const report = simulateBattle(diverseInput(777));
      expect(report.engineVersion).toBe('1.0.0');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('夹具契约：id/slot 合法且不重复；非法输入会被 Zod 拒绝', () => {
    const diverse = diverseInput(5);
    expect(BattleInputSchema.safeParse(diverse).success).toBe(true);
    const skillIds = diverse.units.flatMap((unit) => [
      unit.normalSkill.id,
      ...(unit.ultimateSkill ? [unit.ultimateSkill.id] : []),
      ...(unit.passiveSkills ?? []).map((skill) => skill.id),
    ]);
    expect(new Set(skillIds).size).toBe(skillIds.length);

    const legal: BattleInput = {
      mode: 'PVE',
      seed: 1,
      maxRounds: 1,
      units: [
        makeUnit('p0', 'PLAYER', 0),
        noopUnit('e0', 'ENEMY', 0, { normalSkill: makeSkill('e0_normal', { range: 'SINGLE_FRONT', damageType: 'NONE', multiplier: 0 }) }),
      ],
    };
    // 跨阵营可复用同一 slot（侧别 + slot 才是唯一键）
    expect(BattleInputSchema.safeParse(legal).success).toBe(true);
    // 同阵营重复槽位
    const dupSlot: BattleInput = {
      ...legal,
      units: [makeUnit('p0', 'PLAYER', 0), makeUnit('p1', 'PLAYER', 0), noopUnit('e0', 'ENEMY', 0)],
    };
    expect(BattleInputSchema.safeParse(dupSlot).success).toBe(false);
    // 重复单位 id
    const dupId: BattleInput = {
      ...legal,
      units: [makeUnit('same', 'PLAYER', 0), makeUnit('same', 'PLAYER', 1), noopUnit('e0', 'ENEMY', 0)],
    };
    expect(BattleInputSchema.safeParse(dupId).success).toBe(false);
    // 非法 slot
    const badSlot: BattleInput = {
      ...legal,
      units: [makeUnit('p0', 'PLAYER', 9), noopUnit('e0', 'ENEMY', 0)],
    };
    expect(BattleInputSchema.safeParse(badSlot).success).toBe(false);
    // 空 id
    const emptyId: BattleInput = {
      ...legal,
      units: [makeUnit('', 'PLAYER', 0), noopUnit('e0', 'ENEMY', 0)],
    };
    expect(BattleInputSchema.safeParse(emptyId).success).toBe(false);
  });
});

describe('Buff 生命周期按受影响单位自身回合计数（审计回归）', () => {
  it('慢速施法者施加 STUN(duration=1)：目标下一回合跳过且恰好跳过 1 次，不受速度顺序影响', () => {
    const slowStun = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'STUN', target: 'ENEMY', value: 0, duration: 1, chance: 1 }],
    });
    const report = runBattle(
      duelInput(
        {
          speed: 20,
          atk: 100,
          initRage: 50,
          normalSkill: slowStun,
          ultimateSkill: makeSkill('atk_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        {
          speed: 30,
          maxHp: 1000,
          atk: 10,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        { maxRounds: 3 },
      ),
    );
    // 第 1 回合 def 速度更快先出手，atk 后手才施加 STUN(1)。
    expect(actionOf(report, 1, 'def').actionType).toBe('NORMAL_ATTACK');
    expect(actionOf(report, 1, 'atk').actionType).toBe('NORMAL_ATTACK');
    // 第 2 回合 def 实际行动时被眩晕跳过，并在自己的回合末消耗掉这 1 回合持续时间。
    const stunned = actionOf(report, 2, 'def');
    expect(stunned.actionType).toBe('STUN_SKIP');
    expect(stunned.skillId).toBeNull();
    expect(stunned.events.map((event) => event.kind)).toEqual(['STUN_SKIPPED', 'BUFF_EXPIRED']);
    // 第 3 回合恢复行动（atk 已在第 2 回合用掉怒气放无控制的绝技，不会续晕）。
    expect(actionOf(report, 2, 'atk').actionType).toBe('ULTIMATE_SKILL');
    expect(actionOf(report, 3, 'def').actionType).toBe('NORMAL_ATTACK');
  });

  it('慢速施法者施加 DOT(duration=1)：目标下一回合开始跳伤一次后过期，不会零跳', () => {
    const slowDot = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'BURN_DOT', target: 'ENEMY', value: 0.5, duration: 1, chance: 1 }],
    });
    const report = runBattle(
      duelInput(
        {
          speed: 20,
          atk: 100,
          initRage: 50,
          normalSkill: slowDot,
          ultimateSkill: makeSkill('atk_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'NONE',
            multiplier: 0,
          }),
        },
        {
          speed: 30,
          maxHp: 1000,
          atk: 10,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        { maxRounds: 3 },
      ),
    );
    // 第 1 回合 def 先行动，尚未中 DOT。
    expect(dotEventsOf(actionOf(report, 1, 'def'))).toHaveLength(0);
    // 第 2 回合 def 行动开始立即结算一次 DOT，随后照常行动；自身回合末到期。
    const secondRound = actionOf(report, 2, 'def');
    expect(secondRound.events[0]?.kind).toBe('DOT');
    expect(dotEventsOf(secondRound)).toHaveLength(1);
    expect(dotEventsOf(secondRound)[0]).toMatchObject({ sourceId: 'atk', buffType: 'BURN_DOT', amount: 50 });
    expect(secondRound.actionType).toBe('NORMAL_ATTACK');
    // 第 3 回合不再跳伤（atk 第 3 回合的普攻发生在 def 行动之后，不影响本次断言）。
    expect(dotEventsOf(actionOf(report, 3, 'def'))).toHaveLength(0);
  });

  it('自身 HOT(duration=2)：施放当回合不衰减，随后恰好治疗 2 个自身回合后过期', () => {
    const normalHit = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
    });
    const ultHot = makeSkill('atk_ultimate', {
      type: 'ULTIMATE',
      range: 'SELF',
      damageType: 'NONE',
      multiplier: 0,
      effects: [{ buffType: 'HEAL_OVER_TIME', target: 'SELF', value: 0.1, duration: 2, chance: 1 }],
    });
    const battle = (maxRounds: number): BattleReport =>
      runBattle(
        duelInput(
          { speed: 20, atk: 100, initRage: 50, normalSkill: normalHit, ultimateSkill: ultHot },
          {
            speed: 30,
            maxHp: 1000,
            atk: 100,
            // 必闪避：普攻不命中 → atk 不会靠普攻回怒，避免第 4 回合再次放 HOT 绝技。
            dodgeRate: 1,
            normalSkill: makeSkill('def_normal', {
              range: 'SINGLE_FRONT',
              damageType: 'PHYSICAL',
              multiplier: 1,
            }),
          },
          { maxRounds },
        ),
      );

    const twoRounds = battle(2);
    expect(actionOf(twoRounds, 2, 'atk').actionType).toBe('ULTIMATE_SKILL');
    expect(twoRounds.rounds[1]!.actions.find((a) => a.actorId === 'atk')!.events.some((e) => e.kind === 'HOT')).toBe(false);
    // 第 2 回合内施放给自身：回合末宽限一次，仍剩 2 回合。
    expect(finalUnit(twoRounds, 'atk').buffs.find((buff) => buff.buffType === 'HEAL_OVER_TIME')).toMatchObject({
      remainingTurns: 2,
      sourceId: 'atk',
    });

    const fiveRounds = battle(5);
    const hotKinds = [3, 4, 5].map((round) =>
      actionOf(fiveRounds, round, 'atk').events.some((event) => event.kind === 'HOT'),
    );
    // 第 3、4 回合各跳一次治疗；第 5 回合已过期。
    expect(hotKinds).toEqual([true, true, false]);
    expect(actionOf(fiveRounds, 3, 'atk').events[0]?.kind).toBe('HOT');
    expect(actionOf(fiveRounds, 4, 'atk').events[0]?.kind).toBe('HOT');
    expect(finalUnit(fiveRounds, 'atk').buffs.some((buff) => buff.buffType === 'HEAL_OVER_TIME')).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 2. 行动排序                                                                 */
/* -------------------------------------------------------------------------- */

function orderInput(
  specs: Array<{ id: string; side: BattleSide; slot: number; speed: number }>,
  options: { mode?: BattleMode; seed?: number; firstMover?: BattleSide } = {},
): BattleInput {
  return {
    mode: options.mode ?? 'PVE',
    seed: options.seed ?? 7,
    ...(options.firstMover ? { firstMover: options.firstMover } : {}),
    maxRounds: 1,
    units: specs.map((spec) => noopUnit(spec.id, spec.side, spec.slot, { speed: spec.speed })),
  };
}

function firstRoundActorIds(report: BattleReport): string[] {
  const round = report.rounds[0];
  expect(round, '缺少第 1 回合').toBeDefined();
  return round!.actions.map((action) => action.actorId);
}

describe('行动排序：speed 降序 → firstMover → slot 升序', () => {
  it('speed 降序优先于阵营与 slot', () => {
    const report = runBattle(
      orderInput(
        [
          { id: 'p1', side: 'PLAYER', slot: 0, speed: 30 },
          { id: 'p2', side: 'PLAYER', slot: 1, speed: 20 },
          { id: 'p3', side: 'PLAYER', slot: 2, speed: 10 },
          { id: 'e1', side: 'ENEMY', slot: 0, speed: 25 },
          { id: 'e2', side: 'ENEMY', slot: 1, speed: 20 },
          { id: 'e3', side: 'ENEMY', slot: 2, speed: 5 },
        ],
        { firstMover: 'ENEMY' },
      ),
    );
    // 30 → 25 → 20(同速 ENEMY 先手 e2) → 20(p2) → 10 → 5
    expect(firstRoundActorIds(report)).toEqual(['p1', 'e1', 'e2', 'p2', 'p3', 'e3']);
    expect(report.rounds[0]!.actions.map((a) => `${a.actorSide}:${a.actorSlot}`)).toEqual([
      'PLAYER:0',
      'ENEMY:0',
      'ENEMY:1',
      'PLAYER:1',
      'PLAYER:2',
      'ENEMY:2',
    ]);
  });

  it('同速时 firstMover 阵营优先', () => {
    const specs = [
      { id: 'p1', side: 'PLAYER' as const, slot: 1, speed: 20 },
      { id: 'e1', side: 'ENEMY' as const, slot: 0, speed: 20 },
    ];
    const playerFirst = runBattle(orderInput(specs, { firstMover: 'PLAYER' }));
    const enemyFirst = runBattle(orderInput(specs, { firstMover: 'ENEMY' }));
    expect(playerFirst.firstMover).toBe('PLAYER');
    expect(firstRoundActorIds(playerFirst)).toEqual(['p1', 'e1']);
    expect(enemyFirst.firstMover).toBe('ENEMY');
    expect(firstRoundActorIds(enemyFirst)).toEqual(['e1', 'p1']);
  });

  it('同速同阵营按 slot 升序（与输入顺序无关）', () => {
    const specs = [
      { id: 'p2', side: 'PLAYER' as const, slot: 2, speed: 10 },
      { id: 'e2', side: 'ENEMY' as const, slot: 2, speed: 10 },
      { id: 'p0', side: 'PLAYER' as const, slot: 0, speed: 10 },
      { id: 'e0', side: 'ENEMY' as const, slot: 0, speed: 10 },
      { id: 'p1', side: 'PLAYER' as const, slot: 1, speed: 10 },
      { id: 'e1', side: 'ENEMY' as const, slot: 1, speed: 10 },
    ];
    const enemyFirst = runBattle(orderInput(specs, { firstMover: 'ENEMY' }));
    expect(firstRoundActorIds(enemyFirst)).toEqual(['e0', 'e1', 'e2', 'p0', 'p1', 'p2']);
    const playerFirst = runBattle(orderInput(specs, { firstMover: 'PLAYER' }));
    expect(firstRoundActorIds(playerFirst)).toEqual(['p0', 'p1', 'p2', 'e0', 'e1', 'e2']);
  });

  it('未显式指定 firstMover：总速度高者先手；同速 PVE 玩家先手 / PVP 按 seed 奇偶', () => {
    // 总速度：PLAYER 5+5=10 > ENEMY 9
    const playerFaster = runBattle(
      orderInput([
        { id: 'p0', side: 'PLAYER', slot: 0, speed: 5 },
        { id: 'p1', side: 'PLAYER', slot: 1, speed: 5 },
        { id: 'e0', side: 'ENEMY', slot: 0, speed: 9 },
      ]),
    );
    expect(playerFaster.firstMover).toBe('PLAYER');

    // 总速度：ENEMY 5+5=10 > PLAYER 4
    const enemyFaster = runBattle(
      orderInput([
        { id: 'p0', side: 'PLAYER', slot: 0, speed: 4 },
        { id: 'e0', side: 'ENEMY', slot: 0, speed: 5 },
        { id: 'e1', side: 'ENEMY', slot: 1, speed: 5 },
      ]),
    );
    expect(enemyFaster.firstMover).toBe('ENEMY');

    const tieSpecs = [
      { id: 'p0', side: 'PLAYER' as const, slot: 0, speed: 10 },
      { id: 'e0', side: 'ENEMY' as const, slot: 0, speed: 10 },
    ];
    // PVE 同速无论 seed 都由玩家先手
    expect(runBattle(orderInput(tieSpecs, { mode: 'PVE', seed: 7 })).firstMover).toBe('PLAYER');
    expect(runBattle(orderInput(tieSpecs, { mode: 'PVE', seed: 8 })).firstMover).toBe('PLAYER');

    // PVP 同速按 seed 最低位公平掷币：偶 → PLAYER，奇 → ENEMY
    const pvpEven = runBattle(orderInput(tieSpecs, { mode: 'PVP', seed: 42 }));
    expect(pvpEven.firstMover).toBe('PLAYER');
    expect(firstRoundActorIds(pvpEven)).toEqual(['p0', 'e0']);
    const pvpOdd = runBattle(orderInput(tieSpecs, { mode: 'PVP', seed: 43 }));
    expect(pvpOdd.firstMover).toBe('ENEMY');
    expect(firstRoundActorIds(pvpOdd)).toEqual(['e0', 'p0']);
  });
});

/* -------------------------------------------------------------------------- */
/* 3. 怒气机制                                                                 */
/* -------------------------------------------------------------------------- */

describe('怒气机制：普攻 +50 / 受击 +25 / 100 阈值绝技 / clamp', () => {
  it('普攻命中：攻击者 +50、受击者 +25；maxRage=150 覆盖时受击者行动再 +50 被 clamp 到 150', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1001,
      firstMover: 'PLAYER',
      maxRounds: 1,
      maxRage: 150,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 20,
          atk: 100,
          initRage: 0,
          normalSkill: makeSkill('p1_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 10,
          atk: 0,
          maxHp: 1000,
          initRage: 100,
          normalSkill: noopSkill('e1_normal'),
        }),
      ],
    });
    const pAction = actionOf(report, 1, 'p1');
    const pRage = rageEventsOf(pAction);
    expect(pRage).toContainEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'p1',
      amount: RAGE_ON_NORMAL_ATTACK_HIT,
      rageAfter: 50,
      reason: 'NORMAL_ATTACK',
    });
    expect(pRage).toContainEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'e1',
      amount: RAGE_ON_HIT_TAKEN,
      rageAfter: 125,
      reason: 'HIT_TAKEN',
    });
    expect(pAction.actorRageAfter).toBe(50);

    // e1 回合开始怒气 125（无绝技），NONE 普攻命中仍 +50 → 175 clamp 到 150，事件只记实际增量 +25
    const eAction = actionOf(report, 1, 'e1');
    expect(eAction.actionType).toBe('NORMAL_ATTACK');
    expect(rageEventsOf(eAction)).toEqual([
      { kind: 'RAGE_CHANGED', targetId: 'e1', amount: 25, rageAfter: 150, reason: 'NORMAL_ATTACK' },
    ]);
    expect(report.maxRage).toBe(150);
    expect(DEFAULT_MAX_RAGE).toBe(100);
    expect(finalUnit(report, 'p1').rage).toBe(50);
    expect(finalUnit(report, 'e1').rage).toBe(150);
  });

  it('默认 maxRage=100 时攻击者与受击者怒气都在 100 处 clamp（含实际增量事件）', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1002,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 20,
          atk: 100,
          initRage: 80,
          normalSkill: makeSkill('p1_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 10,
          atk: 0,
          initRage: 90,
          normalSkill: noopSkill('e1_normal'),
        }),
      ],
    });
    expect(report.maxRage).toBe(100);
    const pRage = rageEventsOf(actionOf(report, 1, 'p1'));
    expect(pRage).toContainEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'p1',
      amount: 20,
      rageAfter: 100,
      reason: 'NORMAL_ATTACK',
    });
    expect(pRage).toContainEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'e1',
      amount: 10,
      rageAfter: 100,
      reason: 'HIT_TAKEN',
    });
    // e1 行动时已满 100，再 +50 实际增量为 0，不产生 RAGE_CHANGED 事件
    const eAction = actionOf(report, 1, 'e1');
    expect(eAction.actionType).toBe('NORMAL_ATTACK');
    expect(rageEventsOf(eAction)).toEqual([]);
    expect(finalUnit(report, 'p1').rage).toBe(100);
    expect(finalUnit(report, 'e1').rage).toBe(100);
  });

  it('怒气下限 clamp：RAGE_DOWN 不会把目标怒气扣到 0 以下', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1003,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 20,
          atk: 100,
          initRage: 0,
          normalSkill: makeSkill('p1_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'NONE',
            multiplier: 0,
            effects: [{ buffType: 'RAGE_DOWN', target: 'ENEMY', value: 50, duration: 0, chance: 1 }],
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 10,
          atk: 0,
          initRage: 10,
          normalSkill: noopSkill('e1_normal'),
        }),
      ],
    });
    const pAction = actionOf(report, 1, 'p1');
    expect(rageEventsOf(pAction)).toContainEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'e1',
      amount: -10,
      rageAfter: 0,
      reason: 'SKILL',
    });
    expect(finalUnit(report, 'e1').rage).toBe(50); // 之后 e1 自己的 NONE 普攻 +50
  });

  it('未满 100 不放绝技；满 100 的回合才释放并扣 100；绝技命中默认不回怒', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1004,
      firstMover: 'PLAYER',
      maxRounds: 3,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 20,
          atk: 100,
          maxHp: 1000,
          initRage: 0,
          normalSkill: makeSkill('p1_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
          ultimateSkill: makeSkill('p1_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.2,
            rageCost: ULTIMATE_RAGE_THRESHOLD,
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 10,
          atk: 0,
          maxHp: 10000,
          initRage: 0,
          normalSkill: noopSkill('e1_normal'),
        }),
      ],
    });
    expect(report.rounds).toHaveLength(3);
    const pActions = [1, 2, 3].map((roundNumber) => actionOf(report, roundNumber, 'p1'));
    expect(pActions.map((action) => action.actionType)).toEqual([
      'NORMAL_ATTACK',
      'NORMAL_ATTACK',
      'ULTIMATE_SKILL',
    ]);
    expect(pActions.map((action) => action.actorRageAfter)).toEqual([50, 100, 0]);
    expect(pActions[0]!.skillId).toBe('p1_normal');
    expect(pActions[1]!.skillId).toBe('p1_normal');
    expect(pActions[2]!.skillId).toBe('p1_ultimate');
    // 第 3 回合开始怒气恰好 100：扣 100 → 0，绝技命中不再走普攻 +50
    const ultimateAction = pActions[2]!;
    expect(rageEventsOf(ultimateAction)).toEqual([
      {
        kind: 'RAGE_CHANGED',
        targetId: 'p1',
        amount: -100,
        rageAfter: 0,
        reason: 'ULTIMATE_COST',
      },
    ]);
    expect(damageEventsOf(ultimateAction)).toHaveLength(1);
    expect(finalUnit(report, 'p1').rage).toBe(0); // 第 3 回合扣 100 后未再行动/未回怒
  });

  it('绝技命中不回怒、受击者仍 +25：initRage=100 首回合释放绝技', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1005,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 20,
          atk: 100,
          initRage: 100,
          normalSkill: makeSkill('p1_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
          ultimateSkill: makeSkill('p1_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
            rageCost: 100,
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 10,
          atk: 0,
          initRage: 0,
          normalSkill: noopSkill('e1_normal'),
        }),
      ],
    });
    const pAction = actionOf(report, 1, 'p1');
    expect(pAction.actionType).toBe('ULTIMATE_SKILL');
    expect(pAction.skillId).toBe('p1_ultimate');
    expect(pAction.actorRageAfter).toBe(0);
    const pRage = rageEventsOf(pAction);
    // 仅绝技消耗；没有普攻 +50 / 绝技命中回怒
    expect(pRage).toEqual([
      { kind: 'RAGE_CHANGED', targetId: 'p1', amount: -100, rageAfter: 0, reason: 'ULTIMATE_COST' },
      { kind: 'RAGE_CHANGED', targetId: 'e1', amount: 25, rageAfter: 25, reason: 'HIT_TAKEN' },
    ]);
    const eAction = actionOf(report, 1, 'e1');
    expect(rageEventsOf(eAction)).toEqual([
      { kind: 'RAGE_CHANGED', targetId: 'e1', amount: 50, rageAfter: 75, reason: 'NORMAL_ATTACK' },
    ]);
    expect(finalUnit(report, 'p1').rage).toBe(0);
    expect(finalUnit(report, 'e1').rage).toBe(75);
  });

  it('maxRage 被覆盖为 150 时，绝技仍消耗全部当前怒气（受击 100→125 后清空）', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 1006,
      firstMover: 'PLAYER',
      maxRounds: 1,
      maxRage: 150,
      units: [
        makeUnit('p1', 'PLAYER', 0, {
          speed: 10,
          maxHp: 1000,
          atk: 100,
          initRage: 100,
          normalSkill: makeSkill('p1_normal', { multiplier: 0.1 }),
          ultimateSkill: makeSkill('p1_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        }),
        makeUnit('e1', 'ENEMY', 0, {
          speed: 20,
          atk: 10,
          maxHp: 10000,
          initRage: 0,
          normalSkill: makeSkill('e1_normal', { multiplier: 1 }),
        }),
      ],
    });
    const pAction = actionOf(report, 1, 'p1');
    expect(pAction.actionType).toBe('ULTIMATE_SKILL');
    expect(pAction.actorRageAfter).toBe(0);
    expect(rageEventsOf(pAction)[0]).toEqual({
      kind: 'RAGE_CHANGED',
      targetId: 'p1',
      amount: -125,
      rageAfter: 0,
      reason: 'ULTIMATE_COST',
    });
  });
});

/* -------------------------------------------------------------------------- */
/* 4. 九宫格目标选择                                                           */
/* -------------------------------------------------------------------------- */

function fullGridInput(casterSkill: BattleSkill, casterSlot = 4): BattleInput {
  const units: BattleUnitSnapshot[] = [];
  for (let slot = 0; slot < 9; slot += 1) {
    units.push(noopUnit(`e${slot}`, 'ENEMY', slot, { maxHp: 5000 }));
  }
  for (let slot = 0; slot < 9; slot += 1) {
    units.push(
      noopUnit(`p${slot}`, 'PLAYER', slot, {
        maxHp: 5000,
        ...(slot === casterSlot
          ? { atk: 150, speed: 100, normalSkill: casterSkill }
          : {}),
      }),
    );
  }
  return { mode: 'PVE', seed: 2024, firstMover: 'PLAYER', maxRounds: 1, units };
}

function sparseInput(casterSkill: BattleSkill, enemySlots: number[]): BattleInput {
  return {
    mode: 'PVE',
    seed: 2025,
    firstMover: 'PLAYER',
    maxRounds: 1,
    units: [
      ...enemySlots.map((slot) => noopUnit(`e${slot}`, 'ENEMY', slot, { maxHp: 5000 })),
      makeUnit('p4', 'PLAYER', 4, {
        maxHp: 5000,
        atk: 150,
        speed: 100,
        normalSkill: casterSkill,
      }),
    ],
  };
}

function expectOnlyEnemiesDamaged(report: BattleReport, allEnemyIds: string[], expectedTargets: string[]) {
  for (const id of allEnemyIds) {
    const unit = finalUnit(report, id);
    if (expectedTargets.includes(id)) {
      expect(unit.hp, `${id} 应受伤`).toBeLessThan(unit.maxHp);
      expect(unit.hp, `${id} 不应被击杀`).toBeGreaterThan(0);
    } else {
      expect(unit.hp, `${id} 不应受到伤害`).toBe(unit.maxHp);
    }
  }
}

const fullGridCases: Array<{ label: string; skill: BattleSkill; expectedTargets: string[] }> = [
  {
    label: 'SINGLE_FRONT：命中施法者同路（lane1）最前存活敌人 e1',
    skill: makeSkill('p4_normal', { range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 0.1 }),
    expectedTargets: ['e1'],
  },
  {
    label: 'SINGLE_BACK：命中施法者同路最靠后存活敌人 e7',
    skill: makeSkill('p4_normal', { range: 'SINGLE_BACK', damageType: 'PHYSICAL', multiplier: 0.1 }),
    expectedTargets: ['e7'],
  },
  {
    label: 'RANK：只打主目标所在横排 rank0（e0/e1/e2），不打其它排',
    skill: makeSkill('p4_normal', { range: 'RANK', damageType: 'PHYSICAL', multiplier: 0.1 }),
    expectedTargets: ['e0', 'e1', 'e2'],
  },
  {
    label: 'LANE：只打主目标所在纵列 lane1（e1/e4/e7），不打其它路',
    skill: makeSkill('p4_normal', { range: 'LANE', damageType: 'PHYSICAL', multiplier: 0.1 }),
    expectedTargets: ['e1', 'e4', 'e7'],
  },
  {
    label: 'ALL：命中敌方全体 e0..e8，不碰友方',
    skill: makeSkill('p4_normal', { range: 'ALL', damageType: 'PHYSICAL', multiplier: 0.1 }),
    expectedTargets: ['e0', 'e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'],
  },
  {
    label: 'RANK + maxTargets=2：按 slot 升序截断为 e0/e1',
    skill: makeSkill('p4_normal', {
      range: 'RANK',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      maxTargets: 2,
    }),
    expectedTargets: ['e0', 'e1'],
  },
  {
    label: 'LANE + maxTargets=2：按 slot 升序截断为 e1/e4',
    skill: makeSkill('p4_normal', {
      range: 'LANE',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      maxTargets: 2,
    }),
    expectedTargets: ['e1', 'e4'],
  },
  {
    label: 'ALL + maxTargets=3：按 slot 升序截断为 e0/e1/e2',
    skill: makeSkill('p4_normal', {
      range: 'ALL',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      maxTargets: 3,
    }),
    expectedTargets: ['e0', 'e1', 'e2'],
  },
];

describe('九宫格目标选择（slot = rank*3 + lane，施法者 p4：rank1/lane1）', () => {
  it.each(fullGridCases)('满编九宫格：$label', ({ skill, expectedTargets }) => {
    const report = runBattle(fullGridInput(skill));
    const action = actionOf(report, 1, 'p4');
    expect(action.actionType).toBe('NORMAL_ATTACK');
    expect(action.targetIds).toEqual(expectedTargets);
    expect(damageEventsOf(action).map((event) => event.targetId)).toEqual(expectedTargets);
    expectOnlyEnemiesDamaged(
      report,
      Array.from({ length: 9 }, (_, slot) => `e${slot}`),
      expectedTargets,
    );
    // 所有友方（包括施法者自己）都不应掉血
    for (let slot = 0; slot < 9; slot += 1) {
      expect(finalUnit(report, `p${slot}`).hp).toBe(5000);
    }
  });

  const sparseCases: Array<{ label: string; skill: BattleSkill; enemySlots: number[]; expectedTargets: string[] }> = [
    {
      label: '同路前排空缺（无 rank0）：SINGLE_FRONT 回退同路中排 e4',
      skill: makeSkill('p4_normal', { range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [4, 5, 6, 7],
      expectedTargets: ['e4'],
    },
    {
      label: '同路前排空缺：SINGLE_BACK 取同路最后排 e7',
      skill: makeSkill('p4_normal', { range: 'SINGLE_BACK', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [4, 5, 6, 7],
      expectedTargets: ['e7'],
    },
    {
      label: '施法者同路全空：SINGLE_FRONT 按 lane0→2 每路 rank0→2 扫描，命中 lane0 的 e3（rank1）而非 lane2 的 e2（rank0）',
      skill: makeSkill('p4_normal', { range: 'SINGLE_FRONT', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [2, 3, 6],
      expectedTargets: ['e3'],
    },
    {
      label: '施法者同路全空：SINGLE_BACK 按 lane0→2 每路 rank2→0 扫描，命中 lane0 的 e6',
      skill: makeSkill('p4_normal', { range: 'SINGLE_BACK', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [2, 3, 6],
      expectedTargets: ['e6'],
    },
    {
      label: '施法者同路全空：RANK 以回退主目标 e3(rank1) 定排，只打 rank1 的 e3/e5',
      skill: makeSkill('p4_normal', { range: 'RANK', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [2, 3, 5, 6],
      expectedTargets: ['e3', 'e5'],
    },
    {
      label: '施法者同路全空：LANE 以回退主目标 e3(lane0) 定路，只打 lane0 的 e3/e6',
      skill: makeSkill('p4_normal', { range: 'LANE', damageType: 'PHYSICAL', multiplier: 0.1 }),
      enemySlots: [2, 3, 5, 6],
      expectedTargets: ['e3', 'e6'],
    },
  ];

  it.each(sparseCases)('稀疏阵型/空前排回退：$label', ({ skill, enemySlots, expectedTargets }) => {
    const report = runBattle(sparseInput(skill, enemySlots));
    const action = actionOf(report, 1, 'p4');
    expect(action.targetIds).toEqual(expectedTargets);
    expect(damageEventsOf(action).map((event) => event.targetId)).toEqual(expectedTargets);
    expectOnlyEnemiesDamaged(
      report,
      enemySlots.map((slot) => `e${slot}`),
      expectedTargets,
    );
    expect(finalUnit(report, 'p4').hp).toBe(5000);
  });
});

function supportAllInput(supportSkill: BattleSkill): BattleInput {
  return {
    mode: 'PVE',
    seed: 2100,
    firstMover: 'PLAYER',
    maxRounds: 1,
    units: [
      noopUnit('p0', 'PLAYER', 0, { maxHp: 1000, speed: 10 }),
      noopUnit('p1', 'PLAYER', 1, { maxHp: 1000, speed: 10 }),
      makeUnit('p4', 'PLAYER', 4, {
        maxHp: 1000,
        atk: 100,
        speed: 5,
        normalSkill: supportSkill,
      }),
      makeUnit('e0', 'ENEMY', 0, {
        maxHp: 1000,
        atk: 300,
        speed: 30,
        normalSkill: makeSkill('e0_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
        }),
      }),
    ],
  };
}

function supportMaxTargetsInput(supportSkill: BattleSkill): BattleInput {
  return {
    mode: 'PVE',
    seed: 2101,
    firstMover: 'PLAYER',
    maxRounds: 1,
    units: [
      noopUnit('p0', 'PLAYER', 0, { maxHp: 1000, speed: 10 }),
      noopUnit('p1', 'PLAYER', 1, { maxHp: 1000, speed: 10 }),
      makeUnit('p4', 'PLAYER', 4, {
        maxHp: 1000,
        atk: 100,
        speed: 5,
        normalSkill: supportSkill,
      }),
      // e0 中伤 p0（约 15%，缺口 >100），e1 重伤 p1（约 50%）
      makeUnit('e0', 'ENEMY', 0, {
        maxHp: 1000,
        atk: 150,
        speed: 30,
        normalSkill: makeSkill('e0_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
        }),
      }),
      makeUnit('e1', 'ENEMY', 1, {
        maxHp: 1000,
        atk: 500,
        speed: 29,
        normalSkill: makeSkill('e1_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
        }),
      }),
    ],
  };
}

describe('HEAL_ALLY / BUFF_ALLY 友方目标选择', () => {
  it('HEAL_ALLY：作用于全体存活友方（按 slot 升序），只对受伤友方产生治疗事件，不伤敌', () => {
    const healSkill = makeSkill('p4_normal', {
      range: 'HEAL_ALLY',
      damageType: 'HEAL',
      multiplier: 1,
    });
    const report = runBattle(supportAllInput(healSkill));
    const action = actionOf(report, 1, 'p4');
    expect(action.targetIds).toEqual(['p0', 'p1', 'p4']);
    expect(action.targetIds).not.toContain('e0');
    expect(damageEventsOf(action)).toEqual([]);

    const heals = healEventsOf(action);
    expect(heals).toHaveLength(1);
    expect(heals[0]).toMatchObject({ sourceId: 'p4', targetId: 'p0', amount: 100 });
    expect(heals[0]!.hpAfter).toBe(finalUnit(report, 'p0').hp);

    // 前置：e0 先手打伤 p0；治疗 +100 后 p0 仍低于满血；p1/p4 满血无过量治疗事件
    expect(finalUnit(report, 'p0').hp).toBe(1000 - report.summary.enemyTotalDamage + 100);
    expect(finalUnit(report, 'p0').hp).toBeLessThan(1000);
    expect(finalUnit(report, 'p1').hp).toBe(1000);
    expect(finalUnit(report, 'p4').hp).toBe(1000);
    // 敌方未被治疗技能伤害
    expect(finalUnit(report, 'e0').hp).toBe(1000);
    expect(report.summary.playerTotalDamage).toBe(0);
  });

  it('BUFF_ALLY：加攻+护盾只施加给全体存活友方，敌方无 Buff 且不掉血', () => {
    const buffSkill = makeSkill('p4_normal', {
      range: 'BUFF_ALLY',
      damageType: 'NONE',
      multiplier: 0,
      effects: [
        { buffType: 'ATK_UP', target: 'ENEMY', value: 0.3, duration: 2, chance: 1 },
        { buffType: 'SHIELD', target: 'ENEMY', value: 0.2, duration: 2, chance: 1 },
      ],
    });
    const report = runBattle(supportAllInput(buffSkill));
    const action = actionOf(report, 1, 'p4');
    expect(action.targetIds).toEqual(['p0', 'p1', 'p4']);
    expect(action.targetIds).not.toContain('e0');
    expect(damageEventsOf(action)).toEqual([]);
    expect(healEventsOf(action)).toEqual([]);

    const applied = buffAppliedEventsOf(action);
    expect(applied).toHaveLength(6);
    expect(applied.map((event) => `${event.targetId}:${event.buffType}`)).toEqual([
      'p0:ATK_UP',
      'p0:SHIELD',
      'p1:ATK_UP',
      'p1:SHIELD',
      'p4:ATK_UP',
      'p4:SHIELD',
    ]);
    expect(applied.every((event) => event.sourceId === 'p4')).toBe(true);

    for (const allyId of ['p0', 'p1', 'p4']) {
      const buffs = finalUnit(report, allyId).buffs;
      const atkUp = buffs.find((buff) => buff.buffType === 'ATK_UP');
      const shield = buffs.find((buff) => buff.buffType === 'SHIELD');
      // 持续时间按目标自己的回合计数：施法者自己的本回合法术不立即衰减，
      // 还未行动的友军也尚未承受衰减，所以首回合结束时三者都还剩 2 回合。
      expect(atkUp).toMatchObject({ value: 0.3, remainingTurns: 2, sourceId: 'p4' });
      expect(shield).toMatchObject({ value: 0.2, shieldAmount: 200, remainingTurns: 2, sourceId: 'p4' });
    }
    const enemy = finalUnit(report, 'e0');
    expect(enemy.hp).toBe(1000);
    expect(enemy.buffs).toEqual([]);
    expect(report.summary.playerTotalDamage).toBe(0);
  });

  it.each([
    {
      label: 'HEAL_ALLY',
      skill: makeSkill('p4_normal', {
        range: 'HEAL_ALLY',
        damageType: 'HEAL',
        multiplier: 1,
        maxTargets: 1,
      }),
    },
    {
      label: 'BUFF_ALLY',
      skill: makeSkill('p4_normal', {
        range: 'BUFF_ALLY',
        damageType: 'NONE',
        multiplier: 0,
        maxTargets: 1,
        effects: [{ buffType: 'ATK_UP', target: 'ENEMY', value: 0.3, duration: 2, chance: 1 }],
      }),
    },
  ])('$label + maxTargets=1：按当前血量百分比从低到高选人（选重伤的 p1 而非 slot 更小的 p0）', ({ skill }) => {
    const report = runBattle(supportMaxTargetsInput(skill));
    const p0 = finalUnit(report, 'p0');
    const p1 = finalUnit(report, 'p1');
    expect(p0.hp).toBeLessThan(1000); // 轻伤
    expect(p1.hp).toBeLessThan(1000); // 重伤
    expect(p1.hp / p1.maxHp).toBeLessThan(p0.hp / p0.maxHp);

    const action = actionOf(report, 1, 'p4');
    expect(action.targetIds).toEqual(['p1']);
    if (skill.damageType === 'HEAL') {
      const heals = healEventsOf(action);
      expect(heals).toHaveLength(1);
      expect(heals[0]).toMatchObject({ targetId: 'p1', amount: 100 });
      // p0 未被选中治疗，仍保持 e0 造成的伤害
      const e0Damage = damageEventsOf(actionOf(report, 1, 'e0'))[0]!.amount;
      expect(finalUnit(report, 'p0').hp).toBe(1000 - e0Damage);
    } else {
      const applied = buffAppliedEventsOf(action);
      expect(applied).toHaveLength(1);
      expect(applied[0]).toMatchObject({ targetId: 'p1', buffType: 'ATK_UP', value: 0.3 });
      expect(finalUnit(report, 'p0').buffs).toEqual([]);
      expect(finalUnit(report, 'p4').buffs).toEqual([]);
      expect(finalUnit(report, 'p1').buffs.map((buff) => buff.buffType)).toEqual(['ATK_UP']);
    }
    // 敌方不受伤也不吃 Buff
    expect(finalUnit(report, 'e0').hp).toBe(1000);
    expect(finalUnit(report, 'e1').hp).toBe(1000);
    expect(finalUnit(report, 'e0').buffs).toEqual([]);
    expect(finalUnit(report, 'e1').buffs).toEqual([]);
    expect(report.summary.playerTotalDamage).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* 5. 完整伤害流水线                                                           */
/* -------------------------------------------------------------------------- */

function duelInput(
  attackerOverrides: Partial<BattleUnitSnapshot>,
  defenderOverrides: Partial<BattleUnitSnapshot>,
  extra: Partial<BattleInput> = {},
): BattleInput {
  return {
    mode: 'PVE',
    seed: 424242,
    firstMover: 'PLAYER',
    maxRounds: 1,
    units: [
      makeUnit('atk', 'PLAYER', 0, {
        speed: 20,
        atk: 100,
        def: 0,
        critRate: 0,
        critDamage: 2.5,
        blockRate: 0,
        dodgeRate: 0,
        normalSkill: makeSkill('atk_normal', {
          range: 'SINGLE_FRONT',
          damageType: 'PHYSICAL',
          multiplier: 1,
        }),
        ...attackerOverrides,
      }),
      makeUnit('def', 'ENEMY', 0, {
        speed: 10,
        atk: 0,
        maxHp: 500,
        def: 0,
        normalSkill: noopSkill('def_normal'),
        ...defenderOverrides,
      }),
    ],
    ...extra,
  };
}

describe('伤害流水线：闪避/暴击/格挡/增免伤/护盾/最小伤害/致死', () => {
  it('暴击：critRate=1 保证必暴，同 seed 下暴击伤害按 critDamage=2.5 放大', () => {
    const normalReport = runBattle(duelInput({}, { maxHp: 500 }));
    const critReport = runBattle(duelInput({ critRate: 1 }, { maxHp: 500 }));
    const normal = damageEventsOf(actionOf(normalReport, 1, 'atk'))[0]!;
    const crit = damageEventsOf(actionOf(critReport, 1, 'atk'))[0]!;

    expect(normal.critical).toBe(false);
    expect(crit.critical).toBe(true);
    // 基础伤害 = 100*1 - 0*0.5 = 100；浮动 0.95..1.05
    expect(normal.amount).toBeGreaterThanOrEqual(Math.floor(100 * 0.95));
    expect(normal.amount).toBeLessThanOrEqual(Math.floor(100 * 1.05));
    // 暴击 = 100 * 2.5 * 浮动
    expect(crit.amount).toBeGreaterThanOrEqual(Math.floor(100 * 2.5 * 0.95));
    expect(crit.amount).toBeLessThanOrEqual(Math.floor(100 * 2.5 * 1.05));
    expect(crit.amount).toBeGreaterThan(normal.amount * 2);
    expect(crit.hpDamage).toBe(crit.amount);
    expect(crit.hpAfter).toBe(500 - crit.amount);
    expect(finalUnit(critReport, 'def').hp).toBe(500 - crit.amount);
  });

  it('格挡：blockRate=1 保证必格挡，同 seed 伤害恰好减半（向下取整）', () => {
    const normalReport = runBattle(duelInput({}, { maxHp: 500, blockRate: 0 }));
    const blockedReport = runBattle(duelInput({}, { maxHp: 500, blockRate: 1 }));
    const normal = damageEventsOf(actionOf(normalReport, 1, 'atk'))[0]!;
    const blocked = damageEventsOf(actionOf(blockedReport, 1, 'atk'))[0]!;

    expect(normal.blocked).toBe(false);
    expect(blocked.blocked).toBe(true);
    expect(normal.amount).toBeGreaterThanOrEqual(Math.floor(100 * 0.95));
    expect(blocked.amount).toBeGreaterThan(0);
    // 同 seed 且 0/1 概率不消耗 RNG：base=100 → blocked=floor(base*0.5*variance)=floor(normal/2)
    expect(blocked.amount).toBe(Math.floor(normal.amount / 2));
    expect(blocked.hpDamage).toBe(blocked.amount);
    expect(finalUnit(blockedReport, 'def').hp).toBe(500 - blocked.amount);
  });

  it('闪避：dodgeRate=1 保证必闪避，不产生伤害/不回怒/不触发受击回怒', () => {
    const report = runBattle(duelInput({ initRage: 0 }, { maxHp: 500, dodgeRate: 1, initRage: 0 }));
    const atkAction = actionOf(report, 1, 'atk');
    expect(atkAction.actionType).toBe('NORMAL_ATTACK');
    expect(atkAction.targetIds).toEqual(['def']);
    expect(atkAction.events.map((event) => event.kind)).toEqual(['DODGE']);
    expect(atkAction.events[0]).toEqual({ kind: 'DODGE', sourceId: 'atk', targetId: 'def' });
    expect(atkAction.actorRageAfter).toBe(0);
    expect(damageEventsOf(actionOf(report, 1, 'def'))).toEqual([]);
    // 受击者没有 HIT_TAKEN；其行动只有自己的 NONE 普攻 +50
    expect(rageEventsOf(actionOf(report, 1, 'def'))).toEqual([
      { kind: 'RAGE_CHANGED', targetId: 'def', amount: 50, rageAfter: 50, reason: 'NORMAL_ATTACK' },
    ]);
    expect(report.summary.playerTotalDamage).toBe(0);
    expect(finalUnit(report, 'def').hp).toBe(500);
    expect(finalUnit(report, 'atk').rage).toBe(0);
  });

  it('护盾：先扣护盾再扣血——全额吸收时 hpDamage=0，部分吸收时剩余伤害才扣血', () => {
    // 全额吸收：护盾 = floor(1000*0.3)=300，攻击伤害约 95..104
    const fullReport = runBattle(
      duelInput({ atk: 100 }, { maxHp: 1000, passiveSkills: [shieldPassive('def_passive_shield', 0.3)] }),
    );
    expect(fullReport.setupEvents).toContainEqual({
      kind: 'BUFF_APPLIED',
      sourceId: 'def',
      targetId: 'def',
      buffType: 'SHIELD',
      value: 0.3,
      duration: 0,
    });
    const fullDamage = damageEventsOf(actionOf(fullReport, 1, 'atk'))[0]!;
    expect(fullDamage.amount).toBeGreaterThanOrEqual(Math.floor(100 * 0.95));
    expect(fullDamage.amount).toBeLessThanOrEqual(Math.floor(100 * 1.05));
    expect(fullDamage.shieldAbsorbed).toBe(fullDamage.amount);
    expect(fullDamage.hpDamage).toBe(0);
    expect(fullDamage.hpAfter).toBe(1000);
    expect(fullDamage.killed).toBe(false);
    expect(fullDamage.shieldAbsorbed + fullDamage.hpDamage).toBe(fullDamage.amount);
    expect(finalUnit(fullReport, 'def').hp).toBe(1000);
    const remainingShield = finalUnit(fullReport, 'def').buffs.find((buff) => buff.buffType === 'SHIELD');
    expect(remainingShield?.shieldAmount).toBe(300 - fullDamage.amount);
    // 累计伤害统计的是结算护盾前最终伤害
    expect(fullReport.summary.playerTotalDamage).toBe(fullDamage.amount);

    // 部分吸收：护盾 = floor(500*0.1)=50，攻击 atk=200 → 伤害约 190..210 > 50
    const partialReport = runBattle(
      duelInput({ atk: 200 }, { maxHp: 500, passiveSkills: [shieldPassive('def_passive_shield', 0.1)] }),
    );
    const partialDamage = damageEventsOf(actionOf(partialReport, 1, 'atk'))[0]!;
    expect(partialDamage.amount).toBeGreaterThanOrEqual(Math.floor(200 * 0.95));
    expect(partialDamage.amount).toBeLessThanOrEqual(Math.floor(200 * 1.05));
    expect(partialDamage.amount).toBeGreaterThan(50);
    expect(partialDamage.shieldAbsorbed).toBe(50);
    expect(partialDamage.hpDamage).toBe(partialDamage.amount - 50);
    expect(partialDamage.hpAfter).toBe(500 - partialDamage.hpDamage);
    expect(partialDamage.killed).toBe(false);
    expect(partialDamage.shieldAbsorbed + partialDamage.hpDamage).toBe(partialDamage.amount);
    expect(finalUnit(partialReport, 'def').hp).toBe(500 - partialDamage.hpDamage);
    // 护盾耗尽后从 Buff 列表移除
    expect(finalUnit(partialReport, 'def').buffs.some((buff) => buff.buffType === 'SHIELD')).toBe(false);
    expect(partialReport.summary.playerTotalDamage).toBe(partialDamage.amount);
  });

  it('增免伤/暴击/格挡/浮动/护盾全链路组合：按 DESIGN.md 3.3 公式计算并结算', () => {
    // base = max(1, 200*1 - 100*0.5) = 150
    // * (1 + dmgBonus 0.2 - dmgReduction 0.5) = 150 * 0.7 = 105
    // → crit*2=210 → block*0.5=105 → variance 0.95..1.05 → [99.75, 110.25)
    // → floor ∈ [99, 110]；护盾 = floor(1000*0.02)=20
    const report = runBattle(
      duelInput(
        {
          atk: 200,
          dmgBonus: 0.2,
          critRate: 1,
          critDamage: 2,
          normalSkill: makeSkill('atk_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        },
        {
          maxHp: 1000,
          def: 100,
          dmgReduction: 0.5,
          blockRate: 1,
          passiveSkills: [shieldPassive('def_passive_shield', 0.02)],
        },
      ),
    );
    const damage = damageEventsOf(actionOf(report, 1, 'atk'))[0]!;
    expect(damage.critical).toBe(true);
    expect(damage.blocked).toBe(true);
    expect(damage.amount).toBeGreaterThanOrEqual(99);
    expect(damage.amount).toBeLessThanOrEqual(110);
    expect(damage.shieldAbsorbed).toBe(20);
    expect(damage.hpDamage).toBe(damage.amount - 20);
    expect(damage.hpAfter).toBe(1000 - damage.hpDamage);
    expect(damage.shieldAbsorbed + damage.hpDamage).toBe(damage.amount);
    expect(damage.killed).toBe(false);
    expect(finalUnit(report, 'def').hp).toBe(1000 - damage.hpDamage);
    expect(finalUnit(report, 'def').buffs.some((buff) => buff.buffType === 'SHIELD')).toBe(false);
  });

  it('增伤与免伤在同一乘区相加合并（非相乘），与 DESIGN.md 3.3 公式一致', () => {
    // base = 200*1 - 100*0.5 = 150；150 * (1 + 0.2 - 0.5) = 105
    // variance 0.95..1.05 → [99.75, 110.25) → floor ∈ [99, 110]；
    // 若错误地相乘：150*1.2*0.5=90 → [85, 94]，本断言可精确区分两种口径。
    const report = runBattle(
      duelInput(
        { atk: 200, dmgBonus: 0.2 },
        { maxHp: 1000, def: 100, dmgReduction: 0.5 },
      ),
    );
    const damage = damageEventsOf(actionOf(report, 1, 'atk'))[0]!;
    expect(damage.critical).toBe(false);
    expect(damage.blocked).toBe(false);
    expect(damage.amount).toBeGreaterThanOrEqual(99);
    expect(damage.amount).toBeLessThanOrEqual(110);
  });

  it('群攻技能附带的 SELF/ALLY 效果每个动作只结算一次，不随命中目标数重复叠盾', () => {
    const multihitSkill = makeSkill('atk_all_with_shield', {
      range: 'ALL',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [
        { buffType: 'SHIELD', target: 'SELF', value: 0.1, duration: 2, chance: 1 },
        { buffType: 'ATK_UP', target: 'ALLY', value: 0.2, duration: 2, chance: 1 },
      ],
    });
    const report = runBattle({
      mode: 'PVE',
      seed: 1,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('atk', 'PLAYER', 0, { maxHp: 1000, atk: 100, speed: 20, normalSkill: multihitSkill }),
        makeUnit('ally', 'PLAYER', 1, { maxHp: 1000, atk: 0, speed: 1, normalSkill: noopSkill('ally_normal') }),
        makeUnit('e1', 'ENEMY', 0, { maxHp: 5000, atk: 0, speed: 1, normalSkill: noopSkill('e1_normal') }),
        makeUnit('e2', 'ENEMY', 1, { maxHp: 5000, atk: 0, speed: 1, normalSkill: noopSkill('e2_normal') }),
      ],
    });
    const atkAction = actionOf(report, 1, 'atk');
    expect(damageEventsOf(atkAction)).toHaveLength(2);
    const shieldEvents = buffAppliedEventsOf(atkAction).filter((event) => event.buffType === 'SHIELD');
    expect(shieldEvents).toHaveLength(1);
    const shields = finalUnit(report, 'atk').buffs.filter((buff) => buff.buffType === 'SHIELD');
    // 只应有一面 10% 最大生命（100）的护盾，而不是每个命中目标叠一面（200）。
    expect(shields).toHaveLength(1);
    expect(shields[0]!.shieldAmount).toBe(100);
    // ALLY 效果一次作用于两名存活友军，同样不随敌方命中数放大。
    const atkUpEvents = buffAppliedEventsOf(atkAction).filter((event) => event.buffType === 'ATK_UP');
    expect(atkUpEvents).toHaveLength(2);
    expect(new Set(atkUpEvents.map((event) => event.targetId))).toEqual(new Set(['atk', 'ally']));
  });

  it('最小伤害：极端高防 + 95% 免伤 + 必暴下，未闪避且无盾命中仍至少造成 1 点伤害', () => {
    const report = runBattle(
      duelInput(
        {
          atk: 1,
          critRate: 1,
          critDamage: 2,
          normalSkill: makeSkill('atk_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        { maxHp: 100, def: 10000, dmgReduction: 0.95, dodgeRate: 0, blockRate: 0 },
      ),
    );
    const damage = damageEventsOf(actionOf(report, 1, 'atk'))[0]!;
    expect(damage.critical).toBe(true);
    expect(damage.blocked).toBe(false);
    expect(damage.amount).toBe(1);
    expect(damage.shieldAbsorbed).toBe(0);
    expect(damage.hpDamage).toBe(1);
    expect(damage.hpAfter).toBe(99);
    expect(damage.killed).toBe(false);
    expect(finalUnit(report, 'def').hp).toBe(99);
    expect(report.summary.playerTotalDamage).toBe(1);
  });

  it('1 血单位被命中必死：hpDamage 受当前生命封顶，killed=true 且立即终止战斗', () => {
    const report = runBattle(duelInput({ atk: 100 }, { maxHp: 1, def: 0, dodgeRate: 0, blockRate: 0 }));
    expect(report.rounds).toHaveLength(1);
    expect(report.rounds[0]!.actions.map((action) => action.actorId)).toEqual(['atk']);
    const damage = damageEventsOf(actionOf(report, 1, 'atk'))[0]!;
    expect(damage.amount).toBeGreaterThan(1); // 结算护盾前最终伤害仍为完整伤害
    expect(damage.hpDamage).toBe(1); // 实际扣血不超过剩余生命
    expect(damage.killed).toBe(true);
    expect(damage.hpAfter).toBe(0);
    const def = finalUnit(report, 'def');
    expect(def.hp).toBe(0);
    expect(def.alive).toBe(false);
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.enemySurvivors).toBe(0);
    expect(report.summary.outcomeReason).toBe('ANNIHILATION');
    expect(report.summary.roundsPlayed).toBe(1);
    expect(report.summary.stars).toBe(3);
    expect(report.summary.playerTotalDamage).toBe(damage.amount);
  });
});

/* -------------------------------------------------------------------------- */
/* 5b. 眩晕与 DOT（回合时机）                                                  */
/* -------------------------------------------------------------------------- */

describe('控制与持续伤害：STUN 跳过行动，DOT 在行动者回合开始时结算', () => {
  it('眩晕：被施加 STUN 的单位跳过本次行动（STUN_SKIP / STUN_SKIPPED），不出手不回怒', () => {
    const stunSkill = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'STUN', target: 'ENEMY', value: 0, duration: 1, chance: 1 }],
    });
    const report = runBattle(
      duelInput(
        {
          speed: 30,
          initRage: 50,
          normalSkill: stunSkill,
          // 第 2 回合改为释放不带眩晕的绝技，避免再次施加 STUN 干扰断言
          ultimateSkill: makeSkill('atk_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        {
          speed: 20,
          maxHp: 1000,
          atk: 200,
          initRage: 0,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        },
      ),
    );
    const atkAction = actionOf(report, 1, 'atk');
    const hit = damageEventsOf(atkAction)[0]!;
    expect(hit.killed).toBe(false);

    const defAction = actionOf(report, 1, 'def');
    expect(defAction.actionType).toBe('STUN_SKIP');
    expect(defAction.skillId).toBeNull();
    expect(defAction.skillName).toBeNull();
    expect(defAction.targetIds).toEqual([]);
    expect(defAction.events.map((event) => event.kind)).toEqual(['STUN_SKIPPED', 'BUFF_EXPIRED']);
    expect(defAction.events[0]).toEqual({ kind: 'STUN_SKIPPED', actorId: 'def' });
    expect(defAction.actorHpAfter).toBe(1000 - hit.amount);
    expect(defAction.actorRageAfter).toBe(25); // 只吃了受击 +25
    // def 没有出手，atk 满血；duration=1 的 STUN 在回合末到期，只跳过这一次行动
    expect(finalUnit(report, 'atk').hp).toBe(1000);
    expect(finalUnit(report, 'def').buffs.map((buff) => buff.buffType)).toEqual([]);
    expect(report.summary.enemyTotalDamage).toBe(0);
  });

  it('眩晕 duration=1 只跳过 1 次行动：第 2 回合目标恢复行动', () => {
    const stunSkill = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'STUN', target: 'ENEMY', value: 0, duration: 1, chance: 1 }],
    });
    const report = runBattle(
      duelInput(
        {
          speed: 30,
          initRage: 50,
          normalSkill: stunSkill,
          // 第 2 回合改为释放不带眩晕的绝技，避免再次施加 STUN 干扰断言
          ultimateSkill: makeSkill('atk_ultimate', {
            type: 'ULTIMATE',
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 0.1,
          }),
        },
        {
          speed: 20,
          maxHp: 1000,
          atk: 200,
          initRage: 0,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        },
        { maxRounds: 2 },
      ),
    );
    expect(actionOf(report, 1, 'def').actionType).toBe('STUN_SKIP');
    expect(actionOf(report, 2, 'def').actionType).toBe('NORMAL_ATTACK');
  });

  it('DOT 非致死：在受影响单位的行动开始时先于其出手扣血，并计入来源方累计伤害', () => {
    const dotSkill = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'BURN_DOT', target: 'ENEMY', value: 0.5, duration: 1, chance: 1 }],
    });
    const report = runBattle(
      duelInput(
        { speed: 30, atk: 100, normalSkill: dotSkill },
        {
          speed: 20,
          maxHp: 1000,
          atk: 200,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        },
      ),
    );
    const atkAction = actionOf(report, 1, 'atk');
    const hit = damageEventsOf(atkAction)[0]!;
    const defAction = actionOf(report, 1, 'def');

    // 行动帧第一条事件是 DOT 扣血，随后才是 def 的普攻
    expect(defAction.events[0]?.kind).toBe('DOT');
    const dot = dotEventsOf(defAction)[0]!;
    expect(dot).toEqual({
      kind: 'DOT',
      sourceId: 'atk',
      targetId: 'def',
      buffType: 'BURN_DOT',
      amount: 50, // floor(atk 100 * value 0.5)
      hpAfter: 1000 - hit.amount - 50,
      killed: false,
    });
    expect(defAction.actionType).toBe('NORMAL_ATTACK');
    expect(defAction.actorHpAfter).toBe(1000 - hit.amount - 50);
    expect(finalUnit(report, 'def').hp).toBe(1000 - hit.amount - 50);
    // 来源方累计伤害 = 普攻最终伤害 + DOT 跳伤
    expect(report.summary.playerTotalDamage).toBe(hit.amount + 50);
    expect(report.summary.enemyTotalDamage).toBeGreaterThan(0);
  });

  it('DOT 致死：行动开始时 DOT 扣血致死 → DEFEATED_BY_DOT，不再行动，战斗立即结束', () => {
    const dotSkill = makeSkill('atk_normal', {
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 0.1,
      effects: [{ buffType: 'BURN_DOT', target: 'ENEMY', value: 0.5, duration: 1, chance: 1 }],
    });
    const report = runBattle({
      mode: 'PVE',
      seed: 424242,
      firstMover: 'PLAYER',
      maxRounds: 3,
      units: [
        makeUnit('atk', 'PLAYER', 0, {
          speed: 30,
          atk: 100,
          maxHp: 500,
          normalSkill: dotSkill,
        }),
        makeUnit('def', 'ENEMY', 0, {
          speed: 20,
          maxHp: 30, // 先吃约 9..10 普攻，再被 50 跳伤 DOT 致死
          atk: 200,
          normalSkill: makeSkill('def_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
      ],
    });
    const atkAction = actionOf(report, 1, 'atk');
    const hit = damageEventsOf(atkAction)[0]!;
    expect(hit.killed).toBe(false);
    expect(hit.hpAfter).toBeGreaterThan(0);

    const defAction = actionOf(report, 1, 'def');
    expect(defAction.actionType).toBe('DEFEATED_BY_DOT');
    expect(defAction.skillId).toBeNull();
    expect(defAction.targetIds).toEqual([]);
    expect(defAction.events.map((event) => event.kind)).toEqual(['DOT', 'BUFF_EXPIRED']);
    const dot = dotEventsOf(defAction)[0]!;
    expect(dot.killed).toBe(true);
    expect(dot.amount).toBe(30 - hit.amount); // 实际扣血受剩余生命封顶
    expect(dot.hpAfter).toBe(0);
    const def = finalUnit(report, 'def');
    expect(def.hp).toBe(0);
    expect(def.alive).toBe(false);
    // 战斗在第 1 回合立即结束，def 没有普攻
    expect(report.rounds).toHaveLength(1);
    expect(report.summary.roundsPlayed).toBe(1);
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.outcomeReason).toBe('ANNIHILATION');
    // 普攻 + DOT 恰好打光 30 血
    expect(report.summary.playerTotalDamage).toBe(30);
  });
});

/* -------------------------------------------------------------------------- */
/* 6. 星级与超时裁决                                                           */
/* -------------------------------------------------------------------------- */

function starFixture(selfDestructCount: 0 | 1 | 2): BattleInput {
  const units: BattleUnitSnapshot[] = [
    makeUnit('a_killer', 'PLAYER', 4, {
      maxHp: 1000,
      atk: 1000,
      speed: 20,
      normalSkill: makeSkill('a_killer_normal', {
        range: 'SINGLE_FRONT',
        damageType: 'PHYSICAL',
        multiplier: 1,
      }),
    }),
    noopUnit('e_victim', 'ENEMY', 4, { maxHp: 100, speed: 1 }),
  ];
  for (let index = 0; index < selfDestructCount; index += 1) {
    const id = `p_sacrifice_${index}`;
    units.push(
      makeUnit(id, 'PLAYER', index, {
        maxHp: 10,
        atk: 1000,
        speed: 30 - index,
        normalSkill: noopSkill(`${id}_normal`),
        passiveSkills: [selfDotPassive(`${id}_passive_dot`)],
      }),
    );
  }
  return { mode: 'PVE', seed: 99, firstMover: 'PLAYER', maxRounds: 2, units };
}

function pureTieInput(options: { firstMover?: BattleSide; seed?: number; maxRounds?: number } = {}): BattleInput {
  return {
    mode: 'PVP',
    seed: options.seed ?? 1234,
    ...(options.firstMover ? { firstMover: options.firstMover } : {}),
    ...(options.maxRounds !== undefined ? { maxRounds: options.maxRounds } : {}),
    units: [
      noopUnit('p_tie', 'PLAYER', 0, { maxHp: 1000, speed: 10 }),
      noopUnit('e_tie', 'ENEMY', 0, { maxHp: 1000, speed: 10 }),
    ],
  };
}

describe('PVE 1–3 星评价阈值与 20 回合超时', () => {
  it.each([
    { deaths: 0 as const, stars: 3, expectedActors: ['a_killer'] },
    { deaths: 1 as const, stars: 2, expectedActors: ['p_sacrifice_0', 'a_killer'] },
    { deaths: 2 as const, stars: 1, expectedActors: ['p_sacrifice_0', 'p_sacrifice_1', 'a_killer'] },
  ])('PVE 玩家胜利且阵亡 $deaths 人 → $stars 星', ({ deaths, stars, expectedActors }) => {
    const report = runBattle(starFixture(deaths));
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.loserSide).toBe('ENEMY');
    expect(report.summary.outcomeReason).toBe('ANNIHILATION');
    expect(report.summary.roundsPlayed).toBe(1);
    expect(report.summary.playerSurvivors).toBe(1);
    expect(report.summary.stars).toBe(stars);
    expect(report.rounds[0]!.actions.map((action) => action.actorId)).toEqual(expectedActors);
    // 自伤 DOT 致死的友方帧
    for (const actorId of expectedActors.filter((id) => id.startsWith('p_sacrifice_'))) {
      const action = actionOf(report, 1, actorId);
      expect(action.actionType).toBe('DEFEATED_BY_DOT');
      expect(action.events.map((event) => event.kind)).toEqual(['DOT']);
    }
  });

  it('PVE 打满默认 20 回合未分胜负判玩家负（0 星，PVE_TIMEOUT）', () => {
    const report = runBattle({
      mode: 'PVE',
      seed: 2025,
      // maxRounds 省略 → 使用默认 20 回合
      units: [
        makeUnit('p_attacker', 'PLAYER', 0, {
          maxHp: 1000,
          atk: 100,
          speed: 20,
          normalSkill: makeSkill('p_attacker_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        makeUnit('e_wall', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 0,
          speed: 10,
          normalSkill: noopSkill('e_wall_normal'),
          // 护盾 1000% = 10000，20 回合合计约 2000 伤害全部被吸收，生命始终 100%
          passiveSkills: [shieldPassive('e_wall_passive_shield', 10)],
        }),
      ],
    });
    expect(DEFAULT_MAX_ROUNDS).toBe(20);
    expect(report.maxRounds).toBe(20);
    expect(report.rounds).toHaveLength(20);
    expect(report.rounds.map((round) => round.round)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(report.summary.roundsPlayed).toBe(20);
    expect(report.summary.outcomeReason).toBe('PVE_TIMEOUT');
    expect(report.summary.winnerSide).toBe('ENEMY');
    expect(report.summary.loserSide).toBe('PLAYER');
    expect(report.summary.stars).toBe(0);
    // 即使玩家先手且累计伤害更高、双方都满血，PVE 超时仍判玩家负
    expect(report.firstMover).toBe('PLAYER');
    expect(report.summary.playerTotalDamage).toBeGreaterThan(0);
    expect(report.summary.enemyTotalDamage).toBe(0);
    expect(report.summary.playerHpPct).toBe(100);
    expect(report.summary.enemyHpPct).toBe(100);
    expect(finalUnit(report, 'e_wall').hp).toBe(1000);
    expect(finalUnit(report, 'p_attacker').hp).toBe(1000);
  });
});

describe('PVP 超时裁决链：存活人数 → 剩余总血量% → 累计总伤害 → firstMover', () => {
  it('第 1 层 存活人数：PLAYER 2 存活 vs ENEMY 1 存活 → PLAYER 胜（PVP_TIMEOUT_SURVIVORS）', () => {
    const report = runBattle({
      mode: 'PVP',
      seed: 3001,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p_striker', 'PLAYER', 0, {
          maxHp: 1000,
          atk: 500,
          speed: 30,
          normalSkill: makeSkill('p_striker_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        noopUnit('p_bench', 'PLAYER', 1, { maxHp: 1000, speed: 1 }),
        noopUnit('e_fragile', 'ENEMY', 0, { maxHp: 100, speed: 10 }),
        noopUnit('e_bench', 'ENEMY', 1, { maxHp: 1000, speed: 1 }),
      ],
    });
    expect(finalUnit(report, 'e_fragile').alive).toBe(false);
    expect(finalUnit(report, 'e_bench').alive).toBe(true);
    expect(report.summary.playerSurvivors).toBe(2);
    expect(report.summary.enemySurvivors).toBe(1);
    expect(report.summary.outcomeReason).toBe('PVP_TIMEOUT_SURVIVORS');
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.loserSide).toBe('ENEMY');
    expect(report.summary.roundsPlayed).toBe(1);

    // 反向：ENEMY 2 存活 vs PLAYER 1 存活 → ENEMY 胜
    const reverse = runBattle({
      mode: 'PVP',
      seed: 3002,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        noopUnit('p_fragile', 'PLAYER', 0, { maxHp: 100, speed: 10 }),
        noopUnit('p_bench', 'PLAYER', 1, { maxHp: 1000, speed: 1 }),
        makeUnit('e_striker', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 500,
          speed: 30,
          normalSkill: makeSkill('e_striker_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        noopUnit('e_bench', 'ENEMY', 1, { maxHp: 1000, speed: 1 }),
      ],
    });
    expect(reverse.summary.playerSurvivors).toBe(1);
    expect(reverse.summary.enemySurvivors).toBe(2);
    expect(reverse.summary.outcomeReason).toBe('PVP_TIMEOUT_SURVIVORS');
    expect(reverse.summary.winnerSide).toBe('ENEMY');
    expect(reverse.summary.loserSide).toBe('PLAYER');
  });

  it('第 2 层 剩余总血量%：存活人数相等时按百分比判胜（原血量更低也可胜），优先于累计伤害', () => {
    const report = runBattle({
      mode: 'PVP',
      seed: 3003,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p_hit', 'PLAYER', 0, {
          maxHp: 100,
          atk: 300,
          speed: 30,
          normalSkill: makeSkill('p_hit_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        makeUnit('e_target', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 10,
          speed: 20,
          normalSkill: makeSkill('e_target_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
      ],
    });
    const pHit = finalUnit(report, 'p_hit');
    const eTarget = finalUnit(report, 'e_target');
    expect(pHit.alive && eTarget.alive).toBe(true);
    expect(report.summary.playerSurvivors).toBe(1);
    expect(report.summary.enemySurvivors).toBe(1);
    // 玩家剩余原血量（约 90）远低于敌方（约 700），但百分比更高（约 90% vs 约 70%）
    expect(pHit.hp).toBeLessThan(eTarget.hp);
    expect(pHit.hp / pHit.maxHp).toBeGreaterThan(eTarget.hp / eTarget.maxHp);
    expect(report.summary.playerHpPct).toBeGreaterThan(report.summary.enemyHpPct);
    expect(report.summary.playerTotalDamage).toBeGreaterThan(report.summary.enemyTotalDamage);
    expect(report.summary.outcomeReason).toBe('PVP_TIMEOUT_HP_PCT');
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.loserSide).toBe('ENEMY');

    // 反向：ENEMY 血量百分比更高 → ENEMY 胜
    const reverse = runBattle({
      mode: 'PVP',
      seed: 3004,
      firstMover: 'ENEMY',
      maxRounds: 1,
      units: [
        makeUnit('p_target', 'PLAYER', 0, {
          maxHp: 1000,
          atk: 10,
          speed: 20,
          normalSkill: makeSkill('p_target_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        makeUnit('e_hit', 'ENEMY', 0, {
          maxHp: 100,
          atk: 300,
          speed: 30,
          normalSkill: makeSkill('e_hit_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
      ],
    });
    expect(reverse.summary.playerSurvivors).toBe(reverse.summary.enemySurvivors);
    expect(reverse.summary.enemyHpPct).toBeGreaterThan(reverse.summary.playerHpPct);
    expect(reverse.summary.outcomeReason).toBe('PVP_TIMEOUT_HP_PCT');
    expect(reverse.summary.winnerSide).toBe('ENEMY');
    expect(reverse.summary.loserSide).toBe('PLAYER');
  });

  it('第 3 层 累计总伤害：存活人数与血量%均相同，护盾吸收的伤害计入来源方累计伤害 → 伤害高者胜', () => {
    // PLAYER 伤害全部被护盾吸收：双方满血、存活 1:1，但 PLAYER 累计伤害 > ENEMY(0)
    const playerWins = runBattle({
      mode: 'PVP',
      seed: 3005,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p_attacker', 'PLAYER', 0, {
          maxHp: 1000,
          atk: 100,
          speed: 20,
          normalSkill: makeSkill('p_attacker_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
        makeUnit('e_bulwark', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 0,
          speed: 10,
          normalSkill: noopSkill('e_bulwark_normal'),
          passiveSkills: [shieldPassive('e_bulwark_passive_shield', 10)],
        }),
      ],
    });
    const damage = damageEventsOf(actionOf(playerWins, 1, 'p_attacker'))[0]!;
    expect(damage.shieldAbsorbed).toBe(damage.amount);
    expect(damage.hpDamage).toBe(0);
    expect(playerWins.summary.playerSurvivors).toBe(1);
    expect(playerWins.summary.enemySurvivors).toBe(1);
    expect(playerWins.summary.playerHpPct).toBe(100);
    expect(playerWins.summary.enemyHpPct).toBe(100);
    expect(finalUnit(playerWins, 'p_attacker').hp).toBe(1000);
    expect(finalUnit(playerWins, 'e_bulwark').hp).toBe(1000);
    expect(playerWins.summary.playerTotalDamage).toBe(damage.amount);
    expect(playerWins.summary.enemyTotalDamage).toBe(0);
    expect(playerWins.summary.outcomeReason).toBe('PVP_TIMEOUT_TOTAL_DAMAGE');
    expect(playerWins.summary.winnerSide).toBe('PLAYER');
    expect(playerWins.summary.loserSide).toBe('ENEMY');

    // 反向：ENEMY 伤害被 PLAYER 护盾全部吸收 → ENEMY 累计伤害更高 → ENEMY 胜
    const enemyWins = runBattle({
      mode: 'PVP',
      seed: 3006,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [
        makeUnit('p_bulwark', 'PLAYER', 0, {
          maxHp: 1000,
          atk: 0,
          speed: 10,
          normalSkill: noopSkill('p_bulwark_normal'),
          passiveSkills: [shieldPassive('p_bulwark_passive_shield', 10)],
        }),
        makeUnit('e_attacker', 'ENEMY', 0, {
          maxHp: 1000,
          atk: 100,
          speed: 20,
          normalSkill: makeSkill('e_attacker_normal', {
            range: 'SINGLE_FRONT',
            damageType: 'PHYSICAL',
            multiplier: 1,
          }),
        }),
      ],
    });
    expect(enemyWins.summary.playerSurvivors).toBe(1);
    expect(enemyWins.summary.enemySurvivors).toBe(1);
    expect(enemyWins.summary.playerHpPct).toBe(100);
    expect(enemyWins.summary.enemyHpPct).toBe(100);
    expect(enemyWins.summary.enemyTotalDamage).toBeGreaterThan(0);
    expect(enemyWins.summary.playerTotalDamage).toBe(0);
    expect(enemyWins.summary.outcomeReason).toBe('PVP_TIMEOUT_TOTAL_DAMAGE');
    expect(enemyWins.summary.winnerSide).toBe('ENEMY');
    expect(enemyWins.summary.loserSide).toBe('PLAYER');
  });

  it('第 4 层 firstMover：双方零输出零伤害、存活/血量/伤害全相同 → 显式 firstMover 方胜（PVP_TIMEOUT_FIRST_MOVER）', () => {
    const enemyFirst = runBattle(pureTieInput({ firstMover: 'ENEMY', maxRounds: 1 }));
    expect(enemyFirst.firstMover).toBe('ENEMY');
    expect(enemyFirst.summary.firstMover).toBe('ENEMY');
    expect(enemyFirst.summary.outcomeReason).toBe('PVP_TIMEOUT_FIRST_MOVER');
    expect(enemyFirst.summary.winnerSide).toBe('ENEMY');
    expect(enemyFirst.summary.loserSide).toBe('PLAYER');
    expect(enemyFirst.summary.playerSurvivors).toBe(1);
    expect(enemyFirst.summary.enemySurvivors).toBe(1);
    expect(enemyFirst.summary.playerHpPct).toBe(100);
    expect(enemyFirst.summary.enemyHpPct).toBe(100);
    expect(enemyFirst.summary.playerTotalDamage).toBe(0);
    expect(enemyFirst.summary.enemyTotalDamage).toBe(0);
    expect(enemyFirst.summary.roundsPlayed).toBe(1);
    expect(firstRoundActorIds(enemyFirst)).toEqual(['e_tie', 'p_tie']);

    const playerFirst = runBattle(pureTieInput({ firstMover: 'PLAYER', maxRounds: 1 }));
    expect(playerFirst.firstMover).toBe('PLAYER');
    expect(playerFirst.summary.outcomeReason).toBe('PVP_TIMEOUT_FIRST_MOVER');
    expect(playerFirst.summary.winnerSide).toBe('PLAYER');
    expect(playerFirst.summary.loserSide).toBe('ENEMY');
    expect(firstRoundActorIds(playerFirst)).toEqual(['p_tie', 'e_tie']);
  });

  it('第 4 层 firstMover：未显式传入时 PVP 同速按 seed 奇偶决定；纯平局可在默认 20 回合后由 firstMover 裁决', () => {
    const evenSeed = runBattle(pureTieInput({ seed: 42, maxRounds: 1 }));
    expect(evenSeed.firstMover).toBe('PLAYER');
    expect(evenSeed.summary.outcomeReason).toBe('PVP_TIMEOUT_FIRST_MOVER');
    expect(evenSeed.summary.winnerSide).toBe('PLAYER');

    const oddSeed = runBattle(pureTieInput({ seed: 43, maxRounds: 1 }));
    expect(oddSeed.firstMover).toBe('ENEMY');
    expect(oddSeed.summary.outcomeReason).toBe('PVP_TIMEOUT_FIRST_MOVER');
    expect(oddSeed.summary.winnerSide).toBe('ENEMY');

    // 默认 maxRounds=20 的纯平局：打满 20 回合后 firstMover 获胜
    const defaultRounds = runBattle(pureTieInput({ firstMover: 'ENEMY', seed: 1 }));
    expect(defaultRounds.maxRounds).toBe(DEFAULT_MAX_ROUNDS);
    expect(defaultRounds.rounds).toHaveLength(20);
    expect(defaultRounds.summary.roundsPlayed).toBe(20);
    expect(defaultRounds.summary.outcomeReason).toBe('PVP_TIMEOUT_FIRST_MOVER');
    expect(defaultRounds.summary.winnerSide).toBe('ENEMY');
    expect(defaultRounds.summary.stars).toBe(0); // 玩家负 → 0 星
  });
});
