import preview from '../../.storybook/preview';
import { RewardChips } from '../ui/components/RewardChips';
import { defeatRewards, victoryRewards } from './fixtures/battle';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '基础组件/奖励标签 RewardChips',
  component: RewardChips,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '战利品 / 签到 / 任务奖励的鎏金标签组。每枚标签带 Gift 图标与 `formatReward` 中文文案（道具显示「道具 ×N」），整体附带无障碍 `aria-label="奖励：…"`。',
      },
    },
  },
  args: {
    rewards: victoryRewards,
  },
  render: (args) => (
    <div className="flex h-screen min-h-[300px] w-full items-center justify-center p-6">
      <div className="game-panel w-full max-w-[560px] space-y-3 p-4">
        <p className="text-[11px] font-semibold tracking-wider text-gold-200/85">本次战利品</p>
        <RewardChips {...args} />
      </div>
    </div>
  ),
});

export const Default = meta.story({ name: '多种奖励（铜钱 / 经验 / 灵气 / 道具）' });

export const CopperOnly = meta.story({
  name: '仅铜钱',
  args: { rewards: [{ type: 'COPPER', amount: 600 }] },
});

export const DefeatRewards = meta.story({
  name: '败北安慰奖励',
  args: { rewards: defeatRewards },
});

export const Empty = meta.story({
  name: '空奖励（默认空态文案）',
  args: { rewards: [] },
});

export const EmptyCustomText = meta.story({
  name: '空奖励（自定义文案）',
  args: { rewards: [], emptyText: '今日已领取签到奖励，明日再来' },
});

export const InModal = meta.story({
  name: '弹窗内语境',
  render: (args) => (
    <ModalFrame maxWidthClass="max-w-[400px]">
      <div className="space-y-2 p-4">
        <p className="font-display text-sm font-bold text-gold-100">每日签到 · 第 12 天</p>
        <RewardChips {...args} />
      </div>
    </ModalFrame>
  ),
});
