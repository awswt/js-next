import { LoaderCircle, Sprout, UserPlus } from 'lucide-react';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';
import { BottomNavBar } from './BottomNavBar';
import { NextUnlockCard } from './NextUnlockCard';
import { QualityMenu } from './QualityMenu';
import { TopResourceBar } from './TopResourceBar';

export function HudRoot() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const authStatus = useAuthStore((state) => state.status);
  const collectAll = usePlayerStore((state) => state.collectAll);
  const collecting = usePlayerStore((state) => Boolean(state.pendingActions['collect:all']));
  const openModal = useUiStore((state) => state.openModal);

  const authLoading = authStatus === 'loading';

  const handleCollect = () => {
    if (collecting) return;
    if (!isAuthenticated) {
      openModal({ type: 'auth' });
      return;
    }
    void collectAll();
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20 hud-safe">
      <div className="relative flex h-full w-full flex-col">
        <div className="flex shrink-0 items-start gap-1.5 px-2 pt-1.5 sm:gap-2 sm:px-3 sm:pt-2.5">
          <TopResourceBar />
          <QualityMenu />
        </div>

        <div className="mt-1.5 shrink-0 px-2 sm:mt-2 sm:px-3">
          <NextUnlockCard />
        </div>

        <div className="min-h-0 flex-1" aria-hidden="true" />

        {!isAuthenticated ? (
          <div className="flex shrink-0 justify-center px-2 pb-1.5">
            <button
              type="button"
              onClick={() => openModal({ type: 'auth' })}
              disabled={authLoading}
              aria-busy={authLoading}
              className={`jade-button pointer-events-auto inline-flex items-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold tracking-wide disabled:cursor-wait disabled:opacity-70 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-150 active:scale-[0.97]`}
            >
              {authLoading ? (
                <LoaderCircle size={17} strokeWidth={2} aria-hidden="true" className="animate-spin" />
              ) : (
                <UserPlus size={17} strokeWidth={2} aria-hidden="true" />
              )}
              <span>{authLoading ? '入籍中…' : '游客一键开局 / 入籍'}</span>
            </button>
          </div>
        ) : null}

        <div className="relative flex shrink-0 items-center justify-center px-2 pb-1.5 sm:pb-2.5">
          <BottomNavBar />
          <button
            type="button"
            onClick={handleCollect}
            disabled={collecting || (!isAuthenticated && authLoading)}
            aria-busy={collecting}
            aria-label={collecting ? '正在收取全部建筑产出' : '一键收菜'}
            className={`cinnabar-button pointer-events-auto absolute bottom-[calc(100%_+_6px)] right-2 inline-flex items-center gap-1.5 rounded-2xl border border-gold-300/40 px-3 py-1.5 shadow-xl disabled:cursor-wait disabled:opacity-75 sm:right-4 sm:px-4 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-150 active:scale-[0.96]`}
          >
            {collecting ? (
              <LoaderCircle size={17} strokeWidth={2} aria-hidden="true" className="animate-spin" />
            ) : (
              <Sprout size={17} strokeWidth={2} aria-hidden="true" />
            )}
            <span className="flex flex-col items-start leading-none">
              <span className="text-xs font-semibold tracking-wide sm:text-sm">
                {collecting ? '收取中' : '一键收菜'}
              </span>
              <span className="mt-0.5 text-[9px] font-normal text-gold-200/80">
                {isAuthenticated ? '收齐各建筑产出' : '入籍后可用'}
              </span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
