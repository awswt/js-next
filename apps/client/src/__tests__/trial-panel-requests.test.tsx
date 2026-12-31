// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TrialCampaignResponse, TrialStateResponse } from '@js/shared';

const {
  getStateMock,
  getCampaignMock,
  battleMock,
  chestMock,
  rapidMock,
  bossMock,
  claimMock,
} = vi.hoisted(() => ({
  getStateMock: vi.fn(),
  getCampaignMock: vi.fn(),
  battleMock: vi.fn(),
  chestMock: vi.fn(),
  rapidMock: vi.fn(),
  bossMock: vi.fn(),
  claimMock: vi.fn(),
}));

vi.mock('../net/trial-api', () => ({
  trialApi: {
    getState: getStateMock,
    getCampaign: getCampaignMock,
    battle: battleMock,
    chest: chestMock,
    rapid: rapidMock,
    bossBattle: bossMock,
    claimServerOpen: claimMock,
  },
}));
vi.mock('../net/wp7-shop-api', () => ({
  makeRequestId: (prefix = 'wp7') => `req-${prefix}`,
}));

import { TrialPanel } from '../ui/panels/trial/TrialPanel';
import { makePlayerState } from '../stories/fixtures/player';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';

(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeState(patch: Partial<TrialStateResponse> = {}): TrialStateResponse {
  return {
    curLevel: 1,
    trialRank: 0,
    stamina: 4,
    staminaMax: 4,
    chestGot: 0,
    boss: { id: 125, killed: false, cd: 0, loseTimes: 0 },
    slots: [
      { campaignId: 123, categoryId: 1, idcampaign: 123, idcategory: 1, name: '26~35', icon: '123', exp: 20, unlocked: true, cleared: false },
      { campaignId: 124, categoryId: 2, idcampaign: 124, idcategory: 2, name: '36~45', icon: '124', exp: 80, unlocked: false, cleared: false },
      { campaignId: 126, categoryId: 3, idcampaign: 126, idcategory: 3, name: '46~59', icon: '126', exp: 180, unlocked: false, cleared: false },
      { campaignId: 127, categoryId: 4, idcampaign: 127, idcategory: 4, name: '60~65', icon: '127', exp: 320, unlocked: false, cleared: false },
      { campaignId: 218, categoryId: 5, idcampaign: 218, idcategory: 5, name: '66~75', icon: '218', exp: 500, unlocked: false, cleared: false },
    ],
    bonus: { level: 1, exp: 20, enchantpick: '3~7', money: '100*l+3600~200*l+7200', gold: '5~15', stone: '0~0' },
    serverOpen: { day: 1, exp: 100000, claimable: false, qualified: false, claimed: false },
    ...patch,
  };
}

const CAMPAIGN: TrialCampaignResponse = {
  campaignId: 123,
  categoryId: 1,
  name: '26~35',
  finish: false,
  troops: [
    { idtroop: 1, name: '前军', difficulty: 0, ratio: 1, finished: false, armys: [{ location: 1, captain: false, armyName: '弓卫', heroId: 'hero_1', currentSoldiers: 200 }] },
    { idtroop: 2, name: '中军', difficulty: 0, ratio: 1, finished: false, armys: [{ location: 2, captain: false, armyName: '枪卫', heroId: 'hero_2', currentSoldiers: 120 }] },
    { idtroop: 3, name: '主将', difficulty: 5, ratio: 1, finished: false, armys: [{ location: 3, captain: true, armyName: '骁将', heroId: 'hero_3', currentSoldiers: 200 }] },
  ],
};

describe('TrialPanel 写接口 requestId 注入', () => {
  const roots: Root[] = [];
  const containers: HTMLDivElement[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) act(() => root.unmount());
    for (const container of containers.splice(0)) container.remove();
    vi.clearAllMocks();
  });

  async function mount(state: TrialStateResponse) {
    getStateMock.mockResolvedValue(state);
    getCampaignMock.mockResolvedValue(CAMPAIGN);
    usePlayerStore.setState({ snapshot: makePlayerState({ level: 30, vipLevel: 6 }), status: 'ready', error: null });
    useUiStore.setState({ modalStack: [], toasts: [] });
    const container = document.createElement('div');
    document.body.appendChild(container);
    containers.push(container);
    const root = createRoot(container);
    roots.push(root);
    await act(async () => {
      root.render(<TrialPanel />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await vi.waitFor(() => expect(container.querySelector('[data-testid="trial-panel"]')).not.toBeNull());
    return container;
  }

  async function clickAndSettle(el: Element | null) {
    expect(el).not.toBeNull();
    await act(async () => {
      (el as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('挑战 / 领箱 / 快速通关 均携带 requestId', async () => {
    battleMock.mockResolvedValue({ result: 0, idtroop: 1, iswin: true, exp: 20 });
    const container1 = await mount(makeState());
    await clickAndSettle(container1.querySelector('[data-testid="trial-slot-0"]'));
    await vi.waitFor(() => expect(container1.querySelector('[data-testid="trial-battle-1"]')).not.toBeNull());
    await clickAndSettle(container1.querySelector('[data-testid="trial-battle-1"]'));
    await vi.waitFor(() => expect(battleMock).toHaveBeenCalledTimes(1));
    expect(battleMock).toHaveBeenCalledWith(expect.objectContaining({ requestId: 'req-trial_battle' }));

    chestMock.mockResolvedValue({ exp: 20, stone: 0, enchantpick: 3, money: 3600, gold: 5, operate: 0, chestGot: 1, rewards: [] });
    const container2 = await mount(makeState({ curLevel: 2, chestGot: 0 }));
    await clickAndSettle(container2.querySelector('[data-testid="trial-chest-button"]'));
    await vi.waitFor(() => expect(chestMock).toHaveBeenCalledTimes(1));
    expect(chestMock).toHaveBeenCalledWith('req-trial_chest');

    rapidMock.mockResolvedValue({ exp: 80, stone: 0, enchantpick: 3, money: 3800, gold: 5, operate: 0, chestGot: 2, rewards: [] });
    const container3 = await mount(makeState({ curLevel: 2, chestGot: 1 }));
    await clickAndSettle(container3.querySelector('[data-testid="trial-rapid-button"]'));
    await vi.waitFor(() => expect(rapidMock).toHaveBeenCalledTimes(1));
    expect(rapidMock).toHaveBeenCalledWith('req-trial_rapid');
  });

  it('BOSS 挑战 / 开服嘉奖领取 均携带 requestId 并展示晋级与奖励明细', async () => {
    bossMock.mockResolvedValue({
      result: 0, idtroop: 3, iswin: true, cooldown: 0, trialRank: 1,
      rewards: [{ type: 'PLAYER_EXP', amount: 50 }],
    });
    const container1 = await mount(makeState({ curLevel: 6, chestGot: 5 }));
    await clickAndSettle(container1.querySelector('[data-testid="trial-boss-button"]'));
    await vi.waitFor(() => expect(bossMock).toHaveBeenCalledTimes(1));
    expect(bossMock).toHaveBeenCalledWith('req-trial_boss');
    await vi.waitFor(() => expect(container1.textContent).toContain('试炼段位提升至 1'));

    claimMock.mockResolvedValue({ operate: 0, day: 1, exp: 100000, claimed: true });
    const container2 = await mount(makeState({
      serverOpen: { day: 1, exp: 100000, claimable: true, qualified: true, claimed: false },
    }));
    await clickAndSettle(container2.querySelector('[data-testid="trial-server-open-claim"]'));
    await vi.waitFor(() => expect(claimMock).toHaveBeenCalledTimes(1));
    expect(claimMock).toHaveBeenCalledWith('req-trial_server_open');
  });
});
