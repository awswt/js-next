/**
 * Wave 6C · T6C-6 / T6C-7 帮派许愿树与帮派抽奖客户端 REST API。
 * 路径与服务端 `/api/v1/guild/tree/*`、`/api/v1/guild/lottery/*` 一致，
 * 响应统一由 @js/shared 的 Zod Schema 校验（前端不做任何奖励/概率推演）。
 */
import {
  Wave6cGuildTreeStateResponseSchema,
  Wave6cGuildTreeWaterResponseSchema,
  Wave6cGuildTreeInviteResponseSchema,
  Wave6cGuildTreeJoinResponseSchema,
  Wave6cGuildTreeSummonResponseSchema,
  Wave6cGuildTreeNoticeResponseSchema,
  Wave6cGuildLotteryStateResponseSchema,
  Wave6cGuildLotteryDrawResponseSchema,
  type Wave6cGuildTreeStateResponse,
  type Wave6cGuildTreeWaterResponse,
  type Wave6cGuildTreeInviteResponse,
  type Wave6cGuildTreeJoinResponse,
  type Wave6cGuildTreeSummonResponse,
  type Wave6cGuildTreeNoticeResponse,
  type Wave6cGuildLotteryStateResponse,
  type Wave6cGuildLotteryDrawResponse,
} from '@js/shared';
import { apiRequest } from './http';

export interface Wave6cGuildApi {
  getTreeState: () => Promise<Wave6cGuildTreeStateResponse>;
  waterTree: () => Promise<Wave6cGuildTreeWaterResponse>;
  inviteTreeMember: (playerId: string) => Promise<Wave6cGuildTreeInviteResponse>;
  joinTree: () => Promise<Wave6cGuildTreeJoinResponse>;
  summonTree: () => Promise<Wave6cGuildTreeSummonResponse>;
  postTreeNotice: (message: string) => Promise<Wave6cGuildTreeNoticeResponse>;
  getLotteryState: () => Promise<Wave6cGuildLotteryStateResponse>;
  drawLottery: (times?: number) => Promise<Wave6cGuildLotteryDrawResponse>;
}

export const wave6cGuildApi: Wave6cGuildApi = {
  getTreeState: (): Promise<Wave6cGuildTreeStateResponse> =>
    apiRequest('/guild/tree/state', { schema: Wave6cGuildTreeStateResponseSchema }),

  waterTree: (): Promise<Wave6cGuildTreeWaterResponse> =>
    apiRequest('/guild/tree/water', {
      method: 'POST',
      body: {},
      schema: Wave6cGuildTreeWaterResponseSchema,
    }),

  inviteTreeMember: (playerId: string): Promise<Wave6cGuildTreeInviteResponse> =>
    apiRequest('/guild/tree/invite', {
      method: 'POST',
      body: { playerId },
      schema: Wave6cGuildTreeInviteResponseSchema,
    }),

  joinTree: (): Promise<Wave6cGuildTreeJoinResponse> =>
    apiRequest('/guild/tree/join', {
      method: 'POST',
      body: {},
      schema: Wave6cGuildTreeJoinResponseSchema,
    }),

  summonTree: (): Promise<Wave6cGuildTreeSummonResponse> =>
    apiRequest('/guild/tree/summon', {
      method: 'POST',
      body: {},
      schema: Wave6cGuildTreeSummonResponseSchema,
    }),

  postTreeNotice: (message: string): Promise<Wave6cGuildTreeNoticeResponse> =>
    apiRequest('/guild/tree/notice', {
      method: 'POST',
      body: { message },
      schema: Wave6cGuildTreeNoticeResponseSchema,
    }),

  getLotteryState: (): Promise<Wave6cGuildLotteryStateResponse> =>
    apiRequest('/guild/lottery/state', { schema: Wave6cGuildLotteryStateResponseSchema }),

  drawLottery: (times?: number): Promise<Wave6cGuildLotteryDrawResponse> =>
    apiRequest('/guild/lottery/draw', {
      method: 'POST',
      body: times === undefined ? {} : { times },
      schema: Wave6cGuildLotteryDrawResponseSchema,
    }),
};
