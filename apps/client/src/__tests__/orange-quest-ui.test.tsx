// @vitest-environment happy-dom
/**
 * Q-01 / Q-02 / Q-03 / Q-04 客户端橙将任务区块与幻境面板真实渲染交互测试。
 *
 * 真源：docs/REMAINING-PARITY-AND-BACKLOG-v2.md
 * - Q-02：任务面板的假战斗 challenge 按钮下线；requiresBattle 步骤只能经幻境入口（openModal orange-fairy）推进。
 * - Q-03：未开放链按钮 disabled 且点击不切换；终步领取后链开放由服务端 state.chains[].open 驱动。
 * - Q-04：幻境面板三宝箱槽位（可领取/已领取/未达成）与领取按钮状态、未开放页签占位。
 * - P-01：高级招募（明月/赵云）入口改走统一 /api/v1/premium-quests 弹窗。
 *
 * 注：此文件用 happy-dom + React createRoot 进行真实点击验证（§5.7 第 3 条），
 * 不再以源码字符串包含代替交互。
 */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { OrangeFairyChainId, OrangeFairyChainStatus, OrangeFairyStateResponse, Wp9GeneralQuestsResponse } from '@js/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  generalQuests: vi.fn(),
  generalQuestAction: vi.fn(),
  fetchState: vi.fn(async () => true),
  challengeNode: vi.fn(),
  claimChest: vi.fn(),
}));

vi.mock('../net/wp9-api', () => ({
  wp9Api: {
    generalQuests: mocks.generalQuests,
    generalQuestAction: mocks.generalQuestAction,
  },
}));

vi.mock('../stores/player-store', () => {
  const usePlayerStore = Object.assign(
    (selector: (state: { snapshot: null }) => unknown) => selector({ snapshot: null }),
    { getState: () => ({ snapshot: null, fetchState: mocks.fetchState }) },
  );
  return { usePlayerStore };
});

vi.mock('../net/orange-fairy-api', () => ({
  orangeFairyApi: {
    getState: vi.fn(),
    challengeNode: mocks.challengeNode,
    claimChest: mocks.claimChest,
  },
}));

import { Wp9OrangeQuestSection } from '../ui/panels/wp9/Wp9HeroGrowthSections';
import { FairySelectUI } from '../ui/panels/fairy/FairySelectUI';
import { useUiStore } from '../stores/ui-store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = 1_735_000_000_000;

function generalState(): Wp9GeneralQuestsResponse {
  const chain = (
    key: Wp9GeneralQuestsResponse['chains'][number]['key'],
    generalName: string,
    open: boolean,
  ): Wp9GeneralQuestsResponse['chains'][number] => ({
    key,
    generalName,
    generalTemplateId: key === 'guanyu' ? 212 : key === 'yangjian' ? 247 : 1220,
    targetOwned: false,
    open,
    uiButtonId: 100,
    uiButtonName: `${generalName}任务`,
    source: 'general_quests',
    questIds: [key === 'guanyu' ? 101 : key === 'yangjian' ? 201 : 301],
    totalCount: 1,
    claimableCount: 0,
    claimedCount: 0,
    completedCount: 0,
    finalRewardText: `${generalName}终步奖励`,
  });
  const quest = (
    id: number,
    chainKey: Wp9GeneralQuestsResponse['quests'][number]['chainKey'],
    chainGeneralName: string,
    overrides: Partial<Wp9GeneralQuestsResponse['quests'][number]> = {},
  ): Wp9GeneralQuestsResponse['quests'][number] => ({
    id,
    chainKey,
    chainGeneralName,
    chainGeneralId: null,
    name: `${chainGeneralName}任务${id}`,
    description: '',
    prereqId: null,
    final: false,
    isPremium: false,
    requiresBattle: false,
    campaignId: null,
    status: 'available',
    conditionText: '完成任务条件',
    progress: 0,
    requiredProgress: 1,
    rewardText: '橙魂 x10',
    claimed: false,
    unappliedRewardText: null,
    ...overrides,
  });
  return {
    chains: [
      chain('guanyu', '关圣帝君', true),
      chain('yangjian', '二郎真君', true),
      chain('doumuyuanjun', '斗姆元君', false),
    ],
    quests: [
      quest(101, 'guanyu', '关圣帝君', {
        requiresBattle: true,
        // ref: general_quest_conditions#7（任务 7 → campaign 343 同构）；任务 2 → campaign 258
        campaignId: 258,
        conditionText: '幻境通关 1 星',
      }),
      quest(102, 'guanyu', '关圣帝君', { status: 'completed', progress: 1, rewardText: '橙魂 x20' }),
      quest(201, 'yangjian', '二郎真君'),
    ],
    orangeSoulCount: 88,
    ownedGeneralIds: [212],
  };
}

