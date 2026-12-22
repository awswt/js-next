/**
 * Phase 7 WT-2 权威服务端逻辑：神器铸造/升阶/佩戴、宝石镶嵌/合成/套装激活、符文合成与装配。
 *
 * 所有资源校验、扣减与状态变更均在调用方事务内完成，前端仅提交意图。
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PlayerStateResponse, Quality, Reward } from '@js/shared';
import {
  P7TablesDataSchema,
  compareP7Quality,
  computeArtifactGemRuneBonuses,
  createP7TableLookup,
  doesHeroSatisfyGemSuit,
  type P7ArtifactInstance,
  type P7ComputedBonusSummary,
  type P7Cost,
  type P7GemInstance,
  type P7HeroActiveSuit,
  type P7HeroBonusEntry,
  type P7MutationResponse,
  type P7PlayerState,
  type P7RuneInstance,
  type P7TablesData,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import {
  createP7Repositories,
  type P7ArtifactRow,
  type P7GemRow,
  type P7Repositories,
  type P7RuneRow,
} from '../db/p7-artifact-gem.schema.js';
import type { Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { settlePlayerState } from './player-state.js';

const DEFAULT_P7_TABLES_PATH = path.resolve(SERVER_ROOT, '../../data/tables/seed/p7-artifact-gem-rune.json');
const MAX_ARTIFACTS_PER_PLAYER = 200;
const MAX_GEMS_PER_PLAYER = 400;
const MAX_RUNES_PER_PLAYER = 400;

const cachedTablesByPath = new Map<string, P7TablesData>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export async function loadP7Tables(tablesDir?: string): Promise<P7TablesData> {
  const envPath = process.env.P7_TABLES_FILE?.trim();
  const candidateInDir = tablesDir ? path.join(tablesDir, 'p7-artifact-gem-rune.json') : null;
  const resolved = envPath
    ? path.resolve(envPath)
    : candidateInDir && existsSync(candidateInDir)
      ? candidateInDir
      : DEFAULT_P7_TABLES_PATH;

  const cached = cachedTablesByPath.get(resolved);
  if (cached) return cached;

  const raw = await readFile(resolved, 'utf8');
  const parsed = P7TablesDataSchema.parse(JSON.parse(raw) as unknown);
  const frozen = deepFreeze(parsed);
  cachedTablesByPath.set(resolved, frozen);
  return frozen;
}

function toArtifactInstance(row: P7ArtifactRow): P7ArtifactInstance {
  return {
    id: row.id,
    templateId: row.templateId,
    level: row.level,
    forgeTier: row.forgeTier,
    equippedHeroId: row.equippedHeroId,
  };
}

function toGemInstance(row: P7GemRow): P7GemInstance {
  return {
    id: row.id,
    templateId: row.templateId,
    level: row.level,
    equippedHeroId: row.equippedHeroId,
    socketIndex: row.socketIndex,
  };
}

function toRuneInstance(row: P7RuneRow): P7RuneInstance {
  return {
    id: row.id,
    templateId: row.templateId,
    runeType: row.runeType,
    rank: row.rank,
    equippedHeroId: row.equippedHeroId,
    slotIndex: row.slotIndex,
  };
}

function costToRewards(cost: P7Cost): Reward[] {
  const out: Reward[] = [];
  if (cost.copper > 0) out.push({ type: 'COPPER', amount: cost.copper });
  if (cost.spirit > 0) out.push({ type: 'SPIRIT', amount: cost.spirit });
  return out;
}

/** 所有写事务的第一条查询：先独占玩家行，再读取库存、等级和耗材做业务校验。 */
async function lockPlayerForP7Mutation(repos: Repositories, playerId: string): Promise<void> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
}

