/**
 * PARITY-F01 名将试炼（TrialUI · campaign type=3）服务端权威逻辑。
 *
 * 真源证据：
 * - 5 槽解锁：TrialUI.cs:135-168（slot i 仅 i === cur_level - 1 可挑战，i < cur_level - 1 显示已通关 ui_tonguan，i > cur_level - 1 遮罩）。
 * - 体力与连续攻击：texts 454/428「每次攻击敌人消耗1点体力」「战斗后兵力保留不会回复，可连续攻击将其击败」。
 * - 敌方等级：TrialCampaign.cs:58 trial_rank + cur_level * 2 - 2。
 * - 宝箱：TrialUI.cs:447-494 treasure_type exp→8 / stone→30 / enchantpick→37 / money→4 / gold(fruit)→7，chest_got++；
 *   chest_got == 5 时按 MainUI.CalcServerOpenRefreshDays（05:00 日切）记录开服嘉奖。
 * - 快速通关：TrialUI.cs:562-576 VIP<5 扣 40 金币（金币=GOLD，treasure_type=7）；扣玩家大体力 character_.stamina -= sc.stamina；
 *   chest_got++、cur_level++、trialinfo.stamina = 4、finish = 3（全灭标记）。
 *
 * 拍板项（derived/inferred，待产品/抓包确认）：
 * - 公式变量 l 取当前试炼层 level（1..5）；试炼体力初值 4（TrialUI.cs:575）；cur_level 初值 1（TrialUI.cs:135-140 反推）；
 * - 日切 05:00 UTC+8；trial_rank 初值 0；server_open_trial_awards day 采用 CalcServerOpenRefreshDays 值直接匹配
 *   （day=0 行作为第 0 天兜底兼容保留在 seed，服务端按 CalcServerOpenRefreshDays 1 起算）；
 * - 宝箱三选一按 enchant/money/fruit 权重，金额在 [min,max] 闭区间均匀随机（// TODO confirm）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  evalTrialFormula,
  resolveServerOpenTrialExp,
  resolveTrialBonus,
  resolveTrialClearExp,
  resolveTrialEnemyUnitHp,
  resolveTreasureReward,
  rewardGrantToReward,
  simulateBattle,
  trialServerOpenRefreshDay,
  validateTrialSeed,
  TRIAL_BOSS_RANK_PROMOTION,
  TRIAL_RAPID_GOLD_COST,
  TRIAL_RAPID_VIP_FREE_LEVEL,
  TRIAL_CHEST_COUNT,
  TRIAL_MAX_LEVEL,
  TRIAL_STAMINA_MAX,
  type Reward,
  type TrialBattleResponse,
  type TrialBossBattleResponse,
  type TrialCampaignResponse,
  type TrialChestResponse,
  type TrialRapidResponse,
  type TrialSeed,
  type TrialServerOpenClaimResponse,
  type TrialSlotView,
  type TrialStateResponse,
  TRIAL_RAPID_VIP_MIN_LEVEL,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { ensureTrialSchema } from '../db/trial.schema.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState } from './player-state.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import type { BattleUnitSnapshot } from '@js/shared';
import { recordPlayerConsumeInTx } from './p97-consume-ledger.js';
import { applyRewards } from './rewards.js';

export interface TrialServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
  serverOpenTime?: number | null;
}

const seedCache = new Map<string, Promise<TrialSeed>>();

export function loadTrialSeed(tables: LoadedTables): Promise<TrialSeed> {
  const dir = tables.dir || path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR);
  let cached = seedCache.get(dir);
  if (!cached) {
    cached = (async () => {
      const raw = await readFile(path.join(dir, 'trial.json'), 'utf8');
      const seed = validateTrialSeed(JSON.parse(raw), { heroesById: tables.heroesById });
      // ref: TrialCampaign.cs:45-47 客户端把收到的三支部队依次编号为 1/2/3；
      // 种子中的 idtroop 是原表被选中的三个行号，HTTP 契约与持久化统一使用原版本地编号。
      for (const stage of seed.stages) {
        stage.troops.forEach((troop, index) => {
          troop.idtroop = index + 1;
        });
      }
      return seed;
    })().catch((err) => {
      seedCache.delete(dir);
      throw err;
    });
    seedCache.set(dir, cached);
  }
  return cached;
}

/** 05:00 (UTC+8) 日切键：now 毫秒向下对齐最近 05:00 (+8) 后输出 YYYY-MM-DD。 */
export function trialDayKey(now: number): string {
  const shifted = new Date(now - 21 * 3_600_000);
  return shifted.toISOString().slice(0, 10);
}

/** 原版 4×4 站位 location(0..15) 映射到本工程 3×3 九宫格 slot(0..8)（同 orange-fairy 映射）。 */
function locationToSlot(location: number): number {
  const row = Math.floor(location / 4);
  const col = location % 4;
  if (row < 3) return row * 3 + Math.min(2, col);
  return location % 9;
}

interface ProfileRow {
  curLevel: number;
  trialRank: number;
  chestGot: number;
  stamina: number;
  bossId: number;
  bossKilled: number;
  bossCd: number;
  bossLoseTimes: number;
  refreshDateKey: string;
  serverOpenAwardDays: number[];
}

const DEFAULT_PROFILE: ProfileRow = {
  curLevel: 1,
  trialRank: 0,
  chestGot: 0,
  stamina: TRIAL_STAMINA_MAX,
  bossId: 0,
  bossKilled: 0,
  bossCd: 0,
  bossLoseTimes: 0,
  refreshDateKey: '',
  serverOpenAwardDays: [],
};

