import { useWave7HubModalStore } from './wave7-hub-modal-store';
import { useUiStore } from '../../stores/ui-store';

export function Wave7HubDockButtons() {
  const openModalKind = useWave7HubModalStore((s) => s.openModalKind);
  const openHub = (kind: 'secretary' | 'dianjiangtai' | 'club') => {
    useUiStore.getState().setGameplayMenuOpen(false);
    openModalKind(kind);
  };

  return (
    <section className="mt-3 rounded-xl border border-gold-300/25 bg-ink-950/60 p-3" data-testid="wave7-hub-dock-buttons">
      <h3 className="mb-2 text-[12px] font-semibold text-gold-200">阶段七快捷入口</h3>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="dock-btn-secretary"
          onClick={() => openHub('secretary')}
          className="min-h-[44px] rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 py-2 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25"
        >
          小秘书
        </button>
        <button
          type="button"
          data-testid="dock-btn-dianjiangtai"
          onClick={() => openHub('dianjiangtai')}
          className="min-h-[44px] rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 py-2 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25"
        >
          点将台
        </button>
        <button
          type="button"
          data-testid="dock-btn-club-welfare"
          onClick={() => openHub('club')}
          className="min-h-[44px] rounded-lg border border-gold-300/40 bg-gold-500/15 px-3 py-2 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/25"
        >
          俱乐部福利会
        </button>
      </div>
    </section>
  );
}
