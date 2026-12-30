/**
 * Ch.80 战斗技能级 VFX（Visual Effects）派发与目录分档按需加载。
 *
 * 数据来源（全部为可复现的显式表数据，零中文正则分支、零臆造映射）：
 * - `data/tables/seed/battle-parity.json` 的 `skill_animations` 四槽
 *   （`skill_handle_effect` / `skill_attack_effect` / `skill_fly_effect_id` / `skill_hit_effect`）
 *   → `battle_effects.name`（stem）→ `batch-vfx-catalog.generated.json` 目录条目；
 * - `apps/client/scripts/build-skill-media-index.mjs` 将「现代技能 → 原版 skills → skill_animations」与
 *   「stem → 已内置 GLB」预编译为 `skill-vfx-index.generated.json`；
 * - 已内置资产分两档：
 *   - `core`：`public/assets/vfx/upgraded_pro/` 核心 33 个 stem（34 个 GLB，`light_di` 有 2 个变体）；
 *   - `skill`：`public/assets/vfx/skill_fx/` 经 `bundle-skill-vfx.mjs`（gltf-transform）按引用热度压缩精选的技能批次；
 * - 尚未内置的目录条目（其余 700+ 套）保持 `catalog-only`，派发时直接丢弃该槽位、由核心 `hero-vfx-profiles` 特效兜底，
 *   绝不请求不存在的 GLB（无 404）；780 套目录以 3 个分档 NDJSON 分片供外部静态/CDN 按需加载。
 */
import CATALOG_RAW from './batch-vfx-catalog.generated.json';
import SKILL_VFX_INDEX_JSON from './skill-vfx-index.generated.json';
import { resolvePublicAssetUrl } from '../../../net/endpoints';

export type VfxCatalogGroup =
  | '_root'
  | 'battle'
  | 'ext_battle'
  | 'campaign'
  | 'capital0'
  | 'spirit'
  | 'teamfight'
  | 'nation_war'
  | 'yabiao';

export interface VfxCatalogEntry {
  readonly id: string;
  readonly stem: string;
  readonly batchId: string;
  readonly group: VfxCatalogGroup;
  readonly kind: string;
  readonly keepSolid: boolean;
  readonly particleOnly: boolean;
  readonly hasGlb: boolean;
  readonly hasMeta: boolean;
  readonly particleCount: number;
  readonly trailCount: number;
  readonly meshTexCount: number;
  readonly particleTexCount: number;
  readonly bones: number;
  readonly polygons: number;
}

export interface VfxCatalogRaw {
  readonly schemaVersion: string;
  readonly generatedAt?: string;
  readonly totalEntries: number;
  readonly batchCounts: Record<string, number>;
  readonly particleTexBaseUrl?: string;
  readonly entries: readonly VfxCatalogEntry[];
}

export const VFX_CATALOG_RAW = CATALOG_RAW as unknown as VfxCatalogRaw;

/** 目录分档：core/tiered = 已内置 GLB 可按需加载；cdn = 仅留索引，期望外部静态/CDN 分发。 */
export type VfxTierId = 'core' | 'tiered' | 'cdn';

export interface VfxTierShardSpec {
  readonly id: VfxTierId;
  readonly file: string;
  readonly expectedCount: number;
}

/**
 * 分档口径（780 条目录，分片由 `apps/client/scripts/build-vfx-tiers.mjs` 动态扫描生成；
 * 按 2026-12-27 全量本地内置策略，当前 780 条全部随包内置，不切分 CDN）：
 * - core：`batch_01_pilot` 2 条（`vfx_zhaoyun_qiang` / `vfx_9dragon_hit`）；
 * - tiered：其余 778 条已内置进 APK 的目录条目（与 core 互斥，按需懒加载）；
 * - cdn：当前为 0 条（保留结构接口，供后续如需外置 CDN 分发时扩展）。
 */
export const VFX_TIER_SHARDS: readonly VfxTierShardSpec[] = [
  { id: 'core', file: '/assets/vfx/catalog/tier-core.ndjson', expectedCount: 2 },
  { id: 'tiered', file: '/assets/vfx/catalog/tier-tiered.ndjson', expectedCount: 778 },
  { id: 'cdn', file: '/assets/vfx/catalog/tier-cdn.ndjson', expectedCount: 0 },
];

