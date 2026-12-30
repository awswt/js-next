import { lazy, Suspense, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BUILDING_TYPE_LABELS, CITY_EVENT_TYPE_LABELS } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import type { ModalEntry } from '../../stores/ui-store';
import { usePlayerStore } from '../../stores/player-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { buildSpectateTemplateMap } from '../../scenes/battle/spectate';
import { publishCapitalMonsters } from '../panels/capital/capital-monsters-bus';
import { AuthModal } from '../panels/AuthModal';
import { BuildingModal } from '../panels/BuildingModal';
import { CheckinModal } from '../panels/CheckinModal';
import { EventResultModal } from '../panels/EventResultModal';
import { QualityModal } from '../panels/QualityModal';
import { StageShell } from '../kit';

// 重量级全屏面板按需拆包：首屏只加载入籍/城建等轻量弹窗，点击入口时再拉取对应 chunk。
const CampaignPanel = lazy(() => import('../panels/CampaignPanel').then((m) => ({ default: m.CampaignPanel })));
const HeroStagePanel = lazy(() => import('../panels/HeroStagePanel').then((m) => ({ default: m.HeroStagePanel })));
const RecruitHallPanel = lazy(() => import('../panels/RecruitHallPanel').then((m) => ({ default: m.RecruitHallPanel })));
const GrowthPanel = lazy(() => import('../panels/GrowthPanel').then((m) => ({ default: m.GrowthPanel })));
const ArenaPanel = lazy(() => import('../panels/ArenaPanel').then((m) => ({ default: m.ArenaPanel })));
const PvpPanel = lazy(() => import('../panels/PvpPanel').then((m) => ({ default: m.PvpPanel })));
const WelfarePanel = lazy(() => import('../panels/WelfarePanel').then((m) => ({ default: m.WelfarePanel })));
const MailModal = lazy(() => import('../panels/MailModal').then((m) => ({ default: m.MailModal })));
const AdventurePanel = lazy(() => import('../panels/AdventurePanel').then((m) => ({ default: m.AdventurePanel })));
const Wp10EquipmentPanel = lazy(() =>
  import('../panels/p7/Wp10EquipmentPanel').then((m) => ({ default: m.Wp10EquipmentPanel })),
);
const PveTowersPanel = lazy(() =>
  import('../panels/p7/PveTowersPanel').then((m) => ({ default: m.PveTowersPanel })),
);
const HeavenExpeditionPanel = lazy(() =>
  import('../panels/p7/HeavenExpeditionPanel').then((m) => ({ default: m.HeavenExpeditionPanel })),
);
const TrialMazePanel = lazy(() =>
  import('../panels/p7/TrialMazePanel').then((m) => ({ default: m.TrialMazePanel })),
);
const AnecdotePanel = lazy(() =>
  import('../panels/p7/AnecdotePanel').then((m) => ({ default: m.AnecdotePanel })),
);
const WanbaoMallPanel = lazy(() =>
  import('../panels/mall-v2/WanbaoMallPanel').then((m) => ({ default: m.WanbaoMallPanel })),
);
const FestivalHubPanel = lazy(() =>
  import('../panels/events-v2/FestivalHubPanel').then((m) => ({ default: m.FestivalHubPanel })),
);
import type { WanbaoMallTab } from '../panels/mall-v2/WanbaoMallPanel';
import { mapLegacyShopExchangeSubTab, mapLegacyShopTab } from './legacy-tab-map';

