/**
 * Phase 7 WT-2 REST 路由：神器/法宝 + 宝石镶嵌合成与套装 + 符文合成装配。
 * 所有写操作都在事务内调用权威服务完成，前端仅提交意图。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  ARTIFACT_GEM_TAB_UNLOCKS,
  P7ActivateGemSuitRequestSchema,
  P7CraftGemRequestSchema,
  P7CraftRuneRequestSchema,
  P7EquipArtifactRequestSchema,
  P7EquipRuneRequestSchema,
  P7ForgeArtifactRequestSchema,
  P7SocketGemRequestSchema,
  P7SynthesizeGemRequestSchema,
  P7SynthesizeRuneRequestSchema,
  P7UpgradeArtifactRequestSchema,
  type P7CatalogResponse,
  type P7StateResponse,
} from '@js/shared';
import { ensureP7Schema } from '../db/p7-artifact-gem.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { requireAuthAndMinLevel, requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { parseInput } from '../lib/errors.js';
import {
  activateGemSuit,
  buildP7PlayerState,
  craftGem,
  craftRune,
  equipArtifact,
  equipRune,
  forgeArtifact,
  loadP7Tables,
  socketGem,
  synthesizeGem,
  synthesizeRune,
  upgradeArtifact,
} from '../services/p7-artifact-gem.js';

export const p7ArtifactGemRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuthAndUnlock(ctx, 'artifact-gem');
  const gemRuneAuth = requireAuthAndMinLevel(
    ctx,
    ARTIFACT_GEM_TAB_UNLOCKS.gem,
    '宝石与符文',
    'artifact-gem',
  );

  await ensureP7Schema(ctx.db);
  const p7Tables = await loadP7Tables(ctx.tables.dir);

  app.get('/p7/catalog', { preHandler: auth }, async (): Promise<P7CatalogResponse> => p7Tables);

  app.get('/p7/state', { preHandler: auth }, async (request): Promise<P7StateResponse> => {
    const { playerId } = getAuth(request);
    const state = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return buildP7PlayerState(tx, repos, p7Tables, playerId);
    });
    return { state };
  });

  app.post('/p7/artifacts/forge', { preHandler: auth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7ForgeArtifactRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return forgeArtifact(tx, repos, ctx.tables, p7Tables, playerId, body.templateId, now);
    });
  });

  app.post('/p7/artifacts/upgrade', { preHandler: auth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7UpgradeArtifactRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return upgradeArtifact(tx, repos, ctx.tables, p7Tables, playerId, body.artifactId, body.mode, now);
    });
  });

  app.post('/p7/artifacts/equip', { preHandler: auth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7EquipArtifactRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return equipArtifact(tx, repos, ctx.tables, p7Tables, playerId, body.heroId, body.artifactId, now);
    });
  });

  app.post('/p7/gems/craft', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7CraftGemRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return craftGem(tx, repos, ctx.tables, p7Tables, playerId, body.templateId, now);
    });
  });

  app.post('/p7/gems/socket', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7SocketGemRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return socketGem(tx, repos, ctx.tables, p7Tables, playerId, body.heroId, body.socketIndex, body.gemId, now);
    });
  });

  app.post('/p7/gems/synthesize', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7SynthesizeGemRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return synthesizeGem(
        tx,
        repos,
        ctx.tables,
        p7Tables,
        playerId,
        body.mode,
        body.primaryGemId,
        body.materialGemIds,
        body.targetTemplateId,
        now,
      );
    });
  });

  app.post('/p7/gems/activate-suit', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7ActivateGemSuitRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return activateGemSuit(tx, repos, ctx.tables, p7Tables, playerId, body.heroId, body.suitId, now);
    });
  });

  app.post('/p7/runes/craft', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7CraftRuneRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return craftRune(tx, repos, ctx.tables, p7Tables, playerId, body.runeType, now);
    });
  });

  app.post('/p7/runes/synthesize', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7SynthesizeRuneRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return synthesizeRune(tx, repos, ctx.tables, p7Tables, playerId, body.primaryRuneId, body.materialRuneIds, now);
    });
  });

  app.post('/p7/runes/equip', { preHandler: gemRuneAuth }, async (request) => {
    const { playerId } = getAuth(request);
    const body = parseInput(P7EquipRuneRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return equipRune(tx, repos, ctx.tables, p7Tables, playerId, body.heroId, body.slotIndex, body.runeId, now);
    });
  });
};
