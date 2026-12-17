/**
 * Phase 5 REST / 推送契约：武将养成、装备、星灵护符、科技灵兽、神将榜、社交日常、聊天。
 * 所有写接口的权威结算在服务端完成，这里只描述可被 Zod 校验的请求与响应形状。
 */
import { z } from 'zod';
import { QUALITIES, HERO_CLASSES, FACTIONS } from '../types/enums.js';
import { BattleReportSchema } from '../battle/types.js';
import {
  FormationSlotSchema,
  HeroStateSchema,
  InventoryItemStateSchema,
  PlayerStateResponseSchema,
  RewardListSchema,
  TimestampSchema,
} from './api.schema.js';
import { AffixSchema, GameConfigSchema } from './game-config.schema.js';

const Id = z.string().min(1).max(128);
const NonNegInt = z.number().int().min(0);
const PosInt = z.number().int().positive();
const QualitySchema = z.enum(QUALITIES);
const Rewards = RewardListSchema;

/* ------------------------------ 通用 -------------------------------------- */

export const FragmentStateSchema = z.object({ templateId: Id, quantity: NonNegInt });
export type FragmentState = z.infer<typeof FragmentStateSchema>;

export const EquipmentSlotSchema = z.enum(['WEAPON', 'ARMOR', 'ACCESSORY', 'MOUNT']);
export type EquipmentSlotName = z.infer<typeof EquipmentSlotSchema>;

export const EquipmentInstanceStateSchema = z.object({
  id: Id,
  itemId: Id,
  name: z.string().min(1),
  slot: EquipmentSlotSchema,
  quality: QualitySchema,
  basePrice: NonNegInt,
  enhanceLevel: NonNegInt,
  extraStats: z.array(AffixSchema),
  equippedHeroId: z.string().min(1).nullable(),
  /** 装备模板基础加成 + 强化 + 洗练词条折算后的总战力分（仅展示） */
  powerScore: NonNegInt,
});
export type EquipmentInstanceState = z.infer<typeof EquipmentInstanceStateSchema>;

export const AmuletInstanceStateSchema = z.object({
  id: Id,
  amuletId: Id,
  equippedHeroId: z.string().min(1).nullable(),
});
export type AmuletInstanceState = z.infer<typeof AmuletInstanceStateSchema>;

/* ------------------------------ 聚贤馆招募 -------------------------------- */

export const RecruitRequestSchema = z.object({
  poolId: Id,
  count: z.union([z.literal(1), z.literal(10)]),
});
export type RecruitRequest = z.infer<typeof RecruitRequestSchema>;

export const RecruitResultSchema = z.object({
  templateId: Id,
  name: z.string().min(1),
  quality: QualitySchema,
  isNew: z.boolean(),
  heroId: z.string().min(1).nullable(),
  fragments: NonNegInt,
});
export type RecruitResult = z.infer<typeof RecruitResultSchema>;

export const RecruitResponseSchema = z.object({
  poolId: Id,
  results: z.array(RecruitResultSchema).min(1),
  cost: Rewards,
  pityCounter: NonNegInt,
  fragments: z.array(FragmentStateSchema),
  playerState: PlayerStateResponseSchema,
});
export type RecruitResponse = z.infer<typeof RecruitResponseSchema>;

/* ------------------------------ 武将升级 / 升星 / 图鉴 -------------------- */

export const HeroActionParamsSchema = z.object({ id: Id });
export type HeroActionParams = z.infer<typeof HeroActionParamsSchema>;

export const HeroLevelUpRequestSchema = z.object({ steps: z.number().int().min(1).max(50).optional() });
export type HeroLevelUpRequest = z.infer<typeof HeroLevelUpRequestSchema>;

