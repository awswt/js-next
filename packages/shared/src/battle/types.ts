/**
 * 九宫格怒气回合制战斗 — 公共类型与 Zod Schema（单一数据源）。
 *
 * 坐标约定（D4）：slot = rank * 3 + lane，rank∈{0,1,2}（前/中/后），lane∈{0,1,2}（上/中/下）。
 * 所有输入输出均可 JSON 序列化，不包含 Map/Set/Date/函数。
 */
import { z } from 'zod';
import { BUFF_TYPES, DAMAGE_TYPES, SKILL_RANGES, SKILL_TYPES } from '../types/enums.js';
import { SkillEffectSchema } from '../schemas/tables.schema.js';

export const ENGINE_VERSION = '1.0.0' as const;
export const BATTLE_SIDES = ['PLAYER', 'ENEMY'] as const;
export type BattleSide = (typeof BATTLE_SIDES)[number];
export const BattleSideSchema = z.enum(BATTLE_SIDES);

export const BATTLE_MODES = ['PVE', 'PVP'] as const;
export type BattleMode = (typeof BATTLE_MODES)[number];
export const BattleModeSchema = z.enum(BATTLE_MODES);

export const DEFAULT_MAX_ROUNDS = 20;
/** 怒气上限默认 100（DESIGN.md 3.3）；输入可通过 maxRage 覆盖以支持特殊玩法。 */
export const DEFAULT_MAX_RAGE = 100;
export const ULTIMATE_RAGE_THRESHOLD = 100;
export const RAGE_ON_NORMAL_ATTACK_HIT = 50;
export const RAGE_ON_HIT_TAKEN = 25;
export const DEFENSE_DAMAGE_FACTOR = 0.5;
export const BLOCK_DAMAGE_MULTIPLIER = 0.5;
export const DAMAGE_VARIANCE_MIN = 0.95;
export const DAMAGE_VARIANCE_MAX = 1.05;

/* -------------------------------------------------------------------------- */
/* 技能与单位快照                                                              */
/* -------------------------------------------------------------------------- */

export const BattleSkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  type: z.enum(SKILL_TYPES).optional(),
  range: z.enum(SKILL_RANGES),
  damageType: z.enum(DAMAGE_TYPES),
  multiplier: z.number().min(0),
  maxTargets: z.number().int().positive().optional(),
  rageCost: z.number().int().min(0).optional(),
  rageGainOnHit: z.number().int().min(0).optional(),
  effects: z.array(SkillEffectSchema).optional(),
  description: z.string().optional(),
});
export type BattleSkill = z.infer<typeof BattleSkillSchema>;

export const BattleUnitSnapshotSchema = z.object({
  id: z.string().min(1),
  side: BattleSideSchema,
  slot: z.number().int().min(0).max(8),
  templateId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  maxHp: z.number().int().positive(),
  atk: z.number().min(0),
  def: z.number().min(0).optional(),
  speed: z.number().min(0),
  critRate: z.number().min(0).max(1).optional(),
  critDamage: z.number().min(1).optional(),
  blockRate: z.number().min(0).max(1).optional(),
  dodgeRate: z.number().min(0).max(1).optional(),
  dmgBonus: z.number().min(0).optional(),
  dmgReduction: z.number().min(0).max(1).optional(),
  /** 初始怒气；未显式放大 maxRage 时会在引擎归一化阶段 clamp 到 maxRage。 */
  initRage: z.number().min(0).max(999).optional(),
  normalSkill: BattleSkillSchema,
  ultimateSkill: BattleSkillSchema.optional(),
  passiveSkills: z.array(BattleSkillSchema).optional(),
  /**
   * WP10「英雄意志」套装：每场战斗首次受到致命伤害时保留 1 HP 不倒（消耗后失效）。
   */
  fatalGuardOnce: z.boolean().optional(),
});
export type BattleUnitSnapshot = z.infer<typeof BattleUnitSnapshotSchema>;

