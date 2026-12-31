/**
 * PARITY-F01 名将试炼前端验收：面板展示、解锁门槛、主界面泊位真实入口（GameplayMenuDock → ui-store → ModalHost）。
 * 期望值来自 trial_battle_bonuss / server_open_trial_awards 原表字面值与 TrialUI.cs 行号证据。
 */
import { createElement } from 'react';
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrialCampaignResponse, TrialStateResponse } from '@js/shared';
import { useAuthStore } from '../stores/auth-store';
import { usePlayerStore } from '../stores/player-store';
import { useSocialStore } from '../stores/social-store';
import { useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { ModalHost } from '../ui/overlays/ModalHost';
import {
  TRIAL_UNLOCK_LEVEL,
  TrialDockButtonView,
  TrialPanelView,
  handleTrialDockClick,
  isTrialUnlocked,
} from '../ui/panels/trial/TrialPanel';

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
    { idtroop: 3, name: '主将', difficulty: 5, ratio: 1, finished: true, armys: [{ location: 3, captain: true, armyName: '骁将', heroId: 'hero_3', currentSoldiers: 0 }] },
  ],
};

function tagOf(html: string, testid: string): string {
  const start = html.indexOf(`data-testid="${testid}"`);
  if (start < 0) return '';
  const tagStart = html.lastIndexOf('<', start);
  const end = html.indexOf('>', start);
  return html.slice(tagStart, end + 1);
}

/** React SSR 输出 disabled=""；class 中的 disabled:opacity-50 不算属性。 */
function hasDisabledAttr(tag: string): boolean {
  return /\sdisabled(?=[\s>=])/.test(tag);
}

function renderPanel(overrides: Partial<Parameters<typeof TrialPanelView>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(TrialPanelView, {
      state: makeState(),
      campaign: null,
      busy: false,
      message: null,
      onSelectSlot: () => undefined,
      onBattle: () => undefined,
      onChest: () => undefined,
      onRapid: () => undefined,
      onBoss: () => undefined,
      onClaimServerOpen: () => undefined,
      vipLevel: 0,
      onBack: () => undefined,
      onClose: () => undefined,
      ...overrides,
    }),
  );
}

function resetStores(): void {
  useUiStore.setState({ modalStack: [], gameplayMenuOpen: false, worldChatOpen: false, toasts: [] });
  useAuthStore.setState({ isAuthenticated: false, token: null, status: 'idle' });
  usePlayerStore.setState({ snapshot: makePlayerState({ level: 10 }), status: 'ready', error: null });
  useSocialStore.setState({ messages: [], loaded: true, loading: false, sending: false });
}

afterEach(() => {
  useUiStore.getState().closeAllModals();
  resetStores();
  Object.assign(useUiStore.getInitialState(), useUiStore.getState());
});

