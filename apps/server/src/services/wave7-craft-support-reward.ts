/**
 * 阶段 7 Wave 7D · T7-D3 跨服争霸助威获胜奖励结算与领取（CC-03）。
 * ref: PHASE-7-TASK-LIST.md 行 5363-5418
 */
import { and, eq } from 'drizzle-orm';
import {
  BattleReportSchema,
  hashCraftBetSeed,
  resolveCraftSchedule,
  simulateBattle,
  teamfightSeasonKey,
  type BattleUnitSnapshot,
  type CraftSupportRewardClaimRequest,
  type CraftSupportRewardClaimResponse,
  type CraftSupportRewardItem,
  type CraftSupportRewardListResponse,
  type CraftSupportRewardReplayResponse,
  type SpiritsParityData,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { ensureCraftRuntimeSchema } from '../db/wp13-craft-runtime.schema.js';
import { getWave7CraftBetTables } from '../db/wave7-craft-bet.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { buildConfiguredEnemyUnits } from './arena.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { loadSpiritsParity } from './spirits-config.js';
import { loadCraftBetSeed, type CraftBetSeed } from './wave7-craft-bet.js';
import { grantOriginalTreasureTriples } from './wave7-rewards.js';
import type { LoadedTables } from '../config/table-loader.js';

/** 判断某条助威记录对应的回合是否已经结束（由赛程状态与回合推进判定）。 */
export function isSupportRoundSettledForSchedule(
  supportBattleStatus: number,
  supportTurn: number,
  currentStage: { readonly status: number; readonly turn: number },
): boolean {
  // ref: WP13 craft 助威阶段：status=6（本服助威 turn 0..4）→ status=12（跨服淘汰助威 turn 0..4）
  if (currentStage.status > supportBattleStatus) return true;
  if (currentStage.status === supportBattleStatus) return currentStage.turn > supportTurn;
  return false;
}

type SupportRawRow = {
  id: string;
  season_key: string;
  match_type: number | string;
  player_id: string;
  target_player_id: string;
  target_name: string;
  craft_type: number | string;
  turn: number | string;
  battle_status: number | string;
  money_bonus: number | string;
  diamond_bonus: number | string;
  idcraft: number | string;
  created_at: number | string;
};

type ClaimRow = {
  supportId: string;
  memberId: string;
  targetPlayerId: string;
  turn: number;
  battleStatus: number;
  won: number;
  claimed: number;
  moneyBonus: number;
  diamondBonus: number;
  reportJson: string;
  settledAt: number;
}

async function readCurrentStage(
  exec: DbExecutor,
  seasonKey: string,
  matchType: number,
  nowMs: number,
): Promise<{ status: number; turn: number }> {
  try {
    const rows = await queryRows<{ status: number | string; turn: number | string }>(
      exec,
      `SELECT status, turn FROM p9_wp13_craft_contexts WHERE season_key = ? AND match_type = ? LIMIT 1`,
      [seasonKey, matchType],
    );
    if (rows.length > 0) {
      return { status: Number(rows[0]!.status), turn: Number(rows[0]!.turn) };
    }
  } catch {
    // 表尚未建或未初始化时回退纯时间表
  }
  const stage = resolveCraftSchedule(nowMs);
  return { status: stage.status, turn: stage.turn };
}

type RawExecLike = {
  execute?: (query: unknown) => Promise<{ rows: Record<string, unknown>[] }>;
  run?: (query: unknown) => Promise<{ rows: Record<string, unknown>[] }>;
};

async function queryRows<T extends Record<string, unknown>>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[],
): Promise<T[]> {
  // dynamic import avoids coupling to drizzle sql helpers here
  const { queryCraftBetRaw } = await import('../db/wave7-craft-bet.schema.js');
  return queryCraftBetRaw<T>(exec, text, params);
}

void (null as unknown as RawExecLike);

function makeNpcUnits(
  tables: LoadedTables,
  templateIds: readonly { templateId: string; slot: number }[],
  level: number,
  side: 'PLAYER' | 'ENEMY',
  idPrefix: string,
): BattleUnitSnapshot[] {
  return buildConfiguredEnemyUnits(
    tables,
    templateIds.map((t) => ({ templateId: t.templateId, level, star: 4, slot: t.slot })),
    idPrefix,
  ).map((u) => ({ ...u, side }));
}

