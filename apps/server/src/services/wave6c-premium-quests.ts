/**
 * Wave 6C · T6C-8 高级招募任务线（明月 / 赵云）与账号级紫将里程碑。
 *
 * 原版真源（2026-12-29 重导，见 js-origin/extracted/tables/README）：
 * - premium_quests：id1..3 属明月（general_template 22），id4..8 属赵云（general_template 69）；
 * - premium_general_quests：quest_startid + quest_maxstep 是连续任务行范围（原文 for 循环 no<=start+maxstep）；
 * - PremiumUI.cs 0x365/0x367/0x376/0x377/0x3B4/0x3B5/0x729：
 *   254/缺省 need_treasure 只读校验累计活动进度（questId=100999），255 扣 premium_quest_points，
 *   其余按原版 treasure 语义扣资源/将魂；gold_cost 缺省不视为 0 免费档（该步无元宝档），仅 >0 才可付费；
 * - premium_purple_gens：type 9/10/30 三档账号级里程碑（CSPremiumGen_0x338），按已领档位逐档领取。
 *
 * 与 WP21 去重：推进/元宝领取先占用 wp9_claims('premium_general_quest', String(row.id))，
 * 与 hero-systems.ts handlePremiumQuestAction 共用同一唯一键，任何一入口领取后另一入口不得再发奖/扣费。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  resolveTreasureReward,
  PremiumQuestActionResponseSchema,
  Wave6cPremiumQuestsSeedSchema,
  type PremiumPurpleGenRow,
  type PremiumPurpleMilestoneState,
  type PremiumPurpleMilestoneTier,
  type PremiumQuestActionResponse,
  type PremiumQuestAwardKind,
  type PremiumQuestLineConfig,
  type PremiumQuestLineId,
  type PremiumQuestLineState,
  type PremiumQuestNeedKind,
  type PremiumQuestRow,
  type PremiumQuestStateResponse,
  type PremiumQuestStep,
  type Reward,
  type Wave6cPremiumQuestsSeed,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { utcDay } from './phase5.js';
import { grantWp10ArtifactInstance } from './wp10-instance-grants.js';
import {
  analyzePremiumReward,
  applyQuestRewardGrant,
  consumeTotalSoul,
  deductPremiumGrants,
  grantPremiumGeneralAward,
  resolvePremiumRequirement,
} from './hero-systems.js';

export const PREMIUM_QUESTS_SEED_FILE = 'wave6c-premium-quests.json';
const PREMIUM_POINTS_KEY = 'premium_quest_points';
/** 原版精彩活动累计进度任务 ID（WP21 incrementPremiumActivity 写入的同一 quest）。 */
export const PREMIUM_PROGRESS_QUEST_ID = 100999;
/**
 * 原版 cs_premium_gen 计数口径（PremiumUI.cs:4372-4378）：`value.template.color >= 4 && value.idgeneral_template != 0`。
 * 重制版 heroes.json quality 枚举：原版 color 4/5/7 → GOLD/RED/GOD；原版 color 3（PURPLE，含明月 hero_gen_22）不计入；
 * 主角（原版 idgeneral_template=0，重制版 isMainHero=true 的 hero_main）同样不计入（由 buildMilestone 跳过）。
 */
const ELIGIBLE_GENERAL_QUALITIES = new Set(['GOLD', 'RED', 'GOD']);
const CLAIM_KIND_GENERAL = 'premium_general_quest';
const CLAIM_KIND_PURPLE = 'premium_purple_gen';

interface RawSqlExecutor {
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
  run?(query: SQL): Promise<unknown>;
  execute?(query: SQL): Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function selectRawRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.all === 'function') return raw.all(query);
  if (typeof raw.execute === 'function') return (await raw.execute(query)).rows;
  throw new Error('当前数据库事务执行器不支持原生查询');
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.run === 'function') {
    await raw.run(query);
    return;
  }
  if (typeof raw.execute === 'function') {
    await raw.execute(query);
    return;
  }
  throw new Error('当前数据库事务执行器不支持原生写入');
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

const seedCache = new WeakMap<LoadedTables, Promise<Wave6cPremiumQuestsSeed>>();