async function queryRawRows(exec: DbExecutor, query: ReturnType<typeof import('drizzle-orm').sql.raw>): Promise<Array<Record<string, unknown>>> {
  const c = exec as unknown as { all?: (q: unknown) => Promise<unknown>; execute?: (q: unknown) => Promise<unknown> };
  if (typeof c.all === 'function') {
    const r = await c.all(query);
    return Array.isArray(r) ? (r as Array<Record<string, unknown>>) : [];
  }
  if (typeof c.execute === 'function') {
    const r = (await c.execute(query)) as { rows?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>;
    if (Array.isArray(r)) return r;
    return Array.isArray(r?.rows) ? r.rows : [];
  }
  return [];
}

async function runRaw(exec: DbExecutor, query: ReturnType<typeof import('drizzle-orm').sql.raw>): Promise<void> {
  const c = exec as unknown as { run?: (q: unknown) => Promise<unknown>; execute?: (q: unknown) => Promise<unknown> };
  if (typeof c.run === 'function') await c.run(query);
  else if (typeof c.execute === 'function') await c.execute(query);
}

import { sql, type SQL } from 'drizzle-orm';

async function qRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  return queryRawRows(exec, query as unknown as ReturnType<typeof sql.raw>);
}

async function rw(exec: DbExecutor, query: SQL): Promise<void> {
  return runRaw(exec, query as unknown as ReturnType<typeof sql.raw>);
}

async function readTrialRequest<T>(
  exec: DbExecutor,
  playerId: string,
  scope: string,
  requestId?: string,
): Promise<T | null> {
  if (!requestId) return null;
  const rows = await qRows(
    exec,
    sql`SELECT response_json FROM p9_trial_requests WHERE player_id = ${playerId} AND request_id = ${`${scope}:${requestId}`}`,
  );
  if (!rows[0]) return null;
  return JSON.parse(String(rows[0].response_json)) as T;
}

async function saveTrialRequest(
  exec: DbExecutor,
  playerId: string,
  scope: string,
  requestId: string | undefined,
  response: unknown,
  now: number,
): Promise<void> {
  if (!requestId) return;
  await rw(
    exec,
    sql`INSERT INTO p9_trial_requests (player_id, request_id, response_json, created_at) VALUES (${playerId}, ${`${scope}:${requestId}`}, ${JSON.stringify(response)}, ${now}) ON CONFLICT (player_id, request_id) DO NOTHING`,
  );
}

function mapProfile(r: Record<string, unknown>): ProfileRow {
  let days: number[] = [];
  try {
    const parsed = JSON.parse(String(r.server_open_award_days_json ?? '[]'));
    if (Array.isArray(parsed)) days = parsed.map(Number).filter(Number.isFinite);
  } catch {
    days = [];
  }
  return {
    curLevel: Number(r.cur_level ?? 1),
    trialRank: Number(r.trial_rank ?? 0),
    chestGot: Number(r.chest_got ?? 0),
    stamina: Number(r.stamina ?? TRIAL_STAMINA_MAX),
    bossId: Number(r.boss_id ?? 0),
    bossKilled: Number(r.boss_killed ?? 0),
    bossCd: Number(r.boss_cd ?? 0),
    bossLoseTimes: Number(r.boss_lose_times ?? 0),
    refreshDateKey: String(r.refresh_date_key ?? ''),
    serverOpenAwardDays: days,
  };
}

/** 05:00 日切只读投影：返回当前应有档案/当日态但不落库（GET 只读路径使用）。 */
async function readDailyProfile(exec: DbExecutor, playerId: string, now: number): Promise<ProfileRow> {
  const dateKey = trialDayKey(now);
  const rows = await qRows(exec, sql`SELECT * FROM p9_trial_profiles WHERE player_id = ${playerId}`);
  if (!rows[0]) {
    return { ...DEFAULT_PROFILE, refreshDateKey: dateKey, serverOpenAwardDays: [] };
  }
  const existing = mapProfile(rows[0]);
  if (existing.refreshDateKey === dateKey) return existing;
  return {
    ...existing,
    curLevel: 1,
    chestGot: 0,
    stamina: TRIAL_STAMINA_MAX,
    bossKilled: 0,
    bossCd: 0,
    bossLoseTimes: 0,
    refreshDateKey: dateKey,
  };
}

/** 05:00 日切：按 date_key 重置当日试炼状态（stamina/cur_level/chest_got/boss 状态），保留 trial_rank 与已领开服嘉奖。 */
async function loadDailyProfile(exec: DbExecutor, playerId: string, now: number): Promise<ProfileRow> {
  const dateKey = trialDayKey(now);
  const rows = await qRows(exec, sql`SELECT * FROM p9_trial_profiles WHERE player_id = ${playerId}`);
  if (!rows[0]) {
    await rw(exec, sql`INSERT INTO p9_trial_profiles (player_id, cur_level, trial_rank, chest_got, stamina, boss_id, boss_killed, boss_cd, boss_lose_times, refresh_date_key, server_open_award_days_json, updated_at) VALUES (${playerId}, 1, 0, 0, ${TRIAL_STAMINA_MAX}, 0, 0, 0, 0, ${dateKey}, '[]', ${now})`);
    return { ...DEFAULT_PROFILE, refreshDateKey: dateKey, serverOpenAwardDays: [] };
  }
  const existing = mapProfile(rows[0]);
  if (existing.refreshDateKey === dateKey) return existing;
  const reset: ProfileRow = {
    ...existing,
    curLevel: 1,
    chestGot: 0,
    stamina: TRIAL_STAMINA_MAX,
    bossKilled: 0,
    bossCd: 0,
    bossLoseTimes: 0,
    refreshDateKey: dateKey,
  };
  await rw(
    exec,
    sql`UPDATE p9_trial_profiles SET cur_level = 1, chest_got = 0, stamina = ${TRIAL_STAMINA_MAX}, boss_killed = 0, boss_cd = 0, boss_lose_times = 0, refresh_date_key = ${dateKey}, updated_at = ${now} WHERE player_id = ${playerId}`,
  );
  await rw(exec, sql`DELETE FROM p9_trial_enemy_state WHERE player_id = ${playerId} AND date_key <> ${dateKey}`);
  return reset;
}