export const HeroLevelUpResponseSchema = z.object({
  hero: HeroStateSchema,
  levelsGained: PosInt,
  cost: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type HeroLevelUpResponse = z.infer<typeof HeroLevelUpResponseSchema>;

export const HeroAscendRequestSchema = z.object({}).strict();
export const HeroAscendResponseSchema = z.object({
  hero: HeroStateSchema,
  fromStar: PosInt,
  toStar: PosInt,
  cost: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type HeroAscendResponse = z.infer<typeof HeroAscendResponseSchema>;

export const CodexEntrySchema = z.object({
  templateId: Id,
  name: z.string().min(1),
  title: z.string().min(1),
  quality: QualitySchema,
  faction: z.enum(FACTIONS),
  heroClass: z.enum(HERO_CLASSES),
  owned: z.boolean(),
  level: PosInt.nullable(),
  star: PosInt.nullable(),
  fragments: NonNegInt,
  skillIds: z.array(Id),
});
export type CodexEntry = z.infer<typeof CodexEntrySchema>;

export const CodexTierSchema = z.object({ ownedCount: PosInt, atkPct: z.number(), hpPct: z.number(), defPct: z.number() });

export const CodexResponseSchema = z.object({
  entries: z.array(CodexEntrySchema),
  ownedCount: PosInt,
  totalCount: PosInt,
  activeTier: CodexTierSchema.nullable(),
  nextTier: CodexTierSchema.nullable(),
  fragments: z.array(FragmentStateSchema),
});
export type CodexResponse = z.infer<typeof CodexResponseSchema>;

/* ------------------------------ 装备 -------------------------------- */

export const EquipmentListResponseSchema = z.object({
  instances: z.array(EquipmentInstanceStateSchema),
});
export type EquipmentListResponse = z.infer<typeof EquipmentListResponseSchema>;

export const EquipRequestSchema = z.object({ heroId: Id, equipmentId: Id });
export type EquipRequest = z.infer<typeof EquipRequestSchema>;

export const UnequipRequestSchema = z.object({ heroId: Id, slot: EquipmentSlotSchema });
export type UnequipRequest = z.infer<typeof UnequipRequestSchema>;

export const EquipResponseSchema = z.object({
  hero: HeroStateSchema,
  instances: z.array(EquipmentInstanceStateSchema),
  playerState: PlayerStateResponseSchema,
});
export type EquipResponse = z.infer<typeof EquipResponseSchema>;

export const EnhanceRequestSchema = z.object({ equipmentId: Id });
export type EnhanceRequest = z.infer<typeof EnhanceRequestSchema>;

export const EnhanceResponseSchema = z.object({
  instance: EquipmentInstanceStateSchema,
  cost: Rewards,
  hero: HeroStateSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type EnhanceResponse = z.infer<typeof EnhanceResponseSchema>;

export const ReforgeRequestSchema = z.object({
  equipmentId: Id,
  lockIndices: z.array(z.number().int().min(0).max(8)).max(8).optional(),
});
export type ReforgeRequest = z.infer<typeof ReforgeRequestSchema>;

export const ReforgeResponseSchema = z.object({
  instance: EquipmentInstanceStateSchema,
  before: z.array(AffixSchema),
  after: z.array(AffixSchema),
  cost: Rewards,
  hero: HeroStateSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type ReforgeResponse = z.infer<typeof ReforgeResponseSchema>;

export const AutoEquipRequestSchema = z.object({}).strict();
export const AutoEquipResponseSchema = z.object({
  assignments: z.array(
    z.object({ heroId: Id, slot: EquipmentSlotSchema, equipmentId: Id, replacedEquipmentId: Id.nullable() }),
  ),
  instances: z.array(EquipmentInstanceStateSchema),
  playerState: PlayerStateResponseSchema,
});
export type AutoEquipResponse = z.infer<typeof AutoEquipResponseSchema>;

export const InventoryViewResponseSchema = z.object({
  items: z.array(InventoryItemStateSchema),
  equipment: z.array(EquipmentInstanceStateSchema),
  orderKey: z.string().min(1),
});
export type InventoryViewResponse = z.infer<typeof InventoryViewResponseSchema>;

export const InventorySortRequestSchema = z.object({
  by: z.enum(['QUALITY', 'CATEGORY', 'QUANTITY']),
});
export type InventorySortRequest = z.infer<typeof InventorySortRequestSchema>;

export const SellRequestSchema = z.object({
  kind: z.enum(['ITEM', 'EQUIPMENT']),
  targetId: Id,
  quantity: z.number().int().min(1).max(9999).optional(),
});
export type SellRequest = z.infer<typeof SellRequestSchema>;

export const SellResponseSchema = z.object({
  kind: z.enum(['ITEM', 'EQUIPMENT']),
  targetId: Id,
  quantitySold: PosInt,
  copperGained: NonNegInt,
  items: z.array(InventoryItemStateSchema),
  equipment: z.array(EquipmentInstanceStateSchema),
  playerState: PlayerStateResponseSchema,
});
export type SellResponse = z.infer<typeof SellResponseSchema>;

/* ------------------------------ 护符 / 灵兽 ------------------------------- */

export const AmuletsResponseSchema = z.object({ owned: z.array(AmuletInstanceStateSchema) });
export type AmuletsResponse = z.infer<typeof AmuletsResponseSchema>;

export const AmuletEquipRequestSchema = z.object({
  heroId: Id,
  amuletInstanceId: z.string().min(1).nullable(),
});
export type AmuletEquipRequest = z.infer<typeof AmuletEquipRequestSchema>;

export const AmuletEquipResponseSchema = z.object({
  hero: HeroStateSchema,
  owned: z.array(AmuletInstanceStateSchema),
  playerState: PlayerStateResponseSchema,
});
export type AmuletEquipResponse = z.infer<typeof AmuletEquipResponseSchema>;

export const FairyDeployRequestSchema = z.object({ fairyId: z.string().min(1).nullable() });
export type FairyDeployRequest = z.infer<typeof FairyDeployRequestSchema>;

export const FairiesResponseSchema = z.object({
  fairyId: z.string().min(1).nullable(),
  unlockedIds: z.array(Id),
});
export type FairiesResponse = z.infer<typeof FairiesResponseSchema>;

export const FairyDeployResponseSchema = z.object({
  fairyId: z.string().min(1).nullable(),
  aura: z.array(AffixSchema),
  playerState: PlayerStateResponseSchema,
});
export type FairyDeployResponse = z.infer<typeof FairyDeployResponseSchema>;

/* ------------------------------ 星灵 / 科技 ------------------------------- */

export const StarSpiritActivateRequestSchema = z.object({ nodeId: Id });
export type StarSpiritActivateRequest = z.infer<typeof StarSpiritActivateRequestSchema>;

export const StarSpiritActivateResponseSchema = z.object({
  nodeId: Id,
  level: PosInt,
  bonuses: z.array(AffixSchema),
  cost: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type StarSpiritActivateResponse = z.infer<typeof StarSpiritActivateResponseSchema>;

export const TechResearchParamsSchema = z.object({ techId: Id });
export type TechResearchParams = z.infer<typeof TechResearchParamsSchema>;

export const TechResearchResponseSchema = z.object({
  techId: Id,
  level: PosInt,
  maxLevel: PosInt,
  bonusKind: z.string().min(1),
  bonusValuePct: z.number(),
  cost: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type TechResearchResponse = z.infer<typeof TechResearchResponseSchema>;

/* ------------------------------ 神将榜 ------------------------------------ */

export const ArenaEntryKindSchema = z.enum(['PLAYER', 'NPC']);
export type ArenaEntryKind = z.infer<typeof ArenaEntryKindSchema>;

export const ArenaEntryStateSchema = z.object({
  kind: ArenaEntryKindSchema,
  id: z.string().min(1),
  name: z.string().min(1),
  level: PosInt,
  combatPower: NonNegInt,
  rank: PosInt,
  updatedAt: TimestampSchema,
});
export type ArenaEntryState = z.infer<typeof ArenaEntryStateSchema>;

export const ArenaTierSchema = z.object({
  fromRank: PosInt,
  toRank: PosInt,
  rewards: Rewards,
});
export type ArenaTier = z.infer<typeof ArenaTierSchema>;

export const ArenaRankingResponseSchema = z.object({
  myRank: PosInt,
  myEntry: ArenaEntryStateSchema,
  entries: z.array(ArenaEntryStateSchema),
  targets: z.array(ArenaEntryStateSchema),
  claimedToday: z.boolean(),
  currentTier: ArenaTierSchema,
});
export type ArenaRankingResponse = z.infer<typeof ArenaRankingResponseSchema>;

export const ArenaDefenseRequestSchema = z.object({ formation: z.array(FormationSlotSchema).min(1).max(9) });
export type ArenaDefenseRequest = z.infer<typeof ArenaDefenseRequestSchema>;

export const ArenaDefenseResponseSchema = z.object({
  myEntry: ArenaEntryStateSchema,
  defenseFormation: z.array(FormationSlotSchema),
  playerState: PlayerStateResponseSchema,
});
export type ArenaDefenseResponse = z.infer<typeof ArenaDefenseResponseSchema>;

export const ArenaChallengeRequestSchema = z.object({
  defenderKind: ArenaEntryKindSchema,
  defenderId: Id,
});
export type ArenaChallengeRequest = z.infer<typeof ArenaChallengeRequestSchema>;

export const ArenaChallengeResponseSchema = z.object({
  won: z.boolean(),
  battleReport: BattleReportSchema,
  replayId: z.string().min(1),
  rewards: Rewards,
  rankBefore: PosInt,
  rankAfter: PosInt,
  opponent: ArenaEntryStateSchema,
  playerState: PlayerStateResponseSchema,
});
export type ArenaChallengeResponse = z.infer<typeof ArenaChallengeResponseSchema>;

export const ArenaClaimRequestSchema = z.object({}).strict();
export const ArenaClaimResponseSchema = z.object({
  date: z.string().min(1),
  rank: PosInt,
  tier: ArenaTierSchema,
  rewards: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type ArenaClaimResponse = z.infer<typeof ArenaClaimResponseSchema>;

export const ArenaHistoryItemSchema = z.object({
  id: Id,
  opponentId: z.string().min(1),
  opponentKind: ArenaEntryKindSchema,
  won: z.boolean(),
  seed: z.number().int().min(0),
  createdAt: TimestampSchema,
});
export type ArenaHistoryItem = z.infer<typeof ArenaHistoryItemSchema>;
export const ArenaHistoryResponseSchema = z.object({ replays: z.array(ArenaHistoryItemSchema) });
export type ArenaHistoryResponse = z.infer<typeof ArenaHistoryResponseSchema>;

/* ------------------------------ 福利成就 / 聊天 --------------------------- */

export const AchievementStateSchema = z.object({
  id: Id,
  name: z.string().min(1),
  description: z.string().min(1),
  kind: z.string().min(1),
  target: PosInt,
  progress: NonNegInt,
  claimable: z.boolean(),
  claimed: z.boolean(),
  rewards: Rewards,
});
export type AchievementState = z.infer<typeof AchievementStateSchema>;

export const WelfareResponseSchema = z.object({
  date: z.string().min(1),
  achievements: z.array(AchievementStateSchema),
  claimedCount: NonNegInt,
});
export type WelfareResponse = z.infer<typeof WelfareResponseSchema>;

export const AchievementClaimRequestSchema = z.object({ achievementId: Id });
export type AchievementClaimRequest = z.infer<typeof AchievementClaimRequestSchema>;

export const AchievementClaimResponseSchema = z.object({
  achievement: AchievementStateSchema,
  rewards: Rewards,
  playerState: PlayerStateResponseSchema,
});
export type AchievementClaimResponse = z.infer<typeof AchievementClaimResponseSchema>;

export const ChatMessageStateSchema = z.object({
  id: PosInt,
  channel: z.literal('world'),
  senderPlayerId: z.string().min(1),
  senderName: z.string().min(1),
  content: z.string().min(1),
  createdAt: TimestampSchema,
});
export type ChatMessageState = z.infer<typeof ChatMessageStateSchema>;

export const ChatHistoryResponseSchema = z.object({ messages: z.array(ChatMessageStateSchema) });
export type ChatHistoryResponse = z.infer<typeof ChatHistoryResponseSchema>;

/* ------------------------------ 秘宝迷宫 ---------------------------------- */

export const MAZE_TILE_TYPES = ['UNKNOWN', 'START', 'EMPTY', 'TREASURE', 'BLESSING', 'GUARD', 'CLEARED', 'EXIT'] as const;
export const MazeTileTypeSchema = z.enum(MAZE_TILE_TYPES);
export type MazeTileType = z.infer<typeof MazeTileTypeSchema>;
export const MAZE_STATUSES = ['ACTIVE', 'CLEARED', 'EXHAUSTED'] as const;
export const MazeStatusSchema = z.enum(MAZE_STATUSES);
export type MazeStatus = z.infer<typeof MazeStatusSchema>;

export const MazeCellViewSchema = z.object({
  x: z.number().int().min(0).max(8),
  y: z.number().int().min(0).max(8),
  revealed: z.boolean(),
  tile: MazeTileTypeSchema,
});
export type MazeCellView = z.infer<typeof MazeCellViewSchema>;

export const MazeStateSchema = z.object({
  date: z.string().min(1),
  seed: z.number().int().min(0),
  width: z.number().int().min(3).max(9),
  height: z.number().int().min(3).max(9),
  x: z.number().int().min(0).max(8),
  y: z.number().int().min(0).max(8),
  stepsLeft: NonNegInt,
  status: MazeStatusSchema,
  cells: z.array(MazeCellViewSchema),
});
export type MazeState = z.infer<typeof MazeStateSchema>;

export const MazeStateResponseSchema = z.object({ state: MazeStateSchema });
export type MazeStateResponse = z.infer<typeof MazeStateResponseSchema>;

export const MazeMoveRequestSchema = z.object({
  x: z.number().int().min(0).max(8),
  y: z.number().int().min(0).max(8),
});
export type MazeMoveRequest = z.infer<typeof MazeMoveRequestSchema>;

export const MazeMoveResponseSchema = z.object({
  state: MazeStateSchema,
  resultTile: MazeTileTypeSchema,
  rewards: Rewards,
  battleWon: z.boolean().nullable(),
  battleReport: BattleReportSchema.nullable(),
  playerState: PlayerStateResponseSchema,
});
export type MazeMoveResponse = z.infer<typeof MazeMoveResponseSchema>;

/* ------------------------------ 押镖劫镖 ---------------------------------- */

export const YabiaoStateSchema = z.object({
  status: z.enum(['IDLE', 'ESCORTING']),
  qualityId: Id.nullable(),
  startedAt: TimestampSchema.nullable(),
  endsAt: TimestampSchema.nullable(),
  rewardCopper: NonNegInt,
  escortsStartedToday: NonNegInt,
  raidsDoneToday: NonNegInt,
  raidsReceivedToday: NonNegInt,
  lastResetDate: z.string().nullable(),
});
export type YabiaoState = z.infer<typeof YabiaoStateSchema>;

export const YabiaoQueueEntrySchema = z.object({
  playerId: Id,
  name: z.string().min(1),
  level: PosInt,
  qualityId: Id,
  qualityName: z.string().min(1),
  rewardCopper: NonNegInt,
  startedAt: TimestampSchema,
  endsAt: TimestampSchema,
  raidsReceivedToday: NonNegInt,
  protected: z.boolean(),
  combatPower: NonNegInt,
});
export type YabiaoQueueEntry = z.infer<typeof YabiaoQueueEntrySchema>;

export const YabiaoViewResponseSchema = z.object({
  date: z.string().min(1),
  state: YabiaoStateSchema,
  queue: z.array(YabiaoQueueEntrySchema),
  dailyStartLimit: PosInt,
  dailyRaidLimit: PosInt,
  dailyRaidsReceivedLimit: PosInt,
});
export type YabiaoViewResponse = z.infer<typeof YabiaoViewResponseSchema>;

export const YabiaoStartRequestSchema = z.object({ qualityId: Id });
export type YabiaoStartRequest = z.infer<typeof YabiaoStartRequestSchema>;

export const YabiaoStartResponseSchema = z.object({ state: YabiaoStateSchema, playerState: PlayerStateResponseSchema });
export type YabiaoStartResponse = z.infer<typeof YabiaoStartResponseSchema>;

export const YabiaoClaimRequestSchema = z.object({}).strict();
export const YabiaoClaimResponseSchema = z.object({
  rewards: Rewards,
  state: YabiaoStateSchema,
  playerState: PlayerStateResponseSchema,
});
export type YabiaoClaimResponse = z.infer<typeof YabiaoClaimResponseSchema>;

export const YabiaoRaidRequestSchema = z.object({ targetPlayerId: Id });
export type YabiaoRaidRequest = z.infer<typeof YabiaoRaidRequestSchema>;

export const YabiaoRaidResponseSchema = z.object({
  won: z.boolean(),
  battleReport: BattleReportSchema,
  rewards: Rewards,
  lootCopper: NonNegInt,
  targetLossCopper: NonNegInt,
  targetPlayerId: Id,
  state: YabiaoStateSchema,
  playerState: PlayerStateResponseSchema,
});
export type YabiaoRaidResponse = z.infer<typeof YabiaoRaidResponseSchema>;

/* ------------------------------ 静态配置目录 ------------------------------ */

export const CatalogResponseSchema = z.object({
  gameConfig: GameConfigSchema,
  heroes: z.array(z.record(z.string(), z.unknown())),
  items: z.array(z.record(z.string(), z.unknown())),
  starSpirits: z.array(z.record(z.string(), z.unknown())),
  techTree: z.array(z.record(z.string(), z.unknown())),
});
export type CatalogResponse = z.infer<typeof CatalogResponseSchema>;
