import {
  P7PveTowersStateResponseSchema,
  P7SealDevilChallengeResponseSchema,
  P7SealDevilClaimResponseSchema,
  P7SealDevilInspireResponseSchema,
  P7TowerChallengeResponseSchema,
  P7TowerLotteryDrawResponseSchema,
  P7TowerLotteryRemoveResponseSchema,
  P7TowerSweepResponseSchema,
  P7TrialChallengeResponseSchema,
  type P7PveTowersStateResponse,
  type P7SealDevilChallengeResponse,
  type P7SealDevilClaimResponse,
  type P7SealDevilInspireResponse,
  type P7TowerChallengeResponse,
  type P7TowerLotteryDrawResponse,
  type P7TowerLotteryRemoveResponse,
  type P7TowerSweepResponse,
  type P7TrialChallengeResponse,
} from '../../../../packages/shared/src/schemas/p7-pve-towers.schema.js';
import { apiRequest } from './http';

/**
 * Phase 7 WT-3 客户端 REST API：通天塔 + 封魔/降魔 + 精英试炼副本。
 * 所有响应均由共享 Zod Schema 校验；战斗结算与奖励发放由权威服务端完成。
 */
export const p7PveTowersApi = {
  getState: (): Promise<P7PveTowersStateResponse> =>
    apiRequest('/p7/pve-towers/state', {
      schema: P7PveTowersStateResponseSchema,
    }),

  challengeTower: (floor: number): Promise<P7TowerChallengeResponse> =>
    apiRequest('/p7/pve-towers/tower/challenge', {
      method: 'POST',
      body: { floor },
      schema: P7TowerChallengeResponseSchema,
    }),

  sweepTower: (toFloor?: number): Promise<P7TowerSweepResponse> =>
    apiRequest('/p7/pve-towers/tower/sweep', {
      method: 'POST',
      body: toFloor !== undefined ? { toFloor } : {},
      schema: P7TowerSweepResponseSchema,
    }),

  removeTowerChestItem: (floor: number, itemId: string): Promise<P7TowerLotteryRemoveResponse> =>
    apiRequest('/p7/pve-towers/tower/lottery/remove', {
      method: 'POST',
      body: { floor, itemId },
      schema: P7TowerLotteryRemoveResponseSchema,
    }),

  drawTowerChest: (floor: number): Promise<P7TowerLotteryDrawResponse> =>
    apiRequest('/p7/pve-towers/tower/lottery/draw', {
      method: 'POST',
      body: { floor },
      schema: P7TowerLotteryDrawResponseSchema,
    }),

  inspireSealDevil: (): Promise<P7SealDevilInspireResponse> =>
    apiRequest('/p7/pve-towers/seal-devil/inspire', {
      method: 'POST',
      body: {},
      schema: P7SealDevilInspireResponseSchema,
    }),

  challengeSealDevil: (bossId: string, waveIndex: number): Promise<P7SealDevilChallengeResponse> =>
    apiRequest('/p7/pve-towers/seal-devil/challenge', {
      method: 'POST',
      body: { bossId, waveIndex },
      schema: P7SealDevilChallengeResponseSchema,
    }),

  claimSealDevilTier: (tierId: string): Promise<P7SealDevilClaimResponse> =>
    apiRequest('/p7/pve-towers/seal-devil/claim', {
      method: 'POST',
      body: { tierId },
      schema: P7SealDevilClaimResponseSchema,
    }),

  challengeTrial: (trialId: string): Promise<P7TrialChallengeResponse> =>
    apiRequest('/p7/pve-towers/trials/challenge', {
      method: 'POST',
      body: { trialId },
      schema: P7TrialChallengeResponseSchema,
    }),
};
