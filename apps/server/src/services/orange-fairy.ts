/**
 * Q-02/Q-03 橙将幻境（campaigns.idcampaign_type=13）服务端权威逻辑。
 *
 * 真源与规则（全部来自 js-origin 已解码 device 表 / C# 源码，seed 由
 * scripts/extract/build-orange-fairy.py 从真源生成 data/tables/seed/orange-fairy.json）：
 * - 9 部战役 / 46 节点 / 3 档奖励：campaign_troops、campaign_troop_armys、
 *   campaign_troop_conditions、campaign_troop_drops（star_level 0/1/2）、
 *   campaign_drops（FairyUI.cs:130-136）。
 * - 节点星位（TooltipDraw_FairyCond.cs:11-63 / texts.json 321-328）：
 *   bit0(1)=通关（获胜）；bit1(2)=挑战徽章（获胜且 campaign_troop_conditions 全满足）；
 *   bit2(4)=完美徽章（获胜且我方无阵亡）。
 * - 节点三档奖励（campaign_troop_drops star_level 0/1/2）：达成即自动发放一次，
 *   发放账本 wp9_claims claimKind='orange_fairy_node_reward'，claimKey=`${campaignId}:${troopId}:${starLevel}`，
 *   与 (player_id, claim_kind, claim_key) 唯一键共同保障并发/重放不重复发奖（审计 P2-1）。
 * - 战役聚合星位（Campaign.cs:164-190 makeStarLevel）：任一节点缺某位则聚合位清零；
 *   宝箱 index 0/1/2 的达成条件位为 1<<index。
 * - 宝箱领奖（FairyUI.cs:179-214）：发 CSFairyChest_0x40B {idcampaign, star_level=index}，
 *   result==0 后客户端置 data_.star_level |= 1<<index；服务端以 wp9_claims 幂等账本
 *   （claimKind='orange_fairy_chest'，claimKey=`${campaignId}:${chestIndex}`）保证只发一次。
 * - 任务链（general_quests 1..15）：默认产品顺序 212(guanyu)→247(yangjian)→1220(doumuyuanjun)，
 *   显式写入 seed.productChainOrder / ORANGE_FAIRY_PRODUCT_CHAIN_ORDER；
 *   链完成 = 终步 quest（5/10/15）已在 wp9_claims claimKind='general_quest' 领取，
 *   前一链完成后下一链才开放（原版 SCGeneralQuestStart_0x17e 开放新链 / GeneralQuestUI.cs:348-351 标记已完成，
 *   本项目按 v2 文档 Q-03 契约返回下一位神将 ID 为 endgen）。
 *   这些查询函数不修改 hero-systems.ts，由主代理在 hero-systems 侧直接调用。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  GENERAL_QUEST_CLAIM_KIND,
  ORANGE_FAIRY_CHEST_CLAIM_KIND,
  ORANGE_FAIRY_CHEST_COUNT,
  ORANGE_FAIRY_NODE_REWARD_CLAIM_KIND,
  ORANGE_FAIRY_PRODUCT_CHAIN_ORDER,
  OrangeFairySeedSchema,
  simulateBattle,
  type BattleReport,
  type OrangeFairyCampaign,
  type OrangeFairyCampaignState,
  type OrangeFairyChainState,
  type OrangeFairyChestClaimRequest,
  type OrangeFairyChestClaimResponse,
  type OrangeFairyChestState,
  type OrangeFairyCondition,
  type OrangeFairyConditionState,
  type OrangeFairyNode,
  type OrangeFairyNodeChallengeRequest,
  type OrangeFairyNodeChallengeResponse,
  type OrangeFairyNodeState,
  type OrangeFairyRewardTierState,
  type OrangeFairySeed,
  type OrangeFairyStateResponse,
  type Reward,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext, type PlayerBattleContext } from './battle-context.js';
import { settlePlayerState } from './player-state.js';
import { applyRewards } from './rewards.js';

export const ORANGE_FAIRY_SEED_FILE = 'orange-fairy.json';

/**
 * 产品默认链顺序（显式配置）：
 * - 212 关圣帝君（guanyu，general_templates真名）初始开放（seed.defaultOpenChainId='guanyu'）；
 * - 领取 guanyu 终步 quest 5（endgen=247）后开放 247 二郎真君；
 * - 领取 yangjian 终步 quest 10（endgen=1220）后开放 1220 斗姆元君。
 * 原版静态配置表没有记录初始开放顺序，此顺序为产品拍板值，禁止当成原表规则。
 */
export const ORANGE_FAIRY_DEFAULT_CHAIN_ORDER = ORANGE_FAIRY_PRODUCT_CHAIN_ORDER;

/* -------------------------------------------------------------------------- */
/* Raw SQL helpers（事务内与路由层通用；复用 wave6c-guild-boss 的同一兼容层）    */
/* -------------------------------------------------------------------------- */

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

const toNumber = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

/* -------------------------------------------------------------------------- */
/* Seed 读取与校验                                                             */
/* -------------------------------------------------------------------------- */

