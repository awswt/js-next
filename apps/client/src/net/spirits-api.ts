import {
  SpiritAscendChallengeResponseSchema,
  SpiritAscendSalaryResponseSchema,
  SpiritFruitOfferResponseSchema,
  SpiritMutationResponseSchema,
  SpiritStateResponseSchema,
  SpiritTrainResponseSchema,
} from '@js/shared';
import type {
  SpiritAscendChallengeResponse,
  SpiritAscendSalaryResponse,
  SpiritFruitOfferResponse,
  SpiritMutationResponse,
  SpiritStateResponse,
  SpiritTrainResponse,
} from '@js/shared';
import { apiRequest } from './http';

/**
 * Phase 9.5 WP3 — 原版灵兽系统客户端 REST 封装（所有响应经 Zod 校验）。
 * 数值结算、技能装配校验与升阶/战斗均由服务端权威完成，前端只提交意图。
 */
export const spiritsApi = {
  state: (): Promise<SpiritStateResponse> =>
    apiRequest('/spirits/state', { schema: SpiritStateResponseSchema }),
  deploy: (beastId: number): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/deploy', {
      method: 'POST',
      body: { beastId },
      schema: SpiritMutationResponseSchema,
    }),
  train: (mode: 'NORMAL' | 'GOLD', count = 1): Promise<SpiritTrainResponse> =>
    apiRequest('/spirits/train', {
      method: 'POST',
      body: { mode, count },
      schema: SpiritTrainResponseSchema,
    }),
  equipSkills: (slots: ReadonlyArray<number | null>): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/skills/equip', {
      method: 'POST',
      body: { slots: [...slots] },
      schema: SpiritMutationResponseSchema,
    }),
  upgradeEnergy: (slot: number): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/energy/upgrade', {
      method: 'POST',
      body: { slot },
      schema: SpiritMutationResponseSchema,
    }),
  offerFruit: (fruitType: number, count = 1): Promise<SpiritFruitOfferResponse> =>
    apiRequest('/spirits/fruit/offer', {
      method: 'POST',
      body: { fruitType, count },
      schema: SpiritFruitOfferResponseSchema,
    }),
  transformFruit: (sourceType: number, count = 1): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/fruit/transform', {
      method: 'POST',
      body: { sourceType, count },
      schema: SpiritMutationResponseSchema,
    }),
  buySkill: (skillId: number): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/skills/buy', {
      method: 'POST',
      body: { skillId },
      schema: SpiritMutationResponseSchema,
    }),
  upgradeSkill: (skillId: number): Promise<SpiritMutationResponse> =>
    apiRequest('/spirits/skills/upgrade', {
      method: 'POST',
      body: { skillId },
      schema: SpiritMutationResponseSchema,
    }),
  ascendChallenge: (stage: number): Promise<SpiritAscendChallengeResponse> =>
    apiRequest('/spirits/ascend/challenge', {
      method: 'POST',
      body: { stage },
      schema: SpiritAscendChallengeResponseSchema,
    }),
  ascendSalary: (): Promise<SpiritAscendSalaryResponse> =>
    apiRequest('/spirits/ascend/salary', {
      method: 'POST',
      body: {},
      schema: SpiritAscendSalaryResponseSchema,
    }),
};
