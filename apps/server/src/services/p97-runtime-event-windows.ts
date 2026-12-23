import {
  resolveP97EventWindows,
  type PaymentDefaultEventWindow,
} from '@js/shared';
import type { AppContext } from '../context.js';
import {
  buildLimitedShopDefaultWindow,
  loadP97LimitedShopSeed,
} from './p97-limited-shops.js';
import { loadP97FestivalsConfig } from './p97-festivals.js';
import { P97_MONETIZATION_EVENT_WINDOWS } from './p97-monetization-events.js';

export async function resolveP97RuntimeDefaultWindows(
  ctx: AppContext,
  now: number,
): Promise<readonly PaymentDefaultEventWindow[]> {
  const [limitedShopSeed, festivals] = await Promise.all([
    loadP97LimitedShopSeed(ctx.tables.dir),
    loadP97FestivalsConfig(ctx.tables.dir),
  ]);
  const limitedShop = buildLimitedShopDefaultWindow(limitedShopSeed, now);
  const festivalWindows: PaymentDefaultEventWindow[] = resolveP97EventWindows(
    festivals.tables,
    now,
  ).map((window) => ({
    eventKey: window.eventKey,
    enabled: true,
    startsAt: window.startsAt,
    endsAt: window.endsAt,
    waveId: String(window.waveId),
  }));
  return [limitedShop, ...festivalWindows, ...P97_MONETIZATION_EVENT_WINDOWS];
}
