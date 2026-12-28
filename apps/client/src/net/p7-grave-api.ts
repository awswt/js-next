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
  eventType: z.enum(['NONE', 'EXTRA_CHEST', 'GUARD_BATTLE']).optional(),
  eventRewardsPreview: z.array(RewardSchema).optional(),
});
export type P7DispatchView = z.infer<typeof P7DispatchViewSchema>;

export const P7DispatchEventSchema = z.object({
  type: z.enum(['NONE', 'EXTRA_CHEST', 'GUARD_BATTLE']),
  rollBp: z.number().int().min(0),
  extraRewards: z.array(RewardSchema),
  guardWon: z.boolean().optional(),
  battleReport: BattleReportSchema.optional(),
});
export type P7DispatchEvent = z.infer<typeof P7DispatchEventSchema>;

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
  event: P7DispatchEventSchema.nullable().optional(),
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

/* ---- T6B-5 地宫 12 协议 + 洞天加速 ---- */

export const P7GravePocketItemSchema = z.object({
  id: z.number().int().positive(),
  label: z.string(),
  rewards: z.array(RewardSchema),
  disenchantable: z.boolean(),
});
export type P7GravePocketItem = z.infer<typeof P7GravePocketItemSchema>;

export const P7GraveCampaignViewSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  finish: z.number().int(),
  soldier: z.number().int(),
  showBoss: z.boolean(),
  reseted: z.boolean(),
  troopCount: z.number().int(),
  bossTroopId: z.number().int(),
});
export type P7GraveCampaignView = z.infer<typeof P7GraveCampaignViewSchema>;

