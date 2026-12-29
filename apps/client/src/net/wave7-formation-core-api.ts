/**
 * Wave 7B · T7-B1 洛书·阵核拼图客户端 REST API。
 * 路径与服务端 `/api/v1/formation/core/*` 一致，响应统一由 @js/shared 的 Zod Schema 校验。
 * 全部请求传 silentError:true，由面板 controller 统一展示中文 toast / 内联错误。
 */
import {
  FormationCoreStateResponseSchema,
  type FormationCoreDecomposeRequest,
  type FormationCoreForgeRequest,
  type FormationCoreLimitBreakRequest,
  type FormationCorePlaceRequest,
  type FormationCoreRemoveRequest,
  type FormationCoreStateResponse,
  type FormationCoreUpgradeRequest,
} from '@js/shared';
import { apiRequest } from './http';

export interface Wave7FormationCoreApi {
  getState: () => Promise<FormationCoreStateResponse>;
  place: (body: FormationCorePlaceRequest) => Promise<FormationCoreStateResponse>;
  remove: (body: FormationCoreRemoveRequest) => Promise<FormationCoreStateResponse>;
  upgrade: (body: FormationCoreUpgradeRequest) => Promise<FormationCoreStateResponse>;
  limitBreak: (body: FormationCoreLimitBreakRequest) => Promise<FormationCoreStateResponse>;
  decompose: (body: FormationCoreDecomposeRequest) => Promise<FormationCoreStateResponse>;
  forge: (body: FormationCoreForgeRequest) => Promise<FormationCoreStateResponse>;
}

export const wave7FormationCoreApi: Wave7FormationCoreApi = {
  getState: (): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/state', {
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  place: (body: FormationCorePlaceRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/place', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  remove: (body: FormationCoreRemoveRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/remove', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  upgrade: (body: FormationCoreUpgradeRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/upgrade', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  limitBreak: (body: FormationCoreLimitBreakRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/limit-break', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  decompose: (body: FormationCoreDecomposeRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/decompose', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),

  forge: (body: FormationCoreForgeRequest): Promise<FormationCoreStateResponse> =>
    apiRequest('/formation/core/forge', {
      method: 'POST',
      body,
      schema: FormationCoreStateResponseSchema,
      silentError: true,
    }),
};
