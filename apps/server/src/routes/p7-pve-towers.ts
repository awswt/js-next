/**
 * Phase 7 WT-3 REST 路由：通天塔 + 封魔/降魔 + 精英试炼副本。
 *
 * 所有接口均要求已认证玩家；写操作全部在事务内执行并调用权威服务结算，
 * 战斗均通过 @js/shared 的确定性九宫格引擎生成完整 BattleReport。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  PVE_TOWERS_TAB_UNLOCKS,
  P7SealDevilChallengeRequestSchema,
  P7SealDevilClaimRequestSchema,
  P7SealDevilGroupClaimRequestSchema,
  P7SealDevilGroupCreateRequestSchema,
  P7SealDevilGroupFightRequestSchema,
  P7SealDevilGroupInviteRequestSchema,
  P7SealDevilGroupJoinRequestSchema,
  P7SealDevilGroupLeaveRequestSchema,
  P7SealDevilGroupReadyRequestSchema,
  P7SealDevilGroupSetGenRequestSchema,
  P7SealDevilGroupSettleRequestSchema,
  P7SealDevilInspireRequestSchema,
  P7TowerChallengeRequestSchema,
  P7TowerLotteryDrawRequestSchema,
  P7TowerLotteryRemoveRequestSchema,
  P7TowerSweepRequestSchema,
  P7TrialChallengeRequestSchema,
} from '@js/shared';
import { ensureP7PveTowersTables } from '../db/p7-pve-towers.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { requireAuthAndMinLevel, requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { parseInput } from '../lib/errors.js';
import {
  challengeSealDevil,
  challengeTowerFloor,
  challengeTrial,
  claimSealDevilTier,
  claimSealDevilGroupReward,
  createSealDevilGroup,
  drawTowerChest,
  fightSealDevilGroup,
  getP7PveTowersState,
  getSealDevilGroup,
  inspireSealDevil,
  inviteSealDevilGroup,
  joinSealDevilGroup,
  leaveSealDevilGroup,
  listSealDevilGroups,
  removeTowerChestItem,
  setSealDevilGroupGen,
  setSealDevilGroupReady,
  settleSealDevilGroup,
  sweepTower,
} from '../services/p7-pve-towers.js';

export const p7PveTowersRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuthAndUnlock(ctx, 'p7-pve-towers');
  const sealDevilAuth = requireAuthAndMinLevel(
    ctx,
    PVE_TOWERS_TAB_UNLOCKS.sealDevil,
    '封魔降魔',
    'p7-pve-towers',
  );
  const towerAuth = requireAuthAndMinLevel(
    ctx,
    PVE_TOWERS_TAB_UNLOCKS.tower,
    '通天塔',
    'p7-pve-towers',
  );

  await ensureP7PveTowersTables(ctx.db);

  app.get('/p7/pve-towers/state', { preHandler: auth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getP7PveTowersState(ctx.db.db, repos, ctx.tables, session.playerId, ctx.now());
  });

  app.post('/p7/pve-towers/tower/challenge', { preHandler: towerAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7TowerChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return challengeTowerFloor(tx, repos, ctx.tables, session.playerId, body.floor, now, seed);
    });
  });

  app.post('/p7/pve-towers/tower/sweep', { preHandler: towerAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7TowerSweepRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return sweepTower(tx, repos, ctx.tables, session.playerId, body.toFloor, now);
    });
  });

  app.post('/p7/pve-towers/tower/lottery/remove', { preHandler: towerAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7TowerLotteryRemoveRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return removeTowerChestItem(tx, repos, ctx.tables, session.playerId, body.floor, body.itemId, now);
    });
  });

  app.post('/p7/pve-towers/tower/lottery/draw', { preHandler: towerAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7TowerLotteryDrawRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return drawTowerChest(tx, repos, ctx.tables, session.playerId, body.floor, now, seed);
    });
  });

  app.post('/p7/pve-towers/seal-devil/inspire', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    parseInput(P7SealDevilInspireRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return inspireSealDevil(tx, repos, ctx.tables, session.playerId, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/challenge', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7SealDevilChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return challengeSealDevil(
        tx,
        repos,
        ctx.tables,
        session.playerId,
        body.bossId,
        body.waveIndex,
        now,
        seed,
      );
    });
  });

  app.post('/p7/pve-towers/seal-devil/claim', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7SealDevilClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimSealDevilTier(tx, repos, ctx.tables, session.playerId, body.tierId, now);
    });
  });

  /* ------------------------- 36 封魔 · 多人组队房间 ------------------------- */

  app.get('/p7/pve-towers/seal-devil/groups', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return listSealDevilGroups(ctx.db.db, repos, ctx.tables, session.playerId, ctx.now());
  });

  app.post('/p7/pve-towers/seal-devil/groups', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7SealDevilGroupCreateRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return createSealDevilGroup(tx, repos, ctx.tables, session.playerId, body, now);
    });
  });

  app.get('/p7/pve-towers/seal-devil/groups/:id', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    const repos = createRepositories(ctx.db.db);
    return getSealDevilGroup(ctx.db.db, repos, ctx.tables, session.playerId, params.id);
  });

  app.post('/p7/pve-towers/seal-devil/groups/join', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7SealDevilGroupJoinRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return joinSealDevilGroup(tx, repos, ctx.tables, session.playerId, body, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/leave', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    parseInput(P7SealDevilGroupLeaveRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return leaveSealDevilGroup(tx, repos, ctx.tables, session.playerId, params.id, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/ready', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    const body = parseInput(P7SealDevilGroupReadyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setSealDevilGroupReady(tx, repos, ctx.tables, session.playerId, params.id, body.ready, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/invite', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    const body = parseInput(P7SealDevilGroupInviteRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return inviteSealDevilGroup(tx, repos, ctx.tables, session.playerId, params.id, body.invitePlayerId, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/set-gen', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    const body = parseInput(P7SealDevilGroupSetGenRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return setSealDevilGroupGen(tx, repos, ctx.tables, session.playerId, params.id, body, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/fight', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    parseInput(P7SealDevilGroupFightRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return fightSealDevilGroup(tx, repos, ctx.tables, session.playerId, params.id, now, seed);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/settle', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    parseInput(P7SealDevilGroupSettleRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return settleSealDevilGroup(tx, repos, ctx.tables, session.playerId, params.id, now);
    });
  });

  app.post('/p7/pve-towers/seal-devil/groups/:id/claim', { preHandler: sealDevilAuth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const params = request.params as { id: string };
    parseInput(P7SealDevilGroupClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimSealDevilGroupReward(tx, repos, ctx.tables, session.playerId, params.id, now);
    });
  });

  app.post('/p7/pve-towers/trials/challenge', { preHandler: auth }, async (request) => {
    await ensureP7PveTowersTables(ctx.db);
    const session = getAuth(request);
    const body = parseInput(P7TrialChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return challengeTrial(tx, repos, ctx.tables, session.playerId, body.trialId, now, seed);
    });
  });
};