async function readSeed(tables: LoadedTables): Promise<Wave6cPremiumQuestsSeed> {
  const cached = seedCache.get(tables);
  if (cached) return cached;
  const load = (async () => {
    const primary = path.join(tables.dir, PREMIUM_QUESTS_SEED_FILE);
    const fallback = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, PREMIUM_QUESTS_SEED_FILE);
    let raw: string;
    try {
      raw = await readFile(primary, 'utf8');
    } catch {
      try {
        raw = await readFile(fallback, 'utf8');
      } catch {
        throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: 无法读取高级招募任务线配置表`);
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: JSON 解析失败`);
    }
    const result = Wave6cPremiumQuestsSeedSchema.safeParse(parsed);
    if (!result.success) {
      throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: 结构校验失败 ${result.error.issues[0]?.message ?? ''}`);
    }
    return result.data;
  })();
  seedCache.set(tables, load);
  return load;
}

type Ctx = {
  db: DatabaseHandle;
  tables: LoadedTables;
  now: () => number;
};

interface LineDef {
  line: PremiumQuestLineId;
  config: PremiumQuestLineConfig;
  steps: PremiumQuestRow[];
}

/** 原版 hero_gen_<template> 名称（seed/heroes.json 的 id/name/quality）。 */
function generalNameForTemplate(tables: LoadedTables, template: number): string | null {
  const hero = tables.heroesById.get(`hero_gen_${template}`);
  if (!hero) return null;
  const name = (hero as { name?: unknown }).name;
  return typeof name === 'string' && name.length > 0 ? name : null;
}

function resolveLineDefs(seed: Wave6cPremiumQuestsSeed, tables: LoadedTables): LineDef[] {
  return [...seed.quest_lines]
    .sort((a, b) => (a.line === b.line ? 0 : a.line === 'mingyue' ? -1 : 1))
    .map((config) => {
      const general = seed.premium_general_quests.find((g) => g.idgeneral_template === config.general_template);
      if (!general) throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: ${config.line} 缺少 premium_general_quests 行`);
      // 原版 PremiumUI.cs 0x365/0x729：从 quest_startid 开始连续取 quest_maxstep 行（new_..._generals）。
      const start = general.quest_startid;
      const endExclusive = start + general.quest_maxstep;
      const steps = seed.premium_quests
        .filter((q) => q.id >= start && q.id < endExclusive)
        .sort((a, b) => a.id - b.id);
      if (steps.length !== general.quest_maxstep) {
        throw new TableLoadError(
          `${PREMIUM_QUESTS_SEED_FILE}: ${config.line} 需要 ${general.quest_maxstep} 步（id ${start}..${endExclusive - 1}），实际 ${steps.length} 步`,
        );
      }
      const heroName = generalNameForTemplate(tables, config.general_template);
      if (!heroName || heroName !== config.general_name) {
        throw new TableLoadError(
          `${PREMIUM_QUESTS_SEED_FILE}: ${config.line} general_name「${config.general_name}」与 heroes.json hero_gen_${config.general_template}「${heroName ?? '缺失'}」不一致`,
        );
      }
      return { line: config.line, config, steps };
    });
}

function requireLine(defs: readonly LineDef[], line: string): LineDef {
  const def = defs.find((d) => d.line === line);
  if (!def) throw appError('NOT_FOUND', `任务线不存在: ${line}`);
  return def;
}

interface QuestRowState {
  step: number;
  goldPaid: number;
  goldQuestIds: number[];
}