export const BattleInputSchema = z
  .object({
    mode: BattleModeSchema,
    /** 32 位无符号整数种子（0..4294967295） */
    seed: z.number().int().min(0).max(0xffffffff),
    firstMover: BattleSideSchema.optional(),
    maxRounds: z.number().int().min(1).max(200).optional(),
    maxRage: z.number().int().min(ULTIMATE_RAGE_THRESHOLD).max(999).optional(),
    units: z.array(BattleUnitSnapshotSchema).min(1).max(18),
  })
  .superRefine((input, ctx) => {
    const ids = new Set<string>();
    const sideSlots = new Set<string>();
    let playerCount = 0;
    let enemyCount = 0;
    input.units.forEach((unit, index) => {
      if (ids.has(unit.id)) {
        ctx.addIssue({ code: 'custom', path: ['units', index, 'id'], message: `重复的单位 ID: ${unit.id}` });
      }
      ids.add(unit.id);
      const slotKey = `${unit.side}:${unit.slot}`;
      if (sideSlots.has(slotKey)) {
        ctx.addIssue({
          code: 'custom',
          path: ['units', index, 'slot'],
          message: `同一阵营槽位重复: ${unit.side} slot ${unit.slot}`,
        });
      }
      sideSlots.add(slotKey);
      if (unit.side === 'PLAYER') playerCount += 1;
      else enemyCount += 1;
    });
    if (playerCount === 0) {
      ctx.addIssue({ code: 'custom', path: ['units'], message: 'PLAYER 阵营至少需要 1 个单位' });
    }
    if (enemyCount === 0) {
      ctx.addIssue({ code: 'custom', path: ['units'], message: 'ENEMY 阵营至少需要 1 个单位' });
    }
  });
export type BattleInput = z.infer<typeof BattleInputSchema>;

/* -------------------------------------------------------------------------- */
/* Buff / 事件 / 回合帧                                                        */
/* -------------------------------------------------------------------------- */

export const ActiveBuffSchema = z.object({
  buffType: z.enum(BUFF_TYPES),
  value: z.number(),
  /** 0 表示永久（直到战斗结束或被驱散） */
  remainingTurns: z.number().int().min(0),
  sourceId: z.string().min(1),
  shieldAmount: z.number().min(0),
  tickAmount: z.number().min(0),
});
export type ActiveBuff = z.infer<typeof ActiveBuffSchema>;

export const RAGE_CHANGE_REASONS = ['NORMAL_ATTACK', 'HIT_TAKEN', 'SKILL', 'ULTIMATE_COST'] as const;
export type RageChangeReason = (typeof RAGE_CHANGE_REASONS)[number];