function mapLegacyMallTab(tab?: string): WanbaoMallTab {
  switch (tab) {
    case 'recharge':
      return 'vault';
    case 'privilege':
    case 'vip':
      return 'privilege';
    default:
      return 'featured';
  }
}
const Wp12ContentPanel = lazy(() =>
  import('../panels/wp12/Wp12ContentPanel').then((m) => ({ default: m.Wp12ContentPanel })),
);
const Wp14aGodListPanel = lazy(() =>
  import('../panels/wp14a/GodListPanel').then((m) => ({ default: m.GodListPanel })),
);
const Wp14aWorldMapPanel = lazy(() =>
  import('../panels/wp14a/WorldMapPanel').then((m) => ({ default: m.WorldMapPanel })),
);
const Wp14aConvoyPanel = lazy(() =>
  import('../panels/wp14a/ConvoyPanel').then((m) => ({ default: m.ConvoyPanel })),
);
const PlayerHubPanel = lazy(() => import('../panels/PlayerHubPanel').then((m) => ({ default: m.PlayerHubPanel })));
const Wp9HubPanel = lazy(() => import('../panels/wp9/Wp9HubPanel').then((m) => ({ default: m.Wp9HubPanel })));
const Wp15ParityPanel = lazy(() =>
  import('../panels/wp15/Wp15ParityPanel').then((m) => ({ default: m.Wp15ParityPanel })),
);
const Wp13GuildNationPanel = lazy(() =>
  import('../panels/wp13/Wp13GuildNationPanel').then((m) => ({ default: m.Wp13GuildNationPanel })),
);
const PremiumQuestPanel = lazy(() =>
  import('../panels/premium/PremiumQuestPanel').then((m) => ({ default: m.PremiumQuestPanel })),
);
const OrangeFairyPanel = lazy(() =>
  import('../panels/fairy/FairySelectUI').then((m) => ({ default: m.FairySelectUI })),
);
const TrialPanel = lazy(() =>
  import('../panels/trial/TrialPanel').then((m) => ({ default: m.TrialPanel })),
);
const Wp14bSocialEventsPanel = lazy(() =>
  import('../panels/wp14b/SocialEventsPanel').then((m) => ({ default: m.Wp14bSocialEventsPanel })),
);
const CapitalMonstersPanel = lazy(() =>
  import('../panels/capital/CapitalMonstersPanel').then((m) => ({ default: m.CapitalMonstersPanel })),
);

/**
 * Wave 6C · T6C-3 主城驱怪：宿主在 ModalHost 注册的模态条目。
 * 不扩展 ui-store 的 ModalEntry 联合（ui-store 不在 T6C-3 可改范围），openModal 以
 * `{ type: 'capital-monsters' }` 打开后会原样入栈，由 ModalHost 按本类型渲染。
 */
export type CapitalMonstersModalEntry = {
  id: string;
  type: 'capital-monsters';
  /** 从好友面板「助战」进入时直接定位该好友的协助视图 */
  initialFriendId?: string;
  initialFriendName?: string;
};

type HostModalEntry = ModalEntry | CapitalMonstersModalEntry;

function ModalLazyFallback() {
  return (
    <div
      className="flex h-full min-h-[220px] w-full flex-col items-center justify-center gap-3 bg-ink-950/40"
      data-testid="modal-lazy-loading"
      role="status"
      aria-live="polite"
    >
      <div className="relative h-10 w-10">
        <div className="absolute inset-0 rounded-full border-2 border-gold-300/20" />
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-gold-300" />
      </div>
      <div className="text-xs font-semibold tracking-[0.3em] text-gold-200/80">灵脉载入中…</div>
    </div>
  );
}

const MODAL_SIZE: Record<HostModalEntry['type'], string> = {
  auth: 'max-w-[400px]',
  'player-hub': 'max-w-[560px]',
  building: 'max-w-[460px]',
  event: 'max-w-[440px]',
  checkin: 'max-w-[360px]',
  quality: 'max-w-[360px]',
  'hero-stage': 'max-w-none',
  campaign: 'max-w-none',
  recruit: 'h-full max-w-none',
  equipment: 'h-[86%] max-h-[500px] max-w-[760px]',
  growth: 'h-[86%] max-h-[480px] max-w-[720px]',
  arena: 'h-[86%] max-h-[480px] max-w-[740px]',
  pvp: 'h-[86%] max-h-[480px] max-w-[740px]',
  social: 'h-[86%] max-h-[480px] max-w-[720px]',
  'wp14b-social': 'h-full max-w-[960px]',
  'capital-monsters': 'h-full max-w-none',
  'p97-liveops': 'h-full max-w-[1040px]',
  adventure: 'h-[86%] max-h-[480px] max-w-[720px]',
  'artifact-gem': 'h-[88%] max-h-[540px] max-w-[820px]',
  'wp10-equipment': 'h-[88%] max-h-[560px] max-w-[860px]',
  'p7-pve-towers': 'h-[88%] max-h-[540px] max-w-[820px]',
  'heaven-expedition': 'h-[88%] max-h-[620px] max-w-[860px]',
  'trial-maze': 'h-[90%] max-h-[700px] max-w-[960px]',
  anecdote: 'h-[88%] max-h-[640px] max-w-[880px]',
  shop: 'h-full max-w-none',
  'player-mall': 'h-full max-w-none',
  'wp9-hub': 'max-w-[860px]',
  wp12: 'h-[88%] max-h-[560px] max-w-[900px]',
  'wp15-social': 'h-[88%] max-h-[560px] max-w-[920px]',
  wp13: 'h-full max-w-none',
  'premium-quests': 'h-full max-w-none',
  'orange-fairy': 'h-full max-w-none',
  trial: 'h-[90%] max-h-[700px] max-w-[960px]',
  'god-list': 'max-w-none',
  'world-map': 'max-w-none',
  convoy: 'max-w-none',
  mail: 'h-[86%] max-h-[520px] max-w-[760px]',
};

