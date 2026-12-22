/**
 * Phase 9.5 WP11 纯函数：高阶 PVE 副本群（木人巷 / 镇妖塔 / 试炼塔 / 八卦塔 / 地阁 / 斩妖训练 / 兑泽寺）。
 *
 * 全部为确定性纯函数（相同输入 → 相同输出），前后端与单测共用：
 * - 层数/关卡解锁、每日/每周次数、扫荡/挑战消耗、奖励选择与合并；
 * - 木人巷伤害/回合结算、兑泽寺 6 类条件判定、斩妖鼓舞经验；
 * - 外传/无尽幻境波次强度与成就里程碑。
 */
import type { BattleReport } from '../battle/types.js';
import type { Reward } from '../schemas/tables.schema.js';
import type {
  Wp11BaguaConfig,
  Wp11ChallengeTimeBuy,
  Wp11DamageMilestone,
  Wp11EarthPavilionConfig,
  Wp11LakeTempleConfig,
  Wp11ModeStateView,
  Wp11PveMode,
  Wp11SealMonsterConfig,
  Wp11StageCondition,
  Wp11StageConfig,
  Wp11StageView,
  Wp11TrialsConfig,
  Wp11DummyConfig,
  Wp11ZhenyaotaConfig,
  Wp11EnemyView,
  Wp11ChestItem,
} from '../schemas/wp11-pve.schema.js';

export type Wp11AnyModeConfig =
  | Wp11DummyConfig
  | Wp11ZhenyaotaConfig
  | Wp11TrialsConfig
  | Wp11BaguaConfig
  | Wp11EarthPavilionConfig
  | Wp11SealMonsterConfig
  | Wp11LakeTempleConfig;

/** 收集任一模式配置的关卡数组（镇妖塔使用 floors，其余使用 stages）。 */
export function wp11ModeStages(section: Wp11AnyModeConfig): readonly Wp11StageConfig[] {
  return 'floors' in section ? section.floors : section.stages;
}

/** 解析挑战目标：targetId 优先，其次 targetIndex。 */
export function wp11ResolveStage(
  stages: readonly Wp11StageConfig[],
  target: { targetId?: string; targetIndex?: number },
): Wp11StageConfig | undefined {
  if (target.targetId !== undefined) return stages.find((stage) => stage.id === target.targetId);
  if (target.targetIndex !== undefined) return stages.find((stage) => stage.index === target.targetIndex);
  return undefined;
}

/* -------------------------------------------------------------------------- */
/* 解锁与层数                                                                  */
/* -------------------------------------------------------------------------- */

/** 关卡是否已解锁：层塔必须按层推进（仅允许挑战下一层或已通关层），其余模式默认全部开放。 */
export function wp11IsStageUnlocked(input: {
  tower: boolean;
  maxCleared: number;
  stageIndex: number;
}): boolean {
  if (!input.tower) return true;
  return input.stageIndex <= input.maxCleared + 1;
}

/** 层塔当前应挑战的下一层（已全部通关时返回总层数）。 */
export function wp11NextStageIndex(maxCleared: number, totalStages: number): number {
  if (totalStages <= 0) return 1;
  return Math.min(totalStages, Math.max(1, maxCleared + 1));
}

export function wp11DailyRemaining(dailyLimit: number, used: number): number {
  return Math.max(0, dailyLimit - Math.max(0, used));
}

export type Wp11BlockReason = 'NO_CLEAR' | 'LOCKED' | 'DAILY_LIMIT' | 'SWEEP_DISABLED' | 'SWEEP_LIMIT' | 'NOT_FOUND';

export interface Wp11ChallengeCheckInput {
  tower: boolean;
  maxCleared: number;
  stageIndex: number;
  dailyUsed: number;
  dailyLimit: number;
}

export function wp11CheckChallenge(input: Wp11ChallengeCheckInput): { ok: true } | { ok: false; reason: Wp11BlockReason } {
  if (!wp11IsStageUnlocked({ tower: input.tower, maxCleared: input.maxCleared, stageIndex: input.stageIndex })) {
    return { ok: false, reason: 'LOCKED' };
  }
  if (wp11DailyRemaining(input.dailyLimit, input.dailyUsed) <= 0) {
    return { ok: false, reason: 'DAILY_LIMIT' };
  }
  return { ok: true };
}

export interface Wp11SweepCheckInput {
  tower: boolean;
  maxCleared: number;
  sweepUsed: number;
  sweepLimit: number;
  toIndex?: number;
}

