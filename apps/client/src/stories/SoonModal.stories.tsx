import preview from '../../.storybook/preview';
import { SoonModal } from '../ui/panels/SoonModal';
import { seedUi } from './helpers/seed';
import { ModalFrame } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '弹窗与面板/敬请期待 SoonModal',
  component: SoonModal,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '未开放玩法的占位弹窗：沙漏图标 + 固定副标题「云海之上，还有更多篇章等待开启。」+ 自定义详情 + 「知道了」按钮（调用 `closeModal()`）。',
      },
    },
  },
  args: {
    title: '洞天福地',
    detail: '洞天福地将在「云海远征」版本开放：届时可派遣闲置武将采集灵药、布置聚灵阵，并与好友互访仙府。',
  },
  argTypes: {
    title: { control: 'text', description: '玩法名称' },
    detail: { control: 'text', description: '补充说明；留空则使用默认占位文案' },
  },
  beforeEach: () => seedUi({ modalStack: [{ id: 'story-soon', type: 'soon', title: '洞天福地' }] }),
  render: (args) => (
    <ModalFrame>
      <SoonModal {...args} />
    </ModalFrame>
  ),
});

export const Default = meta.story({ name: '带详细预告' });

export const FallbackDetail = meta.story({
  name: '无详情 · 默认占位文案',
  args: { title: '仙盟争霸', detail: undefined },
});

export const ShortTitle = meta.story({
  name: '短标题 · 社交',
  args: { title: '社交', detail: '好友切磋与仙盟系统正在闭关打磨中。' },
});
