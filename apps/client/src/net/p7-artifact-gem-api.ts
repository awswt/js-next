import {
  P7CatalogResponseSchema,
  P7MutationResponseSchema,
  P7StateResponseSchema,
  type P7CatalogResponse,
  type P7MutationResponse,
  type P7StateResponse,
} from '../../../../packages/shared/src/schemas/p7-artifact-gem.schema.js';
import { apiRequest } from './http';

/**
 * Phase 7 WT-2 客户端 REST 接口：神器/法宝 + 宝石与套装 + 符文系统。
 * 所有请求与响应均通过共享 Zod 契约校验，权威结算全部由服务端执行。
 */
export const p7ArtifactGemApi = {
  catalog: (): Promise<P7CatalogResponse> =>
    apiRequest('/p7/catalog', { schema: P7CatalogResponseSchema, auth: false }),

  state: (): Promise<P7StateResponse> =>
    apiRequest('/p7/state', { schema: P7StateResponseSchema }),

  forgeArtifact: (templateId: string): Promise<P7MutationResponse> =>
    apiRequest('/p7/artifacts/forge', {
      method: 'POST',
      body: { templateId },
      schema: P7MutationResponseSchema,
    }),

  upgradeArtifact: (artifactId: string, mode: 'LEVEL' | 'ASCEND' = 'LEVEL'): Promise<P7MutationResponse> =>
    apiRequest('/p7/artifacts/upgrade', {
      method: 'POST',
      body: { artifactId, mode },
      schema: P7MutationResponseSchema,
    }),

  equipArtifact: (heroId: string, artifactId: string | null): Promise<P7MutationResponse> =>
    apiRequest('/p7/artifacts/equip', {
      method: 'POST',
      body: { heroId, artifactId },
      schema: P7MutationResponseSchema,
    }),

  craftGem: (templateId: string): Promise<P7MutationResponse> =>
    apiRequest('/p7/gems/craft', {
      method: 'POST',
      body: { templateId },
      schema: P7MutationResponseSchema,
    }),

  socketGem: (heroId: string, socketIndex: number, gemId: string | null): Promise<P7MutationResponse> =>
    apiRequest('/p7/gems/socket', {
      method: 'POST',
      body: { heroId, socketIndex, gemId },
      schema: P7MutationResponseSchema,
    }),

  synthesizeGem: (input: {
    mode: 'UPGRADE' | 'PROMOTE';
    primaryGemId: string;
    materialGemIds: string[];
    targetTemplateId?: string;
  }): Promise<P7MutationResponse> =>
    apiRequest('/p7/gems/synthesize', {
      method: 'POST',
      body: input,
      schema: P7MutationResponseSchema,
    }),

  activateGemSuit: (heroId: string, suitId: string | null): Promise<P7MutationResponse> =>
    apiRequest('/p7/gems/activate-suit', {
      method: 'POST',
      body: { heroId, suitId },
      schema: P7MutationResponseSchema,
    }),

  craftRune: (runeType: number): Promise<P7MutationResponse> =>
    apiRequest('/p7/runes/craft', {
      method: 'POST',
      body: { runeType },
      schema: P7MutationResponseSchema,
    }),

  synthesizeRune: (primaryRuneId: string, materialRuneIds: string[]): Promise<P7MutationResponse> =>
    apiRequest('/p7/runes/synthesize', {
      method: 'POST',
      body: { primaryRuneId, materialRuneIds },
      schema: P7MutationResponseSchema,
    }),

  equipRune: (heroId: string, slotIndex: number, runeId: string | null): Promise<P7MutationResponse> =>
    apiRequest('/p7/runes/equip', {
      method: 'POST',
      body: { heroId, slotIndex, runeId },
      schema: P7MutationResponseSchema,
    }),
};
