/**
 * WP17 pure festival rules. All windows, waves, costs and weighted draws are
 * derived from extracted tables plus the authoritative server clock.
 */
import type { Reward } from '../schemas/tables.schema.js';
import type {
  P97CnyLotteryItemRow,
  P97CnySpecialItemRow,
  P97FestivalItemRow,
  P97FestivalPoolItem,
  P97FestivalSettingRow,
  P97FestivalTables,
  P97FestivalWindow,
  P97FestivalWindowOverride,
  P97ChristmasExtraItemRow,
  P97ChristmasLotteryItemRow,
  P97ChristmasRechargeChestRow,
  P97ChristmasRechargeRow,
  P97ChristmasShopRow,
  P97ChristmasTimesAwardRow,
  P97FestivalEventKey,
  P97LegacyFestivalKey,
} from '../schemas/p97-festivals.schema.js';
import {
  makeRawReward,
  treasureLabel,
  wp14bPickWeightedIndex,
} from './wp14b-social-events.js';
import { resolveOriginalTreasureReward } from './wp12-content.js';
import type { Wp14bRawReward } from '../schemas/wp14b-social-events.schema.js';

const MS_PER_DAY = 86_400_000;
export const P97_FESTIVAL_CYCLE_MS = 7 * MS_PER_DAY;
export const P97_CNY_CYCLE_MS = 7 * MS_PER_DAY;
export const P97_CHRISTMAS_CYCLE_MS = 7 * MS_PER_DAY;
export const P97_DEFAULT_DRAW_COST_GOLD = 100;
export const P97_DEFAULT_FREE_DRAWS = 1;
export const P97_LEGACY_EVENT_MAP: Readonly<
  Record<P97LegacyFestivalKey, P97FestivalEventKey>
> = Object.freeze({
  anniversary: 'festival_lottery',
  festival: 'cny_lottery',
  'hequ-online': 'christmas',
});

export const P97_EVENT_LABELS: Readonly<Record<P97FestivalEventKey, string>> =
  Object.freeze({
    festival_lottery: '周年庆典抽奖',
    cny_lottery: '春节祈福抽奖',
    christmas: '圣诞雪夜抽奖',
  });

type SettingRow = P97FestivalSettingRow;
type FestivalItemRow = P97FestivalItemRow;
type CnyItemRow = P97CnyLotteryItemRow;
type CnySpecialRow = P97CnySpecialItemRow;
type ChristmasItemRow = P97ChristmasLotteryItemRow;
type ChristmasExtraRow = P97ChristmasExtraItemRow;
type ChristmasAwardRow = P97ChristmasTimesAwardRow;
type ChristmasRechargeRow = P97ChristmasRechargeRow;
type ChristmasChestRow = P97ChristmasRechargeChestRow;
type ChristmasShopRow = P97ChristmasShopRow;

export interface ResolvedP97Wave {
  eventKey: P97FestivalEventKey;
  waveId: number;
  open: boolean;
  startsAt: number;
  endsAt: number;
  periodKey: string;
}

function cycleWindow(nowMs: number, cycleMs: number): {
  startsAt: number;
  endsAt: number;
  index: number;
} {
  const index = Math.floor(nowMs / cycleMs);
  const startsAt = index * cycleMs;
  return { startsAt, endsAt: startsAt + cycleMs, index };
}

export function p97FestivalSettingRows(
  tables: P97FestivalTables,
): readonly SettingRow[] {
  return tables.festival_lottery_settings;
}

export function p97CnyWaveIds(tables: P97FestivalTables): number[] {
  return [...new Set(tables.chinese_new_year_lottery_items.map((row) => row.idevent))].sort(
    (a, b) => a - b,
  );
}

export function p97ChristmasWaveIds(tables: P97FestivalTables): number[] {
  return [
    ...new Set([
      ...tables.christmas_lottery_items.map((row) => row.idwave),
      ...tables.christmas_lottery_extra_items.map((row) => row.idwave),
      ...tables.christmas_lottery_gold_costs.map((row) => row.idwave),
    ]),
  ].sort((a, b) => a - b);
}

