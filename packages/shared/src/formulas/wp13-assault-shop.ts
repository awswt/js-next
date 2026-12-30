export interface AssaultShopSourceRow {
  id?: number;
  idassault_shop: number;
  treasure_type?: number;
  param0?: number;
  param1?: number;
  cost_assault_score: number;
  req_level?: number;
  quality?: number;
  purchase_limit?: number;
}

export interface NormalizedAssaultShopItem {
  id: number;
  treasureType: number;
  param0: number;
  param1: number;
  costAssaultScore: number;
  reqLevel: number;
  quality: number;
  purchaseLimit: number;
}

/** 主键复合键：缺省 id 归一为 0，用 (idassault_shop, id) 承接 group 27 的 id=0 行。 */
export function normalizeAssaultShopRow(row: AssaultShopSourceRow): NormalizedAssaultShopItem {
  return {
    id: Math.max(0, Math.floor(Number(row.id ?? 0))),
    treasureType: Math.max(0, Math.floor(Number(row.treasure_type ?? 0))),
    param0: Math.floor(Number(row.param0 ?? 0)),
    param1: Math.max(1, Math.floor(Number(row.param1 ?? 1))),
    costAssaultScore: Math.max(0, Math.floor(Number(row.cost_assault_score ?? 0))),
    reqLevel: Math.max(0, Math.floor(Number(row.req_level ?? 0))),
    quality: Math.max(0, Math.floor(Number(row.quality ?? 1))),
    purchaseLimit: Math.max(0, Math.floor(Number(row.purchase_limit ?? 0))),
  };
}

/** 方案 A：单期轮换只返回当期 idassault_shop，默认第 1 期，支持显式指定期。 */
export function resolveCurrentAssaultShopId(
  rows: readonly AssaultShopSourceRow[],
  explicitShopId?: number | null,
): number {
  const groups = Array.from(new Set(rows.map((r) => Math.floor(Number(r.idassault_shop ?? 0))))).sort((a, b) => a - b);
  if (explicitShopId !== undefined && explicitShopId !== null && Number.isFinite(explicitShopId)) {
    const want = Math.floor(explicitShopId);
    if (groups.includes(want)) return want;
  }
  if (groups.includes(1)) return 1;
  return groups[0] ?? 1;
}

export function buildAssaultShopItemViews(
  rows: readonly AssaultShopSourceRow[],
  params: {
    assaultShopId: number;
    currentLevel: number;
    currentScore: number;
    boughtById?: ReadonlyMap<number, number> | Readonly<Record<number, number>>;
  },
): Array<{ quality: number; items: Array<NormalizedAssaultShopItem & { bought: number; remaining: number | null; affordable: boolean; levelLocked: boolean; soldOut: boolean }> }> {
  const filtered = rows
    .filter((r) => Math.floor(Number(r.idassault_shop)) === params.assaultShopId)
    .map(normalizeAssaultShopRow)
    .sort((a, b) => a.quality - b.quality || a.id - b.id);
  const readBought = (id: number): number => {
    const src = params.boughtById;
    if (!src) return 0;
    const raw = typeof (src as ReadonlyMap<number, number>).get === 'function'
      ? (src as ReadonlyMap<number, number>).get(id)
      : (src as Readonly<Record<number, number>>)[id];
    return Math.max(0, Math.floor(Number(raw ?? 0)));
  };
  const byQuality = new Map<number, ReturnType<typeof view>[]>([] as never);
  const view = (item: NormalizedAssaultShopItem) => {
    const bought = readBought(item.id);
    const remaining = item.purchaseLimit === 0 ? null : Math.max(0, item.purchaseLimit - bought);
    const soldOut = item.purchaseLimit !== 0 && bought >= item.purchaseLimit;
    const levelLocked = item.reqLevel > params.currentLevel;
    return {
      ...item,
      bought,
      remaining,
      soldOut,
      levelLocked,
      affordable: !soldOut && !levelLocked && params.currentScore >= item.costAssaultScore,
    };
  };
  const grouped = new Map<number, Array<NormalizedAssaultShopItem & { bought: number; remaining: number | null; affordable: boolean; levelLocked: boolean; soldOut: boolean }>>();
  for (const item of filtered) {
    const list = grouped.get(item.quality) ?? [];
    list.push(view(item));
    grouped.set(item.quality, list);
  }
  void byQuality;
  return Array.from(grouped.keys()).sort((a, b) => a - b).map((quality) => ({ quality, items: grouped.get(quality)! }));
}

export type AssaultShopBuyFailure = 'VALIDATION_ERROR' | 'NOT_FOUND' | 'SHOP_LIMIT_REACHED' | 'INSUFFICIENT_RESOURCES' | 'PREREQUISITE_NOT_MET';

export function resolveAssaultShopBuy(
  rows: readonly AssaultShopSourceRow[],
  itemId: number,
  count: number,
  gotInWindow: number,
  score: number,
  currentLevel = Number.MAX_SAFE_INTEGER,
): { ok: true; item: NormalizedAssaultShopItem; totalCost: number; newGot: number } | { ok: false; reason: AssaultShopBuyFailure; message: string } {
  if (!Number.isInteger(count) || (count !== 1 && count !== 10)) {
    return { ok: false, reason: 'VALIDATION_ERROR', message: '兑换数量仅支持 1 或 10' };
  }
  const item = rows.map(normalizeAssaultShopRow).find((r) => r.id === itemId);
  if (!item) return { ok: false, reason: 'NOT_FOUND', message: '商品不存在' };
  if (item.reqLevel > currentLevel) {
    return { ok: false, reason: 'PREREQUISITE_NOT_MET', message: `等级需达到 ${item.reqLevel} 级` };
  }
  const totalCost = item.costAssaultScore * count;
  const newGot = gotInWindow + count;
  if (item.purchaseLimit !== 0 && newGot > item.purchaseLimit) {
    return { ok: false, reason: 'SHOP_LIMIT_REACHED', message: '已达本期兑换上限' };
  }
  if (score < totalCost) {
    return { ok: false, reason: 'INSUFFICIENT_RESOURCES', message: '可消费强袭积分不足' };
  }
  return { ok: true, item, totalCost, newGot };
}
