import type { PlayerStateResponse } from '@js/shared';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FIXTURE_NOW } from '../fixtures/player';

export interface SeedPlayerOptions {
  /** 是否已登录（未登录时顶栏显示「点击登录」） */
  authenticated?: boolean;
  /** 未登录场景下的加载态 */
  status?: 'idle' | 'loading' | 'ready' | 'error';
}

/**
 * 故事专用：同步写入玩家/登录态 store，让读取全局状态的 HUD 组件脱离后端也能渲染。
 * 仅修改数据字段，不触碰 action；不会触发任何网络请求。
 */
export function seedPlayer(snapshot: PlayerStateResponse | null, options: SeedPlayerOptions = {}): void {
  const { authenticated = true, status = snapshot ? 'ready' : 'idle' } = options;

  usePlayerStore.setState({
    snapshot,
    status,
    error: null,
    lastSyncedAt: snapshot ? FIXTURE_NOW : null,
    pendingActions: {},
  });

  if (authenticated) {
    useAuthStore.setState({
      token: 'storybook-demo-token',
      expiresAt: FIXTURE_NOW + 3_600_000,
      user: { id: 'u-demo', username: 'yunce_demo', isGuest: false },
      playerId: snapshot?.player.id ?? 'p-demo',
      isAuthenticated: true,
      status: 'authenticated',
      error: null,
    });
  } else {
    useAuthStore.setState({
      token: null,
      expiresAt: null,
      user: null,
      playerId: null,
      isAuthenticated: false,
      status: 'idle',
      error: null,
    });
  }
}

/** 故事专用：重置界面 store 的可见数据字段（弹窗栈 / 玩法抽屉 / 提示 / 画质 / 连接状态） */
export function seedUi(
  patch: Partial<
    Pick<
      ReturnType<typeof useUiStore.getState>,
      'modalStack' | 'gameplayMenuOpen' | 'worldChatOpen' | 'toasts' | 'quality' | 'wsStatus'
    >
  > = {},
): void {
  useUiStore.setState({
    modalStack: [],
    gameplayMenuOpen: false,
    worldChatOpen: false,
    toasts: [],
    ...patch,
  });
}
