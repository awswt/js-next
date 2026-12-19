import { userEvent, within } from 'storybook/test';
import preview from '../../.storybook/preview';
import { QualityMenu } from '../ui/hud/QualityMenu';
import { seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '主城 HUD/音画设置浮层 QualityMenu',
  component: QualityMenu,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'HUD 右上角的静音开关 + 音画设置入口。点击齿轮展开浮层：当前画质、实时连接状态（`wsStatus`）、音量滑杆与三档画质切换；支持点击外部或按 Esc 关闭。故事中「展开音画设置浮层」通过 play 函数真实点击验证。',
      },
    },
  },
  render: (args) => (
    <SkyStage>
      <div className="absolute inset-0 z-30 flex items-start justify-end p-1.5 sm:p-2.5">
        <QualityMenu {...args} />
      </div>
    </SkyStage>
  ),
});

export const ConnectedUltra = meta.story({
  name: '已连接 · 极致画质',
  beforeEach: () => seedUi({ quality: 'ultra', wsStatus: 'connected' }),
});

export const ReconnectingBalanced = meta.story({
  name: '重连中 · 流畅画质',
  beforeEach: () => seedUi({ quality: 'balanced', wsStatus: 'reconnecting' }),
});

export const DisconnectedSaver = meta.story({
  name: '已断开 · 省电画质',
  beforeEach: () => seedUi({ quality: 'saver', wsStatus: 'disconnected' }),
});

export const PanelOpen = meta.story({
  name: '展开音画设置浮层（play 自动点击）',
  beforeEach: () => seedUi({ quality: 'ultra', wsStatus: 'connected' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: /音画设置/ }));
  },
});
