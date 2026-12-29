import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Flame, Gem, Gift } from 'lucide-react';
import {
  CITY_EVENT_TYPE_LABELS,
  isBuildingUnlocked,
  isGameplayUnlocked,
} from '@js/shared';
import { interactWithCityEvent } from '../../scenes/capital/event-actions';
import { EVENT_VISUALS } from '../../scenes/capital/CityEventNode';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';
import { BottomNavBar } from './BottomNavBar';
import { GameplayMenuDock } from './GameplayMenuDock';
import { NextUnlockCard } from './NextUnlockCard';
import { TopResourceBar } from './TopResourceBar';
import { Wp12HudEntry } from './Wp12HudEntry';
import { FeatureUnlockBanner } from '../onboarding/FeatureUnlockBanner';
import { UnlockFlyToSlot } from '../onboarding/UnlockFlyToSlot';
import { GuideSpotlightOverlay } from '../onboarding/GuideSpotlightOverlay';
import { Wave7aOverlays } from '../wave7/Wave7aOverlays';
import { FormationCoreModalHost } from '../wave7/FormationCoreModalHost';
import { Wave7cOverlays } from '../wave7/Wave7cOverlays';
import { Wave7dOverlays } from '../wave7/Wave7dOverlays';
import { Wave7HubOverlays } from '../wave7/Wave7HubOverlays';
import { AntiAddictionHost } from '../wave7/AntiAddictionHost';

export function HudRoot() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const collectAll = usePlayerStore((state) => state.collectAll);
  const collecting = usePlayerStore((state) => Boolean(state.pendingActions['collect:all']));
  const openModal = useUiStore((state) => state.openModal);

  const playerLevel = snapshot?.player?.level ?? 1;
  const showWp12Entry = isGameplayUnlocked('roster', playerLevel);

  const pendingTotal = useMemo(() => {
    let total = 0;
    for (const b of snapshot?.buildings ?? []) {
      if (!isBuildingUnlocked(b.buildingType, playerLevel)) continue;
      if (b.isUpgrading) continue;
      for (const amount of Object.values(b.pendingProduction)) {
        if (Number.isFinite(amount) && amount > 0) total += Math.floor(amount);
      }
    }
    return total;
  }, [playerLevel, snapshot?.buildings]);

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
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-ink-950/42 via-ink-950/12 to-transparent"
      />

      <div className="relative flex h-full w-full flex-col justify-between p-1.5 sm:p-2.5">
        {/* 顶部通栏：主公头像 + 可点说明资源条（音画/账号收拢至主公府邸） */}
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-40 flex shrink-0 items-center gap-1 sm:gap-1.5"
        >
          <TopResourceBar />
        </motion.div>

        {/* 中段：左上任务条 + 右上奇遇与玩法入口，中心与底部中轴完整留给 3D 仙城 */}
        <div className="flex min-h-0 flex-1 items-stretch justify-between pt-1 sm:pt-1.5">
          <div className="flex flex-col items-start gap-1.5 self-start">
            <NextUnlockCard />
            {showWp12Entry ? <Wp12HudEntry /> : null}
          </div>

          <div className="flex flex-col items-end justify-between gap-2 pb-2">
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
                      className={`game-glass pointer-events-auto flex min-h-[44px] items-center gap-2 rounded-full px-3 text-[12px] font-semibold text-mist-100 transition-[border-color,background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-200/70 active:opacity-75 motion-reduce:transition-none motion-reduce:active:opacity-100 ${FOCUS_RING}`}
                      style={{ borderRightWidth: 2, borderRightColor: visual.accent }}
                    >
                      <Icon size={15} style={{ color: visual.accent }} aria-hidden="true" />
                      <span>{CITY_EVENT_TYPE_LABELS[ev.eventType]}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <span aria-hidden="true" />
            )}

            <GameplayMenuDock className="my-auto" />
          </div>
        </div>

        {/* 底部两端操作区：中轴保持空白，仅在有待领取产出时于征战上方出现收菜浮标 */}
        <BottomNavBar
          pendingTotal={pendingTotal}
          collecting={collecting}
          onCollect={handleCollect}
          className="pb-0.5"
        />
      </div>

      {/* Phase 9.6 WP4 & WP5：三段式解锁庆典 + 飞入动效 + 语义锚点操作指引 */}
      <FeatureUnlockBanner />
      <UnlockFlyToSlot />
      <GuideSpotlightOverlay />
      <Wave7aOverlays />
      <FormationCoreModalHost />
      {/* T7-C2 63 好友详情只读查看弹窗宿主 */}
      <Wave7cOverlays />
      <Wave7dOverlays />
      <Wave7HubOverlays />
      <AntiAddictionHost />
    </div>
  );
}