async function chargeP7Cost(
  repos: Repositories,
  playerId: string,
  cost: P7Cost,
  now: number,
): Promise<Reward[]> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  if (cost.copper > player.copper) {
    throw appError(
      'INSUFFICIENT_RESOURCES',
      `铜钱不足（需要 ${cost.copper}，当前 ${player.copper}）`,
      { resource: '铜钱', required: cost.copper, available: player.copper },
    );
  }
  if (cost.spirit > player.spirit) {
    throw appError(
      'INSUFFICIENT_RESOURCES',
      `灵玉不足（需要 ${cost.spirit}，当前 ${player.spirit}）`,
      { resource: '灵玉', required: cost.spirit, available: player.spirit },
    );
  }

  if (cost.copper > 0 || cost.spirit > 0) {
    await repos.players.update(playerId, {
      copper: player.copper - cost.copper,
      spirit: player.spirit - cost.spirit,
      updatedAt: now,
    });
  }
  return costToRewards(cost);
}

async function assertHeroOwned(repos: Repositories, playerId: string, heroId: string): Promise<void> {
  const hero = await repos.heroes.findById(heroId);
  if (!hero || hero.playerId !== playerId) {
    throw appError('HERO_NOT_OWNED', '目标武将不属于当前玩家');
  }
}

export async function buildP7PlayerState(
  exec: DbExecutor,
  repos: Repositories,
  p7Tables: P7TablesData,
  playerId: string,
  p7Repos: P7Repositories = createP7Repositories(exec),
): Promise<P7PlayerState> {
  const [heroRows, artifactRows, gemRows, runeRows, suitRows] = await Promise.all([
    repos.heroes.listByPlayer(playerId),
    p7Repos.artifacts.listByPlayer(playerId),
    p7Repos.gems.listByPlayer(playerId),
    p7Repos.runes.listByPlayer(playerId),
    p7Repos.gemSuits.listByPlayer(playerId),
  ]);

  const artifacts = artifactRows.map(toArtifactInstance);
  const gems = gemRows.map(toGemInstance);
  const runes = runeRows.map(toRuneInstance);
  const heroActiveSuits: P7HeroActiveSuit[] = suitRows.map((row) => ({
    heroId: row.heroId,
    activeSuitId: row.activeSuitId,
  }));

  const suitByHero = new Map(heroActiveSuits.map((s) => [s.heroId, s.activeSuitId]));
  const artifactByHero = new Map<string, P7ArtifactInstance>();
  for (const art of artifacts) {
    if (art.equippedHeroId) artifactByHero.set(art.equippedHeroId, art);
  }

  const gemsByHero = new Map<string, P7GemInstance[]>();
  for (const gem of gems) {
    if (!gem.equippedHeroId) continue;
    const list = gemsByHero.get(gem.equippedHeroId) ?? [];
    list.push(gem);
    gemsByHero.set(gem.equippedHeroId, list);
  }

  const runesByHero = new Map<string, P7RuneInstance[]>();
  for (const rune of runes) {
    if (!rune.equippedHeroId) continue;
    const list = runesByHero.get(rune.equippedHeroId) ?? [];
    list.push(rune);
    runesByHero.set(rune.equippedHeroId, list);
  }

  const heroBonuses: P7HeroBonusEntry[] = heroRows.map((hero) => ({
    heroId: hero.id,
    summary: computeArtifactGemRuneBonuses({
      tables: p7Tables,
      artifact: artifactByHero.get(hero.id) ?? null,
      gems: gemsByHero.get(hero.id) ?? [],
      activeSuitId: suitByHero.get(hero.id) ?? null,
      runes: runesByHero.get(hero.id) ?? [],
    }),
  }));

  return {
    artifacts,
    gems,
    runes,
    heroActiveSuits,
    heroBonuses,
  };
}

/**
 * 供 player-state / battle-context 统一调用：按玩家 ID 聚合每名已佩戴 P7 神器/宝石/符文武将的加成映射。
 * 若运行在尚未初始化 P7 表的孤立单测库中，自动降级为空 Map，不阻断核心链路。
 */