export const BattleEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('DAMAGE'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    /** 结算护盾前的最终伤害（至少 1） */
    amount: z.number().int().min(0),
    /** 实际扣除的生命值 */
    hpDamage: z.number().int().min(0),
    shieldAbsorbed: z.number().int().min(0),
    critical: z.boolean(),
    blocked: z.boolean(),
    killed: z.boolean(),
    hpAfter: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('DODGE'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('HEAL'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    amount: z.number().int().min(0),
    hpAfter: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('DOT'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    buffType: z.enum(BUFF_TYPES),
    amount: z.number().int().min(0),
    hpAfter: z.number().int().min(0),
    killed: z.boolean(),
  }),
  z.object({
    kind: z.literal('HOT'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    amount: z.number().int().min(0),
    hpAfter: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('BUFF_APPLIED'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
    buffType: z.enum(BUFF_TYPES),
    value: z.number(),
    duration: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('BUFF_EXPIRED'),
    targetId: z.string().min(1),
    buffType: z.enum(BUFF_TYPES),
  }),
  z.object({
    kind: z.literal('RAGE_CHANGED'),
    targetId: z.string().min(1),
    amount: z.number().int(),
    rageAfter: z.number().int().min(0),
    reason: z.enum(RAGE_CHANGE_REASONS),
  }),
  z.object({
    kind: z.literal('STUN_SKIPPED'),
    actorId: z.string().min(1),
  }),
]);
export type BattleEvent = z.infer<typeof BattleEventSchema>;

export const ACTION_TYPES = ['NORMAL_ATTACK', 'ULTIMATE_SKILL', 'STUN_SKIP', 'DEFEATED_BY_DOT'] as const;
export type BattleActionType = (typeof ACTION_TYPES)[number];

export const TurnActionFrameSchema = z.object({
  actorId: z.string().min(1),
  actorSide: BattleSideSchema,
  actorSlot: z.number().int().min(0).max(8),
  actionType: z.enum(ACTION_TYPES),
  skillId: z.string().nullable(),
  skillName: z.string().nullable(),
  targetIds: z.array(z.string()),
  events: z.array(BattleEventSchema),
  actorHpAfter: z.number().int().min(0),
  actorRageAfter: z.number().int().min(0),
});
export type TurnActionFrame = z.infer<typeof TurnActionFrameSchema>;

export const BattleRoundFrameSchema = z.object({
  round: z.number().int().min(1),
  actions: z.array(TurnActionFrameSchema),
});
export type BattleRoundFrame = z.infer<typeof BattleRoundFrameSchema>;

export const BattleUnitResultSchema = z.object({
  id: z.string().min(1),
  side: BattleSideSchema,
  slot: z.number().int().min(0).max(8),
  name: z.string().min(1),
  hp: z.number().int().min(0),
  maxHp: z.number().int().positive(),
  rage: z.number().int().min(0),
  alive: z.boolean(),
  buffs: z.array(ActiveBuffSchema),
});
export type BattleUnitResult = z.infer<typeof BattleUnitResultSchema>;

export const OUTCOME_REASONS = [
  'ANNIHILATION',
  'PVE_TIMEOUT',
  'PVP_TIMEOUT_SURVIVORS',
  'PVP_TIMEOUT_HP_PCT',
  'PVP_TIMEOUT_TOTAL_DAMAGE',
  'PVP_TIMEOUT_FIRST_MOVER',
] as const;
export type BattleOutcomeReason = (typeof OUTCOME_REASONS)[number];

export const BattleSummarySchema = z.object({
  winnerSide: BattleSideSchema,
  loserSide: BattleSideSchema,
  outcomeReason: z.enum(OUTCOME_REASONS),
  roundsPlayed: z.number().int().min(0),
  /** 玩家视角评价：胜 1–3 星，负 0 星 */
  stars: z.number().int().min(0).max(3),
  firstMover: BattleSideSchema,
  playerSurvivors: z.number().int().min(0),
  enemySurvivors: z.number().int().min(0),
  playerHpPct: z.number().min(0).max(100),
  enemyHpPct: z.number().min(0).max(100),
  playerTotalDamage: z.number().int().min(0),
  enemyTotalDamage: z.number().int().min(0),
});
export type BattleSummary = z.infer<typeof BattleSummarySchema>;

export const BattleReportSchema = z.object({
  engineVersion: z.literal(ENGINE_VERSION),
  mode: BattleModeSchema,
  seed: z.number().int().min(0).max(0xffffffff),
  firstMover: BattleSideSchema,
  maxRounds: z.number().int().min(1),
  maxRage: z.number().int().min(ULTIMATE_RAGE_THRESHOLD),
  setupEvents: z.array(BattleEventSchema),
  rounds: z.array(BattleRoundFrameSchema),
  finalUnits: z.array(BattleUnitResultSchema),
  summary: BattleSummarySchema,
});
export type BattleReport = z.infer<typeof BattleReportSchema>;

/** 引擎运行期单位状态（已归一化默认值；不会被外部直接修改） */
export interface BattleUnitState {
  id: string;
  side: BattleSide;
  slot: number;
  templateId?: string;
  name: string;
  maxHp: number;
  hp: number;
  atk: number;
  def: number;
  speed: number;
  critRate: number;
  critDamage: number;
  blockRate: number;
  dodgeRate: number;
  dmgBonus: number;
  dmgReduction: number;
  initRage: number;
  rage: number;
  alive: boolean;
  buffs: ActiveBuff[];
  normalSkill: BattleSkill;
  ultimateSkill?: BattleSkill;
  passiveSkills: BattleSkill[];
  /** WP10「英雄意志」：是否携带一次致命伤害保底。 */
  fatalGuardOnce?: boolean;
  /** 是否已消耗该保底。 */
  fatalGuardUsed?: boolean;
}
