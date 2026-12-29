/**
 * Wave 7 · T7-E74 防沉迷客户端 REST API。
 * 路径与服务端 `/api/v1/anti-addiction/*` 一致；响应由 @js/shared 的 Zod Schema 校验；
 * 首个 /status 与心跳全部静默（silentError），接口异常绝不弹全局提示打断游戏。
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §6 前端 API
 */
import {
  AntiAddictionHeartbeatResponseSchema,
  AntiAddictionStatusResponseSchema,
  type AntiAddictionHeartbeatRequest,
  type AntiAddictionHeartbeatResponse,
  type AntiAddictionStatusResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const wave7AntiAddictionApi = {
  getStatus: (): Promise<AntiAddictionStatusResponse> =>
    apiRequest('/anti-addiction/status', {
      schema: AntiAddictionStatusResponseSchema,
      silentError: true,
    }),

  heartbeat: (input: AntiAddictionHeartbeatRequest = {}): Promise<AntiAddictionHeartbeatResponse> =>
    apiRequest('/anti-addiction/heartbeat', {
      method: 'POST',
      body: input,
      schema: AntiAddictionHeartbeatResponseSchema,
      silentError: true,
    }),
};
