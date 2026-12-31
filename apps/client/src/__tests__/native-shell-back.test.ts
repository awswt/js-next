import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nativeMock = vi.hoisted(() => {
  const handlers = new Map<string, (...args: unknown[]) => void>();
  return {
    handlers,
    addListener: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      handlers.set(event, handler);
      return Promise.resolve({ remove: () => Promise.resolve() });
    }),
    exitApp: vi.fn(() => Promise.resolve()),
  };
});

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
}));
vi.mock('@capacitor/app', () => ({
  App: { addListener: nativeMock.addListener, exitApp: nativeMock.exitApp },
}));

import { EXIT_CONFIRM_TEXT, initNativeShell } from '../lib/native-shell';
import { useUiStore } from '../stores/ui-store';
import { useFormationCoreModalStore } from '../ui/wave7/FormationCoreModalHost';

describe('Android 原生返回键与资源说明弹层', () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    nativeMock.handlers.clear();
    nativeMock.exitApp.mockClear();
    useUiStore.setState({
      activeScene: 'capital',
      modalStack: [],
      gameplayMenuOpen: false,
      worldChatOpen: false,
      resourcePopover: 'gold',
      toasts: [],
    });
    dispose = initNativeShell();
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
  });

  it('单次返回只关闭资源说明，不进入退出确认，也不退出 App', () => {
    const onBack = nativeMock.handlers.get('backButton');
    expect(onBack).toBeTypeOf('function');

    onBack?.();

    const state = useUiStore.getState();
    expect(state.resourcePopover).toBeNull();
    expect(state.toasts).toHaveLength(0);
    expect(nativeMock.exitApp).not.toHaveBeenCalled();
  });

  it('弹层关闭后恢复双击退出语义：首次提示，窗口内再次返回才退出', () => {
    const onBack = nativeMock.handlers.get('backButton');
    onBack?.();
    onBack?.();

    expect(useUiStore.getState().toasts[0]?.title).toBe(EXIT_CONFIRM_TEXT);
    expect(nativeMock.exitApp).not.toHaveBeenCalled();

    onBack?.();
    expect(nativeMock.exitApp).toHaveBeenCalledTimes(1);
  });

  it('洛书阵核等 Wave7 顶层弹窗打开时，物理返回键先关闭弹窗而不触发退出提示', () => {
    useUiStore.setState({ resourcePopover: null });
    useFormationCoreModalStore.getState().openModal();
    const onBack = nativeMock.handlers.get('backButton');

    onBack?.();

    expect(useFormationCoreModalStore.getState().open).toBe(false);
    expect(useUiStore.getState().toasts).toHaveLength(0);
    expect(nativeMock.exitApp).not.toHaveBeenCalled();
  });
});
