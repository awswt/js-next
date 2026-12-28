import {
  TrialMazeActionRequestSchema,
  TrialMazeActionResponseSchema,
  TrialMazeEnterResponseSchema,
  TrialMazeListResponseSchema,
  type TrialMazeActionRequest,
  type TrialMazeActionResponse,
  type TrialMazeEnterResponse,
  type TrialMazeListResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Wave 6B · T6B-7 大富翁迷宫 / 限时试炼迷宫 REST API。
 * 所有响应由共享 Zod Schema 校验；棋盘生成、体力、发奖与战斗结算均由权威服务端完成。
 */
export const trialMazeApi = {
  getList: (): Promise<TrialMazeListResponse> =>
    apiRequest('/maze/list', { schema: TrialMazeListResponseSchema }),

  enter: (trialId: number): Promise<TrialMazeEnterResponse> =>
    apiRequest(`/maze/${trialId}`, { schema: TrialMazeEnterResponseSchema }),

  action: (trialId: number, request: TrialMazeActionRequest): Promise<TrialMazeActionResponse> =>
    apiRequest(`/maze/${trialId}/action`, {
      method: 'POST',
      body: TrialMazeActionRequestSchema.parse(request),
      schema: TrialMazeActionResponseSchema,
    }),
};