async function loadPlayerUnitsOrFallback(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  side: 'PLAYER' | 'ENEMY',
  fallbackTemplates: readonly { templateId: string; slot: number }[],
  idPrefix: string,
  fallbackLevel: number,
): Promise<BattleUnitSnapshot[]> {
  try {
    const player = await repos.players.findById(playerId);
    if (player) {
      const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
      const ctx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
      if (ctx.units.length > 0) {
        const seenSlots = new Set<number>();
        const picked: BattleUnitSnapshot[] = [];
        for (const u of ctx.units.slice(0, 8)) {
          if (seenSlots.has(u.slot)) continue;
          seenSlots.add(u.slot);
          picked.push({ ...u, side });
        }
        if (picked.length > 0) return picked;
      }
    }
  } catch {
    // fallthrough to NPC
  }
  return makeNpcUnits(tables, fallbackTemplates, fallbackLevel, side, idPrefix);
}

async function settlePendingRewardsTx(
  tx: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  parity: SpiritsParityData,
  memberId: string,
  nowMs: number,
  simulate: typeof simulateBattle,
): Promise<void> {
  let supportRows: SupportRawRow[];
  try {
    supportRows = await queryRows<SupportRawRow>(
      tx,
      `SELECT id, season_key, match_type, player_id, target_player_id, target_name, craft_type, turn, battle_status,
              money_bonus, diamond_bonus, idcraft, created_at
       FROM p9_wp13_craft_supports WHERE player_id = ? ORDER BY created_at DESC LIMIT 50`,
      [memberId],
    );
  } catch {
    return;
  }
  if (supportRows.length === 0) return;
  const t = getWave7CraftBetTables();
  const claimsT = t.wave7CraftSupportRewardClaims;
  const existing = await tx.select().from(claimsT).where(eq(claimsT.memberId, memberId));
  const existingIds = new Set(existing.map((r) => r.supportId));

  for (const s of supportRows) {
    const supportId = String(s.id);
    if (existingIds.has(supportId)) continue;
    const matchType = Number(s.match_type);
    const seasonKey = String(s.season_key);
    const stage = await readCurrentStage(tx, seasonKey, matchType, nowMs);
    const supportTurn = Number(s.turn);
    const supportBattleStatus = Number(s.battle_status);
    if (!isSupportRoundSettledForSchedule(supportBattleStatus, supportTurn, stage)) continue;

    const targetPlayerId = String(s.target_player_id);
    const targetLevel = 60;
    const targetUnits = await loadPlayerUnitsOrFallback(
      repos,
      tables,
      targetPlayerId,
      'PLAYER',
      [
        { templateId: 'hero_gen_67', slot: 0 },
        { templateId: 'hero_gen_69', slot: 1 },
        { templateId: 'hero_gen_68', slot: 2 },
      ],
      `sup_t_${supportId.slice(0, 8)}`,
      targetLevel,
    );

    let oppPlayerId: string | null = null;
    try {
      const oppRows = await queryRows<{ player_id: string }>(
        tx,
        `SELECT player_id FROM p9_wp13_craft_signups
         WHERE season_key = ? AND match_type = 1 AND player_id <> ?
         ORDER BY battle_score DESC, player_id ASC LIMIT 1`,
        [seasonKey, targetPlayerId],
      );
      oppPlayerId = oppRows[0]?.player_id ?? null;
    } catch {
      oppPlayerId = null;
    }
    let oppUnits: BattleUnitSnapshot[];
    if (oppPlayerId) {
      oppUnits = await loadPlayerUnitsOrFallback(
        repos,
        tables,
        oppPlayerId,
        'ENEMY',
        [
          { templateId: 'hero_gen_69', slot: 0 },
          { templateId: 'hero_gen_101', slot: 1 },
          { templateId: 'hero_gen_68', slot: 2 },
        ],
        `sup_o_${supportId.slice(0, 8)}`,
        Math.max(30, Math.floor(targetLevel * 0.95)),
      );
    } else {
      oppUnits = makeNpcUnits(
        tables,
        [
          { templateId: 'hero_gen_69', slot: 0 },
          { templateId: 'hero_gen_101', slot: 1 },
          { templateId: 'hero_gen_68', slot: 2 },
        ],
        Math.max(30, Math.floor(targetLevel * 0.95)),
        'ENEMY',
        `sup_o_${supportId.slice(0, 8)}`,
      );
    }
    // 保证双方单位 id 不冲突
    const targetIds = new Set(targetUnits.map((u) => u.id));
    const oppFixed = oppUnits.map((u) => (targetIds.has(u.id) ? { ...u, id: `${u.id}_o` } : u));
    const report = simulate({
      mode: 'PVP',
      seed: hashCraftBetSeed(`craft-support-verify:${supportId}`),
      maxRounds: 20,
      units: [...targetUnits, ...oppFixed],
    });
    const won = report.summary.winnerSide === 'PLAYER';
    await tx
      .insert(claimsT)
      .values({
        supportId,
        memberId,
        targetPlayerId,
        turn: supportTurn,
        battleStatus: supportBattleStatus,
        won: won ? 1 : 0,
        claimed: won ? 0 : 1,
        moneyBonus: Math.max(0, Math.floor(Number(s.money_bonus) || 0)),
        diamondBonus: Math.max(0, Math.floor(Number(s.diamond_bonus) || 0)),
        reportJson: JSON.stringify(report),
        settledAt: nowMs,
      })
      .onConflictDoNothing({ target: claimsT.supportId });
    existingIds.add(supportId);
  }
  void parity;
}

