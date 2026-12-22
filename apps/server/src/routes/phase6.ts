/**
 * /api/v1/gm/* 与 /api/v1/backup/*（Phase 6）。
 * 所有接口都要求登录，且只能作用于 JWT 所属玩家；GM 指令受 ENABLE_GM 总开关保护。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  BackupImportRequestSchema,
  GmEmptyRequestSchema,
  GmGrantRequestSchema,
  GmSetLevelRequestSchema,
  type GmActionResponse,
  type GmStatusResponse,
} from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { exportPlayerBackup, importPlayerBackup } from '../services/backup.js';
import { grantResource, isGmEnabled, refillStamina, setPlayerLevel, unlockMainHeroStarters } from '../services/gm.js';

const BACKUP_BODY_LIMIT = 4 * 1024 * 1024;

export const phase6Routes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuth(ctx);

  app.get('/gm/status', { preHandler: auth }, async (): Promise<GmStatusResponse> => ({
    enabled: isGmEnabled(ctx),
  }));

  app.post('/gm/grant', { preHandler: auth }, async (request): Promise<GmActionResponse> => {
    const input = parseInput(GmGrantRequestSchema, request.body ?? {});
    return grantResource(ctx, getAuth(request), input, ctx.now());
  });

  app.post('/gm/level', { preHandler: auth }, async (request): Promise<GmActionResponse> => {
    const input = parseInput(GmSetLevelRequestSchema, request.body ?? {});
    return setPlayerLevel(ctx, getAuth(request), input, ctx.now());
  });

  app.post('/gm/stamina', { preHandler: auth }, async (request): Promise<GmActionResponse> => {
    parseInput(GmEmptyRequestSchema, request.body ?? {});
    return refillStamina(ctx, getAuth(request), ctx.now());
  });
  app.post('/gm/main-hero-unlock-starters', { preHandler: auth }, async (request): Promise<GmActionResponse> => {
    parseInput(GmEmptyRequestSchema, request.body ?? {});
    return unlockMainHeroStarters(ctx, getAuth(request), ctx.now());
  });

  app.get('/backup/export', { preHandler: auth }, async (request) => {
    const session = getAuth(request);
    return exportPlayerBackup(ctx.db, session.playerId, ctx.now(), ctx.jwtSecret);
  });

  app.post(
    '/backup/import',
    { preHandler: auth, bodyLimit: BACKUP_BODY_LIMIT },
    async (request) => {
      const input = parseInput(BackupImportRequestSchema, request.body ?? {});
      return importPlayerBackup(ctx.db, ctx.tables, getAuth(request), input.backup, ctx.now(), {
        jwtSecret: ctx.jwtSecret,
        gmEnabled: isGmEnabled(ctx),
      });
    },
  );
};
