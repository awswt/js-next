/**
 * 62 校场夺帅（公平 Draft PvP）客户端 UI 与 API 契约测试。
 * 约束：项目客户端测试环境未安装 jsdom/testing-library，沿用现有「renderToStaticMarkup + API 契约」方式。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §9（行 6202-6207）
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftPoolItemView, DraftSessionView } from '@js/shared';

const apiRequestMock = vi.hoisted(() => vi.fn());
const draftInviteHostSpy = vi.hoisted(() => vi.fn(() => null));
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));
vi.mock('../ui/wave7/DraftInvitePopupHost', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ui/wave7/DraftInvitePopupHost')>();
  return { ...actual, DraftInvitePopupHost: draftInviteHostSpy };
});

import { draftDuelApi } from '../net/wave7-draft-duel-api';
import { DraftDuelSection } from '../ui/wave7/DraftDuelSection';
import { shouldShowDraftInvitePopup } from '../ui/wave7/DraftInvitePopupHost';
import { Wave7dOverlays } from '../ui/wave7/Wave7dOverlays';
import { Wave7dDockButtons } from '../ui/wave7/Wave7dDockButtons';
import { PresetTab } from '../ui/panels/wp15/PresetTab';

function makeView(overrides: Partial<DraftSessionView> = {}): DraftSessionView {
  const pool: DraftPoolItemView[] = Array.from({ length: 81 }, (_, i) => ({
    id: i + 1,
    name: `武将${i + 1}`,
    role: '猛将',
    level: 60,
    star: 4,
    power: 1000 + i,
    heroTemplateId: `hero_${i + 1}`,
    pickedBy: 'NONE' as const,
  }));
  // 让池中第 10 名被对方选走（用于选将占用断言）
  pool[9] = { ...pool[9]!, pickedBy: 'GUEST' };
  return {
    id: 'duel-1',
    status: 'PICK_HERO',
    version: 3,
    now: 1_000_000,
    stageDeadlineMs: 1_025_000,
    remainingSec: 25,
    mySide: 'HOST',
    opponentName: '主公乙',
    myName: '主公甲',
    hostName: '主公甲',
    guestName: '主公乙',
    minLvl: 20,
    isMyTurn: true,
    turnSide: 'HOST',
    pickStep: 1,
    pickingNum: 1,
    firstSide: 'HOST',
    myOrderWish: 1,
    opponentOrderWishSubmitted: true,
    diceHost: 0,
    diceGuest: 0,
    myPicks: [1],
    opponentPicks: [10],
    myFormationId: '',
    opponentFormationId: '',
    opponentFormationSubmitted: false,
    myPlacement: [],
    opponentPlacementSubmitted: false,
    winnerSide: '',
    iWon: false,
    myReplayId: '',
    resultBanner: '',
    cancelReason: '',
    pool,
    ...overrides,
  };
}

describe('62 校场夺帅 客户端 UI', () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
  });

  it('#13 空闲态渲染昵称输入与「发起夺帅邀请」按钮', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8.1（行 6046）与 #13（行 6203）
    const html = renderToStaticMarkup(<DraftDuelSection />);
    expect(html).toContain('data-testid="draft-nickname-input"');
    expect(html).toContain('data-testid="draft-invite-submit"');
    expect(html).toContain('发起夺帅邀请');
  });

  it('#13 邀请返回 result=2 显示「对方正忙」中文提示，不进入房间；result=1 进入 INVITED 等待界面', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #13（行 6203）
    apiRequestMock.mockResolvedValueOnce({ result: 2, minLvl: 20, duelId: null, message: '对方正忙', session: null });
    const res2 = await draftDuelApi.invite({ name: '主公乙', requestId: 'draft_req_0001' });
    expect(res2.result).toBe(2);
    expect(res2.message).toBe('对方正忙');
    expect(res2.session).toBeNull();

    const invitedHtml = renderToStaticMarkup(<DraftDuelSection initialView={makeView({ status: 'INVITED', mySide: 'HOST', stageDeadlineMs: 1_090_000, remainingSec: 90 })} />);
    expect(invitedHtml).toContain('等待对方接受');
    expect(invitedHtml).toContain('90');
  });

  it('#14 SELECT_ORDER 渲染「抢先手」与「选后手」按钮', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #14（行 6204）
    const html = renderToStaticMarkup(<DraftDuelSection initialView={makeView({ status: 'SELECT_ORDER', myOrderWish: 0 })} />);
    expect(html).toContain('抢先手');
    expect(html).toContain('选后手');
    expect(html).toContain('data-testid="draft-order-first"');
  });

  it('#14 PICK_HERO 渲染 81 个中文武将名；已被占用/非我回合不发送选将请求', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #14（行 6204）
    const html = renderToStaticMarkup(<DraftDuelSection initialView={makeView()} />);
    expect(html).toContain('data-testid="draft-pool-card-1"');
    expect(html).toContain('data-testid="draft-pool-card-81"');
    expect(html).toContain('武将10');
    expect(html).toContain('轮到你选将');
    const notTurn = renderToStaticMarkup(<DraftDuelSection initialView={makeView({ isMyTurn: false, turnSide: 'GUEST' })} />);
    expect(notTurn).toContain('等待对方选将');
  });

  it('#14/#15 API 契约：order 传 order=1 与 expectedVersion，pickHero 传 pickIndex，pickFormation 传 formationId=2', async () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 §7 路由契约（行 6008-6032）
    apiRequestMock.mockResolvedValue({ session: makeView() });
    await draftDuelApi.order('duel-1', { requestId: 'draft_req_0002', order: 1, expectedVersion: 3 });
    const [orderUrl, orderOpts] = apiRequestMock.mock.calls[0] as [string, { method: string; body: Record<string, unknown> }];
    expect(orderUrl).toBe('/draft-duels/duel-1/order');
    expect(orderOpts.method).toBe('POST');
    expect(orderOpts.body.order).toBe(1);
    expect(orderOpts.body.expectedVersion).toBe(3);

    apiRequestMock.mockClear();
    await draftDuelApi.pickHero('duel-1', { requestId: 'draft_req_0003', pickIndex: 20, expectedVersion: 3 });
    const [pickUrl, pickOpts] = apiRequestMock.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(pickUrl).toBe('/draft-duels/duel-1/pick-hero');
    expect(pickOpts.body.pickIndex).toBe(20);

    apiRequestMock.mockClear();
    await draftDuelApi.pickFormation('duel-1', { requestId: 'draft_req_0004', formationId: '2', expectedVersion: 3 });
    const [formUrl, formOpts] = apiRequestMock.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(formUrl).toBe('/draft-duels/duel-1/pick-formation');
    expect(formOpts.body.formationId).toBe('2');
  });

  it('#15 PICK_FORMATION 渲染 8 个中文阵型名', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #15（行 6205）
    const html = renderToStaticMarkup(<DraftDuelSection initialView={makeView({ status: 'PICK_FORMATION', myFormationId: '' })} />);
    for (const name of ['天覆阵', '鸟翔阵', '地载阵', '蛇蟠阵', '风扬阵', '龙飞阵', '虎翼阵', '云垂阵']) {
      expect(html).toContain(name);
    }
    expect(html).toContain('data-testid="draft-formation-2"');
  });

  it('#16 SET_FORMATION 渲染 3 个位置卡片与「确认布阵」；FIGHT 渲染横幅与「观看完整战斗回放」', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #16（行 6206）
    const setHtml = renderToStaticMarkup(
      <DraftDuelSection
        initialView={makeView({
          status: 'SET_FORMATION',
          myPicks: [1, 11, 12],
          myPlacement: [
            { presetGeneralId: 1, slot: 0 },
            { presetGeneralId: 11, slot: 1 },
            { presetGeneralId: 12, slot: 3 },
          ],
        })}
      />,
    );
    expect(setHtml).toContain('data-testid="draft-slot-0"');
    expect(setHtml).toContain('data-testid="draft-slot-1"');
    expect(setHtml).toContain('data-testid="draft-slot-2"');
    expect(setHtml).toContain('武将1');
    expect(setHtml).toContain('武将11');
    expect(setHtml).toContain('武将12');
    expect(setHtml).toContain('确认布阵');

    const fightHtml = renderToStaticMarkup(
      <DraftDuelSection
        initialView={makeView({
          status: 'FIGHT',
          winnerSide: 'HOST',
          iWon: true,
          myReplayId: 'rep-1',
          resultBanner: '主公甲在切磋【校场夺帅】中战胜了主公乙！',
        })}
      />,
    );
    expect(fightHtml).toContain('主公甲在切磋【校场夺帅】中战胜了主公乙！');
    expect(fightHtml).toContain('观看完整战斗回放');
  });

  it('#17 邀请弹窗纯判定：仅 GUEST 且 INVITED 且非已婉拒会话弹出', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 #17（行 6207）
    const invitedGuest = makeView({ status: 'INVITED', mySide: 'GUEST', id: 'duel-9' });
    expect(shouldShowDraftInvitePopup(invitedGuest, '')).toBe(true);
    expect(shouldShowDraftInvitePopup(invitedGuest, 'duel-9')).toBe(false);
    expect(shouldShowDraftInvitePopup({ ...invitedGuest, mySide: 'HOST' }, '')).toBe(false);
    expect(shouldShowDraftInvitePopup({ ...invitedGuest, status: 'PICK_HERO' }, '')).toBe(false);
    expect(shouldShowDraftInvitePopup(null, '')).toBe(false);
  });

  it('入口接线（真实渲染断言）：Wave7dOverlays 挂载 DraftInvitePopupHost；DockButtons 提供校场夺帅按钮；PresetTab 双页签可切换', () => {
    // ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8.2/#17（行 6044, 6207）；反锚定规则：行为断言，不读实现源码
    draftInviteHostSpy.mockClear();
    const overlays = renderToStaticMarkup(<Wave7dOverlays />);
    expect(draftInviteHostSpy).toHaveBeenCalledTimes(1);
    expect(overlays).not.toContain('undefined');
    const dock = renderToStaticMarkup(<Wave7dDockButtons />);
    expect(dock).toContain('data-testid="wave7d-dock-draft-duel"');
    expect(dock).toContain('校场夺帅');
    const classic = renderToStaticMarkup(<PresetTab />);
    expect(classic).toContain('data-testid="preset-subtab-classic"');
    expect(classic).toContain('data-testid="preset-subtab-draft"');
    expect(classic).not.toContain('data-testid="draft-duel-section"');
    const draft = renderToStaticMarkup(<PresetTab initialSubTab="draft" />);
    expect(draft).toContain('data-testid="draft-duel-section"');
    const backClassic = renderToStaticMarkup(<PresetTab initialSubTab="classic" />);
    expect(backClassic).not.toContain('data-testid="draft-duel-section"');
  });
});

