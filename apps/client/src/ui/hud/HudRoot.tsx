import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Compass, Flame, Gem, Gift, LoaderCircle, Sparkles, UserPlus } from 'lucide-react';
import { CITY_EVENT_TYPE_LABELS } from '@js/shared';
import { requestCapitalCameraReset } from '../../scenes/capital/CameraRig';
import { interactWithCityEvent } from '../../scenes/capital/event-actions';
import { EVENT_VISUALS } from '../../scenes/capital/CityEventNode';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatCompactNumber } from '../../lib/format';
import { FOCUS_RING } from '../lib/styles';
import { BottomNavBar } from './BottomNavBar';
import { GameplayMenuDock } from './GameplayMenuDock';
import { NextUnlockCard } from './NextUnlockCard';
import { QualityMenu } from './QualityMenu';
import { TopResourceBar } from './TopResourceBar';

export function HudRoot() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const authStatus = useAuthStore((state) => state.status);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const collectAll = usePlayerStore((state) => state.collectAll);
  const collecting = usePlayerStore((state) => Boolean(state.pendingActions['collect:all']));
  const openModal = useUiStore((state) => state.openModal);

  const authLoading = authStatus === 'loading';

  const pendingTotal = useMemo(() => {
    let total = 0;
    for (const b of snapshot?.buildings ?? []) {
      if (b.isUpgrading) continue;
      for (const amount of Object.values(b.pendingProduction)) {
        if (Number.isFinite(amount) && amount > 0) total += Math.floor(amount);
      }
    }
    return total;
  }, [snapshot?.buildings]);

  const activeEvents = useMemo(
    () => (snapshot?.events ?? []).filter((ev) => ev.status === 'ACTIVE').slice(0, 3),
    [snapshot?.events],
  );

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
      <div className="relative flex h-full w-full flex-col justify-between p-1.5 sm:p-2.5">
        {/* 顶部通栏：主公头像 + 合并资源条 + 静音/设置 */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="flex shrink-0 items-center gap-1 sm:gap-1.5"
        >
          <TopResourceBar />
          <QualityMenu />
        </motion.div>

        {/* 中段：左上任务条 + 右上奇遇事件 + 右下侧栏单一玩法入口，中心 80%+ 空间完整留给 3D 仙城 */}
        <div className="flex min-h-0 flex-1 items-stretch justify-between pt-1 sm:pt-1.5">
          <NextUnlockCard className="self-start" />

          <div className="flex flex-col items-end justify-between pb-1.5">
            {activeEvents.length > 0 ? (
              <div className="flex flex-col items-end gap-1" aria-label="城中奇遇">
                {activeEvents.map((ev) => {
                  const visual = EVENT_VISUALS[ev.eventType];
                  const Icon =
                    ev.eventType === 'TREASURE' ? Gift : ev.eventType === 'ORE' ? Gem : Flame;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => void interactWithCityEvent(ev)}
                      className={`game-glass pointer-events-auto flex h-6 items-center gap-1 rounded px-2 text-[10px] font-semibold text-mist-100 transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-95 ${FOCUS_RING}`}
                      style={{ borderRightWidth: 2, borderRightColor: visual.accent }}
                    >
                      <Icon size={11} style={{ color: visual.accent }} aria-hidden="true" />
                      <span>{CITY_EVENT_TYPE_LABELS[ev.eventType]}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <span aria-hidden="true" />
            )}

            <GameplayMenuDock />
          </div>
        </div>

        {/* 底部栏：左下回正视角 + 居中紧凑底栏 + 右下角一键收取 */}
        <div className="relative flex shrink-0 items-end justify-center">
          <button
            type="button"
            onClick={() => requestCapitalCameraReset()}
            aria-label="回正主城视角"
            title="回正主城视角（单指拖动可旋转，双指缩放平移）"
            className={`game-glass pointer-events-auto absolute bottom-0 left-0 flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-gold-200/95 transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-95 ${FOCUS_RING}`}
          >
            <Compass size={13} strokeWidth={2} aria-hidden="true" />
            <span className="hidden sm:inline">回正</span>
          </button>

          {!isAuthenticated ? (
            <button
              type="button"
              onClick={() => openModal({ type: 'auth' })}
              disabled={authLoading}
              className={`gold-cta pointer-events-auto absolute bottom-[calc(100%_+_6px)] inline-flex h-7 items-center gap-1 rounded-full px-3 text-[11px] font-bold active:scale-95 disabled:opacity-65 ${FOCUS_RING}`}
            >
              {authLoading ? (
                <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />
              ) : (
                <UserPlus size={12} aria-hidden="true" />
              )}
              <span>{authLoading ? '入籍中…' : '快速开局 / 登录'}</span>
            </button>
          ) : null}

          <BottomNavBar />

          <button
            type="button"
            onClick={handleCollect}
            disabled={collecting || (!isAuthenticated && authLoading)}
            aria-busy={collecting}
            aria-label={collecting ? '正在收取全部产出' : '一键收取灵脉产出'}
            className={`pointer-events-auto absolute bottom-0 right-0 flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition-[transform,filter] duration-150 active:scale-95 disabled:opacity-60 sm:px-3 ${
              pendingTotal > 0 ? 'gold-cta text-[#2b1e0d]' : 'game-glass text-gold-200'
            } ${FOCUS_RING}`}
          >
            {collecting ? (
              <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles size={13} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span>{collecting ? '收取中' : '收取'}</span>
            {pendingTotal > 0 ? (
              <span className="tabular rounded bg-ink-950/20 px-1 text-[9px] font-extrabold">
                +{formatCompactNumber(pendingTotal)}
              </span>
            ) : null}
          </button>
        </div>
      </div>
    </div>
  );
}
