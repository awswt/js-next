/**
 * Q-02/Q-04 橙将幻境客户端 REST API。
 * 路径与服务端 `/api/v1/orange-fairy/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 */
import {
  OrangeFairyChestClaimResponseSchema,
  OrangeFairyNodeChallengeResponseSchema,
  OrangeFairyStateResponseSchema,
  type OrangeFairyChestClaimRequest,
  type OrangeFairyChestClaimResponse,
  type OrangeFairyNodeChallengeRequest,
  type OrangeFairyNodeChallengeResponse,
  type OrangeFairyStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export interface OrangeFairyApi {
  getState: () => Promise<OrangeFairyStateResponse>;
  challengeNode: (input: OrangeFairyNodeChallengeRequest) => Promise<OrangeFairyNodeChallengeResponse>;
  claimChest: (input: OrangeFairyChestClaimRequest) => Promise<OrangeFairyChestClaimResponse>;
}

export const orangeFairyApi: OrangeFairyApi = {
  getState: (): Promise<OrangeFairyStateResponse> =>
    apiRequest('/orange-fairy/state', { schema: OrangeFairyStateResponseSchema }),

  challengeNode: (input: OrangeFairyNodeChallengeRequest): Promise<OrangeFairyNodeChallengeResponse> =>
    apiRequest('/orange-fairy/node/challenge', {
      method: 'POST',
      body: input,
      schema: OrangeFairyNodeChallengeResponseSchema,
    }),

  claimChest: (input: OrangeFairyChestClaimRequest): Promise<OrangeFairyChestClaimResponse> =>
    apiRequest('/orange-fairy/chest/claim', {
      method: 'POST',
      body: input,
      schema: OrangeFairyChestClaimResponseSchema,
    }),
};