async function readLineState(
  exec: DbExecutor,
  playerId: string,
  line: PremiumQuestLineId,
): Promise<QuestRowState> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT step, gold_paid, gold_claims_json FROM player_premium_quests
        WHERE player_id = ${playerId} AND quest_line = ${line}`,
  );
  const row = rows[0];
  if (!row) return { step: 0, goldPaid: 0, goldQuestIds: [] };
  let ids: number[] = [];
  try {
    const parsed: unknown = JSON.parse(String(row.gold_claims_json ?? '[]') || '[]');
    if (Array.isArray(parsed)) ids = parsed.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  } catch {
    ids = [];
  }
  return {
    step: num(row.step),
    goldPaid: num(row.gold_paid),
    goldQuestIds: ids,
  };
}

async function writeLineState(
  exec: DbExecutor,
  playerId: string,
  line: PremiumQuestLineId,
  state: QuestRowState,
  now: number,
): Promise<void> {
  // P2-1：date_key 统一 UTC ISO YYYY-MM-DD；claimed_at 属契约保留列（DEFAULT 0），代码不再读写。
  const dateKey = utcDay(now);
  const rows = await selectRawRows(
    exec,
    sql`SELECT 1 AS ok FROM player_premium_quests WHERE player_id = ${playerId} AND quest_line = ${line}`,
  );
  const goldJson = JSON.stringify(state.goldQuestIds);
  if (rows.length === 0) {
    await runRawStatement(
      exec,
      sql`INSERT INTO player_premium_quests (player_id, quest_line, step, gold_paid, gold_claims_json, date_key, updated_at)
          VALUES (${playerId}, ${line}, ${state.step}, ${state.goldPaid}, ${goldJson}, ${dateKey}, ${now})`,
    );
  } else {
    await runRawStatement(
      exec,
      sql`UPDATE player_premium_quests SET step = ${state.step}, gold_paid = ${state.goldPaid}, gold_claims_json = ${goldJson},
          date_key = ${dateKey}, updated_at = ${now}
          WHERE player_id = ${playerId} AND quest_line = ${line}`,
    );
  }
}

function treasureRewardLabel(type: number, param: number | undefined, tables: LoadedTables): string {
  if (type === 254) return '活动累计进度';
  if (type === 255) return '活动积分';
  if (type === 36) return '法宝';
  if (type === 0) {
    const name = param !== undefined ? generalNameForTemplate(tables, param) : null;
    return name ? `武将 ${name}` : '原表未映射奖励';
  }
  const resolved = resolveTreasureReward(type, 1, param);
  if (resolved.ok) return resolved.grant.label;
  return '资源奖励';
}

function stepNeeds(row: PremiumQuestRow, tables: LoadedTables): {
  needKind: PremiumQuestNeedKind;
  needLabel: string;
  needAmount: number;
} {
  const needAmount = Math.max(0, Math.floor(row.need_amount ?? 0));
  if (row.need_treasure === 255) return { needKind: 'points', needLabel: '活动积分', needAmount };
  if (row.need_treasure === 254 || row.need_treasure === undefined) {
    return { needKind: 'progress', needLabel: '活动累计进度', needAmount };
  }
  return { needKind: 'spend', needLabel: treasureRewardLabel(row.need_treasure, undefined, tables), needAmount };
}

function stepAward(row: PremiumQuestRow, tables: LoadedTables): {
  awardKind: PremiumQuestAwardKind;
  awardLabel: string;
} {
  const amount = Math.max(0, Math.floor(row.award_amount ?? 0));
  if (row.award_treasure === 255) return { awardKind: 'none', awardLabel: '无（原版空奖励）' };
  if (row.award_treasure === 36) {
    if (amount > 0 && row.award_param !== undefined && row.award_param > 0) {
      return { awardKind: 'artifact', awardLabel: `法宝（1 级） × ${amount}` };
    }
    return { awardKind: 'none', awardLabel: '无' };
  }
  const isGeneralSlot =
    (row.award_treasure === undefined || row.award_treasure === 0) &&
    row.award_param !== undefined &&
    row.award_param > 0;
  if (isGeneralSlot) {
    const name = generalNameForTemplate(tables, row.award_param!);
    if (name && amount > 0) {
      return {
        awardKind: 'general',
        awardLabel: amount > 1 ? `武将 ${name} × ${amount}` : `武将 ${name}`,
      };
    }
    if (amount <= 0) return { awardKind: 'none', awardLabel: '无' };
    return { awardKind: 'resource', awardLabel: `原表额外奖励 × ${amount}` };
  }
  if (row.award_treasure !== undefined && row.award_treasure !== 0 && amount > 0) {
    return {
      awardKind: 'resource',
      awardLabel: `${treasureRewardLabel(row.award_treasure, row.award_param, tables)} × ${amount}`,
    };
  }
  return { awardKind: 'none', awardLabel: '无' };
}

function buildLineState(def: LineDef, state: QuestRowState, tables: LoadedTables): PremiumQuestLineState {
  const steps: PremiumQuestStep[] = def.steps.map((row, index) => {
    const need = stepNeeds(row, tables);
    const award = stepAward(row, tables);
    return {
      index,
      questId: row.id,
      needTreasure: row.need_treasure ?? null,
      needAmount: need.needAmount,
      needKind: need.needKind,
      needLabel: need.needLabel,
      awardTreasure: row.award_treasure ?? null,
      awardParam: row.award_param ?? null,
      awardAmount: Math.max(0, Math.floor(row.award_amount ?? 0)),
      awardKind: award.awardKind,
      awardLabel: award.awardLabel,
      descId: row.desc ?? null,
      friendship: Math.max(0, Math.floor(row.friendship ?? 0)),
      goldCost: Math.max(0, Math.floor(row.gold_cost ?? 0)),
      goldPaid: state.goldQuestIds.includes(row.id),
      done: index < state.step,
    };
  });
  const step = Math.min(state.step, steps.length);
  return {
    line: def.line,
    title: def.config.title,
    generalName: def.config.general_name,
    generalTemplateId: def.config.general_template,
    steps,
    currentStep: step,
    completed: step >= steps.length,
  };
}

async function readPurpleClaims(
  exec: DbExecutor,
  playerId: string,
): Promise<Array<{ claimKey: string; claimedAt: number }>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT claim_key, claimed_at FROM wp9_claims
        WHERE player_id = ${playerId} AND claim_kind = ${CLAIM_KIND_PURPLE}`,
  );
  return rows.map((row) => ({ claimKey: String(row.claim_key ?? ''), claimedAt: num(row.claimed_at) }));
}