async function saveProfile(exec: DbExecutor, playerId: string, p: ProfileRow, now: number): Promise<void> {
  await rw(
    exec,
    sql`UPDATE p9_trial_profiles SET cur_level = ${p.curLevel}, trial_rank = ${p.trialRank}, chest_got = ${p.chestGot}, stamina = ${p.stamina}, boss_id = ${p.bossId}, boss_killed = ${p.bossKilled}, boss_cd = ${p.bossCd}, boss_lose_times = ${p.bossLoseTimes}, refresh_date_key = ${p.refreshDateKey}, server_open_award_days_json = ${JSON.stringify(p.serverOpenAwardDays)}, updated_at = ${now} WHERE player_id = ${playerId}`,
  );
}

function findCategory(seed: TrialSeed, campaignId: number, categoryId: number) {
  const cat = seed.categories.find((c) => c.campaignId === campaignId && c.categoryId === categoryId);
  if (!cat) throw appError('NOT_FOUND', '试炼名将分类不存在', { campaignId, categoryId });
  const stage = seed.stages.find((s) => s.campaignId === campaignId && s.categoryId === categoryId);
  if (!stage) throw appError('NOT_FOUND', '试炼关卡配置缺失', { campaignId, categoryId });
  return { cat, stage };
}

function dailySlotCategories(seed: TrialSeed, playerId: string, dateKey: string): Array<{ campaignId: number; categoryId: number }> {
  // 原版 5 个槽来自服务端下发的 idcampaign[5]/idcategory[5]；这里用确定性哈希按日挑选 5 个不同分类（inferred）。
  let hash = 0;
  for (const ch of `${playerId}:${dateKey}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const used = new Set<string>();
  const result: Array<{ campaignId: number; categoryId: number }> = [];
  let cursor = hash % Math.max(1, seed.categories.length);
  while (result.length < 5 && result.length < seed.categories.length) {
    const cat = seed.categories[cursor % seed.categories.length]!;
    const key = `${cat.campaignId}:${cat.categoryId}`;
    if (!used.has(key)) {
      used.add(key);
      result.push({ campaignId: cat.campaignId, categoryId: cat.categoryId });
    }
    cursor += 7;
  }
  return result;
}

function computeDailySlots(p: ProfileRow, cats: Array<{ campaignId: number; categoryId: number }>, seed?: TrialSeed): TrialSlotView[] {
  const out: TrialSlotView[] = [];
  for (let i = 0; i < 5; i++) {
    const c = cats[i] ?? { campaignId: 123, categoryId: 0 };
    const meta = seed?.categories.find((x) => x.campaignId === c.campaignId && x.categoryId === c.categoryId);
    out.push({
      campaignId: c.campaignId,
      categoryId: c.categoryId,
      idcampaign: c.campaignId,
      idcategory: c.categoryId,
      name: meta?.name ?? '',
      icon: String(c.campaignId),
      exp: Math.floor(evalTrialFormula(seed?.bonusLevels[i]?.exp ?? '4*l*5*l', i + 1)),
      unlocked: i === p.curLevel - 1, // TrialUI.cs:140 i == cur_level - 1 可挑战
      cleared: i < p.curLevel - 1,
    });
  }
  return out;
}

function slotIndexFor(cats: Array<{ campaignId: number; categoryId: number }>, campaignId: number, categoryId: number): number {
  return cats.findIndex((c) => c.campaignId === campaignId && c.categoryId === categoryId);
}

async function readEnemyRow(exec: DbExecutor, playerId: string, campaignId: number, categoryId: number, idtroop: number, dateKey: string) {
  const rows = await qRows(
    exec,
    sql`SELECT soldiers_json, finished FROM p9_trial_enemy_state WHERE player_id = ${playerId} AND campaign_id = ${campaignId} AND category_id = ${categoryId} AND idtroop = ${idtroop} AND date_key = ${dateKey}`,
  );
  if (!rows[0]) return null;
  let map: Record<string, number> = {};
  try {
    const parsed = JSON.parse(String(rows[0].soldiers_json ?? '{}'));
    if (parsed && typeof parsed === 'object') map = parsed as Record<string, number>;
  } catch {
    map = {};
  }
  return { soldiers: map, finished: Number(rows[0].finished ?? 0) === 1 };
}

async function upsertEnemyRow(
  exec: DbExecutor,
  playerId: string,
  campaignId: number,
  categoryId: number,
  idtroop: number,
  dateKey: string,
  soldiers: Record<string, number>,
  finished: boolean,
  now: number,
): Promise<void> {
  await rw(
    exec,
    sql`INSERT INTO p9_trial_enemy_state (player_id, campaign_id, category_id, idtroop, date_key, soldiers_json, finished, updated_at) VALUES (${playerId}, ${campaignId}, ${categoryId}, ${idtroop}, ${dateKey}, ${JSON.stringify(soldiers)}, ${finished ? 1 : 0}, ${now}) ON CONFLICT (player_id, campaign_id, category_id, idtroop) DO UPDATE SET date_key = excluded.date_key, soldiers_json = excluded.soldiers_json, finished = excluded.finished, updated_at = excluded.updated_at`,
  );
}

function bonusPreviewFor(row: TrialSeed['bonusLevels'][number]): TrialStateResponse['bonus'] {
  return {
    level: row.level,
    exp: Math.floor(evalTrialFormula(row.exp, row.level)),
    enchantpick: `${row.enchant_amount}~${row.enchant_amount_max}`,
    money: `${row.money_amount}~${row.money_amount_max}`,
    gold: `${row.fruit_amount}~${row.fruit_amount_max}`,
    stone: `${row.stone_amount}~${row.stone_amount_max}`,
  };
}

export async function getTrialState(deps: TrialServiceDeps, playerId: string, now: number): Promise<TrialStateResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  // GET 只读投影：不开启写事务、不锁玩家行、不写档案/体力/事件；玩家状态由独立写接口结算。
  const exec = deps.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const p = await readDailyProfile(exec, playerId, now);
  const cats = dailySlotCategories(seed, playerId, p.refreshDateKey);
  const openDay = trialServerOpenRefreshDay(deps.serverOpenTime && deps.serverOpenTime > 0 ? deps.serverOpenTime : now, now);
  const exp = resolveServerOpenTrialExp(seed.serverOpenAwards, openDay);
  const claimRows = await qRows(
    exec,
    sql`SELECT 1 AS claimed FROM p9_trial_server_open_claims WHERE player_id = ${playerId} AND day = ${openDay}`,
  );
  const bonusLevel = Math.min(TRIAL_CHEST_COUNT, p.curLevel);
  const bossId = p.bossId || 125; // ref: campaigns 125 晋级挑战 (task list §4.1 campaigns[2])
  const qualified = p.serverOpenAwardDays.includes(openDay);
  const claimed = Boolean(claimRows[0]);
  return {
    curLevel: p.curLevel,
    trialRank: p.trialRank,
    stamina: p.stamina,
    staminaMax: TRIAL_STAMINA_MAX, // ref: TrialUI.cs:575
    chestGot: p.chestGot,
    boss: { id: bossId, killed: p.bossKilled > 0, cd: Math.max(0, p.bossCd - Math.floor(now / 1000)), loseTimes: p.bossLoseTimes },
    slots: computeDailySlots(p, cats, seed),
    bonus: bonusPreviewFor(seed.bonusLevels[bonusLevel - 1]!),
    serverOpen:
      exp !== null
        ? {
            day: openDay,
            exp,
            claimable: qualified && !claimed,
            qualified,
            claimed,
          }
        : null,
  };
}

export async function getTrialCampaign(deps: TrialServiceDeps, playerId: string, campaignId: number, categoryId: number, now: number): Promise<TrialCampaignResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  const { cat, stage } = findCategory(seed, campaignId, categoryId);
  const exec = deps.db.db;
  const p = await readDailyProfile(exec, playerId, now);
  const cats = dailySlotCategories(seed, playerId, p.refreshDateKey);
  const slotIdx = slotIndexFor(cats, campaignId, categoryId);
  if (slotIdx < 0) throw appError('NOT_FOUND', '该分类不在今日 5 个试炼槽位中');
  // TrialUI.cs:135-167：仅当前槽 i === cur_level - 1 可挑战；已通关槽也可查看。
  if (slotIdx > p.curLevel - 1) {
    throw appError('PREREQUISITE_NOT_MET', '请先完成当前试炼层再挑战后续关卡', { slotIndex: slotIdx, curLevel: p.curLevel });
  }
  return buildCampaignView(exec, playerId, seed, campaignId, categoryId, cat.name, stage, now);
}

async function buildCampaignView(
  exec: DbExecutor,
  playerId: string,
  seed: TrialSeed,
  campaignId: number,
  categoryId: number,
  name: string,
  stage: TrialSeed['stages'][number],
  now: number,
): Promise<TrialCampaignResponse> {
  const dateKey = trialDayKey(now);
  let allFinished = true;
  const troops: TrialCampaignResponse['troops'] = [];
  for (const t of stage.troops) {
    const saved = await readEnemyRow(exec, playerId, campaignId, categoryId, t.idtroop, dateKey);
    const finished = saved?.finished ?? false;
    if (!finished) allFinished = false;
    troops.push({
      idtroop: t.idtroop,
      name: t.name,
      difficulty: t.difficulty,
      ratio: t.ratio,
      finished,
      armys: t.armys.map((a) => ({
        location: a.location,
        captain: a.captain,
        armyName: a.armyName,
        heroId: a.heroId,
        currentSoldiers: finished ? 0 : (saved?.soldiers[String(a.location)] ?? a.soldiers ?? 100),
      })),
    });
  }
  return { campaignId, categoryId, name, finish: allFinished, troops };
}

export async function trialBattle(
  deps: TrialServiceDeps,
  playerId: string,
  input: { campaignId: number; categoryId: number; idtroop: number },
  seedVal: number,
  now: number,
  requestId?: string,
): Promise<TrialBattleResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readTrialRequest<TrialBattleResponse>(tx, playerId, 'battle', requestId);
    if (cached) return cached;
    const p = await loadDailyProfile(tx, playerId, now);
    const cats = dailySlotCategories(seed, playerId, p.refreshDateKey);
    const slotIdx = slotIndexFor(cats, input.campaignId, input.categoryId);
    if (slotIdx !== p.curLevel - 1) {
      throw appError('PREREQUISITE_NOT_MET', '该关卡尚未解锁', { slotIndex: slotIdx, curLevel: p.curLevel });
    }
    if (p.stamina < 1) throw appError('CONFLICT', '试炼体力不足，请稍后再试或快速通关');
    if (player.stamina < 1) throw appError('STAMINA_INSUFFICIENT', '体力不足，请先补充体力');

    // 扣 1 点试炼体力（texts 454「每次攻击敌人消耗1点体力」）
    p.stamina -= 1;
    // 敌方等级 TrialCampaign.cs:58 trial_rank + cur_level * 2 - 2；再叠加分类序号偏移以体现层内梯度
    const level = Math.max(1, p.trialRank + p.curLevel * 2 - 2);
    const outcome = await runBattleForStage(tx, repos, deps, playerId, input, level, seedVal, now);
    // ref: TrialLevelUI.cs:329 原版每次试炼战斗结算后扣减玩家大体力 1 点
    await repos.players.update(playerId, { stamina: player.stamina - 1, updatedAt: now });
    const expReward = outcome.won ? resolveTrialClearExp(Math.min(TRIAL_CHEST_COUNT, p.curLevel)) : 0;
    if (outcome.won) {
      await applyRewards(repos, deps.tables, playerId, [{ type: 'PLAYER_EXP', amount: expReward }], now);
    }
    // 记录 activityId 14（名将试炼）事件；uiButtonId 44 = ui_buttons#44 training 主界面练功
    await recordTrialActivity(repos, deps.tables, playerId, now);

    if (outcome.view.finish && p.curLevel < TRIAL_MAX_LEVEL) {
      p.curLevel += 1;
      // 单层 3 支敌军全清进入下一层时补满试炼体力（同 trialRapid 的 trialinfo.stamina=4），否则纯手动推图第 2 层即体力耗尽死锁。
      p.stamina = TRIAL_STAMINA_MAX;
    }
    await saveProfile(tx, playerId, p, now);

    const response: TrialBattleResponse = {
      result: 0,
      idtroop: input.idtroop,
      iswin: outcome.won,
      report: outcome.report,
      exp: expReward,
      killall: outcome.killall,
      cooldown: 0,
      soldiers: outcome.soldiersLeft,
      stamina: p.stamina,
    };
    await saveTrialRequest(tx, playerId, 'battle', requestId, response, now);
    return response;
  });
}

async function recordTrialActivity(repos: Repositories, tables: LoadedTables, playerId: string, now: number): Promise<void> {
  const { recordQuestEvent } = await import('./quests.js');
  await recordQuestEvent(repos, tables, playerId, { activityId: 14, uiButtonId: 44, now });
}

async function runBattleForStage(
  exec: DbExecutor,
  repos: Repositories,
  deps: TrialServiceDeps,
  playerId: string,
  input: { campaignId: number; categoryId: number; idtroop: number },
  level: number,
  seedVal: number,
  now: number,
) {
  const seed = await loadTrialSeed(deps.tables);
  const { cat, stage } = findCategory(seed, input.campaignId, input.categoryId);
  const dateKey = trialDayKey(now);
  const troopIndex = stage.troops.findIndex((t) => t.idtroop === input.idtroop);
  if (troopIndex < 0) throw appError('NOT_FOUND', '试炼目标部队不存在', input);
  // ref: TrialLevelUI.cs:231 只能挑战 idtroop == finish + 1 的下一支部队；TrialCampaign.cs 按 1..3 顺序编号。
  for (const previousTroop of stage.troops.slice(0, troopIndex)) {
    const previous = await readEnemyRow(exec, playerId, input.campaignId, input.categoryId, previousTroop.idtroop, dateKey);
    if (!previous?.finished) {
      throw appError('PREREQUISITE_NOT_MET', '请按原版顺序依次挑战试炼部队', {
        expectedTroop: stage.troops[troopIndex - 1]?.idtroop,
      });
    }
  }
  const troop = stage.troops[troopIndex]!;
  const saved = await readEnemyRow(exec, playerId, input.campaignId, input.categoryId, input.idtroop, dateKey);
  if (saved?.finished) throw appError('CONFLICT', '该部队已被击败');
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, { fairyId: player.fairyId ?? null });
  if (battleContext.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再发起挑战');

  const enemiesSpec: Array<{ heroId: string; level: number; slot: number; star: number; location: number; full: number; prev: number }> = [];
  const usedSlots = new Set<number>();
  for (const a of troop.armys) {
    let slot = locationToSlot(a.location);
    while (usedSlots.has(slot)) slot = (slot + 1) % 9;
    usedSlots.add(slot);
    const full = a.soldiers ?? 200;
    const prev = saved?.soldiers[String(a.location)] ?? full;
    if (prev <= 0) continue;
    enemiesSpec.push({ heroId: a.heroId, level, slot, star: 1, location: a.location, full, prev });
  }
  const aliveUnits: BattleUnitSnapshot[] = buildEnemyUnits(
    enemiesSpec.map(({ heroId, level: lv, slot, star }) => ({ heroId, level: lv, slot, star })),
    deps.tables,
  );
  const soldierScaleById = new Map<string, { location: number; full: number; prev: number }>();
  for (let i = 0; i < enemiesSpec.length; i++) {
    const spec = enemiesSpec[i]!;
    const u = aliveUnits[i]!;
    // 满编兵力对应基准血量上限；残兵按 remaining/full 折算进场血量，不能反向放大 maxHp。
    const scaled = resolveTrialEnemyUnitHp(u.maxHp, spec.full, spec.prev);
    u.maxHp = scaled.maxHp;
    u.initialHp = scaled.hp;
    soldierScaleById.set(u.id, { location: spec.location, full: spec.full, prev: spec.prev });
  }
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed: seedVal,
    maxRounds: 20,
    units: [...battleContext.units, ...aliveUnits],
    ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  const finalById = new Map(battleReport.finalUnits.map((u) => [u.id, u]));
  const nextSoldiers: Record<string, number> = { ...(saved?.soldiers ?? {}) };
  for (const e of enemiesSpec) nextSoldiers[String(e.location)] = e.prev;
  const soldiersLeft: Array<{ location: number; currentSoldiers: number }> = [];
  for (const a of troop.armys) {
    const info = [...soldierScaleById.values()].find((x) => x.location === a.location);
    if (!info) {
      soldiersLeft.push({ location: a.location, currentSoldiers: 0 });
      continue;
    }
    const u = aliveUnits.find((x) => x.slot === enemiesSpec.find((e) => e.location === a.location)!.slot);
    const fu = u ? finalById.get(u.id) : undefined;
    if (won || (fu && !fu.alive)) {
      nextSoldiers[String(a.location)] = 0;
    } else if (fu && u && u.maxHp > 0) {
      // 战败敌方兵力保留不回复：按剩余血量占满编血量比例折算剩余兵力
      const remaining = Math.round(info.full * (fu.hp / u.maxHp));
      nextSoldiers[String(a.location)] = Math.max(1, Math.min(info.prev, remaining));
    }
    soldiersLeft.push({ location: a.location, currentSoldiers: nextSoldiers[String(a.location)] ?? 0 });
  }
  const killall = soldiersLeft.every((s) => s.currentSoldiers <= 0);
  await upsertEnemyRow(exec, playerId, input.campaignId, input.categoryId, input.idtroop, dateKey, nextSoldiers, killall, now);
  const view = await buildCampaignView(exec, playerId, seed, input.campaignId, input.categoryId, cat.name, stage, now);
  return { view, won, report: battleReport, killall, soldiersLeft };
}

function bonusToRewards(b: { exp: number; money: number; stone: number; enchantpick: number; gold: number }): Reward[] {
  const rewards: Reward[] = [];
  // ref: treasure_types 8=经验(PLAYER_EXP), 30=铭石(CURRENCY stone), 37=银采石镐(CURRENCY enchant_pick), 4=钱币(COPPER), 7=金币(GOLD)
  for (const [type, amount] of [[8, b.exp], [30, b.stone], [37, b.enchantpick], [4, b.money], [7, b.gold]] as const) {
    if (amount <= 0) continue;
    const r = resolveTreasureReward(type, amount, 0);
    if (!r.ok) continue;
    rewards.push(rewardGrantToReward(r.grant));
  }
  return rewards;
}

function makeSeededRng(seedVal: number): () => number {
  let s = (seedVal >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

async function recordServerOpenAwardIfReady(tx: DbExecutor, seed: TrialSeed, playerId: string, p: ProfileRow, deps: TrialServiceDeps, now: number): Promise<void> {
  if (p.chestGot !== TRIAL_CHEST_COUNT) return;
  const openDay = trialServerOpenRefreshDay(deps.serverOpenTime && deps.serverOpenTime > 0 ? deps.serverOpenTime : now, now);
  if (p.serverOpenAwardDays.includes(openDay)) return;
  const exp = resolveServerOpenTrialExp(seed.serverOpenAwards, openDay);
  if (exp === null) return;
  // ref: TrialUI.cs:494-502 第 5 箱仅记录 trialawards[day]={finished:1,day} 资格，不发经验；实际领取走独立领取接口。
  p.serverOpenAwardDays.push(openDay);
}

export async function claimTrialChest(
  deps: TrialServiceDeps,
  playerId: string,
  seedVal: number,
  now: number,
  requestId?: string,
): Promise<TrialChestResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readTrialRequest<TrialChestResponse>(tx, playerId, 'chest', requestId);
    if (cached) return cached;
    const p = await loadDailyProfile(tx, playerId, now);
    if (p.chestGot >= TRIAL_CHEST_COUNT) throw appError('CONFLICT', '今日 5 档经验宝箱已全部领取');
    // ref: TrialUI.cs:396 仅在 chest_got < cur_level - 1 时可领取当前层宝箱。
    if (p.chestGot >= p.curLevel - 1) {
      throw appError('PREREQUISITE_NOT_MET', '请先完成当前试炼层再领取宝箱', { curLevel: p.curLevel, chestGot: p.chestGot });
    }
    const bonusLevel = Math.min(TRIAL_CHEST_COUNT, p.chestGot + 1);
    const row = seed.bonusLevels[bonusLevel - 1]!;
    // ref: trial_battle_bonuss 第 chest_got+1 行；l = 当前试炼层/宝箱档位（拍板默认 l = row.level）
    const b = resolveTrialBonus(row, makeSeededRng(seedVal), row.level);
    const rewards = bonusToRewards(b);
    const granted = await applyRewards(repos, deps.tables, playerId, rewards, now);
    p.chestGot += 1;
    await recordServerOpenAwardIfReady(tx, seed, playerId, p, deps, now);
    await saveProfile(tx, playerId, p, now);
    const response: TrialChestResponse = {
      exp: b.exp,
      stone: b.stone,
      enchantpick: b.enchantpick,
      money: b.money,
      gold: b.gold,
      operate: 0,
      chestGot: p.chestGot,
      rewards: granted,
    };
    await saveTrialRequest(tx, playerId, 'chest', requestId, response, now);
    return response;
  });
}

export async function trialRapid(
  deps: TrialServiceDeps,
  playerId: string,
  _input: { campaignId?: number; categoryId?: number } | undefined,
  seedVal: number,
  now: number,
  requestId?: string,
): Promise<TrialRapidResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readTrialRequest<TrialRapidResponse>(tx, playerId, 'rapid', requestId);
    if (cached) return cached;
    const p = await loadDailyProfile(tx, playerId, now);
    if (p.chestGot >= TRIAL_CHEST_COUNT) throw appError('CONFLICT', '今日 5 档经验宝箱已全部领取');
    // ref: TrialUI.cs:140-165 快速通关只出现在当前待挑战槽（i == cur_level - 1）且仅 VIPLEVEL >= 4 可见。
    if (player.vipLevel < TRIAL_RAPID_VIP_MIN_LEVEL) {
      throw appError('PREREQUISITE_NOT_MET', `VIP${TRIAL_RAPID_VIP_MIN_LEVEL} 可解锁快速通关`, { vipLevel: player.vipLevel });
    }
    if (p.curLevel > TRIAL_CHEST_COUNT) throw appError('CONFLICT', '今日试炼 5 层已全部完成');
    // 快速通关同时结算当前层宝箱并推进层数：仅当历史层宝箱都已领取（chest_got === cur_level - 1）时档位与层数才一致。
    if (p.chestGot < p.curLevel - 1) {
      throw appError('PREREQUISITE_NOT_MET', '请先领取已通关层的经验宝箱再快速通关', { curLevel: p.curLevel, chestGot: p.chestGot });
    }
    if (p.chestGot >= p.curLevel) throw appError('CONFLICT', '当前层宝箱已领取');

    // TrialUI.cs:563-568：VIP<5 扣 40 金币（金币=GOLD, treasure_type 7）；VIP>=5 免费
    const costGold = player.vipLevel < TRIAL_RAPID_VIP_FREE_LEVEL ? TRIAL_RAPID_GOLD_COST : 0;
    if (costGold > 0 && player.gold < costGold) {
      throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${costGold}）`);
    }
    // 玩家大体力消耗 = 当前试炼剩余体力（texts 432「消耗40金币和{0}点体力自动通关领取宝箱」，{0}=trialinfo.stamina TrialUI.cs:149/158）
    const bigStaminaCost = p.stamina;
    if (player.stamina < bigStaminaCost) throw appError('STAMINA_INSUFFICIENT', '体力不足，无法快速通关');

    // 前置校验全部通过后才扣金币/大体力并写消费流水，避免先写后校验。
    if (costGold > 0 || bigStaminaCost > 0) {
      await repos.players.update(playerId, {
        gold: player.gold - costGold,
        stamina: player.stamina - bigStaminaCost,
        updatedAt: now,
      });
    }
    if (costGold > 0) {
      // spendKind 采用非 'gold' 的元宝专项类型，避免混入消费返利统计（返利只统计 spend_kind='gold'）
      await recordPlayerConsumeInTx(tx, playerId, costGold, 'gold_trial_rapid', 'trial_rapid', `level_${p.curLevel}`, `trial-rapid:${playerId}:${p.refreshDateKey}:${p.chestGot + 1}`, now);
    }

    const bonusLevel = Math.min(TRIAL_CHEST_COUNT, p.chestGot + 1);
    const row = seed.bonusLevels[bonusLevel - 1]!;
    const b = resolveTrialBonus(row, makeSeededRng(seedVal), row.level);
    const rewards = bonusToRewards(b);
    const granted = await applyRewards(repos, deps.tables, playerId, rewards, now);

    // TrialUI.cs:569,575-586：chest_got++、trialinfo.stamina=4、cur_level++、trial_campaign.finish=3（全部 troop 标为已通关）
    p.chestGot += 1;
    p.stamina = TRIAL_STAMINA_MAX;
    p.curLevel = Math.min(TRIAL_MAX_LEVEL, p.curLevel + 1);
    const cats = dailySlotCategories(seed, playerId, p.refreshDateKey);
    const curSlot = cats[p.curLevel - 2];
    if (curSlot) {
      const { stage } = findCategory(seed, curSlot.campaignId, curSlot.categoryId);
      for (const t of stage.troops) {
        await upsertEnemyRow(tx, playerId, curSlot.campaignId, curSlot.categoryId, t.idtroop, p.refreshDateKey, {}, true, now);
      }
    }
    await recordServerOpenAwardIfReady(tx, seed, playerId, p, deps, now);
    await saveProfile(tx, playerId, p, now);
    await recordTrialActivity(repos, deps.tables, playerId, now);

    const response: TrialRapidResponse = {
      exp: b.exp,
      stone: b.stone,
      enchantpick: b.enchantpick,
      money: b.money,
      gold: b.gold,
      operate: 0,
      chestGot: p.chestGot,
      rewards: granted,
    };
    await saveTrialRequest(tx, playerId, 'rapid', requestId, response, now);
    return response;
  });
}

