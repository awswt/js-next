/**
 * 阶段 7 Wave 7D · 抽屉内玩法兜底入口按钮组（天梯密店 / 竞猜押注商店）。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3633）
 */
import { useSimpleShopModalStore } from './SimpleShopModalHost';
import { CraftBetStandaloneLauncher } from '../panels/wp13/CraftBetSection';
import { FOCUS_RING } from '../lib/styles';
import { useUiStore } from '../../stores/ui-store';

function DraftDuelDockButton() {
  return (
    <button
      type="button"
      data-testid="wave7d-dock-draft-duel"
      onClick={() => {
        const ui = useUiStore.getState();
        ui.setGameplayMenuOpen(false);
        ui.openModal({ type: 'wp15-social', initialTab: 'preset' });
      }}
      className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-emerald-300/30 bg-emerald-500/10 px-3 text-[13px] font-semibold text-emerald-100 ${FOCUS_RING}`}
    >
      校场夺帅
    </button>
  );
}

export function Wave7dDockButtons() {
  return (
    <section data-testid="wave7d-dock-buttons" aria-labelledby="wave7d-dock-title" className="pt-1">
      <div className="mb-2 px-1">
        <h3 id="wave7d-dock-title" className="font-display text-[14px] font-semibold tracking-wider text-gold-200">
          密店与押注
        </h3>
        <span className="text-[12px] text-mist-400">天梯密店 · 竞猜押注商店</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          data-testid="wave7d-dock-ladder-shop"
          onClick={() => {
            useUiStore.getState().setGameplayMenuOpen(false);
            useSimpleShopModalStore.getState().openShop(2);
          }}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/30 bg-gold-500/10 px-3 text-[13px] font-semibold text-gold-100 ${FOCUS_RING}`}
        >
          天梯密店
        </button>
        <button
          type="button"
          data-testid="wave7d-dock-bet-shop"
          onClick={() => {
            useUiStore.getState().setGameplayMenuOpen(false);
            useSimpleShopModalStore.getState().openShop(1);
          }}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-sky-300/30 bg-sky-500/10 px-3 text-[13px] font-semibold text-sky-100 ${FOCUS_RING}`}
        >
          竞猜押注商店
        </button>
        <CraftBetStandaloneLauncher />
        <DraftDuelDockButton />
      </div>
    </section>
  );
}