export function p97DefaultFestivalWave(tables: P97FestivalTables): number {
  const timeless = tables.festival_lottery_settings
    .filter((row) => row.start_timestamp === undefined || row.end_timestamp === undefined)
    .sort((a, b) => b.idfestival - a.idfestival);
  return timeless[0]?.idfestival ?? tables.festival_lottery_settings[0]!.idfestival;
}

export function resolveP97DefaultWave(
  tables: P97FestivalTables,
  eventKey: P97FestivalEventKey,
  nowMs: number,
): { waveId: number; startsAt: number; endsAt: number; periodKey: string } {
  if (eventKey === 'festival_lottery') {
    const waves = tables.festival_lottery_settings
      .map((row) => row.idfestival)
      .sort((a, b) => a - b);
    const cycle = cycleWindow(nowMs, P97_FESTIVAL_CYCLE_MS);
    const waveId = waves[cycle.index % waves.length] ?? p97DefaultFestivalWave(tables);
    return {
      waveId,
      startsAt: cycle.startsAt,
      endsAt: cycle.endsAt,
      periodKey: `${eventKey}:${waveId}:${cycle.index}`,
    };
  }
  if (eventKey === 'cny_lottery') {
    const waves = p97CnyWaveIds(tables);
    const cycle = cycleWindow(nowMs, P97_CNY_CYCLE_MS);
    const waveId = waves[cycle.index % waves.length] ?? 2;
    return {
      waveId,
      startsAt: cycle.startsAt,
      endsAt: cycle.endsAt,
      periodKey: `${eventKey}:${waveId}:${cycle.index}`,
    };
  }
  const waves = p97ChristmasWaveIds(tables);
  const cycle = cycleWindow(nowMs, P97_CHRISTMAS_CYCLE_MS);
  const waveId = waves[cycle.index % waves.length] ?? 1;
  return {
    waveId,
    startsAt: cycle.startsAt,
    endsAt: cycle.endsAt,
    periodKey: `${eventKey}:${waveId}:${cycle.index}`,
  };
}

export function resolveP97EventWindows(
  tables: P97FestivalTables,
  nowMs: number,
  overrides: readonly P97FestivalWindowOverride[] = [],
): P97FestivalWindow[] {
  const keys: readonly P97FestivalEventKey[] = [
    'festival_lottery',
    'cny_lottery',
    'christmas',
  ];
  return keys.map((eventKey) => {
    const override = overrides.find((entry) => entry.eventKey === eventKey);
    const base = resolveP97DefaultWave(tables, eventKey, nowMs);
    const startsAt = override?.startsAt ?? base.startsAt;
    const endsAt = override?.endsAt ?? base.endsAt;
    const overrideWaveValid =
      override?.waveId === undefined || p97WaveExists(tables, eventKey, override.waveId);
    const waveId =
      override?.waveId !== undefined && overrideWaveValid ? override.waveId : base.waveId;
    const open = override
      ? override.enabled && overrideWaveValid && nowMs >= startsAt && nowMs < endsAt
      : nowMs >= startsAt && nowMs < endsAt;
    return {
      eventKey,
      label: P97_EVENT_LABELS[eventKey],
      open,
      startsAt,
      endsAt,
      waveId,
      periodKey: override
        ? `${eventKey}:gm:${waveId}:${startsAt}:${endsAt}`
        : base.periodKey,
      source: override ? 'gm_override' : 'schedule',
    };
  });
}

export function p97WaveExists(
  tables: P97FestivalTables,
  eventKey: P97FestivalEventKey,
  waveId: number,
): boolean {
  if (eventKey === 'festival_lottery') {
    return tables.festival_lottery_item_templates.some(
      (row) => row.idfestival === waveId,
    );
  }
  if (eventKey === 'cny_lottery') {
    return tables.chinese_new_year_lottery_items.some((row) => row.idevent === waveId);
  }
  return p97ChristmasWaveIds(tables).includes(waveId);
}

export function p97FreeDraws(
  tables: P97FestivalTables,
  eventKey: P97FestivalEventKey,
  waveId: number,
): number {
  if (eventKey === 'festival_lottery') {
    const setting = tables.festival_lottery_settings.find(
      (row) => row.idfestival === waveId,
    );
    if (setting?.free_draw_time !== undefined) return setting.free_draw_time;
    const evergreen = tables.festival_lottery_settings.find(
      (row) => row.idfestival === p97DefaultFestivalWave(tables),
    );
    return evergreen?.free_draw_time ?? P97_DEFAULT_FREE_DRAWS;
  }
  return P97_DEFAULT_FREE_DRAWS;
}

