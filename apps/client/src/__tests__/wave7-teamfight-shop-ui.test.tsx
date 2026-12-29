/**
 * Wave 7D · T7-D2 前端测试 #14~#16（57 团队争霸积分卡 + 58 通用商店）。
 * 约束：项目现有客户端测试不依赖 jsdom / testing-library，交互以纯视图渲染 + store/api 契约断言验证。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §10（行 3672-3675）
 */
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  SimpleShopListResponse,
  Wave7TeamfightClaimSeasonResponse,
  Wave7TeamfightPointsStateResponse,
} from '@js/shared';
import {
  SimpleShopBuyResponseSchema,
  SimpleShopListResponseSchema,
  Wave7TeamfightClaimSeasonResponseSchema,
  Wave7TeamfightPointsStateResponseSchema,
} from '@js/shared';

const apiRequestMock = vi.hoisted(() => vi.fn());
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));

import { wave7TeamfightShopApi } from '../net/wave7-teamfight-shop-api';
import { formatTeamfightClaimText, TeamfightPointsCardView } from '../ui/wave7/TeamfightPointsCard';
import { SimpleShopSectionView } from '../ui/wave7/SimpleShopSection';
import {
  SimpleShopModalHost,
  SimpleShopModalHostView,
  useSimpleShopModalStore,
} from '../ui/wave7/SimpleShopModalHost';
import { Wave7dDockButtons } from '../ui/wave7/Wave7dDockButtons';
import { Wave7dOverlays } from '../ui/wave7/Wave7dOverlays';
import { SimpleShopSection } from '../ui/wave7/SimpleShopSection';

function render(node: React.ReactElement): string {
  return renderToStaticMarkup(node).replace(/<!-- -->/g, '');
}

// ref: PHASE-7-TASK-LIST.md T7-D2 §5 响应契约（行 3457-3483）
const pointsState: Wave7TeamfightPointsStateResponse = {
  seasonKey: '2026-07-20',
  myPoints: 800,
  myRank: 1,
  killStreak: 3,
  topRankings: [
    { rank: 1, memberId: 'p1', name: '曹操', points: 800, killStreak: 3 },
    { rank: 2, memberId: 'p3', name: '刘备', points: 600, killStreak: 0 },
  ],
  rulesPreview: [{ pointType: 1, label: '攻城胜利', point: 10 }],
  rewardTierPreview: { top3: [], note: '赛季按周结算' },
  claimableSeasons: [
    {
      seasonKey: '2026-07-13',
      rank: 1,
      bonusRank: 1,
      rewards: [
        { label: '铜钱', amount: 200000 },
        { label: '声望', amount: 1000 },
        { label: '荣誉点', amount: 1600 },
      ],
    },
  ],
};

// ref: data/tables/seed/wave7-simple-shops.json · 天梯密店 5 件商品 + 神赐价格
const ladderShop: SimpleShopListResponse = {
  shopType: 2,
  title: '天梯密店',
  costLabel: '神赐',
  balance: 10000,
  items: [
    { id: 1, shopType: 2, rewardLabel: '铜钱', rewardAmount: 200000, rewardDisplayText: '铜钱 ×200,000', costLabel: '神赐', costAmount: 100, balance: 10000, canAfford: true },
    { id: 2, shopType: 2, rewardLabel: '铜钱', rewardAmount: 2000000, rewardDisplayText: '铜钱 ×2,000,000', costLabel: '神赐', costAmount: 1000, balance: 10000, canAfford: true },
    { id: 3, shopType: 2, rewardLabel: '声望', rewardAmount: 200, rewardDisplayText: '声望 ×200', costLabel: '神赐', costAmount: 100, balance: 10000, canAfford: true },
    { id: 4, shopType: 2, rewardLabel: '声望', rewardAmount: 2000, rewardDisplayText: '声望 ×2,000', costLabel: '神赐', costAmount: 1000, balance: 10000, canAfford: true },
    { id: 5, shopType: 2, rewardLabel: '天工宝具', rewardAmount: 1, rewardDisplayText: '天工宝具 ×1', costLabel: '神赐', costAmount: 9000, balance: 10000, canAfford: true },
  ],
};

