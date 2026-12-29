/**
 * Wave 7E-1 · T7-E71 俱乐部团购福利会（原版 71 团购福利会 / 7 类福利）。
 *
 * 数据源：data/tables/seed/wave7-club-groupon.json（由 T7-E71 底座生成，40 档 new + 11 档 legacy）。
 * 规则来源：
 * - 7 类（VIP / 明月仙子 / 紫护符 / 紫宝石 / 灵兽 / 灵气树 / 商铺）全服进度 + 个人条件双门槛；
 * - spectator=true 的全服共享档无个人门槛，全服进度达成即可领；
 * - 每档奖励每位主公终身限领一次（wave7_club_groupon_claims 主键 player_id + template_id 兜底）；
 * - 发奖统一走 wave7-rewards grantClubAward（原版 treasure_type → 真实资产入账）。
 * 全服统计实时查询事务内进行（不缓存），保证测试与弱一致性下判定可靠。
 */
import { and, count, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  CLUB_GROUPON_TAB_META,
  ClubGrouponStateResponseSchema,
  clubAwardLabel,
  clubSelfFailMessage,
  grouponButtonLabel,
  isGrouponItemClaimable,
  resolveGrouponWindow,
  type ClubGrouponStateResponse,
  type GrouponScheduleMode,
  type GrouponTemplateLike,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import {
  ensureWave7ClubGrouponSchema,
  getWave7ClubGrouponTables,
} from '../db/wave7-club-groupon.schema.js';
import { createRepositories } from '../db/repositories.js';
import { playerBuildings, playerHeroes, playerSpiritState, players } from '../db/schema.js';
import { ensureWp10Schema, getWp10Tables } from '../db/wp10-equipment-tech.schema.js';
import { AppError, appError } from '../lib/errors.js';
import { loadWave7Seed } from './wave7-seeds.js';
import { grantClubAward } from './wave7-rewards.js';

/* -------------------------------------------------------------------------- */
/* 1. 种子 Schema                                                              */
/* -------------------------------------------------------------------------- */

const GrouponTemplateSchema = z.object({
  id: z.number().int().min(1).max(100),
  grouponType: z.number().int().min(1).max(7),
  rank: z.number().int().min(1),
  awardType: z.number().int().min(1),
  awardParam: z.number().int().min(0),
  needNum: z.number().int().min(0),
  selfNeedNum: z.number().int().min(0),
  spectator: z.boolean(),
});

const ClubGrouponSeedSchema = z.object({
  version: z.literal(1),
  sourceNote: z.string(),
  activeEdition: z.enum(['new', 'legacy']),
  newTemplates: z.array(GrouponTemplateSchema).length(40),
  legacyTemplates: z.array(GrouponTemplateSchema).length(11),
  spiritBeastNames: z.record(z.string(), z.string()),
  rules: z.object({
    minPlayerLevel: z.number().int().min(1),
    scheduleMode: z.enum(['all_open', 'origin']),
    buildingTypeForTree: z.string().min(1),
    buildingTypeForShop: z.string().min(1),
    mingyueHeroTemplateId: z.string().min(1),
  }),
});

type ClubGrouponSeed = z.infer<typeof ClubGrouponSeedSchema>;
type ClubGrouponRules = ClubGrouponSeed['rules'];

const GROUPON_TYPES: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

/* -------------------------------------------------------------------------- */
/* 2. 统计与快照                                                              */
/* -------------------------------------------------------------------------- */

interface WorldCounts {
  readonly vip: number;
  readonly mingyue: number;
  readonly amuletPieces: number;
  readonly gemPieces: number;
  readonly spiritByNeed: ReadonlyMap<number, number>;
  readonly treeByNeed: ReadonlyMap<number, number>;
  readonly shopByNeed: ReadonlyMap<number, number>;
}

interface SelfSnapshot {
  readonly vipLevel: number;
  readonly hasMingyue: boolean;
  readonly amuletPieces: number;
  readonly gemPieces: number;
  readonly spiritTier: number;
  readonly treeLevel: number;
  readonly shopLevel: number;
}

function toCount(rows: readonly { n: number | string | null }[]): number {
  return Number(rows[0]?.n ?? 0);
}

async function countVipPlayers(tx: DbExecutor): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(players)
    .where(gte(players.vipLevel, 1));
  return toCount(rows);
}

