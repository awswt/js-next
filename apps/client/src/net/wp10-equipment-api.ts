import {
  Wp10CatalogResponseSchema,
  Wp10EquipmentSetsResponseSchema,
  Wp10MutationResponseSchema,
  Wp10StateResponseSchema,
  Wp10TechBranchResponseSchema,
  Wp10TechBranchesResponseSchema,
  Wp10TechNodeDetailResponseSchema,
  type Wp10CatalogResponse,
  type Wp10EquipmentSetsResponse,
  type Wp10MutationResponse,
  type Wp10StateResponse,
  type Wp10TechBranchResponse,
  type Wp10TechBranchesResponse,
  type Wp10TechNodeDetailResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Phase 9.5 WP10 客户端 REST 契约：装备玄铁炼化 / 护符神铸 / 法宝 / 宝石符石 /
 * 1,200 节点科技树按分支懒加载。所有响应均经共享 Zod Schema 校验。
 */
export const wp10EquipmentApi = {
  catalog: (): Promise<Wp10CatalogResponse> =>
    apiRequest('/wp10/catalog', { schema: Wp10CatalogResponseSchema }),

  state: (): Promise<Wp10StateResponse> =>
    apiRequest('/wp10/state', { schema: Wp10StateResponseSchema }),

  equipmentSets: (): Promise<Wp10EquipmentSetsResponse> =>
    apiRequest('/equipment/sets', { schema: Wp10EquipmentSetsResponseSchema }),

  forge: (equipmentId: string, lockCount?: number): Promise<Wp10MutationResponse> =>
    apiRequest('/equipment/forge', {
      method: 'POST',
      body: { equipmentId, ...(lockCount !== undefined ? { lockCount } : {}) },
      schema: Wp10MutationResponseSchema,
    }),

  batchForge: (equipmentIds: readonly string[], lockCount?: number): Promise<Wp10MutationResponse> =>
    apiRequest('/equipment/batch-forge', {
      method: 'POST',
      body: { equipmentIds: [...equipmentIds], ...(lockCount !== undefined ? { lockCount } : {}) },
      schema: Wp10MutationResponseSchema,
    }),

  forgeExchange: (equipmentId: string): Promise<Wp10MutationResponse> =>
    apiRequest('/equipment/forge/exchange', {
      method: 'POST',
      body: { equipmentId },
      schema: Wp10MutationResponseSchema,
    }),

  equipEquipment: (equipmentId: string, heroId: string | null): Promise<Wp10MutationResponse> =>
    apiRequest(`/equipment/${encodeURIComponent(equipmentId)}/equip`, {
      method: 'POST',
      body: { heroId },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 08：装备附魔（消耗铜钱，按品质档位受玄铁炼化等级门槛限制）。 */
  enchantEquipment: (equipmentId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/equipment/${encodeURIComponent(equipmentId)}/enchant`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 08：挖矿（sliver=灵石镐扣铜钱；gold=金龙镐扣元宝），累计次数命中里程碑发强化石。 */
  enchantDig: (mode: 'sliver' | 'gold'): Promise<Wp10MutationResponse> =>
    apiRequest(mode === 'sliver' ? '/enchant/dig-sliver' : '/enchant/dig-gold', {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 08：金龙镐连抽（times ∈ [1,150]）。 */
  enchantDigGoldMany: (times: number): Promise<Wp10MutationResponse> =>
    apiRequest('/enchant/dig-gold-many', {
      method: 'POST',
      body: { times },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 08：采石龙脉保护确认（protect=true 保留龙脉按 0 层结算；false 放弃翻倍领取高倍强化石）。 */
  enchantDragonProtect: (protect: boolean): Promise<Wp10MutationResponse> =>
    apiRequest('/enchant/dragon-protect', {
      method: 'POST',
      body: { protect },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 08：购买灵石镐（元宝购买，受 VIP 每日上限约束）。 */
  enchantBuySilverPick: (): Promise<Wp10MutationResponse> =>
    apiRequest('/enchant/buy-silver-pick', {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  exchangeAmulet: (templateId: number): Promise<Wp10MutationResponse> =>
    apiRequest('/amulets/exchange', {
      method: 'POST',
      body: { templateId },
      schema: Wp10MutationResponseSchema,
    }),

  amuletSlotOpen: (amuletId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/amulets/${encodeURIComponent(amuletId)}/slot-open`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  amuletForge: (amuletId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/amulets/${encodeURIComponent(amuletId)}/forge`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  amuletDisassemble: (amuletId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/amulets/${encodeURIComponent(amuletId)}/disassemble`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  amuletEquip: (amuletId: string, heroId: string | null): Promise<Wp10MutationResponse> =>
    apiRequest(`/amulets/${encodeURIComponent(amuletId)}/equip`, {
      method: 'POST',
      body: { heroId },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 11：护符互换（将护符移至指定武将，目标武将已佩戴时互换）。 */
  amuletSwap: (amuletId: string, heroId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/amulets/${encodeURIComponent(amuletId)}/swap`, {
      method: 'POST',
      body: { heroId },
      schema: Wp10MutationResponseSchema,
    }),

  exchangeArtifact: (templateId: number): Promise<Wp10MutationResponse> =>
    apiRequest('/artifacts/exchange', {
      method: 'POST',
      body: { templateId },
      schema: Wp10MutationResponseSchema,
    }),

  artifactUpgrade: (artifactId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(artifactId)}/upgrade`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  /** T6A-9：法宝降级（useGold=false 免费 90% 返还；true 消耗元宝 100% 返还并重置为 1 级）。 */
  artifactDowngrade: (artifactId: string, useGold = false): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(artifactId)}/downgrade`, {
      method: 'POST',
      body: { useGold },
      schema: Wp10MutationResponseSchema,
    }),

  artifactInherit: (targetArtifactId: string, sourceArtifactId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(targetArtifactId)}/inherit`, {
      method: 'POST',
      body: { sourceArtifactId },
      schema: Wp10MutationResponseSchema,
    }),

  artifactZhiheng: (artifactId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(artifactId)}/zhiheng`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  artifactEquip: (artifactId: string, heroId: string | null): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(artifactId)}/equip`, {
      method: 'POST',
      body: { heroId },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 12：法宝精魄兑换（铜钱换法宝锻造材料）。 */
  artifactMaterialExchange: (count = 1): Promise<Wp10MutationResponse> =>
    apiRequest('/artifacts/material/exchange', {
      method: 'POST',
      body: { count },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 12：法宝锻造（消耗法宝精魄 + 铜钱，提升 forgeLevel 并放大词条战力）。 */
  artifactForge: (artifactId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/artifacts/${encodeURIComponent(artifactId)}/forge`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  gemTrain: (gemId: string, trainId?: number): Promise<Wp10MutationResponse> =>
    apiRequest(`/gems/${encodeURIComponent(gemId)}/train`, {
      method: 'POST',
      body: { ...(trainId !== undefined ? { trainId } : {}) },
      schema: Wp10MutationResponseSchema,
    }),

  gemSwap: (gemId: string, amuletId: string, socketIndex: number): Promise<Wp10MutationResponse> =>
    apiRequest(`/gems/${encodeURIComponent(gemId)}/swap`, {
      method: 'POST',
      body: { amuletId, socketIndex },
      schema: Wp10MutationResponseSchema,
    }),

  gemUnload: (gemId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/gems/${encodeURIComponent(gemId)}/unload`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  gemDisassemble: (gemId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/gems/${encodeURIComponent(gemId)}/disassemble`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  /** T6A-9：橙宝石（煌彩）摘除（useGold=false 免费 ×5 碎片；true 消耗元宝 ×6.5 碎片）。 */
  gemRemoveOrange: (gemId: string, useGold: boolean): Promise<Wp10MutationResponse> =>
    apiRequest(`/gems/${encodeURIComponent(gemId)}/remove-orange`, {
      method: 'POST',
      body: { useGold },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 09：宝石合成（消耗宝石精华 + 铜钱，随机产出指定品质宝石）。 */
  synthesizeGem: (quality: number): Promise<Wp10MutationResponse> =>
    apiRequest('/gems/synthesize', {
      method: 'POST',
      body: { quality },
      schema: Wp10MutationResponseSchema,
    }),

  activateGemSuit: (amuletId: string, suitId: string | null): Promise<Wp10MutationResponse> =>
    apiRequest('/gems/suits/activate', {
      method: 'POST',
      body: { amuletId, suitId },
      schema: Wp10MutationResponseSchema,
    }),

  runeFuse: (runeId: string, materialRuneId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/runes/${encodeURIComponent(runeId)}/fuse`, {
      method: 'POST',
      body: { materialRuneIds: [materialRuneId] },
      schema: Wp10MutationResponseSchema,
    }),

  runeEquip: (runeId: string, heroId: string, slotIndex: number): Promise<Wp10MutationResponse> =>
    apiRequest(`/runes/${encodeURIComponent(runeId)}/equip`, {
      method: 'POST',
      body: { heroId, slotIndex },
      schema: Wp10MutationResponseSchema,
    }),

  runeUnequip: (runeId: string): Promise<Wp10MutationResponse> =>
    apiRequest(`/runes/${encodeURIComponent(runeId)}/unequip`, {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  runeRapidUp: (runeId: string, targetRank: number): Promise<Wp10MutationResponse> =>
    apiRequest(`/runes/${encodeURIComponent(runeId)}/rapid-up`, {
      method: 'POST',
      body: { targetRank },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 10：符石兑换（消耗符石碎片 + 铜钱换随机 1 阶符石）。 */
  exchangeRune: (runeType: number, count = 1): Promise<Wp10MutationResponse> =>
    apiRequest('/runes/exchange', {
      method: 'POST',
      body: { runeType, count },
      schema: Wp10MutationResponseSchema,
    }),

  /** R3-B 10：符石槽位开孔（从基础 6 槽起依次开启，消耗符石碎片 + 铜钱）。 */
  openRuneSlot: (slotIndex: number): Promise<Wp10MutationResponse> =>
    apiRequest('/runes/slots/open', {
      method: 'POST',
      body: { slotIndex },
      schema: Wp10MutationResponseSchema,
    }),

  techBranches: (): Promise<Wp10TechBranchesResponse> =>
    apiRequest('/tech-tree/branches', { schema: Wp10TechBranchesResponseSchema }),

  techBranch: (branch: number, offset: number, limit = 60): Promise<Wp10TechBranchResponse> =>
    apiRequest(`/tech-tree/branch?branch=${branch}&offset=${offset}&limit=${limit}`, {
      schema: Wp10TechBranchResponseSchema,
    }),

  techNode: (nodeId: number): Promise<Wp10TechNodeDetailResponse> =>
    apiRequest(`/tech-tree/node/${nodeId}`, { schema: Wp10TechNodeDetailResponseSchema }),

  techNodeUp: (nodeId: number, queue: boolean): Promise<Wp10MutationResponse> =>
    apiRequest(`/tech-tree/node/${nodeId}/up`, {
      method: 'POST',
      body: { queue },
      schema: Wp10MutationResponseSchema,
    }),

  techQueueBuy: (): Promise<Wp10MutationResponse> =>
    apiRequest('/tech-tree/queue-buy', {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),

  techCdClear: (): Promise<Wp10MutationResponse> =>
    apiRequest('/tech-tree/cd-clear', {
      method: 'POST',
      body: {},
      schema: Wp10MutationResponseSchema,
    }),
};
