import {
  AchievementClaimResponseSchema,
  ArenaChallengeResponseSchema,
  ArenaClaimResponseSchema,
  ArenaDefenseResponseSchema,
  ArenaHistoryResponseSchema,
  ArenaRankingResponseSchema,
  CatalogResponseSchema,
  ChatHistoryResponseSchema,
  CodexResponseSchema,
  HeroAscendResponseSchema,
  HeroLevelUpResponseSchema,
  InventoryViewResponseSchema,
  MazeMoveResponseSchema,
  MazeStateResponseSchema,
  RecruitResponseSchema,
  SellResponseSchema,
  StarSpiritActivateResponseSchema,
  TechResearchResponseSchema,
  WelfareResponseSchema,
} from '@js/shared';
import type {
  AchievementClaimResponse,
  ArenaChallengeResponse,
  ArenaClaimResponse,
  ArenaDefenseResponse,
  ArenaHistoryResponse,
  ArenaRankingResponse,
  CatalogResponse,
  ChatHistoryResponse,
  CodexResponse,
  FormationSlot,
  HeroAscendResponse,
  HeroLevelUpResponse,
  InventoryViewResponse,
  MazeMoveResponse,
  MazeStateResponse,
  RecruitResponse,
  SellResponse,
  StarSpiritActivateResponse,
  TechResearchResponse,
  WelfareResponse,
} from '@js/shared';
import { apiRequest } from './http';

export type InventorySortBy = 'QUALITY' | 'CATEGORY' | 'QUANTITY';

/**
 * Phase 5 全部玩家侧 REST 接口（养成 / 道具栏 / 星灵科技 / 神将榜 / 社交日常；旧 4 槽装备与护符已随 Wave R3 下线，统一归口 WP10 API）。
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

  /* ------------------------------ 背包（道具栏，仅道具） -------------------- */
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
};
