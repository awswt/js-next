import preview from '../../.storybook/preview';
import { ToastViewport } from '../ui/overlays/ToastViewport';
import { seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '主城 HUD/全局提示 ToastViewport',
  component: ToastViewport,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '全局 Toast 视口：固定于顶部安全区下方，最多同时展示最近 3 条，按 tone（success / reward / info / error）切换图标与描边色；点击任意一条调用 `dismissToast(id)`。',
      },
      story: { inline: false, iframeHeight: '420px' },
    },
  },
  beforeEach: () => seedUi(),
  render: () => (
    <SkyStage>
      <ToastViewport />
    </SkyStage>
  ),
});

export const Mixed = meta.story({
  name: '成功 + 奖励 + 信息',
  beforeEach: () =>
    seedUi({
      toasts: [
        { id: 'toast-checkin', tone: 'success', title: '签到成功', message: '第 12 天 · 获得铜钱 ×8800、灵气 ×60' },
        { id: 'toast-loot', tone: 'reward', title: '战利品已入囊', message: '铜钱 +8800 · 主公经验 +1200' },
        { id: 'toast-quality', tone: 'info', title: '画质已切换：流畅' },
      ],
    }),
});

export const ErrorToast = meta.story({
  name: '错误提示',
  beforeEach: () =>
    seedUi({
      toasts: [
        { id: 'toast-error', tone: 'error', title: '灵脉连接中断', message: '正在尝试重新连接服务器…' },
      ],
    }),
});

export const OverflowKeepsLatestThree = meta.story({
  name: '溢出裁剪 · 仅保留最近 3 条',
  beforeEach: () =>
    seedUi({
      toasts: [
        { id: 'toast-1', tone: 'info', title: '第 1 条（应被裁剪）', message: '这条不会被渲染' },
        { id: 'toast-2', tone: 'success', title: '收取成功', message: '灵田产出已入库' },
        { id: 'toast-3', tone: 'reward', title: '奇遇完成', message: '友情点 +20' },
        { id: 'toast-4', tone: 'info', title: '画质已切换：极致' },
      ],
    }),
});
