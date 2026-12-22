import { useState } from 'react';
import { Shield, Swords } from 'lucide-react';
import { useUiStore } from '../../../stores/ui-store';
import { StageShell, type StageTab } from '../../kit';
import { Wp13ArenaSection } from './Wp13ArenaSection';
import { Wp13AssaultSection } from './Wp13AssaultSection';
import { Wp13BrawlSection } from './Wp13BrawlSection';
import { Wp13CrossServerSection } from './Wp13CrossServerSection';
import { Wp13GuildSection } from './Wp13GuildSection';
import { Wp13LadderSection } from './Wp13LadderSection';
import { Wp13NationSection } from './Wp13NationSection';
import { Wp13PointRaceSection } from './Wp13PointRaceSection';
import { Wp13RescueSection } from './Wp13RescueSection';

export const WP13_PANEL_TABS = [
  'guild',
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

const TABS: readonly StageTab[] = [
  { key: 'guild', label: '同盟' },
  { key: 'nation', label: '国战 47 城' },
  { key: 'arena', label: '神将榜' },
  { key: 'ladder', label: '天梯' },
  { key: 'brawl', label: '大乱斗' },
  { key: 'assault', label: '要塞' },
  { key: 'pointrace', label: '积分赛' },
  { key: 'rescue', label: '驰援' },
  { key: 'cross', label: '团战争霸' },
];

export function Wp13GuildNationPanel({
  initialTab = 'guild',
}: {
  initialTab?: Wp13PanelTab;
}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [tab, setTab] = useState<Wp13PanelTab>(initialTab);

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(8,16,31,0.94)_52%,rgba(4,9,20,0.98))] backdrop-blur-md">
      <StageShell
        title="同盟 · 国战 · 跨服"
        subtitle="同盟经营、官渡 47 城、天梯与多人跨服玩法（服务端权威结算）"
        tabs={TABS}
        activeTab={tab}
        onTabChange={(key) => setTab(key as Wp13PanelTab)}
        onClose={() => closeModal()}
        resources={
          <span className="inline-flex items-center gap-1.5 text-[12px] text-gold-100">
            <Shield size={14} aria-hidden="true" />
            服务端权威模式
          </span>
        }
        className="[&_button]:min-h-[44px]"
        ariaLabel="同盟国战与跨服玩法"
      >
        <div className="h-full min-h-0 overflow-hidden" data-testid={`wp13-panel-${tab}`}>
          {tab === 'guild' ? <Wp13GuildSection /> : null}
          {tab === 'nation' ? <Wp13NationSection /> : null}
          {tab === 'arena' ? <Wp13ArenaSection /> : null}
          {tab === 'ladder' ? <Wp13LadderSection /> : null}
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
    <button
      type="button"
      data-testid={testId}
      onClick={() => openModal({ type: 'wp13', initialTab })}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-200/35 bg-gold-300/10 px-3 text-[13px] font-semibold text-gold-100 hover:bg-gold-300/18"
    >
      <Swords size={15} aria-hidden="true" />
      {label}
    </button>
  );
}
