import { useState } from 'react';
import { Heart } from 'lucide-react';
import { useUiStore } from '../../../stores/ui-store';
import { StageShell } from '../../kit';
import { FestivalEventsPanel } from '../p97/FestivalEventsPanel';
import { FriendsSection } from './FriendsSection';
import { ChatSection } from './ChatSection';
import { LotterySection } from './LotterySection';
import { EventsSection } from './EventsSection';

export type Wp14bPanelTab = 'friends' | 'chat' | 'lottery' | 'events' | 'festivals';

export interface Wp14bSocialEventsPanelProps {
  initialTab?: Wp14bPanelTab;
}

const PANEL_TABS = [
  { key: 'events', label: '活动中心' },
  { key: 'festivals', label: '节日抽奖' },
  { key: 'friends', label: '好友社交' },
  { key: 'chat', label: '频道私聊' },
  { key: 'lottery', label: '友情抽奖' },
] as const;

export function Wp14bSocialEventsPanel({ initialTab = 'events' }: Wp14bSocialEventsPanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [tab, setTab] = useState<Wp14bPanelTab>(initialTab);

  return (
    <div className="h-full min-h-0 w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(9,17,32,0.95)_55%,rgba(5,11,24,0.98))] backdrop-blur-md">
      <StageShell
        title="仙缘社交 · 活动中心"
        subtitle="好友送花 · 频道私聊 · 友情抽奖 · 长线活动"
        tabs={PANEL_TABS.map((entry) => ({ ...entry }))}
        activeTab={tab}
        onTabChange={(key) => setTab(key as Wp14bPanelTab)}
        onClose={() => closeModal()}
        resources={
          <span className="flex items-center gap-1 text-[12px] text-gold-100">
            <Heart size={14} aria-hidden="true" />
            仙缘聚会
          </span>
        }
        className="[&_button]:min-h-[44px]"
      >
        {tab === 'friends' ? <FriendsSection /> : null}
        {tab === 'chat' ? <ChatSection /> : null}
        {tab === 'lottery' ? <LotterySection /> : null}
        {tab === 'events' ? <EventsSection /> : null}
        {tab === 'festivals' ? <FestivalEventsPanel /> : null}
      </StageShell>
    </div>
  );
}
