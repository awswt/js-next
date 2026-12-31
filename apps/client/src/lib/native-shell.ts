import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { useCampaignStore } from '../stores/campaign-store';
import { useSpectateStore } from '../stores/spectate-store';
import { useUiStore } from '../stores/ui-store';
import { useFormationCoreModalStore } from '../ui/wave7/FormationCoreModalHost';
import { useSimpleShopModalStore } from '../ui/wave7/SimpleShopModalHost';
import { useWave7HubModalStore } from '../ui/wave7/wave7-hub-modal-store';
import { useWave7aUiStore } from '../ui/wave7/wave7a-ui-store';
import { useWave7cOverlayStore } from '../ui/wave7/wave7c-overlay-store';

/** 主城双击退出的确认窗口（毫秒） */
export const EXIT_CONFIRM_WINDOW_MS = 2000;
/** 首次按返回键时的提示文案 */
export const EXIT_CONFIRM_TEXT = '再按一次退出游戏';

/**
 * 仅在 Capacitor Android 原生壳中生效的物理返回键 / 前后台生命周期适配：
 * 1. 存在弹窗 → 逐层关闭栈顶（closeModal 无参关栈顶），不退出；
 * 2. 观战回放覆盖层 → 结束观战并回到主城；
 * 3. 战斗场景 → 走正常 endBattle(false) 清理路径回主城（不退出 App）；
 * 4. 主城 → 首次提示「再按一次退出游戏」，2 秒内第二次调用 App.exitApp()。
 *
 * 浏览器 / Vite dev / 单测环境直接返回空清理函数，不注册任何原生监听。
 * 返回值是幂等的清理函数，可直接作为 useEffect cleanup（兼容 React StrictMode 重复挂载）。
 */
export function initNativeShell(): () => void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return () => {};
  }

  let disposed = false;
  let lastBackAt = 0;
  const handles: PluginListenerHandle[] = [];

  const track = (pending: Promise<PluginListenerHandle>): void => {
    pending.then(
      (handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          handles.push(handle);
        }
      },
      () => {
        // 原生桥不可用时静默降级，不阻塞 Web 运行。
      },
    );
  };

  const onBackButton = (): void => {
    const ui = useUiStore.getState();

    // 0) Wave 7 顶层弹窗（z-[120]）优先关闭：洛书阵核 / 小秘书点将台俱乐部 / 好友详情 / 通用商店 / 冷却木人冥想。
    const fc = useFormationCoreModalStore.getState();
    if (fc.open) {
      lastBackAt = 0;
      fc.closeModal();
      return;
    }
    const hub = useWave7HubModalStore.getState();
    if (hub.kind !== null) {
      lastBackAt = 0;
      hub.close();
      return;
    }
    const shop = useSimpleShopModalStore.getState();
    if (shop.open) {
      lastBackAt = 0;
      shop.close();
      return;
    }
    const inspect = useWave7cOverlayStore.getState();
    if (inspect.inspectTarget !== null) {
      lastBackAt = 0;
      inspect.closeInspect();
      return;
    }
    const w7a = useWave7aUiStore.getState();
    if (w7a.woodWarOpen || w7a.meditationManualOpen || w7a.cooldownPanelOpen) {
      lastBackAt = 0;
      if (w7a.woodWarOpen) w7a.closeWoodWar();
      else if (w7a.meditationManualOpen) w7a.closeMeditationManual();
      else w7a.closeCooldownPanel();
      return;
    }

    // 1) 顶层 HUD 悬浮抽屉（z-[80]）优先收起，保证返回顺序与视觉层级一致。
    if (ui.worldChatOpen) {
      lastBackAt = 0;
      ui.setWorldChatOpen(false);
      return;
    }

    if (ui.gameplayMenuOpen) {
      lastBackAt = 0;
      ui.setGameplayMenuOpen(false);
      return;
    }

    // 1.4) 顶栏资源说明：只收起弹层，不落入主城双击退出流程；顶栏监听状态回焦触发按钮。
    if (ui.resourcePopover !== null) {
      lastBackAt = 0;
      ui.setResourcePopover(null);
      return;
    }

    // 1.5) 弹窗栈（z-40）：逐层关闭栈顶，不退出。
    if (ui.modalStack.length > 0) {
      lastBackAt = 0;
      ui.closeModal();
      return;
    }

    // 2) 观战回放（App.tsx 中独立于 activeScene 的 z-[70] 覆盖层）：先结束观战。
    const spectate = useSpectateStore.getState();
    if (spectate.session !== null) {
      lastBackAt = 0;
      spectate.close();
      if (useUiStore.getState().activeScene !== 'capital') {
        useUiStore.getState().setScene('capital');
      }
      return;
    }

    // 3) 战斗场景：走既有结算清理路径回主城，不直接退出 App。
    const campaign = useCampaignStore.getState();
    if (campaign.session !== null) {
      lastBackAt = 0;
      campaign.endBattle(false);
      return;
    }

    if (useUiStore.getState().activeScene !== 'capital') {
      lastBackAt = 0;
      useUiStore.getState().setScene('capital');
      return;
    }

    // 4) 主城：2 秒内双击退出确认。
    const now = Date.now();
    if (lastBackAt > 0 && now - lastBackAt <= EXIT_CONFIRM_WINDOW_MS) {
      lastBackAt = 0;
      void App.exitApp().catch(() => {});
      return;
    }
    lastBackAt = now;
    ui.pushToast({
      tone: 'info',
      title: EXIT_CONFIRM_TEXT,
      durationMs: EXIT_CONFIRM_WINDOW_MS,
    });
  };

  track(App.addListener('backButton', onBackButton));
  track(
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) lastBackAt = 0;
    }),
  );
  track(
    App.addListener('pause', () => {
      lastBackAt = 0;
    }),
  );

  return () => {
    if (disposed) return;
    disposed = true;
    lastBackAt = 0;
    for (const handle of handles.splice(0)) {
      void handle.remove().catch(() => {});
    }
  };
}
