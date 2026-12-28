/**
 * 九宫格怒气回合制战斗 — 公共类型与 Zod Schema（单一数据源）。
 *
 * 坐标约定（D4）：slot = rank * 3 + lane，rank∈{0,1,2}（前/中/后），lane∈{0,1,2}（上/中/下）。
 * 所有输入输出均可 JSON 序列化，不包含 Map/Set/Date/函数。
 */
import { z } from 'zod';
import { BUFF_TYPES, DAMAGE_TYPES, SKILL_RANGES, SKILL_TYPES } from '../types/enums.js';
import { BATTLE_FIELD_TYPES } from '../schemas/battle-parity.schema.js';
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

export const ResolvedShieldGrantSchema = z.object({
  amount: z.number().int().min(0),
  duration: z.number().int().min(0),
  sourceSkillId: z.number().int().optional(),
  buffTableId: z.number().int().optional(),
  trigger: z.enum(['BATTLE_START', 'FATAL_HIT']).optional(),
});
export type ResolvedShieldGrant = z.infer<typeof ResolvedShieldGrantSchema>;

export const SpecialityEffectSnapshotSchema = z.object({
  slot: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  kind: z.string().min(1),
  params: z.array(z.string()).max(5),
});
export type SpecialityEffectSnapshot = z.infer<typeof SpecialityEffectSnapshotSchema>;

export const BattleSpecialitySnapshotSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  effects: z.array(SpecialityEffectSnapshotSchema),
  immunities: z.array(z.string()),
  startShields: z.array(ResolvedShieldGrantSchema),
  fatalShield: ResolvedShieldGrantSchema.optional(),
});
export type BattleSpecialitySnapshot = z.infer<typeof BattleSpecialitySnapshotSchema>;

export const BattleArmySnapshotSchema = z
  .object({
    id: z.number().int().optional(),
    templateId: z.number().int().optional(),
    schoolId: z.number().int().optional(),
    sizeId: z.number().int().optional(),
    starId: z.number().int().optional(),
    formArmyId: z.number().int().optional(),
  })
  .strict();
export type BattleArmySnapshot = z.infer<typeof BattleArmySnapshotSchema>;

export const ActiveBuffSchema = z.object({
  buffType: z.enum(BUFF_TYPES),
  value: z.number(),
  /** 0 表示永久（直到战斗结束或被驱散） */
  remainingTurns: z.number().int().min(0),
  sourceId: z.string().min(1),
  shieldAmount: z.number().min(0),
  tickAmount: z.number().min(0),
  /** WP0 生命周期扩展：同一来源/同类 Buff 的身份与叠层。 */
  id: z.string().min(1).optional(),
  stacks: z.number().int().positive().optional(),
  maxStacks: z.number().int().positive().optional(),
  dispellable: z.boolean().optional(),
  trigger: z.enum(['TURN_START', 'TURN_END', 'ON_HIT', 'ON_DEATH', 'MANUAL']).optional(),
  sourceSpecialityId: z.number().int().optional(),
});
export type ActiveBuff = z.infer<typeof ActiveBuffSchema>;

