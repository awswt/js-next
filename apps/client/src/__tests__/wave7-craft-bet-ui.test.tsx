/**
 * Wave 7D · T7-D3 前端测试（竞猜弹窗 / 押注商店 / 助威文案 CC-03 与领奖卡）。
 * 约束：项目现有客户端测试不依赖 jsdom / testing-library，采用纯视图静态渲染 + API 层契约断言。
 * ref: PHASE-7-TASK-LIST.md T7-D3 §15.4（行 5615-5628）
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CraftBetRoundView,
  CraftBetStateResponse,
  CraftSupportRewardListResponse,
} from '@js/shared';

const apiRequestMock = vi.hoisted(() => vi.fn());
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));
vi.mock('../ui/panels/wp15/Wp15Shared', async (orig) => {
  const actual = await orig<typeof import('../ui/panels/wp15/Wp15Shared')>();
  return { ...actual, openReportReplay: vi.fn() };
});
vi.mock('../ui/wave7/SimpleShopSection', () => ({
  SimpleShopSection: ({ shopType }: { shopType: number }) => (
    <div data-testid="mock-simple-shop">押注积分商店 shopType={shopType}</div>
  ),
}));

import { craftBetApi } from '../net/wave7-craft-bet-api';
import {
  CraftBetEntrySection,
  CraftBetModal,
  CraftBetModalView,
  CraftBetStandaloneLauncher,
  formatChoiceLabels,
  moveItem,
} from '../ui/panels/wp13/CraftBetSection';
import { CraftSupportRewardCardView } from '../ui/panels/wp13/CraftSupportRewardCard';
import { Wave7dDockButtons } from '../ui/wave7/Wave7dDockButtons';

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// ref: PHASE-7-TASK-LIST.md T7-D3 §13.2（行 5456-5481）视图字段
function makeRound(overrides: Partial<CraftBetRoundView> = {}): CraftBetRoundView {
  return {
    betId: 1,
    roundIndex: 0,
    title: '第1轮·四强',
    questionText: '竞猜本次武道会的四强选手',
    orderTipText: '按最终排名先后顺序排列四强选手',
    extraTipText: '四强顺序全对额外加分',
    scopeNote: '从本届武道会 16 名参赛选手中选出最终四强并排列名次',
    windowStatus: 'OPEN',
    windowStartMs: 1_000_000,
    windowEndMs: 2_000_000,
    candidates: [
      { choice: 1, label: '选手甲', subLabel: '参赛主公' },
      { choice: 2, label: '选手乙', subLabel: '参赛主公' },
      { choice: 3, label: '选手丙', subLabel: '武道会参赛名将' },
      { choice: 4, label: '选手丁', subLabel: '武道会参赛名将' },
      { choice: 5, label: '选手戊', subLabel: '武道会参赛名将' },
    ],
    myChoice: null,
    isAuto: false,
    correctChoice: null,
    myPoint: null,
    submittedCount: 0,
    ...overrides,
  };
}

// ref: PHASE-7-TASK-LIST.md T7-D3 §5 CraftBetStateResponseSchema（行 3960-4016）
function makeState(overrides: Partial<CraftBetStateResponse> = {}): CraftBetStateResponse {
  const rounds: CraftBetRoundView[] = [
    makeRound(),
    makeRound({ betId: 4, roundIndex: 1, title: '第2轮·阵型', questionText: '竞猜阵型使用次数前四', windowStatus: 'NOT_OPEN', candidates: [] }),
    makeRound({ betId: 5, roundIndex: 2, title: '第3轮·武将', questionText: '竞猜上阵武将次数前四', windowStatus: 'NOT_OPEN', candidates: [] }),
    makeRound({ betId: 6, roundIndex: 3, title: '第4轮·灵兽', questionText: '竞猜灵兽首回合技能前四', windowStatus: 'NOT_OPEN', candidates: [] }),
    makeRound({ betId: 8, roundIndex: 4, title: '第5轮·比分', questionText: '竞猜总决赛大场比分', windowStatus: 'NOT_OPEN', candidates: [] }),
  ];
  const matches = Array.from({ length: 16 }, (_, i) => ({
    matchIndex: i,
    stage: (i < 8 ? 'R16' : i < 12 ? 'Q8' : i < 14 ? 'SEMI' : i === 14 ? 'BRONZE' : 'FINAL') as
      | 'R16'
      | 'Q8'
      | 'SEMI'
      | 'BRONZE'
      | 'FINAL',
    stageLabel: i < 8 ? '16 强赛' : i < 12 ? '8 强赛' : i < 14 ? '半决赛' : i === 14 ? '季军赛' : '总决赛',
    contestantAId: 1,
    contestantAName: '选手甲',
    contestantBId: 2,
    contestantBName: '选手乙',
    revealed: false,
    formationA: null,
    formationB: null,
    winnerContestantId: null,
    scoreText: null,
    reportCount: 0,
  }));
  return {
    seasonKey: '2026-07-20',
    unlocked: true,
    requiredLevel: 41,
    currentLevel: 60,
    seasonStartMs: 0,
    finalSettleAtMs: 999_999,
    seasonSettled: false,
    serverTimeMs: 1_500_000,
    betPointsBalance: 3900,
    totalPoint: null,
    myRank: null,
    manualSubmittedCount: 0,
    participantCount: 0,
    topRanks: [],
    rankBonusTable: [{ rank: 1, betPointPreview: 3900, giftText: '5级符石×2、金钻×5000' }],
    mySeasonGift: null,
    rulesText: '原版规则：五轮竞猜免费参与。',
    rounds,
    matches,
    ...overrides,
  };
}

const baseProps = {
  activeTab: 'bet' as const,
  selectedBetId: 1 as const,
  orderedPicks: [] as number[],
  scorePick: '',
  busy: false,
  toast: null,
  loadError: null,
  showRules: false,
  replayChoice: null,
  nowMs: 1_500_000,
  onClose: () => {},
  onTab: () => {},
  onSelectRound: () => {},
  onToggleCandidate: () => {},
  onScorePick: () => {},
  onMoveItem: () => {},
  onRemoveItem: () => {},
  onSubmit: () => {},
  onClaimGift: () => {},
  onOpenReplay: () => {},
  onReplaySubgame: () => {},
  onToggleRules: () => {},
  onRefresh: () => {},
};

beforeEach(() => {
  apiRequestMock.mockReset();
});

describe('T7-D3 竞猜弹窗全流程交互与中文渲染', () => {
  it('open=true 渲染题干与候选中文名，全未开启时默认选中第 1 轮', () => {
    // ref: 任务单 §13.2 行 5455-5464
    const html = render(
      <CraftBetModalView {...baseProps} state={makeState()} />,
    );
    const text = textOf(html);
    expect(text).toContain('武道会押注');
    expect(text).toContain('竞猜本次武道会的四强选手');
    expect(text).toContain('选手甲');
    expect(text).toContain('选手戊');
    expect(text).toContain('第1轮·四强');
    expect(html).toContain('data-testid="craft-bet-round-panel-1"');
    expect(html).toContain('data-testid="craft-bet-submit-btn"');
  });

  it('open=false 弹窗容器不渲染；未解锁仅展示提示并禁用提交', () => {
    // ref: 任务单 §13.2 行 5460
    expect(render(<CraftBetModal open={false} onClose={() => {}} />)).toBe('');
    const html = render(
      <CraftBetModalView
        {...baseProps}
        state={makeState({ unlocked: false, requiredLevel: 41, currentLevel: 37 })}
      />,
    );
    expect(textOf(html)).toContain('主公达到 Lv.41（等级＞40级）即可参与武道会押注，当前 Lv.37');
    expect(html).toMatch(/data-testid="craft-bet-submit-btn"[^>]*disabled/);
  });

  it('已选中的候选显示序号，最多四个已选时给出提示文案', () => {
    // ref: 任务单 §13.2 行 5464-5466（最多选取四个）
    const html = render(
      <CraftBetModalView {...baseProps} state={makeState()} orderedPicks={[2, 1, 3, 4]} />,
    );
    const text = textOf(html);
    expect(text).toContain('已选第1位');
    expect(text).toContain('已选第4位');
    // 第 1 名槽位显示选手乙
    const orderBox = html.split('data-testid="craft-bet-order-box"')[1] ?? '';
    expect(textOf(orderBox)).toContain('第 1 名： 选手乙');
    expect(html).toContain('data-testid="craft-bet-move-up-0"');
    expect(html).toContain('data-testid="craft-bet-move-down-3"');
    expect(html).toMatch(/data-testid="craft-bet-move-down-3"[^>]*disabled/);
  });

  it('moveItem 相邻交换保持其余项不变', () => {
    // ref: 任务单 §13.2 行 5467 上移/下移
    expect(moveItem([2, 1, 3, 4], 1, 0)).toEqual([1, 2, 3, 4]);
    expect(moveItem([2, 1, 3, 4], 0, 1)).toEqual([1, 2, 3, 4]);
    expect(moveItem([1], 0, 1)).toEqual([1]);
  });

  it('已封盘结果区显示候选中文名与逐轮得分文案，不裸显数字逗号串', () => {
    // ref: 任务单 §13.2 行 5470-5473（已封盘结果区）；原版 texts 33122「第{0}轮题共获得{1}分。」
    const round = makeRound({
      windowStatus: 'CLOSED',
      myChoice: '1,2,3,4',
      correctChoice: '1,2,3,4',
      myPoint: 16,
    });
    const html = render(
      <CraftBetModalView {...baseProps} state={makeState({ rounds: [round, ...makeState().rounds.slice(1)] })} orderedPicks={[1, 2, 3, 4]} />,
    );
    const text = textOf(html);
    expect(text).toContain('正确答案：第1名 选手甲');
    expect(text).toContain('选手丙');
    expect(text).toContain('第1轮题共获得16分。');
    expect(html).toContain('data-testid="craft-bet-result-box"');
    expect(html).not.toMatch(/\d+,\d+,\d+/);
    expect(formatChoiceLabels('1,2,3,4', round)).toBe('正确答案：第1名 选手甲 → 第2名 选手乙 → 第3名 选手丙 → 第4名 选手丁');
  });

  it('比分题渲染 6 个比分选项并高亮选中项', () => {
    // ref: 任务单 §13.2 行 5468；种子 bet8ScoreOptions 6 项
    const round8 = makeRound({
      betId: 8,
      roundIndex: 4,
      title: '第5轮·比分',
      questionText: '竞猜总决赛大场比分',
      candidates: [
        { choice: 0, label: '3 : 0' },
        { choice: 1, label: '3 : 1' },
        { choice: 2, label: '3 : 2' },
        { choice: 3, label: '2 : 3' },
        { choice: 4, label: '1 : 3' },
        { choice: 5, label: '0 : 3' },
      ],
    });
    const st = makeState();
    const html = render(
      <CraftBetModalView
        {...baseProps}
        state={{ ...st, rounds: [...st.rounds.slice(0, 4), round8] }}
        selectedBetId={8}
        scorePick="2,3"
      />,
    );
    for (let i = 0; i < 6; i += 1) expect(html).toContain(`data-testid="craft-bet-score-opt-${i}"`);
    expect(html).toContain('2 : 3');
    expect(textOf(html)).toContain('第5轮·比分');
  });

  it('押注商店页签复用 SimpleShopSection shopType=1 并展示押注积分说明', () => {
    // ref: 任务单 §13.2 行 5474-5475
    const html = render(
      <CraftBetModalView {...baseProps} activeTab="shop" state={makeState()} />,
    );
    expect(html).toContain('data-testid="mock-simple-shop"');
    expect(textOf(html)).toContain('押注积分商店 shopType=1');
    expect(textOf(html)).toContain('押注积分');
    expect(textOf(html)).not.toContain('craft_bet_point');
  });

  it('赛况页签展示总榜、奖励预览、礼包领取按钮与 16 场赛程（未揭晓时不含胜者）', () => {
    // ref: 任务单 §13.2 行 5476-5481
    const state = makeState({
      seasonSettled: true,
      totalPoint: 48,
      myRank: 3,
      topRanks: [{ rank: 1, memberId: 'p1', name: '曹操', totalPoint: 60, isMe: false }],
      mySeasonGift: {
        eligible: true,
        rank: 3,
        giftText: '2级符石×2、金钻×2000',
        betPointsGranted: 3200,
        claimed: false,
        canClaim: true,
      },
    });
    const html = render(
      <CraftBetModalView {...baseProps} activeTab="matches" state={state} />,
    );
    const text = textOf(html);
    expect(text).toContain('第 1 名 · 曹操');
    expect(text).toContain('第 1 名：押注积分 3900');
    expect(text).toContain('结算已发放押注积分：3200');
    expect(text).toContain('领取排名礼包');
    expect(html).toContain('data-testid="craft-bet-claim-gift-btn"');
    expect(html).toContain('data-testid="craft-bet-match-row-15"');
    expect(html).toContain('data-testid="craft-bet-match-row-0"');
    expect(text).not.toContain('胜者：');
  });

  it('已揭晓场次显示胜者、比分与回放按钮；BO5 展开各小局按钮', () => {
    // ref: 任务单 §13.2 行 5480-5481
    const state = makeState();
    const matches = state.matches.map((m) =>
      m.matchIndex === 15
        ? { ...m, revealed: true, winnerContestantId: 1, scoreText: '3:1', reportCount: 4 }
        : m,
    );
    const html = render(
      <CraftBetModalView
        {...baseProps}
        activeTab="matches"
        state={{ ...state, matches }}
        replayChoice={{ matchIndex: 15, reports: [{}, {}, {}, {}] }}
      />,
    );
    expect(textOf(html)).toContain('胜者：选手甲');
    expect(textOf(html)).toContain('比分：3:1');
    expect(html).toContain('data-testid="craft-bet-replay-btn-15"');
    expect(html).toContain('data-testid="craft-bet-subgame-btn-15-3"');
  });

  it('Toast 横幅与规则说明由视图 props 驱动渲染', () => {
    // ref: 任务单 §13.2 行 5456、5459
    const html = render(
      <CraftBetModalView
        {...baseProps}
        state={makeState()}
        showRules
        toast={{ text: '押注提交成功，封盘前可再次修改答案', ok: true }}
      />,
    );
    const text = textOf(html);
    expect(text).toContain('押注提交成功，封盘前可再次修改答案');
    expect(text).toContain('原版规则：五轮竞猜免费参与。');
    expect(text).toContain('五题满分 69 分');
  });
});

describe('T7-D3 客户端 API 层契约', () => {
  it('craftBetApi 各方法路径、方法与参数符合任务单 §12 端点清单', async () => {
    // ref: 任务单 T7-D3 §12 行 5424-5432
    apiRequestMock.mockResolvedValue({});
    await craftBetApi.state();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/craft-bet/state', expect.objectContaining({ method: 'GET' }));

    await craftBetApi.submit({ betId: 1, betChoice: '1,2,3,4' });
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/craft-bet/submit',
      expect.objectContaining({ method: 'POST', body: { betId: 1, betChoice: '1,2,3,4' } }),
    );

    await craftBetApi.claimSeasonGift('2026-07-20');
    const giftArgs = apiRequestMock.mock.calls.at(-1)!;
    expect(giftArgs[0]).toBe('/craft-bet/claim-season-gift');
    expect(giftArgs[1].method).toBe('POST');
    expect(giftArgs[1].body).toMatchObject({ seasonKey: '2026-07-20' });
    expect(String(giftArgs[1].body.requestId).length).toBeGreaterThanOrEqual(8);

    await craftBetApi.matchReplay(15, '2026-07-20');
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/craft-bet/matches/15/replay?seasonKey=2026-07-20',
      expect.objectContaining({ method: 'GET' }),
    );

    await craftBetApi.supportRewards();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/craft-bet/support-rewards', expect.objectContaining({ method: 'GET' }));

    await craftBetApi.claimSupportRewards({ requestId: 'req-12345678', claimAll: true });
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/craft-bet/support-rewards/claim',
      expect.objectContaining({ method: 'POST', body: { requestId: 'req-12345678', claimAll: true } }),
    );

    await craftBetApi.supportReplay('sup_1');
    expect(apiRequestMock).toHaveBeenLastCalledWith(
      '/craft-bet/support-rewards/sup_1/replay',
      expect.objectContaining({ method: 'GET' }),
    );
  });
});

describe('T7-D3 助威文案纠偏（CC-03）与助威领奖卡', () => {
  // ref: PHASE-7-TASK-LIST.md §0.5 CC-03 / CraftSupportUI.cs:100 bonus/10000 为万钱币
  const rewardList: CraftSupportRewardListResponse = {
    items: [
      {
        supportId: 'sup-win',
        targetPlayerId: 'p2',
        targetName: '刘备',
        turn: 0,
        battleStatus: 6,
        moneyBonus: 20000,
        diamondBonus: 10,
        roundSettled: true,
        won: true,
        claimed: false,
        canClaim: true,
        statusLabel: '选手获胜！奖励待领取',
        rewardPreviewText: '2万钱币（20,000 铜钱）+ 金钻 10',
        settledAt: 1_700_000_000_000,
      },
      {
        supportId: 'sup-lose',
        targetPlayerId: 'p3',
        targetName: '孙权',
        turn: 0,
        battleStatus: 6,
        moneyBonus: 10000,
        diamondBonus: 5,
        roundSettled: true,
        won: false,
        claimed: true,
        canClaim: false,
        statusLabel: '选手本轮惜败，未获支持奖励',
        rewardPreviewText: '1万钱币（10,000 铜钱）+ 金钻 5',
        settledAt: 1_700_000_000_000,
      },
    ],
    claimableCount: 1,
    summaryText: '已支持 2 位次，获胜奖励可领取 1 笔',
  };

  it('渲染获胜可领与惜败记录：含「万钱币」「铜钱」，无「加成 +」与百分比误导', () => {
    // ref: 任务单 §13.3 行 5495-5497 / §15.4 第 3 条
    const html = render(
      <CraftSupportRewardCardView
        data={rewardList}
        loading={false}
        busy={false}
        error={null}
        banner="助威获胜奖励领取成功！铜钱 ×20,000、金钻 ×10"
        onRefresh={() => {}}
        onClaimAll={() => {}}
        onClaim={() => {}}
        onReplay={() => {}}
      />,
    );
    const text = textOf(html);
    expect(text).toContain('万钱币');
    expect(text).toContain('铜钱');
    expect(text).toContain('选手获胜！奖励待领取');
    expect(text).toContain('选手本轮惜败，未获支持奖励');
    expect(text).toContain('铜钱 ×20,000');
    expect(text).not.toContain('加成 +');
    expect(text).not.toMatch(/\d+(\.\d+)?\s*%/);
    expect(html).toContain('data-testid="craft-support-claim-all-btn"');
    expect(html).toContain('data-testid="craft-support-claim-btn-sup-win"');
    expect(html).not.toContain('data-testid="craft-support-claim-btn-sup-lose"');
    expect(html).toContain('data-testid="craft-support-replay-btn-sup-win"');
    expect(html).toContain('data-testid="craft-support-item-sup-win"');
  });

  it('无可领奖励时一键领取按钮禁用，空列表给出中文提示', () => {
    // ref: 任务单 §13.3 行 5495
    const html = render(
      <CraftSupportRewardCardView
        data={{ items: [], claimableCount: 0, summaryText: '' }}
        loading={false}
        busy={false}
        error={null}
        banner={null}
        onRefresh={() => {}}
        onClaimAll={() => {}}
        onClaim={() => {}}
        onReplay={() => {}}
      />,
    );
    expect(html).toMatch(/data-testid="craft-support-claim-all-btn"[^>]*disabled/);
    expect(textOf(html)).toContain('暂无助威记录');
  });
});

describe('T7-D3 入口组件与抽屉兜底按钮', () => {
  it('嵌入卡片与抽屉兜底入口渲染中文按钮 data-testid', () => {
    // ref: 任务单 §13.2 行 5483-5488
    const entry = render(<CraftBetEntrySection />);
    expect(entry).toContain('data-testid="craft-bet-entry-card"');
    expect(entry).toContain('data-testid="craft-bet-open-btn"');
    expect(textOf(entry)).toContain('武道会押注 · 免费竞猜');
    expect(textOf(entry)).toContain('进入武道会押注');

    const launcher = render(<CraftBetStandaloneLauncher />);
    expect(launcher).toContain('data-testid="craft-bet-dock-launcher-btn"');
    expect(textOf(launcher)).toContain('武道会押注');
  });

  it('Wave7dDockButtons 保留 D2 两个按钮并追加武道会押注兜底入口', () => {
    // ref: 任务单 §13.4 行 5516-5518
    const html = render(<Wave7dDockButtons />);
    expect(html).toContain('data-testid="wave7d-dock-ladder-shop"');
    expect(html).toContain('data-testid="wave7d-dock-bet-shop"');
    expect(html).toContain('data-testid="craft-bet-dock-launcher-btn"');
    expect(textOf(html)).toContain('天梯密店');
    expect(textOf(html)).toContain('竞猜押注商店');
  });
});
