import { useEffect, useState } from 'react';
import type { Wp15SocialTab } from '@js/shared';
import { useUiStore } from '../../../stores/ui-store';
import { StageShell, type StageTab } from '../../kit';
import { DuelTab } from './DuelTab';
import { PowerTab } from './PowerTab';
import { PresetTab } from './PresetTab';
import { ReportsTab } from './ReportsTab';
import { SettingsTab } from './SettingsTab';
import { StatuesTab } from './StatuesTab';

const TABS: readonly StageTab[] = [
  { key: 'duel', label: '好友切磋' },
  { key: 'preset', label: '预设对决' },
  { key: 'statues', label: '英雄雕像' },
  { key: 'power', label: '战力对比' },
  { key: 'reports', label: '战报收藏' },
  { key: 'settings', label: '权限/头像' },
];

export interface Wp15ParityPanelProps {
  initialTab?: Wp15SocialTab;
}

/**
 * Phase 9.5 WP15 统一玩法面板：
 * 从仙缘礼册（社交）、神将榜（竞技）、武将殿（角色）、主公府邸（设置）均可直达对应页签。
 */
export function Wp15ParityPanel({ initialTab = 'duel' }: Wp15ParityPanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const [tab, setTab] = useState<Wp15SocialTab>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  return (
    <div
      data-testid="wp15-social-panel"
      className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.92)_48%,rgba(5,11,24,0.98))] backdrop-blur-md"
    >
      <StageShell
        title="多元社交"
        subtitle="好友切磋 · 预设对决 · 英雄雕像 · 战力对比 · 战报分享 · 权限头像"
        tabs={TABS}
        activeTab={tab}
        onTabChange={(key) => setTab(key as Wp15SocialTab)}
        onClose={() => closeModal()}
        contentClassName="min-h-0"
      >
        {tab === 'duel' ? <DuelTab /> : null}
        {tab === 'preset' ? <PresetTab /> : null}
        {tab === 'statues' ? <StatuesTab /> : null}
        {tab === 'power' ? <PowerTab /> : null}
        {tab === 'reports' ? <ReportsTab /> : null}
        {tab === 'settings' ? <SettingsTab /> : null}
      </StageShell>
    </div>
  );
}