/** 沉浸式玩法、抽屉式详情与轻量弹窗以外的设置/提示仍使用居中悬浮窗。 */
const FULLSCREEN_TYPES: ReadonlyArray<HostModalEntry['type']> = [
  'hero-stage',
  'campaign',
  'recruit',
  'equipment',
  'growth',
  'artifact-gem',
  'wp10-equipment',
  'p7-pve-towers',
  'heaven-expedition',
  'trial-maze',
  'anecdote',
  'shop',
  'player-mall',
  'wp12',
  'wp15-social',
  'wp13',
  'premium-quests',
  'orange-fairy',
  'trial',
  'god-list',
  'world-map',
  'convoy',
  'arena',
  'pvp',
  'social',
  'wp14b-social',
  'p97-liveops',
  'adventure',
  'building',
  'capital-monsters',
];

function getModalLabel(entry: HostModalEntry): string {
  switch (entry.type) {
    case 'auth':
      return '入籍浮空城';
    case 'player-hub':
      return '主公府邸';
    case 'building':
      return BUILDING_TYPE_LABELS[entry.buildingType];
    case 'event':
      return CITY_EVENT_TYPE_LABELS[entry.result.event.eventType] ?? '事件结算';
    case 'checkin':
      return '每日签到';
    case 'quality':
      return '画质设置';
    case 'hero-stage':
      return '武将总览';
    case 'campaign':
      return '征战天下';
    case 'recruit':
      return '聚贤馆';
    case 'equipment':
      return '神兵 · 护符 · 法宝 · 科技树';
    case 'growth':
      return '星灵 · 科技';
    case 'arena':
      return '神将榜';
    case 'pvp':
      return '实时在线 PK';
    case 'social':
      return '仙缘礼册';
    case 'wp14b-social':
      return '仙缘社交 · 活动中心';
    case 'p97-liveops':
      return '盛典活动中心';
    case 'adventure':
      return '历练奇遇';
    case 'artifact-gem':
      return '神兵 · 护符 · 法宝 · 科技树';
    case 'wp10-equipment':
      return '神兵 · 护符 · 法宝 · 科技树';
    case 'p7-pve-towers':
      return '通天降魔录';
    case 'heaven-expedition':
      return '天界征战 · 无限幻境';
    case 'trial-maze':
      return '试炼迷宫';
    case 'anecdote':
      return '外传战役';
    case 'mail':
      return '传书信箱';
    case 'shop':
    case 'player-mall':
      return '万宝天阁';
    case 'wp9-hub':
      return '府邸养成';
    case 'wp12':
      return '珍宝图鉴 · 仙城指引';
    case 'wp15-social':
      return '多元社交';
    case 'wp13':
      return '九州国战 · 演武争锋';
    case 'premium-quests':
      return '高级招募任务线';
    case 'orange-fairy':
      return '幻境';
    case 'trial':
      return '名将试炼';
    case 'god-list':
      return '封神榜 · 神格';
    case 'world-map':
      return '世界 · 16 城与资源点';
    case 'convoy':
      return '镖局 · 完整押运';
    case 'capital-monsters':
      return '主城驱怪';
  }
}

