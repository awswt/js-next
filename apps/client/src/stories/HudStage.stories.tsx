import preview from '../../.storybook/preview';
import { usePlayerStore } from '../stores/player-store';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { NextUnlockCard } from '../ui/hud/NextUnlockCard';
import { QualityMenu } from '../ui/hud/QualityMenu';
import { TopResourceBar } from '../ui/hud/TopResourceBar';
import { ToastViewport } from '../ui/overlays/ToastViewport';
import { midGamePlayerState, newbiePlayerState } from './fixtures/player';
import { seedPlayer, seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

function HudStagePreview() {
  const snapshot = usePlayerStore((state) => state.snapshot);
  let pendingTotal = 0;
  for (const building of snapshot?.buildings ?? []) {
    if (building.isUpgrading) continue;
    for (const amount of Object.values(building.pendingProduction)) {
      if (Number.isFinite(amount) && amount > 0) pendingTotal += Math.floor(amount);
    }
  }

  return (
    <SkyStage>
      <div className="pointer-events-none absolute inset-0 z-20 hud-safe">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-ink-950/42 via-ink-950/12 to-transparent"
        />
        <div className="relative flex h-full w-full flex-col justify-between p-1.5 sm:p-2.5">
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <TopResourceBar />
            <QualityMenu />
          </div>

          <div className="flex min-h-0 flex-1 items-stretch justify-between pt-1 sm:pt-1.5">
            <NextUnlockCard className="self-start" />
            <div className="flex flex-col items-end justify-between gap-2 pb-2">
              <span aria-hidden="true" />
              <GameplayMenuDock className="my-auto" />
            </div>
          </div>

          <BottomNavBar pendingTotal={pendingTotal} collecting={false} className="pb-0.5" />
        </div>
      </div>
      <ToastViewport />
    </SkyStage>
  );
}

const meta = preview.meta({
  title: '主城 HUD/整栏合成预览 HudStage',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Batch 1 主城 HUD 合成预览：顶栏资源与音画设置、左侧解锁任务、右侧玩法抽屉入口，以及两端分布的底部操作区。中央与底部中轴不放置导航，完整保留给 3D 浮空岛。',
      },
    },
  },
  render: () => <HudStagePreview />,
});

export const CloudSeaDaily = meta.story({
  name: '云海日常 · 桌面 1440×900',
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi({
      quality: 'ultra',
      wsStatus: 'connected',
      modalStack: [],
      toasts: [
        {
          id: 'stage-toast-reward',
          tone: 'reward',
          title: '灵田可收取',
          message: '铜钱 +12800 · 灵气 +260',
        },
      ],
    });
  },
});

export const NewbieWelcome = meta.story({
  name: '新手初见 · 流畅画质',
  beforeEach: () => {
    seedPlayer(newbiePlayerState);
    seedUi({
      quality: 'balanced',
      wsStatus: 'connected',
      modalStack: [],
      toasts: [
        {
          id: 'stage-toast-welcome',
          tone: 'success',
          title: '初入仙城',
          message: '完成新手引导即可领取开服礼包',
        },
      ],
    });
  },
});

export const Reconnecting = meta.story({
  name: '灵脉重连中 · 省电画质 + 错误提示',
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi({
      quality: 'saver',
      wsStatus: 'reconnecting',
      modalStack: [],
      toasts: [
        {
          id: 'stage-toast-reconnect',
          tone: 'error',
          title: '灵脉连接中断',
          message: '正在尝试重新连接服务器…',
        },
      ],
    });
  },
});

export const PhoneLandscape = meta.story({
  name: '手机横屏 844×390',
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi({
      quality: 'balanced',
      wsStatus: 'connected',
      modalStack: [],
      gameplayMenuOpen: false,
      toasts: [
        {
          id: 'stage-toast-mobile',
          tone: 'success',
          title: '收取成功',
          message: '灵田产出已入库',
        },
      ],
    });
  },
});

export const GameplayDrawerExpanded = meta.story({
  name: '右侧玩法抽屉展开',
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi({
      quality: 'balanced',
      wsStatus: 'connected',
      modalStack: [],
      gameplayMenuOpen: true,
    });
  },
});