export function wp11CheckSweep(
  input: Wp11SweepCheckInput,
): { ok: true; targetIndex: number } | { ok: false; reason: Wp11BlockReason } {
  if (input.sweepLimit <= 0) return { ok: false, reason: 'SWEEP_DISABLED' };
  if (input.sweepUsed >= input.sweepLimit) return { ok: false, reason: 'SWEEP_LIMIT' };
  if (input.maxCleared <= 0) return { ok: false, reason: 'NO_CLEAR' };
  const targetIndex = input.toIndex ?? input.maxCleared;
  if (targetIndex < 1 || targetIndex > input.maxCleared) return { ok: false, reason: 'LOCKED' };
  return { ok: true, targetIndex };
}

/** 扫荡范围（1..targetIndex，最多 maxStages 层）。 */
export function wp11SweepRange(targetIndex: number, maxStages: number): number[] {
  const cap = Math.max(0, Math.min(targetIndex, maxStages));
  const result: number[] = [];
  for (let i = 1; i <= cap; i += 1) result.push(i);
  return result;
}

/* -------------------------------------------------------------------------- */
/* 消耗与奖励                                                                  */
/* -------------------------------------------------------------------------- */

export interface Wp11ChallengeCost {
  stamina: number;
  gold: number;
  dailyAttempts: number;
}

export function wp11ChallengeCost(stage: Pick<Wp11StageConfig, 'staminaCost'>): Wp11ChallengeCost {
  return { stamina: Math.max(0, stage.staminaCost), gold: 0, dailyAttempts: 1 };
}

export function wp11SweepCost(config: Pick<Wp11AnyModeConfig, 'sweepStaminaCost'>): Wp11ChallengeCost {
  return { stamina: Math.max(0, config.sweepStaminaCost), gold: 0, dailyAttempts: 1 };
}

export function wp11SelectRewards(
  stage: Pick<Wp11StageConfig, 'firstClearRewards' | 'repeatRewards'>,
  firstClear: boolean,
): Reward[] {
  return (firstClear ? stage.firstClearRewards : stage.repeatRewards).map((reward) => ({ ...reward }));
}

/** 合并同类型奖励（ITEM 再按 itemId），保留首次出现顺序。 */
export function wp11MergeRewards(rewards: readonly Reward[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const reward of rewards) {
    if (reward.amount <= 0) continue;
    const key = reward.type === 'ITEM' ? `ITEM:${reward.itemId ?? ''}` : reward.type;
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, { ...existing, amount: existing.amount + reward.amount });
    } else {
      merged.set(key, { ...reward });
    }
  }
  return [...merged.values()];
}

export function wp11SweepRewards(stages: readonly Wp11StageConfig[]): Reward[] {
  return wp11MergeRewards(stages.flatMap((stage) => stage.repeatRewards));
}

/* -------------------------------------------------------------------------- */
/* 木人巷：伤害 / 回合试炼                                                     */
/* -------------------------------------------------------------------------- */

export interface Wp11BattleEvaluation {
  won: boolean;
  turns: number;
  damageDealt: number;
  enemyHpPct: number;
  playerSurvivors: number;
  enemySurvivors: number;
}

export function wp11EvaluateBattle(report: Pick<BattleReport, 'summary'>): Wp11BattleEvaluation {
  const summary = report.summary;
  return {
    won: summary.winnerSide === 'PLAYER',
    turns: summary.roundsPlayed,
    damageDealt: Math.max(0, summary.playerTotalDamage),
    enemyHpPct: summary.enemyHpPct,
    playerSurvivors: summary.playerSurvivors,
    enemySurvivors: summary.enemySurvivors,
  };
}

export interface Wp11DummyEvaluation extends Wp11BattleEvaluation {
  maxTurn: number;
  withinTurnLimit: boolean;
  completed: boolean;
}

/** 木人巷结算：回合数内战胜守关木人方算通关（超出回合按未完成计）。 */
export function wp11EvaluateDummyReport(
  report: Pick<BattleReport, 'summary'>,
  maxTurn: number,
): Wp11DummyEvaluation {
  const base = wp11EvaluateBattle(report);
  const withinTurnLimit = base.turns <= maxTurn;
  return {
    ...base,
    maxTurn,
    withinTurnLimit,
    completed: base.won && withinTurnLimit,
  };
}

/** 伤害榜/成就里程碑：返回当前最高伤害已达到的里程碑 ID 列表。 */
export function wp11ReachedMilestones(bestScore: number, milestones: readonly Pick<Wp11DamageMilestone, 'id' | 'minDamage'>[]): string[] {
  return milestones.filter((milestone) => bestScore >= milestone.minDamage).map((milestone) => milestone.id);
}

