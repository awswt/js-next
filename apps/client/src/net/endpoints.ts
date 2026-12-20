export const API_PREFIX = '/api/v1';
export const WS_PATH = '/ws';

export const AUTH_STORAGE_KEY = 'jiangshen.auth.v1';
export const UI_STORAGE_KEY = 'jiangshen.ui.v1';
export const SERVER_URL_STORAGE_KEY = 'jiangshen.server-url.v1';

export const DEFAULT_DEV_SERVER = 'http://localhost:3001';

export type ServerUrlResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

function getBrowserStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStorageItem(key: string): string | null {
  try {
    return getBrowserStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeStorageItem(key: string, value: string): boolean {
  try {
    const storage = getBrowserStorage();
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStorageItem(key: string): void {
  try {
    getBrowserStorage()?.removeItem(key);
  } catch {
    // 隐私模式或配额异常时静默降级为仅内存态。
  }
}

/**
 * 规范化用户输入的服务端地址。
 * 空字符串代表走同源 Vite 代理（生产环境为当前站点同源）。
 */
export function normalizeServerUrl(input: string): ServerUrlResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { ok: true, value: '' };

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { ok: false, error: '地址格式无效，请输入如 http://localhost:3001' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 地址' };
  }
  if (url.username.length > 0 || url.password.length > 0) {
    return { ok: false, error: '地址中请不要包含账号或密码' };
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    return { ok: false, error: '地址中请不要包含查询参数或锚点' };
  }

  let basePath = url.pathname.replace(/\/+$/, '');
  if (basePath.endsWith(API_PREFIX)) {
    basePath = basePath.slice(0, -API_PREFIX.length).replace(/\/+$/, '');
  }
  if (basePath === '/') basePath = '';

  return { ok: true, value: `${url.origin}${basePath}` };
}

export function getStoredServerUrl(): string {
  const raw = readStorageItem(SERVER_URL_STORAGE_KEY);
  if (raw === null || raw.length === 0) return '';
  const result = normalizeServerUrl(raw);
  return result.ok ? result.value : '';
}

export function setStoredServerUrl(normalizedBase: string): void {
  if (normalizedBase.length === 0) {
    removeStorageItem(SERVER_URL_STORAGE_KEY);
  } else {
    writeStorageItem(SERVER_URL_STORAGE_KEY, normalizedBase);
  }
}

export function buildApiUrl(serverBase: string, path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = serverBase.replace(/\/+$/, '');
  return `${base}${API_PREFIX}${normalizedPath}`;
}

export function resolveApiUrl(path: string): string {
  return buildApiUrl(getStoredServerUrl(), path);
}

export function buildWsUrl(serverBase: string, token: string | null, pageOrigin?: string): string {
  let base = serverBase.replace(/\/+$/, '');
  if (base.length === 0) {
    const origin = pageOrigin ?? (typeof window !== 'undefined' ? window.location.origin : DEFAULT_DEV_SERVER);
    base = origin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  } else {
    base = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  }
  const url = new URL(`${base}${WS_PATH}`);
  if (token && token.length > 0) {
    url.searchParams.set('token', token);
  }
  return url.toString();
}

export function resolveWsUrl(token: string | null): string {
  return buildWsUrl(getStoredServerUrl(), token);
}

export function resolveAssetUrl(assetPath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = assetPath.replace(/^\/+/, '');
  return `${normalizedBase}assets/${normalizedPath}`;
}

/** 将索引中的站内绝对 URL（如 `/anime-heroes/...`、`/assets/models/...`）挂到部署 BASE_URL 下。 */
export function resolvePublicAssetUrl(publicUrl: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(publicUrl) || publicUrl.startsWith('//')) return publicUrl;
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${publicUrl.replace(/^\/+/, '')}`;
}