function previewText(moneyBonus: number, diamondBonus: number): string {
  return `${Math.floor(moneyBonus / 10000)}万钱币（${moneyBonus.toLocaleString('en-US')} 铜钱）+ 金钻 ${diamondBonus}`;
}

export async function listCraftSupportRewards(
  ctx: AppContext,
  playerId: string,
  nowMsOverride?: number,
  options: { simulate?: typeof simulateBattle } = {},
): Promise<CraftSupportRewardListResponse> {
  await ensureCraftRuntimeSchema(ctx.db);
  const parity = await loadSpiritsParity(ctx.tables.dir);
  const nowMs = nowMsOverride ?? ctx.now();
  void (await loadCraftBetSeed(ctx.tables.dir));

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePendingRewardsTx(tx, repos, ctx.tables, parity, playerId, nowMs, options.simulate ?? simulateBattle);
    const t = getWave7CraftBetTables();
    const claimsT = t.wave7CraftSupportRewardClaims;
    const claimRows = (await tx.select().from(claimsT).where(eq(claimsT.memberId, playerId))) as ClaimRow[];
    let supportRows: SupportRawRow[] = [];
    try {
      supportRows = await queryRows<SupportRawRow>(
        tx,
        `SELECT id, season_key, match_type, player_id, target_player_id, target_name, craft_type, turn, battle_status,
                money_bonus, diamond_bonus, idcraft, created_at
         FROM p9_wp13_craft_supports WHERE player_id = ? ORDER BY created_at DESC LIMIT 50`,
        [playerId],
      );
    } catch {
      supportRows = [];
    }
    type Merged = { createdAt: number; item: CraftSupportRewardItem };
    const merged: Merged[] = [];
    for (const c of claimRows) {
      const roundSettled = true;
      const won = c.won === 1;
      const claimed = c.claimed === 1;
      const canClaim = roundSettled && won && !claimed;
      let name = c.targetPlayerId;
      const sr = supportRows.find((s) => String(s.id) === c.supportId);
      if (sr) name = String(sr.target_name);
      merged.push({
        createdAt: c.settledAt,
        item: {
          supportId: c.supportId,
          targetPlayerId: c.targetPlayerId,
          targetName: name || '参赛选手',
          turn: c.turn,
          battleStatus: c.battleStatus,
          moneyBonus: c.moneyBonus,
          diamondBonus: c.diamondBonus,
          roundSettled,
          won,
          claimed,
          canClaim,
          statusLabel: !won ? '选手本轮惜败，未获支持奖励' : claimed ? '奖励已领取' : '选手获胜！奖励待领取',
          rewardPreviewText: previewText(c.moneyBonus, c.diamondBonus),
          settledAt: c.settledAt,
        },
      });
    }
    const claimIdSet = new Set(claimRows.map((c) => c.supportId));
    for (const s of supportRows) {
      if (claimIdSet.has(String(s.id))) continue;
      const moneyBonus = Math.max(0, Math.floor(Number(s.money_bonus) || 0));
      const diamondBonus = Math.max(0, Math.floor(Number(s.diamond_bonus) || 0));
      merged.push({
        createdAt: Number(s.created_at) || 0,
        item: {
          supportId: String(s.id),
          targetPlayerId: String(s.target_player_id),
          targetName: String(s.target_name) || '参赛选手',
          turn: Number(s.turn) || 0,
          battleStatus: Number(s.battle_status) || 6,
          moneyBonus,
          diamondBonus,
          roundSettled: false,
          won: null,
          claimed: false,
          canClaim: false,
          statusLabel: '本轮比赛进行中，结束后揭晓胜负',
          rewardPreviewText: previewText(moneyBonus, diamondBonus),
          settledAt: 0,
        },
      });
    }
    merged.sort((a, b) => b.createdAt - a.createdAt);
    const items = merged.slice(0, 30).map((m) => m.item);
    const claimableCount = items.filter((i) => i.canClaim).length;
    return {
      items,
      claimableCount,
      summaryText: `已支持 ${items.length} 位次，获胜奖励可领取 ${claimableCount} 笔`,
    };
  });
}

