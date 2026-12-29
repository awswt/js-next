import { useState } from 'react';
import { Shield, Swords } from 'lucide-react';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, type StageTab } from '../../kit';
import { Wp13ArenaSection } from './Wp13ArenaSection';
import { Wp13AssaultSection } from './Wp13AssaultSection';
import { Wp13BossSection } from './Wp13BossSection';
import { Wp13BrawlSection } from './Wp13BrawlSection';
import { Wp13CrossServerSection } from './Wp13CrossServerSection';
import { Wp13GuildSection } from './Wp13GuildSection';
import { Wp13LotterySection } from './Wp13LotterySection';
import { Wp13LadderSection } from './Wp13LadderSection';
import { Wp13NationSection } from './Wp13NationSection';
import { Wp13PointRaceSection } from './Wp13PointRaceSection';
import { Wp13RescueSection } from './Wp13RescueSection';
import { Wp13TreeSection } from './Wp13TreeSection';
import { useSimpleShopModalStore } from '../../wave7/SimpleShopModalHost';

export const WP13_PANEL_TABS = [
  'guild',
  'tree',
  'lottery',
  'boss',
  'nation',
  'arena',
  'ladder',
  'brawl',
  'assault',
  'pointrace',
  'rescue',
  'cross',
] as const;

export type Wp13PanelTab = (typeof WP13_PANEL_TABS)[number];

const NATION_TABS: readonly StageTab[] = [
  { key: 'nation', label: '九州沙盘' },
  { key: 'guild', label: '同盟殿堂' },
  { key: 'tree', label: '许愿树' },
  { key: 'lottery', label: '帮派抽奖' },
  { key: 'boss', label: '帮派Boss' },
  { key: 'cross', label: '团战争霸' },
];

const ARENA_TABS: readonly StageTab[] = [
  { key: 'arena', label: '神将榜' },
  { key: 'ladder', label: '天梯' },
  { key: 'brawl', label: '大乱斗' },
  { key: 'assault', label: '要塞' },
  { key: 'pointrace', label: '积分赛' },
  { key: 'rescue', label: '驰援' },
];

type Wp13Hall = 'nation' | 'arena';

function resolveHall(tab: Wp13PanelTab): Wp13Hall {
  return NATION_TABS.some((item) => item.key === tab) ? 'nation' : 'arena';
}

export function Wp13GuildNationPanel({
  initialTab = 'nation',
}: {
  initialTab?: Wp13PanelTab;
}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [tab, setTab] = useState<Wp13PanelTab>(initialTab);
  const hall = resolveHall(tab);
  const activeTabs = hall === 'nation' ? NATION_TABS : ARENA_TABS;

  const switchHall = (nextHall: Wp13Hall) => {
    if (nextHall === hall) return;
    setTab(nextHall === 'nation' ? 'nation' : 'arena');
  };

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(8,16,31,0.94)_52%,rgba(4,9,20,0.98))] backdrop-blur-md">
      <StageShell
        title={hall === 'nation' ? '九州国战沙盘' : '演武争锋大厅'}
        subtitle={
          hall === 'nation'
            ? '同盟经营、官渡 47 城与跨服团战争霸'
            : '神将榜、天梯、大乱斗、要塞、积分赛与驰援'
        }
        tabs={activeTabs}
        activeTab={tab}
        onTabChange={(key) => setTab(key as Wp13PanelTab)}
        onClose={() => closeModal()}
        actions={
          <div
            role="tablist"
            aria-label="切换国战或演武大厅"
            className="flex shrink-0 items-center gap-1 rounded-full border border-gold-300/28 bg-ink-950/60 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={hall === 'nation'}
              data-testid="wp13-hall-nation"
              onClick={() => switchHall('nation')}
              className={`min-h-[44px] whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-[background-color,color] duration-150 ${
                hall === 'nation'
                  ? 'bg-gold-300/24 text-gold-100'
                  : 'text-mist-300 hover:text-mist-100'
              }`}
            >
              国战
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={hall === 'arena'}
              data-testid="wp13-hall-arena"
              onClick={() => switchHall('arena')}
              className={`min-h-[44px] whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-[background-color,color] duration-150 ${
                hall === 'arena'
                  ? 'bg-gold-300/24 text-gold-100'
                  : 'text-mist-300 hover:text-mist-100'
              }`}
            >
              演武
            </button>
          </div>
        }
        resources={
          <span className="inline-flex items-center gap-1.5 text-[12px] text-gold-100">
            <Shield size={14} aria-hidden="true" />
            群雄争霸
          </span>
        }
        className="[&_button]:min-h-[44px]"
        ariaLabel="九州国战沙盘与演武争锋大厅"
      >
        <div className="h-full min-h-0 overflow-hidden" data-testid={`wp13-panel-${tab}`}>
          {tab === 'guild' ? <Wp13GuildSection /> : null}
          {tab === 'tree' ? <Wp13TreeSection /> : null}
          {tab === 'lottery' ? <Wp13LotterySection /> : null}
          {tab === 'boss' ? <Wp13BossSection /> : null}
          {tab === 'nation' ? <Wp13NationSection /> : null}
          {tab === 'arena' ? <Wp13ArenaSection /> : null}
          {tab === 'ladder' ? (
            <div className="h-full min-h-0 overflow-y-auto">
              <div className="px-3 pt-2">
                <button
                  type="button"
                  data-testid="open-ladder-secret-shop"
                  onClick={() => useSimpleShopModalStore.getState().openShop(2)}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-gold-300/40 bg-gold-500/15 px-4 text-[13px] font-semibold text-gold-100"
                >
                  天梯密店
                </button>
              </div>
              <Wp13LadderSection />
            </div>
          ) : null}
          {tab === 'brawl' ? <Wp13BrawlSection /> : null}
          {tab === 'assault' ? <Wp13AssaultSection /> : null}
          {tab === 'pointrace' ? <Wp13PointRaceSection /> : null}
          {tab === 'rescue' ? <Wp13RescueSection /> : null}
          {tab === 'cross' ? <Wp13CrossServerSection /> : null}
        </div>
      </StageShell>
    </div>
  );
}

export function Wp13EntryAction({
  label = '同盟 · 国战 · 跨服',
  initialTab = 'guild',
  testId = 'open-wp13-panel',
}: {
  label?: string;
  initialTab?: Wp13PanelTab;
  testId?: string;
}) {
  const openModal = useUiStore((state) => state.openModal);
  return (
    <SealButton
      variant="secondary"
      data-testid={testId}
      onClick={() => openModal({ type: 'wp13', initialTab })}
      className="min-w-[78px] shrink-0 px-3 text-[12px]"
    >
      <Swords size={15} aria-hidden="true" />
      {label}
    </SealButton>
  );
}
