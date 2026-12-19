import { BattleReportSchema, type BattleReport } from '@js/shared';
import { userEvent, within } from 'storybook/test';
import preview from '../../.storybook/preview';
import { BattleReportView } from '../ui/phase5/BattleReportView';
import { defeatReport, victoryReport } from './fixtures/battle';

const emptyReport: BattleReport = BattleReportSchema.parse({
  ...victoryReport,
  rounds: [],
  summary: { ...victoryReport.summary, roundsPlayed: 0 },
});

const meta = preview.meta({
  title: '战斗/战报回放 BattleReportView',
  component: BattleReportView,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          '确定性战报逐手回放器：展示胜负、总回合、双方总伤害与随机种子；可上一手 / 下一手逐帧查看，或 650ms 自动回放。每一手展示出手者、技能类型（普攻 / 绝技 / 眩晕跳过 / 持续伤害结算）、出手后 HP 与怒气，以及逐条事件（伤害、暴击、格挡、闪避、治疗、Buff 等）。',
      },
    },
  },
  args: {
    report: victoryReport,
    defaultPlayerWon: true,
  },
  argTypes: {
    report: { control: 'object', description: '通过 BattleReportSchema 校验的权威战报' },
    defaultPlayerWon: { control: 'boolean', description: '玩家视角胜负（决定标题徽标）' },
  },
  render: (args) => (
    <div className="flex h-screen min-h-[560px] w-full items-start justify-center overflow-auto p-4 sm:p-6">
      <div className="w-full max-w-[880px] rounded-2xl border border-gold-300/25 bg-[#0a1322] p-4 shadow-2xl">
        <BattleReportView {...args} />
      </div>
    </div>
  ),
});

export const Victory = meta.story({ name: '胜利战报 · 初始第一手' });

export const UltimateSkill = meta.story({
  name: '推进到第二回合 · 云策绝技「天命·九霄雷引」',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const nextButton = canvas.getByRole('button', { name: /下一手/ });
    for (let step = 0; step < 4; step += 1) {
      await userEvent.click(nextButton);
    }
  },
});

export const Defeat = meta.story({
  name: '败北战报（惜败徽标）',
  args: { report: defeatReport, defaultPlayerWon: false },
});

export const EmptyActions = meta.story({
  name: '边界：无出手记录',
  args: { report: emptyReport },
});
