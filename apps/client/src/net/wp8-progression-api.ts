import {
  Wp8ActionResponseSchema,
  Wp8GeneralBookResponseSchema,
  Wp8GeneralUpgradePageResponseSchema,
  Wp8ProgressionStateSchema,
  type Wp8ActionResponse,
  type Wp8GeneralBookResponse,
  type Wp8GeneralUpgradePageResponse,
  type Wp8ProgressionState,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Phase 9 WP8 深度养成客户端 REST API。所有奖励与扣费由权威服务端事务结算。
 */
export const wp8ProgressionApi = {
  getState: (): Promise<Wp8ProgressionState> =>
    apiRequest('/p7/progression/state', { schema: Wp8ProgressionStateSchema }),

  getGeneralBook: (): Promise<Wp8GeneralBookResponse> =>
    apiRequest('/p7/general-book', { schema: Wp8GeneralBookResponseSchema }),

  getGeneralUpgradePage: (
    page: number,
    pageSize = 20,
    generalId?: string,
  ): Promise<Wp8GeneralUpgradePageResponse> =>
    apiRequest(
      `/p7/general-star-record?page=${encodeURIComponent(page)}&pageSize=${encodeURIComponent(pageSize)}${
        generalId ? `&generalId=${encodeURIComponent(generalId)}` : ''
      }`,
      { schema: Wp8GeneralUpgradePageResponseSchema },
    ),

  acquireBook: (bookId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-book/acquire', {
      method: 'POST',
      body: { bookId },
      schema: Wp8ActionResponseSchema,
    }),

  deployBook: (bookId: string, slot: number | null): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-book/deploy', {
      method: 'POST',
      body: { bookId, slot },
      schema: Wp8ActionResponseSchema,
    }),

  drawShengjie: (mode: 'free' | 'money' | 'gold' = 'free', bagId?: number): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/draw', {
      method: 'POST',
      body: bagId !== undefined ? { mode, bagId } : { mode },
      schema: Wp8ActionResponseSchema,
    }),

  disassembleShengjie: (input: {
    cardId?: string;
    templateId?: string;
    originId?: number;
    count?: number;
  }): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/disassemble', {
      method: 'POST',
      body: input,
      schema: Wp8ActionResponseSchema,
    }),

  buyShengjie: (input: { templateId?: string; originId?: number }): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/buy', {
      method: 'POST',
      body: input,
      schema: Wp8ActionResponseSchema,
    }),

  upgradeShengjie: (cardId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/upgrade', {
      method: 'POST',
      body: { cardId },
      schema: Wp8ActionResponseSchema,
    }),

  resolveShengjie: (cardId: string, steps = 1): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/resolve', {
      method: 'POST',
      body: { cardId, steps },
      schema: Wp8ActionResponseSchema,
    }),

  exchangeShengjie: (cardId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/shengjie/exchange', {
      method: 'POST',
      body: { cardId },
      schema: Wp8ActionResponseSchema,
    }),

  refreshGeneralStar: (): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star/refresh', {
      method: 'POST',
      body: {},
      schema: Wp8ActionResponseSchema,
    }),

  selectGeneralStar: (poolIdOrIds: string | string[]): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star/select', {
      method: 'POST',
      body: Array.isArray(poolIdOrIds) ? { poolIds: poolIdOrIds } : { poolId: poolIdOrIds },
      schema: Wp8ActionResponseSchema,
    }),

  challengeGeneralStar: (poolId?: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star/challenge', {
      method: 'POST',
      body: poolId ? { poolId } : {},
      schema: Wp8ActionResponseSchema,
    }),

  reviveGeneralStar: (
    challengeIdOrInput?: string | { challengeId?: string; heroId?: string; poolId?: string },
  ): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star/revive', {
      method: 'POST',
      body:
        typeof challengeIdOrInput === 'string'
          ? challengeIdOrInput
            ? { challengeId: challengeIdOrInput }
            : {}
          : (challengeIdOrInput ?? {}),
      schema: Wp8ActionResponseSchema,
    }),

  trainDivine: (count = 1): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/divine-general/train', {
      method: 'POST',
      body: { count },
      schema: Wp8ActionResponseSchema,
    }),

  starDivine: (nodeId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/divine-general/star', {
      method: 'POST',
      body: { nodeId },
      schema: Wp8ActionResponseSchema,
    }),

  exchangeDivine: (
    kind: 'soul' | 'skill',
    amount = 1,
    tierId?: number,
  ): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/divine-general/exchange', {
      method: 'POST',
      body: tierId !== undefined ? { kind, amount, tierId } : { kind, amount },
      schema: Wp8ActionResponseSchema,
    }),

  finishDivineQuest: (questId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/divine-general/finish-quest', {
      method: 'POST',
      body: { questId },
      schema: Wp8ActionResponseSchema,
    }),

  freeBookCopy: (): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/book-copy/free', {
      method: 'POST',
      body: {},
      schema: Wp8ActionResponseSchema,
    }),

  goldBookCopy: (): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/book-copy/gold', {
      method: 'POST',
      body: {},
      schema: Wp8ActionResponseSchema,
    }),

  claimBookCopy: (jobId?: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/book-copy/claim', {
      method: 'POST',
      body: jobId ? { jobId } : {},
      schema: Wp8ActionResponseSchema,
    }),

  injectGeneralUpgrade: (generalId: string, exp?: number): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star-record/inject', {
      method: 'POST',
      body: exp !== undefined ? { generalId, exp } : { generalId },
      schema: Wp8ActionResponseSchema,
    }),

  upgradeGeneralRecord: (generalId: string): Promise<Wp8ActionResponse> =>
    apiRequest('/p7/general-star-record/upgrade', {
      method: 'POST',
      body: { generalId },
      schema: Wp8ActionResponseSchema,
    }),
};