export async function loadP7HeroBonusesMap(
  repos: Repositories,
  tablesDir: string,
  playerId: string,
): Promise<Map<string, P7ComputedBonusSummary>> {
  const result = new Map<string, P7ComputedBonusSummary>();
  let artifactRows: P7ArtifactRow[];
  let gemRows: P7GemRow[];
  let runeRows: P7RuneRow[];
  let suitRows: { heroId: string; activeSuitId: string }[];
  try {
    [artifactRows, gemRows, runeRows, suitRows] = await Promise.all([
      repos.p7ArtifactGem.artifacts.listByPlayer(playerId),
      repos.p7ArtifactGem.gems.listByPlayer(playerId),
      repos.p7ArtifactGem.runes.listByPlayer(playerId),
      repos.p7ArtifactGem.gemSuits.listByPlayer(playerId),
    ]);
  } catch {
    return result;
  }

  const heroIds = new Set<string>();
  const artifactByHero = new Map<string, P7ArtifactInstance>();
  for (const row of artifactRows) {
    if (!row.equippedHeroId) continue;
    heroIds.add(row.equippedHeroId);
    artifactByHero.set(row.equippedHeroId, toArtifactInstance(row));
  }
  const gemsByHero = new Map<string, P7GemInstance[]>();
  for (const row of gemRows) {
    if (!row.equippedHeroId) continue;
    heroIds.add(row.equippedHeroId);
    const list = gemsByHero.get(row.equippedHeroId) ?? [];
    list.push(toGemInstance(row));
    gemsByHero.set(row.equippedHeroId, list);
  }
  const runesByHero = new Map<string, P7RuneInstance[]>();
  for (const row of runeRows) {
    if (!row.equippedHeroId) continue;
    heroIds.add(row.equippedHeroId);
    const list = runesByHero.get(row.equippedHeroId) ?? [];
    list.push(toRuneInstance(row));
    runesByHero.set(row.equippedHeroId, list);
  }
  const suitByHero = new Map<string, string>();
  for (const row of suitRows) {
    heroIds.add(row.heroId);
    suitByHero.set(row.heroId, row.activeSuitId);
  }

  if (heroIds.size === 0) return result;
  const p7Tables = await loadP7Tables(tablesDir);
  for (const heroId of heroIds) {
    result.set(
      heroId,
      computeArtifactGemRuneBonuses({
        tables: p7Tables,
        artifact: artifactByHero.get(heroId) ?? null,
        gems: gemsByHero.get(heroId) ?? [],
        activeSuitId: suitByHero.get(heroId) ?? null,
        runes: runesByHero.get(heroId) ?? [],
      }),
    );
  }
  return result;
}

async function finalizeMutation(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  cost: Reward[],
  message: string,
  now: number,
): Promise<P7MutationResponse> {
  const playerState: PlayerStateResponse = await settlePlayerState(repos, tables, playerId, now);
  const state = await buildP7PlayerState(exec, repos, p7Tables, playerId);
  return { state, playerState, cost, message };
}

/* -------------------------------------------------------------------------- */
/* 神器操作：铸造 / 升阶 / 佩戴                                               */
/* -------------------------------------------------------------------------- */

export async function forgeArtifact(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  templateId: string,
  now: number,
): Promise<P7MutationResponse> {
  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.artifactsById.get(templateId);
  if (!tmpl) throw appError('NOT_FOUND', `神器模板不存在: ${templateId}`);

  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const owned = await p7Repos.artifacts.listByPlayer(playerId);
  if (owned.length >= MAX_ARTIFACTS_PER_PLAYER) {
    throw appError('CONFLICT', `神器库已达上限（${MAX_ARTIFACTS_PER_PLAYER} 件）`);
  }

  const cost = await chargeP7Cost(repos, playerId, tmpl.unlockCost, now);
  await p7Repos.artifacts.insert({
    id: randomUUID(),
    playerId,
    templateId: tmpl.id,
    level: 1,
    forgeTier: 0,
    equippedHeroId: null,
    createdAt: now,
    updatedAt: now,
  });

  return finalizeMutation(exec, repos, tables, p7Tables, playerId, cost, `成功铸造神器「${tmpl.name}」`, now);
}

