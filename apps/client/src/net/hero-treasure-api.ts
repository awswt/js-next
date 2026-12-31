import { HeroTreasureStateSchema, type HeroTreasureState } from '@js/shared';
import { z } from 'zod';
import { apiRequest } from './http';

export const HeroTreasureBuyResponseSchema = z.object({
  operate: z.string(),
  id: z.number().int(),
  cost: z.number(),
  rewards: z.array(
    z.object({
      type: z.string(),
      currencyId: z.string().optional(),
      currencyLabel: z.string().optional(),
      amount: z.number().optional(),
    }).passthrough(),
  ),
  state: HeroTreasureStateSchema,
});
export type HeroTreasureBuyResponse = z.infer<typeof HeroTreasureBuyResponseSchema>;

export const heroTreasureApi = {
  state(signal?: AbortSignal): Promise<HeroTreasureState> {
    return apiRequest('/wp13/hero-treasure/state', { method: 'GET', schema: HeroTreasureStateSchema, signal });
  },
  buy(id: number, requestId?: string): Promise<HeroTreasureBuyResponse> {
    return apiRequest('/wp13/hero-treasure/buy', {
      method: 'POST',
      body: requestId ? { id, requestId } : { id },
      schema: HeroTreasureBuyResponseSchema,
    });
  },
};

export const heroTreasureState = () => heroTreasureApi.state();
export const buyHeroTreasure = (id: number, requestId?: string) => heroTreasureApi.buy(id, requestId);
