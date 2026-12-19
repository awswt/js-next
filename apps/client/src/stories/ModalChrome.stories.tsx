import { ScrollText, Settings2, Sparkles } from 'lucide-react';
import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import { ModalCloseButton, ModalHeader } from '../ui/components/ModalChrome';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '基础组件/弹窗骨架 ModalChrome',
  component: ModalHeader,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '所有弹窗共用的鎏金标题栏与关闭按钮。`ModalHeader` 支持 eyebrow 眉题、图标徽章、右侧 badge 与副标题；`ModalCloseButton` 可单独用于自定义头部。',
      },
    },
  },
  args: {
    title: '音画设置',
    subtitle: '即时生效并自动保存',
    eyebrow: '云海设置',
    onClose: fn(),
  },
  render: (args) => (
    <ModalFrame>
      <ModalHeader {...args} />
      <div className="space-y-2 p-4 text-sm text-mist-300">
        <p>弹窗正文内容区域。标题栏自带底部鎏金分隔线与右上角关闭按钮。</p>
        <p className="text-xs text-mist-500">在右侧 Controls 面板可实时改写 title / subtitle / eyebrow。</p>
      </div>
    </ModalFrame>
  ),
});

export const Default = meta.story({ name: '默认（眉题 + 标题 + 副标题）' });

export const WithIcon = meta.story({
  name: '带图标徽章',
  args: {
    title: '仙城奇遇',
    eyebrow: '主城事件',
    subtitle: '云海之上忽现灵光，似有仙缘降临',
    icon: <Sparkles size={16} />,
  },
});

export const WithBadge = meta.story({
  name: '带右侧状态徽章',
  args: {
    title: '征战天下',
    eyebrow: '主线关卡',
    subtitle: '第一章 · 云海初醒',
    icon: <ScrollText size={16} />,
    badge: (
      <span className="rounded-full border border-gold-300/40 bg-gold-400/15 px-2 py-0.5 text-[10px] font-bold text-gold-200">
        3 星通关
      </span>
    ),
  },
});

export const Minimal = meta.story({
  name: '极简（仅标题）',
  args: {
    title: '玩法预告',
    eyebrow: undefined,
    subtitle: undefined,
  },
});

export const CloseButtonOnly = meta.story({
  name: '独立关闭按钮',
  render: () => (
    <ModalFrame>
      <div className="flex items-center justify-between p-4">
        <span className="font-display text-base font-bold text-gold-100">自定义头部</span>
        <ModalCloseButton onClick={fn()} />
      </div>
      <div className="p-4 pt-0 text-sm text-mist-300">
        <code className="text-gold-200">ModalCloseButton</code> 可单独嵌入任意自定义标题栏。
      </div>
    </ModalFrame>
  ),
});
