import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  IMPLEMENTED_SPECIALITY_EFFECT_KINDS,
  evaluateCampaignCondition,
  formationSlotGridCoord,
  gridCoordOfLocation,
  legacySlotGridCoord,
  locationOfGridCoord,
  resolveFormationGridCoord,
  resolveSpecialityTraits,
  simulateBattle,
  type BattleInput,
  type BattleReport,
  type BattleSide,
  type BattleSkill,
  type BattleSpecialitySnapshot,
  type BattleUnitSnapshot,
} from '../../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const DATA_PATH = resolve(here, '../../../../../data/tables/seed/battle-parity.json');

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

function traitSpeciality(kind: string, params: string[]): BattleSpecialitySnapshot {
  return {
    id: 990001,
    name: kind,
    effects: [{ slot: 1, kind, params }],
    immunities: [],
    startShields: [],
  };
}

function run(input: BattleInput): BattleReport {
  return simulateBattle(input);
}

describe('Wave R2 Ch.01/04：统一 4×4 阵法棋盘坐标', () => {
  it('阵法 location 1..16 与 4×4 行列互转且与天覆阵真实存档对齐', () => {
    expect(locationOfGridCoord(0, 0)).toBe(1);
    expect(locationOfGridCoord(3, 3)).toBe(16);
    expect(gridCoordOfLocation(3)).toEqual({ row: 0, col: 2 });
    expect(gridCoordOfLocation(6)).toEqual({ row: 1, col: 1 });
    // 天覆阵 locations[6] = 3 → 最前排右二格（旧实现误判为 slot 6 → 后排）
    expect(resolveFormationGridCoord('1', 6)).toEqual({ row: 0, col: 2 });
    expect(resolveFormationGridCoord('1', 0)).toEqual({ row: 1, col: 1 });
    // 未知模板/旧敌方槽位回退 3×3 投影，历史行为不变
    expect(resolveFormationGridCoord(undefined, 6)).toEqual(legacySlotGridCoord(6));
    expect(legacySlotGridCoord(6)).toEqual({ row: 2, col: 0 });
    expect(formationSlotGridCoord([4, 3, 2, 5, 9, 13, 12, 15], 0)).toEqual({ row: 0, col: 3 });
  });

  it('战斗报告保留权威 4×4 棋盘坐标，且旧输入不产生额外字段', () => {
    const withGrid = run({
      mode: 'PVE',
      seed: 7,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 6, { gridRow: 0, gridCol: 2 }),
        makeUnit('e', 'ENEMY', 0),
      ],
    });
    expect(withGrid.finalUnits.find((unit) => unit.id === 'p')).toMatchObject({ gridRow: 0, gridCol: 2 });
    expect(withGrid.finalUnits.find((unit) => unit.id === 'e')?.gridRow).toBeUndefined();

    const legacy = run({
      mode: 'PVE',
      seed: 7,
      maxRounds: 1,
      units: [makeUnit('p', 'PLAYER', 0), makeUnit('e', 'ENEMY', 0)],
    });
    expect('gridRow' in legacy.finalUnits[0]!).toBe(false);
  });
});