export async function upgradeArtifact(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  artifactId: string,
  mode: 'LEVEL' | 'ASCEND',
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const row = await p7Repos.artifacts.findById(playerId, artifactId);
  if (!row) throw appError('NOT_FOUND', '神器实例不存在');

  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.artifactsById.get(row.templateId);
  if (!tmpl) throw appError('INTERNAL_ERROR', `神器模板缺失: ${row.templateId}`);

  if (mode === 'ASCEND') {
    if (!tmpl.canForge || !tmpl.forgedTier) {
      throw appError('VALIDATION_ERROR', `「${tmpl.name}」不支持极品重铸进阶`);
    }
    if (row.forgeTier >= 1) {
      throw appError('CONFLICT', `「${tmpl.forgedTier.name}」已完成极品进阶`);
    }
    if (row.level < tmpl.forgeRequiredLevel) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `神器需强化至 Lv.${tmpl.forgeRequiredLevel} 才可进阶（当前 Lv.${row.level}）`,
      );
    }
    const cost = await chargeP7Cost(repos, playerId, tmpl.forgeAscendCost, now);
    await p7Repos.artifacts.update(playerId, row.id, {
      forgeTier: 1,
      level: 1,
      updatedAt: now,
    });
    return finalizeMutation(
      exec,
      repos,
      tables,
      p7Tables,
      playerId,
      cost,
      `神器成功进阶为「${tmpl.forgedTier.name}」`,
      now,
    );
  }

  const tier = row.forgeTier >= 1 && tmpl.forgedTier ? tmpl.forgedTier : tmpl.baseTier;
  if (row.level >= tier.maxLevel) {
    throw appError('VALIDATION_ERROR', `「${tier.name}」已达当前阶位满级 Lv.${tier.maxLevel}`);
  }
  const nextLevel = row.level + 1;
  const costCurve =
    row.forgeTier >= 1 ? p7Tables.artifacts.advancedUpgradeCosts : p7Tables.artifacts.upgradeCosts;
  const matched = costCurve.find((c) => c.level === nextLevel);
  const stepCost: P7Cost = matched
    ? { copper: matched.copper, spirit: matched.spirit }
    : { copper: 400 * nextLevel, spirit: 40 * nextLevel };

  const cost = await chargeP7Cost(repos, playerId, stepCost, now);
  await p7Repos.artifacts.update(playerId, row.id, {
    level: nextLevel,
    updatedAt: now,
  });

  return finalizeMutation(
    exec,
    repos,
    tables,
    p7Tables,
    playerId,
    cost,
    `「${tier.name}」强化至 Lv.${nextLevel}`,
    now,
  );
}

export async function equipArtifact(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  heroId: string,
  artifactId: string | null,
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  await assertHeroOwned(repos, playerId, heroId);
  const p7Repos = createP7Repositories(exec);

  if (artifactId === null) {
    await p7Repos.artifacts.clearHero(playerId, heroId, now);
    return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], '已卸下当前武将神器', now);
  }

  const row = await p7Repos.artifacts.findById(playerId, artifactId);
  if (!row) throw appError('NOT_FOUND', '神器实例不存在');

  await p7Repos.artifacts.clearHero(playerId, heroId, now);
  await p7Repos.artifacts.update(playerId, row.id, { equippedHeroId: heroId, updatedAt: now });

  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.artifactsById.get(row.templateId);
  const displayName =
    row.forgeTier >= 1 && tmpl?.forgedTier ? tmpl.forgedTier.name : (tmpl?.name ?? row.templateId);
  return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], `已佩戴神器「${displayName}」`, now);
}

