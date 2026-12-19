import preview from '../../.storybook/preview';
import { TopResourceBar } from '../ui/hud/TopResourceBar';
import { emptyWalletPlayerState, makePlayerState, midGamePlayerState, newbiePlayerState } from './fixtures/player';
import { seedPlayer, seedUi } from './helpers/seed';
import { SkyStage } from './helpers/StoryFrames';

const meta = preview.meta({
  title: '主城 HUD/顶栏 TopResourceBar',
  component: TopResourceBar,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '主城顶部通栏：左侧主公头像（`hero_main` 云策）+ 等级徽标 + 昵称 + 战力；右侧按 `RESOURCE_KEYS` 顺序排列的资源概览。完全由 `player-store` / `auth-store` 驱动——故事通过 `seedPlayer()` 注入快照，不发任何网络请求。',
      },
    },
  },
  render: (args) => (
    <SkyStage>
      <div className="absolute inset-0 z-20 flex items-start p-1.5 sm:p-2.5">
        <div className="flex w-full min-w-0 items-center gap-1 sm:gap-1.5">
          <TopResourceBar {...args} />
        </div>
      </div>
    </SkyStage>
  ),
});

export const MidGame = meta.story({
  name: '中期主公 · 资源充裕',
  beforeEach: () => {
    seedPlayer(midGamePlayerState);
    seedUi({ wsStatus: 'connected' });
  },
});

export const Newbie = meta.story({
  name: '新手指引期 · 尚未签到',
  beforeEach: () => {
    seedPlayer(newbiePlayerState);
  },
});

export const EmptyWallet = meta.story({
  name: '资源见底 · 0 值占位',
  beforeEach: () => {
    seedPlayer(emptyWalletPlayerState);
  },
});

export const LoggedOut = meta.story({
  name: '未登录 · 点击登录',
  beforeEach: () => {
    seedPlayer(null, { authenticated: false });
  },
});

export const Syncing = meta.story({
  name: '已登录 · 快照同步中',
  beforeEach: () => {
    seedPlayer(null, { authenticated: true, status: 'loading' });
  },
});

export const LongNameHugeNumbers = meta.story({
  name: '压力测试 · 超长昵称与九位数资源',
  beforeEach: () => {
    seedPlayer(
      makePlayerState({
        name: '云海之巅·九霄仙宫首席大弟子',
        level: 99,
        vipLevel: 15,
        combatPower: 987654321,
        copper: 999999999,
        gold: 99999999,
        spirit: 88888888,
        stamina: 9999,
        maxStamina: 9999,
        friendship: 12345678,
      }),
    );
  },
});