export async function trialBossBattle(
  deps: TrialServiceDeps,
  playerId: string,
  seedVal: number,
  now: number,
  requestId?: string,
): Promise<TrialBossBattleResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readTrialRequest<TrialBossBattleResponse>(tx, playerId, 'boss', requestId);
    if (cached) return cached;
    const p = await loadDailyProfile(tx, playerId, now);
    if (p.curLevel < TRIAL_MAX_LEVEL) throw appError('PREREQUISITE_NOT_MET', '完成今日 5 层试炼后才能挑战 BOSS 试炼', { curLevel: p.curLevel });
    // ref: TrialUI.cs:400 当日 BOSS 已击杀则结束试炼；TrialUI.cs:239-242 段位高于主公等级 +5 时拒绝。
    if (p.bossKilled > 0) throw appError('CONFLICT', '今日 BOSS 试炼已完成');
    if (p.trialRank > player.level + 5) {
      throw appError('PREREQUISITE_NOT_MET', '试炼段位高于主公等级 5 级，暂不可挑战 BOSS 试炼', {
        trialRank: p.trialRank,
        playerLevel: player.level,
      });
    }
    const nowSec = Math.floor(now / 1000);
    if (p.bossCd > nowSec) throw appError('CONFLICT', 'BOSS 试炼冷却中', { cooldown: p.bossCd - nowSec });

    // 原版 TrialUI.callBoss → FormationUI "trial_boss" 使用晋级挑战战役 125 的单个 troop（按 trialinfo.bossid 选中）；
    // 当前 seed 无 125 战斗数据时回退到当日最高槽 difficulty=5 的 BOSS 部队，而不是混用该关 3 支普通敌军主将。
    const cats = dailySlotCategories(seed, playerId, p.refreshDateKey);
    const bossId = p.bossId || 125;
    const c = cats.find((x) => x.campaignId === bossId) ?? cats[4] ?? cats[0]!;
    const { stage } = findCategory(seed, c.campaignId, c.categoryId);
    const bossTroop = stage.troops.find((t) => t.difficulty === 5) ?? stage.troops[stage.troops.length - 1]!;

    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const battleContext = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, { fairyId: player.fairyId ?? null });
    if (battleContext.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
    const level = Math.max(1, p.trialRank + 5 * 2 - 2); // TrialCampaign.cs:58
    const usedSlots = new Set<number>();
    const enemiesSpec = bossTroop.armys.map((a) => {
      let slot = locationToSlot(a.location);
      while (usedSlots.has(slot)) slot = (slot + 1) % 9;
      usedSlots.add(slot);
      return { heroId: a.heroId, level, slot, star: 1 };
    });
    const enemyUnits = buildEnemyUnits(enemiesSpec, deps.tables);
    const report = simulateBattle({
      mode: 'PVE',
      seed: seedVal,
      maxRounds: 20,
      units: [...battleContext.units, ...enemyUnits],
      ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
    });
    const won = report.summary.winnerSide === 'PLAYER';
    p.bossId = bossId; // ref: campaigns[2] id=125 晋级挑战
    let rewards: Reward[] = [];
    if (won) {
      p.bossKilled = 1; // TrialUI.cs:345
      p.bossCd = nowSec; // TrialUI.cs:346 胜利时 bosscd = TimeUtil.Now
      // 晋级：次日试炼更高难度（texts#20569）；客户端不可见 trial_rank 计算来源，按每次晋级 1 级（inferred）。
      p.trialRank += TRIAL_BOSS_RANK_PROMOTION;
      // 原版 SCTrialBossBattle 无独立奖励字段（客户端仅提示次日更高难度奖励）；按试炼通关经验公式发放并回传 rewards（inferred 待抓包）。
      const bossExp = resolveTrialClearExp(TRIAL_CHEST_COUNT);
      rewards = await applyRewards(repos, deps.tables, playerId, [{ type: 'PLAYER_EXP', amount: bossExp }], now);
    } else {
      p.bossLoseTimes += 1; // 失败累计 bosslosetimes
      p.bossCd = nowSec + 60; // 冷却（inferred 默认 60s，静态客户端未给出常量）
    }
    await saveProfile(tx, playerId, p, now);
    const response: TrialBossBattleResponse = {
      result: 0,
      idtroop: bossTroop.idtroop,
      iswin: won,
      report,
      cooldown: p.bossCd,
      trialRank: p.trialRank,
      rewards,
    };
    await saveTrialRequest(tx, playerId, 'boss', requestId, response, now);
    return response;
  });
}

