/**
 * 统一应用错误与 Zod 入参校验。所有对外错误体：{ code, message, details? }。
 */
import type { ApiErrorBody, ApiErrorCode } from '@js/shared';
import type { z } from 'zod';

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }

  toBody(): ApiErrorBody {
    return this.details === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, details: this.details };
  }
}

const DEFAULT_ERROR_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  USERNAME_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  INSUFFICIENT_RESOURCES: 400,
  STAMINA_INSUFFICIENT: 400,
  BUILDING_UPGRADING: 409,
  BUILDING_MAX_LEVEL: 400,
  BUILDING_NOT_FOUND: 404,
  PREREQUISITE_NOT_MET: 400,
  FORMATION_INVALID: 400,
  STAGE_LOCKED: 400,
  STAGE_NOT_CLEARED: 400,
  EVENT_EXPIRED: 400,
  EVENT_ALREADY_CLAIMED: 409,
  EVENT_NOT_FOUND: 404,
  HERO_NOT_OWNED: 400,
  REPLAY_NOT_FOUND: 404,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  CDK_INVALID: 400,
  CDK_EXPIRED: 400,
  CDK_EXHAUSTED: 409,
  CDK_DISABLED: 400,
  CDK_ALREADY_REDEEMED: 409,
  CDK_GUEST_FORBIDDEN: 403,
  MAIN_HERO_FORM_LOCKED: 403,
  MAIN_HERO_SKILL_LOCKED: 403,
  MAIN_HERO_SKILL_INCOMPATIBLE: 400,
  NO_COMPATIBLE_MAIN_HERO_SKILL: 409,
  SHOP_ITEM_UNAVAILABLE: 400,
  SHOP_LIMIT_REACHED: 409,
  SHOP_REFRESH_LIMIT_REACHED: 409,
  PAYMENT_CHANNEL_DISABLED: 403,
  BUYBACK_EXPIRED: 409,
  BUYBACK_ALREADY_PURCHASED: 409,
  QUIZ_BONUS_NOT_PENDING: 409,
  QUIZ_BONUS_VIP_REQUIRED: 403,
  QUIZ_BONUS_COST_NOT_ENOUGH: 400,
  QUIZ_BONUS_ALREADY_CLAIMED: 409,
  ACCOUNT_BANNED: 403,
  INTERNAL_ERROR: 500,
};

export function appError(code: ApiErrorCode, message: string, details?: unknown): AppError {
  return new AppError(code, message, DEFAULT_ERROR_STATUS[code], details);
}

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

/** 用共享 Zod Schema 校验入参；失败抛出统一 VALIDATION_ERROR。 */
export function parseInput<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
      path: issue.path.map((segment) => String(segment)).join('.'),
      message: issue.message,
      code: issue.code,
    }));
    throw new AppError('VALIDATION_ERROR', '请求参数校验失败', 400, { issues });
  }
  return result.data;
}

/** 内部 JSON 解析（数据库持久化内容），失败按 500 处理，不向客户端暴露细节。 */
export function parseStoredJson<S extends z.ZodType>(schema: S, raw: string, label: string): z.infer<S> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`持久化 JSON 损坏: ${label}`);
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`持久化 JSON 结构非法: ${label}`);
  return result.data;
}
