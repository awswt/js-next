/**
 * Wave 6B · T6B-8 天界征战 / 无限幻境 API 客户端。
 * 所有响应统一由 @js/shared 的 Zod Schema 校验，路径与服务端 `/api/v1/heaven/*` 一致。
 */
import {
  Wave6bHeavenBattleResponseSchema,
  Wave6bHeavenResetResponseSchema,
  Wave6bHeavenStartResponseSchema,
  Wave6bHeavenStateResponseSchema,
  type Wave6bHeavenBattleRequest,
  type Wave6bHeavenBattleResponse,
  type Wave6bHeavenResetMode,
  type Wave6bHeavenResetResponse,
  type Wave6bHeavenStartResponse,
  type Wave6bHeavenStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const heavenApi = {
  getState(silentError = true): Promise<Wave6bHeavenStateResponse> {
    return apiRequest('/heaven/state', {
      schema: Wave6bHeavenStateResponseSchema,
      silentError,
    });
  },

  start(heavenId: number): Promise<Wave6bHeavenStartResponse> {
    return apiRequest(`/heaven/${heavenId}/start`, {
      method: 'POST',
      body: {},
      schema: Wave6bHeavenStartResponseSchema,
      silentError: true,
    });
  },

  battle(heavenId: number, input: Wave6bHeavenBattleRequest = {}): Promise<Wave6bHeavenBattleResponse> {
    return apiRequest(`/heaven/${heavenId}/battle`, {
      method: 'POST',
      body: input,
      schema: Wave6bHeavenBattleResponseSchema,
      silentError: true,
    });
  },

  reset(heavenId: number, mode: Wave6bHeavenResetMode): Promise<Wave6bHeavenResetResponse> {
    return apiRequest(`/heaven/${heavenId}/reset`, {
      method: 'POST',
      body: { mode },
      schema: Wave6bHeavenResetResponseSchema,
      silentError: true,
    });
  },
};