async function buildMilestone(
  repos: Repositories,
  exec: DbExecutor,
  seed: Wave6cPremiumQuestsSeed,
  tables: LoadedTables,
  playerId: string,
): Promise<PremiumPurpleMilestoneState> {
  const heroes = await repos.heroes.listByPlayer(playerId);
  let owned = 0;
  for (const hero of heroes) {
    // 原版 idgeneral_template != 0：主角（重制版 hero_main / isMainHero）不参与计数。
    if (hero.isMainHero) continue;
    const quality = (tables.heroesById.get(hero.templateId) as { quality?: unknown } | undefined)?.quality;
    if (typeof quality === 'string' && ELIGIBLE_GENERAL_QUALITIES.has(quality)) owned += 1;
  }
  const claimRows = await readPurpleClaims(exec, playerId);
  const claimedAtByNum = new Map<number, number>();
  for (const row of claimRows) {
    const n = Number(row.claimKey);
    if (Number.isInteger(n) && n > 0) claimedAtByNum.set(n, row.claimedAt);
  }
  const tiers: PremiumPurpleMilestoneTier[] = [...seed.premium_purple_gens]
    .sort((a, b) => a.num - b.num)
    .map((row) => ({
      num: row.num,
      type: row.type,
      typeLabel: treasureRewardLabel(row.type, undefined, tables),
      amount: row.amount,
      claimed: claimedAtByNum.has(row.num),
      claimedAt: claimedAtByNum.get(row.num) ?? 0,
    }));
  const claimedTiers = tiers.filter((tier) => tier.claimed).length;
  const nextTier = tiers.find((tier) => !tier.claimed) ?? null;
  return {
    ownedEligibleGenerals: owned,
    claimedTiers,
    totalTiers: tiers.length,
    nextNum: nextTier?.num ?? null,
    nextTypeLabel: nextTier?.typeLabel ?? null,
    nextAmount: nextTier?.amount ?? 0,
    canClaim: nextTier !== null && owned > claimedTiers,
    allClaimed: claimedTiers >= tiers.length,
    tiers,
  };
}

