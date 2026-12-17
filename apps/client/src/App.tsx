import { useEffect, useRef, useState } from 'react';
import type { WsServerMessage } from '@js/shared';
import { assetRegistry } from './assets/asset-registry';
import { SceneErrorBoundary } from './components/SceneErrorBoundary';
import { GameSocket } from './net/ws';
import { CapitalScene } from './scenes/capital/CapitalScene';
import { useAuthStore } from './stores/auth-store';
import { useCampaignStore } from './stores/campaign-store';
import { usePlayerStore } from './stores/player-store';
import { useUiStore } from './stores/ui-store';
import { HudRoot } from './ui/hud/HudRoot';
import { BattleOverlay } from './ui/overlays/BattleOverlay';
import { LoadingOverlay } from './ui/overlays/LoadingOverlay';
import { ModalHost } from './ui/overlays/ModalHost';
import { ToastViewport } from './ui/overlays/ToastViewport';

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
  const hasBattleSession = useCampaignStore((state) => state.session !== null);

  // 刷新页面后若持久化的场景是 battle 但内存中已无战报会话，回落到主城。
  useEffect(() => {
    if (activeScene === 'battle' && !hasBattleSession) {
      useUiStore.getState().setScene('capital');
    }
  }, [activeScene, hasBattleSession]);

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
    socket.connect();

    return () => {
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [isAuthenticated, token, serverUrl]);

  const handleSceneReset = (): void => {
    setSceneReady(false);
  };

  return (
    <main
      className="relative h-[100dvh] w-[100dvw] overflow-hidden bg-[#79bce8] text-mist-100 antialiased"
      data-kernel={sharedVersion}
    >
      <div className="absolute inset-0 z-0">
        <SceneErrorBoundary onReset={handleSceneReset} onError={() => setSceneReady(true)}>
          {activeScene === 'capital' ? (
            <div className="h-full w-full">
              <CapitalScene onReady={() => setSceneReady(true)} />
            </div>
          ) : null}
        </SceneErrorBoundary>
      </div>

      <HudRoot />
      <ModalHost />
      {activeScene === 'battle' && hasBattleSession ? (
        <div className="fixed inset-0 z-50">
          {/* 战斗舞台是独立 Canvas：与主城一样用 SceneErrorBoundary 兜底渲染异常与 webglcontextlost */}
          <SceneErrorBoundary variant="battle">
            <BattleOverlay />
          </SceneErrorBoundary>
        </div>
      ) : null}
      <ToastViewport />
      <LoadingOverlay
        visible={!sceneReady || !assetsReady}
        label="正在唤醒灵脉、云海与浮空岛…"
      />
    </main>
  );
}
