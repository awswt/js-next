import { motion } from 'framer-motion';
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
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="flex shrink-0 items-start gap-1.5 px-2.5 pt-2 sm:gap-2.5 sm:px-4 sm:pt-3"
        >
          <TopResourceBar />
          <QualityMenu />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, x: -10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.24, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="mt-2 shrink-0 px-2.5 sm:mt-2.5 sm:px-4"
        >
          <NextUnlockCard />
        </motion.div>

        <div className="min-h-0 flex-1" aria-hidden="true" />

        {!isAuthenticated ? (
          <div className="flex shrink-0 justify-center px-2 pb-2">
            <button
              type="button"
              onClick={() => openModal({ type: 'auth' })}
              disabled={authLoading}
              aria-busy={authLoading}
              className={`gold-cta pointer-events-auto inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm font-semibold tracking-wide disabled:cursor-wait disabled:opacity-70 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97]`}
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

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="relative flex shrink-0 items-center justify-center px-2.5 pb-2 sm:pb-3.5"
        >
          <BottomNavBar />
          <button
            type="button"
            onClick={handleCollect}
            disabled={collecting || (!isAuthenticated && authLoading)}
            aria-busy={collecting}
            aria-label={collecting ? '正在收取全部建筑产出' : '一键收菜'}
            className={`gold-cta pointer-events-auto absolute bottom-[calc(100%_+_8px)] right-2.5 inline-flex items-center gap-2 rounded-full px-4 py-2 disabled:cursor-wait disabled:opacity-75 sm:right-5 sm:px-5 ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96]`}
          >
            {collecting ? (
              <LoaderCircle size={17} strokeWidth={2.2} aria-hidden="true" className="animate-spin" />
            ) : (
              <Sprout size={17} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span className="flex flex-col items-start leading-none">
              <span className="text-xs font-bold tracking-wide sm:text-sm">
                {collecting ? '收取中' : '一键收菜'}
              </span>
              <span className="mt-0.5 text-[10px] font-medium text-[#523d1f]">
                {isAuthenticated ? '收齐灵脉产出' : '入籍后可用'}
              </span>
            </span>
          </button>
        </motion.div>
      </div>
    </div>
  );
}
