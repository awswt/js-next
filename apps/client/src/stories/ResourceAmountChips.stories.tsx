import preview from '../../.storybook/preview';
import { ResourceAmountChips } from '../ui/components/ResourceChips';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '基础组件/资源标签 ResourceAmountChips',
  component: ResourceAmountChips,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '可收取产出 / 资源汇总标签。按 `RESOURCE_KEYS` 顺序渲染所有大于 0 的项（铜钱、金币、灵气、粮草、友情点…），0 值自动隐藏；全部为空时回退到 `emptyText`。',
      },
    },
  },
  args: {
    amounts: { copper: 12800, gold: 36, spirit: 260, friendship: 120, stamina: 30 },
  },
  render: (args) => (
    <div className="flex h-screen min-h-[300px] w-full items-center justify-center p-6">
      <div className="game-panel w-full max-w-[540px] space-y-3 p-4">
        <p className="text-[11px] font-semibold tracking-wider text-gold-200/85">可收取产出</p>
        <ResourceAmountChips {...args} />
      </div>
    </div>
  ),
});

export const Default = meta.story({ name: '全部资源' });

export const SingleResource = meta.story({
  name: '单项资源',
  args: { amounts: { copper: 8800 } },
});

export const WithSuffix = meta.story({
  name: '带产出速率后缀',
  args: { amounts: { copper: 5200, spirit: 96, stamina: 12 }, suffix: '/时' },
});

export const Empty = meta.story({
  name: '空产出（默认空态文案）',
  args: { amounts: {} },
});

export const EmptyCustomText = meta.story({
  name: '空产出（自定义文案）',
  args: { amounts: { copper: 0, gold: 0 }, emptyText: '灵脉尚在孕育，稍后再来看看吧' },
});

export const ModalContext = meta.story({
  name: '弹窗内语境',
  render: (args) => (
    <ModalFrame maxWidthClass="max-w-[380px]">
      <div className="space-y-2 p-4">
        <p className="font-display text-sm font-bold text-gold-100">灵田 · 可收取产出</p>
        <ResourceAmountChips {...args} />
        <p className="text-[11px] text-mist-500">收取后将立即写入服务端权威快照。</p>
      </div>
    </ModalFrame>
  ),
});