async function buildResponse(
  exec: DbExecutor,
  repos: Repositories,
  seed: Wave6cPremiumQuestsSeed,
  defs: readonly LineDef[],
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<PremiumQuestStateResponse> {
  const lines: PremiumQuestLineState[] = [];
  for (const def of defs) {
    lines.push(buildLineState(def, await readLineState(exec, playerId, def.line), tables));
  }
  const purpleMilestone = await buildMilestone(repos, exec, seed, tables, playerId);
  return { serverTime: now, lines, purpleGens: seed.premium_purple_gens, purpleMilestone };
}

/**
 * 占用 WP21 同款幂等键：wp9_claims(player_id, claim_kind, claim_key) 唯一。
 * ON CONFLICT DO NOTHING 后用本次生成的 id 校验归属；已存在行（无论由 WP21 还是 6C 先写）一律拒绝。
 */
async function reserveClaim(
  exec: DbExecutor,
  playerId: string,
  claimKind: string,
  claimKey: string,
  now: number,
): Promise<void> {
  const claimId = randomUUID();
  await runRawStatement(
    exec,
    sql`INSERT INTO wp9_claims (id, player_id, claim_kind, claim_key, claimed_at, payload_json)
        VALUES (${claimId}, ${playerId}, ${claimKind}, ${claimKey}, ${now}, '{}')
        ON CONFLICT (player_id, claim_kind, claim_key) DO NOTHING`,
  );
  const rows = await selectRawRows(
    exec,
    sql`SELECT id FROM wp9_claims WHERE player_id = ${playerId} AND claim_kind = ${claimKind} AND claim_key = ${claimKey}`,
  );
  if (rows.length === 0 || String(rows[0]!.id) !== claimId) {
    throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取，不可重复领取');
  }
}

/** 该原表行是否已由其它入口（WP21 /api/v1/general-quests claim）领取并占用同一幂等键。 */
async function hasClaim(
  exec: DbExecutor,
  playerId: string,
  claimKind: string,
  claimKey: string,
): Promise<boolean> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT 1 AS ok FROM wp9_claims WHERE player_id = ${playerId} AND claim_kind = ${claimKind} AND claim_key = ${claimKey}`,
  );
  return rows.length > 0;
}

function totalSouls(
  rows: ReadonlyArray<{ blue: number; purple: number; orange: number; red: number }>,
  color: 'blue' | 'purple' | 'orange' | 'red',
): number {
  return rows.reduce((sum, row) => sum + Math.max(0, Math.floor(row[color] ?? 0)), 0);
}

/**
 * 按原版 treasure 语义结算本步奖励：复用 hero-systems.ts 的 analyzePremiumReward / applyQuestRewardGrant /
 * grantPremiumGeneralAward / grantWp10ArtifactInstance，不保留平行发奖逻辑。
 */
async function settleRowRewards(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: PremiumQuestRow,
  now: number,
): Promise<Reward[]> {
  const rewards: Reward[] = [];
  const amount = Math.max(0, Math.floor(row.award_amount ?? 0));
  const generalParam = row.award_param;
  const isGeneralSlot =
    (row.award_treasure === undefined || row.award_treasure === 0) &&
    generalParam !== undefined &&
    generalParam > 0;
  if (isGeneralSlot) {
    const heroName = generalNameForTemplate(tables, generalParam!);
    if (heroName && amount > 0) {
      const granted = await grantPremiumGeneralAward(
        repos,
        tables,
        playerId,
        { templateId: generalParam!, label: heroName, amount },
        now,
      );
      rewards.push(granted.reward);
      const friendship = Math.max(0, Math.floor(row.friendship ?? 0));
      if (friendship > 0) {
        const applied = await applyQuestRewardGrant(
          repos,
          tables,
          playerId,
          { kind: 'FRIENDSHIP', key: 'friendship', label: '友情点', amount: friendship },
          now,
        );
        rewards.push(applied.reward);
      }
      return rewards;
    }
  }

  const analysis = analyzePremiumReward(row);
  if (analysis.pending.length > 0) {
    throw appError(
      'INTERNAL_ERROR',
      `高级招募任务 #${row.id} 奖励尚未映射到发放通道：${analysis.pending.map((item) => item.reason).join('；')}`,
    );
  }
  for (const grant of analysis.grants) {
    const applied = await applyQuestRewardGrant(repos, tables, playerId, grant, now);
    rewards.push(applied.reward);
  }
  for (const artifact of analysis.artifacts) {
    const granted = await grantWp10ArtifactInstance(repos, tables, playerId, artifact.templateId, artifact.level, now);
    rewards.push({
      type: 'CURRENCY',
      currencyId: `wp10_artifact:${granted.templateId}`,
      currencyLabel: granted.name,
      amount: 1,
    });
  }
  for (const general of analysis.generals) {
    const granted = await grantPremiumGeneralAward(repos, tables, playerId, general, now);
    rewards.push(granted.reward);
  }
  return rewards;
}

