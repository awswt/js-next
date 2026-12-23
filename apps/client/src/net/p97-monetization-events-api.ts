import {
  P97ActionResponseSchema,
  P97LiveOpsStateResponseSchema,
} from '@js/shared';
import type {
  P97FirstRechargeClaimRequest,
  P97GrouponClaimRequest,
  P97GrouponJoinRequest,
  P97CostTimesClaimRequest,
  P97LotteryDrawRequest,
  P97RechargeChestClaimRequest,
  P97SpGeneralDrawRequest,
} from '@js/shared';
import { apiRequest } from './http';

export const p97MonetizationEventsApi = {
  state: (silentError = true) =>
    apiRequest('/events/liveops/state', {
      schema: P97LiveOpsStateResponseSchema,
      silentError,
    }),

  claimFirstRecharge: (request: P97FirstRechargeClaimRequest) =>
    apiRequest('/events/liveops/first-recharge/claim', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  claimFirstOrderBonus: () =>
    apiRequest('/events/liveops/first-order/claim', {
      method: 'POST',
      body: {},
      schema: P97ActionResponseSchema,
    }),

  activateFund: (fundId: number, requestId: string) =>
    apiRequest(`/events/liveops/funds/${encodeURIComponent(String(fundId))}/activate`, {
      method: 'POST',
      body: { requestId },
      schema: P97ActionResponseSchema,
    }),

  claimFundDay: (fundId: number, day: number) =>
    apiRequest(
      `/events/liveops/funds/${encodeURIComponent(String(fundId))}/claim`,
      {
        method: 'POST',
        body: { day },
        schema: P97ActionResponseSchema,
      },
    ),

  purchaseGiftBag: (bagId: number, requestId: string) =>
    apiRequest(
      `/events/liveops/gift-bags/${encodeURIComponent(String(bagId))}/purchase`,
      {
        method: 'POST',
        body: { requestId },
        schema: P97ActionResponseSchema,
      },
    ),

  claimRechargeChest: (request: P97RechargeChestClaimRequest) =>
    apiRequest('/events/liveops/recharge-activity/claim', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  claimConsumeRank: (tierId: number) =>
    apiRequest('/events/liveops/consume-activity/claim', {
      method: 'POST',
      body: { tierId },
      schema: P97ActionResponseSchema,
    }),

  drawConsumeLottery: () =>
    apiRequest('/events/liveops/consume-lottery/draw', {
      method: 'POST',
      body: {},
      schema: P97ActionResponseSchema,
    }),

  claimCostTimes: (request: P97CostTimesClaimRequest) =>
    apiRequest('/events/liveops/cost-times/claim', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  joinGroupon: (request: P97GrouponJoinRequest) =>
    apiRequest('/events/liveops/groupon/join', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  claimGroupon: (request: P97GrouponClaimRequest) =>
    apiRequest('/events/liveops/groupon/claim', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  drawSpGeneral: (request: P97SpGeneralDrawRequest = {}) =>
    apiRequest('/events/liveops/sp-general/draw', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  drawLottery: (request: P97LotteryDrawRequest = {}) =>
    apiRequest('/events/liveops/lottery/draw', {
      method: 'POST',
      body: request,
      schema: P97ActionResponseSchema,
    }),

  purchasePackGeneral: (requestId: string) =>
    apiRequest('/events/liveops/packgeneral/buy', {
      method: 'POST',
      body: { requestId },
      schema: P97ActionResponseSchema,
    }),
};
