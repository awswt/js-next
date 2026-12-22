/**
 * Phase 9.5 WP1/WP2：征战星级奖励、章节附加内容与特殊条件的权威聚合服务。
 *
 * 所有读取均来自 player_campaign + 四张领取/条件追踪表；写入由路由事务统一完成。
 */
import { randomUUID } from 'node:crypto';
import type {
  CampaignBountyView,
  CampaignChapterExtrasResponse,
  CampaignChapterStarSummary,
  CampaignChestView,
  CampaignConditionResult,
  CampaignParityFile,
  CampaignStageExtrasView,
  CampaignStarAwardsResponse,
  CampaignStarAwardView,
  CampaignTroopCondition,
  Reward,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  PlayerCampaignBountyClaimRow,
  PlayerCampaignChestClaimRow,
  PlayerCampaignConditionResultRow,
  PlayerCampaignRow,
} from '../db/schema.js';

const CONDITION_CACHE = new WeakMap<CampaignParityFile, Map<string, CampaignTroopCondition[]>>();

export function getCampaignConditionsByStage(
  parity: CampaignParityFile,
): ReadonlyMap<string, CampaignTroopCondition[]> {
  const cached = CONDITION_CACHE.get(parity);
  if (cached) return cached;
  const map = new Map<string, CampaignTroopCondition[]>();
  for (const condition of parity.specialConditions) {
    if (!condition.stageId) continue;
    const bucket = map.get(condition.stageId);
    if (bucket) bucket.push(condition);
    else map.set(condition.stageId, [condition]);
  }
  CONDITION_CACHE.set(parity, map);
  return map;
}

export function getStageSpecialConditions(
  tables: Pick<LoadedTables, 'campaignParity'>,
  stageId: string,
): readonly CampaignTroopCondition[] {
  return getCampaignConditionsByStage(tables.campaignParity).get(stageId) ?? [];
}

export function rewardDisplayLabel(reward: Reward, tables: Pick<LoadedTables, 'itemsById'>): string {
  if (reward.type === 'ITEM') {
    const itemName = reward.itemId ? tables.itemsById.get(reward.itemId)?.name : undefined;
    return `${itemName ?? reward.itemId ?? '道具'} ×${reward.amount}`;
  }
  const labels: Record<string, string> = {
    COPPER: '铜钱',
    GOLD: '金币',
    SPIRIT: '灵气',
    STAMINA: '粮草',
    FRIENDSHIP: '友情点',
    PLAYER_EXP: '主公经验',
    HERO_EXP: '武将经验',
    VIP_GROWTH: '仙缘成长值',
  };
  return `${labels[reward.type] ?? reward.type} ×${reward.amount}`;
}

function progressStarsByStage(progressRows: readonly PlayerCampaignRow[]): Map<string, number> {
  return new Map(
    progressRows.map((row) => [
      row.stageId,
      Math.max(0, Math.min(3, row.stars)),
    ]),
  );
}

function sumKnownStars(
  tables: Pick<LoadedTables, 'stagesById'>,
  progressRows: readonly PlayerCampaignRow[],
): number {
  let total = 0;
  for (const row of progressRows) {
    if (!tables.stagesById.has(row.stageId)) continue;
    total += Math.max(0, Math.min(3, row.stars));
  }
  return total;
}

export function buildCampaignChapterStars(
  tables: Pick<LoadedTables, 'stages'>,
  progressRows: readonly PlayerCampaignRow[],
): { chapters: CampaignChapterStarSummary[]; totalStars: number; maxStars: number } {
  const progressByStage = new Map(progressRows.map((row) => [row.stageId, row]));
  const byChapter = new Map<number, { chapterName: string; total: number; max: number; cleared: number }>();
  for (const stage of tables.stages) {
    let bucket = byChapter.get(stage.chapter);
    if (!bucket) {
      bucket = { chapterName: stage.chapterName, total: 0, max: 0, cleared: 0 };
      byChapter.set(stage.chapter, bucket);
    }
    bucket.max += 3;
    if (stage.index === 1) bucket.chapterName = stage.chapterName;
    const progress = progressByStage.get(stage.id);
    if (progress) {
      bucket.total += Math.max(0, Math.min(3, progress.stars));
      if (progress.clearedAt !== null) bucket.cleared += 1;
    }
  }
  const chapters = [...byChapter.entries()]
    .sort(([a], [b]) => a - b)
    .map(([chapter, bucket]) => ({
      chapter,
      chapterName: bucket.chapterName,
      earned: bucket.total,
      max: bucket.max,
      clearedStages: bucket.cleared,
      totalStages: Math.round(bucket.max / 3),
    }));
  return {
    chapters,
    totalStars: chapters.reduce((sum, row) => sum + row.earned, 0),
    maxStars: chapters.reduce((sum, row) => sum + row.max, 0),
  };
}

