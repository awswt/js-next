import type { CityEventState, CityEventType } from '@js/shared';
import { formatRewards } from '../../lib/format';
import { useCampaignStore } from '../../stores/campaign-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { isDragGestureActive } from './CameraRig';

/** 事件已无可领奖励时的提示文案（3D 模型点击与 DOM 气泡按钮共用） */
const EMPTY_HINT: Record<CityEventType, { title: string; message: string }> = {
  TREASURE: { title: '宝箱已开启', message: '箱中已空，稍后再来看看' },
  ORE: { title: '灵矿已采集', message: '矿脉已采尽，稍后再来看看' },
  BEAST: { title: '灵兽已退去', message: '未获得额外战利品' },
};

/**
 * 交互岛屿动态事件（宝箱 / 灵矿 / 灵兽）：调用权威服务端，按结果打开战报/奖励弹窗并提示。
 * 幂等与并发保护由 player-store 的 pendingActions[`event:${id}`] 负责，调用方无需自建 busy 锁。
 */
export async function interactWithCityEvent(event: CityEventState): Promise<void> {
  if (isDragGestureActive()) return;
  if (event.status !== 'ACTIVE') return;
  const response = await usePlayerStore.getState().interactEvent(event.id);
  if (!response) return;
  const ui = useUiStore.getState();
  // 灵兽来袭：权威服务端已演算完成，直接接入与征战相同的 3D 战场播放器（不再弹旧版文字战报）。
  if (event.eventType === 'BEAST' && response.battleReport) {
    const entered = useCampaignStore.getState().startBeastBattle(event, response);
    if (entered) {
      if (response.rewards.length > 0) {
        ui.pushToast({ tone: 'reward', title: '战利品已入库', message: formatRewards(response.rewards) });
      }
      return;
    }
  }
  ui.openModal({ type: 'event', result: response });
  if (response.rewards.length > 0) {
    ui.pushToast({ tone: 'reward', title: '战利品已入库', message: formatRewards(response.rewards) });
  } else if (
    event.eventType === 'BEAST' &&
    response.battleReport?.summary.winnerSide === 'ENEMY'
  ) {
    ui.pushToast({ tone: 'info', title: '灵兽尚在盘踞', message: '可提升建筑后再来挑战' });
  } else {
    const hint = EMPTY_HINT[event.eventType];
    ui.pushToast({ tone: 'info', title: hint.title, message: hint.message });
  }
}