async function countMingyuePlayers(tx: DbExecutor, heroTemplateId: string): Promise<number> {
  const rows = await tx
    .select({ n: sql<number>`count(distinct ${playerHeroes.playerId})` })
    .from(playerHeroes)
    .where(eq(playerHeroes.templateId, heroTemplateId));
  return toCount(rows);
}

async function countAmuletPieces(tx: DbExecutor): Promise<number> {
  const t = getWp10Tables();
  const rows = await tx
    .select({ n: count() })
    .from(t.wp10Amulets)
    .where(and(gte(t.wp10Amulets.quality, 4), isNotNull(t.wp10Amulets.equippedHeroId)));
  return toCount(rows);
}

async function countGemPieces(tx: DbExecutor): Promise<number> {
  const t = getWp10Tables();
  const rows = await tx
    .select({ n: count() })
    .from(t.wp10Gems)
    .where(
      and(
        gte(t.wp10Gems.quality, 4),
        isNotNull(t.wp10Gems.equippedAmuletId),
        isNotNull(t.wp10Gems.socketIndex),
      ),
    );
  return toCount(rows);
}

async function countSpiritByTier(tx: DbExecutor, minTier: number): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(playerSpiritState)
    .where(gte(playerSpiritState.tier, minTier));
  return toCount(rows);
}

async function countBuildingsByLevel(
  tx: DbExecutor,
  buildingType: string,
  minLevel: number,
): Promise<number> {
  const rows = await tx
    .select({ n: count() })
    .from(playerBuildings)
    .where(and(eq(playerBuildings.buildingType, buildingType), gte(playerBuildings.level, minLevel)));
  return toCount(rows);
}

async function readPersonalAmuletPieces(tx: DbExecutor, playerId: string): Promise<number> {
  const t = getWp10Tables();
  const rows = await tx
    .select({ n: count() })
    .from(t.wp10Amulets)
    .where(
      and(
        eq(t.wp10Amulets.playerId, playerId),
        gte(t.wp10Amulets.quality, 4),
        isNotNull(t.wp10Amulets.equippedHeroId),
      ),
    );
  return toCount(rows);
}

async function readPersonalGemPieces(tx: DbExecutor, playerId: string): Promise<number> {
  const t = getWp10Tables();
  const rows = await tx
    .select({ n: count() })
    .from(t.wp10Gems)
    .where(
      and(
        eq(t.wp10Gems.playerId, playerId),
        gte(t.wp10Gems.quality, 4),
        isNotNull(t.wp10Gems.equippedAmuletId),
        isNotNull(t.wp10Gems.socketIndex),
      ),
    );
  return toCount(rows);
}

async function readPersonalBuildingLevel(
  tx: DbExecutor,
  playerId: string,
  buildingType: string,
): Promise<number> {
  const rows = await tx
    .select({ lv: playerBuildings.level })
    .from(playerBuildings)
    .where(and(eq(playerBuildings.playerId, playerId), eq(playerBuildings.buildingType, buildingType)));
  return rows.reduce((max, row) => Math.max(max, Number(row.lv ?? 0)), 0);
}

async function readSelfSnapshot(
  tx: DbExecutor,
  playerId: string,
  rules: ClubGrouponRules,
): Promise<SelfSnapshot> {
  const playerRows = await tx
    .select({ vipLevel: players.vipLevel })
    .from(players)
    .where(eq(players.id, playerId))
    .limit(1);
  const vipLevel = Number(playerRows[0]?.vipLevel ?? 0);

  const mingyueRows = await tx
    .select({ n: count() })
    .from(playerHeroes)
    .where(
      and(
        eq(playerHeroes.playerId, playerId),
        eq(playerHeroes.templateId, rules.mingyueHeroTemplateId),
      ),
    );
  const hasMingyue = toCount(mingyueRows) > 0;

  const spiritRows = await tx
    .select({ tier: playerSpiritState.tier })
    .from(playerSpiritState)
    .where(eq(playerSpiritState.playerId, playerId))
    .limit(1);
  const spiritTier = Number(spiritRows[0]?.tier ?? 1);

  return {
    vipLevel,
    hasMingyue,
    amuletPieces: await readPersonalAmuletPieces(tx, playerId),
    gemPieces: await readPersonalGemPieces(tx, playerId),
    spiritTier,
    treeLevel: await readPersonalBuildingLevel(tx, playerId, rules.buildingTypeForTree),
    shopLevel: await readPersonalBuildingLevel(tx, playerId, rules.buildingTypeForShop),
  };
}

