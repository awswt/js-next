import {
  AchievementClaimResponseSchema,
  AmuletsResponseSchema,
  AmuletEquipResponseSchema,
  ArenaChallengeResponseSchema,
  ArenaClaimResponseSchema,
  ArenaDefenseResponseSchema,
  ArenaHistoryResponseSchema,
  ArenaRankingResponseSchema,
  AutoEquipResponseSchema,
  CatalogResponseSchema,
  ChatHistoryResponseSchema,
  CodexResponseSchema,
  EnhanceResponseSchema,
  EquipmentListResponseSchema,
  EquipResponseSchema,
  FairiesResponseSchema,
  FairyDeployResponseSchema,
  HeroAscendResponseSchema,
  HeroLevelUpResponseSchema,
  InventoryViewResponseSchema,
  MazeMoveResponseSchema,
  MazeStateResponseSchema,
  RecruitResponseSchema,
  ReforgeResponseSchema,
  SellResponseSchema,
  StarSpiritActivateResponseSchema,
  TechResearchResponseSchema,
  WelfareResponseSchema,
  YabiaoClaimResponseSchema,
  YabiaoRaidResponseSchema,
  YabiaoStartResponseSchema,
  YabiaoViewResponseSchema,
} from '@js/shared';
import type {
  AchievementClaimResponse,
  AmuletEquipResponse,
  AmuletsResponse,
  ArenaChallengeResponse,
  ArenaClaimResponse,
  ArenaDefenseResponse,
  ArenaHistoryResponse,
  ArenaRankingResponse,
  AutoEquipResponse,
  CatalogResponse,
  ChatHistoryResponse,
  CodexResponse,
  EnhanceResponse,
  EquipmentListResponse,
  EquipmentSlotName,
  EquipResponse,
  FairiesResponse,
  FairyDeployResponse,
  FormationSlot,
  HeroAscendResponse,
  HeroLevelUpResponse,
  InventoryViewResponse,
  MazeMoveResponse,
  MazeStateResponse,
  RecruitResponse,
  ReforgeResponse,
  SellResponse,
  StarSpiritActivateResponse,
  TechResearchResponse,
  WelfareResponse,
  YabiaoClaimResponse,
  YabiaoRaidResponse,
  YabiaoStartResponse,
  YabiaoViewResponse,
} from '@js/shared';
import { apiRequest } from './http';

export type InventorySortBy = 'QUALITY' | 'CATEGORY' | 'QUANTITY';

/**
 * Phase 5 全部玩家侧 REST 接口（养成 / 装备 / 星灵护符 / 神将榜 / 社交日常）。
 * 所有响应均经 Zod 校验；资源扣减与结算由权威服务端完成，前端只做投影展示。
 */
