/**
 * Wave R3-C Ch.25 客户端权威 API 封装：科技树状态视图与研究。
 * - 研究消耗铜钱/灵气 + 兵书残卷（原版 tech_tree_node_infos cost_treasure_type2=138），前置与队列校验在服务端完成。
 * 所有响应均使用 @js/shared 的同一份 Zod Schema 校验。
 */
import {
  R3cTechResearchResponseSchema,
  R3cTechStateResponseSchema,
  type R3cTechResearchResponse,
  type R3cTechStateResponse,
} from '@js/shared';
import { apiRequest } from './http';

export const r3cProgressionApi = {
  /** 科技树状态（含兵书残卷余额、队列、每节点下一级消耗与不可研习原因）。 */
  techState: (branch?: number | null): Promise<R3cTechStateResponse> =>
    apiRequest(
      branch !== undefined && branch !== null
        ? `/r3c/tech-tree/state?branch=${branch}`
        : '/r3c/tech-tree/state',
      { schema: R3cTechStateResponseSchema },
    ),

  /** 研究/排队研究一个科技节点：服务端校验前置、扣减铜钱/灵气/兵书残卷并返回最新状态。 */
  researchTech: (nodeId: number, queue = false): Promise<R3cTechResearchResponse> =>
    apiRequest('/r3c/tech-tree/research', {
      method: 'POST',
      body: queue ? { nodeId, queue: true } : { nodeId },
      schema: R3cTechResearchResponseSchema,
    }),
};
