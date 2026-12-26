import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { WsServerMessage } from '@js/shared';
import { assetRegistry } from './assets/asset-registry';
import { audioManager } from './audio/AudioManager';
import { soundForToast } from './audio/cues';
import { initNativeShell } from './lib/native-shell';
import { SceneErrorBoundary } from './components/SceneErrorBoundary';
import { GameSocket } from './net/ws';
import { clearGameSocket, setGameSocket } from './net/socket-bridge';
import { CapitalScene } from './scenes/capital/CapitalScene';
import { useAuthStore } from './stores/auth-store';
import { useCampaignStore } from './stores/campaign-store';
import { usePlayerStore } from './stores/player-store';
import { usePvpStore } from './stores/pvp-store';
import { useSocialStore } from './stores/social-store';
import { useSpectateStore } from './stores/spectate-store';
import { useUiStore } from './stores/ui-store';
import { HudRoot } from './ui/hud/HudRoot';
import { LoadingOverlay } from './ui/overlays/LoadingOverlay';
import { ModalHost } from './ui/overlays/ModalHost';
import { ToastViewport } from './ui/overlays/ToastViewport';

// 3D 战斗舞台（征战 / 观战）按需加载：首屏主城阶段不拉取战斗导演与舞台代码。
const BattleOverlay = lazy(() => import('./ui/overlays/BattleOverlay').then((m) => ({ default: m.BattleOverlay })));
const SpectateBattleOverlay = lazy(() =>
  import('./ui/overlays/SpectateBattleOverlay').then((m) => ({ default: m.SpectateBattleOverlay })),
);

function BattleLazyFallback({ label }: { label: string }) {
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0b1220] text-amber-100"
      data-testid="battle-lazy-loading"
      role="status"
      aria-live="polite"
    >
      <div className="relative h-12 w-12">
        <div className="absolute inset-0 rounded-full border-2 border-amber-200/20" />
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-amber-300" />
      </div>
      <div className="text-xs font-bold tracking-[0.32em] text-amber-100/85">{label}</div>
    </div>
  );
}

export interface AppProps {
  sharedVersion: string;
}

/**
 * Phase 3 主城外壳：
 * - 3D 画布始终铺满 100dvw × 100dvh，外层 SceneErrorBoundary 兜底 WebGL 异常；
 * - 启动时预读双轨资产清单、恢复会话、连接权威服务端 WS；
 * - HUD / 模态弹窗 / Toast / 加载幕分层挂载，空白区域保持可穿透到 3D 场景。
 */