function fairyState(): OrangeFairyStateResponse {
  const node = (troopId: number) => ({
    troopId,
    name: `节点${troopId}`,
    level: 1,
    boss: false,
    start: true,
    nextTroops: [],
    starLevel: 0,
    cleared: false,
    challengeBadge: false,
    perfectBadge: false,
    conditions: [],
    rewardTiers: [],
  });
  const campaign = (
    id: number,
    chainId: OrangeFairyChainId,
    chests: Array<{ achieved: boolean; claimed: boolean }>,
  ): OrangeFairyStateResponse['campaigns'][number] => ({
    id,
    name: `战役${id}`,
    chainId,
    questId: id,
    starLevel: 0,
    clearedCount: 0,
    challengeCount: 0,
    perfectCount: 0,
    totalTroops: 1,
    chests: chests.map((slot, index) => ({
      index,
      starBit: ([1, 2, 4] as const)[index]!,
      achieved: slot.achieved,
      claimed: slot.claimed,
      claimedAt: slot.claimed ? NOW - 1000 : null,
      rewards: [],
    })),
    nodes: [node(1)],
  });
  const blank = (): Array<{ achieved: boolean; claimed: boolean }> => [
    { achieved: false, claimed: false },
    { achieved: false, claimed: false },
    { achieved: false, claimed: false },
  ];
  const chain = (id: OrangeFairyChainId, order: number, status: OrangeFairyChainStatus, campaignIds: number[]) => ({
    id,
    name: id === 'guanyu' ? '关圣帝君' : id === 'yangjian' ? '二郎真君' : '斗姆元君',
    order,
    generalTemplateId: id === 'guanyu' ? 212 : id === 'yangjian' ? 247 : 1220,
    goddessHeroId: 'hero-1',
    questIds: [1, 2, 3, 4, 5],
    finalQuestId: 5,
    campaignIds,
    claimedQuestIds: [],
    claimedCount: 0,
    totalQuests: 5,
    status,
    nextChainId: null,
  });
  return {
    campaigns: [
      campaign(258, 'guanyu', [
        { achieved: true, claimed: false },
        { achieved: true, claimed: true },
        { achieved: false, claimed: false },
      ]),
      campaign(259, 'guanyu', blank()),
      campaign(260, 'guanyu', blank()),
      campaign(261, 'yangjian', blank()),
      campaign(262, 'yangjian', blank()),
      campaign(263, 'yangjian', blank()),
      campaign(264, 'doumuyuanjun', blank()),
      campaign(265, 'doumuyuanjun', blank()),
      campaign(266, 'doumuyuanjun', blank()),
    ],
    chains: [
      chain('guanyu', 0, 'open', [258, 259, 260]),
      chain('yangjian', 1, 'locked', [261, 262, 263]),
      chain('doumuyuanjun', 2, 'locked', [264, 265, 266]),
    ],
    ownedGenerals: [212],
    productChainOrder: ['guanyu', 'yangjian', 'doumuyuanjun'],
    player: {},
    serverTime: NOW,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mocks.generalQuests.mockReset();
  mocks.generalQuestAction.mockReset();
  mocks.fetchState.mockClear();
  mocks.challengeNode.mockReset();
  mocks.claimChest.mockReset();
  useUiStore.getState().closeAllModals();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  useUiStore.getState().closeAllModals();
});

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function render(node: ReactNode): Promise<void> {
  await act(async () => {
    root.render(node);
  });
  await flush();
}

async function click(el: Element | null): Promise<void> {
  expect(el, '待点击元素不存在').not.toBeNull();
  await act(async () => {
    (el as HTMLElement).click();
  });
  await flush();
}

function byTestId(id: string): HTMLElement | null {
  return container.querySelector(`[data-testid="${id}"]`);
}