export function wp11BestScore(previousBest: number, score: number): number {
  return Math.max(Math.max(0, previousBest), Math.max(0, score));
}

/* -------------------------------------------------------------------------- */
/* 兑泽寺：条件判定（6 类条件逐条判断，不能只看胜负）                          */
/* -------------------------------------------------------------------------- */

export interface Wp11LakeTempleContext {
  playerUnitCount: number;
  enemyUnitCount: number;
}

/**
 * 兑泽寺条件类型（lake_temple_condition_types 1..6）：
 * 1 = n 回合内胜利；2 = 大胜（至少 n 名存活）；3 = 完胜（n 回合内全歼）；
 * 4 = 胜利且阵亡不超过 n 将；5 = 胜利且击杀敌方至少 n 个单位；6 = 我方至少 n 名存活。
 */
export function wp11EvaluateLakeTempleCondition(
  condition: Pick<Wp11StageCondition, 'type' | 'param'>,
  report: Pick<BattleReport, 'summary' | 'finalUnits'>,
  context?: Wp11LakeTempleContext,
): boolean {
  const summary = report.summary;
  if (summary.winnerSide !== 'PLAYER') return false;
  const playerUnits = report.finalUnits.filter((unit) => unit.side === 'PLAYER');
  const enemyUnits = report.finalUnits.filter((unit) => unit.side === 'ENEMY');
  const playerCount = context?.playerUnitCount ?? playerUnits.length;
  const enemyCount = context?.enemyUnitCount ?? enemyUnits.length;
  const survivors = summary.playerSurvivors;
  const killed = Math.max(0, enemyCount - summary.enemySurvivors);
  const param = Math.max(0, condition.param);

  switch (condition.type) {
    case 1:
      return summary.roundsPlayed <= param;
    case 2:
      return survivors >= Math.max(1, param);
    case 3:
      return summary.roundsPlayed <= Math.max(1, param) && summary.enemySurvivors === 0;
    case 4:
      return Math.max(0, playerCount - survivors) <= param;
    case 5:
      return killed >= Math.max(1, param);
    case 6:
      return survivors >= Math.max(1, param);
    default:
      return true;
  }
}

/* -------------------------------------------------------------------------- */
/* 斩妖训练：鼓舞 Buff / 冷却 / 刷新费用                                       */
/* -------------------------------------------------------------------------- */

export interface Wp11SealMonsterExpResult {
  baseExp: number;
  bonusExp: number;
  totalExp: number;
  buffStacks: number;
}

/** 斩妖训练经验：基础经验 + 按鼓舞层数查 sealmonster_buffs 表的额外经验。 */
export function wp11SealMonsterExp(
  baseExp: number,
  buffStacks: number,
  buffs: readonly { buff: number; exp: number }[],
): Wp11SealMonsterExpResult {
  const stacks = Math.max(0, Math.floor(buffStacks));
  const bonusExp = stacks > 0 && buffs.length > 0 ? buffs[Math.min(stacks - 1, buffs.length - 1)]!.exp : 0;
  const safeBase = Math.max(0, Math.floor(baseExp));
  return { baseExp: safeBase, bonusExp, totalExp: safeBase + bonusExp, buffStacks: stacks };
}

export function wp11MaxBuffStacks(buffs: readonly { buff: number }[]): number {
  return Math.max(0, buffs.length);
}

/** 斩妖训练刷新鼓舞所需元宝（第 n 次刷新从 sealmonster_refresh_golds 查表）。 */
export function wp11RefreshGoldCost(refreshCount: number, refreshGolds: readonly { times: number; gold?: number }[]): number {
  if (refreshCount <= 0) return 0;
  const row = refreshGolds[Math.min(refreshCount, refreshGolds.length - 1)];
  return row?.gold ?? 0;
}

/* -------------------------------------------------------------------------- */
/* 八卦塔：抽奖剔除与购买次数                                                   */
/* -------------------------------------------------------------------------- */

export function wp11WeightedPick<T extends { weight: number }>(pool: readonly T[], unitRoll: number): T | undefined {
  if (pool.length === 0) return undefined;
  const total = pool.reduce((sum, item) => sum + Math.max(1, item.weight), 0);
  const roll = Math.min(Math.max(unitRoll, 0), 0.999999999) * total;
  let acc = 0;
  for (const item of pool) {
    acc += Math.max(1, item.weight);
    if (roll < acc) return item;
  }
  return pool[pool.length - 1];
}