async function readAndParseOrangeFairySeed(dir: string): Promise<OrangeFairySeed> {
  const primaryPath = path.join(dir, ORANGE_FAIRY_SEED_FILE);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, ORANGE_FAIRY_SEED_FILE);
  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${ORANGE_FAIRY_SEED_FILE}`, { cause: error });
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${ORANGE_FAIRY_SEED_FILE} JSON 解析失败`, { cause: error });
  }
  const parsed = OrangeFairySeedSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${ORANGE_FAIRY_SEED_FILE} 校验失败: ${issues}`);
  }
  return parsed.data;
}

function validateSeedRefs(seed: OrangeFairySeed, tables: LoadedTables): void {
  const checkRewards = (rewards: readonly Reward[], label: string) => {
    for (const reward of rewards) {
      if (reward.type === 'ITEM' && (!reward.itemId || !tables.itemsById.has(reward.itemId))) {
        throw new TableLoadError(`${ORANGE_FAIRY_SEED_FILE}: ${label} 引用了不存在的道具 ${reward.itemId ?? '<missing>'}`);
      }
      if (reward.type === 'CURRENCY' && !reward.currencyId) {
        throw new TableLoadError(`${ORANGE_FAIRY_SEED_FILE}: ${label} 缺少 currencyId`);
      }
    }
  };
  for (const campaign of seed.campaigns) {
    for (const node of campaign.troops) {
      for (const enemy of node.enemies) {
        if (!tables.heroesById.has(enemy.heroId)) {
          throw new TableLoadError(
            `${ORANGE_FAIRY_SEED_FILE}: ${campaign.id}/${node.troopId} 引用了不存在的武将 ${enemy.heroId}`,
          );
        }
      }
      for (const tier of node.rewardTiers) {
        checkRewards(tier.rewards, `${campaign.id}/${node.troopId} 节点奖励 star_level=${tier.starLevel}`);
      }
    }
    for (const chest of campaign.chests) {
      checkRewards(chest.rewards, `${campaign.id} 宝箱 index=${chest.index}`);
    }
  }
}

const seedCache = new WeakMap<LoadedTables, Promise<OrangeFairySeed>>();

/** 读取并缓存橙将幻境 seed（按 LoadedTables 实例缓存）。 */
export function loadOrangeFairySeed(tables: LoadedTables): Promise<OrangeFairySeed> {
  let pending = seedCache.get(tables);
  if (!pending) {
    pending = readAndParseOrangeFairySeed(tables.dir)
      .then((seed) => {
        validateSeedRefs(seed, tables);
        return seed;
      })
      .catch((error) => {
        seedCache.delete(tables);
        throw error;
      });
    seedCache.set(tables, pending);
  }
  return pending;
}

let defaultSeedPromise: Promise<OrangeFairySeed> | null = null;

/** 供 hero-systems 侧/导出查询函数使用的默认 seed（data/tables/seed/orange-fairy.json）。 */
export function loadDefaultOrangeFairySeed(): Promise<OrangeFairySeed> {
  if (!defaultSeedPromise) {
    defaultSeedPromise = readAndParseOrangeFairySeed(path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR)).catch(
      (error) => {
        defaultSeedPromise = null;
        throw error;
      },
    );
  }
  return defaultSeedPromise;
}

/* -------------------------------------------------------------------------- */
/* Progress 读取与写入                                                         */
/* -------------------------------------------------------------------------- */

interface ProgressRecord {
  troopId: number;
  starLevel: number;
}

async function readPlayerCampaignProgress(
  exec: DbExecutor,
  playerId: string,
  campaignId: number,
): Promise<Map<number, number>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT troop_id, star_level FROM orange_fairy_progress
        WHERE player_id = ${playerId} AND campaign_id = ${campaignId}`,
  );
  const result = new Map<number, number>();
  for (const row of rows) {
    const record: ProgressRecord = {
      troopId: toNumber(row.troop_id),
      starLevel: toNumber(row.star_level),
    };
    if (record.troopId > 0) result.set(record.troopId, record.starLevel & 7);
  }
  return result;
}

