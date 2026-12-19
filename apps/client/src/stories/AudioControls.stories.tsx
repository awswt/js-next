import preview from '../../.storybook/preview';
import { AudioControls } from '../ui/components/AudioControls';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '基础组件/音量控制 AudioControls',
  component: AudioControls,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '音频总控面板：静音开关 + 背景音乐 / 音效两条 0–100 滑杆。直接订阅全局 `audioManager`（`useSyncExternalStore`），故事中可真实拖动滑杆与切换静音，状态即时反映。',
      },
    },
  },
  args: {
    compact: false,
  },
  argTypes: {
    compact: { control: 'boolean', description: '紧凑模式：用于 HUD 右上角音画设置浮层' },
  },
  render: (args) => (
    <ModalFrame>
      <div className="p-3">
        <AudioControls {...args} />
      </div>
    </ModalFrame>
  ),
});

export const Default = meta.story({ name: '标准（弹窗内）' });

export const Compact = meta.story({
  name: '紧凑（HUD 浮层内）',
  args: { compact: true },
  render: (args) => (
    <div className="flex h-screen min-h-[300px] w-full items-center justify-center p-6">
      <div className="w-[248px] rounded-xl border border-gold-300/35 bg-[#0f1a30]/92 p-3 shadow-2xl">
        <AudioControls {...args} />
      </div>
    </div>
  ),
});