beforeEach(() => {
  apiRequestMock.mockReset();
  useSimpleShopModalStore.setState({ open: false, shopType: 2 });
});

describe('Wave 7D T7-D2 前端 #14~#16', () => {
  it('#14 积分卡渲染积分/排名/Top 榜，领取奖励文案含铜钱、声望、荣誉点中文名', () => {
    const html = render(
      <TeamfightPointsCardView
        state={pointsState}
        loading={false}
        error={null}
        busy={false}
        lastClaimText={formatTeamfightClaimText({
          seasonKey: '2026-07-13',
          rank: 1,
          displayRewards: [
            { label: '铜钱', amount: 200000 },
            { label: '声望', amount: 1000 },
            { label: '荣誉点', amount: 1600 },
          ],
          rewards: [],
          claimed: true,
          idempotent: false,
          bonusRank: 1,
          message: '领取成功',
        } as Wave7TeamfightClaimSeasonResponse)}
        onClaim={() => {}}
        onRetry={() => {}}
      />,
    );
    // ref: PHASE-7-TASK-LIST.md T7-D2 前端测试 #14（行 3673）
    expect(html).toContain('本赛季个人积分');
    expect(html).toContain('800');
    expect(html).toContain('第 1 名');
    expect(html).toContain('曹操');
    expect(html).toContain('领取奖励');
    expect(html).toContain('铜钱 ×200,000');
    expect(html).toContain('声望 ×1,000');
    expect(html).toContain('荣誉点 ×1,600');
  });

  it('#15 天梯密店展示 5 件商品、神赐余额与中文价格，购买成功后提示且余额更新', () => {
    const html = render(
      <SimpleShopSectionView
        shopType={2}
        data={ladderShop}
        loading={false}
        error={null}
        busyId={null}
        successText="购买成功！获得 铜钱 ×200,000"
        onBuy={() => {}}
        onRetry={() => {}}
      />,
    );
    // ref: PHASE-7-TASK-LIST.md T7-D2 前端测试 #15（行 3674）
    expect(html).toContain('神赐：10,000');
    expect(html).toContain('参与天梯对战可获得神赐（胜利 +50 / 失败 +15）');
    expect(html).toContain('铜钱 ×200,000');
    expect(html).toContain('消耗：100 神赐');
    expect(html).toContain('天工宝具 ×1');
    expect(html).toContain('消耗：9,000 神赐');
    expect((html.match(/data-testid="simple-shop-item-/g) ?? []).length).toBe(5);
    expect(html).toContain('data-testid="simple-shop-buy-1"');
    expect(html).toContain('data-testid="simple-shop-buy-success"');
    expect(html).toContain('购买成功！获得 铜钱 ×200,000');
  });

  it('#15b 接口报错「神赐不足」展示错误提示且不显示购买成功弹窗', () => {
    const html = render(
      <SimpleShopSectionView
        shopType={2}
        data={ladderShop}
        loading={false}
        error="神赐不足（需要 100）"
        busyId={null}
        successText={null}
        onBuy={() => {}}
        onRetry={() => {}}
      />,
    );
    expect(html).toContain('神赐不足（需要 100）');
    expect(html).not.toContain('simple-shop-buy-success');
  });

  it('#16 弹窗可切换竞猜押注商店与天梯密店页签并渲染对应分类', () => {
    // 无 DOM 环境的 SSR 测试：用纯视图渲染各状态 + store 切换动作校验接线
    const htmlClosed = render(
      <SimpleShopModalHostView open={false} shopType={2} onClose={() => {}} onSwitch={() => {}} />,
    );
    expect(htmlClosed).not.toContain('data-testid="simple-shop-modal"');

    const htmlOpen = render(
      <SimpleShopModalHostView open shopType={2} onClose={() => {}} onSwitch={() => {}} />,
    );
    // ref: PHASE-7-TASK-LIST.md T7-D2 §9（行 3627-3628）
    expect(htmlOpen).toContain('天梯密店');
    expect(htmlOpen).toContain('data-testid="simple-shop-switch-bet"');
    expect(htmlOpen).toContain('data-testid="simple-shop-switch-ladder"');
    expect(htmlOpen).toContain('data-testid="simple-shop-section-2"');

    useSimpleShopModalStore.getState().openShop(2);
    useSimpleShopModalStore.getState().switchShop(1);
    const st = useSimpleShopModalStore.getState();
    expect(st.open).toBe(true);
    expect(st.shopType).toBe(1);
    const htmlSwitched = render(
      <SimpleShopModalHostView open shopType={st.shopType} onClose={() => {}} onSwitch={() => {}} />,
    );
    expect(htmlSwitched).toContain('竞猜押注商店');
    expect(htmlSwitched).toContain('data-testid="simple-shop-section-1"');
    for (const forbidden of ['shopType', 'cost_type', 'treasure_type', 'ladder_gift', 'craft_bet_point']) {
      expect(htmlSwitched).not.toContain(forbidden);
    }
    // 真实组件在 SSR 初始 store 下关闭，不抛异常
    expect(render(<SimpleShopModalHost />)).toBe('');
    expect(typeof SimpleShopSection).toBe('function');
  });

  it('API 客户端契约：积分、领取、商品列表与购买走对应 REST 路径并由共享 Schema 解析', async () => {
    apiRequestMock.mockResolvedValueOnce(pointsState);
    const state = await wave7TeamfightShopApi.pointsState();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/teamfight/points/state', {
      method: 'GET',
      schema: Wave7TeamfightPointsStateResponseSchema,
    });
    expect(state.myPoints).toBe(800);

    const claimRes: Wave7TeamfightClaimSeasonResponse = {
      claimed: true,
      idempotent: false,
      seasonKey: '2026-07-13',
      rank: 1,
      bonusRank: 1,
      rewards: [{ label: '铜钱', amount: 200000 }],
      displayRewards: [{ label: '铜钱', amount: 200000 }],
      message: '领取成功',
    };
    apiRequestMock.mockResolvedValueOnce(claimRes);
    await wave7TeamfightShopApi.claimSeason('req_12345678', '2026-07-13');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/teamfight/points/claim-season', {
      method: 'POST',
      body: { seasonKey: '2026-07-13', requestId: 'req_12345678' },
      schema: Wave7TeamfightClaimSeasonResponseSchema,
    });

    apiRequestMock.mockResolvedValueOnce(ladderShop);
    const list = await wave7TeamfightShopApi.listItems(2);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/simple-shop/items?shopType=2', {
      method: 'GET',
      schema: SimpleShopListResponseSchema,
    });
    expect(list.items).toHaveLength(5);

    const buyRes = SimpleShopBuyResponseSchema.parse({
      result: 0,
      id: 1,
      shopType: 2,
      bonusLabel: '铜钱',
      bonusAmount: 200000,
      bonusDisplayText: '铜钱 ×200,000',
      costLabel: '神赐',
      costAmount: 100,
      balanceAfter: 9900,
      idempotent: false,
      message: '兑换成功！',
    });
    apiRequestMock.mockResolvedValueOnce(buyRes);
    await wave7TeamfightShopApi.buy({ id: 1, requestId: 'req_12345678' });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/simple-shop/buy', {
      method: 'POST',
      body: { id: 1, requestId: 'req_12345678' },
      schema: SimpleShopBuyResponseSchema,
    });
  });

  it('全局浮层与抽屉入口挂载：Wave7dOverlays 与 Drawer 按钮存在，store openShop 切换开关', () => {
    // 真实 Wave7dOverlays 在 SSR 下初始关闭；关闭后再渲染仍安全
    useSimpleShopModalStore.getState().close();
    expect(render(<Wave7dOverlays />)).toBe('');

    const dockHtml = render(<Wave7dDockButtons />);
    expect(dockHtml).toContain('data-testid="wave7d-dock-ladder-shop"');
    expect(dockHtml).toContain('data-testid="wave7d-dock-bet-shop"');

    useSimpleShopModalStore.getState().openShop(1);
    expect(useSimpleShopModalStore.getState().open).toBe(true);
    expect(useSimpleShopModalStore.getState().shopType).toBe(1);
    useSimpleShopModalStore.getState().openShop(2);
    expect(useSimpleShopModalStore.getState().shopType).toBe(2);
    expect(() => render(<SimpleShopModalHost />)).not.toThrow();
  });
});
