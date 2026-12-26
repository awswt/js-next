/**
 * R3-C Ch.25：科技树研究闭环（配置驱动 + 兵书残卷消耗 + 统一响应）。
 *
 * - 状态视图：按表返回全部科技节点（可筛选分支），带当前等级、下一级消耗（铜钱/灵气/兵书残卷）、
 *   前置未满足项、队列状态与可研究判定。
 * - 研究：先做与 wp10 权威服务完全一致的前置/队列/等级校验，再校验并原子扣减兵书残卷，
 *   随后委托 wp10 `researchTechNode` 完成铜钱/灵气扣费、入队或立即生效，
 *   最终返回最新状态（响应由共享 Zod Schema 校验）。
 */
import {
  buildTechNodeView,
  checkTechNodeUpgrade,
  getTechLevelCost,
  getTechLevelScrollCost,
  getTechNodeLevelInfo,
  listTechBranches,
  type R3cTechBlockedReason,
  type R3cTechBranchView,
  type R3cTechNodeView,
  type R3cTechQueueEntryView,
  type R3cTechResearchResponse,
  type R3cTechStateResponse,
  type Wp10Tables,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { loadWp10Seed, researchTechNode } from './wp10-equipment-tech.js';

interface PersistedQueueEntry {
  nodeId: number;
  targetLevel: number;
  startedAt: number;
  finishAt: number;
}

/** 轻量解析 wp10 研究队列（与 wp10 权威服务的 Wp10TechQueueEntry 同构）。 */
function parseQueueJson(raw: string | null | undefined): PersistedQueueEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: PersistedQueueEntry[] = [];
    for (const item of parsed) {
      if (item === null || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const nodeId = Number(row.nodeId);
      const targetLevel = Number(row.targetLevel);
      const startedAt = Number(row.startedAt);
      const finishAt = Number(row.finishAt);
      if (![nodeId, targetLevel, startedAt, finishAt].every((value) => Number.isFinite(value))) continue;
      out.push({
        nodeId: Math.floor(nodeId),
        targetLevel: Math.max(1, Math.floor(targetLevel)),
        startedAt: Math.floor(startedAt),
        finishAt: Math.floor(finishAt),
      });
    }
    return out;
  } catch {
    return [];
  }
}

interface TechProjection {
  /** 结算到期队列条目后的节点等级（key = String(nodeId)）。 */
  levels: Record<string, number>;
  /** 仍在计时中的队列条目。 */
  queue: PersistedQueueEntry[];
  queueSlots: number;
}

/** 读取并投影科技等级：到期未结算的队列条目按 wp10 结算规则折算为已达成等级。 */
async function loadTechProjection(
  repos: Repositories,
  wp10: Wp10Tables,
  playerId: string,
  now: number,
): Promise<TechProjection> {
  const [nodeRows, stateRow] = await Promise.all([
    repos.wp10.techNodes.listByPlayer(playerId),
    repos.wp10.techState.findByPlayer(playerId),
  ]);
  const levels: Record<string, number> = {};
  for (const row of nodeRows) {
    if (row.level > 0) levels[String(row.nodeId)] = row.level;
  }
  const all = parseQueueJson(stateRow?.queueJson);
  const active: PersistedQueueEntry[] = [];
  for (const entry of all) {
    if (entry.finishAt > now) {
      active.push(entry);
      continue;
    }
    const template = wp10.tech_tree_node_templates.find((node) => node.id === entry.nodeId);
    if (!template) continue;
    const current = levels[String(entry.nodeId)] ?? 0;
    const next = Math.min(template.max_tech_point, Math.max(current, entry.targetLevel));
    if (next > current) levels[String(entry.nodeId)] = next;
  }
  return { levels, queue: active, queueSlots: Math.max(1, stateRow?.queueSlots ?? 1) };
}

async function loadScrolls(repos: Repositories, playerId: string): Promise<number> {
  const row = await repos.wp8.bookCopy.findByPlayerId(playerId);
  return Math.max(0, Math.floor(row?.scrolls ?? 0));
}

function describeMissingResources(
  player: { copper: number; spirit: number },
  scrolls: number,
  cost: { copper: number; spirit: number; scrolls: number },
): string | null {
  const missing: string[] = [];
  if (cost.copper > player.copper) missing.push(`铜钱（需要 ${cost.copper}，当前 ${player.copper}）`);
  if (cost.spirit > player.spirit) missing.push(`灵气（需要 ${cost.spirit}，当前 ${player.spirit}）`);
  if (cost.scrolls > scrolls) missing.push(`兵书残卷（需要 ${cost.scrolls} 卷，当前 ${scrolls} 卷）`);
  return missing.length > 0 ? `资源不足：${missing.join('、')}` : null;
}

