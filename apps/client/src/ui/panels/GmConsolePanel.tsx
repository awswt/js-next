import { useEffect, useState } from 'react';
import { usePhase6Store } from '../../stores/phase6-store';
import { useUiStore } from '../../stores/ui-store';
import { P5Chip, P5Shell } from '../phase5/kit';
import { BackupTab } from './gm/BackupTab';
import { GmTab } from './gm/GmTab';
import type { Phase6Tab } from './gm/gm-utils';

export function GmConsolePanel() {
  const [tab, setTab] = useState<Phase6Tab>('gm');
  const onClose = useUiStore.getState().closeModal;
  const refreshGmStatus = usePhase6Store((state) => state.refreshGmStatus);
  const gmStatus = usePhase6Store((state) => state.gmStatus);
  const gmEnabled = usePhase6Store((state) => state.gmEnabled);

  useEffect(() => {
    void refreshGmStatus();
  }, [refreshGmStatus]);

  const headerRight =
    gmStatus === 'loading' || gmStatus === 'idle' ? (
      <P5Chip tone="muted">GM 检测中…</P5Chip>
    ) : gmStatus === 'error' ? (
      <P5Chip tone="warn">GM 状态未知</P5Chip>
    ) : gmEnabled ? (
      <P5Chip tone="ok">GM 已开启</P5Chip>
    ) : (
      <P5Chip tone="muted">GM 未开启</P5Chip>
    );

  return (
    <div data-testid="phase6-panel" className="h-full w-full">
      <P5Shell
        title="天机阁 · 调试与存档"
        subtitle="GM 指令与存档归档均由权威服务端校验、执行，并返回最新玩家进度"
        tabs={[
          { key: 'gm', label: 'GM 调试台' },
          { key: 'backup', label: '存档导出 / 导入' },
        ]}
        activeTab={tab}
        onTab={(key) => setTab(key as Phase6Tab)}
        onClose={onClose}
        headerRight={headerRight}
      >
        {tab === 'gm' ? <GmTab /> : <BackupTab />}
      </P5Shell>
    </div>
  );
}
