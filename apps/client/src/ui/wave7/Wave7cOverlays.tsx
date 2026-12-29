/**
 * T7-C2 63 好友详情弹窗全局宿主（由 HudRoot 挂载）。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 6. 宿主 3198-3199 行
 */
import { InspectPlayerModal } from './InspectPlayerModal';
import { useWave7cOverlayStore } from './wave7c-overlay-store';

export function InspectPlayerModalHost() {
  const target = useWave7cOverlayStore((s) => s.inspectTarget);
  const closeInspect = useWave7cOverlayStore((s) => s.closeInspect);
  if (!target) return null;
  // key={target.playerId}：从玩家 A 切到玩家 B 时整组件重置，状态不串数据
  return (
    <InspectPlayerModal
      key={target.playerId}
      playerId={target.playerId}
      initialName={target.name}
      onClose={closeInspect}
    />
  );
}

export function Wave7cOverlays() {
  return <InspectPlayerModalHost />;
}