/**
 * 扣除普通推进条件：复用 WP21 resolvePremiumRequirement / deductPremiumGrants / consumeTotalSoul。
 * - 254/缺省：只读校验 questId 100999 累计进度，绝不扣进度；
 * - 255：扣 premium_quest_points；
 * - 39/40 等将魂：按 WP21 语义扣 wp9.souls 总量；
 * - 4/10 等：按 resolveTreasureCost 走玩家/钱包/道具扣费；
 * - 元宝档为独立替代路径，普通推进不扣 gold_cost。
 */
async function deductAdvanceRequirement(
  repos: Repositories,
  playerId: string,
  player: Awaited<ReturnType<Repositories['players']['findByIdForUpdate']>>,
  row: PremiumQuestRow,
  now: number,
): Promise<void> {
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const requirement = resolvePremiumRequirement(row);
  const goldCost = Math.max(0, Math.floor(row.gold_cost ?? 0));
  const costGrants = requirement.grants.filter(
    (grant) =>
      !(
        grant.kind === 'GOLD' &&
        grant.key === 'gold' &&
        goldCost > 0 &&
        grant.amount === goldCost &&
        row.need_treasure !== 7
      ),
  );
  let points = 0;
  if (requirement.activitySource === 'points') {
    const target = Math.max(1, requirement.activityTarget ?? 1);
    points = await repos.wp7.currencies.get(playerId, PREMIUM_POINTS_KEY);
    if (points < target) {
      throw appError('INSUFFICIENT_RESOURCES', `活动积分不足（需要 ${target}，当前 ${points}）`);
    }
  } else if (requirement.activitySource === 'progress') {
    const target = Math.max(1, requirement.activityTarget ?? 1);
    const progress = (await repos.wp9.quests.findByPlayerQuest(playerId, PREMIUM_PROGRESS_QUEST_ID))?.progress ?? 0;
    if (progress < target) {
      throw appError('PREREQUISITE_NOT_MET', `活动累计进度不足（需要 ${target}，当前 ${progress}）`);
    }
  }
  if (requirement.soulCost) {
    const rows = await repos.wp9.souls.listByPlayer(playerId);
    const have = totalSouls(rows, requirement.soulCost.color);
    if (have < requirement.soulCost.amount) {
      throw appError('INSUFFICIENT_RESOURCES', `将魂不足（需要 ${requirement.soulCost.amount}，当前 ${have}）`);
    }
  }
  if (costGrants.length > 0) {
    await deductPremiumGrants(repos, playerId, player, costGrants, now, `premium-quest:${row.id}`);
  }
  if (requirement.activitySource === 'points' && requirement.activityTarget !== null) {
    const spent = await repos.wp7.currencies.trySpend(
      playerId,
      PREMIUM_POINTS_KEY,
      Math.max(1, requirement.activityTarget),
      now,
    );
    if (!spent) throw appError('INSUFFICIENT_RESOURCES', '活动积分不足');
  }
  if (requirement.soulCost) {
    await consumeTotalSoul(repos, playerId, requirement.soulCost.color, requirement.soulCost.amount, now);
  }
}

export async function getPremiumQuestState(ctx: Ctx, playerId: string): Promise<PremiumQuestStateResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed, ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    return buildResponse(tx, repos, seed, defs, ctx.tables, playerId, now);
  });
}

export async function advancePremiumQuest(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed, ctx.tables);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const state = await readLineState(tx, playerId, def.line);
    if (state.step >= def.steps.length) throw appError('PREREQUISITE_NOT_MET', '任务线已完成，无法继续推进');
    const row = def.steps[state.step]!;
    // R2-4：该原表行已由另一入口（WP21 /api/v1/general-quests claim）领取、wp9_claims 已占用同一
    // (premium_general_quest, row.id) 幂等键时：不重复扣费/发奖，也不让 6C 线永久卡步，仅推进本线步数。
    let rewards: Reward[] = [];
    if (!(await hasClaim(tx, playerId, CLAIM_KIND_GENERAL, String(row.id)))) {
      await reserveClaim(tx, playerId, CLAIM_KIND_GENERAL, String(row.id), now);
      await deductAdvanceRequirement(repos, playerId, player, row, now);
      rewards = await settleRowRewards(repos, ctx.tables, playerId, row, now);
    }
    state.step += 1;
    await writeLineState(tx, playerId, def.line, state, now);
    const responseState = await buildResponse(tx, repos, seed, defs, ctx.tables, playerId, now);
    return PremiumQuestActionResponseSchema.parse({
      line: def.line,
      step: state.step,
      completed: state.step >= def.steps.length,
      goldSpent: 0,
      rewards,
      state: responseState,
    });
  });
}

