import { fn, userEvent, within } from 'storybook/test';
import preview from '../../.storybook/preview';
import type { BattleSession } from '../stores/campaign-store';
import { BattleResultModal } from '../ui/overlays/BattleResultModal';
import { DEMO_UNITS, defeatReport, defeatRewards, victoryReport, victoryRewards } from './fixtures/battle';
import { SkyStage } from './helpers/StoryFrames';

const templateByUnitId: Record<string, string> = {
  [DEMO_UNITS.yunce]: 'hero_main',
  [DEMO_UNITS.guanyu]: 'hero_guanyu',
};

const victorySession: BattleSession = {
  source: 'campaign',
  stageId: 'stage_1_5',
  stageName: '第 5 关 · 黑风寨',
  chapterName: '第一章 · 云海初醒',
  difficulty: 'BOSS',
  nextStageId: 'stage_2_1',
  report: victoryReport,
  replayId: 'rp_20261219_8f3a9c21',
  rewards: victoryRewards,
  won: true,
  stars: 3,
  templateByUnitId,
};

const defeatSession: BattleSession = {
  source: 'campaign',
  stageId: 'stage_1_5',
  stageName: '第 5 关 · 黑风寨',
  chapterName: '第一章 · 云海初醒',
  difficulty: 'BOSS',
  nextStageId: null,
  report: defeatReport,
  replayId: 'rp_20261220_5c7e1b04',
  rewards: defeatRewards,
  won: false,
  stars: 0,
  templateByUnitId,
};

const meta = preview.meta({
  title: '战斗/战斗结算弹窗 BattleResultModal',
  component: BattleResultModal,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '移动端悬浮战斗结算卡（非全屏）：左侧 MVP 武将立绘与核心数据，右侧胜负、星级与战利品；可切换完整双方战斗统计面板。故事注入完整 `BattleSession`（通过 `BattleReportSchema` 校验的战报），按钮回调使用 `fn()` spy 记录。',
      },
    },
  },
  args: {
    session: victorySession,
    busy: false,
    onReplay: fn(),
    onRetry: fn(),
    onNext: fn(),
    onReturnCapital: fn(),
    onReturnCampaign: fn(),
  },
  argTypes: {
    session: { control: 'object', description: '战斗结算会话（campaign / beast）' },
    busy: { control: 'boolean', description: '请求进行中：禁用所有操作按钮' },
    onReplay: { description: '回放本场战报' },
    onRetry: { description: '再战一次' },
    onNext: { description: '继续下一关（仅主线胜利且存在下一关时可用）' },
    onReturnCapital: { description: '返回仙城' },
    onReturnCampaign: { description: '返回征战关卡列表' },
  },
  render: (args) => (
    <div className="relative h-screen min-h-[600px] w-full">
      <SkyStage>
        <BattleResultModal {...args} />
      </SkyStage>
    </div>
  ),
});

export const CampaignVictory = meta.story({ name: '主线通关 · 三星大捷（可下一关）' });

export const CampaignVictoryBusy = meta.story({
  name: '主线通关 · 结算请求中（busy）',
  args: { busy: true },
});

export const EliteTwoStars = meta.story({
  name: '精英关 · 二星险胜',
  args: {
    session: {
      ...victorySession,
      stageId: 'stage_2_3',
      stageName: '第 3 关 · 雷泽妖将',
      chapterName: '第二章 · 雷泽风云',
      difficulty: 'ELITE',
      nextStageId: 'stage_2_4',
      stars: 2,
    },
  },
});

export const LastStageNoNext = meta.story({
  name: '章节末关 · 无下一关',
  args: {
    session: { ...victorySession, stageName: '第 10 关 · 云海之巅', nextStageId: null },
  },
});

export const BeastHuntVictory = meta.story({
  name: '妖兽讨伐胜利（source = beast）',
  args: {
    session: {
      ...victorySession,
      source: 'beast',
      stageId: 'beast_heifeng',
      stageName: '讨伐 · 黑风寨主',
      chapterName: '主城妖兽',
      difficulty: 'NORMAL',
      nextStageId: null,
      stars: 1,
      replayId: null,
    },
  },
});

export const Defeat = meta.story({
  name: '惜败而归 · 零星期望',
  args: { session: defeatSession },
});

export const StatsExpanded = meta.story({
  name: '展开完整战斗统计（play 自动点击）',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('battle-stats-toggle-btn'));
  },
});

export const PhoneLandscape = meta.story({
  name: '手机横屏 844×390',
  globals: { viewport: { value: 'gamePhoneLandscape', isRotated: false } },
});
