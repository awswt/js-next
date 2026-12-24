import {
  AnnouncementViewSchema,
  MallBuyResponseSchema,
  MallCrownApplicationViewSchema,
  MallEggDrawResponseSchema,
  MallEggStateResponseSchema,
  MallLedgerResponseSchema,
  MallOverviewResponseSchema,
  MallPrivilegeActionResponseSchema,
  PaymentOrderIntentSchema,
  type CreatePaymentOrderRequest,
  type MallBuyRequest,
  type MallCrownApplyRequest,
  type MallEggDrawRequest,
  type MallPrivilegeActionRequest,
} from '@js/shared';
import { z } from 'zod';
import { apiRequest } from './http';

const ActiveAnnouncementsResponseSchema = z.object({
  serverNow: z.number(),
  announcements: z.array(AnnouncementViewSchema),
});

const CrownMineResponseSchema = z.object({
  items: z.array(MallCrownApplicationViewSchema),
});

const CrownApplyResponseSchema = z.object({
  application: MallCrownApplicationViewSchema,
});

export function makeMallRequestId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

export const p10PlayerMallApi = {
  overview: () =>
    apiRequest('/mall/overview', {
      schema: MallOverviewResponseSchema,
    }),
  buy: (body: MallBuyRequest) =>
    apiRequest('/mall/buy', {
      method: 'POST',
      body,
      schema: MallBuyResponseSchema,
    }),
  activatePrivilege: (body: MallPrivilegeActionRequest) =>
    apiRequest('/mall/privilege/activate', {
      method: 'POST',
      body,
      schema: MallPrivilegeActionResponseSchema,
    }),
  claimPrivilege: (body: MallPrivilegeActionRequest) =>
    apiRequest('/mall/privilege/claim', {
      method: 'POST',
      body,
      schema: MallPrivilegeActionResponseSchema,
    }),
  eggState: () =>
    apiRequest('/mall/egg/state', {
      schema: MallEggStateResponseSchema,
    }),
  eggDraw: (body: MallEggDrawRequest) =>
    apiRequest('/mall/egg/draw', {
      method: 'POST',
      body,
      schema: MallEggDrawResponseSchema,
    }),
  ledger: () =>
    apiRequest('/mall/ledger', {
      schema: MallLedgerResponseSchema,
    }),
  myCrownApplications: () =>
    apiRequest('/mall/crown/mine', {
      schema: CrownMineResponseSchema,
    }),
  applyCrown: (body: MallCrownApplyRequest) =>
    apiRequest('/mall/crown/apply', {
      method: 'POST',
      body,
      schema: CrownApplyResponseSchema,
    }),
  activeAnnouncements: () =>
    apiRequest('/announcements/active', {
      auth: false,
      schema: ActiveAnnouncementsResponseSchema,
    }),
  createPaymentOrder: (body: CreatePaymentOrderRequest) =>
    apiRequest('/payments/orders', {
      method: 'POST',
      body,
      schema: PaymentOrderIntentSchema,
    }),
};