async function readPlayerAllProgress(exec: DbExecutor, playerId: string): Promise<Map<number, Map<number, number>>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT campaign_id, troop_id, star_level FROM orange_fairy_progress WHERE player_id = ${playerId}`,
  );
  const result = new Map<number, Map<number, number>>();
  for (const row of rows) {
    const campaignId = toNumber(row.campaign_id);
    const troopId = toNumber(row.troop_id);
    if (campaignId <= 0 || troopId <= 0) continue;
    let map = result.get(campaignId);
    if (!map) {
      map = new Map<number, number>();
      result.set(campaignId, map);
    }
    map.set(troopId, toNumber(row.star_level) & 7);
  }
  return result;
}

async function upsertProgressRow(
  exec: DbExecutor,
  playerId: string,
  campaignId: number,
  troopId: number,
  starLevel: number,
  now: number,
): Promise<void> {
  await runRawStatement(
    exec,
    sql`INSERT INTO orange_fairy_progress (id, player_id, campaign_id, troop_id, star_level, updated_at)
        VALUES (${randomUUID()}, ${playerId}, ${campaignId}, ${troopId}, ${starLevel & 7}, ${now})
        ON CONFLICT (player_id, campaign_id, troop_id) DO UPDATE SET
          star_level = orange_fairy_progress.star_level | excluded.star_level,
          updated_at = excluded.updated_at`,
  );
}

/* -------------------------------------------------------------------------- */
/* 星位聚合与任务链查询（供 hero-systems / 路由 / 客户端状态读取）                 */
/* -------------------------------------------------------------------------- */

/**
 * 战役聚合星位（Campaign.cs:164-190 makeStarLevel）：
 * 初始 7；任一节点缺 bit0 → 清 bit0；任一节点缺 bit1 → 清 bit1；任一节点缺 bit2 → 清 bit2。
 * 即 bit0=全部节点通关、bit1=全部节点挑战徽章、bit2=全部节点完美徽章。
 */
export function aggregateOrangeFairyCampaignStarLevel(
  campaign: Pick<OrangeFairyCampaign, 'troops'>,
  progress: ReadonlyMap<number, number>,
): number {
  let starLevel = 7;
  for (const troop of campaign.troops) {
    const nodeStar = progress.get(troop.troopId) ?? 0;
    if ((nodeStar & 1) === 0) starLevel &= ~1;
    if ((nodeStar & 2) === 0) starLevel &= ~2;
    if ((nodeStar & 4) === 0) starLevel &= ~4;
  }
  return starLevel;
}

export interface OrangeFairyCampaignStatus {
  campaignId: number;
  total: number;
  /** 获得挑战徽章（star_level & 2）的节点数。 */
  badgeCleared: number;
  /** 已通关（star_level & 1）的节点数。 */
  cleared: number;
  /** 已完美（star_level & 4）的节点数。 */
  perfect: number;
  allCleared: boolean;
  allBadges: boolean;
  allPerfect: boolean;
  /** 聚合星位（与 Campaign.makeStarLevel 一致：bit0/1/2）。 */
  starLevel: number;
}

function buildCampaignStatus(
  campaign: OrangeFairyCampaign,
  progress: ReadonlyMap<number, number>,
): OrangeFairyCampaignStatus {
  const total = campaign.troops.length;
  let badgeCleared = 0;
  let cleared = 0;
  let perfect = 0;
  for (const troop of campaign.troops) {
    const nodeStar = progress.get(troop.troopId) ?? 0;
    if ((nodeStar & 1) !== 0) cleared += 1;
    if ((nodeStar & 2) !== 0) badgeCleared += 1;
    if ((nodeStar & 4) !== 0) perfect += 1;
  }
  const starLevel = aggregateOrangeFairyCampaignStarLevel(campaign, progress);
  return {
    campaignId: campaign.id,
    total,
    badgeCleared,
    cleared,
    perfect,
    allCleared: total > 0 && cleared === total,
    allBadges: total > 0 && badgeCleared === total,
    allPerfect: total > 0 && perfect === total,
    starLevel,
  };
}

function requireCampaign(seed: OrangeFairySeed, campaignId: number): OrangeFairyCampaign {
  const campaign = seed.campaigns.find((item) => item.id === campaignId);
  if (!campaign) {
    throw appError('NOT_FOUND', `橙将幻境战役 ${campaignId} 不存在`);
  }
  return campaign;
}

function requireNode(campaign: OrangeFairyCampaign, troopId: number): OrangeFairyNode {
  const node = campaign.troops.find((item) => item.troopId === troopId);
  if (!node) {
    throw appError('NOT_FOUND', `战役 ${campaign.id} 不存在节点 ${troopId}`);
  }
  return node;
}

/**
 * 某玩家在某橙将幻境战役的全部节点星位状态。
 * 不修改 hero-systems.ts；在该文件内可直接 `import { getOrangeFairyCampaignStatus, ... } from './orange-fairy.js'`。
 */
export async function getOrangeFairyCampaignStatus(
  repos: Repositories,
  playerId: string,
  campaignId: number,
  tables?: LoadedTables,
): Promise<OrangeFairyCampaignStatus> {
  const seed = tables ? await loadOrangeFairySeed(tables) : await loadDefaultOrangeFairySeed();
  const campaign = requireCampaign(seed, campaignId);
  const progress = await readPlayerCampaignProgress(repos.exec, playerId, campaignId);
  return buildCampaignStatus(campaign, progress);
}

/** 9 部战役的星位状态汇总（顺序与 seed.campaigns 一致）。 */
export async function getOrangeFairyCampaignStatuses(
  repos: Repositories,
  playerId: string,
  tables?: LoadedTables,
): Promise<OrangeFairyCampaignStatus[]> {
  const seed = tables ? await loadOrangeFairySeed(tables) : await loadDefaultOrangeFairySeed();
  const progress = await readPlayerAllProgress(repos.exec, playerId);
  return seed.campaigns.map((campaign) =>
    buildCampaignStatus(campaign, progress.get(campaign.id) ?? new Map<number, number>()),
  );
}

/**
 * hero-systems / general_quests condition_type=3 的查询接口：
 * 「获得该幻境所有挑战徽章」= 该战役每个真实 troop 的 star_level bit1(2) 均已置位。
 * - total：该战役真实 troop 数（seed 中 campaign_troops 行数）
 * - cleared：已获得挑战徽章（star_level & 2）的 troop 数
 * - allBadges：cleared === total（total>0）
 */
export async function getOrangeIllusionCampaignBadgeProgress(
  repos: Repositories,
  playerId: string,
  campaignId: number,
  tables?: LoadedTables,
): Promise<{ cleared: number; total: number; allBadges: boolean }> {
  const status = await getOrangeFairyCampaignStatus(repos, playerId, campaignId, tables);
  return { cleared: status.badgeCleared, total: status.total, allBadges: status.allBadges };
}

/** 兼容别名（lead 接口约定使用 getOrangeIllusionCampaignBadgeProgress 名称）。 */
export const getOrangeFairyCampaignBadgeProgress = getOrangeIllusionCampaignBadgeProgress;

async function buildChainStates(
  repos: Repositories,
  seed: OrangeFairySeed,
  playerId: string,
): Promise<OrangeFairyChainState[]> {
  const order = seed.productChainOrder;
  const claimedByChain = new Map<string, number[]>();
  for (const chain of seed.chains) {
    const claimed: number[] = [];
    for (const questId of chain.questIds) {
      const row = await repos.wp9.claims.find(playerId, GENERAL_QUEST_CLAIM_KIND, String(questId));
      if (row) claimed.push(questId);
    }
    claimedByChain.set(chain.id, claimed);
  }
  const states: OrangeFairyChainState[] = [];
  let previousCompleted = true;
  order.forEach((chainId, index) => {
    const chain = seed.chains.find((item) => item.id === chainId);
    if (!chain) return;
    const claimedQuestIds = claimedByChain.get(chain.id) ?? [];
    const completed = claimedQuestIds.includes(chain.finalQuestId);
    const status: OrangeFairyChainState['status'] = completed
      ? 'completed'
      : previousCompleted
        ? 'open'
        : 'locked';
    states.push({
      id: chain.id,
      name: chain.name,
      order: chain.order,
      generalTemplateId: chain.generalTemplateId,
      goddessHeroId: chain.goddessHeroId,
      questIds: chain.questIds,
      finalQuestId: chain.finalQuestId,
      campaignIds: chain.campaignIds,
      claimedQuestIds,
      claimedCount: claimedQuestIds.length,
      totalQuests: chain.questIds.length,
      status,
      nextChainId: index + 1 < order.length ? order[index + 1]! : null,
    });
    previousCompleted = completed;
  });
  return states;
}

/**
 * 三条神将幻境任务链状态（未开放 locked / 已开放 open / 已完成 completed）。
 * - 初始开放链：seed.defaultOpenChainId（产品拍板默认 guanyu=212，非原包静态值，
 *   见 backlog v2 §6.2 决策 1）；
 * - 领取终步（5/10/15，wp9_claims claimKind='general_quest' claimKey=String(questId)）
 *   后该链 completed，并解锁 productChainOrder 中的下一条链；
 * - 链领取进度 = 该链 questIds 中已在 wp9_claims 领取的 quest id 列表。
 */
export async function getOrangeFairyChainStates(
  repos: Repositories,
  playerId: string,
  tables?: LoadedTables,
): Promise<OrangeFairyChainState[]> {
  const seed = tables ? await loadOrangeFairySeed(tables) : await loadDefaultOrangeFairySeed();
  return buildChainStates(repos, seed, playerId);
}

/**
 * 某 general_quest 是否处于已开放（open/completed）的链上；链未开放时领奖/推进应拒绝。
 * 供 hero-systems 侧 general_quest claim 入口做门禁（lead 负责接入）。
 */
export async function isOrangeFairyQuestChainOpen(
  repos: Repositories,
  playerId: string,
  questId: number,
  tables?: LoadedTables,
): Promise<boolean> {
  const seed = tables ? await loadOrangeFairySeed(tables) : await loadDefaultOrangeFairySeed();
  const chain = seed.chains.find((item) => item.questIds.includes(questId));
  if (!chain) return false;
  const states = await buildChainStates(repos, seed, playerId);
  const state = states.find((item) => item.id === chain.id);
  return state !== undefined && state.status !== 'locked';
}

/* -------------------------------------------------------------------------- */
/* 状态组装                                                                    */
/* -------------------------------------------------------------------------- */

function conditionKind(conditionType: number): OrangeFairyConditionState['kind'] {
  switch (conditionType) {
    case 0:
      return 'MAX_ROUNDS';
    case 1:
      return 'MAX_UNITS';
    case 2:
      return 'REQUIRE_HERO';
    case 3:
      return 'REQUIRE_MAIN_FORM';
    default:
      return 'NO_DAMAGE_HERO';
  }
}

function describeCondition(condition: OrangeFairyCondition, tables: LoadedTables): OrangeFairyConditionState {
  const kind = conditionKind(condition.conditionType);
  if (kind === 'REQUIRE_HERO') {
    const hero = tables.heroesById.get(`hero_gen_${condition.param0}`);
    const paramLabel = hero?.name ?? `武将#${condition.param0}`;
    return {
      sourceId: condition.sourceId,
      conditionType: condition.conditionType,
      kind,
      param0: condition.param0,
      paramLabel,
      description: `${paramLabel}必须出战`,
    };
  }
  if (kind === 'MAX_ROUNDS') {
    return {
      sourceId: condition.sourceId,
      conditionType: condition.conditionType,
      kind,
      param0: condition.param0,
      paramLabel: `${condition.param0}回合`,
      description: `必须在${condition.param0}回合内战胜敌人`,
    };
  }
  if (kind === 'MAX_UNITS') {
    return {
      sourceId: condition.sourceId,
      conditionType: condition.conditionType,
      kind,
      param0: condition.param0,
      paramLabel: `${condition.param0}人`,
      description: `出战人数必须少于${condition.param0}人`,
    };
  }
  if (kind === 'REQUIRE_MAIN_FORM') {
    return {
      sourceId: condition.sourceId,
      conditionType: condition.conditionType,
      kind,
      param0: condition.param0,
      paramLabel: `兵种#${condition.param0}`,
      description: '主角必须使用指定兵种出战',
    };
  }
  return {
    sourceId: condition.sourceId,
    conditionType: condition.conditionType,
    kind,
    param0: condition.param0,
    paramLabel: '无伤',
    description: '在不损失任何将领的前提下击败敌人',
  };
}