describe('Wave R2 Ch.01：fatalGuardOnce / 双反击 / 灵兽空技能过滤', () => {
  it('fatalGuardOnce 首次致命伤害保留 1HP，第二次致命伤害正常阵亡', () => {
    const report = run({
      mode: 'PVE',
      seed: 3,
      maxRounds: 2,
      units: [
        makeUnit('p', 'PLAYER', 0, { atk: 5000, speed: 100 }),
        makeUnit('e', 'ENEMY', 0, { maxHp: 100, speed: 1, fatalGuardOnce: true }),
      ],
    });
    const damageEvents = report.rounds.flatMap((round) =>
      round.actions.flatMap((action) =>
        action.events.filter((event) => event.kind === 'DAMAGE' && event.targetId === 'e'),
      ),
    );
    expect(damageEvents.length).toBeGreaterThanOrEqual(2);
    expect(damageEvents[0]).toMatchObject({ killed: false, hpAfter: 1 });
    expect(damageEvents[1]).toMatchObject({ killed: true, hpAfter: 0 });
    expect(report.finalUnits.find((unit) => unit.id === 'e')?.alive).toBe(false);
  });

  it('特技反击与阵型反击合并为单次判定：同一次受击最多反击一次', () => {
    const report = run({
      mode: 'PVE',
      seed: 11,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, {
          atk: 10,
          maxHp: 50000,
          speed: 100,
          normalSkill: makeSkill('p_hit'),
        }),
        makeUnit('e', 'ENEMY', 0, {
          atk: 10,
          maxHp: 50000,
          speed: 1,
          counterRate: 1,
          normalSkill: makeSkill('e_counter'),
          specialities: [traitSpeciality('spec_counter', ['100', '0', '0', '0', '0'])],
        }),
      ],
    });
    const playerAction = report.rounds[0]?.actions.find((action) => action.actorId === 'p');
    const counters = (playerAction?.events ?? [])
      .filter(
        (event) =>
          event.kind === 'DAMAGE' &&
          event.sourceId === 'e' &&
          event.targetId === 'p',
      );
    expect(counters).toHaveLength(1);
  });

  it('灵兽仅轮转有效技能：纯被动空槽不会吞掉施法回合', () => {
    const report = run({
      mode: 'PVE',
      seed: 19,
      maxRounds: 1,
      units: [makeUnit('p', 'PLAYER', 0, { maxHp: 50000 }), makeUnit('e', 'ENEMY', 0, { maxHp: 50000 })],
      spiritBeasts: {
        PLAYER: {
          id: 'spirit:player:1',
          name: '虬龙',
          tier: 1,
          level: 60,
          skills: [
            {
              id: 1,
              skillId: 1,
              name: '守护神术',
              description: '被动',
              skillType: 12,
              quality: 1,
              cost: 1,
              target: 'SELF',
              damageKind: 'NONE',
              flat: 0,
              perLevel: 0,
              attackRatio: 0,
            },
            {
              id: 2,
              skillId: 2,
              name: '龙息',
              description: '固定伤害',
              skillType: 1,
              quality: 1,
              cost: 1,
              target: 'ALL_ENEMY',
              damageKind: 'FIXED',
              flat: 100,
              perLevel: 0,
              attackRatio: 0,
            },
          ],
        },
      },
    });
    expect(report.rounds[0]?.spiritActions).toHaveLength(1);
    expect(report.rounds[0]?.spiritActions?.[0]).toMatchObject({ skillId: 2, slotIndex: 1 });
  });
});

