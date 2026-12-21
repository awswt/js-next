import { useState } from 'react';
import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import {
  FloatingDrawer,
  ItemSlot,
  SealButton,
  StageShell,
  StatLine,
  ToggleSwitch,
} from '../ui/kit';

const TABS = [
  { key: 'overview', label: '总览' },
  { key: 'skills', label: '绝技', badge: 2 },
  { key: 'story', label: '传记' },
] as const;

function KitDemo() {
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [locked, setLocked] = useState(true);

  return (
    <div className="h-screen w-screen bg-[radial-gradient(circle_at_50%_25%,#3b78ae_0%,#172b4b_48%,#0a1223_100%)]">
      <StageShell
        title="武将殿"
        subtitle="轻透舞台底座 · Batch 0"
        tabs={TABS}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onClose={() => undefined}
        resources={<span className="text-sm tabular-nums text-gold-100">灵玉 2,480</span>}
      >
        <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_340px] gap-6 p-4 sm:p-6">
          <div className="flex min-h-0 items-center justify-center rounded-2xl bg-[radial-gradient(circle_at_50%_35%,rgba(147,235,213,0.14),transparent_58%)] text-center">
            <div>
              <p className="font-display text-xl text-gold-100">3D 舞台保留区</p>
              <p className="mt-2 text-xs text-mist-300">无外框、无卡片套娃，内容由场景占满</p>
            </div>
          </div>

          <div className="min-h-0 overflow-y-auto thin-scroll">
            <div className="mb-4 flex items-center gap-3">
              <ItemSlot
                label="青龙偃月刀"
                quality="GOLD"
                enhancement={12}
                selected
                fallback={<span className="font-display text-lg text-gold-100">刀</span>}
              />
              <ItemSlot
                label="灵玉"
                quality="PURPLE"
                quantity={18}
                fallback={<span className="font-display text-lg text-violet-100">玉</span>}
              />
            </div>

            <StatLine label="生命" value="18,420" delta={{ direction: 'increase', value: '860' }} />
            <StatLine label="攻击" value="4,206" delta={{ direction: 'decrease', value: '35' }} />
            <StatLine label="暴击" value="32.5%" />

            <div className="mt-4">
              <ToggleSwitch
                checked={locked}
                onCheckedChange={setLocked}
                label="锁定首条词条"
                description="洗练时保留该属性"
              />
            </div>

            <SealButton className="mt-4 w-full" onClick={() => setDrawerOpen(true)}>
              打开战前简报
            </SealButton>
          </div>
        </div>
      </StageShell>

      <FloatingDrawer
        open={drawerOpen}
        side="right"
        title="战前简报"
        onClose={() => setDrawerOpen(false)}
        footer={
          <div className="flex items-center gap-3">
            <SealButton variant="secondary" className="flex-1" onClick={() => setDrawerOpen(false)}>
              布阵
            </SealButton>
            <SealButton className="flex-1" onClick={() => setDrawerOpen(false)}>
              出征
            </SealButton>
          </div>
        }
      >
        <StatLine label="推荐战力" value="12,800" />
        <StatLine label="当前战力" value="14,260" delta={{ direction: 'increase', value: '1,460' }} />
        <p className="mt-4 text-sm leading-6 text-mist-300">
          抽屉支持遮罩关闭、Esc、焦点圈定与关闭后焦点归还。
        </p>
      </FloatingDrawer>
    </div>
  );
}

const meta = preview.meta({
  title: '基础组件/Phase8 轻透 UI 底座',
  component: StageShell,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Batch 0 统一底座：StageShell、FloatingDrawer、StatLine、SealButton、ItemSlot、ToggleSwitch。用于核对 1280×720 / 844×390 下的安全区、触控热区、键盘焦点与减少动态效果。',
      },
    },
  },
  args: {
    title: '武将殿',
    children: null,
    onClose: fn(),
  },
});

export const Interactive = meta.story({
  name: '交互总览',
  render: () => <KitDemo />,
});
