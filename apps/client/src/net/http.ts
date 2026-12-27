import { z } from 'zod';
import {
  ApiErrorSchema,
  AuthResponseSchema,
  BuildingCollectResponseSchema,
  BuildingUpgradeResponseSchema,
  CampaignChapterExtrasResponseSchema,
  CampaignResultResponseSchema,
  CampaignStarAwardsResponseSchema,
  CampaignStagesResponseSchema,
  CampaignSweepResponseSchema,
  CdkRedeemResponseSchema,
  ClaimCampaignBountyResponseSchema,
  ClaimCampaignChestResponseSchema,
  ClaimCampaignStarAwardResponseSchema,
  CityEventInteractResponseSchema,
  FormationOptionsResponseSchema,
  FormationSetActivateResponseSchema,
  FormationSetSaveResponseSchema,
  FormationSetsResponseSchema,
  FormationUpdateResponseSchema,
  MainHeroFormsResponseSchema,
  MainHeroStarTechUpgradeResponseSchema,
  MainHeroSwitchResponseSchema,
  MainHeroTalentUpgradeResponseSchema,
  MainHeroTalentsResponseSchema,
  OnboardingAckResponseSchema,
  P97CreationWelcomeResponseSchema,
  P97PlayerRenameResponseSchema,
  P97RandomNamesResponseSchema,
  PaymentRuntimeConfigSchema,
  PlayerCheckinResponseSchema,
  PlayerStateResponseSchema,
  ReplayResponseSchema,
  VipClaimResponseSchema,
  VipMeResponseSchema,
} from '@js/shared';
import type {
  AuthBindRequest,
  AuthResponse,
  BuildingCollectResponse,
  BuildingType,
  BuildingUpgradeRequest,
  BuildingUpgradeResponse,
  CampaignChapterExtrasResponse,
  CampaignResultResponse,
  CampaignStarAwardsResponse,
  CampaignStagesResponse,
  CampaignSweepResponse,
  CdkRedeemRequest,
  CdkRedeemResponse,
  ClaimCampaignBountyResponse,
  ClaimCampaignChestResponse,
  ClaimCampaignStarAwardResponse,
  CityEventInteractResponse,
  FormationOptionsResponse,
  FormationSetActivateResponse,
  FormationSetSaveRequest,
  FormationSetSaveResponse,
  FormationSetsResponse,
  FormationUpdateResponse,
  LoginRequest,
  MainHeroFormsResponse,
  MainHeroStarTechUpgradeResponse,
  MainHeroSwitchRequest,
  MainHeroSwitchResponse,
  MainHeroTalentUpgradeResponse,
  MainHeroTalentsResponse,
  OnboardingAckRequest,
  OnboardingAckResponse,
  P97CreationWelcomeResponse,
  P97PlayerRenameResponse,
  P97RandomNamesResponse,
  PaymentRuntimeConfig,
  PlayerCheckinResponse,
  PlayerStateResponse,
  RegisterRequest,
  ReplayResponse,
  VipClaimResponse,
  VipMeResponse,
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
  guest: (input?: { name?: string }): Promise<AuthResponse> =>
    apiRequest('/auth/guest', {
      method: 'POST',
      body: input?.name ? { name: input.name } : {},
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

  bind: (input: AuthBindRequest): Promise<AuthResponse> =>
    apiRequest('/auth/bind', {
      method: 'POST',
      body: input,
      schema: AuthResponseSchema,
      silentError: true,
    }),
};

export const cdkApi = {
  redeem: (input: CdkRedeemRequest, silentError = true): Promise<CdkRedeemResponse> =>
    apiRequest('/cdk/redeem', {
      method: 'POST',
      body: input,
      schema: CdkRedeemResponseSchema,
      silentError,
    }),
};

export const vipApi = {
  getMe: (silentError = true): Promise<VipMeResponse> =>
    apiRequest('/vip/me', {
      schema: VipMeResponseSchema,
      silentError,
    }),

  claimLevel: (level: number, silentError = true): Promise<VipClaimResponse> =>
    apiRequest('/vip/claim-level', {
      method: 'POST',
      body: { level },
      schema: VipClaimResponseSchema,
      silentError,
    }),

  claimDaily: (silentError = true): Promise<VipClaimResponse> =>
    apiRequest('/vip/claim-daily', {
      method: 'POST',
      schema: VipClaimResponseSchema,
      silentError,
    }),
};

export const mainHeroApi = {
  getForms: (silentError = true): Promise<MainHeroFormsResponse> =>
    apiRequest('/main-hero/forms', {
      schema: MainHeroFormsResponseSchema,
      silentError,
    }),

  switchForm: (input: MainHeroSwitchRequest, silentError = true): Promise<MainHeroSwitchResponse> =>
    apiRequest('/main-hero/switch', {
      method: 'POST',
      body: input,
      schema: MainHeroSwitchResponseSchema,
      silentError,
    }),

  getTalents: (silentError = true): Promise<MainHeroTalentsResponse> =>
    apiRequest('/main-hero/talents', {
      schema: MainHeroTalentsResponseSchema,
      silentError,
    }),

  upgradeTalent: (formId: string, silentError = true): Promise<MainHeroTalentUpgradeResponse> =>
    apiRequest('/main-hero/talents/upgrade', {
      method: 'POST',
      body: { formId },
      schema: MainHeroTalentUpgradeResponseSchema,
      silentError,
    }),

  upgradeStarTech: (silentError = true): Promise<MainHeroStarTechUpgradeResponse> =>
    apiRequest('/main-hero/star-tech/upgrade', {
      method: 'POST',
      schema: MainHeroStarTechUpgradeResponseSchema,
      silentError,
    }),
};

export const configApi = {
  runtime: (): Promise<PaymentRuntimeConfig> =>
    apiRequest('/config/runtime', {
      schema: PaymentRuntimeConfigSchema,
      auth: false,
      silentError: true,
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

  randomNames: (count = 5): Promise<P97RandomNamesResponse> =>
    apiRequest(`/player/random-names?count=${encodeURIComponent(String(count))}`, {
      schema: P97RandomNamesResponseSchema,
      auth: false,
      silentError: true,
    }),

  welcomeEvent: (): Promise<P97CreationWelcomeResponse> =>
    apiRequest('/player/welcome-event', {
      schema: P97CreationWelcomeResponseSchema,
      silentError: true,
    }),

  rename: (name: string): Promise<P97PlayerRenameResponse> =>
    apiRequest('/player/name', {
      method: 'PATCH',
      body: { name },
      schema: P97PlayerRenameResponseSchema,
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

export const formationApi = {
  /** 更新上阵阵容（服务端校验主角必上阵、槽位唯一、人数上限） */
  update: (
    formation: ReadonlyArray<{ slot: number; heroId: string }>,
    formationTemplateId?: string,
  ): Promise<FormationUpdateResponse> =>
    apiRequest('/formation', {
      method: 'PUT',
      body: {
        formation: formation.map((item) => ({ slot: item.slot, heroId: item.heroId })),
        ...(formationTemplateId !== undefined ? { formationTemplateId } : {}),
      },
      schema: FormationUpdateResponseSchema,
    }),
  /** 8 阵配置投影 + 解锁状态 + 新手固定阵只读预览 + 洛书预留 */
  options: (): Promise<FormationOptionsResponse> =>
    apiRequest('/formation/options', { schema: FormationOptionsResponseSchema }),
  /** 多套阵容预设列表 */
  listSets: (): Promise<FormationSetsResponse> =>
    apiRequest('/formation/sets', { schema: FormationSetsResponseSchema }),
  /** 新增/更新一套阵容预设 */
  saveSet: (input: FormationSetSaveRequest): Promise<FormationSetSaveResponse> =>
    apiRequest('/formation/sets', {
      method: 'PUT',
      body: input,
      schema: FormationSetSaveResponseSchema,
    }),
  /** 原子激活阵容预设（服务端校验归属并同步装备/护符/法宝） */
  activateSet: (setId: string): Promise<FormationSetActivateResponse> =>
    apiRequest(`/formation/sets/${encodeURIComponent(setId)}/activate`, {
      method: 'POST',
      body: {},
      schema: FormationSetActivateResponseSchema,
    }),
};

export const campaignApi = {
  /** 只读关卡目录（配置表投影，无需登录） */
  listStages: (silentError?: boolean): Promise<CampaignStagesResponse> =>
    apiRequest('/campaign/stages', {
      schema: CampaignStagesResponseSchema,
      auth: false,
      ...(silentError !== undefined ? { silentError } : {}),
    }),

  /** 权威挑战：服务端结算战斗、掉落与关卡进度 */
  challenge: (stageId: string): Promise<CampaignResultResponse> =>
    apiRequest('/campaign/challenge', {
      method: 'POST',
      body: { stageId },
      schema: CampaignResultResponseSchema,
    }),

  /** 已通关关卡的权威扫荡 */
  sweep: (stageId: string, count?: number): Promise<CampaignSweepResponse> =>
    apiRequest('/campaign/sweep', {
      method: 'POST',
      body: count !== undefined ? { stageId, count } : { stageId },
      schema: CampaignSweepResponseSchema,
    }),

  getStarAwards: (silentError = true): Promise<CampaignStarAwardsResponse> =>
    apiRequest('/campaign/star-awards', {
      schema: CampaignStarAwardsResponseSchema,
      silentError,
    }),

  claimStarAward: (awardId: string): Promise<ClaimCampaignStarAwardResponse> =>
    apiRequest('/campaign/star-awards/claim', {
      method: 'POST',
      body: { awardId },
      schema: ClaimCampaignStarAwardResponseSchema,
    }),

  claimAllStarAwards: (): Promise<ClaimCampaignStarAwardResponse> =>
    apiRequest('/campaign/star-awards/claim-all', {
      method: 'POST',
      body: {},
      schema: ClaimCampaignStarAwardResponseSchema,
    }),

  getChapterExtras: (chapter: number, silentError = true): Promise<CampaignChapterExtrasResponse> =>
    apiRequest(`/campaign/chapter-extras?chapter=${encodeURIComponent(String(chapter))}`, {
      schema: CampaignChapterExtrasResponseSchema,
      silentError,
    }),

  claimChest: (chestId: string): Promise<ClaimCampaignChestResponse> =>
    apiRequest(`/campaign/chests/${encodeURIComponent(chestId)}/claim`, {
      method: 'POST',
      body: {},
      schema: ClaimCampaignChestResponseSchema,
    }),

  claimBounty: (bountyId: string): Promise<ClaimCampaignBountyResponse> =>
    apiRequest(`/campaign/bounties/${encodeURIComponent(bountyId)}/claim`, {
      method: 'POST',
      body: {},
      schema: ClaimCampaignBountyResponseSchema,
    }),

  /** 读取历史战报（用于回放） */
  getReplay: (replayId: string): Promise<ReplayResponse> =>
    apiRequest(`/replays/${encodeURIComponent(replayId)}`, {
      schema: ReplayResponseSchema,
    }),
};

export const onboardingApi = {
  /** Phase 9.6 WP3：持久化新功能解锁庆典确认、入口已读（消 NEW）或指引完成/跳过 */
  ack: (body: OnboardingAckRequest): Promise<OnboardingAckResponse> =>
    apiRequest('/onboarding/ack', {
      method: 'POST',
      body,
      schema: OnboardingAckResponseSchema,
      silentError: true,
    }),
};