/* -------------------------------------------------------------------------- */
/* 宝石操作：雕琢 / 镶嵌 / 合成 / 套装激活                                     */
/* -------------------------------------------------------------------------- */

export async function craftGem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  templateId: string,
  now: number,
): Promise<P7MutationResponse> {
  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.gemsById.get(templateId);
  if (!tmpl) throw appError('NOT_FOUND', `宝石模板不存在: ${templateId}`);

  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const owned = await p7Repos.gems.listByPlayer(playerId);
  if (owned.length >= MAX_GEMS_PER_PLAYER) {
    throw appError('CONFLICT', `宝石匣已达上限（${MAX_GEMS_PER_PLAYER} 颗）`);
  }

  const cost = await chargeP7Cost(repos, playerId, tmpl.craftCost, now);
  await p7Repos.gems.insert({
    id: randomUUID(),
    playerId,
    templateId: tmpl.id,
    level: 1,
    equippedHeroId: null,
    socketIndex: null,
    createdAt: now,
    updatedAt: now,
  });

  return finalizeMutation(exec, repos, tables, p7Tables, playerId, cost, `成功雕琢宝石「${tmpl.name}」`, now);
}

async function reconcileHeroGemSuit(
  p7Repos: P7Repositories,
  p7Tables: P7TablesData,
  playerId: string,
  heroId: string,
): Promise<void> {
  const suitRow = await p7Repos.gemSuits.findByHero(playerId, heroId);
  if (!suitRow) return;
  const lookup = createP7TableLookup(p7Tables);
  const suit = lookup.gemSuitsById.get(suitRow.activeSuitId);
  if (!suit) {
    await p7Repos.gemSuits.clearByHero(playerId, heroId);
    return;
  }
  const heroGems = await p7Repos.gems.listByHero(playerId, heroId);
  const socketed = heroGems
    .map((g) => ({ template: lookup.gemsById.get(g.templateId), level: g.level }))
    .filter((entry): entry is { template: NonNullable<typeof entry.template>; level: number } => Boolean(entry.template));
  if (!doesHeroSatisfyGemSuit(socketed, suit)) {
    await p7Repos.gemSuits.clearByHero(playerId, heroId);
  }
}

export async function socketGem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  heroId: string,
  socketIndex: number,
  gemId: string | null,
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  await assertHeroOwned(repos, playerId, heroId);
  const p7Repos = createP7Repositories(exec);

  if (gemId === null) {
    await p7Repos.gems.clearSocket(playerId, heroId, socketIndex, now);
    await reconcileHeroGemSuit(p7Repos, p7Tables, playerId, heroId);
    return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], '已卸下孔位宝石', now);
  }

  const row = await p7Repos.gems.findById(playerId, gemId);
  if (!row) throw appError('NOT_FOUND', '宝石实例不存在');

  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.gemsById.get(row.templateId);
  if (!tmpl) throw appError('INTERNAL_ERROR', `宝石模板缺失: ${row.templateId}`);
  if (((tmpl.socketMask >> socketIndex) & 1) !== 1) {
    throw appError('VALIDATION_ERROR', `「${tmpl.name}」与当前孔位不契合`);
  }

  const prevHeroId = row.equippedHeroId;
  await p7Repos.gems.clearSocket(playerId, heroId, socketIndex, now);
  await p7Repos.gems.update(playerId, row.id, {
    equippedHeroId: heroId,
    socketIndex,
    updatedAt: now,
  });
  await reconcileHeroGemSuit(p7Repos, p7Tables, playerId, heroId);
  if (prevHeroId && prevHeroId !== heroId) {
    await reconcileHeroGemSuit(p7Repos, p7Tables, playerId, prevHeroId);
  }

  const socketName = p7Tables.gems.sockets.find((s) => s.socket === socketIndex)?.name ?? `孔位${socketIndex + 1}`;
  return finalizeMutation(
    exec,
    repos,
    tables,
    p7Tables,
    playerId,
    [],
    `已将「${tmpl.name}」镶嵌至${socketName}孔位`,
    now,
  );
}