async function readWorldCounts(
  tx: DbExecutor,
  templates: readonly GrouponTemplateLike[],
  rules: ClubGrouponRules,
): Promise<WorldCounts> {
  const spiritNeeds = new Set<number>();
  const treeNeeds = new Set<number>();
  const shopNeeds = new Set<number>();
  for (const row of templates) {
    if (row.grouponType === 5) spiritNeeds.add(row.selfNeedNum);
    if (row.grouponType === 6) treeNeeds.add(Math.max(1, row.selfNeedNum));
    if (row.grouponType === 7) shopNeeds.add(Math.max(1, row.selfNeedNum));
  }

  const spiritByNeed = new Map<number, number>();
  for (const tier of spiritNeeds) spiritByNeed.set(tier, await countSpiritByTier(tx, tier));

  const treeByNeed = new Map<number, number>();
  for (const lv of treeNeeds) {
    treeByNeed.set(lv, await countBuildingsByLevel(tx, rules.buildingTypeForTree, lv));
  }

  const shopByNeed = new Map<number, number>();
  for (const lv of shopNeeds) {
    shopByNeed.set(lv, await countBuildingsByLevel(tx, rules.buildingTypeForShop, lv));
  }

  return {
    vip: await countVipPlayers(tx),
    mingyue: await countMingyuePlayers(tx, rules.mingyueHeroTemplateId),
    amuletPieces: await countAmuletPieces(tx),
    gemPieces: await countGemPieces(tx),
    spiritByNeed,
    treeByNeed,
    shopByNeed,
  };
}

function resolveServerCurrent(row: GrouponTemplateLike, world: WorldCounts): number {
  switch (row.grouponType) {
    case 1:
      return world.vip;
    case 2:
      return world.mingyue;
    case 3:
      return world.amuletPieces;
    case 4:
      return world.gemPieces;
    case 5:
      return world.spiritByNeed.get(row.selfNeedNum) ?? 0;
    case 6:
      return world.treeByNeed.get(Math.max(1, row.selfNeedNum)) ?? 0;
    case 7:
      return world.shopByNeed.get(Math.max(1, row.selfNeedNum)) ?? 0;
    default:
      return 0;
  }
}

function resolveSelfView(
  row: GrouponTemplateLike,
  self: SelfSnapshot,
  spiritBeastNames: Readonly<Record<string, string>>,
): { selfDone: boolean; selfLabel: string; selfCurrentText: string } {
  if (row.spectator) {
    return { selfDone: true, selfLabel: '全服共享福利', selfCurrentText: '无个人门槛' };
  }
  switch (row.grouponType) {
    case 1:
      return {
        selfDone: self.vipLevel > 0,
        selfLabel: '个人身份：VIP',
        selfCurrentText: self.vipLevel > 0 ? '已成为' : '未成为VIP',
      };
    case 2:
      return {
        selfDone: self.hasMingyue,
        selfLabel: '明月仙子(SP)',
        selfCurrentText: self.hasMingyue ? '已招募明月仙子(SP)' : '未招募明月仙子(SP)',
      };
    case 3: {
      const need = Math.max(0, row.selfNeedNum);
      return {
        selfDone: self.amuletPieces >= need,
        selfLabel: '已镶嵌紫护符',
        selfCurrentText: `${Math.min(self.amuletPieces, need)}/${need}`,
      };
    }
    case 4: {
      const need = Math.max(0, row.selfNeedNum);
      return {
        selfDone: self.gemPieces >= need,
        selfLabel: '已镶嵌紫宝石',
        selfCurrentText: `${Math.min(self.gemPieces, need)}/${need}`,
      };
    }
    case 5: {
      const need = Math.max(1, row.selfNeedNum);
      const beastName = spiritBeastNames[String(need)] ?? `${need}阶灵兽`;
      const done = self.spiritTier >= need;
      return {
        selfDone: done,
        selfLabel: `灵兽：${beastName}`,
        selfCurrentText: done ? '已拥有' : '未拥有',
      };
    }
    case 6: {
      const need = Math.max(1, row.selfNeedNum);
      const done = self.treeLevel >= need;
      return {
        selfDone: done,
        selfLabel: '灵泉（灵气树）扩建',
        selfCurrentText: done
          ? '已扩建达标'
          : self.treeLevel > 0
            ? `当前 Lv.${self.treeLevel}（需 Lv.${need}）`
            : '未扩建',
      };
    }
    case 7: {
      const need = Math.max(1, row.selfNeedNum);
      const done = self.shopLevel >= need;
      return {
        selfDone: done,
        selfLabel: '钱庄（商铺）扩建',
        selfCurrentText: done
          ? '已扩建达标'
          : self.shopLevel > 0
            ? `当前 Lv.${self.shopLevel}（需 Lv.${need}）`
            : '未扩建',
      };
    }
    default:
      return { selfDone: false, selfLabel: '个人条件', selfCurrentText: '未满足' };
  }
}

