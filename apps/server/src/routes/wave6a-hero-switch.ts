import type { FastifyPluginAsync } from 'fastify';
import {
  HeroSwitchPreviewResponseSchema,
  HeroSwitchRequestSchema,
  HeroSwitchResponseSchema,
  type HeroSwitchPreviewResponse,
  type HeroSwitchResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { ensureWp10Schema } from '../db/wp10-equipment-tech.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { executeHeroSwitch, previewHeroSwitch } from '../services/hero-switch.js';

/**
 * Wave 6A · T6A-3 武将互换 / 培养无损转换路由。
 * 挂载于 `/api/v1` 前缀下；仅做通用登录鉴权（不加额外功能等级解锁锁）。
 */
export const wave6aHeroSwitchRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  await ensureWp10Schema(ctx.db);
  const auth = requireAuth(ctx);

  app.post(
    '/heroes/switch/preview',
    { preHandler: auth },
    async (request): Promise<HeroSwitchPreviewResponse> => {
      const body = parseInput(HeroSwitchRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      // preview 使用只读事务取得一致性快照，服务内部纯只读、不写库
      const result = await ctx.db.withTransaction((tx) =>
        previewHeroSwitch(createRepositories(tx), ctx.tables, playerId, body, ctx.now()),
      );
      return HeroSwitchPreviewResponseSchema.parse(result);
    },
  );

  app.post(
    '/heroes/switch',
    { preHandler: auth },
    async (request): Promise<HeroSwitchResponse> => {
      const body = parseInput(HeroSwitchRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const result = await ctx.db.withTransaction((tx) =>
        executeHeroSwitch(createRepositories(tx), ctx.tables, playerId, body, ctx.now()),
      );
      return HeroSwitchResponseSchema.parse(result);
    },
  );
};