export function buildCampaignStarAwardsResponse(
  tables: Pick<LoadedTables, 'stages' | 'itemsById' | 'campaignParity'>,
  progressRows: readonly PlayerCampaignRow[],
  claimedAwardIds: ReadonlySet<string>,
): CampaignStarAwardsResponse {
  const { chapters, totalStars, maxStars } = buildCampaignChapterStars(tables, progressRows);
  const tableMaxStars = Math.max(
    0,
    ...tables.campaignParity.starAwards.map((award) => award.needStars),
  );
  const awards: CampaignStarAwardView[] = tables.campaignParity.starAwards
    .slice()
    .sort((a, b) => a.needStars - b.needStars || a.sourceId - b.sourceId)
    .map((award) => {
      const claimed = claimedAwardIds.has(award.id);
      return {
        id: award.id,
        sourceId: award.sourceId,
        needStars: award.needStars,
        reward: award.reward,
        label: rewardDisplayLabel(award.reward, tables),
        claimed,
        claimable: !claimed && totalStars >= award.needStars,
        reachableInMainline: award.needStars <= maxStars,
      };
    });
  return {
    totalStars,
    maxStars,
    tableMaxStars,
    claimableCount: awards.filter((award) => award.claimable).length,
    chapters,
    awards,
  };
}

export async function loadCampaignStarAwardsResponse(
  repos: Pick<Repositories, 'campaign' | 'campaignParity'>,
  tables: Pick<LoadedTables, 'stages' | 'itemsById' | 'campaignParity'>,
  playerId: string,
): Promise<CampaignStarAwardsResponse> {
  const [progressRows, claims] = await Promise.all([
    repos.campaign.listByPlayer(playerId),
    repos.campaignParity.listStarClaimsByPlayer(playerId),
  ]);
  return buildCampaignStarAwardsResponse(
    tables,
    progressRows,
    new Set(claims.map((row) => row.awardId)),
  );
}

export function campaignProgressStars(
  tables: Pick<LoadedTables, 'stagesById'>,
  progressRows: readonly PlayerCampaignRow[],
): number {
  return sumKnownStars(tables, progressRows);
}

export interface BuildChapterExtrasInput {
  tables: Pick<
    LoadedTables,
    'stages' | 'stagesById' | 'itemsById' | 'campaignParity'
  >;
  chapter: number;
  progressRows: readonly PlayerCampaignRow[];
  chestClaims: readonly PlayerCampaignChestClaimRow[];
  bountyClaims: readonly PlayerCampaignBountyClaimRow[];
  conditionResults: readonly PlayerCampaignConditionResultRow[];
}