export function p97DrawCostGold(
  tables: P97FestivalTables,
  _eventKey: P97FestivalEventKey,
  waveId: number,
): number {
  const row = tables.christmas_lottery_gold_costs.find(
    (entry) => entry.idwave === waveId,
  );
  if (row) return row.cost * row.times;
  const fallback = tables.christmas_lottery_gold_costs[0];
  return fallback ? fallback.cost * fallback.times : P97_DEFAULT_DRAW_COST_GOLD;
}

export function p97ChristmasShopCurrency(tables: P97FestivalTables): number {
  return tables.christmas_lottery_extra_items[0]?.treasure_type ?? 0;
}

export function p97ChristmasShopCurrencyId(tables: P97FestivalTables): string {
  const reward = resolveOriginalTreasureReward(p97ChristmasShopCurrency(tables), 1);
  if (reward?.type !== 'CURRENCY' || !reward.currencyId) {
    throw new RangeError('P9.7 圣诞商店货币未映射为可扣减的游戏内钱包');
  }
  return reward.currencyId;
}

function rowToPoolItem(
  eventKey: P97FestivalEventKey,
  waveId: number,
  input: {
    id: number;
    treasureType: number | undefined;
    param0?: number;
    amount: number;
    quality?: number;
    chance: number;
    special?: boolean;
    requiredDraws?: number;
  },
): P97FestivalPoolItem | null {
  if (input.treasureType === undefined || input.amount <= 0) return null;
  return {
    itemId: input.id,
    eventKey,
    waveId,
    treasureType: input.treasureType,
    ...(input.param0 !== undefined ? { param0: input.param0 } : {}),
    amount: input.amount,
    label: treasureLabel(input.treasureType),
    quality: input.quality ?? 0,
    chance: input.chance,
    special: input.special ?? false,
    ...(input.requiredDraws !== undefined
      ? { requiredDraws: input.requiredDraws }
      : {}),
  };
}

export function buildP97PoolItems(
  tables: P97FestivalTables,
  eventKey: P97FestivalEventKey,
  waveId: number,
): P97FestivalPoolItem[] {
  if (eventKey === 'festival_lottery') {
    return tables.festival_lottery_item_templates
      .filter((row) => row.idfestival === waveId)
      .map((row) => {
        const poolLevel = row.level ?? 1;
        return rowToPoolItem(eventKey, waveId, {
          id: row.id,
          treasureType: row.idtreasure_type,
          param0: row.param0,
          amount: row.param1 ?? 0,
          quality: row.quality,
          chance: row.ratio ?? row.draw_ratio ?? 1,
          requiredDraws: Math.max(0, poolLevel - 1) * 12,
        });
      })
      .filter((row): row is P97FestivalPoolItem => row !== null)
      .sort((a, b) => a.itemId - b.itemId);
  }
  if (eventKey === 'cny_lottery') {
    const regular = tables.chinese_new_year_lottery_items
      .filter((row) => row.idevent === waveId)
      .map((row) =>
        rowToPoolItem(eventKey, waveId, {
          id: row.id,
          treasureType: row.treasure_type,
          param0: row.param0,
          amount: row.param1 ?? 0,
          quality: row.quility,
          chance: 1,
        }),
      );
    const special = tables.chinese_new_year_lottery_special_items
      .filter((row) => row.idevent === waveId)
      .map((row) =>
        rowToPoolItem(eventKey, waveId, {
          id: row.id,
          treasureType: row.treasure_type,
          param0: row.param0,
          amount: row.param1 ?? 0,
          quality: row.quality,
          chance: 1,
          special: true,
          requiredDraws: 12,
        }),
      );
    return [...regular, ...special].filter(
      (row): row is P97FestivalPoolItem => row !== null,
    );
  }
  const mainWaves = [
    ...new Set(tables.christmas_lottery_items.map((row) => row.idwave)),
  ].sort((a, b) => a - b);
  const mainWave =
    mainWaves.filter((entry) => entry <= waveId).pop() ?? mainWaves[0] ?? waveId;
  const regular: Array<P97FestivalPoolItem | null> = tables.christmas_lottery_items
    .filter((row) => row.idwave === mainWave && !row.isspecial)
    .map((row) =>
      rowToPoolItem(eventKey, waveId, {
        id: row.id,
        treasureType: row.treasure_type,
        param0: row.param0,
        amount: row.param1,
        chance: row.chance,
      }),
    );
  const special: Array<P97FestivalPoolItem | null> = tables.christmas_lottery_items
    .filter((row) => row.idwave === mainWave && row.isspecial)
    .map((row) =>
      rowToPoolItem(eventKey, waveId, {
        id: row.id,
        treasureType: row.treasure_type,
        param0: row.param0,
        amount: row.param1,
        chance: row.chance,
        special: true,
        requiredDraws: row.specialitemfreetimes ?? 0,
      }),
    );
  const extra: Array<P97FestivalPoolItem | null> = tables.christmas_lottery_extra_items
    .filter((row) => row.idwave === waveId)
    .map((row) =>
      rowToPoolItem(eventKey, waveId, {
        id: row.id,
        treasureType: row.treasure_type,
        amount: row.param1,
        chance: row.chance,
        special: true,
      }),
    );
  return [...regular, ...special, ...extra].filter(
    (row): row is P97FestivalPoolItem => row !== null,
  );
}

