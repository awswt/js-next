/**
 * 阶段 7 Wave 7D · 58/59 通用 simple-shop（天梯密店 + 竞猜押注商店）。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §6-§7（行 3497-3589）
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type {
  SimpleShopBuyRequest,
  SimpleShopBuyResponse,
  SimpleShopItemView,
  SimpleShopListResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import { getWave7CompeteTables } from '../db/wave7-compete-points-shop.schema.js';
import type { Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { loadWave7Seed } from './wave7-seeds.js';
import { grantOriginalTreasureTriples, spendWp7CurrencyStrict } from './wave7-rewards.js';

const SimpleShopItemSeedSchema = z.object({
  id: z.number().int().min(1),
  shop_type: z.union([z.literal(1), z.literal(2)]),
  treasure_type: z.number().int(),
  param0: z.number().int().optional(),
  param1: z.number().int().min(0),
  cost_type: z.number().int(),
  cost_param1: z.number().int().min(0),
  quality: z.number().int(),
});
const SimpleShopSeedSchema = z.object({
  items: z.array(SimpleShopItemSeedSchema).length(6),
  rules: z.object({
    betShopType: z.number().int(),
    ladderShopType: z.number().int(),
    currencyByCostType: z.record(
      z.string(),
      z.object({ currencyId: z.string(), label: z.string() }),
    ),
  }),
  ladderGiftIncome: z.object({
    enabled: z.boolean(),
    winAmount: z.number().int().min(0),
    loseAmount: z.number().int().min(0),
    note: z.string(),
  }),
});
export type SimpleShopSeed = z.infer<typeof SimpleShopSeedSchema>;

export function loadSimpleShopSeed(tablesDir: string): Promise<SimpleShopSeed> {
  return loadWave7Seed(tablesDir, 'wave7-simple-shops.json', SimpleShopSeedSchema);
}

export function treasureRewardLabel(treasureType: number): string {
  switch (treasureType) {
    case 4:
      return '铜钱';
    case 18:
      return '声望';
    case 88:
      return '天工宝具';
    case 5:
      return '灵气';
    case 61:
      return '金钻';
    case 60:
      return '符石';
    default:
      return `奖励${treasureType}`;
  }
}

const SHOP_KIND = 'SIMPLE_SHOP';

function currencyInfoFor(
  seed: SimpleShopSeed,
  costType: number,
): { currencyId: string; label: string } {
  const info = seed.rules.currencyByCostType[String(costType)];
  if (!info) throw appError('INTERNAL_ERROR', `商店货币配置缺失 cost_type=${costType}`);
  return info;
}

function shopTitle(shopType: 1 | 2): string {
  return shopType === 2 ? '天梯密店' : '竞猜押注商店';
}

export async function getSimpleShopList(
  repos: Repositories,
  playerId: string,
  shopType: number,
  tablesDir: string,
): Promise<SimpleShopListResponse> {
  if (shopType !== 1 && shopType !== 2) {
    throw appError('VALIDATION_ERROR', '商店类型不正确，仅支持天梯密店或竞猜押注商店');
  }
  const seed = await loadSimpleShopSeed(tablesDir);
  const items = seed.items
    .filter((it) => it.shop_type === shopType)
    .sort((a, b) => a.id - b.id);
  const balances = new Map<string, number>();
  for (const it of items) {
    const info = currencyInfoFor(seed, it.cost_type);
    if (!balances.has(info.currencyId)) {
      balances.set(info.currencyId, Math.max(0, Math.floor(await repos.wp7.currencies.get(playerId, info.currencyId))));
    }
  }
  const views: SimpleShopItemView[] = items.map((it) => {
    const info = currencyInfoFor(seed, it.cost_type);
    const balance = balances.get(info.currencyId) ?? 0;
    const rewardLabel = treasureRewardLabel(it.treasure_type);
    const rewardAmount = Math.max(0, Math.floor(it.param1));
    return {
      id: it.id,
      shopType: it.shop_type,
      rewardLabel,
      rewardAmount,
      rewardDisplayText: `${rewardLabel} ×${rewardAmount.toLocaleString('en-US')}`,
      costLabel: info.label,
      costAmount: Math.max(0, Math.floor(it.cost_param1)),
      balance,
      canAfford: balance >= it.cost_param1,
    };
  });
  const firstInfo = items[0] ? currencyInfoFor(seed, items[0].cost_type) : null;
  return {
    shopType,
    title: shopTitle(shopType),
    costLabel: firstInfo?.label ?? (shopType === 2 ? '神赐' : '争霸竞猜积分'),
    balance: firstInfo ? (balances.get(firstInfo.currencyId) ?? 0) : 0,
    items: views,
  };
}

export async function buySimpleShopItem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: SimpleShopBuyRequest,
  tablesDir: string,
  now: number,
): Promise<SimpleShopBuyResponse> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const seed = await loadSimpleShopSeed(tablesDir);
  const t = getWave7CompeteTables();
  const orders = t.wave7ShopPurchaseOrders;

  const existing = await exec
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.playerId, playerId),
        eq(orders.shopKind, SHOP_KIND),
        eq(orders.requestId, input.requestId),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    const row = existing[0]!;
    if (row.itemId !== input.id) {
      throw appError('CONFLICT', '请求编号已用于其他商品，请刷新重试');
    }
    const parsed = JSON.parse(row.resultJson) as SimpleShopBuyResponse;
    return { ...parsed, idempotent: true };
  }

  const item = seed.items.find((it) => it.id === input.id);
  if (!item) throw appError('NOT_FOUND', '商品不存在或已下架', { itemId: input.id });

  // 按商品所属商店独立校验解锁等级：天梯密店 Lv.18；竞猜押注商店 Lv.41
  if (item.shop_type === 2 && player.level < 18) {
    throw appError('PREREQUISITE_NOT_MET', '主公达到 Lv.18 解锁天梯后可进入天梯密店', {
      requiredLevel: 18,
      currentLevel: player.level,
    });
  }
  if (item.shop_type === 1 && player.level < 41) {
    throw appError('PREREQUISITE_NOT_MET', '主公等级＞40级（达到 Lv.41）才可使用竞猜押注商店', {
      requiredLevel: 41,
      currentLevel: player.level,
    });
  }

  const info = currencyInfoFor(seed, item.cost_type);
  await spendWp7CurrencyStrict(repos, playerId, info.currencyId, info.label, item.cost_param1, now);
  await grantOriginalTreasureTriples(
    repos,
    tables,
    playerId,
    [{ treasureType: item.treasure_type, param0: item.param0 ?? 0, param1: item.param1 }],
    now,
  );
  const balanceAfter = Math.max(0, Math.floor(await repos.wp7.currencies.get(playerId, info.currencyId)));
  const bonusLabel = treasureRewardLabel(item.treasure_type);
  const bonusAmount = Math.max(0, Math.floor(item.param1));
  const result: SimpleShopBuyResponse = {
    result: 0,
    id: item.id,
    shopType: item.shop_type,
    bonusLabel,
    bonusAmount,
    bonusDisplayText: `${bonusLabel} ×${bonusAmount.toLocaleString('en-US')}`,
    costLabel: info.label,
    costAmount: Math.max(0, Math.floor(item.cost_param1)),
    balanceAfter,
    idempotent: false,
    message: '兑换成功！',
  };
  await exec
    .insert(orders)
    .values({
      playerId,
      shopKind: SHOP_KIND,
      requestId: input.requestId,
      itemId: item.id,
      costJson: JSON.stringify({ currencyId: info.currencyId, label: info.label, amount: item.cost_param1 }),
      rewardsJson: JSON.stringify([{ treasureType: item.treasure_type, param0: item.param0 ?? 0, param1: item.param1 }]),
      resultJson: JSON.stringify(result),
      createdAt: now,
    })
    .onConflictDoNothing();
  return result;
}