export const phase5Api = {
  /* ------------------------------ 聚贤馆与武将 ------------------------------ */
  catalog: (): Promise<CatalogResponse> =>
    apiRequest('/catalog', { schema: CatalogResponseSchema, auth: false }),

  recruit: (poolId: string, count: 1 | 10): Promise<RecruitResponse> =>
    apiRequest('/recruit', {
      method: 'POST',
      body: { poolId, count },
      schema: RecruitResponseSchema,
    }),

  heroLevelUp: (heroId: string, steps?: number): Promise<HeroLevelUpResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/level-up`, {
      method: 'POST',
      body: steps !== undefined ? { steps } : {},
      schema: HeroLevelUpResponseSchema,
    }),

  heroAscend: (heroId: string): Promise<HeroAscendResponse> =>
    apiRequest(`/heroes/${encodeURIComponent(heroId)}/ascend`, {
      method: 'POST',
      body: {},
      schema: HeroAscendResponseSchema,
    }),

  codex: (): Promise<CodexResponse> => apiRequest('/codex', { schema: CodexResponseSchema }),

  /* ------------------------------ 装备与背包 ------------------------------ */
  equipmentList: (): Promise<EquipmentListResponse> =>
    apiRequest('/equipment', { schema: EquipmentListResponseSchema }),

  equip: (heroId: string, equipmentId: string): Promise<EquipResponse> =>
    apiRequest('/equipment/equip', {
      method: 'POST',
      body: { heroId, equipmentId },
      schema: EquipResponseSchema,
    }),

  unequip: (heroId: string, slot: EquipmentSlotName): Promise<EquipResponse> =>
    apiRequest('/equipment/unequip', {
      method: 'POST',
      body: { heroId, slot },
      schema: EquipResponseSchema,
    }),

  enhance: (equipmentId: string): Promise<EnhanceResponse> =>
    apiRequest('/equipment/enhance', {
      method: 'POST',
      body: { equipmentId },
      schema: EnhanceResponseSchema,
    }),

  reforge: (equipmentId: string, lockIndices?: number[]): Promise<ReforgeResponse> =>
    apiRequest('/equipment/reforge', {
      method: 'POST',
      body: lockIndices && lockIndices.length > 0 ? { equipmentId, lockIndices } : { equipmentId },
      schema: ReforgeResponseSchema,
    }),

  autoEquip: (): Promise<AutoEquipResponse> =>
    apiRequest('/equipment/auto-equip', {
      method: 'POST',
      body: {},
      schema: AutoEquipResponseSchema,
    }),

  inventory: (by: InventorySortBy = 'QUALITY'): Promise<InventoryViewResponse> =>
    apiRequest(`/inventory?by=${encodeURIComponent(by)}`, { schema: InventoryViewResponseSchema }),

  sortInventory: (by: InventorySortBy): Promise<InventoryViewResponse> =>
    apiRequest('/inventory/sort', {
      method: 'POST',
      body: { by },
      schema: InventoryViewResponseSchema,
    }),

  sell: (
    kind: 'ITEM' | 'EQUIPMENT',
    targetId: string,
    quantity?: number,
  ): Promise<SellResponse> =>
    apiRequest('/inventory/sell', {
      method: 'POST',
      body: quantity !== undefined ? { kind, targetId, quantity } : { kind, targetId },
      schema: SellResponseSchema,
    }),

  /* ------------------------------ 星灵 / 护符 / 灵兽 / 科技 ------------------------------ */
  amulets: (): Promise<AmuletsResponse> => apiRequest('/amulets', { schema: AmuletsResponseSchema }),

  equipAmulet: (heroId: string, amuletInstanceId: string | null): Promise<AmuletEquipResponse> =>
    apiRequest('/amulets/equip', {
      method: 'POST',
      body: { heroId, amuletInstanceId },
      schema: AmuletEquipResponseSchema,
    }),

  fairies: (): Promise<FairiesResponse> =>
    apiRequest('/fairies', { schema: FairiesResponseSchema }),

  deployFairy: (fairyId: string | null): Promise<FairyDeployResponse> =>
    apiRequest('/fairies/deploy', {
      method: 'POST',
      body: { fairyId },
      schema: FairyDeployResponseSchema,
    }),

  activateStarSpirit: (nodeId: string): Promise<StarSpiritActivateResponse> =>
    apiRequest('/star-spirits/activate', {
      method: 'POST',
      body: { nodeId },
      schema: StarSpiritActivateResponseSchema,
    }),

  researchTech: (techId: string): Promise<TechResearchResponse> =>
    apiRequest(`/tech/${encodeURIComponent(techId)}/research`, {
      method: 'POST',
      body: {},
      schema: TechResearchResponseSchema,
    }),

  /* ------------------------------ 神将榜 ------------------------------ */
  arenaRanking: (): Promise<ArenaRankingResponse> =>
    apiRequest('/arena/ranking', { schema: ArenaRankingResponseSchema }),

  setArenaDefense: (formation: ReadonlyArray<FormationSlot>): Promise<ArenaDefenseResponse> =>
    apiRequest('/arena/defense', {
      method: 'PUT',
      body: { formation: formation.map((item) => ({ slot: item.slot, heroId: item.heroId })) },
      schema: ArenaDefenseResponseSchema,
    }),

  challengeArena: (
    defenderKind: 'PLAYER' | 'NPC',
    defenderId: string,
  ): Promise<ArenaChallengeResponse> =>
    apiRequest('/arena/challenge', {
      method: 'POST',
      body: { defenderKind, defenderId },
      schema: ArenaChallengeResponseSchema,
    }),

  claimArenaReward: (): Promise<ArenaClaimResponse> =>
    apiRequest('/arena/claim', { method: 'POST', body: {}, schema: ArenaClaimResponseSchema }),

  arenaHistory: (): Promise<ArenaHistoryResponse> =>
    apiRequest('/arena/history', { schema: ArenaHistoryResponseSchema }),

  /* ------------------------------ 社交与日常 ------------------------------ */
  welfare: (): Promise<WelfareResponse> =>
    apiRequest('/welfare', { schema: WelfareResponseSchema }),

  claimAchievement: (achievementId: string): Promise<AchievementClaimResponse> =>
    apiRequest('/welfare/claim', {
      method: 'POST',
      body: { achievementId },
      schema: AchievementClaimResponseSchema,
    }),

  chatHistory: (): Promise<ChatHistoryResponse> =>
    apiRequest('/chat/history', { schema: ChatHistoryResponseSchema }),

  maze: (): Promise<MazeStateResponse> => apiRequest('/maze', { schema: MazeStateResponseSchema }),

  mazeMove: (x: number, y: number): Promise<MazeMoveResponse> =>
    apiRequest('/maze/move', {
      method: 'POST',
      body: { x, y },
      schema: MazeMoveResponseSchema,
    }),

  yabiao: (): Promise<YabiaoViewResponse> =>
    apiRequest('/yabiao', { schema: YabiaoViewResponseSchema }),

  yabiaoStart: (qualityId: string): Promise<YabiaoStartResponse> =>
    apiRequest('/yabiao/start', {
      method: 'POST',
      body: { qualityId },
      schema: YabiaoStartResponseSchema,
    }),

  yabiaoClaim: (): Promise<YabiaoClaimResponse> =>
    apiRequest('/yabiao/claim', { method: 'POST', body: {}, schema: YabiaoClaimResponseSchema }),

  yabiaoRaid: (targetPlayerId: string): Promise<YabiaoRaidResponse> =>
    apiRequest('/yabiao/raid', {
      method: 'POST',
      body: { targetPlayerId },
      schema: YabiaoRaidResponseSchema,
    }),
};
