import {
  HeroSwitchPreviewResponseSchema,
  HeroSwitchRequestSchema,
  HeroSwitchResponseSchema,
  type HeroSwitchPreviewResponse,
  type HeroSwitchRequest,
  type HeroSwitchResponse,
} from '@js/shared';
import { apiRequest } from './http';

/** 统一构造武将互换请求体：heroId 均为 player_heroes.id，两个开关默认开启。 */
export function buildHeroSwitchRequest(input: HeroSwitchRequest): HeroSwitchRequest {
  return HeroSwitchRequestSchema.parse({
    heroIdA: input.heroIdA,
    heroIdB: input.heroIdB,
    swapEquipment: input.swapEquipment ?? true,
    swapArtifact: input.swapArtifact ?? true,
  });
}

/** Wave 6A · T6A-3 武将互换（服务端挂载于 /api/v1）。 */
export const heroSwitchApi = {
  preview: (
    input: HeroSwitchRequest,
    signal?: AbortSignal,
  ): Promise<HeroSwitchPreviewResponse> =>
    apiRequest('/heroes/switch/preview', {
      method: 'POST',
      body: buildHeroSwitchRequest(input),
      schema: HeroSwitchPreviewResponseSchema,
      signal,
      silentError: true,
    }),

  execute: (input: HeroSwitchRequest): Promise<HeroSwitchResponse> =>
    apiRequest('/heroes/switch', {
      method: 'POST',
      body: buildHeroSwitchRequest(input),
      schema: HeroSwitchResponseSchema,
      silentError: true,
    }),
};