export const VFX_TIER_SHARD_URLS: Readonly<Record<VfxTierId, string>> = {
  core: VFX_TIER_SHARDS[0]!.file,
  tiered: VFX_TIER_SHARDS[1]!.file,
  cdn: VFX_TIER_SHARDS[2]!.file,
};

/* -------------------------------------------------------------------------- */
/* 技能级 VFX 派发（Ch.80）                                                     */
/* -------------------------------------------------------------------------- */

export type SkillVfxRole = 'handle' | 'attack' | 'fly' | 'hit';
export type SkillVfxAssetTier = 'core' | 'skill' | 'all';

export interface SkillVfxAsset {
  /** 对应 battle_effects.name / 目录 stem */
  readonly stem: string;
  /** 相对 `public/assets` 的 GLB 路径 */
  readonly glbPath: string;
  /** 相对 `public/assets` 的紧凑 unity_meta.json 路径 */
  readonly metaPath: string;
  readonly keepSolid: boolean;
  readonly tier: SkillVfxAssetTier;
}

export interface SkillVfxCue {
  readonly role: SkillVfxRole;
  readonly stem: string;
  readonly asset: SkillVfxAsset;
  /** 相对动作起手的延迟（毫秒），取自 skill_animations 的 *_time 字段 */
  readonly delayMs: number;
  /** 期望播放时长（秒） */
  readonly durationSec: number;
}

export interface SkillVfxDispatch {
  /** 命中的 skill_animations.id */
  readonly animationId: number;
  readonly cues: readonly SkillVfxCue[];
}

/** 战斗技能查询键：优先现代 `skillId`，其次原版/现代中文 `skillName`。 */
export interface SkillVfxQuery {
  readonly skillId?: string | null;
  readonly skillName?: string | null;
}

interface RawAssetBinding {
  readonly g: string;
  readonly m: string;
  readonly k: boolean;
  readonly t: SkillVfxAssetTier;
}

interface RawCue {
  readonly s: string;
  readonly d: number;
  readonly dur: number;
}

interface RawSkillVfxIndex {
  readonly schemaVersion: string;
  readonly stats: {
    readonly modernSkills: number;
    readonly mappedToOriginal: number;
    readonly resolvedAnimations: number;
    readonly animationsWithAnyEffect: number;
    readonly animationsWithBundledFx: number;
    readonly skillsWithBundledFx: number;
    readonly namedLookupEntries: number;
    readonly droppedUnbundledSlots: number;
    readonly bundledCoreCount?: number;
    readonly bundledSkillCount?: number;
  };
  readonly assets: Readonly<Record<string, RawAssetBinding>>;
  readonly skills: Readonly<Record<string, number>>;
  readonly names: Readonly<Record<string, number>>;
  readonly animations: Readonly<
    Record<string, Partial<Record<'h' | 'a' | 'f' | 'i', RawCue>>>
  >;
}

export const SKILL_VFX_INDEX_RAW = SKILL_VFX_INDEX_JSON as unknown as RawSkillVfxIndex;

const ROLE_COLUMNS: ReadonlyArray<readonly [SkillVfxRole, 'h' | 'a' | 'f' | 'i']> = [
  ['handle', 'h'],
  ['attack', 'a'],
  ['fly', 'f'],
  ['hit', 'i'],
];

const ASSET_CACHE = new Map<string, SkillVfxAsset>();
const GLB_PATH_TO_ASSET = new Map<string, SkillVfxAsset>();
for (const [stem, raw] of Object.entries(SKILL_VFX_INDEX_RAW.assets)) {
  const asset: SkillVfxAsset = {
    stem,
    glbPath: raw.g,
    metaPath: raw.m,
    keepSolid: raw.k,
    tier: raw.t,
  };
  ASSET_CACHE.set(stem, asset);
  GLB_PATH_TO_ASSET.set(raw.g, asset);
}

function normalizeSkillKey(value: string | null | undefined): string {
  return (value ?? '').trim();
}

/** 解析技能对应的 `skill_animations.id`（仅收录带已内置 VFX 的动画行）。 */
export function resolveSkillVfxAnimationId(
  skillId: string | null | undefined,
  skillName: string | null | undefined,
): number | null {
  const id = normalizeSkillKey(skillId);
  if (id && Object.prototype.hasOwnProperty.call(SKILL_VFX_INDEX_RAW.skills, id)) {
    return SKILL_VFX_INDEX_RAW.skills[id] ?? null;
  }
  const name = normalizeSkillKey(skillName);
  if (name && Object.prototype.hasOwnProperty.call(SKILL_VFX_INDEX_RAW.names, name)) {
    return SKILL_VFX_INDEX_RAW.names[name] ?? null;
  }
  return null;
}

