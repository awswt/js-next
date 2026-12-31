// @vitest-environment happy-dom
/**
 * F-12 科举结算宝箱组件 /game-ui-ux 渲染与交互测试：
 * - 三档宝箱展示、键盘方向键切箱与 aria-checked 同步；
 * - VIP < 3 隐藏全领按钮并展示解锁说明，VIP >= 3 展示全领按钮与 consume_tips#31 文案；
 * - 结算出现自动聚焦首动作按钮，已领取状态焦点落入「再抽一轮」；
 * - 错误态通过 role="alert" 清晰展示。
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PlayerStateResponse,
  QuizQuestionItem,
  QuizRoundResponse,
  QuizStateResponse,
} from '@js/shared';
import { apiRequest } from '../net/http';
import { AdventurePanel } from '../ui/panels/AdventurePanel';
import { QuizBonusSettlement } from '../ui/panels/quiz/QuizBonusSettlement';

vi.mock('../net/http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../net/http')>();
  return {
    ...actual,
    apiRequest: vi.fn(),
  };
});

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeQuizState(overrides: Partial<QuizStateResponse> = {}): QuizStateResponse {
  return {
    roundId: 'qround_test_1',
    totalQuestions: 10,
    answeredCount: 10,
    correctCount: 10,
    scoreRank: 1,
    bonusState: 'pending',
    tierBonus: [
      { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
      { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
    ],
    bonusPending: true,
    bonusClaimed: false,
    bonusPick: null,
    bonusRate: null,
    vipLevel: 0,
    canTakeAll: false,
    takeAllCost: 50,
    takeAllMinVip: 3,
    takeAllTip: '答题领取全部宝箱',
    ...overrides,
  };
}

describe('QuizBonusSettlement 科举结算 UI（/game-ui-ux）', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('VIP < 3：展示 3 个同档宝箱与锁定提示，自动聚焦单次领取，方向键切换宝箱并提交 pick', async () => {
    const onClaim = vi.fn();
    const onReload = vi.fn();

    await act(async () => {
      root.render(
        <QuizBonusSettlement
          state={makeQuizState({ vipLevel: 2, canTakeAll: false })}
          bankTotal={500}
          busy={null}
          errorMessage={null}
          claimedBonus={null}
          onClaim={onClaim}
          onReload={onReload}
        />,
      );
    });

    // 三个宝箱均可见，且 VIP < 3 不显示全领按钮
    const chest0 = container.querySelector('[data-testid="quiz-chest-0"]') as HTMLButtonElement;
    const chest1 = container.querySelector('[data-testid="quiz-chest-1"]') as HTMLButtonElement;
    const chest2 = container.querySelector('[data-testid="quiz-chest-2"]') as HTMLButtonElement;
    expect(chest0).toBeTruthy();
    expect(chest1).toBeTruthy();
    expect(chest2).toBeTruthy();
    expect(container.querySelector('[data-testid="quiz-claim-all"]')).toBeNull();
    expect(container.querySelector('[data-testid="quiz-takeall-locked"]')?.textContent).toContain('VIP3');
    // P1-3：待领结算态不得展示可跳过的「再抽一轮」按钮
    expect(container.querySelector('[data-testid="quiz-reload-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="quiz-pending-reload-hint"]')?.textContent).toContain('先领取');

    // 打开结算时自动聚焦首个可用动作按钮（单次领取）
    const singleBtn = container.querySelector('[data-testid="quiz-claim-single"]') as HTMLButtonElement;
    expect(document.activeElement).toBe(singleBtn);

    // 键盘方向键切换宝箱 0 -> 1 -> 2
    await act(async () => {
      chest0.focus();
      chest0.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(chest1.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(chest1);

    await act(async () => {
      chest1.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(chest2.getAttribute('aria-checked')).toBe('true');

    await act(async () => {
      singleBtn.click();
    });
    expect(onClaim).toHaveBeenCalledWith(0, 2);
  });

  it('VIP >= 3：展示全部领取按钮与 consume_tips#31 文案，支持 rate=1 提交及错误提示', async () => {
    const onClaim = vi.fn();

    await act(async () => {
      root.render(
        <QuizBonusSettlement
          state={makeQuizState({ vipLevel: 3, canTakeAll: true })}
          bankTotal={500}
          busy={null}
          errorMessage="元宝不足，需要 50 元宝（当前 12）"
          claimedBonus={null}
          onClaim={onClaim}
          onReload={vi.fn()}
        />,
      );
    });

    const allBtn = container.querySelector('[data-testid="quiz-claim-all"]') as HTMLButtonElement;
    expect(allBtn).toBeTruthy();
    expect(allBtn.getAttribute('title')).toBe('答题领取全部宝箱');
    expect(allBtn.textContent).toContain('50');
    expect(container.textContent).toContain('150,000');
    expect(container.textContent).toContain('60');

    const alert = container.querySelector('[data-testid="quiz-bonus-error"]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent).toContain('元宝不足');

    await act(async () => {
      allBtn.click();
    });
    expect(onClaim).toHaveBeenCalledWith(1, 0);
  });

  it('已领取态：展示实际到账奖励并把焦点移至「再抽一轮」按钮', async () => {
    await act(async () => {
      root.render(
        <QuizBonusSettlement
          state={makeQuizState({
            vipLevel: 3,
            canTakeAll: true,
            bonusState: 'claimed',
            bonusPending: false,
            bonusClaimed: true,
            bonusPick: 1,
            bonusRate: 1,
            takeAllCost: 80,
            dailyBonusClaimed: true,
          })}
          bankTotal={500}
          busy={null}
          errorMessage={null}
          claimedBonus={[
            { idtreasure_type: 4, type: 'COPPER', param1: 150000, label: '钱币' },
            { idtreasure_type: 18, type: 'REPUTATION', param1: 60, label: '声望' },
          ]}
          onClaim={vi.fn()}
          onReload={vi.fn()}
        />,
      );
    });

    const banner = container.querySelector('[data-testid="quiz-bonus-claimed-banner"]');
    expect(banner?.textContent).toContain('150,000');
    expect(banner?.textContent).toContain('60');
    expect(banner?.textContent).toContain('消耗 80 元宝');
    const reloadBtn = container.querySelector('[data-testid="quiz-reload-btn"]') as HTMLButtonElement;
    expect(reloadBtn.textContent).toContain('练习抽题');
    expect(document.activeElement).toBe(reloadBtn);
  });
});

function makeQuizQuestion(id: string): QuizQuestionItem {
  return {
    id,
    difficulty: 1,
    question: `测试题 ${id}`,
    options: [
      { aid: 1, text: '甲' },
      { aid: 2, text: '乙' },
    ],
    rewardCopper: 500,
    rewardSpirit: 2,
  };
}

function makeRoundResponse(overrides: Partial<QuizRoundResponse> = {}): QuizRoundResponse {
  return {
    totalBank: 500,
    roundId: null,
    roundStatus: 'daily_bonus_claimed',
    roundSize: 10,
    totalQuestions: 0,
    answeredCount: 0,
    correctCount: 0,
    dailyAnswered: 10,
    dailyLimit: 20,
    dailyBonusClaimed: true,
    insufficientForRound: false,
    reusedRound: false,
    questions: [makeQuizQuestion('q_practice_1')],
    ...overrides,
  };
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('AdventurePanel 科举交互与状态收口回归', () => {
  let container: HTMLDivElement;
  let root: Root;
  const mockApiRequest = vi.mocked(apiRequest);

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockApiRequest.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('重进面板开启练习抽题时清空旧 claimed 会话，答完后不再跳回旧结算框', async () => {
    const claimedPrev = makeQuizState({
      roundId: 'qround_old',
      bonusState: 'claimed',
      bonusPending: false,
      bonusClaimed: true,
      bonusPick: 0,
      bonusRate: 0,
      dailyBonusClaimed: true,
    });
    mockApiRequest.mockImplementation(async (path: string) => {
      if (path === '/p7/quiz/state') return claimedPrev;
      if (path === '/p7/quiz/round') return makeRoundResponse();
      if (path === '/p7/quiz/answer') {
        return {
          questionId: 'q_practice_1',
          correct: true,
          correctAid: 1,
          rewardCopper: 500,
          rewardSpirit: 2,
          dailyAnswered: 11,
          dailyLimit: 20,
          roundId: null,
          playerState: { player: { vipLevel: 0 } } as unknown as PlayerStateResponse,
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    await act(async () => {
      root.render(<AdventurePanel initialTab="quiz" />);
    });
    await flushEffects();

    expect(container.querySelector('[data-testid="quiz-round-note"]')?.textContent).toContain('练习题');

    const optBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('甲'),
    ) as HTMLButtonElement;
    await act(async () => {
      optBtn.click();
    });
    await flushEffects();

    const finishBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('完成本组'),
    ) as HTMLButtonElement;
    await act(async () => {
      finishBtn.click();
    });

    expect(container.textContent).toContain('本轮 1 题已作答完毕');
    expect(container.querySelector('[data-testid="quiz-bonus-settlement"]')).toBeNull();
  });

  it('当日 20 题额度耗尽返回空题列表时展示配额耗尽提示与「刷新状态」，不再死循环显示 0 题完毕', async () => {
    mockApiRequest.mockImplementation(async (path: string) => {
      if (path === '/p7/quiz/state') {
        return makeQuizState({
          roundId: null,
          totalQuestions: 0,
          answeredCount: 0,
          correctCount: 0,
          scoreRank: null,
          bonusState: 'idle',
          tierBonus: [],
          bonusPending: false,
          bonusClaimed: false,
          dailyBonusClaimed: true,
        });
      }
      if (path === '/p7/quiz/round') {
        return makeRoundResponse({
          dailyAnswered: 20,
          dailyLimit: 20,
          questions: [],
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    await act(async () => {
      root.render(<AdventurePanel initialTab="quiz" />);
    });
    await flushEffects();

    expect(container.textContent).toContain('今日答题配额已用尽');
    expect(container.querySelector('[data-testid="quiz-round-note"]')?.textContent).toContain('20/20');
    expect(container.textContent).toContain('刷新状态');
    expect(container.textContent).not.toContain('本轮 0 题已作答完毕');
  });

  it('正式轮第 10 题待领隐藏「换一组」，领奖后同步 dailyBonusClaimed 切换「练习抽题」按钮', async () => {
    let answered = false;
    let claimed = false;
    mockApiRequest.mockImplementation(async (path: string) => {
      if (path.startsWith('/p7/quiz/state')) {
        return makeQuizState({
          roundId: 'qround_10',
          answeredCount: answered ? 10 : 9,
          correctCount: answered ? 10 : 9,
          scoreRank: answered ? 1 : null,
          bonusState: claimed ? 'claimed' : answered ? 'pending' : 'in_progress',
          bonusPending: answered && !claimed,
          bonusClaimed: claimed,
          bonusPick: claimed ? 0 : null,
          bonusRate: claimed ? 0 : null,
          dailyBonusClaimed: claimed,
        });
      }
      if (path === '/p7/quiz/round') {
        return makeRoundResponse({
          roundId: 'qround_10',
          roundStatus: 'in_progress',
          totalQuestions: 10,
          answeredCount: 9,
          dailyAnswered: 9,
          dailyBonusClaimed: false,
          reusedRound: true,
          questions: [makeQuizQuestion('q_last')],
        });
      }
      if (path === '/p7/quiz/answer') {
        answered = true;
        return {
          questionId: 'q_last',
          correct: true,
          correctAid: 1,
          rewardCopper: 500,
          rewardSpirit: 2,
          roundId: 'qround_10',
          totalQuestions: 10,
          answeredCount: 10,
          correctCount: 10,
          scoreRank: 1,
          bonusState: 'pending',
          bonusPending: true,
          tierBonus: [
            { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
            { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
          ],
          playerState: { player: { vipLevel: 0 } } as unknown as PlayerStateResponse,
        };
      }
      if (path === '/p7/quiz/bonus') {
        claimed = true;
        return {
          roundId: 'qround_10',
          rate: 0,
          pick: 0,
          cost: 0,
          scoreRank: 1,
          bonus: [
            { idtreasure_type: 4, type: 'COPPER', param1: 50000, label: '钱币' },
            { idtreasure_type: 18, type: 'REPUTATION', param1: 20, label: '声望' },
          ],
          alreadyClaimed: false,
          playerState: { player: { vipLevel: 0 } } as unknown as PlayerStateResponse,
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    await act(async () => {
      root.render(<AdventurePanel initialTab="quiz" />);
    });
    await flushEffects();

    const optBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('甲'),
    ) as HTMLButtonElement;
    await act(async () => {
      optBtn.click();
    });
    await flushEffects();

    expect(container.textContent).not.toContain('换一组');
    const settleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('查看结算'),
    ) as HTMLButtonElement;
    expect(settleBtn).toBeTruthy();

    await act(async () => {
      settleBtn.click();
    });
    const singleBtn = container.querySelector('[data-testid="quiz-claim-single"]') as HTMLButtonElement;
    expect(singleBtn).toBeTruthy();

    await act(async () => {
      singleBtn.click();
    });
    await flushEffects();

    const reloadBtn = container.querySelector('[data-testid="quiz-reload-btn"]') as HTMLButtonElement;
    expect(reloadBtn.textContent).toContain('练习抽题');
  });
});