export const P7GraveStatusSchema = z.object({
  date: z.string(),
  buytimes: z.number().int(),
  vipBuyCap: z.number().int(),
  times: z.number().int(),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  chests: z.array(z.number().int()),
  chestOpen: z.number().int(),
  chestTimes: z.number().int(),
  chestSize: z.number().int(),
  nextChestCost: z.number().int().nullable(),
  superchestTimes: z.number().int(),
  nextSuperChestCost: z.number().int(),
  eventChestTimes: z.number().int(),
  nextEventChestCost: z.number().int(),
  eventCap: z.number().int(),
  eventAvailable: z.boolean(),
  eventOrigIds: z.array(z.number().int()),
  pocket: z.array(P7GravePocketItemSchema),
  pocketMax: z.number().int(),
  nextBuytimesCost: z.number().int().nullable(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveStatus = z.infer<typeof P7GraveStatusSchema>;

export const P7GraveCampaignLoadResponseSchema = P7GraveCampaignViewSchema.extend({
  campaignId: z.number().int().nullable(),
  chests: z.array(z.number().int()),
  times: z.number().int(),
  buytimes: z.number().int(),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveCampaignLoadResponse = z.infer<typeof P7GraveCampaignLoadResponseSchema>;

export const P7GraveBattleResponseSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  idtroop: z.number().int(),
  isBoss: z.boolean(),
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: z.array(RewardSchema),
  firstClear: z.boolean(),
  cleared: z.boolean(),
  endgrave: z.boolean(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  times: z.number().int(),
  buytimes: z.number().int(),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveBattleResponse = z.infer<typeof P7GraveBattleResponseSchema>;

export const P7GraveBuyTimesResponseSchema = z.object({
  buytimes: z.number().int(),
  goldCost: z.number().int(),
  times: z.number().int(),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  gold: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveBuyTimesResponse = z.infer<typeof P7GraveBuyTimesResponseSchema>;

export const P7GraveAutoResponseSchema = z.object({
  graveId: z.string(),
  name: z.string(),
  times: z.number().int(),
  runtimes: z.number().int(),
  buytimes: z.number().int(),
  gold: z.number().int(),
  goldSpent: z.number().int(),
  qo: z.number().int(),
  soldCount: z.number().int(),
  bonuses: z.array(z.object({ won: z.boolean(), rewards: z.array(RewardSchema) })),
  totalRewards: z.array(RewardSchema),
  dailyUsed: z.number().int(),
  dailyLimit: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveAutoResponse = z.infer<typeof P7GraveAutoResponseSchema>;

export const P7GraveSurrenderResponseSchema = z.object({
  graveId: z.string(),
  reseted: z.boolean(),
  campaign: P7GraveCampaignViewSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveSurrenderResponse = z.infer<typeof P7GraveSurrenderResponseSchema>;

export const P7GraveChestOpenResponseSchema = z.object({
  graveId: z.string(),
  quality: z.enum(['bronze', 'silver', 'gold']),
  cost: z.number().int(),
  chestOpen: z.number().int(),
  chestTimes: z.number().int(),
  chests: z.array(z.number().int()),
  pocketItem: P7GravePocketItemSchema.nullable(),
  pocket: z.array(P7GravePocketItemSchema),
  pocketMax: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestOpenResponse = z.infer<typeof P7GraveChestOpenResponseSchema>;

export const P7GraveChestRefreshResponseSchema = z.object({
  chests: z.array(z.number().int()),
  chestOpen: z.number().int(),
  chestTimes: z.number().int(),
  buytimes: z.number().int(),
  goldCost: z.number().int(),
  gold: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveChestRefreshResponse = z.infer<typeof P7GraveChestRefreshResponseSchema>;

export const P7GraveSuperChestResponseSchema = z.object({
  graveId: z.string(),
  tier: z.number().int(),
  goldCost: z.number().int(),
  gold: z.number().int(),
  pocketItem: P7GravePocketItemSchema,
  pocket: z.array(P7GravePocketItemSchema),
  superchestTimes: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveSuperChestResponse = z.infer<typeof P7GraveSuperChestResponseSchema>;

export const P7GraveEventChestResponseSchema = z.object({
  graveId: z.string(),
  draws: z.number().int(),
  times: z.number().int(),
  goldCost: z.number().int(),
  gold: z.number().int(),
  bonus: z.array(RewardSchema),
  otherBonus: z.array(RewardSchema),
  milestoneReached: z.array(z.number().int()),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveEventChestResponse = z.infer<typeof P7GraveEventChestResponseSchema>;

export const P7GraveDisenchantResponseSchema = z.object({
  pocketId: z.number().int(),
  bonus: z.array(RewardSchema),
  pocket: z.array(P7GravePocketItemSchema),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveDisenchantResponse = z.infer<typeof P7GraveDisenchantResponseSchema>;

export const P7GraveLootAllResponseSchema = z.object({
  rewards: z.array(RewardSchema),
  pocket: z.array(P7GravePocketItemSchema),
  playerState: PlayerStateResponseSchema,
});
export type P7GraveLootAllResponse = z.infer<typeof P7GraveLootAllResponseSchema>;

export const P7DongtianSpeedupResponseSchema = z.object({
  dispatch: P7DispatchViewSchema,
  goldCost: z.number().int(),
  gold: z.number().int(),
  playerState: PlayerStateResponseSchema,
});
export type P7DongtianSpeedupResponse = z.infer<typeof P7DongtianSpeedupResponseSchema>;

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

  /** 洞天派遣元宝加速：立即完成驻守 */
  speedupDispatch: (dispatchId: number): Promise<P7DongtianSpeedupResponse> =>
    apiRequest('/p7/dongtian-grave/dongtian/speedup', {
      method: 'POST',
      body: { dispatchId },
      schema: P7DongtianSpeedupResponseSchema,
    }),

  /* ---- 原版地宫协议（0x341~0x3DC） ---- */

  /** 0x343 Load：地宫全局状态（次数/宝箱/口袋/活动宝箱/当前战役） */
  loadGrave: (): Promise<P7GraveStatus> =>
    apiRequest('/p7/dongtian-grave/grave/load', {
      method: 'POST',
      body: {},
      schema: P7GraveStatusSchema,
    }),

  /** 0x341 LoadCampaign：进入指定皇陵战役 */
  loadCampaign: (graveId: string): Promise<P7GraveCampaignLoadResponse> =>
    apiRequest('/p7/dongtian-grave/grave/load-campaign', {
      method: 'POST',
      body: { graveId },
      schema: P7GraveCampaignLoadResponseSchema,
    }),

  /** 0x342 Battle：挑战当前战役的下一部队（返回标准 battleReport） */
  graveBattle: (graveId: string, idtroop: number): Promise<P7GraveBattleResponse> =>
    apiRequest('/p7/dongtian-grave/grave/battle', {
      method: 'POST',
      body: { graveId, idtroop },
      schema: P7GraveBattleResponseSchema,
    }),

  /** 0x344 BuyTimes：元宝购买今日挑战次数 */
  buyGraveTimes: (): Promise<P7GraveBuyTimesResponse> =>
    apiRequest('/p7/dongtian-grave/grave/buy-times', {
      method: 'POST',
      body: {},
      schema: P7GraveBuyTimesResponseSchema,
    }),

  /** 0x345 Auto：自动连续出征（自动买次数/自动出售） */
  autoGrave: (params: {
    graveId: string;
    autobuy: boolean;
    autosell: boolean;
    sellblue: boolean;
    times: number;
  }): Promise<P7GraveAutoResponse> =>
    apiRequest('/p7/dongtian-grave/grave/auto', {
      method: 'POST',
      body: params,
      schema: P7GraveAutoResponseSchema,
    }),

  /** 0x34D Surrender：战场投降（标记已重置） */
  surrenderGrave: (graveId: string): Promise<P7GraveSurrenderResponse> =>
    apiRequest('/p7/dongtian-grave/grave/surrender', {
      method: 'POST',
      body: { graveId },
      schema: P7GraveSurrenderResponseSchema,
    }),

  /** 0x34E OpenChest：消耗铜钱开启地宫宝箱 */
  openGraveChest: (graveId: string): Promise<P7GraveChestOpenResponse> =>
    apiRequest('/p7/dongtian-grave/grave/chest/open', {
      method: 'POST',
      body: { graveId },
      schema: P7GraveChestOpenResponseSchema,
    }),

  /** 0x34F RefreshChest：元宝刷新本轮 5 个宝箱 */
  refreshGraveChest: (): Promise<P7GraveChestRefreshResponse> =>
    apiRequest('/p7/dongtian-grave/grave/chest/refresh', {
      method: 'POST',
      body: {},
      schema: P7GraveChestRefreshResponseSchema,
    }),

  /** 0x35B SuperChest：元宝开启超级宝箱 */
  openGraveSuperChest: (graveId: string): Promise<P7GraveSuperChestResponse> =>
    apiRequest('/p7/dongtian-grave/grave/chest/super', {
      method: 'POST',
      body: { graveId },
      schema: P7GraveSuperChestResponseSchema,
    }),

  /** 0x3DC EventChest：活动冢（21~23）活动宝箱单抽 / 十连 */
  openGraveEventChest: (graveId: string, draws: 1 | 10): Promise<P7GraveEventChestResponse> =>
    apiRequest('/p7/dongtian-grave/grave/chest/event', {
      method: 'POST',
      body: { graveId, draws },
      schema: P7GraveEventChestResponseSchema,
    }),

  /** 0x350 Disenchant：分解口袋中的宝石/护符 */
  disenchantGravePocket: (pocketId: number): Promise<P7GraveDisenchantResponse> =>
    apiRequest('/p7/dongtian-grave/grave/pocket/disenchant', {
      method: 'POST',
      body: { pocketId },
      schema: P7GraveDisenchantResponseSchema,
    }),

  /** 0x351 LootAll：一键拾取口袋全部物品 */
  lootAllGravePocket: (): Promise<P7GraveLootAllResponse> =>
    apiRequest('/p7/dongtian-grave/grave/pocket/loot-all', {
      method: 'POST',
      body: {},
      schema: P7GraveLootAllResponseSchema,
    }),
};
