/**
 * WP6 mailbox service: frozen attachment snapshots, server-time expiry,
 * idempotent delivery, transactional single/all claims and read cleanup.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  MailSendRequestSchema,
  RewardListSchema,
  type MailActionResponse,
  type MailClaimAllResponse,
  type MailClaimResponse,
  type MailClearReadResponse,
  type MailListQuery,
  type MailListResponse,
  type MailView,
  type Reward,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { PlayerMailRow } from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';
import { applyRewardsWithLedger, mergeRewards } from './rewards.js';

export interface SendPlayerMailInput {
  playerId: string;
  senderType?: 'SYSTEM' | 'PLAYER';
  senderId?: string | null;
  senderName?: string;
  category?: string;
  title: string;
  body?: string;
  attachments?: readonly Reward[];
  createdAt: number;
  expiresAt?: number | null;
  idempotencyKey?: string | null;
}

function parseAttachments(row: PlayerMailRow): Reward[] {
  let raw: unknown;
  try {
    raw = JSON.parse(row.attachmentsJson) as unknown;
  } catch {
    throw appError('INTERNAL_ERROR', `邮件 ${row.id} 的附件快照已损坏`);
  }
  const result = RewardListSchema.safeParse(raw);
  if (!result.success) {
    throw appError('INTERNAL_ERROR', `邮件 ${row.id} 的附件快照格式非法`);
  }
  return result.data.map((reward) => ({ ...reward }));
}

export function toMailView(row: PlayerMailRow): MailView {
  return {
    id: row.id,
    senderType: row.senderType === 'PLAYER' ? 'PLAYER' : 'SYSTEM',
    senderName: row.senderName,
    category: row.category,
    title: row.title,
    body: row.body,
    attachments: parseAttachments(row),
    isRead: row.isRead,
    isClaimed: row.isClaimed,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    claimedAt: row.claimedAt,
  };
}

function mailIdForIdempotency(playerId: string, key: string): string {
  const digest = createHash('sha256').update(`${playerId}\0${key}`).digest('hex').slice(0, 32);
  return `mail_${digest}`;
}

/**
 * Internal sender used by reward/notification producers. Deterministic id plus
 * (player_id,idempotency_key) unique index guarantees no duplicate delivery.
 */