export async function claimCraftSupportRewards(
  ctx: AppContext,
  playerId: string,
  input: CraftSupportRewardClaimRequest,
  nowMsOverride?: number,
  options: { simulate?: typeof simulateBattle } = {},
): Promise<CraftSupportRewardClaimResponse> {
  await ensureCraftRuntimeSchema(ctx.db);
  const parity = await loadSpiritsParity(ctx.tables.dir);
  const nowMs = nowMsOverride ?? ctx.now();

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await settlePendingRewardsTx(tx, repos, ctx.tables, parity, playerId, nowMs, options.simulate ?? simulateBattle);
    const t = getWave7CraftBetTables();
    const claimsT = t.wave7CraftSupportRewardClaims;
    const rows = (await tx
      .select()
      .from(claimsT)
      .where(and(eq(claimsT.memberId, playerId), eq(claimsT.won, 1), eq(claimsT.claimed, 0)))) as ClaimRow[];
    const wanted = input.claimAll === true ? null : new Set(input.supportIds ?? []);
    let claimedCount = 0;
    let sumMoney = 0;
    let sumDiamond = 0;
    for (const row of rows) {
      if (wanted && !wanted.has(row.supportId)) continue;
      const cas = await queryRows<{ support_id: string }>(
        tx,
        `UPDATE wave7_craft_support_reward_claims SET claimed = 1
         WHERE support_id = ? AND member_id = ? AND won = 1 AND claimed = 0 RETURNING support_id`,
        [row.supportId, playerId],
      );
      if (cas.length !== 1) continue;
      claimedCount += 1;
      sumMoney += Math.max(0, Math.floor(row.moneyBonus));
      sumDiamond += Math.max(0, Math.floor(row.diamondBonus));
    }
    if (claimedCount > 0) {
      const triples = [
        { treasureType: 4, param1: sumMoney },
        { treasureType: 61, param1: sumDiamond },
      ].filter((t2) => t2.param1 > 0);
      if (triples.length > 0) {
        await grantOriginalTreasureTriples(repos, ctx.tables, playerId, triples, nowMs);
      }
    }
    const rewardLabels: string[] = [];
    if (sumMoney > 0) rewardLabels.push(`铜钱 ×${sumMoney.toLocaleString('en-US')}`);
    if (sumDiamond > 0) rewardLabels.push(`金钻 ×${sumDiamond.toLocaleString('en-US')}`);
    return {
      ok: true as const,
      claimedCount,
      totalMoneyGranted: sumMoney,
      totalDiamondGranted: sumDiamond,
      rewardLabels,
      message: claimedCount > 0 ? '助威获胜奖励领取成功！' : '当前没有可领取的助威获胜奖励',
    };
  });
}

export async function getCraftSupportRewardReplay(
  ctx: AppContext,
  playerId: string,
  supportId: string,
): Promise<CraftSupportRewardReplayResponse> {
  const t = getWave7CraftBetTables();
  const claimsT = t.wave7CraftSupportRewardClaims;
  const rows = await ctx.db.withTransaction(async (tx) => {
    return tx.select().from(claimsT).where(eq(claimsT.supportId, supportId)).limit(1);
  });
  if (rows.length === 0) {
    throw appError('NOT_FOUND', '助威记录不存在或尚未结算');
  }
  const row = rows[0]!;
  if (row.memberId !== playerId) {
    throw appError('NOT_FOUND', '助威记录不存在或尚未结算');
  }
  const report = BattleReportSchema.parse(JSON.parse(row.reportJson) as unknown);
  return {
    supportId: row.supportId,
    won: row.won === 1,
    report,
  };
}

void (null as unknown as CraftBetSeed);
