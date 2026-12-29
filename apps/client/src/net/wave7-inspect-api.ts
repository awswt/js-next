/**
 * 阶段 7 · 63 好友详情/装备/成就只读查看 客户端 API 封装。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 5. 路由 3169-3174 行（4 个只读 GET）
 */
import {
  InspectGeneralsResponseSchema,
  InspectHonorResponseSchema,
  InspectOverviewResponseSchema,
  InspectSpiritTechResponseSchema,
} from '@js/shared';
import type {
  InspectGeneralsResponse,
  InspectHonorResponse,
  InspectOverviewResponse,
  InspectSpiritTechResponse,
} from '@js/shared';
import { apiRequest } from './http';

const base = (playerId: string) => `/inspect/${encodeURIComponent(playerId)}`;

export const wave7InspectApi = {
  overview: (playerId: string): Promise<InspectOverviewResponse> =>
    apiRequest(`${base(playerId)}/overview`, { schema: InspectOverviewResponseSchema }),

  generals: (playerId: string): Promise<InspectGeneralsResponse> =>
    apiRequest(`${base(playerId)}/generals`, { schema: InspectGeneralsResponseSchema }),

  spiritTech: (playerId: string): Promise<InspectSpiritTechResponse> =>
    apiRequest(`${base(playerId)}/spirit-tech`, { schema: InspectSpiritTechResponseSchema }),

  honor: (playerId: string): Promise<InspectHonorResponse> =>
    apiRequest(`${base(playerId)}/honor`, { schema: InspectHonorResponseSchema }),
};
