import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BattleInputSchema,
  BattleReportSchema,
  BattleSpiritBeastSnapshotSchema,
  SpiritsParityDataSchema,
  simulateBattle,
  type BattleSide,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
  type SpiritSkillRow,
  type SpiritsParityData,
} from '../../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../../data/tables/seed');
const parity = SpiritsParityDataSchema.parse(
  JSON.parse(readFileSync(resolve(SEED_DIR, 'spirits-parity.json'), 'utf8')) as unknown,
);

function skill(id: number): SpiritSkillRow {
  const row = parity.spiritSkills.find((item) => item.id === id);
  if (!row) throw new Error(`missing spirit skill ${id}`);
  return row;
}

function unit(side: BattleSide, slot: number, hp: number, speed: number, overrides: Partial<BattleUnitSnapshot> = {}): BattleUnitSnapshot {
  return {
    id: `${side.toLowerCase()}_${slot}`,
    side,
    slot,
    name: `${side === 'PLAYER' ? '我方' : '敌方'}武将${slot}`,
    maxHp: hp,
    atk: 180,
    def: 40,
    speed,
    critRate: 0,
    dodgeRate: 0,
    blockRate: 0,
    normalSkill: {
      id: `normal_${side}_${slot}`,
      name: '普攻',
      type: 'NORMAL',
      range: 'SINGLE_FRONT',
      damageType: 'PHYSICAL',
      multiplier: 1,
      effects: [],
    },
    ...overrides,
  };
}

function beast(side: BattleSide, skillIds: number[], level = 60, maxEnergyCost?: number): BattleSpiritBeastSnapshot {
  return BattleSpiritBeastSnapshotSchema.parse({
    id: `test_beast_${side}`,
    name: '虬龙',
    tier: 1,
    level,
    ...(maxEnergyCost !== undefined ? { maxEnergyCost } : {}),
    skills: skillIds.map((id) => skill(id)),
  });
}

