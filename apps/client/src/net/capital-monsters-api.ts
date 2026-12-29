/**
 * Wave 6C · T6C-3 主城清剿怪物 客户端 REST API。
 * 路径与服务端 `/api/v1/capital/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 */
import {
  CapitalFriendMonsterAssistResponseSchema,
  CapitalFriendMonstersResponseSchema,
  CapitalMonsterBattleResponseSchema,
  CapitalMonsterClearResponseSchema,
  CapitalMonsterRefreshResponseSchema,
  CapitalMonstersResponseSchema,
  type CapitalFriendMonsterAssistResponse,
  type CapitalFriendMonstersResponse,
  type CapitalMonsterBattleResponse,
  type CapitalMonsterClearResponse,
  type CapitalMonsterRefreshResponse,
  type CapitalMonstersResponse,
} from '@js/shared';
import { apiRequest } from './http';

export interface CapitalMonstersApi {
  /** 本人主城怪物名单（当前刷新周期） */
  list(): Promise<CapitalMonstersResponse>;
  /** 按周期确定性刷新本人主城怪物 */
  refresh(): Promise<CapitalMonsterRefreshResponse>;
  /** 挑战指定刷新点的怪物（服务端权威战斗 + 战报落库） */
  battle(id: string): Promise<CapitalMonsterBattleResponse>;
  /** 清剿已击败的怪物领奖（幂等，同周期不双发） */
  clear(id: string): Promise<CapitalMonsterClearResponse>;
  /** 查看好友主城怪物名单与当日协助次数 */
  friendMonsters(friendId: string): Promise<CapitalFriendMonstersResponse>;
  /** 协助好友讨伐怪物（0x4C1：奖励归协助者，每日限次） */
  assist(friendId: string, id: string): Promise<CapitalFriendMonsterAssistResponse>;
}

export const capitalMonstersApi: CapitalMonstersApi = {
  list: (): Promise<CapitalMonstersResponse> =>
    apiRequest('/capital/monsters', { schema: CapitalMonstersResponseSchema }),

  refresh: (): Promise<CapitalMonsterRefreshResponse> =>
    apiRequest('/capital/monsters/refresh', {
      method: 'POST',
      body: {},
      schema: CapitalMonsterRefreshResponseSchema,
    }),

  battle: (id: string): Promise<CapitalMonsterBattleResponse> =>
    apiRequest(`/capital/monsters/${encodeURIComponent(id)}/battle`, {
      method: 'POST',
      body: {},
      schema: CapitalMonsterBattleResponseSchema,
    }),

  clear: (id: string): Promise<CapitalMonsterClearResponse> =>
    apiRequest(`/capital/monsters/${encodeURIComponent(id)}/clear`, {
      method: 'POST',
      body: {},
      schema: CapitalMonsterClearResponseSchema,
    }),

  friendMonsters: (friendId: string): Promise<CapitalFriendMonstersResponse> =>
    apiRequest(`/capital/friends/${encodeURIComponent(friendId)}/monsters`, {
      schema: CapitalFriendMonstersResponseSchema,
    }),

  assist: (friendId: string, id: string): Promise<CapitalFriendMonsterAssistResponse> =>
    apiRequest(
      `/capital/friends/${encodeURIComponent(friendId)}/monsters/${encodeURIComponent(id)}/assist`,
      {
        method: 'POST',
        body: {},
        schema: CapitalFriendMonsterAssistResponseSchema,
      },
    ),
};