export const BattleUnitSnapshotSchema = z.object({
  id: z.string().min(1),
  side: BattleSideSchema,
  slot: z.number().int().min(0).max(8),
  /** 4×4 阵法棋盘行列（0..3）：由阵型模板 locations[slot] 解析；旧 3×3 槽位省略时按 slot/3 投影。 */
  gridRow: z.number().int().min(0).max(3).optional(),
  gridCol: z.number().int().min(0).max(3).optional(),
  /** 攻击距离类型（近战/远程），用于 spec_modify_dam_vs_type 的 melee / range 规则判定。 */
  attackKind: z.enum(['MELEE', 'RANGED']).optional(),
  templateId: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  maxHp: z.number().int().positive(),
  /** 可选初始生命；仅影响开战时的 hp，不改变 maxHp 与伤害上限。 */
  initialHp: z.number().int().positive().optional(),
  atk: z.number().min(0),
  def: z.number().min(0).optional(),
  speed: z.number().min(0),
  critRate: z.number().min(0).max(1).optional(),
  critDamage: z.number().min(1).optional(),
  blockRate: z.number().min(0).max(1).optional(),
  dodgeRate: z.number().min(0).max(1).optional(),
  /** 命中加成（0..1）：抵消目标闪避率；缺省 0，不改变既有战斗随机序列。 */
  hitRate: z.number().min(0).max(1).optional(),
  /** 免爆（0..1）：降低攻击方暴击率；缺省 0。 */
  critResist: z.number().min(0).max(1).optional(),
  /** 反击率（0..1）：受击存活后按种子 RNG 反击一次普攻；缺省 0。 */
  counterRate: z.number().min(0).max(1).optional(),
  dmgBonus: z.number().min(0).optional(),
  dmgReduction: z.number().min(0).max(1).optional(),
  /** 初始怒气；未显式放大 maxRage 时会在引擎归一化阶段 clamp 到 maxRage。 */
  initRage: z.number().min(0).max(999).optional(),
  normalSkill: BattleSkillSchema,
  ultimateSkill: BattleSkillSchema.optional(),
  passiveSkills: z.array(BattleSkillSchema).optional(),
  /** WP0 可选原版扩展；缺省时战斗路径与旧版完全一致。 */
  army: BattleArmySnapshotSchema.optional(),
  specialities: z.array(BattleSpecialitySnapshotSchema).optional(),
  initialBuffs: z.array(ActiveBuffSchema).optional(),
  /**
   * WP10「英雄意志」套装：每场战斗首次受到致命伤害时保留 1 HP 不倒（消耗后失效）。
   */
  fatalGuardOnce: z.boolean().optional(),
});
export type BattleUnitSnapshot = z.infer<typeof BattleUnitSnapshotSchema>;

export const BattleFieldParamsSchema = z
  .object({
    wallHp: z.number().int().min(0).optional(),
    defenderDamageReduction: z.number().min(0).max(0.95).optional(),
    attackerDamageBonus: z.number().min(0).max(10).optional(),
    reinforcementRage: z.number().int().min(0).max(999).optional(),
  })
  .strict();
export type BattleFieldParams = z.infer<typeof BattleFieldParamsSchema>;

export const BattleFieldInputSchema = z
  .object({
    type: z.enum(BATTLE_FIELD_TYPES),
    fieldMask: z.number().int().min(0).optional(),
    params: BattleFieldParamsSchema.optional(),
    defenderSide: BattleSideSchema.optional(),
  })
  .strict();
export type BattleFieldInput = z.infer<typeof BattleFieldInputSchema>;

/* -------------------------------------------------------------------------- */
/* WP3 灵兽（回合开始开场施法）                                                 */
/* -------------------------------------------------------------------------- */

export const SPIRIT_TARGET_SCOPES = ['ALL_ENEMY', 'ALL_ALLY', 'FRONT_ROW_ENEMY', 'SINGLE_ENEMY', 'SINGLE_ALLY', 'SELF'] as const;
export type SpiritTargetScope = (typeof SPIRIT_TARGET_SCOPES)[number];

export const SPIRIT_DAMAGE_KINDS = ['PHYSICAL', 'MAGICAL', 'FIXED', 'HEAL', 'NONE'] as const;
export type SpiritDamageKind = (typeof SPIRIT_DAMAGE_KINDS)[number];