export function p97FestivalDrawLevel(
  tables: P97FestivalTables,
  waveId: number,
  totalDrawsBefore: number,
): number {
  const setting = tables.festival_lottery_settings.find(
    (row) => row.idfestival === waveId,
  );
  const rows = tables.festival_lottery_item_templates.filter(
    (row) => row.idfestival === waveId,
  );
  const maxLevel = Math.max(1, ...rows.map((row) => row.level ?? 1));
  const perLevel = Math.max(1, setting?.item_num ?? 12);
  return Math.min(maxLevel, Math.floor(totalDrawsBefore / perLevel) + 1);
}

export function selectP97DrawItem(
  tables: P97FestivalTables,
  eventKey: P97FestivalEventKey,
  waveId: number,
  playerLevel: number,
  totalDrawsBefore: number,
  roll: number,
): P97FestivalPoolItem | null {
  const all = buildP97PoolItems(tables, eventKey, waveId).filter((row) => !row.special);
  if (all.length === 0) return null;
  let eligible = all;
  if (eventKey === 'festival_lottery') {
    const targetLevel = p97FestivalDrawLevel(tables, waveId, totalDrawsBefore);
    const rawRows = new Map(
      tables.festival_lottery_item_templates.map((row) => [row.id, row]),
    );
    eligible = all.filter((item) => {
      const raw = rawRows.get(item.itemId);
      const level = raw?.level ?? 1;
      const charLevel = raw?.char_level;
      return (
        level === targetLevel &&
        (charLevel === undefined || charLevel <= playerLevel)
      );
    });
    if (eligible.length === 0) {
      eligible = all.filter((item) => {
        const raw = rawRows.get(item.itemId);
        return (raw?.level ?? 1) === 1;
      });
    }
  }
  const index = wp14bPickWeightedIndex(
    eligible.map((item) => item.chance),
    roll,
  );
  return index >= 0 ? eligible[index]! : null;
}

export function buildP97ChristmasTiers(
  tables: P97FestivalTables,
  waveId: number,
): Array<{
  tierId: number;
  requiredDraws: number;
  title: string;
  rawRewards: Wp14bRawReward[];
}> {
  return tables.christmas_lottery_times_awards
    .filter((row) => row.idwave === waveId)
    .sort((a, b) => a.times - b.times)
    .map((row) => ({
      tierId: row.id,
      requiredDraws: row.times,
      title: `累计 ${row.times} 抽奖励`,
      rawRewards: [
        makeRawReward(row.treasure_type, row.param1, row.param0),
      ],
    }));
}

