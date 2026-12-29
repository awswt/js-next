/**
 * 阶段 7 Wave 7D · 62 校场夺帅（公平 Draft PvP）REST 路由。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1
 */
import type { FastifyPluginAsync } from 'fastify';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  DraftCurrentResponseSchema,
  DraftInviteRequestSchema,
  DraftInviteResponseSchema,
  DraftOrderRequestSchema,
  DraftPickFormationRequestSchema,
  DraftPickHeroRequestSchema,
  DraftPlaceRequestSchema,
  DraftSessionResponseSchema,
  DraftSimpleActionRequestSchema,
} from '@js/shared';
import { ensureWave7DraftDuelSchema, getWave7DraftDuelTables } from '../db/wave7-draft-duel.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  acceptDraft,
  cancelDraft,
  getCurrentDraft,
  getDraftSession,
  inviteDraftDuel,
  pickDraftFormation,
  pickDraftHero,
  placeDraftFormation,
  submitDraftOrder,
} from '../services/wave7-draft-duel.js';

const IdParamsSchema = z.object({ id: z.string().min(1) });

export const wave7DraftDuelRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  const notifyDraftUpdate = async (id: string): Promise<void> => {
    try {
      const t = getWave7DraftDuelTables().wave7DraftSessions;
      const rows = await ctx.db.withTransaction(async (tx) =>
        tx.select({ hostId: t.hostId, guestId: t.guestId, status: t.status, version: t.version }).from(t).where(eq(t.id, id)).limit(1),
      );
      const row = rows[0];
      if (!row) return;
      const payload = { sessionId: id, status: row.status, version: row.version };
      for (const playerId of [row.hostId, row.guestId]) {
        try {
          app.wsHub.sendToPlayer(playerId, 'notifications', 'wp15:draft:update', payload);
        } catch {
          // 实时通知尽力而为；REST 轮询是权威兜底。
        }
      }
    } catch {
      // 推送失败不影响已提交的事务结果。
    }
  };

  app.get('/draft-duels/current', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const response = await getCurrentDraft(ctx, auth.playerId);
    return DraftCurrentResponseSchema.parse(response);
  });

  app.post('/draft-duels/invite', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(DraftInviteRequestSchema, request.body ?? {});
    const response = await inviteDraftDuel(ctx, auth.playerId, body, {
      isOnline: (id) => app.wsHub.onlinePlayerIds().includes(id),
      isInPvpBattle: (id) => app.wsHub.isPlayerInPvpBattle(id),
    });
    if (response.duelId) await notifyDraftUpdate(response.duelId);
    return DraftInviteResponseSchema.parse(response);
  });

  app.get('/draft-duels/:id', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const response = await getDraftSession(ctx, auth.playerId, params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/accept', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftSimpleActionRequestSchema, request.body ?? {});
    const response = await acceptDraft(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/cancel', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftSimpleActionRequestSchema, request.body ?? {});
    const response = await cancelDraft(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/order', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftOrderRequestSchema, request.body ?? {});
    const response = await submitDraftOrder(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/pick-hero', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftPickHeroRequestSchema, request.body ?? {});
    const response = await pickDraftHero(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/pick-formation', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftPickFormationRequestSchema, request.body ?? {});
    const response = await pickDraftFormation(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });

  app.post('/draft-duels/:id/place', { preHandler: authOnly }, async (request) => {
    await ensureWave7DraftDuelSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(IdParamsSchema, request.params ?? {});
    const body = parseInput(DraftPlaceRequestSchema, request.body ?? {});
    const response = await placeDraftFormation(ctx, auth.playerId, params.id, body);
    await notifyDraftUpdate(params.id);
    return DraftSessionResponseSchema.parse(response);
  });
};