export const BattleSpiritSkillSchema = z.object({
  /** 原版 spirit_skills.id（装配槽引用此 ID） */
  id: z.number().int().positive(),
  /** 原版 spirit_skills.idskill（skills.json 中的技能 ID） */
  skillId: z.number().int().positive(),
  name: z.string().min(1),
  description: z.string().default(''),
  /** 原版 spirit_skill_types 1..43 */
  skillType: z.number().int().min(1).max(43),
  quality: z.number().int().min(1).max(5).default(1),
  /** 灵格消耗（受 spirit_skill_energy_templates 每槽上限约束） */
  cost: z.number().int().min(0).max(30).default(1),
  target: z.enum(SPIRIT_TARGET_SCOPES),
  damageKind: z.enum(SPIRIT_DAMAGE_KINDS),
  /** 固定基础值（原版 damage_addition） */
  flat: z.number().min(0),
  /** 每级成长（原版 damage_level_addition） */
  perLevel: z.number().min(0),
  /** 与灵兽攻击的倍率（原版 damage_modify） */
  attackRatio: z.number().min(0),
  buffType: z.enum(BUFF_TYPES).nullish(),
  buffValue: z.number().min(0).nullish(),
  buffDuration: z.number().int().min(0).max(10).nullish(),
  buffChance: z.number().min(0).max(1).nullish(),
  rageDelta: z.number().int().nullish(),
});
export type BattleSpiritSkill = z.infer<typeof BattleSpiritSkillSchema>;

/** 战斗中的灵兽快照：按装配顺序最多 5 个技能，第 1..N 回合轮流释放。 */
export const BattleSpiritBeastSnapshotSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  modelName: z.string().optional(),
  beastId: z.number().int().min(1).max(10).optional(),
  tier: z.number().int().min(1).max(10),
  level: z.number().int().min(1).max(200),
  /** 灵格总消耗上限（5 槽能量上限之和）；缺省不限制 */
  maxEnergyCost: z.number().int().min(0).max(200).optional(),
  skills: z.array(BattleSpiritSkillSchema).max(5),
});
export type BattleSpiritBeastSnapshot = z.infer<typeof BattleSpiritBeastSnapshotSchema>;

const BattleFormationIdSchema = z.string().regex(/^[1-8]$/, '阵型 ID 必须为 1..8');

export const BattleFormationAssignmentSchema = z.object({
  side: BattleSideSchema,
  templateId: BattleFormationIdSchema,
});
export type BattleFormationAssignment = z.infer<typeof BattleFormationAssignmentSchema>;

export const BattleInputSchema = z
  .object({
    mode: BattleModeSchema,
    /** 32 位无符号整数种子（0..4294967295） */
    seed: z.number().int().min(0).max(0xffffffff),
    firstMover: BattleSideSchema.optional(),
    maxRounds: z.number().int().min(1).max(200).optional(),
    maxRage: z.number().int().min(ULTIMATE_RAGE_THRESHOLD).max(999).optional(),
    /** WP0 可选原版战斗场钩子；缺省时旧玩法参数完全不变。 */
    battleField: BattleFieldInputSchema.optional(),
    /** 可选：为 PLAYER 阵营应用阵型效果的简写（等价于 formations 中 side=PLAYER）。 */
    formationId: BattleFormationIdSchema.optional(),
    /** 可选：双方阵型效果；缺省时战斗输出与 RNG 序列完全不变。 */
    formations: z.array(BattleFormationAssignmentSchema).max(2).optional(),
    units: z.array(BattleUnitSnapshotSchema).min(1).max(18),
    /** WP3：双方可选灵兽（先手方灵兽在每个回合开始先于武将行动施法） */
    spiritBeasts: z
      .object({
        PLAYER: BattleSpiritBeastSnapshotSchema.optional(),
        ENEMY: BattleSpiritBeastSnapshotSchema.optional(),
      })
      .optional(),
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
    const formationSides = new Set<string>();
    input.formations?.forEach((assignment, index) => {
      if (formationSides.has(assignment.side)) {
        ctx.addIssue({
          code: 'custom',
          path: ['formations', index, 'side'],
          message: `同一阵营只能指定一个阵型: ${assignment.side}`,
        });
      }
      formationSides.add(assignment.side);
      if (assignment.side === 'PLAYER' && input.formationId !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['formations', index, 'side'],
          message: 'formationId 与 formations 中 PLAYER 阵型重复指定',
        });
      }
    });
  });
export type BattleInput = z.infer<typeof BattleInputSchema>;

/* -------------------------------------------------------------------------- */
/* Buff / 事件 / 回合帧                                                        */
/* -------------------------------------------------------------------------- */

export const RAGE_CHANGE_REASONS = ['NORMAL_ATTACK', 'HIT_TAKEN', 'SKILL', 'ULTIMATE_COST', 'PASSIVE'] as const;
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

