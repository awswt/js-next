import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../stores/ui-store';

describe('ui-store 弹窗栈', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [] });
  });

  it('closeModal() 无参关闭栈顶；closeModal(id) 只移除指定弹窗', () => {
    const first = useUiStore.getState().openModal({ type: 'quality' });
    const second = useUiStore.getState().openModal({ type: 'soon', title: '征战天下' });
    expect(useUiStore.getState().modalStack.map((entry) => entry.id)).toEqual([first, second]);

    useUiStore.getState().closeModal(second);
    expect(useUiStore.getState().modalStack.map((entry) => entry.id)).toEqual([first]);

    useUiStore.getState().closeModal();
    expect(useUiStore.getState().modalStack).toEqual([]);
  });

  it('同一建筑重复打开只保留最新一条', () => {
    const first = useUiStore.getState().openModal({ type: 'building', buildingType: 'MAIN_HALL' });
    const second = useUiStore.getState().openModal({ type: 'building', buildingType: 'MAIN_HALL' });
    expect(second).not.toBe(first);
    expect(useUiStore.getState().modalStack.map((entry) => entry.id)).toEqual([second]);
  });

  it('回归：onClick={closeModal} 误把事件对象当 id 传入时仍关闭栈顶弹窗', () => {
    useUiStore.getState().openModal({ type: 'soon', title: '征战天下' });
    const fakeEvent = { type: 'click', target: null } as unknown as string;
    useUiStore.getState().closeModal(fakeEvent);
    expect(useUiStore.getState().modalStack).toEqual([]);
  });

  it('旧 roster 路由统一收敛为 hero-stage，并默认展开全量图鉴抽屉', () => {
    useUiStore.getState().openModal({ type: 'roster' });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'hero-stage',
      initialCollectionOpen: true,
    });
  });
});