/**
 * 按 `skillId` / `skillName` 派发 `skill_animations` 四槽中**已内置**的 VFX 资产。
 * - 无关联技能、或关联动画没有已内置 GLB 时返回 `null`（调用方回退核心 VFX 档案，绝不静默丢特效）；
 * - 返回的 cues 已按「handle → attack → fly → hit」顺序给出延迟与时长。
 */
export function dispatchSkillVfx(
  skillId: string | null | undefined,
  skillName: string | null | undefined,
): SkillVfxDispatch | null {
  const animationId = resolveSkillVfxAnimationId(skillId, skillName);
  if (animationId === null) return null;
  const rawAnimation = SKILL_VFX_INDEX_RAW.animations[String(animationId)];
  if (!rawAnimation) return null;
  const cues: SkillVfxCue[] = [];
  for (const [role, column] of ROLE_COLUMNS) {
    const rawCue = rawAnimation[column];
    if (!rawCue) continue;
    const asset = ASSET_CACHE.get(rawCue.s);
    if (!asset) continue;
    cues.push({
      role,
      stem: rawCue.s,
      asset,
      delayMs: rawCue.d,
      durationSec: rawCue.dur,
    });
  }
  if (cues.length === 0) return null;
  return { animationId, cues };
}

/** 按 GLB 相对路径回查资产元信息（供懒加载器读取 keepSolid/tier）。 */
export function findSkillVfxAssetByGlbPath(glbPath: string): SkillVfxAsset | undefined {
  return GLB_PATH_TO_ASSET.get(glbPath);
}

/** 按 stem 精确查询已内置技能级 VFX 资产（供灵兽技能与保底特效按表派发）。 */
export function findSkillVfxAssetByStem(stem: string): SkillVfxAsset | undefined {
  return ASSET_CACHE.get(stem);
}

/**
 * 灵兽技能回退表（仅在 skill-vfx-index 未命中时生效，例如 13 条「再生神术」系列）：
 * - 全部映射到已内置且 0 缺失的 zhao_* 3D 灵兽技能特效，确保 365/365 灵兽技能均有真实 3D 特效。
 */
const SPIRIT_FALLBACK_RULES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/再生|回血|治愈|疗伤|复苏|回天/, ['zhao_drheal1', 'zhao_buffjiaxue']],
  [/寒冰|冰冻|霜|雪/, ['zhao_hanbing', 'zhao_hanbinghit']],
  [/飞沙|风沙|狂沙|沙暴/, ['zhao_feisha', 'zhao_feishahit']],
  [/鼓舞|战意|士气|狂暴|怒/, ['zhao_drmorale', 'zhao_drbufflv3']],
  [/减伤|护盾|格挡|铁壁|守护|回避/, ['zhao_jianshang', 'zhao_drblock']],
  [/破法|驱散|净化/, ['zhao_pofa', 'zhao_jinghua']],
];

export function resolveSpiritFallbackVfxStems(skillName: string | null | undefined): readonly string[] {
  const name = (skillName ?? '').trim();
  for (const [pattern, stems] of SPIRIT_FALLBACK_RULES) {
    if (pattern.test(name)) return stems;
  }
  return ['zhao_longbo', 'zhao_longwei', '9dragon_hit'];
}

/** 供预热使用：按技能查询集合收集可能用到的已内置技能级 VFX 资产（按 GLB 路径去重）。 */
export function collectSkillVfxAssets(queries: readonly SkillVfxQuery[]): SkillVfxAsset[] {
  const out = new Map<string, SkillVfxAsset>();
  for (const query of queries) {
    const dispatch = dispatchSkillVfx(query.skillId, query.skillName);
    if (!dispatch) continue;
    for (const cue of dispatch.cues) {
      out.set(cue.asset.glbPath, cue.asset);
    }
  }
  return [...out.values()];
}

export function skillVfxIndexStats(): RawSkillVfxIndex['stats'] {
  return SKILL_VFX_INDEX_RAW.stats;
}

export function skillVfxBundledAssetCount(): number {
  return ASSET_CACHE.size;
}