function renderModalContent(entry: HostModalEntry) {
  switch (entry.type) {
    case 'auth':
      return <AuthModal />;
    case 'player-hub':
      return <PlayerHubPanel initialTab={entry.initialTab} />;
    case 'building':
      return <BuildingModal buildingType={entry.buildingType} />;
    case 'event':
      return <EventResultModal result={entry.result} />;
    case 'checkin':
      return <CheckinModal result={entry.result} />;
    case 'quality':
      return <QualityModal />;
    case 'hero-stage':
      return (
        <HeroStagePanel
          initialTemplateId={entry.initialTemplateId}
          initialCollectionOpen={entry.initialCollectionOpen}
        />
      );
    case 'campaign':
      return <CampaignPanel initialMode={entry.initialMode} />;
    case 'recruit':
      return <RecruitHallPanel />;
    case 'equipment':
      // 旧 4 槽神兵行囊已随 Wave R3 下线：统一落到 WP10 炼器阁面板（内置 wp10-equipment-tech 等级门禁）。
      return <Wp10EquipmentPanel />;
    case 'growth':
      return <GrowthPanel initialTab={entry.initialTab} />;
    case 'arena':
      return <ArenaPanel />;
    case 'pvp':
      return <PvpPanel />;
    case 'social':
      return <WelfarePanel />;
    case 'wp14b-social':
      return <Wp14bSocialEventsPanel initialTab={entry.initialTab} />;
    case 'p97-liveops':
      return <FestivalHubPanel initialTab={entry.initialTab} />;
    case 'adventure':
      return <AdventurePanel initialTab={entry.initialTab} />;
    case 'artifact-gem':
      // 旧 P7 神器/宝石/符文面板已随 Wave R3 下线：统一落到 WP10 炼器阁面板（内置 wp10-equipment-tech 等级门禁）。
      return <Wp10EquipmentPanel />;
    case 'wp10-equipment':
      return <Wp10EquipmentPanel />;
    case 'p7-pve-towers':
      return (
        <PveTowersPanel
          initialTab={entry.initialTab}
          onLaunchBattle={(report) => {
            const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
            useSpectateStore.getState().open({
              source: 'arena',
              title: '通天降魔 · 战报',
              chapterName: '单人深度 PVE',
              stageName: '降魔试炼',
              difficulty: 'ELITE',
              won: report.summary.winnerSide === 'PLAYER',
              rewards: [],
              opponentName: '镇守妖将',
              report,
              authoritativeReport: report,
              templateByUnitId: buildSpectateTemplateMap(report, heroes),
            });
          }}
        />
      );
    case 'heaven-expedition':
      return (
        <StageShell
          title="天界征战 · 无限幻境"
          subtitle="无限幻境 · 天界试炼"
          onClose={() => useUiStore.getState().closeModal()}
          contentClassName="flex flex-col"
        >
          <Suspense fallback={<ModalLazyFallback />}>
            <HeavenExpeditionPanel
              onLaunchBattle={(report) => {
                const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
                useSpectateStore.getState().open({
                  source: 'arena',
                  title: '天界征战 · 战报',
                  chapterName: '无限幻境',
                  stageName: '天界试炼',
                  difficulty: 'ELITE',
                  won: report.summary.winnerSide === 'PLAYER',
                  rewards: [],
                  opponentName: '天界守军',
                  report,
                  authoritativeReport: report,
                  templateByUnitId: buildSpectateTemplateMap(report, heroes),
                });
              }}
            />
          </Suspense>
        </StageShell>
      );
    case 'trial-maze':
      return (
        <StageShell
          title="试炼迷宫"
          subtitle="寻游探索 · 遥控骰子"
          onClose={() => useUiStore.getState().closeModal()}
          contentClassName="flex flex-col"
        >
          <Suspense fallback={<ModalLazyFallback />}>
            <TrialMazePanel
              onLaunchBattle={(report) => {
                const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
                useSpectateStore.getState().open({
                  source: 'arena',
                  title: '试炼迷宫 · 战报',
                  chapterName: '试炼迷宫',
                  stageName: '迷宫守卫',
                  difficulty: 'ELITE',
                  won: report.summary.winnerSide === 'PLAYER',
                  rewards: [],
                  opponentName: '迷宫守卫',
                  report,
                  authoritativeReport: report,
                  templateByUnitId: buildSpectateTemplateMap(report, heroes),
                });
              }}
            />
          </Suspense>
        </StageShell>
      );
    case 'anecdote':
      return (
        <StageShell
          title="外传战役"
          subtitle="英雄外传 · 精英战役"
          onClose={() => useUiStore.getState().closeModal()}
          contentClassName="flex flex-col"
        >
          <Suspense fallback={<ModalLazyFallback />}>
            <AnecdotePanel
              onLaunchBattle={(report) => {
                const heroes = usePlayerStore.getState().snapshot?.heroes ?? [];
                useSpectateStore.getState().open({
                  source: 'arena',
                  title: '外传战役 · 战报',
                  chapterName: '外传战役',
                  stageName: '外传守军',
                  difficulty: 'ELITE',
                  won: report.summary.winnerSide === 'PLAYER',
                  rewards: [],
                  opponentName: '外传守军',
                  report,
                  authoritativeReport: report,
                  templateByUnitId: buildSpectateTemplateMap(report, heroes),
                });
              }}
            />
          </Suspense>
        </StageShell>
      );
    case 'mail':
      return <MailModal />;
    case 'wp9-hub':
      return <Wp9HubPanel />;
    case 'wp12':
      return <Wp12ContentPanel initialTab={entry.initialTab} />;
    case 'wp15-social':
      return <Wp15ParityPanel initialTab={entry.initialTab} />;
    case 'wp13':
      return <Wp13GuildNationPanel initialTab={entry.initialTab} />;
    case 'premium-quests':
      return <PremiumQuestPanel initialLine={entry.initialLine} />;
    case 'orange-fairy':
      return <OrangeFairyPanel initialCampaignId={entry.initialCampaignId} />;
    case 'trial':
      return <TrialPanel />;
    case 'god-list':
      return <Wp14aGodListPanel initialTab={entry.initialTab} />;
    case 'world-map':
      return <Wp14aWorldMapPanel />;
    case 'convoy':
      return <Wp14aConvoyPanel />;
    case 'shop':
      return (
        <WanbaoMallPanel
          initialTab={mapLegacyShopTab(entry.initialTab)}
          initialExchangeSubTab={mapLegacyShopExchangeSubTab(entry.initialTab)}
        />
      );
    case 'player-mall':
      if (entry.initialTab === 'egg') {
        return <FestivalHubPanel initialTab="egg" />;
      }
      if (entry.initialTab === 'activity') {
        return <FestivalHubPanel initialTab="crown" />;
      }
      return <WanbaoMallPanel initialTab={mapLegacyMallTab(entry.initialTab)} />;
    case 'capital-monsters':
      return (
        <div
          data-testid="capital-monsters-overlay"
          className="pointer-events-auto flex h-full w-full items-start justify-center overflow-y-auto bg-black/60 p-3"
        >
          <div className="my-auto w-full max-w-[760px]">
            <CapitalMonstersPanel
              friends={
                entry.initialFriendId
                  ? [{ id: entry.initialFriendId, name: entry.initialFriendName ?? '好友' }]
                  : undefined
              }
              initialFriendId={entry.initialFriendId ?? null}
              onChanged={publishCapitalMonsters}
              onClose={() => useUiStore.getState().closeModal()}
            />
          </div>
        </div>
      );
  }
}

