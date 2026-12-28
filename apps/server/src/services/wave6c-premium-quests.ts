/**
 * Wave 6C · T6C-8 高级招募任务线（明月 / 赵云）。
 * 原表：premium_quests / premium_general_quests / premium_purple_gens。
 * 顺序推进、金币付费推进（同档不重复）、紫将奖励领取（写 claimed_at）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  resolveTreasureCost,
  resolveTreasureReward,
  type PremiumQuestActionResponse,
  type PremiumQuestLineConfig,
  type PremiumQuestLineId,
  type PremiumQuestLineState,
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
import { applyRewards } from './rewards.js';
import { grantWp10ArtifactInstance, grantWp10InstanceRewards } from './wp10-instance-grants.js';
import { Wave6cPremiumQuestsSeedSchema } from '@js/shared';

export const PREMIUM_QUESTS_SEED_FILE = 'wave6c-premium-quests.json';
const DAY_MS = 86_400_000;
const PREMIUM_POINTS_KEY = 'premium_quest_points';
const PREMIUM_PROGRESS_KEY = 'premium_quest_progress';
const HERO_AWARD_422 = { templateId: 3003, label: '孙尚香' } as const;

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
const str = (v: unknown): string => (v == null ? '' : String(v));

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

function resolveLineDefs(seed: Wave6cPremiumQuestsSeed): LineDef[] {
  return [...seed.quest_lines]
    .sort((a, b) => (a.line === b.line ? 0 : a.line === 'mingyue' ? -1 : 1))
    .map((config) => {
      const general = seed.premium_general_quests.find((g) => g.idgeneral_template === config.general_template);
      if (!general) throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: ${config.line} 缺少 premium_general_quests 行`);
      const start = general.quest_startid;
      // bugfix-review-loop P2-1：quest_maxstep 是「步数」而非 id 跨度；premium_quests 行 id 以 2 递增
      // （原表 2,4,...,18），故步范围 = [quest_startid, quest_startid + quest_maxstep * 2)，并与表内实际行取交集
      // （明月 6 步 2/4/6/8/10/12；赵云上限 10 步 8..26，原表仅到行 18，实际 8/10/12/14/16/18）。
      const end = start + general.quest_maxstep * 2;
      const steps = seed.premium_quests
        .filter((q) => q.id >= start && q.id < end)
        .sort((a, b) => a.id - b.id);
      if (steps.length === 0) throw new TableLoadError(`${PREMIUM_QUESTS_SEED_FILE}: ${config.line} 无任务步骤`);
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
  claimedAt: number;
}

async function readLineState(
  exec: DbExecutor,
  playerId: string,
  line: PremiumQuestLineId,
): Promise<QuestRowState> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT step, gold_paid, gold_claims_json, claimed_at FROM player_premium_quests
        WHERE player_id = ${playerId} AND quest_line = ${line}`,
  );
  const row = rows[0];
  if (!row) return { step: 0, goldPaid: 0, goldQuestIds: [], claimedAt: 0 };
  let ids: number[] = [];
  try {
    const parsed: unknown = JSON.parse(str(row.gold_claims_json) || '[]');
    if (Array.isArray(parsed)) ids = parsed.map((v) => Number(v)).filter((v) => Number.isFinite(v));
  } catch {
    ids = [];
  }
  return {
    step: num(row.step),
    goldPaid: num(row.gold_paid),
    goldQuestIds: ids,
    claimedAt: num(row.claimed_at),
  };
}

async function writeLineState(
  exec: DbExecutor,
  playerId: string,
  line: PremiumQuestLineId,
  state: QuestRowState,
  now: number,
): Promise<void> {
  const dateKey = String(Math.floor(now / DAY_MS));
  const rows = await selectRawRows(
    exec,
    sql`SELECT 1 AS ok FROM player_premium_quests WHERE player_id = ${playerId} AND quest_line = ${line}`,
  );
  const goldJson = JSON.stringify(state.goldQuestIds);
  if (rows.length === 0) {
    await runRawStatement(
      exec,
      sql`INSERT INTO player_premium_quests (player_id, quest_line, step, gold_paid, gold_claims_json, claimed_at, date_key, updated_at)
          VALUES (${playerId}, ${line}, ${state.step}, ${state.goldPaid}, ${goldJson}, ${state.claimedAt}, ${dateKey}, ${now})`,
    );
  } else {
    await runRawStatement(
      exec,
      sql`UPDATE player_premium_quests SET step = ${state.step}, gold_paid = ${state.goldPaid}, gold_claims_json = ${goldJson},
          claimed_at = ${state.claimedAt}, date_key = ${dateKey}, updated_at = ${now}
          WHERE player_id = ${playerId} AND quest_line = ${line}`,
    );
  }
}

function buildLineState(def: LineDef, state: QuestRowState): PremiumQuestLineState {
  const steps: PremiumQuestStep[] = def.steps.map((row, index) => ({
    index,
    questId: row.id,
    needTreasure: row.need_treasure ?? null,
    needAmount: Math.max(0, Math.floor(row.need_amount ?? 0)),
    awardTreasure: row.award_treasure ?? null,
    awardParam: row.award_param ?? null,
    awardAmount: Math.max(0, Math.floor(row.award_amount ?? 0)),
    descId: row.desc ?? null,
    friendship: Math.max(0, Math.floor(row.friendship ?? 0)),
    goldCost: Math.max(0, Math.floor(row.gold_cost ?? 0)),
    goldPaid: state.goldQuestIds.includes(row.id),
    done: index < state.step,
  }));
  const step = Math.min(state.step, steps.length);
  const completed = step >= steps.length;
  return {
    line: def.line,
    title: def.config.title,
    generalName: def.config.general_name,
    generalTemplateId: def.config.general_template,
    steps,
    currentStep: step,
    completed,
    purpleClaimed: state.claimedAt > 0,
    claimedAt: state.claimedAt,
    canClaim: completed && state.claimedAt <= 0,
  };
}

async function buildResponse(
  exec: DbExecutor,
  seed: Wave6cPremiumQuestsSeed,
  defs: readonly LineDef[],
  playerId: string,
  now: number,
): Promise<PremiumQuestStateResponse> {
  const lines: PremiumQuestLineState[] = [];
  for (const def of defs) {
    lines.push(buildLineState(def, await readLineState(exec, playerId, def.line)));
  }
  return { serverTime: now, lines, purpleGens: seed.premium_purple_gens };
}

function rewardFromGrant(
  treasureType: number,
  amount: number,
  param0: number | undefined,
  tables: LoadedTables,
): Reward | null {
  const resolved = resolveTreasureReward(treasureType, amount, param0);
  if (!resolved.ok) return null;
  const grant = resolved.grant;
  const qty = Math.max(1, Math.floor(grant.amount));
  switch (grant.kind) {
    case 'CURRENCY':
      return { type: 'CURRENCY', amount: qty, currencyId: grant.key, currencyLabel: grant.label };
    case 'COPPER':
      return { type: 'COPPER', amount: qty };
    case 'GOLD':
      return { type: 'GOLD', amount: qty };
    case 'SPIRIT':
      return { type: 'SPIRIT', amount: qty };
    case 'PLAYER_EXP':
      return { type: 'PLAYER_EXP', amount: qty };
    case 'ITEM':
      return tables.itemsById.has(grant.key) ? { type: 'ITEM', amount: qty, itemId: grant.key } : null;
    default:
      return null;
  }
}

async function grantHeroAward(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  templateId: number,
  label: string,
  amount: number,
  now: number,
): Promise<Reward[]> {
  const gid = `hero_gen_${templateId}`;
  if (!tables.heroesById.has(gid)) return [];
  const existing = await repos.heroes.findByPlayerAndTemplate(playerId, gid);
  if (existing) {
    await repos.p5.fragments.add(playerId, gid, amount, now);
    return [{ type: 'CURRENCY', currencyId: `hero_fragment:${gid}`, currencyLabel: `${label}碎片`, amount }];
  }
  await repos.heroes.createMany([
    {
      id: randomUUID(),
      playerId,
      templateId: gid,
      level: 1,
      star: 1,
      exp: 0,
      isMainHero: false,
      equipmentJson: '{}',
      amuletId: null,
      createdAt: now,
      updatedAt: now,
    },
  ]);
  const rewards: Reward[] = [
    { type: 'CURRENCY', currencyId: `hero:${gid}`, currencyLabel: label, amount: 1 },
  ];
  if (amount > 1) {
    await repos.p5.fragments.add(playerId, gid, amount - 1, now);
    rewards.push({ type: 'CURRENCY', currencyId: `hero_fragment:${gid}`, currencyLabel: `${label}碎片`, amount: amount - 1 });
  }
  return rewards;
}

async function grantRowRewards(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: PremiumQuestRow,
  now: number,
): Promise<Reward[]> {
  const rewards: Reward[] = [];
  const amount = Math.max(0, Math.floor(row.award_amount ?? 0));
  // 原版 _Treasure.make 空奖励哨兵
  if (row.award_treasure === 255) return rewards;
  if (row.award_treasure === 36 && row.award_param !== undefined && amount > 0) {
    for (let i = 0; i < amount; i += 1) {
      const granted = await grantWp10ArtifactInstance(repos, tables, playerId, row.award_param, 1, now);
      rewards.push({
        type: 'CURRENCY',
        currencyId: `wp10_artifact:${granted.templateId}`,
        currencyLabel: granted.name,
        amount: 1,
      });
    }
  } else if ((row.award_treasure === undefined || row.award_treasure === 0) && row.award_param === 422) {
    if (amount > 0) {
      rewards.push(
        ...(await grantHeroAward(repos, tables, playerId, HERO_AWARD_422.templateId, HERO_AWARD_422.label, amount, now)),
      );
    }
  } else if ((row.award_treasure === undefined || row.award_treasure === 0) && row.award_param === 468) {
    // 原版 468 仅用于“获得武将”弹窗展示，模板目录无 468，不产生资产（与既有 hero-systems 语义一致）
  } else if (row.award_treasure !== undefined && row.award_treasure !== 0 && amount > 0) {
    const reward = rewardFromGrant(row.award_treasure, amount, row.award_param, tables);
    if (reward) rewards.push(reward);
  }
  const applied = await applyRewards(repos, tables, playerId, rewards, now);
  const friendship = Math.max(0, Math.floor(row.friendship ?? 0));
  if (friendship > 0) {
    const player = await repos.players.findByIdForUpdate(playerId);
    if (player) await repos.players.update(playerId, { friendship: player.friendship + friendship, updatedAt: now });
  }
  const result: Reward[] = [...applied];
  if (friendship > 0) {
    result.push({ type: 'CURRENCY', currencyId: 'friendship', currencyLabel: '友情点', amount: friendship });
  }
  return result;
}

async function deductRequirement(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  row: PremiumQuestRow,
  now: number,
): Promise<void> {
  const needAmount = Math.max(0, Math.floor(row.need_amount ?? 0));
  const needTreasure = row.need_treasure;
  if (needTreasure === 255) {
    const target = Math.max(1, needAmount);
    const ok = await repos.wp7.currencies.trySpend(playerId, PREMIUM_POINTS_KEY, target, now);
    if (!ok) throw appError('INSUFFICIENT_RESOURCES', '高级招募积分不足');
    return;
  }
  if (needTreasure === 254 || needTreasure === undefined) {
    const target = Math.max(1, needAmount);
    const ok = await repos.wp7.currencies.trySpend(playerId, PREMIUM_PROGRESS_KEY, target, now);
    if (!ok) throw appError('INSUFFICIENT_RESOURCES', '高级招募活动进度不足');
    return;
  }
  if (needAmount <= 0) return;
  const resolved = resolveTreasureCost(needTreasure, needAmount);
  if (!resolved.ok) {
    throw appError('INTERNAL_ERROR', `高级招募任务 #${row.id} 费用类型 ${needTreasure} 尚未映射: ${resolved.reason}`);
  }
  const grant = resolved.grant;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  switch (grant.kind) {
    case 'COPPER': {
      if (player.copper < grant.amount) throw appError('INSUFFICIENT_RESOURCES', '铜钱不足');
      await repos.players.update(playerId, { copper: player.copper - grant.amount, updatedAt: now });
      return;
    }
    case 'GOLD': {
      if (player.gold < grant.amount) throw appError('INSUFFICIENT_RESOURCES', '元宝不足');
      await repos.players.update(playerId, { gold: player.gold - grant.amount, updatedAt: now });
      return;
    }
    case 'SPIRIT': {
      if (player.spirit < grant.amount) throw appError('INSUFFICIENT_RESOURCES', '将魂不足');
      await repos.players.update(playerId, { spirit: player.spirit - grant.amount, updatedAt: now });
      return;
    }
    case 'CURRENCY': {
      const ok = await repos.wp7.currencies.trySpend(playerId, grant.key, grant.amount, now);
      if (!ok) throw appError('INSUFFICIENT_RESOURCES', `活动钱包余额不足：${grant.label}`);
      return;
    }
    case 'ITEM': {
      if (!tables.itemsById.has(grant.key)) throw appError('INTERNAL_ERROR', `道具不存在：${grant.key}`);
      const itemRow = await repos.inventory.findByPlayerItem(playerId, grant.key);
      if (!itemRow || itemRow.quantity < grant.amount) {
        throw appError('INSUFFICIENT_RESOURCES', `道具不足：${grant.label}`);
      }
      await repos.p5.growth.updateInventoryQuantity(playerId, itemRow.id, itemRow.quantity - grant.amount, now);
      return;
    }
    default:
      throw appError('INTERNAL_ERROR', `高级招募任务 #${row.id} 费用类型尚未支持`);
  }
}

async function grantPurpleGens(
  repos: Repositories,
  tables: LoadedTables,
  seed: Wave6cPremiumQuestsSeed,
  playerId: string,
  now: number,
): Promise<Reward[]> {
  const rewards: Reward[] = [];
  for (const row of [...seed.premium_purple_gens].sort((a, b) => a.num - b.num)) {
    if (row.type === 60) {
      const granted = await grantWp10InstanceRewards(repos, tables, playerId, [{ kind: 'rune', amount: row.amount }], now);
      rewards.push({
        type: 'CURRENCY',
        currencyId: 'instance:rune',
        currencyLabel: '符石',
        amount: granted.length,
      });
      continue;
    }
    const reward = rewardFromGrant(row.type, row.amount, undefined, tables);
    if (reward) {
      const applied = await applyRewards(repos, tables, playerId, [reward], now);
      rewards.push(...applied);
    }
  }
  return rewards;
}

export async function getPremiumQuestState(ctx: Ctx, playerId: string): Promise<PremiumQuestStateResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => buildResponse(tx, seed, defs, playerId, now));
}

export async function advancePremiumQuest(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const state = await readLineState(tx, playerId, def.line);
    if (state.step >= def.steps.length) throw appError('PREREQUISITE_NOT_MET', '任务线已完成，无法继续推进');
    const row = def.steps[state.step]!;
    await deductRequirement(repos, ctx.tables, playerId, row, now);
    const rewards = await grantRowRewards(repos, ctx.tables, playerId, row, now);
    state.step += 1;
    await writeLineState(tx, playerId, def.line, state, now);
    const responseState = await buildResponse(tx, seed, defs, playerId, now);
    return {
      line: def.line,
      step: state.step,
      completed: state.step >= def.steps.length,
      goldSpent: 0,
      rewards,
      state: responseState,
    };
  });
}

export async function payPremiumQuestWithGold(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const state = await readLineState(tx, playerId, def.line);
    if (state.step >= def.steps.length) throw appError('PREREQUISITE_NOT_MET', '任务线已完成，无需付费');
    const row = def.steps[state.step]!;
    const goldCost = Math.max(0, Math.floor(row.gold_cost ?? 0));
    if (goldCost <= 0) throw appError('PREREQUISITE_NOT_MET', '该步骤不支持元宝支付');
    if (state.goldQuestIds.includes(row.id)) throw appError('EVENT_ALREADY_CLAIMED', '该步骤已使用元宝领取，不可重复支付');
    if (player.gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`);
    }
    await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
    await repos.p97Consume.recordGold(playerId, {
      amount: goldCost,
      productKind: 'premium_quest_gold',
      productRefId: String(row.id),
      idempotencyKey: `premium_quest_gold:${playerId}:${def.line}:${row.id}`,
      now,
    });
    const rewards = await grantRowRewards(repos, ctx.tables, playerId, row, now);
    state.step += 1;
    state.goldPaid += goldCost;
    state.goldQuestIds = [...state.goldQuestIds, row.id];
    await writeLineState(tx, playerId, def.line, state, now);
    const responseState = await buildResponse(tx, seed, defs, playerId, now);
    return {
      line: def.line,
      step: state.step,
      completed: state.step >= def.steps.length,
      goldSpent: goldCost,
      rewards,
      state: responseState,
    };
  });
}

export async function claimPremiumPurple(
  ctx: Ctx,
  playerId: string,
  line: string,
): Promise<PremiumQuestActionResponse> {
  const seed = await readSeed(ctx.tables);
  const defs = resolveLineDefs(seed);
  const def = requireLine(defs, line);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const state = await readLineState(tx, playerId, def.line);
    if (state.step < def.steps.length) throw appError('PREREQUISITE_NOT_MET', '任务线尚未完成，无法领取紫将奖励');
    if (state.claimedAt > 0) throw appError('EVENT_ALREADY_CLAIMED', '紫将奖励已领取，不可重复领取');
    const rewards = await grantPurpleGens(repos, ctx.tables, seed, playerId, now);
    state.claimedAt = now;
    await writeLineState(tx, playerId, def.line, state, now);
    const responseState = await buildResponse(tx, seed, defs, playerId, now);
    return {
      line: def.line,
      step: state.step,
      completed: true,
      goldSpent: 0,
      rewards,
      state: responseState,
    };
  });
}