export function App({ sharedVersion }: AppProps) {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const token = useAuthStore((state) => state.token);
  const serverUrl = useAuthStore((state) => state.serverUrl);
  const [sceneReady, setSceneReady] = useState(false);
  const [assetsReady, setAssetsReady] = useState(false);
  const socketRef = useRef<GameSocket | null>(null);
  const wasAuthenticatedRef = useRef(isAuthenticated);
  const activeScene = useUiStore((state) => state.activeScene);
  const quality = useUiStore((state) => state.quality);
  const hasBattleSession = useCampaignStore((state) => state.session !== null);
  const hasSpectateSession = useSpectateStore((state) => state.session !== null);

  // 刷新页面后若持久化的场景是 battle 但内存中已无战报会话，回落到主城。
  useEffect(() => {
    if (activeScene === 'battle' && !hasBattleSession) {
      useUiStore.getState().setScene('capital');
    }
  }, [activeScene, hasBattleSession]);

  // 全局音频：只安装一次手势解锁/按钮点击音效，并把 Toast 结果音与场景 BGM 接到权威状态上。
  useEffect(() => {
    audioManager.install();
    return useUiStore.subscribe((state, previous) => {
      const latest = state.toasts[state.toasts.length - 1];
      const previousLatest = previous.toasts[previous.toasts.length - 1];
      if (latest && latest.id !== previousLatest?.id) audioManager.playSfx(soundForToast(latest.tone));
    });
  }, []);

  // Android 原生壳：物理返回键逐层关弹窗/退战斗，主城双击才退出；浏览器下是空操作。
  useEffect(() => initNativeShell(), []);

  useEffect(() => {
    audioManager.setScene(activeScene === 'battle' || hasSpectateSession ? 'battle' : 'capital');
  }, [activeScene, hasSpectateSession]);

  // 首屏：预读资产清单、兜底加载超时、未登录时自动弹出入籍/游客开局面板。
  useEffect(() => {
    let cancelled = false;
    void assetRegistry.load().finally(() => {
      if (!cancelled) setAssetsReady(true);
    });

    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) setSceneReady(true);
    }, 6000);

    if (!useAuthStore.getState().isAuthenticated) {
      useUiStore.getState().openModal({ type: 'auth' });
    }

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
    };
  }, []);

  // 已恢复会话时补拉玩家全量快照（登录动作内部已拉取的情况不重复请求）。
  useEffect(() => {
    if (isAuthenticated && token && usePlayerStore.getState().snapshot === null) {
      void usePlayerStore.getState().fetchState();
    }
  }, [isAuthenticated, token, serverUrl]);

  // 登出或切换服务器后，回到入籍面板。
  // 若栈内已有入籍/户籍面板（如「退出登录」「切换服务器」本身就是从该面板触发），不再重复 openModal：
  // openModal 会生成新 id 并使 ModalHost 按 key 重挂载 AuthModal，清空「服务器已切换为…」等面板内联反馈。
  useEffect(() => {
    const wasAuthenticated = wasAuthenticatedRef.current;
    wasAuthenticatedRef.current = isAuthenticated;
    if (!isAuthenticated && wasAuthenticated) {
      const ui = useUiStore.getState();
      useCampaignStore.getState().reset();
      usePvpStore.getState().reset();
      useSpectateStore.getState().reset();
      ui.setScene('capital');
      if (!ui.modalStack.some((entry) => entry.type === 'auth')) {
        ui.openModal({ type: 'auth' });
      }
    }
  }, [isAuthenticated]);

  // 认证会话 ↔ 权威服务端 WebSocket 生命周期绑定。
  useEffect(() => {
    const previous = socketRef.current;
    if (previous) {
      previous.disconnect();
      socketRef.current = null;
    }

    if (!isAuthenticated || !token) {
      useUiStore.getState().setWsStatus('idle');
      return undefined;
    }

    const handleMessage = (message: WsServerMessage): void => {
      useSocialStore.getState().handleWsMessage(message);
      usePvpStore.getState().handleWsMessage(message);
      if (message.type === 'notification' && message.channel === 'notifications') {
        useUiStore.getState().pushToast({
          tone: 'info',
          title: '主城传讯',
          message: message.event,
        });
        void usePlayerStore.getState().fetchState({ silent: true });
      }
    };

    const socket = new GameSocket({
      getToken: () => useAuthStore.getState().token,
      onStatusChange: (status) => useUiStore.getState().setWsStatus(status),
      onMessage: handleMessage,
    });
    socketRef.current = socket;
    setGameSocket(socket);
    socket.connect();

    return () => {
      clearGameSocket(socket);
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [isAuthenticated, token, serverUrl]);

  const handleSceneReset = (): void => {
    setSceneReady(false);
  };

  // 主城首帧与资产清单稳定后，在空闲窗口预热战斗分包，消除点击出征时的代码加载停顿。
  useEffect(() => {
    if (!sceneReady || !assetsReady) return undefined;
    let cancelled = false;
    const warm = () => {
      if (!cancelled) {
        void import('./ui/overlays/BattleOverlay').catch(() => {
          // 弱网/离线时静默忽略预热失败，真正进入战斗时再由 Suspense/ErrorBoundary 处理
        });
      }
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(warm, { timeout: 2500 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(warm, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sceneReady, assetsReady]);

  const isCapitalVisible = activeScene === 'capital' && !hasSpectateSession;
  // 省电画质下切战斗卸载主城以控制显存峰值，其余画质保活主城实现回城零重建。
  const keepCapitalMounted = isCapitalVisible || quality !== 'saver';

  return (
    <div
      className="fixed inset-0 flex items-center justify-center overflow-hidden bg-[#050a14]"
      data-testid="game-landscape-backdrop"
    >
      <main
        id="game-landscape-stage"
        data-testid="game-landscape-stage"
        className="relative h-[min(100vh,56.25vw)] w-full overflow-hidden bg-[#79bce8] text-mist-100 antialiased shadow-[0_24px_80px_rgba(0,0,0,0.72)] [transform:translateZ(0)]"
        data-kernel={sharedVersion}
      >
        <div
          className="absolute inset-0 z-0"
          style={{
            visibility: isCapitalVisible ? 'visible' : 'hidden',
            pointerEvents: isCapitalVisible ? 'auto' : 'none',
          }}
          aria-hidden={!isCapitalVisible}
        >
          <SceneErrorBoundary onReset={handleSceneReset} onError={() => setSceneReady(true)}>
            {keepCapitalMounted ? (
              <div className="h-full w-full">
                <CapitalScene paused={!isCapitalVisible} onReady={() => setSceneReady(true)} />
              </div>
            ) : null}
          </SceneErrorBoundary>
        </div>

        {activeScene === 'capital' ? <HudRoot /> : null}
        <ModalHost />
        {activeScene === 'battle' && hasBattleSession && !hasSpectateSession ? (
          <div className="fixed inset-0 z-50">
            {/* 战斗舞台是独立 Canvas：与主城一样用 SceneErrorBoundary 兜底渲染异常与 webglcontextlost */}
            <SceneErrorBoundary variant="battle">
              <Suspense fallback={<BattleLazyFallback label="战场载入中…" />}>
                <BattleOverlay />
              </Suspense>
            </SceneErrorBoundary>
          </div>
        ) : null}
        {hasSpectateSession ? (
          <div className="fixed inset-0 z-[70]">
            {/* Phase 5 观战回放（神将榜 / 实时 PK）：覆盖在面板之上，使用同一套 3D 舞台与导演状态机 */}
            <SceneErrorBoundary variant="battle">
              <Suspense fallback={<BattleLazyFallback label="战报演算中…" />}>
                <SpectateBattleOverlay />
              </Suspense>
            </SceneErrorBoundary>
          </div>
        ) : null}
        <ToastViewport />
        <LoadingOverlay
          visible={!sceneReady || !assetsReady}
          label="正在唤醒灵脉、云海与浮空岛…"
        />
      </main>
    </div>
  );
}