export async function sendPlayerMail(
  repos: Repositories,
  tables: LoadedTables,
  input: SendPlayerMailInput,
): Promise<PlayerMailRow> {
  const parsed = MailSendRequestSchema.safeParse({
    recipientPlayerId: input.playerId,
    title: input.title,
    body: input.body ?? '',
    category: input.category ?? 'SYSTEM',
    attachments: input.attachments ?? [],
    ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });
  if (!parsed.success) {
    throw appError('VALIDATION_ERROR', '邮件内容校验失败', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  for (const reward of parsed.data.attachments) {
    if (reward.type === 'ITEM' && (!reward.itemId || !tables.itemsById.has(reward.itemId))) {
      throw appError('VALIDATION_ERROR', `邮件附件引用了不存在的道具: ${reward.itemId ?? '<missing>'}`);
    }
  }
  const senderType = input.senderType ?? 'SYSTEM';
  if (senderType !== 'SYSTEM' && senderType !== 'PLAYER') {
    throw appError('VALIDATION_ERROR', '发件人类型非法');
  }
  const senderName = (input.senderName ?? (senderType === 'SYSTEM' ? '系统信使' : '玩家')).trim();
  if (!senderName || senderName.length > 48) {
    throw appError('VALIDATION_ERROR', '发件人名称非法');
  }
  const player = await repos.players.findById(input.playerId);
  if (!player) throw appError('NOT_FOUND', '收件玩家不存在', { playerId: input.playerId });
  const key = parsed.data.idempotencyKey ?? null;
  if (key) {
    const existing = await repos.mails.findByIdempotency(input.playerId, key);
    if (existing) return existing;
  }
  const id = key ? mailIdForIdempotency(input.playerId, key) : `mail_${randomUUID()}`;
  await repos.mails.insert({
    id,
    playerId: input.playerId,
    senderType,
    senderId: input.senderId ?? null,
    senderName,
    category: parsed.data.category,
    title: parsed.data.title,
    body: parsed.data.body,
    attachmentsJson: JSON.stringify(parsed.data.attachments),
    isRead: false,
    isClaimed: false,
    createdAt: input.createdAt,
    expiresAt: input.expiresAt ?? null,
    claimedAt: null,
    idempotencyKey: key,
  });
  const stored =
    (await repos.mails.findByIdForPlayer(id, input.playerId)) ??
    (key ? await repos.mails.findByIdempotency(input.playerId, key) : null);
  if (!stored) throw appError('INTERNAL_ERROR', '邮件写入后无法读取');
  return stored;
}

export async function getMailList(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  query: MailListQuery,
  now: number,
): Promise<MailListResponse> {
  void tables;
  await repos.mails.deleteExpired(playerId, now);
  const [{ rows, total }, unreadCount] = await Promise.all([
    repos.mails.list(playerId, now, {
      page: query.page,
      pageSize: query.pageSize,
      ...(query.category ? { category: query.category } : {}),
    }),
    repos.mails.countUnread(playerId, now),
  ]);
  return {
    serverTime: now,
    unreadCount,
    page: query.page,
    pageSize: query.pageSize,
    total,
    mails: rows.map(toMailView),
  };
}

export async function markMailRead(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mailId: string,
  now: number,
): Promise<MailActionResponse> {
  void tables;
  const existing = await repos.mails.findByIdForPlayer(mailId, playerId);
  if (!existing) throw appError('NOT_FOUND', '邮件不存在', { mailId });
  if (existing.expiresAt !== null && existing.expiresAt <= now) {
    throw appError('EVENT_EXPIRED', '邮件已过期', { mailId });
  }
  const row = await repos.mails.markRead(mailId, playerId);
  if (!row) throw appError('NOT_FOUND', '邮件不存在', { mailId });
  return {
    mail: toMailView(row),
    unreadCount: await repos.mails.countUnread(playerId, now),
  };
}

export async function claimMail(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mailId: string,
  now: number,
): Promise<MailClaimResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const existing = await repos.mails.findByIdForPlayer(mailId, playerId);
  if (!existing) throw appError('NOT_FOUND', '邮件不存在', { mailId });
  if (existing.expiresAt !== null && existing.expiresAt <= now) {
    throw appError('EVENT_EXPIRED', '邮件已过期', { mailId });
  }
  if (existing.isClaimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '邮件附件已领取', { mailId });
  }
  const rewards = parseAttachments(existing);
  const claimed = await repos.mails.claim(mailId, playerId, now);
  if (!claimed) {
    throw appError('EVENT_ALREADY_CLAIMED', '邮件附件已领取', { mailId });
  }
  if (rewards.length > 0) {
    await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
      sourceType: 'MAIL',
      sourceId: mailId,
      idempotencyKey: `mail:${mailId}`,
    });
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    mail: toMailView(claimed),
    rewards,
    unreadCount: await repos.mails.countUnread(playerId, now),
    playerState,
  };
}

export async function claimAllMails(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<MailClaimAllResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  await repos.players.findByIdForUpdate(playerId);
  const rows = await repos.mails.listAllForPlayer(playerId, now);
  const claimedViews: MailView[] = [];
  const allRewards: Reward[] = [];
  for (const row of rows) {
    if (row.isClaimed) continue;
    const rewards = parseAttachments(row);
    const claimed = await repos.mails.claim(row.id, playerId, now);
    if (!claimed) continue;
    if (rewards.length > 0) {
      await applyRewardsWithLedger(repos, tables, playerId, rewards, now, {
        sourceType: 'MAIL',
        sourceId: row.id,
        idempotencyKey: `mail:${row.id}`,
      });
      allRewards.push(...rewards);
    }
    claimedViews.push(toMailView(claimed));
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  return {
    mails: claimedViews,
    claimedCount: claimedViews.length,
    rewards: mergeRewards(allRewards),
    unreadCount: await repos.mails.countUnread(playerId, now),
    playerState,
  };
}

export async function clearReadMails(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<MailClearReadResponse> {
  void tables;
  const deletedCount = await repos.mails.deleteReadCompleted(playerId);
  return {
    deletedCount,
    unreadCount: await repos.mails.countUnread(playerId, now),
  };
}