export async function payPremiumQuestWithGold(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed, ctx.tables);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const state = await readLineState(tx, playerId, def.line);
    if (state.step >= def.steps.length) throw appError('PREREQUISITE_NOT_MET', '任务线已完成，无需付费');
    const row = def.steps[state.step]!;
    // R2-4：已被 WP21 领取的行直接跳步：不校验元宝价格/余额、不扣元宝、不写消费账本、不发奖。
    let goldCost = 0;
    let rewards: Reward[] = [];
    if (!(await hasClaim(tx, playerId, CLAIM_KIND_GENERAL, String(row.id)))) {
      // 原表 gold_cost 缺省表示该步没有元宝档（不是 0 元宝免费）。
      if (row.gold_cost === undefined || row.gold_cost <= 0) {
        throw appError('PREREQUISITE_NOT_MET', '该步骤原表未配置元宝价格，不支持元宝领取');
      }
      goldCost = Math.floor(row.gold_cost);
      if (player.gold < goldCost) {
        throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`);
      }
      await reserveClaim(tx, playerId, CLAIM_KIND_GENERAL, String(row.id), now);
      await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
      await repos.p97Consume.recordGold(playerId, {
        amount: goldCost,
        productKind: 'premium_quest_gold',
        productRefId: String(row.id),
        idempotencyKey: `premium_quest_gold:${playerId}:${def.line}:${row.id}`,
        now,
      });
      rewards = await settleRowRewards(repos, ctx.tables, playerId, row, now);
      state.goldPaid += goldCost;
      state.goldQuestIds = [...state.goldQuestIds, row.id];
    }
    state.step += 1;
    await writeLineState(tx, playerId, def.line, state, now);
    const responseState = await buildResponse(tx, repos, seed, defs, ctx.tables, playerId, now);
    return PremiumQuestActionResponseSchema.parse({
      line: def.line,
      step: state.step,
      completed: state.step >= def.steps.length,
      goldSpent: goldCost,
      rewards,
      state: responseState,
    });
  });
}

export async function claimPremiumPurple(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed, ctx.tables);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const milestone = await buildMilestone(repos, tx, seed, ctx.tables, playerId);
    if (milestone.allClaimed) {
      throw appError('EVENT_ALREADY_CLAIMED', '紫将里程碑奖励已全部领取，不可重复领取');
    }
    const nextTier: PremiumPurpleGenRow | undefined = [...seed.premium_purple_gens]
      .sort((a, b) => a.num - b.num)
      .find((tier) => !milestone.tiers.find((item) => item.num === tier.num)?.claimed);
    if (!nextTier) throw appError('EVENT_ALREADY_CLAIMED', '紫将里程碑奖励已全部领取，不可重复领取');
    if (milestone.ownedEligibleGenerals <= milestone.claimedTiers) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `拥有紫品及以上武将 ${milestone.ownedEligibleGenerals} 名，领取第 ${nextTier.num} 档需多于已领 ${milestone.claimedTiers} 档`,
      );
    }
    await reserveClaim(tx, playerId, CLAIM_KIND_PURPLE, String(nextTier.num), now);
    const resolved = resolveTreasureReward(nextTier.type, nextTier.amount);
    if (!resolved.ok) {
      throw appError('INTERNAL_ERROR', `紫将里程碑第 ${nextTier.num} 档奖励类型尚未映射：${resolved.reason}`);
    }
    const applied = await applyQuestRewardGrant(repos, ctx.tables, playerId, resolved.grant, now);
    const rewards: Reward[] = [applied.reward];
    const lineState = await readLineState(tx, playerId, def.line);
    const responseState = await buildResponse(tx, repos, seed, defs, ctx.tables, playerId, now);
    return PremiumQuestActionResponseSchema.parse({
      line: def.line,
      step: Math.min(lineState.step, def.steps.length),
      completed: lineState.step >= def.steps.length,
      goldSpent: 0,
      rewards,
      state: responseState,
    });
  });
}