describe('PARITY-F01 名将试炼面板', () => {
  it('渲染当前层/试炼体力/宝箱进度/开服嘉奖与 5 槽解锁状态（原表字面值）', () => {
    const html = renderPanel();
    // ref: TrialUI.cs:135-168 5 槽解锁位；任务单 §六.3 初始 curLevel=1、stamina=4
    expect(html).toContain('data-testid="trial-panel"');
    expect(html).toContain('名将试炼');
    expect(html).toContain('第 1 层');
    expect(html).toContain('试炼体力 4/4');
    expect(html).toContain('经验宝箱 0/5');
    expect(html).toContain('可挑战');
    expect(html).toContain('未解锁');
    // ref: trial_battle_bonuss 第 1 行 exp='4*l*5*l'(l=1→20)、enchant '3~7'、money '100*l+3600~200*l+7200'、fruit '5~15'、stone '0~0'
    expect(html).toContain('经验 20');
    expect(html).toContain('银采石镐 3~7');
    expect(html).toContain('钱币 100*l+3600~200*l+7200');
    expect(html).toContain('金币 5~15');
    // ref: server_open_trial_awards day 1 → 100000；未完成 5 层前显示未达成而非误报已领取
    expect(html).toContain('第1天 100000 经验');
    expect(html).toContain('未达成');
    // ref: TrialUI.cs:135-168 未解锁槽按钮禁用、已解锁槽可点
    const slot0Tag = tagOf(html, 'trial-slot-0');
    const slot1Tag = tagOf(html, 'trial-slot-1');
    expect(hasDisabledAttr(slot0Tag)).toBe(false);
    expect(hasDisabledAttr(slot1Tag)).toBe(true);
  });

  it('战役视图展示 3 支部队敌军剩余兵力：已击败禁用挑战、未击败可挑战', () => {
    const html = renderPanel({ campaign: CAMPAIGN });
    expect(html).toContain('data-testid="trial-campaign"');
    expect(html).toContain('剩余 200');
    expect(html).toContain('剩余 120');
    expect(html).toContain('已击败');
    expect(hasDisabledAttr(tagOf(html, 'trial-battle-1'))).toBe(false);
    // ref: TrialLevelUI.cs:231 仅允许按顺序挑战下一支未击败 troop，第二支在第一支未击败时禁用
    expect(hasDisabledAttr(tagOf(html, 'trial-battle-2'))).toBe(true);
    expect(hasDisabledAttr(tagOf(html, 'trial-battle-3'))).toBe(true);
    const afterFirst = renderPanel({
      campaign: { ...CAMPAIGN, troops: CAMPAIGN.troops.map((troop, index) => (index === 0 ? { ...troop, finished: true } : troop)) },
    });
    expect(hasDisabledAttr(tagOf(afterFirst, 'trial-battle-1'))).toBe(true);
    expect(hasDisabledAttr(tagOf(afterFirst, 'trial-battle-2'))).toBe(false);
    expect(hasDisabledAttr(tagOf(afterFirst, 'trial-battle-3'))).toBe(true);
  });

  it('5 档宝箱领满后宝箱与快速通关按钮禁用（原版 chest_got 上限 5）', () => {
    const html = renderPanel({ state: makeState({ chestGot: 5 }) });
    expect(html).toContain('经验宝箱 5/5');
    const chestBtn = tagOf(html, 'trial-chest-button');
    const rapidBtn = tagOf(html, 'trial-rapid-button');
    expect(hasDisabledAttr(chestBtn)).toBe(true);
    expect(hasDisabledAttr(rapidBtn)).toBe(true);
  });

  it('当前层未通关时领箱禁用；VIP<4 快速通关禁用，VIP4 且历史宝箱已领/当前层可通关时启用', () => {
    // ref: TrialUI.cs:396 仅 chest_got < cur_level - 1 可领箱
    const lockedChest = renderPanel({ state: makeState({ curLevel: 1, chestGot: 0 }), vipLevel: 4 });
    expect(hasDisabledAttr(tagOf(lockedChest, 'trial-chest-button'))).toBe(true);
    expect(hasDisabledAttr(tagOf(lockedChest, 'trial-rapid-button'))).toBe(false);
    // 快速通关同时结算当前层宝箱并推进层数：chestGot < curLevel - 1 时需先领历史宝箱，避免档位与层数错位
    const gapChest = renderPanel({ state: makeState({ curLevel: 2, chestGot: 0 }), vipLevel: 4 });
    expect(hasDisabledAttr(tagOf(gapChest, 'trial-chest-button'))).toBe(false);
    expect(hasDisabledAttr(tagOf(gapChest, 'trial-rapid-button'))).toBe(true);
    // ref: TrialUI.cs:140-165 VIPLEVEL < 4 不显示快速通关
    const lowVip = renderPanel({ state: makeState({ curLevel: 2, chestGot: 0 }), vipLevel: 3 });
    expect(hasDisabledAttr(tagOf(lowVip, 'trial-chest-button'))).toBe(false);
    expect(hasDisabledAttr(tagOf(lowVip, 'trial-rapid-button'))).toBe(true);
    // ref: TrialUI.cs:149-158 VIP4 扣 40 元宝、VIP5 免费
    const vip4 = renderPanel({ state: makeState({ curLevel: 2, chestGot: 1 }), vipLevel: 4 });
    expect(vip4).toContain('40 元宝');
    expect(hasDisabledAttr(tagOf(vip4, 'trial-rapid-button'))).toBe(false);
    const vip5 = renderPanel({ state: makeState({ curLevel: 2, chestGot: 1 }), vipLevel: 5 });
    expect(vip5).toContain('快速通关（免费）');
    expect(hasDisabledAttr(tagOf(vip5, 'trial-rapid-button'))).toBe(false);
    const claimed = renderPanel({ state: makeState({ curLevel: 2, chestGot: 2 }), vipLevel: 5 });
    expect(hasDisabledAttr(tagOf(claimed, 'trial-chest-button'))).toBe(true);
    expect(hasDisabledAttr(tagOf(claimed, 'trial-rapid-button'))).toBe(true);
  });

  it('第 5 层通关后显示 BOSS 面板（冷却/已击杀禁用），开服嘉奖资格可独立领取', () => {
    // ref: TrialUI.cs:225-247 cur_level > 5 显示 BOSS 面板
    const ready = renderPanel({
      state: makeState({ curLevel: 6, chestGot: 5, serverOpen: { day: 1, exp: 100000, claimable: true, qualified: true, claimed: false } }),
    });
    expect(ready).toContain('data-testid="trial-boss-panel"');
    expect(hasDisabledAttr(tagOf(ready, 'trial-boss-button'))).toBe(false);
    expect(hasDisabledAttr(tagOf(ready, 'trial-server-open-claim'))).toBe(false);
    const cooling = renderPanel({
      state: makeState({ curLevel: 6, chestGot: 5, boss: { id: 125, killed: false, cd: 60, loseTimes: 1 } }),
    });
    expect(cooling).toContain('冷却 60 秒');
    expect(hasDisabledAttr(tagOf(cooling, 'trial-boss-button'))).toBe(true);
    const killed = renderPanel({
      state: makeState({ curLevel: 6, chestGot: 5, boss: { id: 125, killed: true, cd: 0, loseTimes: 0 } }),
    });
    expect(killed).toContain('今日已击杀');
    expect(hasDisabledAttr(tagOf(killed, 'trial-boss-button'))).toBe(true);
  });

  it('加载失败/未就绪时给出中文提示不渲染假数据', () => {
    const html = renderPanel({ state: null, message: '读取名将试炼失败' });
    expect(html).toContain('读取名将试炼失败');
    expect(html).not.toContain('试炼体力');
  });
});

