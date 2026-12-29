/**
 * 阶段 7 Wave 7D 全局浮层宿主。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3631）
 */
import { SimpleShopModalHost } from './SimpleShopModalHost';
import { DraftInvitePopupHost } from './DraftInvitePopupHost';

export function Wave7dOverlays() {
  return (
    <>
      <SimpleShopModalHost />
      <DraftInvitePopupHost />
    </>
  );
}
