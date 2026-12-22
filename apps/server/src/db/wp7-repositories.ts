/**
 * Phase 9.5 WP7 数据访问层：货币钱包、商店购买/幂等账本、每日计数器、神秘商店状态、
 * 回购记录、天神赐宝记录与仓库扩容。
 *
 * 全部方法运行在调用方事务执行器（DbExecutor）上；SQLite / PostgreSQL 双端均通过 Drizzle 生成对应 SQL。
 */
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import {
  wp7Buyback,
  wp7DailyCounters,
  wp7Depot,
  wp7GodCollects,
  wp7MysteryShopState,
  wp7PlayerCurrencies,
  wp7ShopPurchases,
  type NewWp7ShopPurchaseRow,
  type Wp7BuybackRow,
  type Wp7DepotRow,
  type Wp7GodCollectRow,
  type Wp7MysteryShopStateRow,
  type Wp7ShopPurchaseRow,
} from './schema.js';

function first<T>(rows: T[]): T | null {
  return rows[0] ?? null;
}

export function createWp7Repositories(exec: DbExecutor) {
  const currencies = {
    async listByPlayer(playerId: string): Promise<Record<string, number>> {
      const rows = await exec
        .select()
        .from(wp7PlayerCurrencies)
        .where(eq(wp7PlayerCurrencies.playerId, playerId));
      const out: Record<string, number> = {};
      for (const row of rows) out[row.currency] = row.amount;
      return out;
    },

    async get(playerId: string, currency: string): Promise<number> {
      const row = first(
        await exec
          .select()
          .from(wp7PlayerCurrencies)
          .where(and(eq(wp7PlayerCurrencies.playerId, playerId), eq(wp7PlayerCurrencies.currency, currency)))
          .limit(1),
      );
      return row?.amount ?? 0;
    },

    /** 原子加/减（delta 可为负）；返回变更后的余额。调用方须先保障足够的余额。 */
    async add(playerId: string, currency: string, delta: number, now: number): Promise<number> {
      const rows = await exec
        .insert(wp7PlayerCurrencies)
        .values({ playerId, currency, amount: delta, updatedAt: now })
        .onConflictDoUpdate({
          target: [wp7PlayerCurrencies.playerId, wp7PlayerCurrencies.currency],
          set: {
            amount: sql`${wp7PlayerCurrencies.amount} + ${delta}`,
            updatedAt: now,
          },
        })
        .returning({ amount: wp7PlayerCurrencies.amount });
      return rows[0]?.amount ?? 0;
    },

    /** 原子条件扣减：余额不足时不更新并返回 false。 */
    async trySpend(playerId: string, currency: string, amount: number, now: number): Promise<boolean> {
      if (amount <= 0) return true;
      const rows = await exec
        .update(wp7PlayerCurrencies)
        .set({
          amount: sql`${wp7PlayerCurrencies.amount} - ${amount}`,
          updatedAt: now,
        })
        .where(
          and(
            eq(wp7PlayerCurrencies.playerId, playerId),
            eq(wp7PlayerCurrencies.currency, currency),
            sql`${wp7PlayerCurrencies.amount} >= ${amount}`,
          ),
        )
        .returning({ amount: wp7PlayerCurrencies.amount });
      return rows.length > 0;
    },
  };

  const purchases = {
    async findByRequest(playerId: string, requestId: string): Promise<Wp7ShopPurchaseRow | null> {
      return first(
        await exec
          .select()
          .from(wp7ShopPurchases)
          .where(and(eq(wp7ShopPurchases.playerId, playerId), eq(wp7ShopPurchases.requestId, requestId)))
          .limit(1),
      );
    },

    async insert(row: NewWp7ShopPurchaseRow): Promise<void> {
      await exec.insert(wp7ShopPurchases).values(row);
    },

    async listRecentByPlayer(playerId: string, limit = 20): Promise<Wp7ShopPurchaseRow[]> {
      return exec
        .select()
        .from(wp7ShopPurchases)
        .where(eq(wp7ShopPurchases.playerId, playerId))
        .orderBy(desc(wp7ShopPurchases.createdAt))
        .limit(limit);
    },
  };

  const counters = {
    async get(playerId: string, dateKey: string, counterKey: string): Promise<number> {
      const row = first(
        await exec
          .select()
          .from(wp7DailyCounters)
          .where(
            and(
              eq(wp7DailyCounters.playerId, playerId),
              eq(wp7DailyCounters.dateKey, dateKey),
              eq(wp7DailyCounters.counterKey, counterKey),
            ),
          )
          .limit(1),
      );
      return row?.used ?? 0;
    },

    async increment(playerId: string, dateKey: string, counterKey: string, delta: number, now: number): Promise<number> {
      const rows = await exec
        .insert(wp7DailyCounters)
        .values({ playerId, dateKey, counterKey, used: delta, updatedAt: now })
        .onConflictDoUpdate({
          target: [wp7DailyCounters.playerId, wp7DailyCounters.dateKey, wp7DailyCounters.counterKey],
          set: { used: sql`${wp7DailyCounters.used} + ${delta}`, updatedAt: now },
        })
        .returning({ used: wp7DailyCounters.used });
      return rows[0]?.used ?? delta;
    },

    /** 一次读取玩家当日全部计数器（用于商店目录批量标注已购数量）。 */
    async listByDate(playerId: string, dateKey: string): Promise<Map<string, number>> {
      const rows = await exec
        .select()
        .from(wp7DailyCounters)
        .where(and(eq(wp7DailyCounters.playerId, playerId), eq(wp7DailyCounters.dateKey, dateKey)));
      const out = new Map<string, number>();
      for (const row of rows) out.set(row.counterKey, row.used);
      return out;
    },
  };

  const mystery = {
    async find(playerId: string): Promise<Wp7MysteryShopStateRow | null> {
      return first(
        await exec
          .select()
          .from(wp7MysteryShopState)
          .where(eq(wp7MysteryShopState.playerId, playerId))
          .limit(1),
      );
    },

    async upsert(row: typeof wp7MysteryShopState.$inferInsert): Promise<void> {
      await exec
        .insert(wp7MysteryShopState)
        .values(row)
        .onConflictDoUpdate({
          target: wp7MysteryShopState.playerId,
          set: {
            dateKey: row.dateKey,
            refreshCount: row.refreshCount,
            rollSeed: row.rollSeed,
            specialDayOffset: row.specialDayOffset ?? null,
            stockJson: row.stockJson,
            specialStockJson: row.specialStockJson,
            specialRollSeed: row.specialRollSeed ?? null,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const buyback = {
    async insert(row: typeof wp7Buyback.$inferInsert): Promise<void> {
      await exec.insert(wp7Buyback).values(row);
    },

    async findById(playerId: string, id: string): Promise<Wp7BuybackRow | null> {
      return first(
        await exec
          .select()
          .from(wp7Buyback)
          .where(and(eq(wp7Buyback.playerId, playerId), eq(wp7Buyback.id, id)))
          .limit(1),
      );
    },

    /** 当前仍可回购的条目（未回购且未过窗口），按卖出时间倒序。 */
    async listActive(playerId: string, now: number): Promise<Wp7BuybackRow[]> {
      return exec
        .select()
        .from(wp7Buyback)
        .where(
          and(
            eq(wp7Buyback.playerId, playerId),
            isNull(wp7Buyback.boughtBackAt),
            gt(wp7Buyback.expiresAt, now),
          ),
        )
        .orderBy(desc(wp7Buyback.soldAt));
    },

    async listRecent(playerId: string, limit = 20): Promise<Wp7BuybackRow[]> {
      return exec
        .select()
        .from(wp7Buyback)
        .where(eq(wp7Buyback.playerId, playerId))
        .orderBy(desc(wp7Buyback.soldAt))
        .limit(limit);
    },

    async markBoughtBack(playerId: string, id: string, now: number): Promise<boolean> {
      const rows = await exec
        .update(wp7Buyback)
        .set({ boughtBackAt: now })
        .where(and(eq(wp7Buyback.playerId, playerId), eq(wp7Buyback.id, id), isNull(wp7Buyback.boughtBackAt)))
        .returning({ id: wp7Buyback.id });
      return rows.length > 0;
    },
  };

  const godCollects = {
    async insert(row: typeof wp7GodCollects.$inferInsert): Promise<void> {
      await exec.insert(wp7GodCollects).values(row);
    },

    async listByPlayer(playerId: string, limit = 20): Promise<Wp7GodCollectRow[]> {
      return exec
        .select()
        .from(wp7GodCollects)
        .where(eq(wp7GodCollects.playerId, playerId))
        .orderBy(desc(wp7GodCollects.createdAt))
        .limit(limit);
    },
  };

  const depot = {
    async find(playerId: string): Promise<Wp7DepotRow | null> {
      return first(await exec.select().from(wp7Depot).where(eq(wp7Depot.playerId, playerId)).limit(1));
    },

    async upsert(playerId: string, purchasedTiers: number, now: number): Promise<void> {
      await exec
        .insert(wp7Depot)
        .values({ playerId, purchasedTiers, updatedAt: now })
        .onConflictDoUpdate({
          target: wp7Depot.playerId,
          set: { purchasedTiers, updatedAt: now },
        });
    },
  };

  return { currencies, purchases, counters, mystery, buyback, godCollects, depot };
}

export type Wp7Repositories = ReturnType<typeof createWp7Repositories>;