export async function synthesizeGem(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  mode: 'UPGRADE' | 'PROMOTE',
  primaryGemId: string,
  materialGemIds: readonly string[],
  targetTemplateId: string | undefined,
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const primary = await p7Repos.gems.findById(playerId, primaryGemId);
  if (!primary) throw appError('NOT_FOUND', '主宝石不存在');

  const uniqueMaterials = Array.from(new Set(materialGemIds));
  if (uniqueMaterials.length !== materialGemIds.length || uniqueMaterials.includes(primaryGemId)) {
    throw appError('VALIDATION_ERROR', '合成耗材宝石列表包含重复或主宝石自身');
  }

  const materials: P7GemRow[] = [];
  for (const mid of uniqueMaterials) {
    const m = await p7Repos.gems.findById(playerId, mid);
    if (!m) throw appError('NOT_FOUND', `耗材宝石不存在: ${mid}`);
    if (m.equippedHeroId !== null) {
      throw appError('CONFLICT', '已镶嵌的宝石不可作为合成耗材，请先卸下');
    }
    materials.push(m);
  }

  const lookup = createP7TableLookup(p7Tables);
  const primaryTmpl = lookup.gemsById.get(primary.templateId);
  if (!primaryTmpl) throw appError('INTERNAL_ERROR', `宝石模板缺失: ${primary.templateId}`);
  const growRule = lookup.gemGrowsByQuality.get(primaryTmpl.quality);
  if (!growRule) throw appError('INTERNAL_ERROR', `缺少品质 ${primaryTmpl.quality} 的宝石成长规则`);

  if (mode === 'UPGRADE') {
    if (primary.level >= growRule.maxLevel) {
      throw appError('VALIDATION_ERROR', `「${primaryTmpl.name}」已达满级 Lv.${growRule.maxLevel}`);
    }
    if (materials.length !== 1 || materials[0]!.templateId !== primary.templateId) {
      throw appError('VALIDATION_ERROR', '同阶升星合成需要消耗 1 颗同模板未镶嵌宝石');
    }
    const stepCost: P7Cost = {
      copper: growRule.upgradeCopperBase * primary.level,
      spirit: growRule.upgradeSpiritBase * primary.level,
    };
    const cost = await chargeP7Cost(repos, playerId, stepCost, now);
    await p7Repos.gems.removeMany(playerId, [materials[0]!.id]);
    const nextLv = primary.level + 1;
    await p7Repos.gems.update(playerId, primary.id, { level: nextLv, updatedAt: now });
    return finalizeMutation(
      exec,
      repos,
      tables,
      p7Tables,
      playerId,
      cost,
      `「${primaryTmpl.name}」合成升级至 Lv.${nextLv}`,
      now,
    );
  }

  // mode === 'PROMOTE'（三合一跨品阶合成）
  if (primary.equippedHeroId !== null) {
    throw appError('CONFLICT', '已镶嵌的宝石不可参与升品合成，请先卸下');
  }
  if (primaryTmpl.qualityNum >= 5) {
    throw appError('VALIDATION_ERROR', '红品已是宝石最高品阶');
  }
  const requiredMatCount = growRule.promoteCount - 1;
  if (materials.length !== requiredMatCount) {
    throw appError('VALIDATION_ERROR', `升品合成需要 ${growRule.promoteCount} 颗同品质宝石（需选择 ${requiredMatCount} 颗耗材）`);
  }
  for (const m of materials) {
    const mTmpl = lookup.gemsById.get(m.templateId);
    if (!mTmpl || mTmpl.qualityNum !== primaryTmpl.qualityNum) {
      throw appError('VALIDATION_ERROR', '升品合成要求所有耗材与主宝石品质一致');
    }
  }

  const nextQualityNum = primaryTmpl.qualityNum + 1;
  let targetTmpl = targetTemplateId ? lookup.gemsById.get(targetTemplateId) : undefined;
  if (targetTemplateId && (!targetTmpl || targetTmpl.qualityNum !== nextQualityNum)) {
    throw appError('VALIDATION_ERROR', '指定的目标宝石品质与升品目标不匹配');
  }
  if (!targetTmpl) {
    targetTmpl =
      p7Tables.gems.templates.find(
        (g) => g.qualityNum === nextQualityNum && g.colorId === primaryTmpl.colorId,
      ) ?? p7Tables.gems.templates.find((g) => g.qualityNum === nextQualityNum);
  }
  if (!targetTmpl) throw appError('INTERNAL_ERROR', `未找到 ${nextQualityNum} 阶目标宝石模板`);

  const promoteCost: P7Cost = {
    copper: growRule.promoteCopper,
    spirit: growRule.upgradeSpiritBase * 2,
  };
  const cost = await chargeP7Cost(repos, playerId, promoteCost, now);
  await p7Repos.gems.removeMany(
    playerId,
    materials.map((m) => m.id),
  );
  await p7Repos.gems.update(playerId, primary.id, {
    templateId: targetTmpl.id,
    level: 1,
    updatedAt: now,
  });

  return finalizeMutation(
    exec,
    repos,
    tables,
    p7Tables,
    playerId,
    cost,
    `三合一升品成功，获得「${targetTmpl.name}」`,
    now,
  );
}

