import { useState } from 'react';
import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import { QualityOptionList } from '../ui/components/QualityOptionList';
import { ModalFrame } from './helpers/StoryFrames';

type DemoQuality = 'ultra' | 'balanced' | 'saver';

function InteractiveQualityList() {
  const [quality, setQuality] = useState<DemoQuality>('balanced');
  return (
    <ModalFrame>
      <div className="space-y-2 p-3">
        <p className="text-[11px] text-mist-500">
          点击档位可实时切换（当前：<span className="font-bold text-gold-200">{quality}</span>）
        </p>
        <QualityOptionList quality={quality} onSelect={setQuality} />
      </div>
    </ModalFrame>
  );
}

const meta = preview.meta({
  title: '基础组件/画质档位 QualityOptionList',
  component: QualityOptionList,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '三档画质选择列表：极致（Sparkles）/ 流畅（Zap）/ 省电（Leaf）。当前档位高亮并显示「当前」徽标；`onSelect` 回调由父级决定是否落库或关闭弹窗。',
      },
    },
  },
  args: {
    quality: 'ultra',
    onSelect: fn(),
  },
  argTypes: {
    quality: {
      control: 'inline-radio',
      options: ['ultra', 'balanced', 'saver'],
      description: '当前生效的画质档位',
    },
    onSelect: { description: '选择某档位时触发' },
  },
  render: (args) => (
    <ModalFrame>
      <div className="p-3">
        <QualityOptionList {...args} />
      </div>
    </ModalFrame>
  ),
});

export const Ultra = meta.story({ name: '当前：极致' });
export const Balanced = meta.story({ name: '当前：流畅', args: { quality: 'balanced' } });
export const Saver = meta.story({ name: '当前：省电', args: { quality: 'saver' } });

export const Interactive = meta.story({
  name: '可交互切换',
  render: () => <InteractiveQualityList />,
});
