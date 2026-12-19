import { useState } from 'react';
import preview from '../../.storybook/preview';
import { LoadingOverlay } from '../ui/overlays/LoadingOverlay';

function LoadingToggle() {
  const [visible, setVisible] = useState(true);
  return (
    <div className="relative h-screen min-h-[420px] w-full">
      <LoadingOverlay visible={visible} label="正在唤醒灵脉与云海…" />
      <button
        type="button"
        onClick={() => setVisible((value) => !value)}
        className="absolute bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-lg border border-gold-300/40 bg-slate-900/80 px-3 py-1.5 text-xs font-semibold text-gold-100 hover:bg-slate-900"
      >
        {visible ? '模拟加载完成（隐藏遮罩）' : '重新显示加载遮罩'}
      </button>
    </div>
  );
}

const meta = preview.meta({
  title: '主城 HUD/加载遮罩 LoadingOverlay',
  component: LoadingOverlay,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '全屏加载遮罩（`fixed inset-0 z-50`）：云海渐变底 + 旋转灵环 + 「将」印徽记 + 标题「浮空仙城显化中」+ 自定义进度文案。由 `AnimatePresence` 控制显隐过渡。',
      },
      story: { inline: false, iframeHeight: '420px' },
    },
  },
  args: {
    visible: true,
    label: '正在唤醒灵脉与云海…',
  },
  argTypes: {
    visible: { control: 'boolean', description: '是否显示遮罩' },
    label: { control: 'text', description: '进度文案' },
  },
  render: (args) => (
    <div className="relative h-screen min-h-[420px] w-full">
      <LoadingOverlay {...args} />
    </div>
  ),
});

export const Default = meta.story({ name: '默认显化中' });

export const CustomLabel = meta.story({
  name: '自定义进度文案',
  args: { label: '正在校准星轨与灵脉节点（72%）…' },
});

export const Interactive = meta.story({
  name: '可交互显隐',
  render: () => <LoadingToggle />,
});
