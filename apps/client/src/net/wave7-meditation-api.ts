/**
 * 阶段 7 · T7-A3 42 打坐冥想客户端 API 封装（响应经共享 Zod 契约校验）。
 * // ref: docs/plans/PHASE-7-TASK-LIST.md T7-A3 §6 路由
 */
import {
  MeditationClaimResponseSchema,
  MeditationStateResponseSchema,
  type MeditationClaimResponse,
  type MeditationStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wave7MeditationApi = {
  getState: (): Promise<MeditationStateResponse> =>
    apiRequest('/idle-meditation/state', { schema: MeditationStateResponseSchema }),

  start: (): Promise<MeditationStateResponse> =>
    apiRequest('/idle-meditation/start', { method: 'POST', body: {}, schema: MeditationStateResponseSchema }),

  claim: (): Promise<MeditationClaimResponse> =>
    apiRequest('/idle-meditation/claim', { method: 'POST', body: {}, schema: MeditationClaimResponseSchema }),
};
