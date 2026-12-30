/**
 * Wave 6C · T6C-5 帮派 Boss 与 T6C-8 高级招募任务线：客户端展示与网络契约单测。
 *
 * 约束：
 * - 不引入 jsdom / testing-library；展示层用 react-dom/server 静态渲染断言首屏状态。
 * - 回放走 mock 的 Wp15Shared.openReportReplay（复用既有 3D 战报回放），不启动 Three.js。
 * - apiRequest 用 mock 捕获路径 / 方法 / 请求体 / Zod schema。断言出处见各条 // ref:。
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GuildBossChallengeResponseSchema,
  GuildBossClaimResponseSchema,
  GuildBossRefreshResponseSchema,
  GuildBossStateResponseSchema,
  PremiumQuestActionResponseSchema,
  PremiumQuestStateResponseSchema,
  type GuildBossChallengeResponse,
  type GuildBossStateResponse,
  type PremiumQuestLineState,
  type PremiumQuestAwardKind,
  type PremiumPurpleMilestoneState,
  type PremiumQuestStateResponse,
  type PremiumQuestStep,
} from '@js/shared';

const { apiRequestMock, openReportReplayMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
  openReportReplayMock: vi.fn(),
}));

vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));
vi.mock('../ui/panels/wp15/Wp15Shared', () => ({ openReportReplay: openReportReplayMock }));

import { wave6cGuildBossApi } from '../net/wave6c-guild-boss-api';
import { premiumQuestsApi } from '../net/premium-quests-api';
import { Wp13BossSection, defaultBossReplay } from '../ui/panels/wp13/Wp13BossSection';
import { PremiumQuestPanel } from '../ui/panels/premium/PremiumQuestPanel';
import type { Wave6cGuildBossApi } from '../net/wave6c-guild-boss-api';
import type { PremiumQuestsApi } from '../net/premium-quests-api';

const FIXED_NOW = 1_700_000_000_000;

function tagOf(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const idx = html.indexOf(marker);
  if (idx < 0) return '';
  const start = html.lastIndexOf('<', idx);
  const end = html.indexOf('>', idx);
  return html.slice(start, end + 1);
}

function isDisabled(html: string, testId: string): boolean {
  return /\sdisabled(=|\s|>)/.test(tagOf(html, testId));
}

function bossState(overrides: Partial<GuildBossStateResponse> = {}): GuildBossStateResponse {
  return {
    serverTime: FIXED_NOW,
    campaignId: 1,
    campaignName: '同盟演习',
    campaignDesc: '同盟成员合力讨伐关卡 Boss',
    bossId: 1,
    bossName: '吕布',
    bossIcon: 101,
    bossRowId: 1,
    hp: 600_000,
    maxHp: 1_000_000,
    killed: false,
    validUntil: FIXED_NOW + 86_400_000,
    refreshCdSec: 3_600,
    canRefresh: false,
    nextRefreshAt: FIXED_NOW + 3_600_000,
    dailyChallenges: 3,
    remainingChallenges: 2,
    myDamage: 400_000,
    myHits: 1,
    ranks: [
      { rank: 1, playerId: 'player-b', damage: 500_000 },
      { rank: 2, playerId: 'player-a', damage: 400_000 },
    ],
    canClaim: false,
    claimed: false,
    lastRecordId: null,
    campaignIds: [1, 2],
    ...overrides,
  };
}

function step(
  index: number,
  questId: number,
  need: { label: string },
  award: {
    param: number | null;
    amount: number;
    kind: PremiumQuestAwardKind;
    label: string;
  },
  extra: Partial<PremiumQuestStep> = {},
): PremiumQuestStep {
  return {
    index,
    questId,
    needLabel: need.label,
    awardParam: award.param,
    awardAmount: award.amount,
    awardKind: award.kind,
    awardLabel: award.label,
    descId: null,
    goldCost: 0,
    goldPaid: false,
    done: false,
    ...extra,
  };
}

// 明月线 3 步（general_quests [22] start_id=1 maxstep=3 → premium_quests id 1..3）。
// ref: js-origin/extracted/tables/device/premium_quests.json id 1..3；ORIGINAL_TREASURE_REWARD_SPECS 4=铜钱/10=强化石/39=紫魂/18=声望/8=玩家经验
const MINGYUE_STEPS: PremiumQuestStep[] = [
  step(
    0, 1,
    { label: '消耗 铜钱 × 100,000' },
    { param: null, amount: 500, kind: 'resource', label: '声望 × 500' },
    { descId: 20625, goldCost: 50 },
  ),
  step(
    1, 2,
    { label: '消耗 强化石 × 200' },
    { param: null, amount: 150_000, kind: 'resource', label: '玩家经验 × 150,000' },
    { descId: 20626, goldCost: 100 },
  ),
  step(
    2, 3,
    { label: '消耗 紫魂 × 6,000' },
    { param: 211, amount: 1, kind: 'general', label: '武将 明月仙子' },
    { descId: 20627, goldCost: 1600 },
  ),
];

// 赵云线 5 步（general_quests [69] start_id=4 maxstep=5 → premium_quests id 4..8）。
// ref: premium_quests id4 need255×70/gold500；id5 无 need_treasure/progress69/gold500；id6 need10×3000/gold1000；
// id7 need40×2000/award255/gold2000；id8 need255×70/award_param234/gold_cost 缺省（元宝档禁用）
const ZHAOYUN_STEPS: PremiumQuestStep[] = [
  step(
    0, 4,
    { label: '玩家等级达到 70 级（不消耗资源）' },
    { param: null, amount: 1000, kind: 'resource', label: '声望 × 1,000' },
    { descId: 20855, goldCost: 500 },
  ),
  step(
    1, 5,
    { label: '拥有武将 赵云（模板 69）' },
    { param: null, amount: 1000, kind: 'resource', label: '声望 × 1,000' },
    { descId: 20856, goldCost: 500 },
  ),
  step(
    2, 6,
    { label: '消耗 强化石 × 3,000' },
    { param: null, amount: 5000, kind: 'resource', label: '声望 × 5,000' },
    { descId: 20857, goldCost: 1000 },
  ),
  step(
    3, 7,
    { label: '消耗 橙魂 × 2,000' },
    { param: null, amount: 0, kind: 'none', label: '无（原版空奖励）' },
    { descId: 20858, goldCost: 2000 },
  ),
  step(
    4, 8,
    { label: '完成前置步骤（无需额外条件）' },
    { param: 234, amount: 1, kind: 'general', label: '武将 赵子龙' },
  ),
];

// ref: 2026-12-29 重导真源 premium_purple_gens：{num1,type9,amount10}/{num2,type10,amount100}/{num3,type30,amount1000}
function milestoneState(
  overrides: Partial<PremiumPurpleMilestoneState> = {},
): PremiumPurpleMilestoneState {
  const claimedTiers = overrides.claimedTiers ?? 0;
  const tiers = [
    { num: 1, type: 9, typeLabel: '灵兽仙果', amount: 10 },
    { num: 2, type: 10, typeLabel: '强化石', amount: 100 },
    { num: 3, type: 30, typeLabel: '铭石', amount: 1000 },
  ].map((tier) => ({
    ...tier,
    claimed: tier.num <= claimedTiers,
    claimedAt: tier.num <= claimedTiers ? FIXED_NOW : 0,
  }));
  const next = tiers.find((tier) => !tier.claimed) ?? null;
  const ownedEligibleGenerals = overrides.ownedEligibleGenerals ?? 3;
  const totalTiers = overrides.totalTiers ?? tiers.length;
  return {
    ownedEligibleGenerals,
    claimedTiers,
    totalTiers,
    nextNum: next?.num ?? null,
    nextTypeLabel: next?.typeLabel ?? null,
    nextAmount: next?.amount ?? 0,
    canClaim: next !== null && ownedEligibleGenerals > claimedTiers,
    allClaimed: claimedTiers >= totalTiers,
    tiers,
    ...overrides,
  };
}

function emptyMilestone(): PremiumPurpleMilestoneState {
  return {
    ownedEligibleGenerals: 0,
    claimedTiers: 0,
    totalTiers: 0,
    nextNum: null,
    nextTypeLabel: null,
    nextAmount: 0,
    canClaim: false,
    allClaimed: false,
    tiers: [],
  };
}

function markProgress(steps: PremiumQuestStep[], currentStep: number, goldPaidIndex = -1): PremiumQuestStep[] {
  return steps.map((step, index) => ({
    ...step,
    done: index < currentStep,
    goldPaid: index === goldPaidIndex,
  }));
}

function lineState(
  line: 'mingyue' | 'zhaoyun',
  overrides: Partial<PremiumQuestLineState> = {},
): PremiumQuestLineState {
  const isMingyue = line === 'mingyue';
  const base = isMingyue
    ? {
        line,
        title: '明月',
        generalName: '明月',
        generalTemplateId: 22,
        steps: MINGYUE_STEPS,
        currentStep: 1,
      }
    : {
        line,
        title: '赵云',
        generalName: '赵云',
        generalTemplateId: 69,
        steps: ZHAOYUN_STEPS,
        currentStep: 3,
      };
  const currentStep = overrides.currentStep ?? base.currentStep;
  const steps = (overrides.steps ?? base.steps).map((step, index) => ({
    ...step,
    done: index < currentStep,
  }));
  const completed = overrides.completed ?? currentStep >= steps.length;
  return {
    line: overrides.line ?? base.line,
    title: overrides.title ?? base.title,
    generalName: overrides.generalName ?? base.generalName,
    generalTemplateId: overrides.generalTemplateId ?? base.generalTemplateId,
    steps,
    currentStep,
    completed,
  };
}

function premiumState(overrides: Partial<PremiumQuestStateResponse> = {}): PremiumQuestStateResponse {
  return {
    serverTime: FIXED_NOW,
    lines: [lineState('mingyue'), lineState('zhaoyun')],
    purpleMilestone: milestoneState(),
    ...overrides,
  };
}

function stubBossApi(overrides: Partial<Wave6cGuildBossApi> = {}): Wave6cGuildBossApi {
  return {
    getState: vi.fn().mockReturnValue(new Promise(() => {})),
    challenge: vi.fn().mockReturnValue(new Promise(() => {})),
    claim: vi.fn().mockReturnValue(new Promise(() => {})),
    refresh: vi.fn().mockReturnValue(new Promise(() => {})),
    ...overrides,
  };
}

function stubPremiumApi(overrides: Partial<PremiumQuestsApi> = {}): PremiumQuestsApi {
  return {
    getState: vi.fn().mockReturnValue(new Promise(() => {})),
    advance: vi.fn().mockReturnValue(new Promise(() => {})),
    gold: vi.fn().mockReturnValue(new Promise(() => {})),
    claim: vi.fn().mockReturnValue(new Promise(() => {})),
    ...overrides,
  };
}

beforeEach(() => {
  apiRequestMock.mockReset();
  openReportReplayMock.mockReset();
  apiRequestMock.mockResolvedValue({});
});

describe('Wp13BossSection · 帮派 Boss 展示与按钮态', () => {
  it('BOSS 存活未击杀：血量条/剩余次数/我的伤害/排名/奖励预览齐全，挑战可点，领奖与刷新禁用', () => {
    const html = renderToStaticMarkup(
      <Wp13BossSection initialState={bossState()} api={stubBossApi()} />,
    );
    // ref: TASK-T6C-5 state 返回共享血量/次数/排名；GuildBossStateResponseSchema
    expect(html).toContain('data-testid="boss-hp-text"');
    expect(html).toContain('600,000 / 1,000,000');
    // ref: 血量条语义 role=progressbar + aria-valuenow=hp
    expect(tagOf(html, 'boss-hp-bar')).toContain('role="progressbar"');
    expect(tagOf(html, 'boss-hp-bar')).toContain('aria-valuenow="600000"');
    expect(tagOf(html, 'boss-hp-bar')).toContain('aria-valuemax="1000000"');
    // ref: GuildBossStateResponseSchema.remainingChallenges / dailyChallenges
    expect(tagOf(html, 'boss-remaining')).not.toBe('');
    expect(html).toContain('2 / 3');
    // ref: state.myDamage / myHits（GuildBossStateResponseSchema 字段原值）
    expect(html).toContain('400,000');
    expect(html).toMatch(/data-testid="boss-my-hits"[^>]*>1</);
    // ref: 排名按服务端采集的伤害排序（rank 1 = player-b 500,000）
    expect(html).toContain('data-testid="boss-rank-1"');
    expect(html).toContain('data-testid="boss-rank-2"');
    expect(html.indexOf('player-b')).toBeLessThan(html.indexOf('player-a'));
    // ref: GuildBossStateResponseSchema.canClaim / T6C-5 未击杀且未过期时不可领奖 → 前端按 canClaim=false 禁用领奖
    expect(isDisabled(html, 'boss-challenge-btn')).toBe(false);
    expect(isDisabled(html, 'boss-claim-btn')).toBe(true);
    expect(html).toContain('领取讨伐奖励');
    // ref: GuildBossStateResponseSchema.canRefresh（T6C-5 refresh 校验冷却与有效期）；此处 canRefresh=false 且 nextRefreshAt 未到 → 刷新禁用并提示冷却
    expect(isDisabled(html, 'boss-refresh-btn')).toBe(true);
    expect(html).toContain('刷新冷却中，约 1 小时 0 分 后可刷新。');
    expect(html).not.toContain('boss-killed-badge');
  });

  it('BOSS 已击杀且可领奖：击杀徽标出现，挑战禁用、领奖可用，血量归零', () => {
    const html = renderToStaticMarkup(
      <Wp13BossSection
        initialState={bossState({ hp: 0, killed: true, canClaim: true })}
        api={stubBossApi()}
      />,
    );
    // ref: T6C-5「血量归零标记击杀」；GuildBossStateResponseSchema.killed
    expect(html).toContain('data-testid="boss-killed-badge"');
    expect(html).toContain('0 / 1,000,000');
    // ref: GuildBossStateResponseSchema.killed/canClaim；T6C-5 已击杀后挑战禁用、进入可领奖状态
    expect(isDisabled(html, 'boss-challenge-btn')).toBe(true);
    expect(isDisabled(html, 'boss-claim-btn')).toBe(false);
  });

  it('已领取奖励：领奖按钮禁用并显示「奖励已领取」', () => {
    const html = renderToStaticMarkup(
      <Wp13BossSection
        initialState={bossState({ hp: 0, killed: true, canClaim: false, claimed: true })}
        api={stubBossApi()}
      />,
    );
    // ref: T6C-5 claim 幂等（guild_boss_claims 唯一键），重复拒绝；前端据 state.claimed 置灰
    expect(isDisabled(html, 'boss-claim-btn')).toBe(true);
    expect(html).toContain('奖励已领取');
    expect(html).not.toContain('领取讨伐奖励');
  });

  it('今日挑战次数耗尽：挑战按钮禁用并提示次数用完', () => {
    const html = renderToStaticMarkup(
      <Wp13BossSection
        initialState={bossState({ remainingChallenges: 0 })}
        api={stubBossApi()}
      />,
    );
    // ref: T6C-5 challenge 每日次数上限；GuildBossStateResponseSchema.remainingChallenges
    expect(isDisabled(html, 'boss-challenge-btn')).toBe(true);
    expect(html).toContain('今日挑战次数已用完');
  });

  it('活动过期且可刷新：挑战禁用、刷新可用并提示可刷新演习', () => {
    const html = renderToStaticMarkup(
      <Wp13BossSection
        initialState={bossState({
          serverTime: FIXED_NOW + 90_000_000,
          validUntil: FIXED_NOW + 86_400_000,
          canRefresh: true,
          nextRefreshAt: FIXED_NOW + 90_000_000,
        })}
        api={stubBossApi()}
      />,
    );
    // ref: T6C-5 refresh 校验冷却与有效期；GuildBossStateResponseSchema.canRefresh=true 表示服务端已放行刷新
    expect(isDisabled(html, 'boss-challenge-btn')).toBe(true);
    expect(isDisabled(html, 'boss-refresh-btn')).toBe(false);
    expect(html).toContain('过期');
    expect(html).toContain('BOSS 已击败或活动到期，可刷新演习。');
  });

  it('加载态：未预置状态时不渲染主体，显示加载占位', () => {
    const html = renderToStaticMarkup(<Wp13BossSection api={stubBossApi()} />);
    // ref: 任务单前端「空/加载/错误/禁用态」
    expect(html).toContain('data-testid="boss-loading"');
    expect(html).not.toContain('data-testid="boss-hp-bar"');
    expect(html).not.toContain('data-testid="boss-challenge-btn"');
  });

  it('空态与错误态：无活动数据时可重试；预置错误信息显示错误横幅', () => {
    const empty = renderToStaticMarkup(
      <Wp13BossSection initialState={null} api={stubBossApi()} />,
    );
    expect(empty).toContain('data-testid="boss-empty"');
    expect(empty).toContain('data-testid="boss-retry"');
    expect(isDisabled(empty, 'boss-retry')).toBe(false);

    const failed = renderToStaticMarkup(
      <Wp13BossSection initialState={null} initialError="尚未加入帮派" api={stubBossApi()} />,
    );
    expect(failed).toContain('尚未加入帮派');
    expect(failed).toContain('data-testid="boss-retry"');

    const banner = renderToStaticMarkup(
      <Wp13BossSection initialState={bossState()} initialError="今日挑战次数已用完" api={stubBossApi()} />,
    );
    expect(banner).toContain('data-testid="boss-error"');
    expect(banner).toContain('今日挑战次数已用完');
  });

  it('默认回放复用既有 3D 战报回放：击杀/未击杀对应 won 与标题、source=wp13', () => {
    const rewards = [{ type: 'item' as const, itemId: 100, amount: 950 }];
    const report = { battleId: 'boss-record-1' } as unknown as GuildBossChallengeResponse['report'];
    const wonResult = {
      killed: true,
      bossName: '吕布',
      rewards,
      report,
    } as unknown as GuildBossChallengeResponse;
    defaultBossReplay(wonResult);
    // ref: Wp15Shared.openReportReplay 选项契约（source:'wp13' 写入 spectate-store 供 SpectateBattleOverlay 3D 回放）
    expect(openReportReplayMock).toHaveBeenCalledTimes(1);
    expect(openReportReplayMock).toHaveBeenCalledWith(report, {
      won: true,
      title: '同盟演习 · 讨伐成功',
      opponentName: '吕布',
      source: 'wp13',
      rewards,
    });

    openReportReplayMock.mockReset();
    const lostResult = {
      killed: false,
      bossName: '吕布',
      rewards: [],
      report,
    } as unknown as GuildBossChallengeResponse;
    defaultBossReplay(lostResult);
    // ref: 未击杀时 won=false（战报回放失败态），同样走既有回放通道
    expect(openReportReplayMock).toHaveBeenCalledWith(report, {
      won: false,
      title: '同盟演习 · 战报回放',
      opponentName: '吕布',
      source: 'wp13',
      rewards: [],
    });
  });
});

describe('PremiumQuestPanel · 高级招募任务线（明月 / 赵云）与账号级紫将里程碑', () => {
  it('明月线首屏：两页签、3 步进度、语义化条件/奖励，无 raw 枚举与内部 ID 黑话', () => {
    const state = premiumState({
      lines: [lineState('mingyue', { currentStep: 1 }), lineState('zhaoyun')],
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} vipLevel={3} />,
    );
    // ref: premium_general_quests hero_gen_22 行 {quest_startid:1, quest_maxstep:3}；premium_quests id 1..3
    expect(html).toContain('data-testid="premium-line-mingyue"');
    expect(html).toContain('data-testid="premium-line-zhaoyun"');
    expect(html).toContain('data-testid="premium-line-header"');
    expect(html).toContain('明月');
    expect(tagOf(html, 'premium-progress-bar')).toContain('aria-valuenow="1"');
    expect(tagOf(html, 'premium-progress-bar')).toContain('aria-valuemax="3"');
    for (let index = 0; index < 3; index += 1) {
      expect(html).toContain(`data-testid="premium-step-${index}"`);
    }
    expect(tagOf(html, 'premium-step-0')).toContain('data-status="done"');
    expect(tagOf(html, 'premium-step-1')).toContain('data-status="current"');
    expect(tagOf(html, 'premium-step-2')).toContain('data-status="locked"');
    // ref: premium_quests id=2 need_treasure=10×200 / award_treasure=8×150000 / friendship=20 / gold_cost=100
    expect(html).toContain('条件：消耗 强化石 × 200');
    expect(html).toContain('奖励：玩家经验 × 150,000');
    expect(html).toContain('元宝领取 · 100');
    expect(isDisabled(html, 'premium-advance-btn')).toBe(false);
    expect(isDisabled(html, 'premium-gold-btn')).toBe(false);
    // ref: P1-2/P2-6 不得展示 raw 枚举编号（条件类型/奖励/类型 #N）与内部 questId
    expect(html).not.toContain('条件类型 #');
    expect(html).not.toContain('奖励 #');
    expect(html).not.toContain('类型 #');
    expect(html).not.toContain('任务 #');
    // ref: P1-2 紫将里程碑为账号级，与单条任务线是否通关解耦：明月未完成但账号可领 → 按钮可用
    expect(isDisabled(html, 'premium-claim-btn')).toBe(false);
    expect(html).toContain('领取第 1 档奖励');
    expect(html).not.toContain('data-testid="premium-claimed-badge"');
  });

  it('P0 VIP 门槛：明月需 VIP3、赵云需 VIP5；不足时元宝按钮禁用并展示门槛提示（原版 PremiumUI.cs:5854/3443/3457）', () => {
    const mingyue = premiumState({
      lines: [lineState('mingyue', { currentStep: 1 }), lineState('zhaoyun', { currentStep: 0 })],
    });
    // ref: PremiumUI.cs:5854 明月元宝按钮 VIPLEVEL >= 3
    const vip0Mingyue = renderToStaticMarkup(
      <PremiumQuestPanel initialState={mingyue} api={stubPremiumApi()} vipLevel={0} />,
    );
    expect(isDisabled(vip0Mingyue, 'premium-gold-btn')).toBe(true);
    expect(vip0Mingyue).toContain('VIP3 解锁元宝领取');
    expect(vip0Mingyue).toContain('元宝直领需要 VIP3（当前 VIP0）');
    // ref: PremiumUI.cs:3443 / :3457 赵云元宝按钮 VIPLEVEL >= 5
    const vip4Zhaoyun = renderToStaticMarkup(
      <PremiumQuestPanel
        initialState={premiumState({ lines: [lineState('mingyue'), lineState('zhaoyun', { currentStep: 1 })] })}
        initialLine="zhaoyun"
        api={stubPremiumApi()}
        vipLevel={4}
      />,
    );
    expect(isDisabled(vip4Zhaoyun, 'premium-gold-btn')).toBe(true);
    expect(vip4Zhaoyun).toContain('元宝直领需要 VIP5（当前 VIP4）');
    const vip5Zhaoyun = renderToStaticMarkup(
      <PremiumQuestPanel
        initialState={premiumState({ lines: [lineState('mingyue'), lineState('zhaoyun', { currentStep: 1 })] })}
        initialLine="zhaoyun"
        api={stubPremiumApi()}
        vipLevel={5}
      />,
    );
    expect(isDisabled(vip5Zhaoyun, 'premium-gold-btn')).toBe(false);
    expect(vip5Zhaoyun).toContain('元宝领取 · 500');
  });

  it('赵云线（initialLine=zhaoyun）：5 步进度，id5 只读进度/id7 空奖励/id8 无元宝档禁用', () => {
    const state = premiumState({
      lines: [lineState('mingyue'), lineState('zhaoyun', { currentStep: 4 })],
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} initialLine="zhaoyun" api={stubPremiumApi()} />,
    );
    // ref: premium_general_quests hero_gen_69 行 {quest_startid:4, quest_maxstep:5}；premium_quests id 4..8
    expect(html).toContain('赵云');
    expect(tagOf(html, 'premium-progress-bar')).toContain('aria-valuemax="5"');
    for (let index = 0; index < 5; index += 1) {
      expect(html).toContain(`data-testid="premium-step-${index}"`);
    }
    expect(tagOf(html, 'premium-step-4')).toContain('data-status="current"');
    // ref: premium_quests id=7 {need_treasure:40, need_amount:2000, award_treasure:255, gold_cost:2000}
    //      40 按 ORIGINAL_TREASURE_REWARD_SPECS=橙魂；award 255=原版空奖励
    expect(html).toContain('条件：消耗 橙魂 × 2,000');
    expect(html).toContain('奖励：无（原版空奖励）');
    // ref: premium_quests id=5 无 need_treasure → 只读累计进度 69（不扣进度）
    expect(html).toContain('拥有武将 赵云（模板 69）');
    // ref: premium_quests id=4/id8 need_treasure=255 need_amount=70 → 扣活动积分 70
    expect(html).toContain('玩家等级达到 70 级（不消耗资源）');
    // ref: premium_quests id=8 award_param=234 → heroes.json hero_gen_234 赵子龙
    expect(html).toContain('武将 赵子龙');
    // ref: premium_quests id=8 无 gold_cost 字段 → goldCost=0 → 元宝档禁用，推进仍可用
    expect(isDisabled(html, 'premium-gold-btn')).toBe(true);
    expect(html).toContain('该步不可元宝领取');
    expect(html).toContain('原表未配置元宝价格');
    expect(isDisabled(html, 'premium-advance-btn')).toBe(false);
    expect(html).not.toContain('条件类型 #');
    expect(html).not.toContain('奖励 #');
  });

  it('整线完成且账号里程碑可领：无当前步操作按钮，三档按新真源语义展示', () => {
    const completedLine = lineState('mingyue', { currentStep: 3 });
    const state = premiumState({ lines: [completedLine, lineState('zhaoyun')] });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: T6C-8 顺序推进（越序/超上限拒绝）与 PremiumQuestLineSchema.currentStep=steps.length 表示整线完成 → 无当前步可操作
    expect(html).not.toContain('data-testid="premium-advance-btn"');
    expect(html).not.toContain('data-testid="premium-gold-btn"');
    expect(html).toContain('本线全部 3 步已完成');
    expect(isDisabled(html, 'premium-claim-btn')).toBe(false);
    expect(html).toContain('领取第 1 档奖励');
    // ref: 2026-12-29 重导 premium_purple_gens 三档：type9×10 灵兽仙果 / type10×100 强化石 / type30×1000 铭石
    expect(html).toContain('第 1 档：灵兽仙果 × 10');
    expect(html).toContain('第 2 档：强化石 × 100');
    expect(html).toContain('第 3 档：铭石 × 1,000');
    expect(html).not.toContain('data-testid="premium-claimed-badge"');
    expect(html).not.toContain('类型 #');
  });

  it('账号级里程碑已领 1 档：跨线共用，未通关的明月线也可领取下一档（不翻倍）', () => {
    const state = premiumState({
      lines: [lineState('mingyue', { currentStep: 1 }), lineState('zhaoyun')],
      purpleMilestone: milestoneState({ claimedTiers: 1, ownedEligibleGenerals: 3 }),
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: P1-2 账号级 claims premium_purple_gen 已领 1 档，拥将数 3>1 → 可领第 2 档
    expect(html).toContain('data-testid="premium-claimed-badge"');
    expect(html).toContain('已领 1/3');
    expect(tagOf(html, 'premium-purple-tier-1')).toContain('data-claimed="true"');
    expect(tagOf(html, 'premium-purple-tier-2')).toContain('data-claimed="false"');
    expect(isDisabled(html, 'premium-claim-btn')).toBe(false);
    expect(html).toContain('领取第 2 档奖励');
    expect(html).toContain('账号级每档仅一次，明月/赵云两线共用');
    expect(html).not.toContain('类型 #');
  });

  it('三档全部领取：永久拒绝，按钮禁用并说明不可重复领取', () => {
    const completedLine = lineState('mingyue', { currentStep: 3 });
    const state = premiumState({
      lines: [completedLine, lineState('zhaoyun')],
      purpleMilestone: milestoneState({ claimedTiers: 3, ownedEligibleGenerals: 5 }),
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: P1-2 三档领完永久拒绝（原版 CSPremiumGen_0x338 逐档轮次上限 totalTiers）
    expect(isDisabled(html, 'premium-claim-btn')).toBe(true);
    expect(html).toContain('紫将里程碑奖励已全部领取');
    expect(html).toContain('已领 3/3');
    expect(html).toContain('全部 3 档里程碑奖励已领取，不可重复领取。');
    expect(tagOf(html, 'premium-purple-tier-3')).toContain('data-claimed="true"');
  });

  it('拥将数不大于已领档位：不可领取下一档，提示当前拥有数与已领数', () => {
    const state = premiumState({
      purpleMilestone: milestoneState({ claimedTiers: 1, ownedEligibleGenerals: 1 }),
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: P1-2 / P-04 解锁条件 = 金将及以上武将数（GOLD/RED/GOD，原版 color>=4）> 已领档位数；1 不大于 1 → 拒绝领取
    expect(isDisabled(html, 'premium-claim-btn')).toBe(true);
    expect(html).toContain('暂不可领取紫将里程碑奖励');
    expect(html).toContain('当前已领 1 档');
    expect(html).toContain('拥有金将及以上武将 1 名');
    expect(html).not.toContain('紫品及以上');
  });

  it('P2-10 明月线被服务端按拥有 22 同源族过滤后：仅剩 zhaoyun 时面板回退到首条可用线，不渲染 mingyue 页签', () => {
    const state = premiumState({
      lines: [lineState('zhaoyun', { currentStep: 1 })],
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: PremiumUI.cs:4933-4944 checkMingyue（未持有 22 同源族不开放明月入口）；state.lines 过滤后仅余 zhaoyun
    expect(html).not.toContain('data-testid="premium-line-mingyue"');
    expect(html).toContain('data-testid="premium-line-zhaoyun"');
    expect(html).toContain('data-testid="premium-step-4"');
    expect(html).toContain('赵云');
    expect(html).toContain('入口 69 赵云、最高可得 234 赵子龙');
  });

  it('沉没元宝领取记录展示：已用元宝完成的步骤带「元宝领取」标记', () => {
    const steps = markProgress(MINGYUE_STEPS, 2, 1);
    const state = premiumState({
      lines: [lineState('mingyue', { steps, currentStep: 2, completed: false }), lineState('zhaoyun')],
    });
    const html = renderToStaticMarkup(
      <PremiumQuestPanel initialState={state} api={stubPremiumApi()} />,
    );
    // ref: PremiumQuestStepSchema.goldPaid（player_premium_quests.gold_paid）
    expect(tagOf(html, 'premium-step-1')).toContain('data-status="done"');
    expect(html).toContain('元宝领取');
  });

  it('加载态 / 空态 / 错误态：未预置状态显示加载；无线索显示空态与重试；预置错误显示横幅', () => {
    const loading = renderToStaticMarkup(<PremiumQuestPanel api={stubPremiumApi()} />);
    // ref: 任务单前端「空/加载/错误/禁用态」
    expect(loading).toContain('data-testid="premium-loading"');
    expect(loading).not.toContain('data-testid="premium-line-header"');
    expect(loading).not.toContain('data-testid="premium-step-0"');

    const emptyState: PremiumQuestStateResponse = {
      serverTime: FIXED_NOW,
      lines: [],
      purpleMilestone: emptyMilestone(),
    };
    const empty = renderToStaticMarkup(
      <PremiumQuestPanel initialState={emptyState} api={stubPremiumApi()} />,
    );
    expect(empty).toContain('data-testid="premium-empty"');
    expect(empty).toContain('data-testid="premium-retry"');
    expect(isDisabled(empty, 'premium-retry')).toBe(false);

    const failed = renderToStaticMarkup(
      <PremiumQuestPanel
        initialState={emptyState}
        initialError="任务线配置缺失"
        api={stubPremiumApi()}
      />,
    );
    expect(failed).toContain('任务线配置缺失');

    const banner = renderToStaticMarkup(
      <PremiumQuestPanel initialState={premiumState()} initialError="元宝不足" api={stubPremiumApi()} />,
    );
    expect(banner).toContain('data-testid="premium-error"');
    expect(banner).toContain('元宝不足');
  });
});
describe('Wave 6C 客户端网络层 · 路径 / 方法 / 请求体 / Zod Schema', () => {
  it('帮派 Boss：state GET，challenge/claim/refresh POST 且绑定共享 Schema', async () => {
    await wave6cGuildBossApi.getState();
    // ref: T6C-5 端点 GET /guild/boss/state + GuildBossStateResponseSchema
    expect(apiRequestMock).toHaveBeenNthCalledWith(1, '/guild/boss/state', {
      schema: GuildBossStateResponseSchema,
    });

    await wave6cGuildBossApi.challenge({ campaignId: 2 });
    // ref: T6C-5 端点 POST /guild/boss/challenge + GuildBossChallengeResponseSchema
    expect(apiRequestMock).toHaveBeenNthCalledWith(2, '/guild/boss/challenge', {
      method: 'POST',
      body: { campaignId: 2 },
      schema: GuildBossChallengeResponseSchema,
    });

    await wave6cGuildBossApi.claim(1);
    // ref: T6C-5 端点 POST /guild/boss/claim + GuildBossClaimResponseSchema
    expect(apiRequestMock).toHaveBeenNthCalledWith(3, '/guild/boss/claim', {
      method: 'POST',
      body: { campaignId: 1 },
      schema: GuildBossClaimResponseSchema,
    });

    await wave6cGuildBossApi.claim();
    expect(apiRequestMock).toHaveBeenNthCalledWith(4, '/guild/boss/claim', {
      method: 'POST',
      body: {},
      schema: GuildBossClaimResponseSchema,
    });

    await wave6cGuildBossApi.refresh();
    // ref: T6C-5 端点 POST /guild/boss/refresh + GuildBossRefreshResponseSchema
    expect(apiRequestMock).toHaveBeenNthCalledWith(5, '/guild/boss/refresh', {
      method: 'POST',
      body: {},
      schema: GuildBossRefreshResponseSchema,
    });
  });

  it('高级招募任务线：state GET，advance/gold/claim 按线 POST 且绑定共享 Schema', async () => {
    await premiumQuestsApi.getState();
    // ref: T6C-8 端点 GET /premium-quests/state + PremiumQuestStateResponseSchema
    expect(apiRequestMock).toHaveBeenNthCalledWith(1, '/premium-quests/state', {
      schema: PremiumQuestStateResponseSchema,
    });

    for (const line of ['mingyue', 'zhaoyun'] as const) {
      for (const action of ['advance', 'gold'] as const) {
        apiRequestMock.mockClear();
        await premiumQuestsApi[action](line);
        // ref: P-01 端点 POST /premium-quests/:line/{advance,gold} + PremiumQuestActionResponseSchema
        expect(apiRequestMock).toHaveBeenCalledWith(`/premium-quests/${line}/${action}`, {
          method: 'POST',
          body: {},
          schema: PremiumQuestActionResponseSchema,
        });
      }
      apiRequestMock.mockClear();
      await premiumQuestsApi.claim(line);
      // ref: P-04 账号级里程碑统一调用 POST /premium-quests/claim
      expect(apiRequestMock).toHaveBeenCalledWith('/premium-quests/claim', {
        method: 'POST',
        body: {},
        schema: PremiumQuestActionResponseSchema,
      });
    }
  });
});