describe('Wave R2 Ch.02：原版特技 effectKind 扩展及确定性回归门禁', () => {
  it('高频 effectKind 解析为运行时特性', () => {
    expect(resolveSpecialityTraits([{ slot: 1, kind: 'spec_hit', params: ['20'] }]).hitDelta).toBeCloseTo(0.2);
    expect(resolveSpecialityTraits([{ slot: 1, kind: 'spec_crit_reduce', params: ['15'] }]).critResistDelta).toBeCloseTo(0.15);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_modify_dam_vs_type', params: ['range', 'physical', '0.7'] }])
        .damageTakenByAttackKind.physical.RANGED,
    ).toBeCloseTo(0.7);
    const dualRangeMelee = resolveSpecialityTraits([
      { slot: 1, kind: 'spec_modify_dam_vs_type', params: ['range', 'physical', '0.4'] },
      { slot: 2, kind: 'spec_modify_dam_vs_type', params: ['melee', 'physical', '0.4'] },
    ]);
    expect(dualRangeMelee.damageTakenByAttackKind.physical.RANGED).toBeCloseTo(0.4);
    expect(dualRangeMelee.damageTakenByAttackKind.physical.MELEE).toBeCloseTo(0.4);
    expect(dualRangeMelee.damageTakenTypeMultiplier.physical).toBe(1);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_modify_dam_vs_school', params: ['3', '1.4'] }])
        .damageVsSchool[3],
    ).toBeCloseTo(1.4);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_modify_dam_vs_school_be_hit', params: ['3', '0.7'] }])
        .damageTakenVsSchool[3],
    ).toBeCloseTo(0.7);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_modify_dam_with_buff', params: ['-1', '100', '90'] }])
        .damageBonusVsNegativePct,
    ).toBeCloseTo(0.9);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_stronger_overtime', params: ['10'] }])
        .overtimeDamagePctPerRound,
    ).toBeCloseTo(0.1);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_stronger_kill_num', params: ['25'] }])
        .damagePerKillPct,
    ).toBeCloseTo(0.25);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_stronger_death_num', params: ['5', '0', 'friend'] }])
        .damagePerAllyDeathPct,
    ).toBeCloseTo(0.05);
    const deathMitigation = resolveSpecialityTraits([
      { slot: 1, kind: 'spec_stronger_death_num', params: ['0', '50'] },
    ]);
    expect(deathMitigation.damagePerAllyDeathPct).toBe(0);
    expect(deathMitigation.damageReductionPerAllyDeathPct).toBeCloseTo(0.5);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_stronger_rage_num', params: ['10'] }])
        .damagePerRagePct,
    ).toBeCloseTo(0.1);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_recover_troop', params: ['5', '8'] }])
        .regenMaxHpPctPerRound,
    ).toBeCloseTo(0.08);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_damage_limit', params: ['fixed', '1888'] }])
        .flatDamageReduceByType.fixed,
    ).toBe(1888);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_damage_limit_by_maxhp', params: ['spell', '20'] }])
        .maxDamagePerHitPct,
    ).toBeCloseTo(0.2);
    expect(resolveSpecialityTraits([{ slot: 1, kind: 'spec_blockbreak', params: [] }]).ignoreBlock).toBe(true);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_recover_after_fatal_hit', params: ['80'] }])
        .selfRevivePct,
    ).toBeCloseTo(0.8);
    expect(
      resolveSpecialityTraits([{ slot: 1, kind: 'spec_modify_damage_crit', params: ['50'] }]),
    ).toMatchObject({ critDelta: 0.5, critDamageAdd: 0.5 });
  });

  it('spec_recover_after_fatal_hit 每场战斗仅自我复活一次', () => {
    const report = run({
      mode: 'PVE',
      seed: 23,
      maxRounds: 3,
      units: [
        makeUnit('p', 'PLAYER', 0, { atk: 5000, speed: 100 }),
        makeUnit('e', 'ENEMY', 0, {
          maxHp: 1000,
          speed: 1,
          specialities: [traitSpeciality('spec_recover_after_fatal_hit', ['80'])],
        }),
      ],
    });
    const enemyDamage = report.rounds.flatMap((round) =>
      round.actions.flatMap((action) =>
        action.events.filter(
          (event) => event.kind === 'DAMAGE' && event.targetId === 'e' && event.sourceId === 'p',
        ),
      ),
    );
    expect(enemyDamage.length).toBeGreaterThanOrEqual(2);
    expect(enemyDamage[0]).toMatchObject({ killed: false, hpAfter: 800 });
    expect(report.finalUnits.find((unit) => unit.id === 'e')?.alive).toBe(false);
  });

  it('spec_damage_limit_by_maxhp 将单段伤害封顶为最大生命比例', () => {
    const report = run({
      mode: 'PVE',
      seed: 29,
      maxRounds: 1,
      units: [
        makeUnit('p', 'PLAYER', 0, { atk: 100000, speed: 100 }),
        makeUnit('e', 'ENEMY', 0, {
          maxHp: 50000,
          speed: 1,
          specialities: [traitSpeciality('spec_damage_limit_by_maxhp', ['20'])],
        }),
      ],
    });
    const hit = report.rounds[0]?.actions
      .flatMap((action) => action.events)
      .find((event) => event.kind === 'DAMAGE' && event.targetId === 'e');
    expect(hit?.kind).toBe('DAMAGE');
    if (hit?.kind === 'DAMAGE') expect(hit.amount).toBeLessThanOrEqual(10000);
  });

  it('spec_blockbreak 作用于攻击方：无视目标 100% 格挡', () => {
    const runWith = (blockbreak: boolean) =>
      run({
        mode: 'PVE',
        seed: 41,
        maxRounds: 1,
        units: [
          makeUnit('p', 'PLAYER', 0, {
            atk: 500,
            speed: 100,
            ...(blockbreak
              ? { specialities: [traitSpeciality('spec_blockbreak', [])] }
              : {}),
          }),
          makeUnit('e', 'ENEMY', 0, { maxHp: 100000, blockRate: 1, speed: 1 }),
        ],
      });
    const hitOf = (report: BattleReport) =>
      report.rounds[0]?.actions
        .flatMap((action) => action.events)
        .find((event) => event.kind === 'DAMAGE' && event.sourceId === 'p' && event.targetId === 'e');
    const normal = hitOf(runWith(false));
    const pierced = hitOf(runWith(true));
    expect(normal?.kind).toBe('DAMAGE');
    expect(pierced?.kind).toBe('DAMAGE');
    if (normal?.kind === 'DAMAGE' && pierced?.kind === 'DAMAGE') {
      expect(normal.blocked).toBe(true);
      expect(pierced.blocked).toBe(false);
      expect(pierced.amount).toBeGreaterThan(normal.amount);
    }
  });

  it('spec_modify_dam_vs_type 仅对匹配的攻击距离类型生效（远程减伤不误伤近战）', () => {
    const targetSpecialities = [
      traitSpeciality('spec_modify_dam_vs_type', ['range', 'physical', '0.4']),
    ];
    const runWith = (attackKind: 'MELEE' | 'RANGED') =>
      run({
        mode: 'PVE',
        seed: 43,
        maxRounds: 1,
        units: [
          makeUnit('p', 'PLAYER', 0, { atk: 1000, speed: 100, attackKind }),
          makeUnit('e', 'ENEMY', 0, {
            maxHp: 100000,
            speed: 1,
            specialities: targetSpecialities,
          }),
        ],
      });
    const damageOf = (report: BattleReport) => {
      const hit = report.rounds[0]?.actions
        .flatMap((action) => action.events)
        .find((event) => event.kind === 'DAMAGE' && event.sourceId === 'p' && event.targetId === 'e');
      return hit?.kind === 'DAMAGE' ? hit.amount : 0;
    };
    const melee = damageOf(runWith('MELEE'));
    const ranged = damageOf(runWith('RANGED'));
    expect(ranged).toBeGreaterThan(0);
    expect(ranged).toBeLessThan(melee * 0.6);
  });

  it('spec_stronger_death_num 的 param1 按敌方阵亡数提供免伤，param0 仍按伤害增长', () => {
    const damageOf = (specialities?: BattleUnitSnapshot['specialities']) => {
      const report = run({
        mode: 'PVE',
        seed: 47,
        maxRounds: 2,
        units: [
          makeUnit('p', 'PLAYER', 0, { atk: 1000, speed: 100 }),
          makeUnit('e0', 'ENEMY', 0, { maxHp: 1, speed: 1 }),
          makeUnit('e1', 'ENEMY', 3, {
            maxHp: 100000,
            atk: 0,
            speed: 1,
            ...(specialities ? { specialities } : {}),
          }),
        ],
      });
      const hits = report.rounds
        .flatMap((round) => round.actions.flatMap((action) => action.events))
        .filter((event) => event.kind === 'DAMAGE' && event.sourceId === 'p' && event.targetId === 'e1');
      const hit = hits[0];
      return hit?.kind === 'DAMAGE' ? hit.amount : 0;
    };
    const baseline = damageOf();
    const mitigated = damageOf([traitSpeciality('spec_stronger_death_num', ['0', '50'])]);
    expect(baseline).toBeGreaterThan(0);
    expect(mitigated).toBeLessThan(baseline * 0.6);
  });

  it('固定类型乘区与固定数值减伤均进入实战伤害结算', () => {
    const damageOf = (specialities?: BattleUnitSnapshot['specialities']) => {
      const report = run({
        mode: 'PVE',
        seed: 53,
        maxRounds: 1,
        units: [
          makeUnit('p', 'PLAYER', 0, { atk: 1000, speed: 100, attackKind: 'MELEE' }),
          makeUnit('e', 'ENEMY', 0, {
            maxHp: 100000,
            speed: 1,
            ...(specialities ? { specialities } : {}),
          }),
        ],
      });
      const hit = report.rounds[0]?.actions
        .flatMap((action) => action.events)
        .find((event) => event.kind === 'DAMAGE' && event.sourceId === 'p' && event.targetId === 'e');
      return hit?.kind === 'DAMAGE' ? hit.amount : 0;
    };
    const baseline = damageOf();
    const fixedMultiplier = damageOf([traitSpeciality('spec_modify_dam_vs_type', ['all', 'fixed', '0.5'])]);
    const flatReduced = damageOf([traitSpeciality('spec_damage_limit', ['fixed', '200'])]);
    expect(fixedMultiplier).toBeGreaterThan(0);
    expect(fixedMultiplier).toBeLessThan(baseline * 0.6);
    expect(baseline - flatReduced).toBeGreaterThanOrEqual(185);
    expect(baseline - flatReduced).toBeLessThanOrEqual(215);
  });

  it('spec_stronger_overtime 每回合递增伤害且同 Seed 字节级确定', () => {
    const input: BattleInput = {
      mode: 'PVE',
      seed: 37,
      maxRounds: 2,
      units: [
        makeUnit('p', 'PLAYER', 0, {
          maxHp: 100000,
          atk: 100,
          speed: 100,
          specialities: [traitSpeciality('spec_stronger_overtime', ['100'])],
        }),
        makeUnit('e', 'ENEMY', 0, { maxHp: 100000, atk: 0, speed: 1, normalSkill: makeSkill('e_idle', { damageType: 'NONE', multiplier: 0 }) }),
      ],
    };
    const first = run(input);
    const second = run(input);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const damage = first.rounds.map((round) =>
      round.actions
        .flatMap((action) => action.events)
        .find((event) => event.kind === 'DAMAGE' && event.sourceId === 'p' && event.targetId === 'e'),
    );
    expect(damage[0]?.kind).toBe('DAMAGE');
    expect(damage[1]?.kind).toBe('DAMAGE');
    if (damage[0]?.kind === 'DAMAGE' && damage[1]?.kind === 'DAMAGE') {
      expect(damage[1].amount).toBeGreaterThan(damage[0].amount);
    }
  });

  it('覆盖率门禁：原版 1,415 条特技中已实现 effectKind 覆盖 >= 50%', () => {
    const data = JSON.parse(readFileSync(DATA_PATH, 'utf8')) as {
      tables: { specialitys: Array<Record<string, unknown>> };
    };
    const implemented = new Set<string>(IMPLEMENTED_SPECIALITY_EFFECT_KINDS);
    const rows = data.tables.specialitys;
    const covered = rows.filter((row) =>
      [1, 2, 3].some((slot) => {
        const kind = row[`effect${slot}`];
        return typeof kind === 'string' && implemented.has(kind);
      }),
    ).length;
    expect(rows.length).toBe(1415);
    expect(covered / rows.length).toBeGreaterThanOrEqual(0.5);
  });
});