export async function activateGemSuit(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  heroId: string,
  suitId: string | null,
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  await assertHeroOwned(repos, playerId, heroId);
  const p7Repos = createP7Repositories(exec);

  if (suitId === null) {
    await p7Repos.gemSuits.clearByHero(playerId, heroId);
    return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], '已取消当前宝石套装共鸣', now);
  }

  const lookup = createP7TableLookup(p7Tables);
  const suit = lookup.gemSuitsById.get(suitId);
  if (!suit) throw appError('NOT_FOUND', `宝石套装不存在: ${suitId}`);

  const heroGems = await p7Repos.gems.listByHero(playerId, heroId);
  const socketed = heroGems
    .map((g) => ({ template: lookup.gemsById.get(g.templateId), level: g.level }))
    .filter((entry): entry is { template: NonNullable<typeof entry.template>; level: number } => Boolean(entry.template));

  if (!doesHeroSatisfyGemSuit(socketed, suit)) {
    throw appError(
      'PREREQUISITE_NOT_MET',
      `未满足「${suit.name}」所需宝石颜色点数（需蓝${suit.blueCount}/黄${suit.yellowCount}/红${suit.redCount}）`,
    );
  }

  await p7Repos.gemSuits.upsert(playerId, heroId, suit.id, now);
  return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], `已激活宝石套装「${suit.name}」`, now);
}

/* -------------------------------------------------------------------------- */
/* 符文操作：铭刻 / 合成 / 装配                                               */
/* -------------------------------------------------------------------------- */

export async function craftRune(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  runeType: number,
  now: number,
): Promise<P7MutationResponse> {
  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.runesByTypeRank.get(`${runeType}:1`);
  if (!tmpl) throw appError('NOT_FOUND', `符文类型不存在: ${runeType}`);

  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const owned = await p7Repos.runes.listByPlayer(playerId);
  if (owned.length >= MAX_RUNES_PER_PLAYER) {
    throw appError('CONFLICT', `符文库已达上限（${MAX_RUNES_PER_PLAYER} 枚）`);
  }

  const cost = await chargeP7Cost(repos, playerId, tmpl.craftCost, now);
  await p7Repos.runes.insert({
    id: randomUUID(),
    playerId,
    templateId: tmpl.id,
    runeType: tmpl.runeType,
    rank: tmpl.rank,
    equippedHeroId: null,
    slotIndex: null,
    createdAt: now,
    updatedAt: now,
  });

  return finalizeMutation(exec, repos, tables, p7Tables, playerId, cost, `成功铭刻「${tmpl.name}」`, now);
}