export function buildCampaignChapterExtrasResponse(
  input: BuildChapterExtrasInput,
): CampaignChapterExtrasResponse | null {
  const { tables, chapter, progressRows, chestClaims, bountyClaims, conditionResults } = input;
  const chapterStages = tables.stages
    .filter((stage) => stage.chapter === chapter)
    .slice()
    .sort((a, b) => a.index - b.index);
  if (chapterStages.length === 0) return null;

  const { chapters, totalStars, maxStars } = buildCampaignChapterStars(tables, progressRows);
  const chapterStars = chapters.find((row) => row.chapter === chapter) ?? {
    chapter,
    chapterName: chapterStages[0]!.chapterName,
    earned: 0,
    max: chapterStages.length * 3,
    clearedStages: 0,
    totalStages: chapterStages.length,
  };
  const progressByStage = new Map(progressRows.map((row) => [row.stageId, row]));
  const chapterHasClear = chapterStages.some(
    (stage) => progressByStage.get(stage.id)?.clearedAt != null,
  );

  const chestClaimed = new Set(chestClaims.map((row) => row.chestId));
  const chests: CampaignChestView[] = tables.campaignParity.chests
    .filter((chest) => chest.chapter === chapter)
    .slice()
    .sort((a, b) => a.chestIndex - b.chestIndex || a.sourceId - b.sourceId)
    .map((chest) => {
      const claimed = chestClaimed.has(chest.id);
      return {
        id: chest.id,
        sourceId: chest.sourceId,
        chapter: chest.chapter,
        chestIndex: chest.chestIndex,
        name: chest.name,
        kind: chest.kind,
        rewards: chest.rewards,
        claimed,
        claimable: !claimed && chapterHasClear,
      };
    });

  const bountyClaimed = new Set(bountyClaims.map((row) => row.bountyId));
  const bounties: CampaignBountyView[] = tables.campaignParity.bounties
    .filter((bounty) => bounty.chapter === chapter)
    .slice()
    .sort((a, b) => a.sourceId - b.sourceId)
    .map((bounty) => {
      const claimed = bountyClaimed.has(bounty.id);
      const progress = progressByStage.get(bounty.stageId);
      return {
        id: bounty.id,
        sourceId: bounty.sourceId,
        chapter: bounty.chapter,
        stageId: bounty.stageId,
        description: bounty.description,
        reward: bounty.reward,
        claimed,
        claimable: !claimed && progress?.clearedAt != null,
      };
    });

  const resultByCondition = new Map(
    conditionResults.map((row) => [`${row.stageId}:${row.conditionId}`, row]),
  );
  const conditionsByStage = getCampaignConditionsByStage(tables.campaignParity);
  const stageExtras: CampaignStageExtrasView[] = chapterStages.map((stage) => {
    const progress = progressByStage.get(stage.id);
    const conditions = (conditionsByStage.get(stage.id) ?? []).map((condition) => {
      const result = resultByCondition.get(`${stage.id}:${condition.id}`);
      return {
        conditionId: condition.id,
        kind: condition.kind,
        description: condition.description,
        param0: condition.param0,
        met: result?.met ?? false,
        attempts: result?.attempts ?? 0,
        lastEvaluatedAt: result?.lastEvaluatedAt ?? null,
      };
    });
    return {
      stageId: stage.id,
      stageName: stage.name,
      stageIndex: stage.index,
      difficulty: stage.difficulty,
      cleared: progress?.clearedAt != null,
      stars: Math.max(0, Math.min(3, progress?.stars ?? 0)),
      conditions,
    };
  });

  return {
    chapter,
    chapterName: chapterStages[0]!.chapterName,
    stars: { earned: chapterStars.earned, max: chapterStars.max },
    totalStars,
    maxStars,
    chests,
    bounties,
    stageExtras,
  };
}

export async function loadCampaignChapterExtrasResponse(
  repos: Pick<Repositories, 'campaign' | 'campaignParity'>,
  tables: BuildChapterExtrasInput['tables'],
  playerId: string,
  chapter: number,
): Promise<CampaignChapterExtrasResponse | null> {
  const [progressRows, chestClaims, bountyClaims, conditionResults] = await Promise.all([
    repos.campaign.listByPlayer(playerId),
    repos.campaignParity.listChestClaimsByPlayer(playerId),
    repos.campaignParity.listBountyClaimsByPlayer(playerId),
    repos.campaignParity.listConditionResultsByPlayer(playerId),
  ]);
  return buildCampaignChapterExtrasResponse({
    tables,
    chapter,
    progressRows,
    chestClaims,
    bountyClaims,
    conditionResults,
  });
}

export async function persistCampaignConditionResults(
  repos: Pick<Repositories, 'campaignParity'>,
  playerId: string,
  stageId: string,
  results: readonly CampaignConditionResult[],
  now: number,
): Promise<void> {
  for (const result of results) {
    const existing = await repos.campaignParity.findConditionResult(
      playerId,
      stageId,
      result.conditionId,
    );
    if (existing) {
      await repos.campaignParity.updateConditionResult(existing.id, {
        met: existing.met || result.met,
        attempts: existing.attempts + 1,
        firstMetAt: existing.firstMetAt ?? (result.met ? now : null),
        lastEvaluatedAt: now,
        updatedAt: now,
      });
    } else {
      await repos.campaignParity.createConditionResult({
        id: randomUUID(),
        playerId,
        stageId,
        conditionId: result.conditionId,
        met: result.met,
        attempts: 1,
        firstMetAt: result.met ? now : null,
        lastEvaluatedAt: now,
        updatedAt: now,
      });
    }
  }
}

export function awardedStarsWithConditions(rawStars: number, allConditionsMet: boolean): number {
  const safeRaw = Math.max(0, Math.min(3, Math.round(rawStars)));
  if (safeRaw === 0) return 0;
  return allConditionsMet ? safeRaw : Math.min(safeRaw, 1);
}