describe('PARITY-F01 名将试炼主界面真实入口（GameplayMenuDock → ui-store → ModalHost）', () => {
  it('解锁等级判断：Lv.9 未解锁禁用并提示 Lv.10，Lv.10 可点', () => {
    // ref: activitys.json id=14 cond_param=10（uiButtonId=44）解锁门槛按主公等级 10
    expect(TRIAL_UNLOCK_LEVEL).toBe(10);
    expect(isTrialUnlocked(9)).toBe(false);
    expect(isTrialUnlocked(10)).toBe(true);
    const lockedHtml = renderToStaticMarkup(createElement(TrialDockButtonView, { locked: true, requiredLevel: 10, onOpen: () => undefined }));
    expect(hasDisabledAttr(tagOf(lockedHtml, 'trial-dock-button'))).toBe(true);
    expect(lockedHtml).toContain('Lv.10');
    expect(lockedHtml).toContain('主公达到 Lv.10 解锁名将试炼');
    const openHtml = renderToStaticMarkup(createElement(TrialDockButtonView, { locked: false, requiredLevel: 10, onOpen: () => undefined }));
    expect(hasDisabledAttr(tagOf(openHtml, 'trial-dock-button'))).toBe(false);
    expect(openHtml).toContain('名将试炼');
  });

  it('未解锁时入口守卫拒绝打开、不写 modalStack；解锁后打开真实 ModalHost 渲染名将试炼面板', async () => {
    resetStores();
    expect(handleTrialDockClick(false)).toBe(false);
    expect(useUiStore.getState().modalStack).toHaveLength(0);
    expect(handleTrialDockClick(true)).toBe(true);
    const stack = useUiStore.getState().modalStack;
    expect(stack.map((m) => m.type)).toEqual(['trial']);
    // useSyncExternalStore 的 SSR 快照读 getInitialState，需同步当前状态（同 heaven-panel.test.tsx:274-300）
    Object.assign(useUiStore.getInitialState(), useUiStore.getState());
    const stream = await renderToReadableStream(createElement(ModalHost));
    await stream.allReady;
    const html = await new Response(stream).text();
    // ref: 名将试炼使用 MODAL_SIZE + 标准玻璃卡片弹窗外壳，不透明全屏壳会让面板漂浮在 HUD 上
    expect(html).toContain('aria-label="名将试炼"');
    expect(html).toContain('aria-label="关闭名将试炼"');
    expect(html).toContain('data-testid="trial-panel"');
    expect(html).toContain('glass-card-strong');
  });

  it('GameplayMenuDock 渲染名将试炼泊位按钮：Lv.9 禁用、Lv.10 可用（外层主界面容器可达）', () => {
    resetStores();
    // 名将试炼泊位位于主界面玩法抽屉底部（与 FormationCoreDockButton 同层，open=true 展开可见）
    const lockedDock = renderToStaticMarkup(createElement(GameplayMenuDock, { open: true, playerLevel: 9 }));
    const lockedBtn = tagOf(lockedDock, 'trial-dock-button');
    expect(lockedBtn.length).toBeGreaterThan(0);
    expect(hasDisabledAttr(lockedBtn)).toBe(true);
    const openDock = renderToStaticMarkup(createElement(GameplayMenuDock, { open: true, playerLevel: 10 }));
    const openBtn = tagOf(openDock, 'trial-dock-button');
    expect(openBtn.length).toBeGreaterThan(0);
    expect(hasDisabledAttr(openBtn)).toBe(false);
  });
});
