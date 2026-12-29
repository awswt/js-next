/**
 * Wave 7A 全局浮层宿主：挂在 HudRoot 末尾。
 * 包含 01 冷却胶囊与详情弹窗（后续卡加入 42 冥想气泡与 41 木人机关弹窗）。
 */
import { CooldownStatusDialog, CooldownStatusPill } from './CooldownStatusWidget';
import { MeditationBubbleHost } from './MeditationBubbleHost';
import { WoodWarPanel } from './WoodWarPanel';
import { useWave7aUiStore } from './wave7a-ui-store';

export function Wave7aOverlays() {
  const cooldownPanelOpen = useWave7aUiStore((state) => state.cooldownPanelOpen);

  return (
    <>
      <CooldownStatusPill />
      {cooldownPanelOpen ? <CooldownStatusDialog /> : null}
      <MeditationBubbleHost />
      <WoodWarPanel />
    </>
  );
}