export interface R3cTechStateQuery {
  /** 仅返回某一分支的节点（省略/null 表示全部分支）。 */
  branch?: number | null;
}

/**
 * 科技树状态视图（全部节点或单分支），供「科技树」面板与研究前预览使用。
 */
export async function getR3cTechState(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
  query: R3cTechStateQuery = {},
): Promise<R3cTechStateResponse> {
  const seed = await loadWp10Seed(tables.dir);
  const wp10 = seed.tables;
  const player = await repos.players.findById(playerId);
  const playerLevel = Math.max(0, Math.floor(player?.level ?? 0));
  const projection = await loadTechProjection(repos, wp10, playerId, now);
  const scrolls = await loadScrolls(repos, playerId);
  const summaryBranches = listTechBranches(wp10);
  const branchLabel = new Map(summaryBranches.map((row) => [row.branch, row.label]));
  const templateById = new Map(wp10.tech_tree_node_templates.map((tpl) => [tpl.id, tpl]));
  const queuedNodeIds = new Set(projection.queue.map((entry) => entry.nodeId));

  // 全部分支的研究进度（不受 branch 过滤影响）
  const researchedByBranch = new Map<number, number>();
  let researchedNodes = 0;
  let totalLevels = 0;
  for (const [key, level] of Object.entries(projection.levels)) {
    if (level <= 0) continue;
    const template = templateById.get(Number(key));
    if (!template) continue;
    const capped = Math.min(template.max_tech_point, Math.max(0, Math.floor(level)));
    if (capped <= 0) continue;
    researchedNodes += 1;
    totalLevels += capped;
    researchedByBranch.set(template.tech_type, (researchedByBranch.get(template.tech_type) ?? 0) + 1);
  }

  const branchFilter = query.branch ?? null;
  const templates = wp10.tech_tree_node_templates
    .filter((tpl) => branchFilter === null || tpl.tech_type === branchFilter)
    .slice()
    .sort((a, b) => a.tech_type - b.tech_type || a.id_ui - b.id_ui || a.id - b.id);

  const nodes: R3cTechNodeView[] = [];
  for (const tpl of templates) {
    const view = buildTechNodeView(wp10, tpl, projection.levels[String(tpl.id)] ?? 0);
    const label = branchLabel.get(tpl.tech_type) ?? `科技分支 ${tpl.tech_type}`;
    const type = view.primaryType ?? 'unknown';
    const targetLevel = view.currentLevel + 1;
    const info =
      view.currentLevel < view.maxLevel ? getTechNodeLevelInfo(wp10, tpl.id, targetLevel) : null;
    const check = checkTechNodeUpgrade(wp10, {
      nodeId: tpl.id,
      techLevels: projection.levels,
      playerLevel,
    });
    const missingPrerequisiteIds = view.prerequisiteIds.filter(
      (id) => (projection.levels[String(id)] ?? 0) < 1,
    );
    const baseCost = info ? getTechLevelCost(info) : null;
    const nextCost =
      info && baseCost
        ? { copper: baseCost.copper, spirit: baseCost.spirit, scrolls: getTechLevelScrollCost(info) }
        : null;
    const queued = queuedNodeIds.has(tpl.id);

    let blockedReason: R3cTechBlockedReason | null = null;
    let blockedMessage: string | null = null;
    if (!check.ok) {
      blockedReason = check.reason;
      blockedMessage = check.message;
    } else if (queued) {
      blockedReason = 'ALREADY_QUEUED';
      blockedMessage = '该节点已在研究队列中，等待完成后可继续研究';
    } else if (nextCost && player) {
      const missingMessage = describeMissingResources(player, scrolls, nextCost);
      if (missingMessage) {
        blockedReason = 'INSUFFICIENT_RESOURCES';
        blockedMessage = missingMessage;
      }
    }

    nodes.push({
      id: tpl.id,
      branch: tpl.tech_type,
      branchLabel: label,
      name: `${label}·${type}`,
      uiId: view.uiId,
      icon: tpl.icon ?? 0,
      type,
      param: view.primaryParam ?? 0,
      maxLevel: tpl.max_tech_point,
      currentLevel: view.currentLevel,
      reqLevel: typeof tpl.reqlevel === 'number' ? tpl.reqlevel : null,
      prerequisiteIds: view.prerequisiteIds,
      missingPrerequisiteIds,
      queued,
      nextCost,
      cdTimeSec: view.cdTimeSec,
      canResearch: blockedReason === null,
      blockedReason,
      blockedMessage,
    });
  }

  const branches: R3cTechBranchView[] = summaryBranches.map((row) => ({
    branch: row.branch,
    label: row.label,
    nodeCount: row.nodeCount,
    researchedNodes: researchedByBranch.get(row.branch) ?? 0,
  }));

  const queue: R3cTechQueueEntryView[] = projection.queue
    .slice()
    .sort((a, b) => a.finishAt - b.finishAt)
    .map((entry) => ({
      nodeId: entry.nodeId,
      targetLevel: entry.targetLevel,
      startedAt: entry.startedAt,
      finishAt: entry.finishAt,
      remainingMs: Math.max(0, entry.finishAt - now),
    }));

  return {
    playerLevel,
    scrolls,
    queueSlots: projection.queueSlots,
    queue,
    branches,
    nodes,
    totals: { nodeCount: templates.length, researchedNodes, totalLevels },
  };
}