function buildNodeState(
  node: OrangeFairyNode,
  starLevel: number,
  tables: LoadedTables,
): OrangeFairyNodeState {
  const rewardTiers: OrangeFairyRewardTierState[] = node.rewardTiers
    .slice()
    .sort((a, b) => a.starLevel - b.starLevel)
    .map((tier) => {
      const bit = 1 << tier.starLevel;
      const achieved = (starLevel & bit) !== 0;
      return {
        starLevel: tier.starLevel,
        starBit: bit as 1 | 2 | 4,
        achieved,
        claimed: achieved,
        rewards: tier.rewards,
      };
    });
  return {
    troopId: node.troopId,
    name: node.name,
    level: node.level,
    boss: node.boss,
    start: node.start,
    nextTroops: node.nextTroops,
    starLevel,
    cleared: (starLevel & 1) !== 0,
    challengeBadge: (starLevel & 2) !== 0,
    perfectBadge: (starLevel & 4) !== 0,
    conditions: node.conditions.map((condition) => describeCondition(condition, tables)),
    rewardTiers,
  };
}

async function buildOrangeFairyState(
  repos: Repositories,
  seed: OrangeFairySeed,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<OrangeFairyStateResponse> {
  const progressByCampaign = await readPlayerAllProgress(repos.exec, playerId);
  const campaigns: OrangeFairyCampaignState[] = [];
  for (const campaign of seed.campaigns) {
    const progress = progressByCampaign.get(campaign.id) ?? new Map<number, number>();
    const aggregate = aggregateOrangeFairyCampaignStarLevel(campaign, progress);
    let clearedCount = 0;
    let challengeCount = 0;
    let perfectCount = 0;
    const nodes: OrangeFairyNodeState[] = campaign.troops.map((node) => {
      const starLevel = progress.get(node.troopId) ?? 0;
      if ((starLevel & 1) !== 0) clearedCount += 1;
      if ((starLevel & 2) !== 0) challengeCount += 1;
      if ((starLevel & 4) !== 0) perfectCount += 1;
      return buildNodeState(node, starLevel, tables);
    });
    const chests: OrangeFairyChestState[] = [];
    for (const chest of campaign.chests) {
      const claimedRow = await repos.wp9.claims.find(
        playerId,
        ORANGE_FAIRY_CHEST_CLAIM_KIND,
        `${campaign.id}:${chest.index}`,
      );
      chests.push({
        index: chest.index,
        starBit: chest.starBit,
        achieved: (aggregate & (1 << chest.index)) !== 0,
        claimed: claimedRow !== null,
        claimedAt: claimedRow ? claimedRow.claimedAt : null,
        rewards: chest.rewards,
      });
    }
    campaigns.push({
      id: campaign.id,
      name: campaign.name,
      chainId: campaign.chainId,
      questId: campaign.questId,
      starLevel: aggregate,
      clearedCount,
      challengeCount,
      perfectCount,
      totalTroops: campaign.troops.length,
      chests,
      nodes,
    });
  }
  const chains = await buildChainStates(repos, seed, playerId);
  const heroRows = await repos.heroes.listByPlayer(playerId);
  const ownedTemplates = new Set(heroRows.map((row) => row.templateId));
  const ownedGenerals = seed.chains
    .map((chain) => chain.generalTemplateId)
    .filter((generalTemplateId) => ownedTemplates.has(`hero_gen_${generalTemplateId}`));
  return {
    campaigns,
    chains,
    ownedGenerals,
    productChainOrder: [...seed.productChainOrder],
    player: {},
    serverTime: now,
  };
}

/* -------------------------------------------------------------------------- */
/* 战斗：节点挑战                                                              */
/* -------------------------------------------------------------------------- */

/** 评估条件所需的最小战斗上下文（便于单测直接构造，见 evaluateOrangeFairyCondition）。 */
export interface OrangeFairyConditionBattleContext {
  units: ReadonlyArray<{ id: string; templateId?: string }>;
}

/** 汇总战报中某个我方单位实际承受的伤害量（DAMAGE.hpDamage + DOT.amount）。 */
function damageTakenByUnit(battleReport: BattleReport, unitId: string): number {
  let total = 0;
  const accumulate = (events: ReadonlyArray<{ kind: string; targetId?: string; hpDamage?: number; amount?: number }>): void => {
    for (const event of events) {
      if (event.targetId !== unitId) continue;
      if (event.kind === 'DAMAGE') total += event.hpDamage ?? 0;
      else if (event.kind === 'DOT') total += event.amount ?? 0;
    }
  };
  for (const event of battleReport.setupEvents) {
    accumulate([event]);
  }
  for (const round of battleReport.rounds) {
    for (const action of round.actions) accumulate(action.events);
    for (const spiritAction of round.spiritActions ?? []) accumulate(spiritAction.events);
  }
  return total;
}

/**
 * 节点条件（campaign_troop_conditions）是否满足（审计 P2-6）。
 * 真源：
 * - campaign_condition_types 行 0/1/2/3/4（TooltipDraw_FairyCond.cs:29-41 的展示规则）；
 * - type2/type4 的 {0} 取 general_templates[param0]（param0=0 时为主角，TooltipDraw_FairyCond.cs:30-32）。
 * 当前 46 个节点仅出现 type2（指定武将出战），type3/type4 为保留实现并带单测。
 */
export function evaluateOrangeFairyCondition(
  condition: OrangeFairyCondition,
  battleContext: OrangeFairyConditionBattleContext,
  battleReport: BattleReport,
  tables: LoadedTables,
): boolean {
  switch (condition.conditionType) {
    case 0:
      // 回合限定：在 N 回合内战胜敌人（battleReport.summary.roundsPlayed）
      return (
        (battleReport.summary.roundsPlayed ?? Number.POSITIVE_INFINITY) <= condition.param0
      );
    case 1:
      // 人数限定：campaign_condition_types#1 desc「出战人数必须少于{0}人」→ 严格小于 param0
      // （与 packages/shared formulas/campaign-conditions.ts MAX_UNITS 口径一致）。
      return battleContext.units.length < condition.param0;
    case 2: {
      // 角色指定：TooltipDraw_FairyCond.cs:30-32 将 param0=0 视为主角（hero_main），其余为 hero_gen_<param0>。
      const heroId = condition.param0 === 0 ? 'hero_main' : `hero_gen_${condition.param0}`;
      if (condition.param0 !== 0 && !tables.heroesById.has(heroId)) return false;
      return battleContext.units.some((unit) => unit.templateId === heroId);
    }
    case 4: {
      // 无伤限定（campaign_condition_types#4 desc：{0}必须出战，并且未受到任何伤害；
      // TooltipDraw_FairyCond.cs:30-32 将 param0 映射为 general_templates[param0].name，param0=0 为主角）：
      // 原版仅要求该指定武将出战且全程未受 HP 伤害（全队无阵亡属于完美徽章 bit2，不重复叠加到 type4）。
      const heroId = condition.param0 === 0 ? 'hero_main' : `hero_gen_${condition.param0}`;
      if (condition.param0 !== 0 && !tables.heroesById.has(heroId)) return false;
      const unit = battleContext.units.find((item) => item.templateId === heroId);
      if (!unit) return false;
      // 口径：主将 unit.templateId 约定为 'hero_main'（loadPlayerBattleContext），
      // 「全程无伤害」按 HP 伤害（hpDamage>0）计，由护盾完全吸收（hpDamage=0）不算受伤。
      return damageTakenByUnit(battleReport, unit.id) === 0;
    }
    case 3:
    default:
      // 主角限定（兵种）：TooltipDraw_FairyCond.cs:34-38 用 Global.getArmyTemplate(param0).name 渲染
      // campaign_condition_types#3 desc「主角必须使用{0}出战」，即 param0 = army_templates.id。
      // 本工程主角兵种形态（player.mainHeroFormId / class）与 army_templates.id 的映射尚未接入本服务
      // （packages/shared resolveTalentArmyId 仅给出 1001..1004 形态推断，未接 army_templates 真值），
      // 当前 46 个节点不含 type3（休眠分支），保留返回 false 防止误发挑战徽章；接入映射后在此判定。
      return false;
  }
}

function playerHasNoCasualty(battleReport: BattleReport): boolean {
  const playerUnits = battleReport.finalUnits.filter((unit) => unit.side === 'PLAYER');
  return playerUnits.length > 0 && playerUnits.every((unit) => unit.alive);
}

function computeAchievedBits(
  node: OrangeFairyNode,
  battleContext: PlayerBattleContext,
  battleReport: BattleReport,
  tables: LoadedTables,
  won: boolean,
): number {
  if (!won) return 0;
  // bit0(1) 通关：战斗胜利（BattleReport.summary.winnerSide === 'PLAYER'）
  let bits = 1;
  // bit1(2) 挑战徽章：获胜且 campaign_troop_conditions 全满足（TooltipDraw_FairyCond.cs / texts.json 324）
  const challengeOk = node.conditions.every((condition) =>
    evaluateOrangeFairyCondition(condition, battleContext, battleReport, tables),
  );
  if (challengeOk) bits |= 2;
  // bit2(4) 完美徽章：获胜且我方无阵亡（texts.json 324/328 的“在不损失任何将领的前提下击败敌人”）
  if (playerHasNoCasualty(battleReport)) bits |= 4;
  return bits;
}

export interface OrangeFairyServiceDeps {
  db: DatabaseHandle;
  tables: LoadedTables;
}

/**
 * POST /orange-fairy/node/challenge 的服务端实现。
 * - 校验 campaignId/troopId 属于 seed 真源；
 * - 使用现有确定性战斗引擎 simulateBattle（Seeded PRNG）服务端权威判定胜负；
 * - 胜利后按规则计算并合并星位（幂等 upsert：star_level = 旧值 | 新达成位）；
 * - 已达成星位档（campaign_troop_drops star_level=0/1/2）在同一事务内以
 *   wp9_claims claimKind='orange_fairy_node_reward' 账本一次性发奖（审计 P2-1）：
 *   逐档查 claim 记录，已发放跳过，未发放则写账本并累加奖励；即使进度位或账本残缺，
 *   也不会重复发奖。玩家行锁 serialize 并发请求，唯一键兜底。
 *
 * TODO(审计 P2-7): 原版战斗会扣 stamina_consume（CampaignBaseUI.cs:500、CampaignUI.cs:942，
 *   数值由服务端回包下发，静态表无幻境体力字段）。待产品/服务端确认幻境体力成本后，
 *   在此处补扣减与体力不足拒绝。
 */
export async function challengeOrangeFairyNode(
  deps: OrangeFairyServiceDeps,
  playerId: string,
  input: OrangeFairyNodeChallengeRequest,
  battleSeed: number,
  now: number,
): Promise<OrangeFairyNodeChallengeResponse> {
  const seed = await loadOrangeFairySeed(deps.tables);
  const campaign = requireCampaign(seed, input.campaignId);
  const node = requireNode(campaign, input.troopId);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    // ref: FairySelectUI.cs:428 & v2 Q-03：仅已开放/已完成神将链的幻境战役可挑战，锁定链拒绝。
    const chainStates = await buildChainStates(repos, seed, playerId);
    const chainState = chainStates.find((item) => item.id === campaign.chainId);
    if (chainState && chainState.status === 'locked') {
      throw appError('PREREQUISITE_NOT_MET', `神将任务链「${chainState.name}」尚未开放，无法挑战该幻境`, {
        campaignId: campaign.id,
        chainId: campaign.chainId,
      });
    }

    const progress = await readPlayerCampaignProgress(tx, playerId, campaign.id);
    // ref: CampaignBaseUI.cs:1038-1052 makeTroopVisible：仅 start 节点或存在已通关前驱节点的节点可攻打。
    const nodeUnlocked =
      node.start ||
      campaign.troops.some(
        (prev) =>
          prev.nextTroops.includes(node.troopId) && ((progress.get(prev.troopId) ?? 0) & 1) !== 0,
      );
    if (!nodeUnlocked) {
      throw appError('PREREQUISITE_NOT_MET', `请先通关前置节点再挑战节点 ${node.troopId}`, {
        campaignId: campaign.id,
        troopId: node.troopId,
      });
    }

    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const battleContext = await loadPlayerBattleContext(repos, deps.tables, playerId, techSpirit, {
      fairyId: player.fairyId ?? null,
    });
    if (battleContext.units.length === 0) {
      throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
    }
    const enemyUnits = buildEnemyUnits(node.enemies, deps.tables);
    const battleReport = simulateBattle({
      mode: 'PVE',
      seed: battleSeed,
      maxRounds: 20,
      units: [...battleContext.units, ...enemyUnits],
      ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
    });
    const won = battleReport.summary.winnerSide === 'PLAYER';

    const previousStar = progress.get(node.troopId) ?? 0;
    const achievedBits = computeAchievedBits(node, battleContext, battleReport, deps.tables, won);
    const nextStarLevel = previousStar | achievedBits;

    if (nextStarLevel !== previousStar) {
      await upsertProgressRow(tx, playerId, campaign.id, node.troopId, nextStarLevel, now);
    }

    if (won) {
      const rewards: Reward[] = [];
      for (const tier of node.rewardTiers) {
        const bit = 1 << tier.starLevel;
        if ((nextStarLevel & bit) === 0) continue;
        const claimKey = `${campaign.id}:${node.troopId}:${tier.starLevel}`;
        // 玩家行锁已持有：查重与写入在同一事务内串行，wp9_claims 唯一键兜底并发。
        const existingClaim = await repos.wp9.claims.find(
          playerId,
          ORANGE_FAIRY_NODE_REWARD_CLAIM_KIND,
          claimKey,
        );
        if (existingClaim) continue;
        await repos.wp9.claims.insert({
          id: randomUUID(),
          playerId,
          claimKind: ORANGE_FAIRY_NODE_REWARD_CLAIM_KIND,
          claimKey,
          claimedAt: now,
          payloadJson: JSON.stringify({
            campaignId: campaign.id,
            troopId: node.troopId,
            starLevel: tier.starLevel,
          }),
        });
        rewards.push(...tier.rewards);
      }
      if (rewards.length > 0) {
        await applyRewards(repos, deps.tables, playerId, rewards, now);
        await settlePlayerState(repos, deps.tables, playerId, now);
      }
    }

    const state = await buildOrangeFairyState(repos, seed, deps.tables, playerId, now);
    return { won, starLevel: nextStarLevel, battleReport, state };
  });
}

