/**
 * 统一运营后台 API 客户端（/api/v1/admin/*）。
 *
 * 安全红线：
 * - ADMIN_CONSOLE_KEY 仅存内存与 sessionStorage，绝不写入 localStorage。
 * - 自动处理 401（清除会话密钥并通知回到解锁页）、403（禁用/无权限提示）、429（限流提示）。
 */

const SESSION_KEY_NAME = 'js_admin_console_key';
const API_BASE = '/api/v1';

let memoryAdminKey = '';

export function getAdminKey(): string {
  if (memoryAdminKey) return memoryAdminKey;
  try {
    const stored = window.sessionStorage.getItem(SESSION_KEY_NAME) ?? '';
    memoryAdminKey = stored.trim();
    return memoryAdminKey;
  } catch {
    return memoryAdminKey;
  }
}

export function setAdminKey(key: string): void {
  const trimmed = key.trim();
  memoryAdminKey = trimmed;
  try {
    if (trimmed) {
      window.sessionStorage.setItem(SESSION_KEY_NAME, trimmed);
    } else {
      window.sessionStorage.removeItem(SESSION_KEY_NAME);
    }
  } catch {
    // 无痕或受限浏览器上下文回退至纯内存持有
  }
}

export function clearAdminKey(): void {
  memoryAdminKey = '';
  try {
    window.sessionStorage.removeItem(SESSION_KEY_NAME);
  } catch {
    // 忽略
  }
}

export class AdminApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type AuthFailureListener = (reason: string, status: number) => void;
const authFailureListeners = new Set<AuthFailureListener>();

export function onAdminAuthFailure(listener: AuthFailureListener): () => void {
  authFailureListeners.add(listener);
  return () => {
    authFailureListeners.delete(listener);
  };
}

function notifyAuthFailure(reason: string, status: number): void {
  for (const listener of authFailureListeners) {
    listener(reason, status);
  }
}

function formatDetailsHint(details: unknown): string {
  if (!details || typeof details !== 'object') return '';
  const obj = details as Record<string, unknown>;
  if (Array.isArray(obj.issues) && obj.issues.length > 0) {
    const first = obj.issues[0] as Record<string, unknown>;
    const path = typeof first?.path === 'string' && first.path ? `[${first.path}] ` : '';
    const msg = typeof first?.message === 'string' ? first.message : '';
    if (msg) return `（${path}${msg}）`;
  }
  if (typeof obj.retryAfterMs === 'number' && Number.isFinite(obj.retryAfterMs)) {
    const sec = Math.max(1, Math.ceil(obj.retryAfterMs / 1000));
    return `（请约 ${sec} 秒后重试）`;
  }
  return '';
}

function buildErrorMessage(status: number, code: string, rawMsg: string, details: unknown): string {
  const hint = formatDetailsHint(details);
  if (status === 401) return rawMsg || '后台管理密钥无效或已失效，请重新验证';
  if (status === 403) return rawMsg || '权限不足或服务端未配置 ADMIN_CONSOLE_KEY';
  if (status === 429) return `${rawMsg || '请求过于频繁，已触发限流保护'}${hint}`;
  if (code === 'CONFLICT') return `${rawMsg || '数据版本冲突，请刷新后重试'}${hint}`;
  return `${rawMsg || `请求失败（HTTP ${status}）`}${hint}`;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  keyOverride?: string;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: ApiRequestOptions['query']): string {
  const base = path.startsWith('/') ? `${API_BASE}${path}` : `${API_BASE}/${path}`;
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export async function adminFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const key = (options.keyOverride ?? getAdminKey()).trim();
  const headers: Record<string, string> = {};
  if (key) {
    headers['X-Admin-Key'] = key;
  }
  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    bodyStr = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body: bodyStr,
      signal: options.signal,
    });
  } catch (err) {
    throw new AdminApiError(
      0,
      'NETWORK_ERROR',
      err instanceof Error ? `网络异常：${err.message}` : '无法连接后端服务',
    );
  }

  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = '';
    let details: unknown;
    try {
      const data = (await response.json()) as Record<string, unknown>;
      if (typeof data.code === 'string') code = data.code;
      if (typeof data.message === 'string') message = data.message;
      details = data.details;
    } catch {
      try {
        message = await response.text();
      } catch {
        message = '';
      }
    }
    const finalMsg = buildErrorMessage(response.status, code, message, details);
    // 只有非登录探测场景的 401 才触发全局登出，避免解锁页输错时重复弹窗
    if (response.status === 401 && !options.keyOverride) {
      clearAdminKey();
      notifyAuthFailure(finalMsg, 401);
    }
    throw new AdminApiError(response.status, code, finalMsg, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export async function adminDownloadCsv(
  path: string,
  filename: string,
  query?: ApiRequestOptions['query'],
): Promise<void> {
  const key = getAdminKey().trim();
  const headers: Record<string, string> = {};
  if (key) headers['X-Admin-Key'] = key;

  const response = await fetch(buildUrl(path, query), {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    let message = `导出失败（HTTP ${response.status}）`;
    try {
      const data = (await response.json()) as Record<string, unknown>;
      if (typeof data.message === 'string') message = data.message;
    } catch {
      // 忽略
    }
    if (response.status === 401) {
      clearAdminKey();
      notifyAuthFailure(message, 401);
    }
    throw new AdminApiError(response.status, `HTTP_${response.status}`, message);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