export interface R3cTechResearchInput {
  nodeId: number;
  queue?: boolean;
}

/**
 * 研究一个科技节点：校验前置 → 校验并原子扣减兵书残卷 → 委托 wp10 扣费/入队/立即生效 → 返回新状态。
 * 兵书残卷不足抛 INSUFFICIENT_RESOURCES（不扣铜钱/灵气）；其余校验错误与 wp10 权威服务保持一致。
 */
export async function researchR3cTechNode(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  input: R3cTechResearchInput,
  now: number,
): Promise<R3cTechResearchResponse> {
  const seed = await loadWp10Seed(tables.dir);
  const wp10 = seed.tables;
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const projection = await loadTechProjection(repos, wp10, playerId, now);
  const check = checkTechNodeUpgrade(wp10, {
    nodeId: input.nodeId,
    techLevels: projection.levels,
    playerLevel: player.level,
  });
  if (!check.ok) {
    const code =
      check.reason === 'NOT_FOUND'
        ? 'NOT_FOUND'
        : check.reason === 'MAX_LEVEL' || check.reason === 'NO_LEVEL_INFO'
          ? 'CONFLICT'
          : 'PREREQUISITE_NOT_MET';
    throw appError(code, check.message, {
      nodeId: input.nodeId,
      reason: check.reason,
      ...(check.missingPrerequisiteIds ? { missingPrerequisiteIds: check.missingPrerequisiteIds } : {}),
      ...(check.reqLevel !== undefined ? { reqLevel: check.reqLevel } : {}),
    });
  }
  if (projection.queue.some((entry) => entry.nodeId === input.nodeId)) {
    throw appError('CONFLICT', '该节点已在研究队列中，等待完成后可继续研究', {
      nodeId: input.nodeId,
      targetLevel: check.targetLevel,
    });
  }
  if (input.queue === true && projection.queue.length >= projection.queueSlots) {
    throw appError('CONFLICT', '科技研究队列已满，可购买队列槽位或清除当前冷却', {
      queueSlots: projection.queueSlots,
      active: projection.queue.length,
    });
  }

  const info = getTechNodeLevelInfo(wp10, input.nodeId, check.targetLevel);
  const scrollCost = getTechLevelScrollCost(info);
  const scrollsNow = await loadScrolls(repos, playerId);
  // 先一次性校验铜钱/灵气/兵书残卷，避免扣了残卷再因铜钱或灵气不足整笔回滚报错不清晰。
  const missingMessage = describeMissingResources(
    { copper: player.copper, spirit: player.spirit },
    scrollsNow,
    { copper: check.cost.copper, spirit: check.cost.spirit, scrolls: scrollCost },
  );
  if (missingMessage) {
    throw appError('INSUFFICIENT_RESOURCES', missingMessage, {
      resource: 'mixed',
      required: { copper: check.cost.copper, spirit: check.cost.spirit, scrolls: scrollCost },
      available: { copper: player.copper, spirit: player.spirit, scrolls: scrollsNow },
      nodeId: input.nodeId,
      targetLevel: check.targetLevel,
    });
  }
  if (scrollCost > 0) {
    const spent = await repos.wp8.bookCopy.trySpendScrolls(playerId, scrollCost, now);
    if (!spent) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `兵书残卷不足：研究该节点第 ${check.targetLevel} 级需要 ${scrollCost} 卷`,
        { resource: 'book_scroll', required: scrollCost, nodeId: input.nodeId, targetLevel: check.targetLevel },
      );
    }
  }

  let outcome;
  try {
    outcome = await researchTechNode(
      repos,
      wp10,
      playerId,
      input.nodeId,
      input.queue === true ? { queue: true } : {},
      now,
    );
  } catch (error) {
    // 委托层失败（如并发扣费不足）：退回已扣的兵书残卷，再抛出原错误。
    if (scrollCost > 0) {
      await repos.wp8.bookCopy.addScrolls(playerId, scrollCost, now).catch(() => undefined);
    }
    throw error;
  }
  const state = await getR3cTechState(repos, tables, playerId, now);
  return {
    state,
    message: outcome.message,
    scrollsSpent: scrollCost,
    ...(outcome.result ? { result: outcome.result } : {}),
  };
}
