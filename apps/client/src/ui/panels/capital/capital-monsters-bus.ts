/**
 * 主城驱怪面板 ⇄ HUD / 好友面板 / 3D 场景 的轻量桥接：
 * - `openCapitalMonstersModal()`：HUD「驱怪」按钮打开 ModalHost 注册的 capital-monsters 面板；
 * - `openCapitalFriendAssistModal(friendId, friendName)`：好友卡片「助战」直达该好友的协助视图；
 * - `publishCapitalMonsters` / `subscribeCapitalMonsters`：面板刷新/战斗/清剿后把最新怪物名单广播给主城场景。
 *
 * 说明：`capital-monsters` 模态类型在 ModalHost 内以宿主条目注册（不改动 ui-store 的 ModalEntry 联合）。
 */
import type { CapitalMonster } from '@js/shared';
import { useUiStore, type ModalInput } from '../../../stores/ui-store';

type MonsterListListener = (monsters: readonly CapitalMonster[]) => void;

const listeners = new Set<MonsterListListener>();

function openCapitalModal(payload: { initialFriendId?: string; initialFriendName?: string }): void {
  useUiStore.getState().openModal({
    type: 'capital-monsters',
    ...payload,
  } as unknown as ModalInput);
}

/** 打开主城驱怪面板（本人怪物视图） */
export function openCapitalMonstersModal(): void {
  openCapitalModal({});
}

/** 打开主城驱怪面板并定位到好友的协助视图 */
export function openCapitalFriendAssistModal(friendId: string, friendName: string): void {
  openCapitalModal({ initialFriendId: friendId, initialFriendName: friendName });
}

/** 广播最新的本人主城怪物名单，供主城 3D 场景同步怪物模型与气泡 */
export function publishCapitalMonsters(monsters: readonly CapitalMonster[]): void {
  for (const listener of listeners) {
    try {
      listener(monsters);
    } catch {
      // 单个订阅者异常不影响面板流程
    }
  }
}

/** 订阅本人主城怪物名单变化；返回取消订阅函数 */
export function subscribeCapitalMonsters(listener: MonsterListListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
