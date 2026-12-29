/**
 * 阶段 7 · 70 全服战报管理（T7-C1）权威服务。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 6. service 实现
 * ref: battle_report_storages (character_recent_limit=5, character_saved_limit=5, store_period_length=259200s)
 */
import { and, eq, gt, inArray } from 'drizzle-orm';
import {
  EnsureReportShareResponseSchema,
  PublishReportChatResponseSchema,
  ReportManagerBoardResponseSchema,
  type EnsureReportShareResponse,
  type PublishReportChatRequest,
  type PublishReportChatResponse,
  type ReportManagerBoardResponse,
  type ReportManagerItem,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type { DbExecutor } from '../db/client.js';
import { getWave7BattleReportCardTables } from '../db/wave7-report-card.schema.js';
import { appError } from '../lib/errors.js';
import { appendChatMessage } from './social.js';
import { listReports, shareReport } from './wp15-social.js';

/** ref: battle_report_storages.character_recent_limit / character_saved_limit / store_period_length */
export const WAVE7_REPORT_RECENT_LIMIT = 5;
export const WAVE7_REPORT_SAVED_LIMIT = 5;
export const WAVE7_REPORT_STORE_PERIOD_SEC = 259200;
export const WAVE7_REPORT_STORE_PERIOD_HOURS = WAVE7_REPORT_STORE_PERIOD_SEC / 3600; // 72
const WAVE7_REPORT_STORE_PERIOD_MS = WAVE7_REPORT_STORE_PERIOD_SEC * 1000;
const WAVE7_REPORT_SHARE_TTL_SEC = 7 * 24 * 3600;
const WAVE7_REPORT_CHAT_RATE_WINDOW_MS = 10_000;
const WAVE7_REPORT_CHAT_TITLE = '精彩对战回放';
const WAVE7_REPORT_CHAT_TEXT = '分享了一场精彩对战回放，点击战报卡片观看！';

interface ReportLinkLike {
  reportId: string;
  favorite: boolean;
  visibility: string;
  shareToken: string | null;
  shareExpiresAt: number | null;
  createdAt: number;
  updatedAt: number;
}

function isActivePublicToken(link: ReportLinkLike | null | undefined, now: number): link is ReportLinkLike & { shareToken: string } {
  return Boolean(
    link &&
      link.visibility === 'PUBLIC' &&
      typeof link.shareToken === 'string' &&
      link.shareToken.length > 0 &&
      typeof link.shareExpiresAt === 'number' &&
      link.shareExpiresAt > now,
  );
}

function buildWebPath(reportId: string, token: string): string {
  return `/battle/${encodeURIComponent(reportId)}?token=${encodeURIComponent(token)}`;
}

export async function getReportManagerBoard(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<ReportManagerBoardResponse> {
  const [mineRes, favsRes, links, pubLinks, ownReplays] = await Promise.all([
    listReports(repos, playerId, 'mine', now),
    listReports(repos, playerId, 'favorites', now),
    repos.wp15.reportLinks.listByPlayer(playerId),
    repos.wp15.reportLinks.listPublicActive(now, 30),
    repos.replays.listByPlayer(playerId, 100),
  ]);
  const linkByReport = new Map<string, ReportLinkLike>();
  for (const link of links as ReportLinkLike[]) linkByReport.set(link.reportId, link);
  const publicTokenByReport = new Map<string, string>();
  for (const link of pubLinks as ReportLinkLike[]) {
    if (isActivePublicToken(link, now) && !publicTokenByReport.has(link.reportId)) {
      publicTokenByReport.set(link.reportId, link.shareToken);
    }
  }
  const ownIdSet = new Set(ownReplays.map((row) => row.id));
  const retentionFloor = now - WAVE7_REPORT_STORE_PERIOD_MS;

  const tokenFor = (reportId: string): string | null => {
    const link = linkByReport.get(reportId);
    if (isActivePublicToken(link, now)) return link.shareToken;
    return publicTokenByReport.get(reportId) ?? null;
  };

  const toItem = (summary: (typeof mineRes.reports)[number], isOwner: boolean): ReportManagerItem => ({
    ...summary,
    isOwner,
    shareToken: tokenFor(summary.id),
  });

  const recent = mineRes.reports
    .filter((r) => r.createdAt >= retentionFloor)
    .slice(0, WAVE7_REPORT_RECENT_LIMIT)
    .map((r) => toItem(r, true));

  const saved = favsRes.reports
    .filter((r) => {
      const link = linkByReport.get(r.id);
      if (!link) return true;
      return link.updatedAt >= retentionFloor;
    })
    .slice(0, WAVE7_REPORT_SAVED_LIMIT)
    .map((r) => toItem(r, ownIdSet.has(r.id)));

  return ReportManagerBoardResponseSchema.parse({
    now,
    recent,
    saved,
    limits: {
      recentLimit: WAVE7_REPORT_RECENT_LIMIT,
      savedLimit: WAVE7_REPORT_SAVED_LIMIT,
      storePeriodHours: WAVE7_REPORT_STORE_PERIOD_HOURS,
    },
  });
}

export async function ensureReportShareLink(
  repos: Repositories,
  playerId: string,
  reportId: string,
  now: number,
): Promise<EnsureReportShareResponse> {
  const replay = await repos.replays.findById(reportId);
  if (!replay) throw appError('REPLAY_NOT_FOUND', '战报不存在', { reportId });
  const existing = await repos.wp15.reportLinks.findByReportAndPlayer(reportId, playerId);

  let token: string;
  let expiresAt: number;
  if (replay.playerId === playerId) {
    if (existing && isActivePublicToken(existing as ReportLinkLike, now)) {
      token = existing.shareToken as string;
      expiresAt = existing.shareExpiresAt as number;
    } else {
      const res = await shareReport(
        repos,
        playerId,
        reportId,
        { visibility: 'PUBLIC', expiresInSec: WAVE7_REPORT_SHARE_TTL_SEC },
        now,
      );
      token = res.token;
      expiresAt = res.expiresAt;
    }
  } else {
    const publicLink = await repos.wp15.reportLinks.findActivePublicByReportId(reportId, now);
    if (isActivePublicToken(publicLink as ReportLinkLike | null, now)) {
      token = (publicLink as ReportLinkLike).shareToken as string;
      expiresAt = (publicLink as ReportLinkLike).shareExpiresAt as number;
    } else {
      throw appError('FORBIDDEN', '仅本人战报可创建分享链接，该好友战报请直接在线观看');
    }
  }

  const webPath = buildWebPath(reportId, token);
  return EnsureReportShareResponseSchema.parse({
    reportId,
    token,
    webPath,
    viewUrl: webPath,
    expiresAt,
  });
}

/**
 * 发布战报到世界聊天（须在调用方 withTransaction 内执行，内部不开事务）。
 * @param tx 事务句柄（execute insert/select on wave7_battle_report_chat_cards）
 */
export async function publishReportToChat(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  reportId: string,
  input: PublishReportChatRequest,
  now: number,
): Promise<PublishReportChatResponse> {
  void input;
  const tables7 = getWave7BattleReportCardTables();
  const cards = tables7.wave7BattleReportChatCards;
  const recentCards = await tx
    .select()
    .from(cards)
    .where(
      and(
        eq(cards.senderId, playerId),
        gt(cards.createdAt, now - WAVE7_REPORT_CHAT_RATE_WINDOW_MS),
      ),
    )
    .limit(1);
  if (recentCards.length > 0) {
    throw appError('RATE_LIMITED', '展示战报过于频繁，请 10 秒后再试');
  }

  const share = await ensureReportShareLink(repos, playerId, reportId, now);
  const maxLength = tables.gameConfig.chat.maxLength;
  const text = WAVE7_REPORT_CHAT_TEXT.length > maxLength ? WAVE7_REPORT_CHAT_TEXT.slice(0, maxLength) : WAVE7_REPORT_CHAT_TEXT;
  const savedMsg = await appendChatMessage(repos, tables, playerId, text, now);
  await tx.insert(cards).values({
    messageId: savedMsg.id,
    reportId,
    shareToken: share.token,
    senderId: playerId,
    title: WAVE7_REPORT_CHAT_TITLE,
    createdAt: now,
  });

  return PublishReportChatResponseSchema.parse({
    messageId: savedMsg.id,
    webPath: share.webPath,
    chatMessage: {
      ...savedMsg,
      battleReport: { reportId, shareToken: share.token, title: WAVE7_REPORT_CHAT_TITLE },
    },
  });
}

/** 读取若干聊天消息 id 对应的战报卡片关联（供 getChatHistory 使用）。 */
export async function findChatReportCards(
  exec: DbExecutor,
  messageIds: number[],
): Promise<Map<number, { reportId: string; shareToken: string; title: string }>> {
  const out = new Map<number, { reportId: string; shareToken: string; title: string }>();
  if (messageIds.length === 0) return out;
  const tables7 = getWave7BattleReportCardTables();
  const cards = tables7.wave7BattleReportChatCards;
  const rows = await exec
    .select()
    .from(cards)
    .where(inArray(cards.messageId, messageIds));
  for (const row of rows) {
    out.set(row.messageId, { reportId: row.reportId, shareToken: row.shareToken, title: row.title });
  }
  return out;
}