describe('Q-01/Q-02/Q-03 橙将任务区块真实交互', () => {
  it('Q-03：未开放链按钮 disabled 且点击不切换详情；已开放链点击后切换详情', async () => {
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-03 quest_gens 门禁（外层页签不可点）
    mocks.generalQuests.mockResolvedValue(generalState());
    await render(<Wp9OrangeQuestSection />);

    expect(mocks.generalQuests).toHaveBeenCalledTimes(1);
    expect(byTestId('wp9-quest-section')).not.toBeNull();
    expect(byTestId('wp9-chain-detail-guanyu')).not.toBeNull();

    const lockedTab = byTestId('wp9-chain-doumuyuanjun') as HTMLButtonElement;
    expect(lockedTab.disabled).toBe(true);
    expect(lockedTab.getAttribute('aria-disabled')).toBe('true');
    expect(lockedTab.textContent).toContain('未开放');
    await click(lockedTab);
    expect(byTestId('wp9-chain-detail-doumuyuanjun')).toBeNull();
    expect(byTestId('wp9-chain-detail-guanyu')).not.toBeNull();

    const openTab = byTestId('wp9-chain-yangjian') as HTMLButtonElement;
    expect(openTab.disabled).toBe(false);
    await click(openTab);
    expect(byTestId('wp9-chain-detail-yangjian')).not.toBeNull();
    expect(byTestId('wp9-chain-detail-guanyu')).toBeNull();
    // ref: general_templates id=247 真名「二郎真君」
    expect(container.textContent).toContain('二郎真君任务201');
  });

  it('Q-02：requiresBattle 步骤只提供幻境入口并打开 orange-fairy 模态；无假战斗按钮', async () => {
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-02 假战斗 challenge 按钮下线
    mocks.generalQuests.mockResolvedValue(generalState());
    await render(<Wp9OrangeQuestSection />);

    expect(container.textContent).not.toContain('战斗推进');
    const entry = byTestId('wp9-fairy-entry-101');
    expect(entry).not.toBeNull();
    expect(entry!.textContent).toContain('前往幻境挑战');
    await click(entry);
    const opened = useUiStore
      .getState()
      .modalStack.find((modal) => modal.type === 'orange-fairy');
    expect(opened).toBeDefined();
    // ref: 审计 P2-4——quest.campaignId 由服务端 general_quest_conditions type3 param0 透出，深链携带进模态
    expect(opened).toMatchObject({ type: 'orange-fairy', initialCampaignId: 258 });
    expect(mocks.generalQuestAction).not.toHaveBeenCalled();
  });

  it('P2-4：深链进入 FairySelectUI 时高亮并滚动定位目标战役卡片（其余战役不高亮）', async () => {
    // ref: 审计 P2-4——任务面板 requiresBattle 入口携带目标 campaignId，幻境面板定位目标战役
    let scrolledTarget: Element | null = null;
    const scrollSpy = vi.fn(function (this: Element) {
      scrolledTarget = this;
    });
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    try {
      const api = { getState: vi.fn(), challengeNode: mocks.challengeNode, claimChest: mocks.claimChest };
      await render(
        <FairySelectUI
          api={api}
          initialState={fairyState()}
          initialCampaignId={258}
          onClose={() => undefined}
        />,
      );
      const target = byTestId('fairy-campaign-258');
      expect(target).not.toBeNull();
      expect(target!.getAttribute('data-highlighted')).toBe('true');
      expect(target!.getAttribute('aria-current')).toBe('true');
      expect(byTestId('fairy-campaign-259')!.getAttribute('data-highlighted')).toBeNull();
      expect(scrollSpy).toHaveBeenCalled();
      expect(scrolledTarget).toBe(target);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });

  it('领取奖励调用 claim 并刷新玩家状态；按钮文案回到已领取', async () => {
    const initial = generalState();
    mocks.generalQuests.mockResolvedValue(initial);
    const after = generalState();
    after.quests = after.quests.map((quest) =>
      quest.id === 102 ? { ...quest, status: 'claimed', claimed: true } : quest,
    );
    mocks.generalQuestAction.mockResolvedValue({
      quest: { ...initial.quests[1]!, status: 'claimed', claimed: true },
      won: null,
      battleReport: null,
      rewards: [],
      unappliedRewards: [],
      unlockedHeroTemplateId: null,
      reputationGained: 1500,
      state: after,
    });
    await render(<Wp9OrangeQuestSection />);

    const claimButton = [...container.querySelectorAll('button')].find((b) => b.textContent === '领取奖励');
    expect(claimButton).toBeDefined();
    await click(claimButton!);
    // ref: hero-systems.ts general-quests 领取动作；奖励入账后刷新 player/state
    expect(mocks.generalQuestAction).toHaveBeenCalledWith(102, 'claim');
    expect(mocks.fetchState).toHaveBeenCalledWith({ silent: true });
    expect(container.textContent).toContain('已领取');
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === '领取奖励')).toBe(false);
  });

  it('P-01：高级招募入口打开统一 premium-quests 模态，旧内嵌区不再渲染', async () => {
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md P-01 旧内嵌区下线，统一弹窗入口
    mocks.generalQuests.mockResolvedValue(generalState());
    await render(<Wp9OrangeQuestSection />);

    expect(byTestId('wp9-premium-chains')).toBeNull();
    expect(byTestId('wp9-purple-free-gens')).toBeNull();
    await click(byTestId('wp9-open-premium-quests'));
    expect(useUiStore.getState().modalStack.some((entry) => entry.type === 'premium-quests')).toBe(true);
  });

  it('加载失败时展示错误提示且不渲染任务区', async () => {
    mocks.generalQuests.mockRejectedValue(new Error('网络错误'));
    await render(<Wp9OrangeQuestSection />);
    expect(container.textContent).toContain('网络错误');
    expect(byTestId('wp9-quest-section')).toBeNull();
  });
});