export async function synthesizeRune(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  primaryRuneId: string,
  materialRuneIds: readonly string[],
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  const p7Repos = createP7Repositories(exec);
  const primary = await p7Repos.runes.findById(playerId, primaryRuneId);
  if (!primary) throw appError('NOT_FOUND', '主符文不存在');
  if (primary.rank >= 10) throw appError('VALIDATION_ERROR', '符文已达最高 10 阶');

  const needMaterials = p7Tables.runes.synthCount - 1;
  const uniqueMaterials = Array.from(new Set(materialRuneIds));
  if (
    uniqueMaterials.length !== materialRuneIds.length ||
    uniqueMaterials.includes(primaryRuneId) ||
    uniqueMaterials.length !== needMaterials
  ) {
    throw appError('VALIDATION_ERROR', `符文合成需要主符文与 ${needMaterials} 枚同阶同名未装配符文`);
  }

  for (const mid of uniqueMaterials) {
    const mat = await p7Repos.runes.findById(playerId, mid);
    if (!mat) throw appError('NOT_FOUND', `耗材符文不存在: ${mid}`);
    if (mat.equippedHeroId !== null) {
      throw appError('CONFLICT', '已装配的符文不可作为合成耗材，请先卸下');
    }
    if (mat.runeType !== primary.runeType || mat.rank !== primary.rank) {
      throw appError('VALIDATION_ERROR', '合成耗材必须与主符文同类型且同阶位');
    }
  }

  const lookup = createP7TableLookup(p7Tables);
  const nextTmpl = lookup.runesByTypeRank.get(`${primary.runeType}:${primary.rank + 1}`);
  if (!nextTmpl) throw appError('NOT_FOUND', '未找到下一阶符文模板');

  const cost = await chargeP7Cost(repos, playerId, nextTmpl.synthCost, now);
  await p7Repos.runes.removeMany(playerId, uniqueMaterials);
  await p7Repos.runes.update(playerId, primary.id, {
    templateId: nextTmpl.id,
    rank: nextTmpl.rank,
    updatedAt: now,
  });

  return finalizeMutation(exec, repos, tables, p7Tables, playerId, cost, `符文合成成功，晋阶为「${nextTmpl.name}」`, now);
}

export async function equipRune(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  p7Tables: P7TablesData,
  playerId: string,
  heroId: string,
  slotIndex: number,
  runeId: string | null,
  now: number,
): Promise<P7MutationResponse> {
  await lockPlayerForP7Mutation(repos, playerId);
  await assertHeroOwned(repos, playerId, heroId);
  const p7Repos = createP7Repositories(exec);

  if (runeId === null) {
    await p7Repos.runes.clearSlot(playerId, heroId, slotIndex, now);
    return finalizeMutation(exec, repos, tables, p7Tables, playerId, [], '已卸下当前槽位符文', now);
  }

  const row = await p7Repos.runes.findById(playerId, runeId);
  if (!row) throw appError('NOT_FOUND', '符文实例不存在');

  await p7Repos.runes.clearSlot(playerId, heroId, slotIndex, now);
  await p7Repos.runes.update(playerId, row.id, {
    equippedHeroId: heroId,
    slotIndex,
    updatedAt: now,
  });

  const lookup = createP7TableLookup(p7Tables);
  const tmpl = lookup.runesById.get(row.templateId);
  return finalizeMutation(
    exec,
    repos,
    tables,
    p7Tables,
    playerId,
    [],
    `已装配「${tmpl?.name ?? row.templateId}」至 ${slotIndex + 1} 号符文位`,
    now,
  );
}

export type P7QualityRankMap = Record<Quality, number>;
export const P7_QUALITY_ORDER: P7QualityRankMap = { BLUE: 1, PURPLE: 2, GOLD: 3, RED: 4, GOD: 5 };
export { compareP7Quality };