describe('Wave R2 Ch.23：NO_DAMAGE_HERO 纳入灵兽开场技能伤害', () => {
  it('敌方灵兽在回合初对护送目标造成伤害时，无伤条件判定失败', () => {
    const report = {
      engineVersion: '1.0.0',
      mode: 'PVE',
      seed: 1,
      firstMover: 'PLAYER',
      maxRounds: 1,
      maxRage: 100,
      setupEvents: [],
      rounds: [
        {
          round: 1,
          actions: [],
          spiritActions: [
            {
              spiritId: 'spirit:ENEMY:1',
              side: 'ENEMY',
              beastId: 1,
              beastName: '虬龙',
              slotIndex: 0,
              skillId: 1,
              skillName: '龙息',
              targetIds: ['h1'],
              events: [
                {
                  kind: 'DAMAGE',
                  sourceId: 'spirit:ENEMY:1',
                  targetId: 'h1',
                  amount: 100,
                  hpDamage: 100,
                  shieldAbsorbed: 0,
                  critical: false,
                  blocked: false,
                  killed: false,
                  hpAfter: 900,
                },
              ],
            },
          ],
        },
      ],
      finalUnits: [
        { id: 'h1', side: 'PLAYER', slot: 0, name: '护送目标', hp: 900, maxHp: 1000, rage: 0, alive: true, buffs: [] },
      ],
      summary: {
        winnerSide: 'PLAYER',
        loserSide: 'ENEMY',
        outcomeReason: 'ANNIHILATION',
        roundsPlayed: 1,
        stars: 3,
        firstMover: 'PLAYER',
        playerSurvivors: 1,
        enemySurvivors: 0,
        playerHpPct: 90,
        enemyHpPct: 0,
        playerTotalDamage: 0,
        enemyTotalDamage: 100,
      },
    } as unknown as BattleReport;

    const result = evaluateCampaignCondition(
      {
        id: 'condition_test',
        sourceId: 1,
        campaignId: 1,
        troopIndex: 1,
        conditionType: 4,
        kind: 'NO_DAMAGE_HERO',
        param0: 160,
        paramLabel: '护送目标',
        description: '全程无伤',
        stageId: 'stage_75_6',
        chapter: 75,
        stageIndex: 6,
      },
      {
        report,
        mainHeroFormId: '1001',
        playerUnits: [{ id: 'h1', templateId: 'hero_gen_160' }],
      },
    );
    expect(result.met).toBe(false);
    expect(result.actual).toContain('受到伤害');
  });
});