export function buildP97CnySpecialTiers(
  tables: P97FestivalTables,
  waveId: number,
): Array<{
  tierId: number;
  requiredDraws: number;
  title: string;
  rawRewards: Wp14bRawReward[];
}> {
  const regularCount = tables.chinese_new_year_lottery_items.filter(
    (row) => row.idevent === waveId,
  ).length;
  return tables.chinese_new_year_lottery_special_items
    .filter((row) => row.idevent === waveId)
    .map((row) => ({
      tierId: row.id,
      requiredDraws: Math.max(1, regularCount),
      title: `完成本轮 ${regularCount} 抽必得`,
      rawRewards: [
        makeRawReward(row.treasure_type ?? 0, row.param1 ?? 0, row.param0),
      ],
    }));
}

export function buildP97ChristmasSpecialTiers(
  tables: P97FestivalTables,
  waveId: number,
): Array<{
  tierId: number;
  requiredDraws: number;
  title: string;
  rawRewards: Wp14bRawReward[];
}> {
  return tables.christmas_lottery_items
    .filter(
      (row) =>
        row.idwave === waveId &&
        row.isspecial === true &&
        (row.specialitemfreetimes ?? 0) > 0,
    )
    .sort(
      (a, b) =>
        (a.specialitemfreetimes ?? 0) - (b.specialitemfreetimes ?? 0) ||
        a.id - b.id,
    )
    .map((row) => ({
      tierId: row.id,
      requiredDraws: row.specialitemfreetimes ?? 0,
      title: `圣诞特殊保底 · 累计 ${row.specialitemfreetimes} 抽`,
      rawRewards: [makeRawReward(row.treasure_type, row.param1, row.param0)],
    }));
}

export function buildP97ChristmasExtraItems(
  tables: P97FestivalTables,
  waveId: number,
): P97FestivalPoolItem[] {
  return tables.christmas_lottery_extra_items
    .filter((row) => row.idwave === waveId)
    .map((row) =>
      rowToPoolItem('christmas', waveId, {
        id: row.id,
        treasureType: row.treasure_type,
        amount: row.param1,
        chance: row.chance,
        special: true,
      }),
    )
    .filter((row): row is P97FestivalPoolItem => row !== null);
}

export function buildP97ChristmasRechargeTiers(
  tables: P97FestivalTables,
  rechargeId: number,
): Array<{
  chestRank: number;
  requiredGold: number;
  rawRewards: Wp14bRawReward[];
}> {
  return tables.christmas_recharges
    .filter((row) => row.idrecharge === rechargeId)
    .sort((a, b) => a.chest_rank - b.chest_rank)
    .map((row) => ({
      chestRank: row.chest_rank,
      requiredGold: row.gold_recharge,
      rawRewards: tables.christmas_recharge_chests
        .filter(
          (chest) =>
            chest.idrecharge === row.idrecharge &&
            chest.chest_rank === row.chest_rank,
        )
        .map((chest) =>
          makeRawReward(chest.treasure_type, chest.param1, chest.param0),
        ),
    }));
}

export function buildP97ChristmasShopReward(
  row: ChristmasShopRow,
): Wp14bRawReward[] {
  if ((row.param1 ?? 0) <= 0) return [];
  return [makeRawReward(row.treasure_type ?? 0, row.param1 ?? 0, row.param0)];
}

export function p97RewardsToApplied(rawRewards: readonly Wp14bRawReward[]): Reward[] {
  const merged = new Map<string, Reward>();
  for (const raw of rawRewards) {
    const reward =
      raw.treasureType === 0
        ? ({
            type: 'CURRENCY',
            currencyId: 'general_card',
            currencyLabel: '将领卡牌',
            amount: Math.max(0, Math.trunc(raw.amount)),
          } satisfies Reward)
        : resolveOriginalTreasureReward(raw.treasureType, raw.amount);
    if (!reward || reward.amount <= 0) {
      throw new RangeError(
        `P9.7 WP17 原版资源类型 ${raw.treasureType}（${raw.label}）尚未映射，拒绝静默发空奖`,
      );
    }
    const key =
      reward.type === 'ITEM'
        ? `ITEM:${reward.itemId ?? ''}`
        : reward.type === 'CURRENCY'
          ? `CURRENCY:${reward.currencyId ?? ''}`
          : reward.type;
    const existing = merged.get(key);
    if (existing) merged.set(key, { ...existing, amount: existing.amount + reward.amount });
    else merged.set(key, reward);
  }
  return [...merged.values()];
}
