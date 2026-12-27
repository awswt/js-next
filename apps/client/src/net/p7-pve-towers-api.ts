import {
  P7PveTowersStateResponseSchema,
  P7SealDevilChallengeResponseSchema,
  P7SealDevilClaimResponseSchema,
  P7SealDevilGroupFightResponseSchema,
  P7SealDevilGroupInviteResponseSchema,
  P7SealDevilGroupKickResponseSchema,
  P7SealDevilGroupLeaveResponseSchema,
  P7SealDevilGroupListResponseSchema,
  P7SealDevilGroupResponseSchema,
  P7SealDevilGroupRewardResponseSchema,
  P7SealDevilInspireResponseSchema,
  P7TowerChallengeResponseSchema,
  P7TowerLotteryDrawResponseSchema,
  P7TowerLotteryRemoveResponseSchema,
  P7TowerSweepResponseSchema,
  P7TrialChallengeResponseSchema,
  type P7PveTowersStateResponse,
  type P7SealDevilChallengeResponse,
  type P7SealDevilClaimResponse,
  type P7SealDevilGroupCreateRequest,
  type P7SealDevilGroupFightResponse,
  type P7SealDevilGroupInviteResponse,
  type P7SealDevilGroupJoinRequest,
  type P7SealDevilGroupKickResponse,
  type P7SealDevilGroupLeaveResponse,
  type P7SealDevilGroupListResponse,
  type P7SealDevilGroupResponse,
  type P7SealDevilGroupRewardResponse,
  type P7SealDevilGroupSetGenRequest,
  type P7SealDevilInspireResponse,
  type P7TowerChallengeResponse,
  type P7TowerLotteryDrawResponse,
  type P7TowerLotteryRemoveResponse,
  type P7TowerSweepResponse,
  type P7TrialChallengeResponse,
} from '@js/shared';
import { apiRequest } from './http';

const SEAL_GROUP_BASE = '/p7/pve-towers/seal-devil/groups';

function sealGroupPath(groupId: string, action?: string): string {
  const base = `${SEAL_GROUP_BASE}/${encodeURIComponent(groupId)}`;
  return action ? `${base}/${action}` : base;
}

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

  /* ---------------- R3-B 36 封魔组队协作（原版协议语义） ---------------- */

  listSealDevilGroups: (): Promise<P7SealDevilGroupListResponse> =>
    apiRequest(SEAL_GROUP_BASE, {
      schema: P7SealDevilGroupListResponseSchema,
    }),

  createSealDevilGroup: (input: P7SealDevilGroupCreateRequest): Promise<P7SealDevilGroupResponse> =>
    apiRequest(SEAL_GROUP_BASE, {
      method: 'POST',
      body: input,
      schema: P7SealDevilGroupResponseSchema,
    }),

  getSealDevilGroup: (groupId: string): Promise<P7SealDevilGroupResponse> =>
    apiRequest(sealGroupPath(groupId), {
      schema: P7SealDevilGroupResponseSchema,
    }),

  joinSealDevilGroup: (input: P7SealDevilGroupJoinRequest): Promise<P7SealDevilGroupResponse> =>
    apiRequest(`${SEAL_GROUP_BASE}/join`, {
      method: 'POST',
      body: input,
      schema: P7SealDevilGroupResponseSchema,
    }),

  leaveSealDevilGroup: (groupId: string): Promise<P7SealDevilGroupLeaveResponse> =>
    apiRequest(sealGroupPath(groupId, 'leave'), {
      method: 'POST',
      body: {},
      schema: P7SealDevilGroupLeaveResponseSchema,
    }),

  setSealDevilGroupReady: (groupId: string, ready: boolean): Promise<P7SealDevilGroupResponse> =>
    apiRequest(sealGroupPath(groupId, 'ready'), {
      method: 'POST',
      body: { ready },
      schema: P7SealDevilGroupResponseSchema,
    }),

  kickSealDevilGroupMember: (groupId: string, playerId: string): Promise<P7SealDevilGroupKickResponse> =>
    apiRequest(sealGroupPath(groupId, 'kick'), {
      method: 'POST',
      body: { playerId },
      schema: P7SealDevilGroupKickResponseSchema,
    }),

  inviteSealDevilGroup: (groupId: string, globalInvite: boolean): Promise<P7SealDevilGroupInviteResponse> =>
    apiRequest(sealGroupPath(groupId, 'invite'), {
      method: 'POST',
      body: { globalInvite },
      schema: P7SealDevilGroupInviteResponseSchema,
    }),

  setSealDevilGroupGen: (groupId: string, input: P7SealDevilGroupSetGenRequest): Promise<P7SealDevilGroupResponse> =>
    apiRequest(sealGroupPath(groupId, 'set-gen'), {
      method: 'POST',
      body: input,
      schema: P7SealDevilGroupResponseSchema,
    }),

  fightSealDevilGroup: (groupId: string): Promise<P7SealDevilGroupFightResponse> =>
    apiRequest(sealGroupPath(groupId, 'fight'), {
      method: 'POST',
      body: {},
      schema: P7SealDevilGroupFightResponseSchema,
    }),

  /** CSSealDevilShowReward_0x174：确认领取整队奖励（每人一次） */
  claimSealDevilGroupReward: (groupId: string): Promise<P7SealDevilGroupRewardResponse> =>
    apiRequest(sealGroupPath(groupId, 'reward'), {
      method: 'POST',
      body: {},
      schema: P7SealDevilGroupRewardResponseSchema,
    }),
};
