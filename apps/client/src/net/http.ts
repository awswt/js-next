import { z } from 'zod';
import {
  ApiErrorSchema,
  AuthResponseSchema,
  BuildingCollectResponseSchema,
  BuildingUpgradeResponseSchema,
  CityEventInteractResponseSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
} from '@js/shared';
import type {
  AuthResponse,
  BuildingCollectResponse,
  BuildingType,
  BuildingUpgradeRequest,
  BuildingUpgradeResponse,
  CityEventInteractResponse,
  LoginRequest,
  PlayerCheckinResponse,
  PlayerStateResponse,
  RegisterRequest,
} from '@js/shared';
import { resolveApiUrl } from './endpoints';
import { useUiStore } from '../stores/ui-store';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(code: string, message: string, status = 0, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ApiRequestOptions<T> {
  method?: HttpMethod;
  body?: unknown;
  schema: z.ZodType<T>;
  auth?: boolean;
  signal?: AbortSignal;
  silentError?: boolean;
}

type TokenProvider = () => string | null;
type UnauthorizedHandler = () => void;

let tokenProvider: TokenProvider = () => null;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setAuthTokenProvider(provider: TokenProvider): void {
  tokenProvider = provider;
}

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

function errorTitle(error: ApiClientError): string {
  if (error.code === 'NETWORK_ERROR') return '灵脉连接中断';
  if (error.code === 'RESPONSE_VALIDATION_FAILED') return '数据校验失败';
  if (error.code === 'RATE_LIMITED') return '操作过于频繁';
  return '操作未完成';
}

function notifyError(error: ApiClientError, silent: boolean | undefined): void {
  if (silent) return;
  useUiStore.getState().pushToast({
    tone: 'error',
    title: errorTitle(error),
    message: error.message,
  });
}

function createValidationError(status: number, details: unknown): ApiClientError {
  return new ApiClientError(
    'RESPONSE_VALIDATION_FAILED',
    '服务端返回的数据格式不符合约定，请确认前后端版本一致',
    status,
    details,
  );
}

function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions<T>): Promise<T> {
  const { method = 'GET', body, schema, auth = true, signal, silentError } = options;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = tokenProvider();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  if (signal) init.signal = signal;

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    const networkError = new ApiClientError(
      'NETWORK_ERROR',
      '无法连接权威服务端，请检查服务地址或网络状态',
    );
    notifyError(networkError, silentError);
    throw networkError;
  }

  if (!response.ok) {
    const rawText = await response.text().catch(() => '');
    const raw: unknown = rawText.length > 0 ? parseJsonSafe(rawText) : null;
    const parsed = ApiErrorSchema.safeParse(raw);
    const code = parsed.success ? parsed.data.code : 'INTERNAL_ERROR';
    const message = parsed.success
      ? parsed.data.message
      : `请求失败（HTTP ${response.status}）`;
    const details = parsed.success ? parsed.data.details : undefined;
    const apiError = new ApiClientError(code, message, response.status, details);

    if (response.status === 401 && auth) {
      if (unauthorizedHandler) {
        unauthorizedHandler();
      } else {
        notifyError(apiError, silentError);
      }
    } else {
      notifyError(apiError, silentError);
    }
    throw apiError;
  }

  let raw: unknown;
  try {
    const text = await response.text();
    raw = text.length > 0 ? (JSON.parse(text) as unknown) : null;
  } catch (error) {
    const validationError = createValidationError(response.status, error);
    notifyError(validationError, silentError);
    throw validationError;
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    const validationError = createValidationError(response.status, result.error.issues);
    notifyError(validationError, silentError);
    throw validationError;
  }
  return result.data;
}

export const authApi = {
  guest: (): Promise<AuthResponse> =>
    apiRequest('/auth/guest', {
      method: 'POST',
      body: {},
      schema: AuthResponseSchema,
      auth: false,
    }),

  register: (input: RegisterRequest): Promise<AuthResponse> =>
    apiRequest('/auth/register', {
      method: 'POST',
      body: input,
      schema: AuthResponseSchema,
      auth: false,
    }),

  login: (input: LoginRequest): Promise<AuthResponse> =>
    apiRequest('/auth/login', {
      method: 'POST',
      body: input,
      schema: AuthResponseSchema,
      auth: false,
    }),
};

export const playerApi = {
  getState: (silentError?: boolean): Promise<PlayerStateResponse> =>
    apiRequest('/player/state', {
      schema: PlayerStateResponseSchema,
      ...(silentError !== undefined ? { silentError } : {}),
    }),

  checkin: (): Promise<PlayerCheckinResponse> =>
    apiRequest('/player/checkin', {
      method: 'POST',
      body: {},
      schema: PlayerCheckinResponseSchema,
    }),
};

export const capitalApi = {
  collect: (buildingType?: BuildingType): Promise<BuildingCollectResponse> =>
    apiRequest('/capital/buildings/collect', {
      method: 'POST',
      body: buildingType ? { buildingType } : {},
      schema: BuildingCollectResponseSchema,
    }),

  upgrade: (buildingType: BuildingType, input: BuildingUpgradeRequest = {}): Promise<BuildingUpgradeResponse> =>
    apiRequest(`/capital/buildings/${encodeURIComponent(buildingType)}/upgrade`, {
      method: 'POST',
      body: input,
      schema: BuildingUpgradeResponseSchema,
    }),

  interactEvent: (eventId: string): Promise<CityEventInteractResponse> =>
    apiRequest(`/capital/events/${encodeURIComponent(eventId)}/interact`, {
      method: 'POST',
      body: {},
      schema: CityEventInteractResponseSchema,
    }),
};