/* -------------------------------------------------------------------------- */
/* 宝箱领取                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * POST /orange-fairy/chest/claim 的服务端实现。
 * - 达成条件：campaign 聚合星位（Campaign.makeStarLevel）含 bit(1<<chestIndex)；
 *   即 index=0 需全部节点通关(bit0)、index=1 需全部节点挑战徽章(bit1)、index=2 需全部节点完美(bit2)。
 * - 幂等：wp9_claims (playerId, 'orange_fairy_chest', `${campaignId}:${chestIndex}`)
 *   在同一事务内检查 + 写入 + 发奖；已领再次请求 → EVENT_ALREADY_CLAIMED，不重复发奖。
 * - 奖励真值：campaign_drops（idcampaign, idtreasure_type, param1, star_level==chestIndex）。
 */
export async function claimOrangeFairyChest(
  deps: OrangeFairyServiceDeps,
  playerId: string,
  input: OrangeFairyChestClaimRequest,
  now: number,
): Promise<OrangeFairyChestClaimResponse> {
  const seed = await loadOrangeFairySeed(deps.tables);
  const campaign = requireCampaign(seed, input.campaignId);
  if (!Number.isInteger(input.chestIndex) || input.chestIndex < 0 || input.chestIndex >= ORANGE_FAIRY_CHEST_COUNT) {
    throw appError('VALIDATION_ERROR', 'chestIndex 必须为 0..2');
  }
  const chest = campaign.chests.find((item) => item.index === input.chestIndex);
  if (!chest) {
    throw appError('NOT_FOUND', `战役 ${campaign.id} 不存在宝箱档位 ${input.chestIndex}`);
  }
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 先锁玩家行，再做幂等查重与条件校验：并发重复领取时第二个请求等锁后能读到已插入的 claim 记录，
    // 返回 EVENT_ALREADY_CLAIMED 而不是撞唯一索引抛裸数据库错误（AGENTS §3 幂等与防重）。
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    // ref: FairySelectUI.cs:428 & v2 Q-03：锁定链的幻境宝箱拒绝领取。
    const chainStates = await buildChainStates(repos, seed, playerId);
    const chainState = chainStates.find((item) => item.id === campaign.chainId);
    if (chainState && chainState.status === 'locked') {
      throw appError('PREREQUISITE_NOT_MET', `神将任务链「${chainState.name}」尚未开放，无法领取该幻境宝箱`, {
        campaignId: campaign.id,
        chainId: campaign.chainId,
      });
    }
    const claimKey = `${campaign.id}:${chest.index}`;
    const existing = await repos.wp9.claims.find(playerId, ORANGE_FAIRY_CHEST_CLAIM_KIND, claimKey);
    if (existing) {
      throw appError('EVENT_ALREADY_CLAIMED', '该幻境宝箱奖励已领取', {
        campaignId: campaign.id,
        chestIndex: chest.index,
      });
    }
    const progress = await readPlayerCampaignProgress(tx, playerId, campaign.id);
    const aggregate = aggregateOrangeFairyCampaignStarLevel(campaign, progress);
    if ((aggregate & (1 << chest.index)) === 0) {
      throw appError('PREREQUISITE_NOT_MET', '尚未达成该宝箱的领取条件', {
        campaignId: campaign.id,
        chestIndex: chest.index,
        requiredBit: 1 << chest.index,
        currentStarLevel: aggregate,
      });
    }
    await repos.wp9.claims.insert({
      id: randomUUID(),
      playerId,
      claimKind: ORANGE_FAIRY_CHEST_CLAIM_KIND,
      claimKey,
      claimedAt: now,
      payloadJson: JSON.stringify({ campaignId: campaign.id, chestIndex: chest.index }),
    });
    const rewards = await applyRewards(repos, deps.tables, playerId, chest.rewards, now);
    await settlePlayerState(repos, deps.tables, playerId, now);
    const state = await buildOrangeFairyState(repos, seed, deps.tables, playerId, now);
    return { campaignId: campaign.id, chestIndex: chest.index, rewards, state };
  });
}

/* -------------------------------------------------------------------------- */
/* 状态查询                                                                    */
/* -------------------------------------------------------------------------- */

/** GET /orange-fairy/state 的服务端实现。 */
export async function getOrangeFairyState(
  deps: OrangeFairyServiceDeps,
  playerId: string,
  now: number,
): Promise<OrangeFairyStateResponse> {
  const seed = await loadOrangeFairySeed(deps.tables);
  return deps.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    return buildOrangeFairyState(repos, seed, deps.tables, playerId, now);
  });
}
