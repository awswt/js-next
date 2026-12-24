/**
 * Phase 10 WP25 · 统一 GM 运营后台扩展 API（挂载于 /api/v1）。
 *
 * 所有 /admin/* 接口统一挂载 requireAdminAccess(ctx)，默认仅认 X-Admin-Key（fail-closed）；
 * 所有写操作强制记录 admin_audit_logs（脱敏后 JSON，严禁记录密钥）。
 * 玩家侧公开接口：GET /announcements/active（无需 Admin 密钥）。
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, gt, gte, inArray, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import {
  AdminAuditLogQuerySchema,
  AdminBanPlayerRequestSchema,
  AdminCdkBatchToggleRequestSchema,
  AdminCdkRedemptionQuerySchema,
  AdminCrownReviewRequestSchema,
  AdminFirstRechargeResetRequestSchema,
  AdminKickPlayerRequestSchema,
  AdminMailBroadcastRequestSchema,
  AdminOpsConfigPutRequestSchema,
  AdminPlayerQuerySchema,
  AdminPrivilegeGrantRequestSchema,
  AnnouncementCreateRequestSchema,
  AnnouncementUpdateRequestSchema,
  OpsConfigKeySchema,
  RewardListSchema,
  type AnnouncementSeverity,
  type AnnouncementView,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import {
  adminAuditLogs,
  cdkCodes,
  cdkRedemptions,
  p97EventWindowOverrides,
  p97PlayerConsumeLedger,
  p97PlayerRechargeLedger,
  playerCrownApplications,
  playerPrivilegeCards,
  players,
  systemAnnouncements,
  users,
} from '../db/schema.js';
import { getAdminActor, requireAdminAccess } from '../lib/admin-auth.js';
import { appError, parseInput, parseStoredJson } from '../lib/errors.js';
import {
  evaluateUserBan,
  formatCsvCell,
  safeWriteAdminAuditLog,
  writeAdminAuditLog,
} from '../services/admin-audit.js';
import { sendPlayerMail } from '../services/mail.js';
import { readOpsConfig, writeOpsConfig } from '../services/ops-runtime-config.js';
import { isPaymentChannelsEnabled } from '../services/p97-payment-channels.js';
import { VipConfigSchema } from '../services/vip-config.js';

const DAY_MS = 86_400_000;

function toAnnouncementView(row: typeof systemAnnouncements.$inferSelect): AnnouncementView {
  const sev: AnnouncementSeverity =
    row.severity === 'warning' || row.severity === 'maintenance' ? row.severity : 'info';
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    severity: sev,
    enabled: Boolean(row.enabled),
    startsAt: row.startsAt ?? null,
    expiresAt: row.expiresAt ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function isAnnouncementActiveAt(row: typeof systemAnnouncements.$inferSelect, now: number): boolean {
  if (!row.enabled) return false;
  if (row.startsAt !== null && now < row.startsAt) return false;
  if (row.expiresAt !== null && now > row.expiresAt) return false;
  return true;
}

function resolveEnvLabel(): 'DEV' | 'STAGING' | 'PROD' {
  const nodeEnv = (process.env.NODE_ENV ?? 'development').toLowerCase();
  if (nodeEnv === 'production') return 'PROD';
  if (nodeEnv === 'staging' || process.env.APP_ENV === 'staging') return 'STAGING';
  return 'DEV';
}

export const p10OpsAdminRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const adminGuard = requireAdminAccess(ctx);

  /* ------------------------- 玩家侧公开生效公告 ------------------------- */
  app.get('/announcements/active', async () => {
    const now = ctx.now();
    const rows = await ctx.db.db
      .select()
      .from(systemAnnouncements)
      .where(
        and(
          eq(systemAnnouncements.enabled, true),
          or(isNull(systemAnnouncements.startsAt), lte(systemAnnouncements.startsAt, now)),
          or(isNull(systemAnnouncements.expiresAt), gte(systemAnnouncements.expiresAt, now)),
        ),
      )
      .orderBy(desc(systemAnnouncements.updatedAt))
      .limit(20);
    return {
      serverNow: now,
      announcements: rows.map(toAnnouncementView),
    };
  });

  /* ----------------------------- 运营概览 ----------------------------- */
  app.get('/admin/overview', { preHandler: adminGuard }, async () => {
    const now = ctx.now();
    const onlineIds = app.wsHub.onlinePlayerIds();
    const [playerCntRows, userCntRows, activeAnnRows, eventOverrideRows, pendingCrownRows, recentAudits] =
      await Promise.all([
        ctx.db.db.select({ count: sql<number>`count(*)` }).from(players),
        ctx.db.db.select({ count: sql<number>`count(*)` }).from(users),
        ctx.db.db
          .select()
          .from(systemAnnouncements)
          .where(eq(systemAnnouncements.enabled, true)),
        ctx.db.db
          .select()
          .from(p97EventWindowOverrides)
          .where(eq(p97EventWindowOverrides.enabled, true)),
        ctx.db.db
          .select({ count: sql<number>`count(*)` })
          .from(playerCrownApplications)
          .where(eq(playerCrownApplications.status, 'pending')),
        ctx.db.db
          .select()
          .from(adminAuditLogs)
          .orderBy(desc(adminAuditLogs.createdAt))
          .limit(10),
      ]);

    return {
      env: resolveEnvLabel(),
      isProduction: process.env.NODE_ENV === 'production',
      serverNow: now,
      onlinePlayerCount: onlineIds.length,
      wsConnectionCount: app.wsHub.connectionCount(),
      totalPlayers: Number(playerCntRows[0]?.count ?? 0),
      totalUsers: Number(userCntRows[0]?.count ?? 0),
      activeAnnouncementCount: activeAnnRows.filter((row) => isAnnouncementActiveAt(row, now)).length,
      enabledEventOverrideCount: eventOverrideRows.length,
      pendingCrownCount: Number(pendingCrownRows[0]?.count ?? 0),
      paymentChannelsEnabled: isPaymentChannelsEnabled(ctx),
      recentAudits: recentAudits.map((row) => ({
        id: row.id,
        actorType: row.actorType,
        actorName: row.actorName,
        actorIp: row.actorIp,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        summary: row.summary,
        createdAt: row.createdAt,
      })),
    };
  });

  /* --------------------------- 玩家检索与画像 --------------------------- */
  const escapeLikePattern = (kw: string): string =>
    `%${kw.replace(/!/g, '!!').replace(/%/g, '!%').replace(/_/g, '!_')}%`;

  app.get('/admin/players', { preHandler: adminGuard }, async (request) => {
    const query = parseInput(AdminPlayerQuerySchema, request.query ?? {});
    const now = ctx.now();
    const onlineIds = app.wsHub.onlinePlayerIds();
    const onlineSet = new Set(onlineIds);

    if (query.onlineOnly && onlineIds.length === 0) {
      return { total: 0, page: query.page, limit: query.limit, items: [] };
    }

    const conditions: SQL[] = [];
    if (query.onlineOnly) {
      conditions.push(inArray(players.id, onlineIds));
    }
    if (query.bannedOnly) {
      const banCond = or(eq(users.isBanned, true), gt(users.bannedUntil, now));
      if (banCond) conditions.push(banCond);
    }
    const kw = query.q.toLowerCase();
    if (kw) {
      const pattern = escapeLikePattern(kw);
      const searchCond = or(
        sql`lower(${players.id}) like ${pattern} escape '!'`,
        sql`lower(${players.name}) like ${pattern} escape '!'`,
        sql`lower(${users.username}) like ${pattern} escape '!'`,
      );
      if (searchCond) conditions.push(searchCond);
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const start = (query.page - 1) * query.limit;

    const [countRows, pageRows] = await Promise.all([
      ctx.db.db
        .select({ total: sql<number>`count(*)` })
        .from(players)
        .innerJoin(users, eq(players.userId, users.id))
        .where(whereClause),
      ctx.db.db
        .select({
          playerId: players.id,
          userId: players.userId,
          username: users.username,
          isGuest: users.isGuest,
          isBanned: users.isBanned,
          bannedUntil: users.bannedUntil,
          banReason: users.banReason,
          lastLoginAt: users.lastLoginAt,
          name: players.name,
          level: players.level,
          vipLevel: players.vipLevel,
          vipGrowth: players.vipGrowth,
          copper: players.copper,
          gold: players.gold,
          spirit: players.spirit,
          friendship: players.friendship,
          updatedAt: players.updatedAt,
        })
        .from(players)
        .innerJoin(users, eq(players.userId, users.id))
        .where(whereClause)
        .orderBy(desc(players.updatedAt))
        .limit(query.limit)
        .offset(start),
    ]);

    const total = Number(countRows[0]?.total ?? 0);
    const items = pageRows.map((row) => {
      const ban = evaluateUserBan(row, now);
      return {
        playerId: row.playerId,
        userId: row.userId,
        username: row.username,
        isGuest: Boolean(row.isGuest),
        name: row.name,
        level: row.level,
        vipLevel: row.vipLevel,
        vipGrowth: row.vipGrowth,
        copper: row.copper,
        gold: row.gold,
        spirit: row.spirit,
        friendship: row.friendship,
        lastLoginAt: row.lastLoginAt,
        updatedAt: row.updatedAt,
        online: onlineSet.has(row.playerId),
        banned: ban.banned,
        permanentBan: ban.permanent,
        bannedUntil: ban.bannedUntil,
        banReason: ban.banReason,
      };
    });

    return { total, page: query.page, limit: query.limit, items };
  });

  app.get<{ Params: { playerId: string } }>(
    '/admin/players/:playerId',
    { preHandler: adminGuard },
    async (request) => {
      const { playerId } = request.params;
      const now = ctx.now();
      const onlineSet = new Set(app.wsHub.onlinePlayerIds());

      const baseRows = await ctx.db.db
        .select({
          player: players,
          user: users,
        })
        .from(players)
        .innerJoin(users, eq(players.userId, users.id))
        .where(eq(players.id, playerId))
        .limit(1);
      const found = baseRows[0];
      if (!found) throw appError('NOT_FOUND', '玩家不存在');

      const [recharges, consumes, cards, redemptions, audits] = await Promise.all([
        ctx.db.db
          .select()
          .from(p97PlayerRechargeLedger)
          .where(eq(p97PlayerRechargeLedger.playerId, playerId))
          .orderBy(desc(p97PlayerRechargeLedger.createdAt))
          .limit(20),
        ctx.db.db
          .select()
          .from(p97PlayerConsumeLedger)
          .where(eq(p97PlayerConsumeLedger.playerId, playerId))
          .orderBy(desc(p97PlayerConsumeLedger.createdAt))
          .limit(20),
        ctx.db.db
          .select()
          .from(playerPrivilegeCards)
          .where(eq(playerPrivilegeCards.playerId, playerId)),
        ctx.db.db
          .select({
            id: cdkRedemptions.id,
            codeId: cdkRedemptions.codeId,
            redeemedAt: cdkRedemptions.redeemedAt,
            batchId: cdkCodes.batchId,
            codeMasked: cdkCodes.codeMasked,
          })
          .from(cdkRedemptions)
          .innerJoin(cdkCodes, eq(cdkRedemptions.codeId, cdkCodes.id))
          .where(eq(cdkRedemptions.playerId, playerId))
          .orderBy(desc(cdkRedemptions.redeemedAt))
          .limit(20),
        ctx.db.db
          .select()
          .from(adminAuditLogs)
          .where(eq(adminAuditLogs.targetId, playerId))
          .orderBy(desc(adminAuditLogs.createdAt))
          .limit(20),
      ]);

      const ban = evaluateUserBan(found.user, now);
      return {
        player: {
          playerId: found.player.id,
          userId: found.user.id,
          username: found.user.username,
          isGuest: Boolean(found.user.isGuest),
          name: found.player.name,
          level: found.player.level,
          exp: found.player.exp,
          vipLevel: found.player.vipLevel,
          vipGrowth: found.player.vipGrowth,
          copper: found.player.copper,
          gold: found.player.gold,
          spirit: found.player.spirit,
          stamina: found.player.stamina,
          friendship: found.player.friendship,
          lastLoginAt: found.user.lastLoginAt,
          updatedAt: found.player.updatedAt,
          online: onlineSet.has(found.player.id),
          banned: ban.banned,
          permanentBan: ban.permanent,
          bannedUntil: ban.bannedUntil,
          banReason: ban.banReason,
        },
        recharges,
        consumes,
        privilegeCards: cards.map((card) => ({
          ...card,
          active: card.expiresAt > now,
        })),
        cdkRedemptions: redemptions,
        recentAudits: audits.map((row) => ({
          id: row.id,
          actorName: row.actorName,
          action: row.action,
          summary: row.summary,
          createdAt: row.createdAt,
        })),
      };
    },
  );

  /* -------------------------- 封禁 / 解封 / 踢线 -------------------------- */
  app.post<{ Params: { playerId: string } }>(
    '/admin/players/:playerId/ban',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminBanPlayerRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { playerId } = request.params;

      const permanent = body.durationMs === undefined || body.durationMs === null;
      const bannedUntil = permanent ? null : now + body.durationMs!;

      const userRow = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const player = await repos.players.findById(playerId);
        if (!player) throw appError('NOT_FOUND', '目标玩家不存在');
        await tx
          .update(users)
          .set({
            isBanned: permanent,
            bannedUntil,
            banReason: body.reason,
          })
          .where(eq(users.id, player.userId));
        await writeAdminAuditLog(tx, actor, {
          action: 'player.ban',
          targetType: 'player',
          targetId: playerId,
          summary: `${permanent ? '永久封禁' : '临时封禁'}玩家 ${player.name}：${body.reason}`,
          payload: { permanent, bannedUntil, reason: body.reason },
          now,
        });
        return { userId: player.userId, name: player.name };
      });

      const kickedConnections = app.wsHub.kickPlayer(playerId, body.reason);
      return {
        ok: true,
        playerId,
        userId: userRow.userId,
        permanent,
        bannedUntil,
        reason: body.reason,
        kickedConnections,
      };
    },
  );

  app.post<{ Params: { playerId: string } }>(
    '/admin/players/:playerId/unban',
    { preHandler: adminGuard },
    async (request) => {
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { playerId } = request.params;

      await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const player = await repos.players.findById(playerId);
        if (!player) throw appError('NOT_FOUND', '目标玩家不存在');
        await tx
          .update(users)
          .set({ isBanned: false, bannedUntil: null, banReason: null })
          .where(eq(users.id, player.userId));
        await writeAdminAuditLog(tx, actor, {
          action: 'player.unban',
          targetType: 'player',
          targetId: playerId,
          summary: `解封玩家 ${player.name}`,
          payload: {},
          now,
        });
      });

      return { ok: true, playerId };
    },
  );

  app.post<{ Params: { playerId: string } }>(
    '/admin/players/:playerId/kick',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminKickPlayerRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { playerId } = request.params;

      const player = await createRepositories(ctx.db.db).players.findById(playerId);
      if (!player) throw appError('NOT_FOUND', '目标玩家不存在');

      const kickedConnections = app.wsHub.kickPlayer(playerId, body.reason, 'FORBIDDEN');
      await safeWriteAdminAuditLog(ctx, actor, {
        action: 'player.kick',
        targetType: 'player',
        targetId: playerId,
        summary: `强制踢下线玩家 ${player.name}（断开 ${kickedConnections} 条连接）：${body.reason}`,
        payload: { reason: body.reason, kickedConnections },
        now,
      });

      return { ok: true, playerId, kickedConnections };
    },
  );

  /* ----------------------- 客服特权卡补发 / 首充重置 ----------------------- */
  app.post<{ Params: { playerId: string } }>(
    '/admin/players/:playerId/privilege-grant',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminPrivilegeGrantRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { playerId } = request.params;

      const expiresAt = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const player = await repos.players.findByIdForUpdate(playerId);
        if (!player) throw appError('NOT_FOUND', '目标玩家不存在');

        const existingRows = await tx
          .select()
          .from(playerPrivilegeCards)
          .where(
            and(
              eq(playerPrivilegeCards.playerId, playerId),
              eq(playerPrivilegeCards.cardType, body.cardType),
            ),
          )
          .limit(1);
        const existing = existingRows[0];
        const baseTime = existing && existing.expiresAt > now ? existing.expiresAt : now;
        const nextExpiresAt = baseTime + body.days * DAY_MS;

        if (existing) {
          await tx
            .update(playerPrivilegeCards)
            .set({ expiresAt: nextExpiresAt, source: 'admin_grant', updatedAt: now })
            .where(eq(playerPrivilegeCards.id, existing.id));
        } else {
          await tx.insert(playerPrivilegeCards).values({
            id: `pcard_${randomUUID()}`,
            playerId,
            cardType: body.cardType,
            expiresAt: nextExpiresAt,
            lastClaimDate: null,
            source: 'admin_grant',
            createdAt: now,
            updatedAt: now,
          });
        }

        await writeAdminAuditLog(tx, actor, {
          action: 'player.privilege.grant',
          targetType: 'player',
          targetId: playerId,
          summary: `补发/延期 ${body.cardType} 特权卡 ${body.days} 天：${body.reason}`,
          payload: { cardType: body.cardType, days: body.days, reason: body.reason, expiresAt: nextExpiresAt },
          now,
        });
        return nextExpiresAt;
      });

      return { ok: true, playerId, cardType: body.cardType, expiresAt };
    },
  );

  app.post<{ Params: { playerId: string } }>(
    '/admin/players/:playerId/first-recharge-reset',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminFirstRechargeResetRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { playerId } = request.params;

      const removed = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const player = await repos.players.findById(playerId);
        if (!player) throw appError('NOT_FOUND', '目标玩家不存在');

        const existing = await tx
          .select({ id: p97PlayerRechargeLedger.id })
          .from(p97PlayerRechargeLedger)
          .where(
            and(
              eq(p97PlayerRechargeLedger.playerId, playerId),
              eq(p97PlayerRechargeLedger.productRefId, body.tierId),
            ),
          );
        const nextFlagKey = `first_reset_${randomUUID()}`;
        await tx
          .update(p97PlayerRechargeLedger)
          .set({ productRefId: `${body.tierId}#reset:${now}` })
          .where(
            and(
              eq(p97PlayerRechargeLedger.playerId, playerId),
              eq(p97PlayerRechargeLedger.productRefId, body.tierId),
            ),
          );
        await writeAdminAuditLog(tx, actor, {
          action: 'player.first_recharge.reset',
          targetType: 'player',
          targetId: playerId,
          summary: `重置档位 ${body.tierId} 首充双倍：${body.reason}`,
          payload: { tierId: body.tierId, reason: body.reason, resetToken: nextFlagKey, affectedRows: existing.length },
          now,
        });
        return existing.length;
      });

      return { ok: true, playerId, tierId: body.tierId, affectedRows: removed };
    },
  );

  /* -------------------------- 全服/定向邮件广播 -------------------------- */
  app.post('/admin/mail/broadcast', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(AdminMailBroadcastRequestSchema, request.body ?? {});
    const now = ctx.now();
    const actor = getAdminActor(request);

    for (const reward of body.attachments) {
      if (reward.type === 'ITEM' && (!reward.itemId || !ctx.tables.itemsById.has(reward.itemId))) {
        throw appError('VALIDATION_ERROR', `附件物品不存在: ${reward.itemId ?? '(空)'}`);
      }
    }

    let targetIds: string[];
    if (body.targetPlayerIds && body.targetPlayerIds.length > 0) {
      targetIds = [...new Set(body.targetPlayerIds)];
    } else if (body.minLevel !== undefined) {
      const matched = await ctx.db.db
        .select({ id: players.id })
        .from(players)
        .where(gte(players.level, body.minLevel));
      targetIds = matched.map((r) => r.id);
    } else {
      const all = await ctx.db.db.select({ id: players.id }).from(players);
      targetIds = all.map((r) => r.id);
    }

    let deliveredCount = 0;
    let failedCount = 0;
    const BATCH_SIZE = 100;
    const repos = createRepositories(ctx.db.db);

    for (let i = 0; i < targetIds.length; i += BATCH_SIZE) {
      const slice = targetIds.slice(i, i + BATCH_SIZE);
      for (const playerId of slice) {
        try {
          await sendPlayerMail(repos, ctx.tables, {
            playerId,
            senderType: 'SYSTEM',
            senderName: '运营信使',
            category: 'BROADCAST',
            title: body.title,
            body: body.body,
            attachments: body.attachments,
            createdAt: now,
            expiresAt: body.expiresAt ?? null,
            idempotencyKey: `admin-bc:${body.idempotencyKey}:${playerId}`,
          });
          deliveredCount += 1;
        } catch {
          failedCount += 1;
        }
      }
    }

    await safeWriteAdminAuditLog(ctx, actor, {
      action: 'mail.broadcast',
      targetType: 'mail_broadcast',
      targetId: body.idempotencyKey,
      summary: `发送系统邮件「${body.title}」：目标 ${targetIds.length}，成功 ${deliveredCount}，失败 ${failedCount}`,
      payload: {
        title: body.title,
        minLevel: body.minLevel ?? null,
        targetCount: targetIds.length,
        deliveredCount,
        failedCount,
        attachmentCount: body.attachments.length,
      },
      now,
    });

    return {
      ok: true,
      idempotencyKey: body.idempotencyKey,
      targetCount: targetIds.length,
      deliveredCount,
      failedCount,
    };
  });

  /* --------------------------- 全服公告 CRUD --------------------------- */
  app.get('/admin/announcements', { preHandler: adminGuard }, async () => {
    const rows = await ctx.db.db
      .select()
      .from(systemAnnouncements)
      .orderBy(desc(systemAnnouncements.updatedAt))
      .limit(100);
    return { announcements: rows.map(toAnnouncementView) };
  });

  app.post('/admin/announcements', { preHandler: adminGuard }, async (request, reply) => {
    const body = parseInput(AnnouncementCreateRequestSchema, request.body ?? {});
    const now = ctx.now();
    const actor = getAdminActor(request);
    const id = `ann_${randomUUID()}`;

    const row: typeof systemAnnouncements.$inferSelect = {
      id,
      title: body.title,
      content: body.content,
      severity: body.severity,
      enabled: body.enabled,
      startsAt: body.startsAt ?? null,
      expiresAt: body.expiresAt ?? null,
      createdBy: actor.username,
      createdAt: now,
      updatedAt: now,
    };

    await ctx.db.withTransaction(async (tx) => {
      await tx.insert(systemAnnouncements).values(row);
      await writeAdminAuditLog(tx, actor, {
        action: 'announcement.create',
        targetType: 'announcement',
        targetId: id,
        summary: `发布公告「${body.title}」（${body.severity}）`,
        payload: row,
        now,
      });
    });

    const view = toAnnouncementView(row);
    let broadcastedConnections = 0;
    if (isAnnouncementActiveAt(row, now)) {
      broadcastedConnections = app.wsHub.broadcast('notifications', 'system_announcement', view);
    }
    return reply.code(201).send({ announcement: view, broadcastedConnections });
  });

  app.patch<{ Params: { id: string } }>(
    '/admin/announcements/:id',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AnnouncementUpdateRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { id } = request.params;

      const updated = await ctx.db.withTransaction(async (tx) => {
        const rows = await tx
          .select()
          .from(systemAnnouncements)
          .where(eq(systemAnnouncements.id, id))
          .limit(1);
        const existing = rows[0];
        if (!existing) throw appError('NOT_FOUND', '公告不存在');

        const next: typeof systemAnnouncements.$inferSelect = {
          ...existing,
          title: body.title ?? existing.title,
          content: body.content ?? existing.content,
          severity: body.severity ?? existing.severity,
          enabled: body.enabled ?? existing.enabled,
          startsAt: body.startsAt !== undefined ? body.startsAt : existing.startsAt,
          expiresAt: body.expiresAt !== undefined ? body.expiresAt : existing.expiresAt,
          updatedAt: now,
        };
        await tx
          .update(systemAnnouncements)
          .set({
            title: next.title,
            content: next.content,
            severity: next.severity,
            enabled: next.enabled,
            startsAt: next.startsAt,
            expiresAt: next.expiresAt,
            updatedAt: next.updatedAt,
          })
          .where(eq(systemAnnouncements.id, id));
        await writeAdminAuditLog(tx, actor, {
          action: 'announcement.toggle',
          targetType: 'announcement',
          targetId: id,
          summary: `更新公告「${next.title}」（enabled=${next.enabled}）`,
          payload: { before: existing, after: next },
          now,
        });
        return next;
      });

      const view = toAnnouncementView(updated);
      let broadcastedConnections = 0;
      if (isAnnouncementActiveAt(updated, now)) {
        broadcastedConnections = app.wsHub.broadcast('notifications', 'system_announcement', view);
      }
      return { announcement: view, broadcastedConnections };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/admin/announcements/:id',
    { preHandler: adminGuard },
    async (request) => {
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { id } = request.params;

      await ctx.db.withTransaction(async (tx) => {
        const rows = await tx
          .select()
          .from(systemAnnouncements)
          .where(eq(systemAnnouncements.id, id))
          .limit(1);
        const existing = rows[0];
        if (!existing) throw appError('NOT_FOUND', '公告不存在');
        await tx.delete(systemAnnouncements).where(eq(systemAnnouncements.id, id));
        await writeAdminAuditLog(tx, actor, {
          action: 'announcement.delete',
          targetType: 'announcement',
          targetId: id,
          summary: `删除公告「${existing.title}」`,
          payload: existing,
          now,
        });
      });

      return { ok: true, id };
    },
  );

  /* ----------------------------- 审计日志检索 ----------------------------- */
  app.get('/admin/audit-logs', { preHandler: adminGuard }, async (request, reply) => {
    const query = parseInput(AdminAuditLogQuerySchema, request.query ?? {});
    const conditions: SQL[] = [];
    const actionKw = query.action.toLowerCase();
    const actorKw = query.actor.toLowerCase();
    const targetKw = query.targetId.toLowerCase();
    if (actionKw) {
      const pattern = escapeLikePattern(actionKw);
      conditions.push(sql`lower(${adminAuditLogs.action}) like ${pattern} escape '!'`);
    }
    if (actorKw) {
      const pattern = escapeLikePattern(actorKw);
      conditions.push(sql`lower(${adminAuditLogs.actorName}) like ${pattern} escape '!'`);
    }
    if (targetKw) {
      const pattern = escapeLikePattern(targetKw);
      conditions.push(sql`lower(coalesce(${adminAuditLogs.targetId}, '')) like ${pattern} escape '!'`);
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    if (query.format === 'csv') {
      const csvRows = await ctx.db.db
        .select()
        .from(adminAuditLogs)
        .where(whereClause)
        .orderBy(desc(adminAuditLogs.createdAt))
        .limit(5000);
      const header = ['id', 'createdAt', 'actorType', 'actorName', 'actorIp', 'action', 'targetType', 'targetId', 'summary'];
      const lines = [
        header.join(','),
        ...csvRows.map((row) =>
          [
            row.id,
            new Date(row.createdAt).toISOString(),
            row.actorType,
            row.actorName,
            row.actorIp,
            row.action,
            row.targetType ?? '',
            row.targetId ?? '',
            row.summary,
          ]
            .map(formatCsvCell)
            .join(','),
        ),
      ];
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="admin-audit-logs.csv"')
        .send(lines.join('\n'));
    }

    const start = (query.page - 1) * query.limit;
    const [countRows, pageRows] = await Promise.all([
      ctx.db.db
        .select({ total: sql<number>`count(*)` })
        .from(adminAuditLogs)
        .where(whereClause),
      ctx.db.db
        .select()
        .from(adminAuditLogs)
        .where(whereClause)
        .orderBy(desc(adminAuditLogs.createdAt))
        .limit(query.limit)
        .offset(start),
    ]);

    return {
      total: Number(countRows[0]?.total ?? 0),
      page: query.page,
      limit: query.limit,
      items: pageRows,
    };
  });

  /* --------------------------- CDK 批次与核销查询 --------------------------- */
  app.get('/admin/cdk/batches', { preHandler: adminGuard }, async () => {
    const rows = await ctx.db.db
      .select()
      .from(cdkCodes)
      .orderBy(desc(cdkCodes.createdAt))
      .limit(2000);

    const map = new Map<
      string,
      {
        batchId: string;
        codeCount: number;
        enabledCount: number;
        totalQuota: number;
        redeemedCount: number;
        startsAt: number | null;
        expiresAt: number | null;
        rewards: unknown[];
        latestCreatedAt: number;
      }
    >();

    for (const row of rows) {
      let existing = map.get(row.batchId);
      if (!existing) {
        let rewards: unknown[] = [];
        try {
          rewards = parseStoredJson(RewardListSchema, row.rewardsJson, 'cdk_codes.rewards_json');
        } catch {
          rewards = [];
        }
        existing = {
          batchId: row.batchId,
          codeCount: 0,
          enabledCount: 0,
          totalQuota: 0,
          redeemedCount: 0,
          startsAt: row.startsAt,
          expiresAt: row.expiresAt,
          rewards,
          latestCreatedAt: row.createdAt,
        };
        map.set(row.batchId, existing);
      }
      existing.codeCount += 1;
      if (row.enabled) existing.enabledCount += 1;
      existing.totalQuota += row.maxRedemptions;
      existing.redeemedCount += row.redeemedCount;
      if (row.createdAt > existing.latestCreatedAt) existing.latestCreatedAt = row.createdAt;
    }

    return {
      batches: [...map.values()].sort((a, b) => b.latestCreatedAt - a.latestCreatedAt),
    };
  });

  app.patch<{ Params: { batchId: string } }>(
    '/admin/cdk/batch/:batchId',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminCdkBatchToggleRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { batchId } = request.params;

      const count = await ctx.db.withTransaction(async (tx) => {
        const matched = await tx
          .select({ id: cdkCodes.id })
          .from(cdkCodes)
          .where(eq(cdkCodes.batchId, batchId));
        if (matched.length === 0) throw appError('NOT_FOUND', 'CDK 批次不存在');
        const ids = matched.map((r) => r.id);
        await tx
          .update(cdkCodes)
          .set({ enabled: body.enabled, updatedAt: now })
          .where(inArray(cdkCodes.id, ids));
        await writeAdminAuditLog(tx, actor, {
          action: 'cdk.batch.toggle',
          targetType: 'cdk_batch',
          targetId: batchId,
          summary: `${body.enabled ? '启用' : '停用'} CDK 批次 ${batchId}（共 ${ids.length} 个码）`,
          payload: { enabled: body.enabled, affectedCount: ids.length },
          now,
        });
        return ids.length;
      });

      return { ok: true, batchId, enabled: body.enabled, affectedCount: count };
    },
  );

  app.get('/admin/cdk/redemptions', { preHandler: adminGuard }, async (request) => {
    const query = parseInput(AdminCdkRedemptionQuerySchema, request.query ?? {});
    const conditions: SQL[] = [];
    if (query.batchId) {
      conditions.push(eq(cdkCodes.batchId, query.batchId));
    }
    if (query.playerId) {
      conditions.push(eq(cdkRedemptions.playerId, query.playerId));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const start = (query.page - 1) * query.limit;

    const [countRows, pageRows] = await Promise.all([
      ctx.db.db
        .select({ total: sql<number>`count(*)` })
        .from(cdkRedemptions)
        .innerJoin(cdkCodes, eq(cdkRedemptions.codeId, cdkCodes.id))
        .where(whereClause),
      ctx.db.db
        .select({
          id: cdkRedemptions.id,
          codeId: cdkRedemptions.codeId,
          batchId: cdkCodes.batchId,
          codeMasked: cdkCodes.codeMasked,
          playerId: cdkRedemptions.playerId,
          playerName: players.name,
          redeemedAt: cdkRedemptions.redeemedAt,
          rewardSnapshotJson: cdkRedemptions.rewardSnapshotJson,
        })
        .from(cdkRedemptions)
        .innerJoin(cdkCodes, eq(cdkRedemptions.codeId, cdkCodes.id))
        .innerJoin(players, eq(cdkRedemptions.playerId, players.id))
        .where(whereClause)
        .orderBy(desc(cdkRedemptions.redeemedAt))
        .limit(query.limit)
        .offset(start),
    ]);

    return {
      total: Number(countRows[0]?.total ?? 0),
      page: query.page,
      limit: query.limit,
      items: pageRows,
    };
  });

  /* ------------------------- VIP 阈值影响预览 ------------------------- */
  app.post('/admin/vip-config/preview', { preHandler: adminGuard }, async (request) => {
    const candidate = parseInput(VipConfigSchema, request.body ?? {});
    const thresholds = candidate.thresholds;
    const calcNextLevel = (growth: number): number => {
      let lv = 0;
      for (let i = 0; i < thresholds.length; i += 1) {
        const minGrowth = thresholds[i] ?? Number.POSITIVE_INFINITY;
        if (growth >= minGrowth) lv = i;
      }
      return lv;
    };

    const allPlayers = await ctx.db.db
      .select({ id: players.id, vipLevel: players.vipLevel, vipGrowth: players.vipGrowth })
      .from(players);
    let upgradeCount = 0;
    let downgradeCount = 0;
    let unchangedCount = 0;
    for (const p of allPlayers) {
      const nextLv = calcNextLevel(p.vipGrowth);
      if (nextLv > p.vipLevel) upgradeCount += 1;
      else if (nextLv < p.vipLevel) downgradeCount += 1;
      else unchangedCount += 1;
    }

    return {
      totalPlayers: allPlayers.length,
      upgradeCount,
      downgradeCount,
      unchangedCount,
    };
  });

  /* ------------------------- 通用运营热配置读写 ------------------------- */
  app.get<{ Params: { configKey: string } }>(
    '/admin/ops-config/:configKey',
    { preHandler: adminGuard },
    async (request) => {
      const key = parseInput(OpsConfigKeySchema, request.params.configKey);
      return readOpsConfig(ctx.db.db, key);
    },
  );

  app.put<{ Params: { configKey: string } }>(
    '/admin/ops-config/:configKey',
    { preHandler: adminGuard },
    async (request) => {
      const key = parseInput(OpsConfigKeySchema, request.params.configKey);
      const body = parseInput(AdminOpsConfigPutRequestSchema, request.body ?? {});
      const actor = getAdminActor(request);
      const { previous, saved } = await writeOpsConfig(
        ctx,
        key,
        body.config,
        actor.username,
        body.expectedVersion,
      );
      await safeWriteAdminAuditLog(ctx, actor, {
        action: `ops_config.update.${key}`,
        targetType: 'ops_config',
        targetId: key,
        summary: `更新运营热配置 ${key}（v${previous.version} -> v${saved.version}）${body.note ? `：${body.note}` : ''}`,
        payload: { beforeVersion: previous.version, afterVersion: saved.version, note: body.note ?? '' },
      });
      return saved;
    },
  );

  /* --------------------------- 自助冠名审核 --------------------------- */
  app.get('/admin/crown-applications', { preHandler: adminGuard }, async () => {
    const rows = await ctx.db.db
      .select()
      .from(playerCrownApplications)
      .orderBy(desc(playerCrownApplications.createdAt))
      .limit(200);
    return { items: rows };
  });

  app.post<{ Params: { id: string } }>(
    '/admin/crown-applications/:id/review',
    { preHandler: adminGuard },
    async (request) => {
      const body = parseInput(AdminCrownReviewRequestSchema, request.body ?? {});
      const now = ctx.now();
      const actor = getAdminActor(request);
      const { id } = request.params;

      const updated = await ctx.db.withTransaction(async (tx) => {
        const rows = await tx
          .select()
          .from(playerCrownApplications)
          .where(eq(playerCrownApplications.id, id))
          .limit(1);
        const existing = rows[0];
        if (!existing) throw appError('NOT_FOUND', '冠名申请不存在');
        if (existing.status !== 'pending') {
          throw appError('CONFLICT', '该冠名申请已处理，不可重复审核');
        }
        await tx
          .update(playerCrownApplications)
          .set({
            status: body.decision,
            reviewNote: body.reviewNote || null,
            reviewedBy: actor.username,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(eq(playerCrownApplications.id, id));
        await writeAdminAuditLog(tx, actor, {
          action: 'crown.review',
          targetType: 'crown_application',
          targetId: id,
          summary: `${body.decision === 'approved' ? '通过' : '驳回'}冠名申请「${existing.requestedTitle}」（${existing.playerName}）`,
          payload: { decision: body.decision, reviewNote: body.reviewNote },
          now,
        });
        return { ...existing, status: body.decision, reviewNote: body.reviewNote || null };
      });

      try {
        await sendPlayerMail(createRepositories(ctx.db.db), ctx.tables, {
          playerId: updated.playerId,
          senderType: 'SYSTEM',
          senderName: '运营审核组',
          category: 'SYSTEM',
          title: updated.status === 'approved' ? '自助冠名审核通过' : '自助冠名审核未通过',
          body:
            updated.status === 'approved'
              ? `恭喜！您申请的冠名「${updated.requestedTitle}」已通过审核。${updated.reviewNote ? `备注：${updated.reviewNote}` : ''}`
              : `很抱歉，您申请的冠名「${updated.requestedTitle}」未通过审核。${updated.reviewNote ? `原因：${updated.reviewNote}` : ''}`,
          createdAt: now,
          idempotencyKey: `crown-review:${id}`,
        });
      } catch {
        // 邮件发送失败不影响审核结果
      }

      return { ok: true, application: updated };
    },
  );
};