export function ModalHost() {
  const modalStack = useUiStore((state) => state.modalStack);
  const closeModal = useUiStore((state) => state.closeModal);
  const active = modalStack[modalStack.length - 1] as HostModalEntry | undefined;
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (!dialog.contains(document.activeElement)) {
        dialog.focus({ preventScroll: true });
      }
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      closeModal();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [active, closeModal]);

  const isFullscreen = active ? FULLSCREEN_TYPES.includes(active.type) : false;

  return (
    <AnimatePresence mode="wait">
      {active ? (
        <motion.div
          key={active.id}
          className={`fixed inset-0 z-40 flex items-center justify-center ${isFullscreen ? 'p-0' : 'p-2.5 sm:p-4 hud-safe'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
        >
          {!isFullscreen ? (
            <motion.div
              aria-hidden="true"
              onClick={() => closeModal()}
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(14,24,46,0.38),rgba(6,11,22,0.68))] backdrop-blur-[4px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : null}

          {isFullscreen ? (
            <motion.div
              ref={dialogRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={getModalLabel(active)}
              className="pointer-events-auto relative z-10 h-full w-full overflow-hidden outline-none"
              initial={{ opacity: 0, scale: 1.01 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onWheel={(event) => event.stopPropagation()}
            >
              <Suspense fallback={<ModalLazyFallback />}>{renderModalContent(active)}</Suspense>
            </motion.div>
          ) : (
            <motion.div
              ref={dialogRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={getModalLabel(active)}
              className={`glass-card-strong pointer-events-auto relative z-10 flex w-[92%] ${MODAL_SIZE[active.type]} max-h-[calc(100%_-_20px)] flex-col overflow-hidden rounded-xl border border-gold-300/42 shadow-2xl outline-none sm:rounded-2xl`}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onWheel={(event) => event.stopPropagation()}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 z-20 h-px bg-gradient-to-r from-transparent via-gold-200/85 to-transparent"
              />
              <Suspense fallback={<ModalLazyFallback />}>{renderModalContent(active)}</Suspense>
            </motion.div>
          )}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
