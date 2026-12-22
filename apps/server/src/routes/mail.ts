/**
 * WP6 mailbox routes: inbox, mark read, claim one/all and clear completed reads.
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  MailIdParamsSchema,
  MailListQuerySchema,
  type MailActionResponse,
  type MailClaimAllResponse,
  type MailClaimResponse,
  type MailClearReadResponse,
  type MailListResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  claimAllMails,
  claimMail,
  clearReadMails,
  getMailList,
  markMailRead,
} from '../services/mail.js';

export const mailRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'mail');

  app.get('/mails', { preHandler: guard }, async (request): Promise<MailListResponse> => {
    const auth = getAuth(request);
    const query = parseInput(MailListQuerySchema, request.query ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getMailList(repos, ctx.tables, auth.playerId, query, now);
    });
  });

  app.post('/mails/claim-all', { preHandler: guard }, async (request): Promise<MailClaimAllResponse> => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimAllMails(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.delete('/mails/clear-read', { preHandler: guard }, async (request): Promise<MailClearReadResponse> => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return clearReadMails(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.post('/mails/:id/read', { preHandler: guard }, async (request): Promise<MailActionResponse> => {
    const auth = getAuth(request);
    const params = parseInput(MailIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return markMailRead(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.post('/mails/:id/claim', { preHandler: guard }, async (request): Promise<MailClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(MailIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimMail(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });
};
