/**
 * 阶段 7 · T7-A2 41 木人机关客户端测试（仓库无 jsdom：SSR 渲染纯展示组件 + 控制器驱动交互）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §8 前端、§9 #13~#16
 * ref: data/tables/seed/wave7-wood-war.json settings.pass_waves=5、fast_challenge_vip=3、refresh_time=20:00
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  BattleReport,
  WoodWarChallengeResponse,
  WoodWarClaimResponse,
  WoodWarFastCompleteResponse,
  WoodWarInfoResponse,
  WoodWarRankingResponse,
  WoodWarStatus,
} from '@js/shared';

vi.mock('../net/wood-war-api', () => ({
  woodWarApi: {
    info: vi.fn(),
    challenge: vi.fn(),
    claim: vi.fn(),
    fastComplete: vi.fn(),
    ranking: vi.fn(),
    lastReplay: vi.fn(),
  },
}));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({
  openReportReplay: vi.fn(),
}));
vi.mock('../stores/ui-store', () => ({
  useUiStore: { getState: () => ({ pushToast: vi.fn(), modalStack: [] }) },
}));
vi.mock('../stores/player-store', () => ({
  usePlayerStore: Object.assign(
    (selector: (state: { snapshot: { player: { vipLevel: number } } }) => unknown) =>
      selector({ snapshot: { player: { vipLevel: 0 } } }),
    {
      getState: () => ({
        snapshot: { player: { vipLevel: 0 } },
        fetchState: vi.fn(async () => true),
      }),
    },
  ),
}));
vi.mock('../stores/spectate-store', () => ({
  useSpectateStore: { getState: () => ({ session: null }) },
}));

import { woodWarApi } from '../net/wood-war-api';
import { openReportReplay } from '../ui/panels/wp15/Wp15Shared';
import {
  WoodWarPanelView,
  createWoodWarController,
  type WoodWarController,
  type WoodWarUiSnapshot,
} from '../ui/wave7/WoodWarPanel';
import { Wave7aDockButtons } from '../ui/wave7/Wave7aDockButtons';
import { useWave7aUiStore } from '../ui/wave7/wave7a-ui-store';

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0);

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}

function makeStatus(over: Partial<WoodWarStatus['player']> = {}, rank = 0): WoodWarStatus {
  return {
    rank,
    player: {
      rank,
      challengeLevel: 0,
      waveCount: 0,
      enemyCount: 0,
      totalDamage: 0,
      nextChallengeLevel: 30,
      level: 30,
      name: '测试主公',
      bonuses: [],
      canTake: false,
      fastChallengeLeftTimes: 1,
      sid: 'player-a',
      ...over,
    },
  };
}

function makeInfo(over: Partial<WoodWarInfoResponse> = {}): WoodWarInfoResponse {
  return {
    status: makeStatus(),
    finishTimestamp: T0 + 3_600_000,
    now: T0,
    serverDayKey: '2026-12-29',
    topRankings: [],
    fastVipRequired: 3,
    fastTimesPerDay: 1,
    maxTurn: 10,
    helpText: '木人机关玩法：战斗持续10回合，连续不断上场的木人。\n连续击败5波木人可提升挑战层数。\n每天20:00结算排名奖励。',
    lastSettledRankReward: null,
    lastReplaySummary: null,
    rankRewardTiers: [{ from: 1, to: 1, exp: 300000, reputation: 1000 }],
    tierExpBase: 8000,
    waveMilestones: [
      { waves: 1, exp: 10000 },
      { waves: 5, exp: 80000 },
    ],
    passWavesRequired: 5,
    maxLayer: 32,
    // ref: data/tables/seed/wave7-wood-war.json settings.start_level=30 / level_increase=5
    startLevel: 30,
    levelIncrease: 5,
    ...over,
  };
}

function makeRanking(over: Partial<WoodWarRankingResponse> = {}): WoodWarRankingResponse {
  return {
    dayKey: '2026-12-29',
    finishTimestamp: T0 + 3_600_000,
    myRank: 0,
    myEntry: null,
    list: [],
    ...over,
  };
}

const REPORT_1 = { reportId: 'report-1', rounds: 4 } as unknown as BattleReport;
const REPORT_2 = { reportId: 'report-2', rounds: 6 } as unknown as BattleReport;

function renderPanel(ctrl: WoodWarController, vipLevel = 0, nowMs = T0): string {
  const snap: WoodWarUiSnapshot = ctrl.snapshot();
  const noop = () => undefined;
  return render(
    <WoodWarPanelView
      info={snap.info}
      ranking={snap.ranking}
      loading={snap.loading}
      busy={snap.busy}
      error={snap.error}
      overlay={snap.overlay}
      replayChain={snap.replayChain}
      vipLevel={vipLevel}
      nowMs={nowMs}
      onClose={noop}
      onChallenge={noop}
      onClaim={noop}
      onFast={noop}
      onHelp={noop}
      onLastReplay={noop}
      onCloseOverlay={noop}
      onResultReplay={noop}
      onNextReplay={noop}
      onCloseReplayChain={noop}
      onToggleAuto={noop}
    />,
  );
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, ' ');
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(woodWarApi.ranking).mockResolvedValue(makeRanking());
});

describe('T7-A2 41 木人机关客户端 UI', () => {
  it('#13 渲染 init 状态：标题/目标层/挑战按钮/无领奖按钮 + 帮助浮层原文 + 菜单入口可达', async () => {
    // ref: T7-A2 §9 #13、§8-2 顶部信息「第 X 层（N 级）」与三态 init
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo());
    const pushToast = vi.fn();
    const refreshPlayer = vi.fn();
    const ctrl = createWoodWarController({ pushToast, refreshPlayer });
    await ctrl.open();

    const html = renderPanel(ctrl);
    expect(html).toContain('木人机关');
    expect(html).toContain('第1层(30级)');
    expect(html).toContain('data-state="init"');
    expect(html).toContain('今日尚未参与挑战，立即出战开启连斩排名！');
    expect(html).toContain('data-testid="wood-war-btn-challenge"');
    expect(html).not.toContain('data-testid="wood-war-btn-claim"');
    expect(html).toContain('距 20:00 结算 01:00:00');
    // VIP0 不显示快速挑战按钮，展示解锁提示
    expect(html).not.toContain('data-testid="wood-war-btn-fast"');
    expect(html).toContain('VIP3 解锁快速挑战');

    // 点击「玩法说明」→ 弹出含原版 20544 关键规则的帮助浮层
    await ctrl.help();
    const helpHtml = renderPanel(ctrl);
    expect(helpHtml).toContain('data-testid="wood-war-help"');
    expect(helpHtml).toContain('战斗持续10回合');
    expect(helpHtml).toContain('每天20:00');
    expect(helpHtml).toContain('累计击败 5 波敌人');

    // 真实入口：菜单兜底按钮存在且点击可打开共享浮层状态
    const dockHtml = render(<Wave7aDockButtons />);
    expect(dockHtml).toContain('data-testid="wave7-dock-wood-war"');
    expect(dockHtml).toContain('木人机关');
    expect(useWave7aUiStore.getState().woodWarOpen).toBe(false);
    useWave7aUiStore.getState().openWoodWar();
    expect(useWave7aUiStore.getState().woodWarOpen).toBe(true);
    useWave7aUiStore.getState().closeWoodWar();
    expect(pushToast).not.toHaveBeenCalled();
  });

  it('#14 渲染 ok 状态（canTake=true）：领奖按钮与奖励预览；领奖调用一次并展示获得经验提示', async () => {
    // ref: T7-A2 §9 #14；§8-2 ok 态可领取奖励明细与总奖励
    const bonuses = [
      { treasureType: 0, param0: 1, param1: 8000, name: '第1层 8,000经验值' },
      { treasureType: 0, param0: 1, param1: 10000, name: '1波敌人 10,000经验值' },
    ];
    const okStatus = makeStatus(
      {
        rank: 1,
        challengeLevel: 30,
        waveCount: 3,
        enemyCount: 12,
        totalDamage: 123456,
        bonuses,
        canTake: true,
      },
      1,
    );
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo({ status: okStatus }));
    const claimResult: WoodWarClaimResponse = {
      claimed: true,
      expGranted: 18000,
      bonuses: [
        { type: 'TIER', amount: 8000, label: '第1层 8,000经验值' },
        { type: 'WAVE', amount: 10000, label: '1波敌人 10,000经验值' },
      ],
      rewardStatus: makeStatus(
        {
          rank: 1,
          challengeLevel: 30,
          waveCount: 3,
          enemyCount: 12,
          totalDamage: 123456,
          bonuses: [],
          canTake: false,
        },
        1,
      ),
    };
    vi.mocked(woodWarApi.claim).mockResolvedValue(claimResult);
    const pushToast = vi.fn();
    const refreshPlayer = vi.fn();
    const ctrl = createWoodWarController({ pushToast, refreshPlayer });
    await ctrl.open();

    const html = renderPanel(ctrl);
    expect(html).toContain('data-state="ok"');
    expect(html).toContain('有可领取奖励！');
    expect(html).toContain('data-testid="wood-war-btn-claim"');
    expect(html).toContain('可领奖励明细');
    expect(html).toContain('挑战等级奖励：第1层 8,000经验值');
    expect(html).toContain('消灭敌人奖励：1波敌人 10,000经验值');
    expect(html).toContain('总奖励：18,000 经验值');

    // 点击「领奖」
    await ctrl.claim();
    expect(woodWarApi.claim).toHaveBeenCalledTimes(1);
    const claimArg = vi.mocked(woodWarApi.claim).mock.calls[0]?.[0];
    expect(claimArg?.requestId.length).toBeGreaterThanOrEqual(8);
    expect(pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ tone: 'reward', title: '领奖成功' }),
    );
    const toastMsg = (pushToast.mock.calls[0]?.[0] as { message?: string }).message ?? '';
    expect(toastMsg).toContain('+18000');
    expect(refreshPlayer).toHaveBeenCalled();

    const claimHtml = renderPanel(ctrl);
    expect(claimHtml).toContain('data-testid="wood-war-claim-result"');
    expect(claimHtml).toContain('获得经验值 +18000');
    // 领奖后服务端 rewardStatus.canTake=false → 主面板不再出现领奖按钮
    expect(claimHtml).not.toContain('data-testid="wood-war-btn-claim"');
  });

  it('#15 点击挑战 → 结算弹窗（波数/连斩/伤害/升层）→ 观看回放传第1段 → 下一段传第2段', async () => {
    // ref: T7-A2 §9 #15、§8-2 连斩战绩结算弹窗、§8-3 回放衔接（首段/下一段）
    const beforeStatus = makeStatus({ rank: 1, challengeLevel: 30, waveCount: 3, enemyCount: 12, totalDamage: 50000 }, 1);
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo({ status: beforeStatus }));
    const challengeResult: WoodWarChallengeResponse = {
      reportCount: 2,
      startTurnIndex: [0, 4],
      waveCount: 6,
      enemyCount: 30,
      totalDamage: 123456,
      roundsUsed: 10,
      usedAllTurns: true,
      loseNum: 0,
      levelFinished: true,
      nextChallengeLevel: 35,
      allCleared: false,
      noticeText: '',
      rewardStatus: makeStatus(
        {
          rank: 1,
          challengeLevel: 30,
          waveCount: 6,
          enemyCount: 30,
          totalDamage: 123456,
          nextChallengeLevel: 35,
          canTake: true,
          bonuses: [{ treasureType: 0, param0: 1, param1: 8000, name: '第1层 8,000经验值' }],
        },
        1,
      ),
      replayPayload: {
        reports: [REPORT_1, REPORT_2],
        startTurnIndices: [0, 4],
      },
    };
    vi.mocked(woodWarApi.challenge).mockResolvedValue(challengeResult);
    vi.mocked(woodWarApi.lastReplay).mockResolvedValue({
      hasReplay: true,
      reports: [REPORT_1, REPORT_2] as unknown[],
      startTurnIndices: [0, 4],
      waveCount: 6,
      challengeLevel: 30,
    });
    const pushToast = vi.fn();
    const ctrl = createWoodWarController({ pushToast, refreshPlayer: vi.fn() });
    await ctrl.open();

    // 点击「挑战」
    await ctrl.challenge();
    expect(woodWarApi.challenge).toHaveBeenCalledTimes(1);
    const challengeArg = vi.mocked(woodWarApi.challenge).mock.calls[0]?.[0];
    expect(challengeArg?.requestId.length).toBeGreaterThanOrEqual(8);

    const resultHtml = renderPanel(ctrl);
    expect(resultHtml).toContain('data-testid="wood-war-result"');
    expect(resultHtml).toContain('本次击败 6 波');
    expect(resultHtml).toContain('连斩 30 人');
    expect(resultHtml).toContain('总伤害 12.3万');
    expect(resultHtml).toContain('消耗 10 回合');
    expect(resultHtml).toContain('成功击败5波！下次可挑战第 2 层（更高级木人）');
    expect(resultHtml).toContain('data-testid="wood-war-btn-watch-replay"');

    // 点击「观看连斩回放」→ 第 1 段 report + 连播衔接条
    ctrl.openResultReplay();
    expect(openReportReplay).toHaveBeenCalledTimes(1);
    const [firstReport, firstOpts] = vi.mocked(openReportReplay).mock.calls[0]!;
    expect(firstReport).toBe(REPORT_1);
    expect((firstOpts as { title: string; opponentName: string }).title).toBe('木人机关 第1层 第1/2段');
    expect((firstOpts as { title: string; opponentName: string }).opponentName).toBe('机关木人');

    const chainHtml = renderPanel(ctrl);
    expect(chainHtml).toContain('data-testid="wood-war-replay-chain"');
    expect(chainHtml).toContain('木人连斩回放：第 1 / 2 段');
    expect(chainHtml).toContain('data-testid="wood-war-replay-next"');

    // 点击「下一段」→ 第 2 段 report
    ctrl.nextReplaySegment();
    expect(openReportReplay).toHaveBeenCalledTimes(2);
    const [secondReport, secondOpts] = vi.mocked(openReportReplay).mock.calls[1]!;
    expect(secondReport).toBe(REPORT_2);
    expect((secondOpts as { title: string }).title).toBe('木人机关 第1层 第2/2段');
    const lastHtml = renderPanel(ctrl);
    expect(lastHtml).toContain('木人连斩回放：第 2 / 2 段');
    expect(lastHtml).not.toContain('data-testid="wood-war-replay-next"');

    // 关闭连播后衔接条消失
    ctrl.closeReplayChain();
    expect(renderPanel(ctrl)).not.toContain('data-testid="wood-war-replay-chain"');

    // 主面板「回放上次挑战」按钮（lastReplaySummary 已刷新）
    const refreshedHtml = renderPanel(ctrl);
    expect(refreshedHtml).toContain('data-testid="wood-war-btn-last-replay"');
    await ctrl.openLastReplay();
    expect(openReportReplay).toHaveBeenCalledTimes(3);
    expect(vi.mocked(openReportReplay).mock.calls[2]?.[0]).toBe(REPORT_1);
  });

  it('#16 VIP3 快速挑战：有次数成功调用；次数为 0 点击给提示不崩溃；界面零内部字段名/控制码', async () => {
    // ref: T7-A2 §9 #16；§8-2 快速挑战按钮与 texts 20636 提示
    const vipStatus = makeStatus(
      { rank: 1, challengeLevel: 30, waveCount: 4, enemyCount: 20, totalDamage: 88888, canTake: false },
      1,
    );
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo({ status: vipStatus }));
    const fastResult: WoodWarFastCompleteResponse = {
      state: 'REWARD',
      levelFinished: false,
      usedAllTurns: true,
      loseNum: 0,
      waveCount: 5,
      enemyCount: 25,
      totalDamage: 99999,
      status: makeStatus(
        {
          rank: 1,
          challengeLevel: 30,
          waveCount: 5,
          enemyCount: 25,
          totalDamage: 99999,
          canTake: true,
          fastChallengeLeftTimes: 0,
          bonuses: [{ treasureType: 0, param0: 1, param1: 8000, name: '第1层 8,000经验值' }],
        },
        1,
      ),
    };
    vi.mocked(woodWarApi.fastComplete).mockResolvedValue(fastResult);
    const pushToast = vi.fn();
    const ctrl = createWoodWarController({ pushToast, refreshPlayer: vi.fn() });
    await ctrl.open();

    const html = renderPanel(ctrl, 3);
    expect(html).toContain('data-testid="wood-war-btn-fast"');
    expect(html).toContain('快速挑战剩余：1 次');

    // 点击快速挑战（有次数）
    await ctrl.fastComplete();
    expect(woodWarApi.fastComplete).toHaveBeenCalledTimes(1);
    const fastArg = vi.mocked(woodWarApi.fastComplete).mock.calls[0]?.[0];
    expect(fastArg?.requestId.length).toBeGreaterThanOrEqual(8);
    expect(pushToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: '快速挑战完成', message: '快速挑战完成，获得可领取奖励！' }),
    );
    const afterHtml = renderPanel(ctrl, 3);
    expect(afterHtml).toContain('快速挑战剩余：0 次');
    // REWARD 态刷新到可领奖面板
    expect(afterHtml).toContain('data-testid="wood-war-btn-claim"');

    // 次数为 0 再次点击：不调接口、给出原文提示
    await ctrl.fastComplete();
    expect(woodWarApi.fastComplete).toHaveBeenCalledTimes(1);
    const exhaustedCall = pushToast.mock.calls[pushToast.mock.calls.length - 1]?.[0] as { message?: string };
    expect(exhaustedCall.message).toBe('今日已用完快速挑战，每天20:00刷新快速挑战');

    // 界面不出现内部字段名或 #c= 控制码（仅检查用户可见文本）
    const okStatus = makeStatus({ canTake: true, bonuses: [{ treasureType: 0, param0: 1, param1: 8000, name: '第1层 8,000经验值' }] }, 1);
    const okCtrl = createWoodWarController({ pushToast, refreshPlayer: vi.fn() });
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo({ status: okStatus }));
    await okCtrl.open();
    await okCtrl.help();
    const visible = stripTags(`${renderPanel(okCtrl)} ${renderPanel(okCtrl, 3)} ${renderPanel(ctrl, 3)}`);
    expect(visible).not.toMatch(/idcampaign|armyId|cooldown_id|#c=/);

    // 快速挑战 FINISH：弹出快速挑战战绩卡 + 「观看本场回放」
    const finishResult: WoodWarFastCompleteResponse = {
      ...fastResult,
      state: 'FINISH',
      levelFinished: true,
    };
    vi.mocked(woodWarApi.fastComplete).mockResolvedValue(finishResult);
    vi.mocked(woodWarApi.info).mockResolvedValue(makeInfo({ status: vipStatus }));
    const finishCtrl = createWoodWarController({ pushToast, refreshPlayer: vi.fn() });
    await finishCtrl.open();
    await finishCtrl.fastComplete();
    const finishHtml = renderPanel(finishCtrl, 3);
    expect(finishHtml).toContain('data-testid="wood-war-fast-result"');
    expect(finishHtml).toContain('data-testid="wood-war-fast-replay"');
    expect(finishHtml).toContain('观看本场回放');
  });
});
