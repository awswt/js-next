/**
 * 阶段 7 · T7-A1 战斗冷却客户端 API 封装（响应经共享 Zod 契约校验）。
 */
import {
  Wave7CooldownClearResponseSchema,
  Wave7CooldownListResponseSchema,
  type Wave7CooldownClearRequest,
  type Wave7CooldownClearResponse,
  type Wave7CooldownListResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wave7CooldownsApi = {
  list: (): Promise<Wave7CooldownListResponse> =>
    apiRequest('/cooldowns', { schema: Wave7CooldownListResponseSchema }),

  clear: (body: Wave7CooldownClearRequest): Promise<Wave7CooldownClearResponse> =>
    apiRequest('/cooldowns/clear', {
      method: 'POST',
      body,
      schema: Wave7CooldownClearResponseSchema,
    }),
};