describe('Phase 9.5 WP3 — 灵兽配置与战斗开场技能', () => {
  it('spirits-parity.json 覆盖原版 25 张灵兽表且关键行数齐全', () => {
    expect(parity.meta.spiritTableCount).toBe(25);
    expect(parity.meta.tableCounts).toMatchObject({
      spiritBeasts: 10,
      spirits: 10,
      expRequireSpirits: 100,
      spiritTrainings: 2,
      spiritBeastAwards: 4,
      spiritSkills: 365,
      spiritSkillTypes: 43,
      spiritSkillEnergyTemplates: 10,
      campaignSpiritBeasts: 941,
      skytowerSpiritBeasts: 50,
      earthpavilionSpiritBeasts: 5,
      spiritFruitTypes: 5,
      spiritFruitSkills: 100,
      spiritFruitSpecs: 40,
      spiritFruitTransforms: 5,
      spiritSpecTypes: 8,
      spiritSpecs: 820,
      spiritSpecExps: 100,
      spiritAscendCampaigns: 25,
      spiritAscendSalarys: 52,
      spiritAscendSalaryCosts: 10,
      spiritAscendStaminaCosts: 20,
      spiritSkillUpgradeChances: 5,
      spiritSkillUpgradeTreasures: 3,
      spiritExchanges: 1,
    });
    expect(parity.spiritSkills.every((item) => item.id > 0 && item.cost >= 0 && item.skillType >= 1 && item.skillType <= 43)).toBe(true);
    expect(parity.campaignSpiritBeasts.some((row) => row.skills.length >= 5)).toBe(true);
  });

  it('回合 1 开场先手方灵兽先于武将释放技能并结算伤害', () => {
    const input = BattleInputSchema.parse({
      mode: 'PVE',
      seed: 20261222,
      firstMover: 'PLAYER',
      maxRounds: 3,
      units: [unit('PLAYER', 0, 9000, 20), unit('ENEMY', 0, 9000, 10), unit('ENEMY', 3, 9000, 9)],
      spiritBeasts: { PLAYER: beast('PLAYER', [2]), ENEMY: beast('ENEMY', [3]) },
    });
    const report = simulateBattle(input);
    expect(BattleReportSchema.safeParse(report).success).toBe(true);
    const firstRound = report.rounds[0]!;
    expect(firstRound.spiritActions?.map((action) => action.side)).toEqual(['PLAYER', 'ENEMY']);
    const cast = firstRound.spiritActions![0]!;
    expect(cast.skillId).toBe(2);
    expect(cast.slotIndex).toBe(0);
    expect(cast.side).toBe('PLAYER');
    expect(cast.targetIds).toEqual(['enemy_0', 'enemy_3']);
    const damageEvents = cast.events.filter((event) => event.kind === 'DAMAGE');
    expect(damageEvents).toHaveLength(2);
    for (const event of damageEvents) {
      if (event.kind !== 'DAMAGE') throw new Error('unreachable');
      // ref: js-origin/extracted/tables/device/skills.json id=3002 {damage_type:3(FIXED),
      // damage_addition:400, damage_level_addition:6} + spirit_skills.json id=2 cost=2/idskill=3002；
      // 等级 60 固定伤害基础 400 + 6 × 60 = 760，浮动 0.95~1.05 → 722~798
      expect(event.amount).toBeGreaterThanOrEqual(722);
      expect(event.amount).toBeLessThanOrEqual(798);
    }
    // 武将行动仍按速度顺序在灵兽之后进行
    expect(firstRound.actions.length).toBeGreaterThan(0);
    // ref: 同上 760 基础 × 0.95 × 2 名敌人 = 1444
    expect(report.summary.playerTotalDamage).toBeGreaterThanOrEqual(1444);
  });

  it('先手方为 ENEMY 时敌方灵兽先施法；敌我双灵兽同回合依次行动', () => {
    const report = simulateBattle({
      mode: 'PVE',
      seed: 7,
      firstMover: 'ENEMY',
      maxRounds: 1,
      units: [unit('PLAYER', 0, 20000, 30), unit('ENEMY', 0, 20000, 10)],
      spiritBeasts: { PLAYER: beast('PLAYER', [2]), ENEMY: beast('ENEMY', [2]) },
    });
    expect(report.rounds[0]?.spiritActions?.map((action) => action.side)).toEqual(['ENEMY', 'PLAYER']);
  });

  it('5 槽按回合轮换（slotIndex 1..4 依次释放），并尊重灵格总消耗上限', () => {
    const report = simulateBattle({
      mode: 'PVE',
      seed: 99,
      firstMover: 'PLAYER',
      maxRounds: 4,
      units: [unit('PLAYER', 0, 40000, 30), unit('ENEMY', 0, 40000, 10)],
      // 技能 1(消耗9) + 2(消耗2) = 11 恰好达上限；技能 3(消耗5) 超出上限被过滤
      spiritBeasts: { PLAYER: beast('PLAYER', [1, 2, 3], 60, 11) },
    });
    const actions = report.rounds.map((round) => round.spiritActions?.[0]).filter((action) => action !== undefined);
    expect(actions.length).toBeGreaterThanOrEqual(2);
    expect(actions[0]?.skillId).toBe(1);
    expect(actions[0]?.slotIndex).toBe(0);
    expect(actions[0]?.events.some((event) => event.kind === 'RAGE_CHANGED')).toBe(true);
    expect(actions[1]?.skillId).toBe(2);
    expect(actions[1]?.slotIndex).toBe(1);
    // 每轮轮换回到第 1 槽
    if (actions.length >= 3) {
      expect(actions[2]?.skillId).toBe(1);
      expect(actions[2]?.slotIndex).toBe(0);
    }
  });

  it('灵兽开场直接击杀清场时立即结束战斗（warrior actions 为空）', () => {
    const report = simulateBattle({
      mode: 'PVE',
      seed: 123,
      firstMover: 'PLAYER',
      maxRounds: 20,
      units: [unit('PLAYER', 0, 5000, 20), unit('ENEMY', 0, 600, 10), unit('ENEMY', 1, 500, 9)],
      spiritBeasts: { PLAYER: beast('PLAYER', [2], 60), ENEMY: beast('ENEMY', [3], 60) },
    });
    expect(report.summary.winnerSide).toBe('PLAYER');
    expect(report.summary.outcomeReason).toBe('ANNIHILATION');
    expect(report.rounds).toHaveLength(1);
    expect(report.rounds[0]?.actions).toHaveLength(0);
    // 清场后敌方灵兽不应再施法
    expect(report.rounds[0]?.spiritActions?.map((action) => action.side)).toEqual(['PLAYER']);
    const damageEvents = report.rounds[0]?.spiritActions?.[0]?.events.filter((event) => event.kind === 'DAMAGE') ?? [];
    expect(damageEvents.every((event) => event.kind === 'DAMAGE' && event.killed)).toBe(true);
  });

  it('同 seed 字节级一致，且 JSON 往返输入仍得到同一战报', () => {
    const input = BattleInputSchema.parse({
      mode: 'PVP',
      seed: 424242,
      units: [unit('PLAYER', 0, 12000, 22), unit('ENEMY', 0, 12000, 23)],
      spiritBeasts: { PLAYER: beast('PLAYER', [2, 4], 70, 30), ENEMY: beast('ENEMY', [1, 2], 60, 30) },
    });
    const a = JSON.stringify(simulateBattle(input));
    const b = JSON.stringify(simulateBattle(input));
    const roundTripped = JSON.parse(JSON.stringify(input)) as unknown;
    const c = JSON.stringify(simulateBattle(roundTripped as typeof input));
    expect(a).toBe(b);
    expect(a).toBe(c);
  });

  it('灵兽增益技能通过统一 Buff 事件写入战报', () => {
    const report = simulateBattle({
      mode: 'PVE',
      seed: 5,
      firstMover: 'PLAYER',
      maxRounds: 1,
      units: [unit('PLAYER', 0, 15000, 20), unit('ENEMY', 0, 15000, 10)],
      spiritBeasts: { PLAYER: beast('PLAYER', [4]) },
    });
    const cast = report.rounds[0]?.spiritActions?.[0];
    expect(cast?.skillId).toBe(4);
    const applied = cast?.events.find((event) => event.kind === 'BUFF_APPLIED');
    expect(applied).toMatchObject({ buffType: 'ATK_UP', targetId: 'player_0' });
  });

  it('未提供 spiritBeasts 的旧战报结构保持字节兼容（回合帧不新增字段）', () => {
    const report = simulateBattle({
      mode: 'PVE',
      seed: 31415,
      firstMover: 'PLAYER',
      maxRounds: 2,
      units: [unit('PLAYER', 0, 8000, 20), unit('ENEMY', 0, 8000, 10)],
    });
    for (const round of report.rounds) {
      expect('spiritActions' in round).toBe(false);
      expect(Object.keys(round).sort()).toEqual(['actions', 'round']);
    }
  });

  it('配置内 10 只灵兽与 10 阶进化数据完整对应', () => {
    const data: SpiritsParityData = parity;
    expect(data.spiritBeasts.map((row) => row.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(data.spirits.map((row) => row.beastId)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(data.spiritBeasts[0]?.name).toBe('虬龙');
    expect(data.spiritBeasts[0]?.modelName).toBe('zhao_qiulong');
  });
});