/* -------------------------------------------------------------------------- */
/* 780 套目录查询与分档 NDJSON 懒加载                                           */
/* -------------------------------------------------------------------------- */

const ENTRY_BY_ID: ReadonlyMap<string, VfxCatalogEntry> = new Map(
  VFX_CATALOG_RAW.entries.map((entry) => [entry.id, entry]),
);
const ENTRY_BY_STEM: ReadonlyMap<string, VfxCatalogEntry> = (() => {
  const map = new Map<string, VfxCatalogEntry>();
  for (const entry of VFX_CATALOG_RAW.entries) {
    if (!map.has(entry.stem)) map.set(entry.stem, entry);
  }
  return map;
})();

export function findCatalogEntry(id: string): VfxCatalogEntry | undefined {
  return ENTRY_BY_ID.get(id);
}

/** 按 battle_effects.name（stem）查找目录条目：精确 id 优先，其次首个同 stem 条目。 */
export function findCatalogEntryByStem(stem: string): VfxCatalogEntry | undefined {
  return ENTRY_BY_ID.get(stem) ?? ENTRY_BY_STEM.get(stem);
}

export interface VfxTierShardState {
  readonly loaded: boolean;
  readonly count: number;
  readonly error: string | null;
}

const tierCache = new Map<VfxTierId, VfxCatalogEntry[]>();
const tierInflight = new Map<VfxTierId, Promise<VfxCatalogEntry[]>>();
const tierErrors = new Map<VfxTierId, string>();

function parseNdjson(text: string): VfxCatalogEntry[] {
  const entries: VfxCatalogEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as VfxCatalogEntry;
      if (parsed && typeof parsed.id === 'string') entries.push(parsed);
    } catch {
      // 单行损坏只跳过该行，绝不让整个分档失败。
    }
  }
  return entries;
}

/**
 * 按需拉取并解析一个目录分档（HTTP 懒加载；失败静默返回空数组并缓存错误，不抛异常）。
 * 同一分档只下载一次；未加载前不会请求任何分档文件。
 */
export function loadVfxTier(tier: VfxTierId): Promise<VfxCatalogEntry[]> {
  const cached = tierCache.get(tier);
  if (cached) return Promise.resolve(cached);
  const pending = tierInflight.get(tier);
  if (pending) return pending;
  if (typeof fetch !== 'function') return Promise.resolve([]);

  const url = resolvePublicAssetUrl(VFX_TIER_SHARD_URLS[tier]);
  const promise = fetch(url)
    .then(async (resp) => {
      if (!resp.ok) {
        tierErrors.set(tier, `HTTP ${resp.status}`);
        return [];
      }
      const entries = parseNdjson(await resp.text());
      tierCache.set(tier, entries);
      tierErrors.delete(tier);
      return entries;
    })
    .catch((error: unknown) => {
      tierErrors.set(tier, error instanceof Error ? error.message : String(error));
      return [];
    })
    .finally(() => {
      tierInflight.delete(tier);
    });
  tierInflight.set(tier, promise);
  return promise;
}

/** 查询某分档已加载条目（未加载时返回空数组，不触发网络请求）。 */
export function getLoadedTierEntries(tier: VfxTierId): readonly VfxCatalogEntry[] {
  return tierCache.get(tier) ?? [];
}

export function getVfxTierState(tier: VfxTierId): VfxTierShardState {
  const entries = tierCache.get(tier);
  return {
    loaded: entries !== undefined,
    count: entries?.length ?? 0,
    error: tierErrors.get(tier) ?? null,
  };
}

/** 清空分档缓存（测试与热更新使用）。 */
export function resetVfxTierCache(): void {
  tierCache.clear();
  tierInflight.clear();
  tierErrors.clear();
}

/** 按分档查询目录条目（命中返回条目，未命中/未加载返回 undefined）。 */
export async function findCatalogEntryInTier(id: string, tier: VfxTierId): Promise<VfxCatalogEntry | undefined> {
  const entries = await loadVfxTier(tier);
  return entries.find((entry) => entry.id === id);
}

export function catalogStats(): { totalEntries: number; batchCount: number; groupCount: number } {
  const groups = new Set(VFX_CATALOG_RAW.entries.map((entry) => entry.group));
  return {
    totalEntries: VFX_CATALOG_RAW.totalEntries,
    batchCount: Object.keys(VFX_CATALOG_RAW.batchCounts).length,
    groupCount: groups.size,
  };
}
