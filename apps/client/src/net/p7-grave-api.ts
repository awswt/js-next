import { z } from 'zod';
import {
  BattleReportSchema,
  PlayerStateResponseSchema,
  RewardSchema,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * R3-B 31 地宫（皇陵探宝） + 32 洞天福地 客户端 REST API。
 * 所有服务端响应均经 Zod 校验；战斗、发奖、次数与进度全部以服务端权威结果为准。
 */

const DailyCounterSchema = z.object({
  used: z.number().int(),
  limit: z.number().int(),
});

export const P7DispatchViewSchema = z.object({
  id: z.number().int(),
  dongtianId: z.string(),
  dongtianName: z.string(),
  heroIds: z.array(z.string()),
  startedAt: z.number(),
  finishAt: z.number(),
  status: z.enum(['ACTIVE', 'CLAIMED', 'CANCELLED']),
  claimable: z.boolean(),
  rewardsPreview: z.array(RewardSchema),
});
export type P7DispatchView = z.infer<typeof P7DispatchViewSchema>;

export const P7ResearchSchoolViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  maxLevel: z.number().int(),
  level: z.number().int(),
  bonusPerLevelPct: z.number(),
  currentBonusPct: z.number(),
  nextCost: z
    .object({
      copper: z.number().int(),
      spirit: z.number().int(),
    })
    .nullable(),
  canResearch: z.boolean(),
});
export type P7ResearchSchoolView = z.infer<typeof P7ResearchSchoolViewSchema>;

export const P7GraveProgressViewSchema = z.object({
  cleared: z.boolean(),
  clears: z.number().int(),
  firstClearedAt: z.number().nullable(),
  pendingChests: z.number().int(),
  chestsClaimed: z.number().int(),
});
export type P7GraveProgressView = z.infer<typeof P7GraveProgressViewSchema>;

export const P7DongtianStateItemSchema = z.object({
  id: z.string(),
  origId: z.number().int(),
  name: z.string(),
  difficulty: z.string(),
  visibleLevel: z.number().int(),
  unlockLevel: z.number().int(),
  dimension: z.number().int(),
  unlocked: z.boolean(),
  dispatchDurationSec: z.number().int(),
  effectiveDurationSec: z.number().int(),
  dispatchRewards: z.array(RewardSchema),
  activeDispatch: P7DispatchViewSchema.nullable(),
});
export type P7DongtianStateItem = z.infer<typeof P7DongtianStateItemSchema>;

export const P7GraveStateItemSchema = z.object({
  id: z.string(),
  origId: z.number().int(),
  name: z.string(),
  icon: z.string(),
  minLevel: z.number().int(),
  maxLevel: z.number().int(),
  recommendedPower: z.number(),
  unlocked: z.boolean(),
  cleared: z.boolean(),
  clears: z.number().int(),
  firstClearedAt: z.number().nullable(),
  pendingChests: z.number().int(),
  chestsClaimed: z.number().int(),
  canChallenge: z.boolean(),
  dailyLimit: z.number().int(),
  enemyCount: z.number().int(),
});
export type P7GraveStateItem = z.infer<typeof P7GraveStateItemSchema>;

export const P7DongtianGraveStateSchema = z.object({
  date: z.string(),
  playerLevel: z.number().int(),
  dispatchMaxHeroes: z.number().int().positive().default(3),
  dongtianDaily: DailyCounterSchema,
  graveDaily: DailyCounterSchema,
  dongtians: z.array(P7DongtianStateItemSchema),
  graves: z.array(P7GraveStateItemSchema),
  dispatches: z.array(P7DispatchViewSchema),
  research: z.object({ schools: z.array(P7ResearchSchoolViewSchema) }),
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianGraveState = z.infer<typeof P7DongtianGraveStateSchema>;

export const P7ExploreResponseSchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string(),
  name: z.string(),
  rewardCopper: z.number(),
  rewardSpirit: z.number(),
  rewards: z.array(RewardSchema),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  playerState: PlayerStateResponseSchema,
  won: z.boolean().optional(),
  firstClear: z.boolean().optional(),
  chestUnlocked: z.boolean().optional(),
  battleReport: BattleReportSchema.optional(),
  progress: P7GraveProgressViewSchema.optional(),
});
export type P7ExploreResponse = z.infer<typeof P7ExploreResponseSchema>;

export const P7GraveChestClaimResponseSchema = z.object({
  graveId: z.string(),
  rewards: z.array(RewardSchema),
  pendingChests: z.number().int(),
  chestsClaimed: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestClaimResponse = z.infer<typeof P7GraveChestClaimResponseSchema>;

export const P7DongtianDispatchResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchResponse = z.infer<typeof P7DongtianDispatchResponseSchema>;

export const P7DongtianDispatchClaimResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  rewards: z.array(RewardSchema),
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianDispatchClaimResponse = z.infer<
  typeof P7DongtianDispatchClaimResponseSchema
>;

export const P7DongtianCancelResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  playerState: PlayerStateResponseSchema,
});

export const P7DongtianResearchResponseSchema = z.object({
  school: P7ResearchSchoolViewSchema,
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianResearchResponse = z.infer<
  typeof P7DongtianResearchResponseSchema
>;

export const p7GraveApi = {
  /** 洞天/皇陵全域状态：进度、次数、可挑战冢、宝箱、派遣、研究、玩家快照 */
  getState: (): Promise<P7DongtianGraveState> =>
    apiRequest('/p7/dongtian-grave/state', {
      schema: P7DongtianGraveStateSchema,
    }),

  /** 洞天探索（每日限次采集） / 皇陵地宫挑战（真实战斗 + 首通 + 掉落） */
  explore: (kind: 'dongtian' | 'grave', id: string): Promise<P7ExploreResponse> =>
    apiRequest('/p7/dongtian-grave/explore', {
      method: 'POST',
      body: { kind, id },
      schema: P7ExploreResponseSchema,
    }),

  /** 领取已通关冢解锁的宝箱 */
  claimChest: (graveId: string): Promise<P7GraveChestClaimResponse> =>
    apiRequest('/p7/dongtian-grave/chest/claim', {
      method: 'POST',
      body: { graveId },
      schema: P7GraveChestClaimResponseSchema,
    }),

  /** 派遣武将驻守洞天，按配置时长产出资源/材料 */
  dispatch: (dongtianId: string, heroIds: string[]): Promise<P7DongtianDispatchResponse> =>
    apiRequest('/p7/dongtian-grave/dongtian/dispatch', {
      method: 'POST',
      body: { dongtianId, heroIds },
      schema: P7DongtianDispatchResponseSchema,
    }),

  /** 领取到期派遣产出 */
  claimDispatch: (dispatchId: number): Promise<P7DongtianDispatchClaimResponse> =>
    apiRequest('/p7/dongtian-grave/dongtian/claim', {
      method: 'POST',
      body: { dispatchId },
      schema: P7DongtianDispatchClaimResponseSchema,
    }),

  /** 取消派遣（放弃本次产出） */
  cancelDispatch: (dispatchId: number) =>
    apiRequest('/p7/dongtian-grave/dongtian/cancel', {
      method: 'POST',
      body: { dispatchId },
      schema: P7DongtianCancelResponseSchema,
    }),

  /** 研究洞天流派：消耗铜钱/灵晶提升产出加成或缩短派遣时长 */
  research: (school: string): Promise<P7DongtianResearchResponse> =>
    apiRequest('/p7/dongtian-grave/dongtian/research', {
      method: 'POST',
      body: { school },
      schema: P7DongtianResearchResponseSchema,
    }),
};