/**
 * 活动窗口文案（原版 texts 21437「{0}月{1}日5点——{2}月{3}日5点」）。
 * 日期一律按 UTC+8 日历取分量（与 getUtc8BusinessDayKey 的业务日口径一致），不依赖服务器本地时区。
 * ref: 任务单 T7-E71 §4B-3 窗口规则（origin 模式 3 天周期，type 5 偏移 +3 天；开服日 05:00 起算）。
 */
function formatGrouponWindowText(windowStartMs: number, windowEndMs: number): string {
  const toUtc8MonthDay = (ms: number): { month: number; day: number } => {
    const d = new Date(ms + 8 * 3_600_000);
    return { month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  };
  const start = toUtc8MonthDay(windowStartMs);
  const end = toUtc8MonthDay(windowEndMs);
  return `${start.month}月${start.day}日5点——${end.month}月${end.day}日5点`;
}

export function resolveGrouponScheduleText(
  nowMs: number,
  openServerTimeMs: number,
  mode: GrouponScheduleMode,
): string {
  if (mode === 'all_open' || openServerTimeMs <= 0) {
    return '福利活动长期开放中（每档奖励每位主公限领一次）';
  }
  const window = resolveGrouponWindow(nowMs, openServerTimeMs, 1, 'origin');
  if (window.windowEndMs === null) return '福利活动长期开放中（每档奖励每位主公限领一次）';
  return `本期活动时间：${formatGrouponWindowText(window.windowStartMs, window.windowEndMs)}`;
}

function buildRulesText(minPlayerLevel: number): string {
  return [
    `【活动规则】主公达到 Lv.${minPlayerLevel} 后开启俱乐部福利会，每档奖励每位主公终身限领一次。`,
    '【福利类别】VIP福利、明月仙子、紫护符福利、紫宝石福利、灵兽福利、灵气树福利、商铺福利共七类。',
    '【个人进阶档】全服进度达成且个人条件（成为VIP、招募明月仙子、镶嵌足量紫护符或紫宝石、拥有对应阶灵兽、扩建灵泉或钱庄）达标后方可领取。',
    '【全服共享档】无个人门槛，全服进度达成后所有主公均可领取。',
  ].join('\n');
}

/* -------------------------------------------------------------------------- */
/* 3. 状态读取                                                                */
/* -------------------------------------------------------------------------- */

interface ClaimRowLike {
  readonly templateId: number;
  readonly awardType: number;
  readonly awardParam: number;
}

function buildTabs(
  templates: readonly GrouponTemplateLike[],
  claimsByTemplate: ReadonlyMap<number, ClaimRowLike>,
  world: WorldCounts,
  self: SelfSnapshot,
  rules: ClubGrouponRules,
  nowMs: number,
  openServerTimeMs: number,
  spiritBeastNames: Readonly<Record<string, string>>,
): ClubGrouponStateResponse['tabs'] {
  return GROUPON_TYPES.map((grouponType) => {
    const meta = CLUB_GROUPON_TAB_META[grouponType as keyof typeof CLUB_GROUPON_TAB_META];
    const rows = templates
      .filter((row) => row.grouponType === grouponType)
      .slice()
      .sort((a, b) => a.id - b.id);
    const items = rows.map((row) => {
      const serverCurrent = resolveServerCurrent(row, world);
      const serverDone = serverCurrent >= row.needNum;
      const selfView = resolveSelfView(row, self, spiritBeastNames);
      const claimed = claimsByTemplate.has(row.id);
      const windowOpen = resolveGrouponWindow(
        nowMs,
        openServerTimeMs,
        row.grouponType,
        rules.scheduleMode,
      ).open;
      const canClaim = isGrouponItemClaimable({
        spectator: row.spectator,
        serverDone,
        selfDone: selfView.selfDone,
        claimed,
        windowOpen,
      });
      const buttonLabel = grouponButtonLabel({
        claimed,
        canClaim,
        windowOpen,
        serverDone,
        selfDone: selfView.selfDone,
        spectator: row.spectator,
      });
      return {
        templateId: row.id,
        rank: row.rank,
        awardType: row.awardType,
        awardParam: row.awardParam,
        rewardLabel: clubAwardLabel(row.awardType, row.awardParam),
        needNum: row.needNum,
        selfNeedNum: row.selfNeedNum,
        spectator: row.spectator,
        serverCurrent,
        serverDone,
        selfLabel: selfView.selfLabel,
        selfCurrentText: selfView.selfCurrentText,
        selfDone: selfView.selfDone,
        claimed,
        canClaim,
        buttonLabel,
        windowOpen,
      };
    });
    const first = rows[0];
    const serverValue =
      first === undefined ? 0 : resolveServerCurrent(first, world);
    return {
      grouponType,
      title: meta?.title ?? `福利${grouponType}`,
      description: meta?.description ?? '',
      serverValue,
      items,
    };
  }).filter((tab) => tab.items.length > 0);
  // ref: ClubGrouponTabSchema.items min(1) + T7-E71：legacy 种子仅 1~4 类 11 档，无档位的页签不输出
}

export async function getClubGrouponState(
  ctx: AppContext,
  playerId: string,
): Promise<ClubGrouponStateResponse> {
  await ensureWave7ClubGrouponSchema(ctx.db);
  await ensureWp10Schema(ctx.db);
  const seed: ClubGrouponSeed = await loadWave7Seed(
    ctx.tables.dir,
    'wave7-club-groupon.json',
    ClubGrouponSeedSchema,
  );
  const nowMs = ctx.now();
  const edition = seed.activeEdition;
  const templates = (edition === 'new' ? seed.newTemplates : seed.legacyTemplates).slice();
  const openServerTimeMs = Number(ctx.serverOpenTime ?? 0);

  const result = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) {
      throw appError('NOT_FOUND', '玩家不存在');
    }
    const playerLevel = Number(player.level ?? 1);
    if (playerLevel < seed.rules.minPlayerLevel) {
      // ref: 任务卡 T7-E71 §4B-1 / gameplay-unlock.ts 统一 403 门槛语义
      throw new AppError(
        'PREREQUISITE_NOT_MET',
        `主公达到 Lv.${seed.rules.minPlayerLevel} 解锁俱乐部福利会（当前 Lv.${playerLevel}）`,
        403,
        {
          requiredLevel: seed.rules.minPlayerLevel,
          currentLevel: playerLevel,
        },
      );
    }

    const claimsTable = getWave7ClubGrouponTables();
    const claimRows = await tx
      .select()
      .from(claimsTable.wave7ClubGrouponClaims)
      .where(eq(claimsTable.wave7ClubGrouponClaims.playerId, playerId));
    const claimsByTemplate = new Map<number, ClaimRowLike>();
    for (const row of claimRows) {
      claimsByTemplate.set(Number(row.templateId), {
        templateId: Number(row.templateId),
        awardType: Number(row.awardType),
        awardParam: Number(row.awardParam),
      });
    }

    const world = await readWorldCounts(tx, templates, seed.rules);
    const self = await readSelfSnapshot(tx, playerId, seed.rules);
    const tabs = buildTabs(
      templates,
      claimsByTemplate,
      world,
      self,
      seed.rules,
      nowMs,
      openServerTimeMs,
      seed.spiritBeastNames,
    );

    return ClubGrouponStateResponseSchema.parse({
      unlocked: true,
      requiredLevel: seed.rules.minPlayerLevel,
      currentLevel: playerLevel,
      edition,
      scheduleMode: seed.rules.scheduleMode,
      scheduleBannerText: resolveGrouponScheduleText(
        nowMs,
        openServerTimeMs,
        seed.rules.scheduleMode,
      ),
      rulesText: buildRulesText(seed.rules.minPlayerLevel),
      tabs,
      serverTimeMs: nowMs,
    });
  });

  return result;
}