describe('Q-04 幻境面板真实交互', () => {
  it('Q-04：三宝箱槽位状态正确，仅“可领取”可点击并调用 claimChest；已领取/未达成 disabled', async () => {
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-04 三档宝箱（星位 bit 达成 + 未领可领）
    const initial = fairyState();
    const next = {
      ...initial,
      campaigns: initial.campaigns.map((campaign) =>
        campaign.id === 258
          ? {
              ...campaign,
              chests: campaign.chests.map((chest, index) =>
                index === 0 ? { ...chest, claimed: true, claimedAt: NOW } : chest,
              ),
            }
          : campaign,
      ),
    };
    mocks.claimChest.mockResolvedValue({ state: next, rewards: [] });
    const api = {
      getState: vi.fn(),
      challengeNode: mocks.challengeNode,
      claimChest: mocks.claimChest,
    };
    await render(<FairySelectUI api={api} initialState={initial} onClose={() => undefined} />);

    const campaignCard = byTestId('fairy-campaign-258');
    expect(campaignCard).not.toBeNull();
    expect(campaignCard!.textContent).toContain('宝箱 1 · 可领取');
    expect(campaignCard!.textContent).toContain('宝箱 2 · 已领取');
    expect(campaignCard!.textContent).toContain('宝箱 3 · 未达成');

    const claimable = byTestId('fairy-chest-258-0') as HTMLButtonElement;
    const claimed = byTestId('fairy-chest-258-1') as HTMLButtonElement;
    const unmet = byTestId('fairy-chest-258-2') as HTMLButtonElement;
    expect(claimable.disabled).toBe(false);
    expect(claimed.disabled).toBe(true);
    expect(unmet.disabled).toBe(true);

    await click(claimed);
    await click(unmet);
    expect(mocks.claimChest).not.toHaveBeenCalled();

    await click(claimable);
    expect(mocks.claimChest).toHaveBeenCalledTimes(1);
    expect(mocks.claimChest).toHaveBeenCalledWith({ campaignId: 258, chestIndex: 0 });
    expect(byTestId('fairy-notice')?.textContent).toContain('宝箱 1 领取成功');
    expect(byTestId('fairy-campaign-258')!.textContent).toContain('宝箱 1 · 已领取');
    expect((byTestId('fairy-chest-258-0') as HTMLButtonElement).disabled).toBe(true);
  });

  it('Q-04：未开放的外传/节日页签显示占位“暂未开放”；橙将链锁定提示可见', async () => {
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md Q-04 仅橙将页签开放
    const api = { getState: vi.fn(), challengeNode: mocks.challengeNode, claimChest: mocks.claimChest };
    await render(<FairySelectUI api={api} initialState={fairyState()} onClose={() => undefined} />);

    expect(byTestId('fairy-chain-locked-yangjian')).not.toBeNull();
    expect(byTestId('fairy-chain-guanyu')).not.toBeNull();

    await click(byTestId('fairy-tab-12'));
    expect(byTestId('fairy-placeholder-12')?.textContent).toContain('暂未开放');
    expect(byTestId('fairy-campaign-258')).toBeNull();

    await click(byTestId('fairy-tab-13'));
    expect(byTestId('fairy-campaign-258')).not.toBeNull();
  });
});
