import { fn } from 'storybook/test';
import preview from '../../.storybook/preview';
import { useSocialStore } from '../stores/social-store';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { midGamePlayerState } from './fixtures/player';
import { seedPlayer, seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

function seedWorldChat() {
  useSocialStore.setState({
    messages: [
      {
        id: 701,
        channel: 'world',
        senderPlayerId: 'p-qinglan',
        senderName: '青岚',
        content: '今晚一起挑战通天塔',
        createdAt: Date.UTC(2026, 11, 20, 9, 30),
      },
    ],
    loaded: true,
    loading: false,
    sending: false,
  });
}

const meta = preview.meta({
  title: '主城 HUD/非对称底部操作区 BottomNavBar',
  component: BottomNavBar,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Batch 1 非对称 HUD：左下为 44px 回正键与世界聊天摘要，右下为武将/布阵/神兵/聚贤四枚圆形快捷键与 64px 鎏金征战主键。底部中轴保持空白，收菜浮标只在 pendingTotal > 0 时出现在征战上方。',
      },
    },
  },
  args: {
    pendingTotal: 0,
    collecting: false,
    onCollect: fn(),
  },
  render: (args) => (
    <SkyStage>
      <div className="absolute inset-0 z-20 flex items-end p-2 sm:p-3">
        <BottomNavBar {...args} />
      </div>
    </SkyStage>
  ),
});

export const CapitalClear = meta.story({
  name: '主城 · 底部中轴留白',
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
    useSocialStore.setState({ messages: [], loaded: true, loading: false, sending: false });
  },
});

export const PendingCollect = meta.story({
  name: '有待领取产出 · 征战上方收菜浮标',
  args: { pendingTotal: 12800 },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
    seedWorldChat();
  },
});

export const PhoneLandscape = meta.story({
  name: '手机横屏 844×390',
  args: { pendingTotal: 8600 },
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi();
    seedWorldChat();
  },
});