export const SpiritActionFrameSchema = z.object({
  /** 灵兽施法者标识：`spirit:<SIDE>:<beastKey>` */
  spiritId: z.string().min(1),
  side: BattleSideSchema,
  beastId: z.number().int().min(1),
  beastName: z.string().min(1),
  /** 本次释放的是装配顺序中的第几槽（0..4） */
  slotIndex: z.number().int().min(0).max(4),
  /** 原版 spirit_skills.id */
  skillId: z.number().int().positive(),
  /** 原版 spirit_skills.idskill */
  originalSkillId: z.number().int().positive().optional(),
  skillName: z.string().min(1),
  skillType: z.number().int().min(1).max(43).optional(),
  targetIds: z.array(z.string().min(1)),
  events: z.array(BattleEventSchema),
});
export type SpiritActionFrame = z.infer<typeof SpiritActionFrameSchema>;

export const BattleRoundFrameSchema = z.object({
  round: z.number().int().min(1),
  actions: z.array(TurnActionFrameSchema),
  /** 该回合开始时的灵兽开场技能（无灵兽战斗时省略，保持旧战报字节级一致） */
  spiritActions: z.array(SpiritActionFrameSchema).optional(),
});
export type BattleRoundFrame = z.infer<typeof BattleRoundFrameSchema>;

export const BattleUnitResultSchema = z.object({
  id: z.string().min(1),
  side: BattleSideSchema,
  slot: z.number().int().min(0).max(8),
  /** 4×4 阵法棋盘行列（0..3），供回放/3D 舞台精确定位。 */
  gridRow: z.number().int().min(0).max(3).optional(),
  gridCol: z.number().int().min(0).max(3).optional(),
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

export const BattleFieldAppliedSchema = z
  .object({
    wallHp: z.number().int().min(0).optional(),
    defenderDamageReduction: z.number().min(0).max(0.95).optional(),
    attackerDamageBonus: z.number().min(0).optional(),
    reinforcementRage: z.number().int().min(0).optional(),
    tieBreaker: z.enum(['SEED', 'PLAYER_ON_TIE']),
  })
  .strict();

export const BattleFieldReportSchema = z
  .object({
    type: z.enum(BATTLE_FIELD_TYPES),
    fieldMask: z.number().int().min(0).optional(),
    preBattleHooks: z.array(z.string()),
    inBattleHooks: z.array(z.string()),
    applied: BattleFieldAppliedSchema,
  })
  .strict();
export type BattleFieldReport = z.infer<typeof BattleFieldReportSchema>;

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
  /** 仅输入显式提供 battleField 时出现；旧输入不产生该字段。 */
  battleField: BattleFieldReportSchema.optional(),
});
export type BattleReport = z.infer<typeof BattleReportSchema>;

/** 引擎运行期单位状态（已归一化默认值；不会被外部直接修改） */
export interface BattleUnitState {
  id: string;
  side: BattleSide;
  slot: number;
  gridRow?: number;
  gridCol?: number;
  attackKind?: 'MELEE' | 'RANGED';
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
  hitRate: number;
  critResist: number;
  counterRate: number;
  dmgBonus: number;
  dmgReduction: number;
  initRage: number;
  rage: number;
  alive: boolean;
  buffs: ActiveBuff[];
  normalSkill: BattleSkill;
  ultimateSkill?: BattleSkill;
  passiveSkills: BattleSkill[];
  army?: BattleArmySnapshot;
  specialities: BattleSpecialitySnapshot[];
  reviveTriggered: boolean;
  fatalGuardUsed: boolean;
  /** 本场累计击杀数（供 spec_stronger_kill_num 等成长型特技使用） */
  killCount?: number;
  /** spec_recover_after_fatal_hit 每场仅触发一次的自我复活标记 */
  selfReviveUsed?: boolean;
  lowHpRecoverRound?: number;
  /** WP10「英雄意志」：是否携带一次致命伤害保底。 */
  fatalGuardOnce?: boolean;
}
