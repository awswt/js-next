import { create } from 'zustand';
import { AuthResponseSchema } from '@js/shared';
import type { AuthBindRequest, AuthResponse, AuthUser, LoginRequest, RegisterRequest } from '@js/shared';
import {
  AUTH_STORAGE_KEY,
  getStoredServerUrl,
  normalizeServerUrl,
  readStorageItem,
  removeStorageItem,
  setStoredServerUrl,
  writeStorageItem,
} from '../net/endpoints';
import {
  ApiClientError,
  authApi,
  setAuthTokenProvider,
  setUnauthorizedHandler,
} from '../net/http';
import { usePlayerStore } from './player-store';
import { useUiStore } from './ui-store';

export type AuthStatus = 'idle' | 'loading' | 'authenticated' | 'error';

export interface SetServerUrlResult {
  ok: boolean;
  changed: boolean;
  error?: string;
}

interface AuthStoreState {
  token: string | null;
  expiresAt: number | null;
  user: AuthUser | null;
  playerId: string | null;
  isAuthenticated: boolean;
  status: AuthStatus;
  error: string | null;
  serverUrl: string;
  guestLogin: (name?: string) => Promise<boolean>;
  login: (input: LoginRequest) => Promise<boolean>;
  register: (input: RegisterRequest) => Promise<boolean>;
  bindAccount: (input: AuthBindRequest) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  setServerUrl: (raw: string) => SetServerUrlResult;
}

function loadStoredSession(): AuthResponse | null {
  const raw = readStorageItem(AUTH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = AuthResponseSchema.safeParse(parsed);
    if (!result.success) {
      removeStorageItem(AUTH_STORAGE_KEY);
      return null;
    }
    if (result.data.expiresAt <= Date.now()) {
      removeStorageItem(AUTH_STORAGE_KEY);
      return null;
    }
    return result.data;
  } catch {
    removeStorageItem(AUTH_STORAGE_KEY);
    return null;
  }
}

const storedSession = loadStoredSession();

function sessionPatch(auth: AuthResponse): Pick<
  AuthStoreState,
  'token' | 'expiresAt' | 'user' | 'playerId' | 'isAuthenticated' | 'status' | 'error'
> {
  return {
    token: auth.token,
    expiresAt: auth.expiresAt,
    user: auth.user,
    playerId: auth.playerId,
    isAuthenticated: true,
    status: 'authenticated',
    error: null,
  };
}

function emptySessionPatch(): Pick<
  AuthStoreState,
  'token' | 'expiresAt' | 'user' | 'playerId' | 'isAuthenticated' | 'status' | 'error'
> {
  return {
    token: null,
    expiresAt: null,
    user: null,
    playerId: null,
    isAuthenticated: false,
    status: 'idle',
    error: null,
  };
}

function notifyUnexpectedAuthError(error: unknown): void {
  if (error instanceof ApiClientError) return;
  useUiStore.getState().pushToast({
    tone: 'error',
    title: '认证失败',
    message: error instanceof Error ? error.message : '登录服务暂时不可用，请稍后重试',
  });
}

export const useAuthStore = create<AuthStoreState>()((set, get) => {
  const performAuth = async (request: () => Promise<AuthResponse>): Promise<boolean> => {
    set({ status: 'loading', error: null });
    try {
      const auth = await request();
      writeStorageItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
      set(sessionPatch(auth));
      await usePlayerStore.getState().fetchState();
      return true;
    } catch (error) {
      notifyUnexpectedAuthError(error);
      const message = error instanceof Error ? error.message : '认证失败，请稍后重试';
      set({ status: 'error', error: message });
      return false;
    }
  };

  return {
    token: storedSession?.token ?? null,
    expiresAt: storedSession?.expiresAt ?? null,
    user: storedSession?.user ?? null,
    playerId: storedSession?.playerId ?? null,
    isAuthenticated: storedSession !== null,
    status: storedSession ? 'authenticated' : 'idle',
    error: null,
    serverUrl: getStoredServerUrl(),

    guestLogin: (name?: string) => performAuth(() => authApi.guest(name ? { name } : undefined)),

    login: (input) => performAuth(() => authApi.login(input)),

    register: (input) => performAuth(() => authApi.register(input)),

    bindAccount: async (input) => {
      try {
        const auth = await authApi.bind(input);
        writeStorageItem(AUTH_STORAGE_KEY, JSON.stringify(auth));
        set(sessionPatch(auth));
        await usePlayerStore.getState().fetchState({ silent: true });
        return { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : '账号绑定失败，请稍后重试';
        return { ok: false, error: message };
      }
    },

    logout: () => {
      removeStorageItem(AUTH_STORAGE_KEY);
      usePlayerStore.getState().clear();
      set(emptySessionPatch());
      useUiStore.getState().closeAllModals();
    },

    setServerUrl: (raw) => {
      const normalized = normalizeServerUrl(raw);
      if (!normalized.ok) return { ok: false, changed: false, error: normalized.error };
      const changed = normalized.value !== get().serverUrl;
      if (!changed) return { ok: true, changed: false };

      setStoredServerUrl(normalized.value);
      removeStorageItem(AUTH_STORAGE_KEY);
      usePlayerStore.getState().clear();
      set({ ...emptySessionPatch(), serverUrl: normalized.value });
      useUiStore.getState().pushToast({
        tone: 'info',
        title: '服务器已切换',
        message: normalized.value.length > 0 ? normalized.value : '当前站点代理（默认 localhost:3001）',
      });
      return { ok: true, changed: true };
    },
  };
});

setAuthTokenProvider(() => useAuthStore.getState().token);

setUnauthorizedHandler(() => {
  const hadSession = useAuthStore.getState().isAuthenticated;
  useAuthStore.getState().logout();
  const ui = useUiStore.getState();
  if (hadSession) {
    ui.pushToast({
      tone: 'error',
      title: '登录状态已过期',
      message: '请重新登录，或使用一键游客开局',
    });
  }
  ui.openModal({ type: 'auth' });
});
