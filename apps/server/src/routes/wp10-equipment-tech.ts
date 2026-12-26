/**
 * Phase 9.5 WP10 REST 路由：装备/玄铁炼化、护符神铸、法宝降级/继承/制衡、
 * 宝石/符石、1,200 节点科技树按分支懒加载与研究。
 *
 * 所有写操作均在 `ctx.db.withTransaction` 内交由权威服务执行，失败整事务回滚。
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  Wp10AmuletEquipRequestSchema,
  Wp10AmuletExchangeRequestSchema,
  Wp10ArtifactEquipRequestSchema,
  Wp10ArtifactExchangeRequestSchema,
  Wp10ArtifactInheritRequestSchema,
  Wp10BatchForgeEquipmentRequestSchema,
  Wp10EquipEquipmentRequestSchema,
  Wp10ForgeEquipmentRequestSchema,
  Wp10ForgeExchangeRequestSchema,
  Wp10GemPlaceRequestSchema,
  Wp10GemSuitActivateRequestSchema,
  Wp10GemTrainRequestSchema,
  Wp10RuneEquipRequestSchema,
  Wp10RuneFuseRequestSchema,
  Wp10RuneRapidUpRequestSchema,
  Wp10TechBranchQuerySchema,
  Wp10TechNodeUpRequestSchema,
  type Wp10EquipmentSetsResponse,
  type Wp10MutationResponse,
  type Wp10StateResponse,
  type Wp10TechBranchResponse,
} from '@js/shared';
import { ensureWp10Schema } from '../db/wp10-equipment-tech.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { authenticateToken, extractBearerToken, getAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activateGemSuit,
  batchForgeEquipment,
  buildEquipmentSetsResponse,
  buildWp10MutationResponse,
  buildWp10PlayerState,
  buyTechQueueSlot,
  clearTechQueueCd,
  disassembleAmulet,
  disassembleGem,
  downgradeArtifact,
  equipAmulet,
  equipArtifact,
  equipRune,
  equipWp10Equipment,
  exchangeAmulet,
  exchangeArtifact,
  exchangeForgeEquipment,
  forgeAmulet,
  forgeEquipment,
  fuseRunes,
  getTechBranch,
  getTechBranches,
  getTechNode,
  inheritArtifact,
  loadWp10Catalog,
  loadWp10Tables,
  openAmuletSlot,
  placeGem,
  rapidUpRune,
  researchTechNode,
  trainGem,
  unequipRune,
  unloadGem,
  upgradeArtifact,
  zhihengArtifact,
  type Wp10ActionOutcome,
} from '../services/wp10-equipment-tech.js';

type AuthRepoRunner = <T>(
  request: FastifyRequest,
  fn: (ctx: {
    repos: Repositories;
    tables: Awaited<ReturnType<typeof loadWp10Tables>>;
    playerId: string;
    now: number;
    nextRandom: () => number;
  }) => Promise<T>,
) => Promise<T>;

function parseIdParam(request: FastifyRequest, key = 'id'): string {
  const params = request.params as Record<string, unknown>;
  const value = params[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw appError('VALIDATION_ERROR', '缺少路径参数', { param: key });
  }
  return value;
}

function parseNodeId(request: FastifyRequest, key = 'id'): number {
  const raw = parseIdParam(request, key);
  const nodeId = Number(raw);
  if (!Number.isInteger(nodeId) || nodeId <= 0) {
    throw appError('VALIDATION_ERROR', '科技节点 ID 非法', { nodeId: raw });
  }
  return nodeId;
}

export const wp10EquipmentTechRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  // Ch.75：WP10 神铸/护符/法宝/宝石/符石/科技树 路由级等级硬锁（未达门槛统一 403 PREREQUISITE_NOT_MET）。
  const auth = requireAuthAndUnlock(ctx, 'wp10-equipment-tech');

  await ensureWp10Schema(ctx.db);

  const runAuth: AuthRepoRunner = (request, fn) => {
    const { playerId } = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const tables = await loadWp10Tables(ctx.tables.dir);
      return fn({
        repos,
        tables,
        playerId,
        now,
        nextRandom: () => ctx.nextSeed() / 0x1_0000_0000,
      });
    });
  };

  const mutate = (
    request: FastifyRequest,
    fn: (params: {
      repos: Repositories;
      tables: Awaited<ReturnType<typeof loadWp10Tables>>;
      playerId: string;
      now: number;
      nextRandom: () => number;
    }) => Promise<Wp10ActionOutcome>,
  ): Promise<Wp10MutationResponse> =>
    runAuth(request, async (params) => {
      const outcome = await fn(params);
      return buildWp10MutationResponse(params.repos, params.tables, params.playerId, outcome, params.now);
    });

  /* ------------------------------ 配置与状态 ------------------------------ */

  app.get('/wp10/catalog', { preHandler: auth }, async () => loadWp10Catalog(ctx.tables.dir));

  app.get('/wp10/state', { preHandler: auth }, async (request): Promise<Wp10StateResponse> => {
    const { state } = await runAuth(request, async ({ repos, tables, playerId, now }) => ({
      state: await buildWp10PlayerState(repos, tables, playerId, now),
    }));
    return { state };
  });

  /* ------------------------------ 装备 / 套装 ----------------------------- */

  app.get(
    '/equipment/sets',
    { preHandler: auth },
    async (request): Promise<Wp10EquipmentSetsResponse> =>
      runAuth(request, async ({ repos, tables, playerId, now }) => {
        const state = await buildWp10PlayerState(repos, tables, playerId, now);
        return buildEquipmentSetsResponse(tables, state);
      }),
  );

  app.post('/equipment/forge', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ForgeEquipmentRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now, nextRandom }) =>
      forgeEquipment(repos, tables, playerId, body, now, nextRandom),
    );
  });

  app.post('/equipment/batch-forge', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10BatchForgeEquipmentRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now, nextRandom }) =>
      batchForgeEquipment(repos, tables, playerId, body, now, nextRandom),
    );
  });

  app.post('/equipment/forge/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ForgeExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeForgeEquipment(repos, tables, playerId, { equipmentId: body.equipmentId }, now),
    );
  });

  app.post('/equipment/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10EquipEquipmentRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) =>
      equipWp10Equipment(repos, playerId, { equipmentId: id, heroId: body.heroId }, now),
    );
  });

  /* ---------------------------------- 护符 --------------------------------- */

  app.post('/amulets/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10AmuletExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeAmulet(repos, tables, playerId, body, now),
    );
  });

  app.post('/amulets/:id/slot-open', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => openAmuletSlot(repos, tables, playerId, id, now));
  });

  app.post('/amulets/:id/forge', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => forgeAmulet(repos, tables, playerId, id, now));
  });

  app.post('/amulets/:id/disassemble', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) =>
      disassembleAmulet(repos, tables, playerId, id, now),
    );
  });

  app.post('/amulets/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10AmuletEquipRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => equipAmulet(repos, playerId, id, body, now));
  });

  /* --------------------------------- 法宝 ---------------------------------- */

  app.post('/artifacts/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ArtifactExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeArtifact(repos, tables, playerId, body, now),
    );
  });

  app.post('/artifacts/:id/upgrade', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => upgradeArtifact(repos, tables, playerId, id, now));
  });

  app.post('/artifacts/:id/downgrade', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => downgradeArtifact(repos, tables, playerId, id, now));
  });

  app.post('/artifacts/:id/inherit', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10ArtifactInheritRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      inheritArtifact(repos, tables, playerId, id, body, now),
    );
  });

  app.post('/artifacts/:id/zhiheng', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => zhihengArtifact(repos, tables, playerId, id, now));
  });

  app.post('/artifacts/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10ArtifactEquipRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => equipArtifact(repos, playerId, id, body, now));
  });

  /* --------------------------------- 宝石 ---------------------------------- */

  app.post('/gems/:id/train', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10GemTrainRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => trainGem(repos, tables, playerId, id, body, now));
  });

  app.post('/gems/:id/swap', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10GemPlaceRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => placeGem(repos, playerId, id, body, now));
  });

  app.post('/gems/:id/unload', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, playerId, now }) => unloadGem(repos, playerId, id, now));
  });

  app.post('/gems/:id/disassemble', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => disassembleGem(repos, tables, playerId, id, now));
  });

  app.post('/gems/suits/activate', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10GemSuitActivateRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => activateGemSuit(repos, tables, playerId, body, now));
  });

  /* --------------------------------- 符石 ---------------------------------- */

  app.post('/runes/:id/fuse', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneFuseRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => fuseRunes(repos, tables, playerId, id, body, now));
  });

  app.post('/runes/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneEquipRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => equipRune(repos, playerId, id, body, now));
  });

  app.post('/runes/:id/unequip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, playerId, now }) => unequipRune(repos, playerId, id, now));
  });

  app.post('/runes/:id/rapid-up', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneRapidUpRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => rapidUpRune(repos, tables, playerId, id, body, now));
  });

  /* -------------------------------- 科技树 --------------------------------- */

  app.get('/tech-tree/branches', async () => getTechBranches(ctx.tables.dir));

  const optionalTechLevels = async (
    request: FastifyRequest,
  ): Promise<{ techLevels: Record<string, number> }> => {
    let authCtx = request.auth;
    if (!authCtx) {
      const bearer = extractBearerToken(request.headers.authorization);
      if (bearer) {
        try {
          authCtx = authenticateToken(ctx, bearer);
        } catch {
          authCtx = null;
        }
      }
    }
    if (!authCtx) return { techLevels: {} };
    const playerId = authCtx.playerId;
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const tables = await loadWp10Tables(ctx.tables.dir);
      // 结算到期的排队研究后再读取当前分支等级
      const state = await buildWp10PlayerState(repos, tables, playerId, ctx.now());
      return { techLevels: state.techNodes };
    });
  };

  const branchHandler = async (request: FastifyRequest, branchOverride?: number): Promise<Wp10TechBranchResponse> => {
    const rawQuery = request.query as Record<string, unknown>;
    const parsed = parseInput(Wp10TechBranchQuerySchema, {
      ...rawQuery,
      ...(branchOverride !== undefined ? { branch: branchOverride } : {}),
    });
    const { techLevels } = await optionalTechLevels(request);
    return getTechBranch(ctx.tables.dir, null, { ...parsed }).then((result) => ({
      ...result,
      nodes: result.nodes.map((node) => ({
        ...node,
        currentLevel: techLevels[String(node.id)] ?? 0,
      })),
    }));
  };

  app.get('/tech-tree/branch', async (request): Promise<Wp10TechBranchResponse> => branchHandler(request));
  app.get('/tech-tree/branch/:branch', async (request): Promise<Wp10TechBranchResponse> => {
    const raw = parseIdParam(request, 'branch');
    const branch = Number(raw);
    if (!Number.isInteger(branch) || branch <= 0) throw appError('VALIDATION_ERROR', '科技分支非法', { branch: raw });
    return branchHandler(request, branch);
  });

  app.get('/tech-tree/node/:id', { preHandler: auth }, async (request) => {
    const nodeId = parseNodeId(request);
    const { techLevels } = await optionalTechLevels(request);
    return getTechNode(ctx.tables.dir, nodeId, techLevels[String(nodeId)] ?? 0);
  });

  app.get('/tech-tree/state', { preHandler: auth }, async (request): Promise<Wp10StateResponse> => {
    const { state } = await runAuth(request, async ({ repos, tables, playerId, now }) => ({
      state: await buildWp10PlayerState(repos, tables, playerId, now),
    }));
    return { state };
  });

  app.post('/tech-tree/node/:id/up', { preHandler: auth }, async (request) => {
    const nodeId = parseNodeId(request);
    const body = parseInput(Wp10TechNodeUpRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      researchTechNode(repos, tables, playerId, nodeId, body, now),
    );
  });

  const queueBuyHandler = (request: FastifyRequest): Promise<Wp10MutationResponse> =>
    mutate(request, ({ repos, tables, playerId, now }) => buyTechQueueSlot(repos, tables, playerId, now));
  const cdClearHandler = (request: FastifyRequest): Promise<Wp10MutationResponse> =>
    mutate(request, ({ repos, tables, playerId, now }) => clearTechQueueCd(repos, tables, playerId, now));

  app.post('/tech-tree/queue-buy', { preHandler: auth }, async (request) => queueBuyHandler(request));
  app.post('/tech-tree/node/:id/queue-buy', { preHandler: auth }, async (request) => {
    parseNodeId(request);
    return queueBuyHandler(request);
  });
  app.post('/tech-tree/cd-clear', { preHandler: auth }, async (request) => cdClearHandler(request));
  app.post('/tech-tree/node/:id/cd-clear', { preHandler: auth }, async (request) => {
    parseNodeId(request);
    return cdClearHandler(request);
  });
};
