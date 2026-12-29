/**
 * 阶段 7 Wave 7D · 58/59 通用商店弹窗宿主与切换 store。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3625-3629）与前端测试 #16（行 3675）
 */
import { create } from 'zustand';
import { Wave7Dialog } from './Wave7Dialog';
import { SimpleShopSection } from './SimpleShopSection';
import { FOCUS_RING } from '../lib/styles';

interface SimpleShopModalState {
  open: boolean;
  shopType: 1 | 2;
  openShop: (type: 1 | 2) => void;
  close: () => void;
  switchShop: (type: 1 | 2) => void;
}

export const useSimpleShopModalStore = create<SimpleShopModalState>((set) => ({
  open: false,
  shopType: 2,
  openShop: (type) => set({ open: true, shopType: type }),
  close: () => set({ open: false }),
  switchShop: (type) => set({ shopType: type }),
}));

export interface SimpleShopModalHostViewProps {
  readonly open: boolean;
  readonly shopType: 1 | 2;
  readonly onClose: () => void;
  readonly onSwitch: (type: 1 | 2) => void;
}

export function SimpleShopModalHostView({
  open,
  shopType,
  onClose,
  onSwitch,
}: SimpleShopModalHostViewProps) {
  if (!open) return null;
  const title = shopType === 2 ? '天梯密店' : '竞猜押注商店';

  return (
    <Wave7Dialog title={title} subtitle="使用对应货币兑换奖励道具" testId="simple-shop-modal" onClose={onClose}>
      <div className="mb-3 flex gap-2" role="tablist" aria-label="商店分类">
        <button
          type="button"
          role="tab"
          aria-selected={shopType === 1}
          data-testid="simple-shop-switch-bet"
          onClick={() => onSwitch(1)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 text-[13px] font-semibold ${
            shopType === 1
              ? 'border-gold-300/50 bg-gold-500/20 text-gold-100'
              : 'border-white/15 bg-white/5 text-mist-300'
          } ${FOCUS_RING}`}
        >
          竞猜押注商店
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={shopType === 2}
          data-testid="simple-shop-switch-ladder"
          onClick={() => onSwitch(2)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border px-3 text-[13px] font-semibold ${
            shopType === 2
              ? 'border-gold-300/50 bg-gold-500/20 text-gold-100'
              : 'border-white/15 bg-white/5 text-mist-300'
          } ${FOCUS_RING}`}
        >
          天梯密店
        </button>
      </div>
      <SimpleShopSection key={shopType} shopType={shopType} />
    </Wave7Dialog>
  );
}

export function SimpleShopModalHost() {
  const open = useSimpleShopModalStore((s) => s.open);
  const shopType = useSimpleShopModalStore((s) => s.shopType);
  const close = useSimpleShopModalStore((s) => s.close);
  const switchShop = useSimpleShopModalStore((s) => s.switchShop);
  return (
    <SimpleShopModalHostView
      open={open}
      shopType={shopType}
      onClose={close}
      onSwitch={switchShop}
    />
  );
}