/* -------------------------------------------------------------------------- */
/* 4. 领取奖励                                                                */
/* -------------------------------------------------------------------------- */

export interface ClubGrouponClaimResult {
  readonly ok: true;
  readonly templateId: number;
  readonly claimed: boolean;
  readonly alreadyClaimed: boolean;
  readonly rewardLabels: string[];
  readonly message: string;
}

export async function claimClubGrouponAward(
  ctx: AppContext,
  playerId: string,
  input: { templateId: number; requestId: string },
): Promise<ClubGrouponClaimResult> {
  await ensureWave7ClubGrouponSchema(ctx.db);
  await ensureWp10Schema(ctx.db);
  const seed: ClubGrouponSeed = await loadWave7Seed(
    ctx.tables.dir,
    'wave7-club-groupon.json',
    ClubGrouponSeedSchema,
  );
  const nowMs = ctx.now();
  const edition = seed.activeEdition;
  const templates = edition === 'new' ? seed.newTemplates : seed.legacyTemplates;
  const openServerTimeMs = Number(ctx.serverOpenTime ?? 0);

  const result = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 锁玩家行，串行化同一主公积分领取，防并发双发
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) {
      throw appError('NOT_FOUND', '玩家不存在');
    }
    const playerLevel = Number(player.level ?? 1);
    if (playerLevel < seed.rules.minPlayerLevel) {
      throw new AppError(
        'PREREQUISITE_NOT_MET',
        `主公达到 Lv.${seed.rules.minPlayerLevel} 解锁俱乐部福利会（当前 Lv.${playerLevel}）`,
        403,
        {
          requiredLevel: seed.rules.minPlayerLevel,
          currentLevel: playerLevel,
        },
      );
    }

    const claimsTable = getWave7ClubGrouponTables();
    const existingRows = await tx
      .select()
      .from(claimsTable.wave7ClubGrouponClaims)
      .where(
        and(
          eq(claimsTable.wave7ClubGrouponClaims.playerId, playerId),
          eq(claimsTable.wave7ClubGrouponClaims.templateId, input.templateId),
        ),
      )
      .limit(1);
    const existing = existingRows[0];
    if (existing) {
      const label = clubAwardLabel(Number(existing.awardType), Number(existing.awardParam));
      return {
        ok: true as const,
        templateId: Number(existing.templateId),
        claimed: true,
        alreadyClaimed: true,
        rewardLabels: [label],
        message: '该档奖励已领取过，每位主公限领一次',
      };
    }

    const row = templates.find((item) => item.id === input.templateId);
    if (!row) {
      throw appError('NOT_FOUND', '该奖励档位不存在或未在当前福利版本开放', {
        templateId: input.templateId,
      });
    }

    const window = resolveGrouponWindow(
      nowMs,
      openServerTimeMs,
      row.grouponType,
      seed.rules.scheduleMode,
    );
    if (!window.open) {
      throw appError('CONFLICT', '当前不在该福利活动开放时间内');
    }

    const world = await readWorldCounts(tx, templates, seed.rules);
    const serverCurrent = resolveServerCurrent(row, world);
    if (serverCurrent < row.needNum) {
      throw appError(
        'CONFLICT',
        `全服进度尚未达成（当前 ${serverCurrent}/${row.needNum}），暂不能领取该奖励`,
        { reason: 'SERVER_TARGET_NOT_MET', serverCurrent, needNum: row.needNum },
      );
    }
    const self = await readSelfSnapshot(tx, playerId, seed.rules);
    const selfView = resolveSelfView(row, self, seed.spiritBeastNames);
    if (!row.spectator && !selfView.selfDone) {
      throw appError('PREREQUISITE_NOT_MET', clubSelfFailMessage(row.grouponType), {
        reason: 'SELF_TARGET_NOT_MET',
        grouponType: row.grouponType,
      });
    }

    await grantClubAward(repos, ctx.tables, playerId, row.awardType, row.awardParam, nowMs);

    await tx.insert(claimsTable.wave7ClubGrouponClaims).values({
      playerId,
      templateId: row.id,
      templateScope: edition,
      awardType: row.awardType,
      awardParam: row.awardParam,
      claimedAt: nowMs,
    });

    const label = clubAwardLabel(row.awardType, row.awardParam);
    return {
      ok: true as const,
      templateId: row.id,
      claimed: true,
      alreadyClaimed: false,
      rewardLabels: [label],
      message: `领取成功：${label}`,
    };
  });

  return result;
}