export async function claimTrialServerOpenAward(
  deps: TrialServiceDeps,
  playerId: string,
  now: number,
  requestId?: string,
): Promise<TrialServerOpenClaimResponse> {
  await ensureTrialSchema(deps.db);
  const seed = await loadTrialSeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readTrialRequest<TrialServerOpenClaimResponse>(tx, playerId, 'server-open', requestId);
    if (cached) return cached;
    const p = await loadDailyProfile(tx, playerId, now);
    const openDay = trialServerOpenRefreshDay(deps.serverOpenTime && deps.serverOpenTime > 0 ? deps.serverOpenTime : now, now);
    const exp = resolveServerOpenTrialExp(seed.serverOpenAwards, openDay);
    if (exp === null) throw appError('NOT_FOUND', '当前开服天数没有试炼嘉奖');
    if (!p.serverOpenAwardDays.includes(openDay)) throw appError('PREREQUISITE_NOT_MET', '尚未获得当前开服试炼嘉奖资格');
    const existing = await qRows(
      tx,
      sql`SELECT 1 AS claimed FROM p9_trial_server_open_claims WHERE player_id = ${playerId} AND day = ${openDay}`,
    );
    if (existing[0]) throw appError('CONFLICT', '当前开服试炼嘉奖已领取');
    await applyRewards(repos, deps.tables, playerId, [{ type: 'PLAYER_EXP', amount: exp }], now);
    await rw(
      tx,
      sql`INSERT INTO p9_trial_server_open_claims (player_id, day, exp, claimed_at) VALUES (${playerId}, ${openDay}, ${exp}, ${now})`,
    );
    const response: TrialServerOpenClaimResponse = { operate: 0, day: openDay, exp, claimed: true };
    await saveTrialRequest(tx, playerId, 'server-open', requestId, response, now);
    return response;
  });
}