export interface Wp11BaguaBuyQuote {
  times: number;
  costGold: number;
}

/** 八卦塔购买挑战次数报价：purchasedCount 为当天已购买次数（从 0 开始）。 */
export function wp11BaguaBuyQuote(
  buys: readonly Pick<Wp11ChallengeTimeBuy, 'times' | 'param' | 'needTreasure'>[],
  purchasedCount: number,
): Wp11BaguaBuyQuote | null {
  if (buys.length === 0) return null;
  if (purchasedCount >= buys.length) return null;
  const row = buys[Math.min(Math.max(0, purchasedCount), buys.length - 1)]!;
  return { times: row.times, costGold: Math.max(0, row.param) };
}

/** 八卦塔宝箱剔除费用（按已剔除数量取 removeCosts 档位，末档封顶）。 */
export function wp11BaguaRemoveCost(removeCosts: readonly number[], removedCount: number): number {
  if (removeCosts.length === 0) return 0;
  const idx = Math.min(Math.max(0, removedCount), removeCosts.length - 1);
  return Math.max(0, removeCosts[idx] ?? 0);
}

/* -------------------------------------------------------------------------- */
/* 外传 / 无尽幻境：波次强度与成就里程碑                                         */
/* -------------------------------------------------------------------------- */

/** 波次强度倍率：第 1 波 1.0，每波 +15%，上限 4.0。 */
export function wp11WaveMultiplier(waveIndex: number, totalWaves = 5): number {
  const safeTotal = Math.max(1, Math.floor(totalWaves));
  const idx = Math.min(Math.max(1, Math.floor(waveIndex)), safeTotal);
  return Math.min(4, Number((1 + 0.15 * (idx - 1)).toFixed(4)));
}

/** 外传/无尽幻境波次：按波次倍率放大敌方等级与星级（不改变槽位与 ID）。 */
export function wp11WaveEnemies(
  baseEnemies: readonly { heroId: string; level: number; slot: number; star?: number }[],
  waveIndex: number,
  totalWaves = 5,
): { heroId: string; level: number; slot: number; star: number }[] {
  const multiplier = wp11WaveMultiplier(waveIndex, totalWaves);
  const safeWave = Math.min(Math.max(1, Math.floor(waveIndex)), Math.max(1, Math.floor(totalWaves)));
  return baseEnemies.map((enemy) => ({
    heroId: enemy.heroId,
    level: Math.max(1, Math.round(enemy.level * multiplier)),
    slot: enemy.slot,
    star: Math.min(5, Math.max(1, enemy.star ?? 1) + (safeWave >= Math.max(2, totalWaves) ? 1 : 0)),
  }));
}

export interface Wp11AchievementMilestone {
  id: string;
  threshold: number;
  rewards: Reward[];
}

/** 成就里程碑：返回达到阈值且尚未领取的里程碑。 */
export function wp11PendingMilestones(
  score: number,
  milestones: readonly Wp11AchievementMilestone[],
  claimedIds: readonly string[],
): Wp11AchievementMilestone[] {
  const claimed = new Set(claimedIds);
  return milestones.filter((milestone) => !claimed.has(milestone.id) && score >= milestone.threshold);
}

export function wp11ClaimKey(kind: 'first' | 'chest' | 'milestone' | 'sweep', id: string): string {
  return `${kind}:${id}`;
}

/* -------------------------------------------------------------------------- */
/* 视图辅助                                                                    */
/* -------------------------------------------------------------------------- */

export function wp11BuildEnemyViews(
  enemies: readonly { heroId: string; level: number; slot: number; star?: number }[],
  heroNameById: ReadonlyMap<string, string>,
): Wp11EnemyView[] {
  return enemies.map((enemy) => ({
    heroId: enemy.heroId,
    level: enemy.level,
    slot: enemy.slot,
    star: enemy.star ?? 1,
    name: heroNameById.get(enemy.heroId) ?? enemy.heroId,
  }));
}

export function wp11ModeLabelFor(mode: Wp11PveMode): string {
  switch (mode) {
    case 'dummy':
      return '木人巷';
    case 'zhenyaota':
      return '镇妖塔';
    case 'trials':
      return '试炼塔';
    case 'bagua':
      return '八卦塔';
    case 'earthPavilion':
      return '地阁';
    case 'sealMonster':
      return '斩妖训练';
    case 'lakeTemple':
      return '兑泽寺';
  }
}

export type { Wp11ModeStateView, Wp11StageView, Wp11ChestItem };
