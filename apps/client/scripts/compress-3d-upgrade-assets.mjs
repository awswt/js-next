#!/usr/bin/env node
/**
 * Wave C（轨道 3）：3D 战场场景（batch_05c + batch_07b）与 405 武将（batch_02/02b/03 + 136 _shared_rigs）
 * 离线 gltf-transform 压缩、体积测算、骨架/动作契约体检与分档脚本。
 *
 * 严格遵循 docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md：
 * - `--compress false`（禁用 Draco / Meshopt，移动端零额外 decoder 依赖）
 * - `--texture-compress webp --texture-size <size>`
 * - `--join false --flatten false --instance false --palette false --simplify false`（保留骨骼、蒙皮与节点动画语义）
 *
 * 安全红线：
 * - 默认将全量压缩产物输出到仓外 `art/unified_upgrade_runs/_compressed_staging/`，严禁将 96 套场景或 136 套骨架直接塞入 Git LFS；
 * - 仅当传入 `--emit-pilots` 时，将 3 名试点武将（云霄、美猴王、孟获）的压缩 GLB 与清单写入
 *   `apps/client/public/assets/models/heroes_pilot/` 供真机/单测原型验证。
 *
 * 用法示例：
 *   node apps/client/scripts/compress-3d-upgrade-assets.mjs --scope=all --emit-pilots
 *   node apps/client/scripts/compress-3d-upgrade-assets.mjs --scope=scenes --scene-tex-size=512
 *   node apps/client/scripts/compress-3d-upgrade-assets.mjs --scope=heroes --hero-tex-size=512
 *   node apps/client/scripts/compress-3d-upgrade-assets.mjs --scope=pilots --emit-pilots --force
 *   node apps/client/scripts/compress-3d-upgrade-assets.mjs --scope=all --dry-run
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');
const clientRoot = resolve(__dirname, '..');
const candidateWorkspaceRoots = [
  resolve(repoRoot, '..'),
  resolve(repoRoot, '..', '..'),
];
const detectedWorkspaceRoot =
  candidateWorkspaceRoots.find((dir) => existsSync(resolve(dir, 'art', 'unified_upgrade_runs'))) ??
  candidateWorkspaceRoots[0];
const cliPath = resolve(repoRoot, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js');

// 与 HeroGlbCache.ts 保持一致的原版 Unity 动作 clip 映射契约
const LOGICAL_CLIP_ALIASES = {
  idle: ['idle', 'stand', 'stand01', 'idle01'],
  attack: ['attack', 'attack01', 'attack03', 'atk'],
  ultimate: ['ultimate', 'attack02', 'attack04', 'skill', 'skill01', 'jump'],
  hit: ['hit', 'damage', 'hurt', 'blow'],
  die: ['die', 'dead', 'death'],
};

// 轨道 3 指定的 3 名试点武将（用户当前上阵阵容：云霄、美猴王、孟获；严格遵循 hero_original_model_map.json 真实骨架映射）
const PILOT_SPECS = [
  { heroId: 'hero_gen_276', name: '云霄', stem: 'swordmaster03', matchKind: 'army_variant', targetFile: 'hero_gen_276_pilot.glb' },
  { heroId: 'hero_gen_3007', name: '美猴王', stem: 'monkey01b', matchKind: 'army_unique', targetFile: 'hero_gen_3007_pilot.glb' },
  { heroId: 'hero_gen_90', name: '孟获', stem: 'beastrider01b', matchKind: 'army_unique', targetFile: 'hero_gen_90_pilot.glb' },
];

const SCENE_BATCHES = [
  { id: 'batch_05c_scenes_and_misc_fx', tierGroup: 'battle_scene_core', label: '核心战场与杂项场景' },
  { id: 'batch_07b_campaign_fx', tierGroup: 'campaign_scene', label: '征战章节场景' },
];

const HERO_2D_BATCHES = [
  'batch_02_female_heroes',
  'batch_02b_protagonist_forms',
  'batch_03_male_heroes',
];

function argValue(name, fallback) {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
    if (arg === `--${name}` && i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--')) {
      return process.argv[i + 1];
    }
  }
  return fallback;
}
const hasFlag = (name) => process.argv.includes(`--${name}`);

const SCOPE = argValue('scope', 'all'); // all | scenes | heroes | pilots
const SCENE_TEX_SIZE = Math.max(64, Number(argValue('scene-tex-size', '512')));
const HERO_TEX_SIZE = Math.max(64, Number(argValue('hero-tex-size', '512')));
const LIMIT = Number(argValue('limit', '0'));
const FORCE = hasFlag('force');
const DRY_RUN = hasFlag('dry-run');
const EMIT_PILOTS = hasFlag('emit-pilots');
const workspaceRoot = resolve(argValue('workspace-root', detectedWorkspaceRoot));
const runsRoot = resolve(workspaceRoot, 'art', 'unified_upgrade_runs');
const modelMapPath = resolve(workspaceRoot, 'art', 'vfx_base', 'hero_original_model_map.json');
const defaultStagingRoot = resolve(runsRoot, '_compressed_staging');
const pilotsOutDir = resolve(clientRoot, 'public', 'assets', 'models', 'heroes_pilot');
const reportOutPath = resolve(repoRoot, 'docs', 'art', 'wave-c-3d-pipeline-report.json');
const STAGING_ROOT = resolve(argValue('staging-dir', defaultStagingRoot));
const SKIP_REPORT = hasFlag('skip-report');
const TARGET_BUDGET_BYTES = Math.round(Number(argValue('target-mb', '1')) * 1024 * 1024);

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function parseGlbSummary(glbPath) {
  const buf = readFileSync(glbPath);
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
    throw new Error(`非有效 GLB 文件：${glbPath}`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const skins = Array.isArray(json.skins) ? json.skins : [];
  const boneCount = skins.reduce((max, skin) => Math.max(max, Array.isArray(skin.joints) ? skin.joints.length : 0), 0);
  const animations = Array.isArray(json.animations) ? json.animations : [];
  const clips = animations.map((anim) => String(anim.name ?? '')).filter(Boolean);
  const extensionsUsed = Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
  const materials = Array.isArray(json.materials) ? json.materials.length : 0;
  const images = Array.isArray(json.images) ? json.images : [];
  const imageMimeTypes = [...new Set(images.map((img) => img.mimeType).filter(Boolean))];
  const nodes = Array.isArray(json.nodes) ? json.nodes.length : 0;
  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  let primitiveCount = 0;
  let accessorIndexCount = 0;
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      primitiveCount += 1;
      if (typeof prim.indices === 'number' && accessors[prim.indices]?.count) {
        accessorIndexCount += accessors[prim.indices].count;
      }
    }
  }
  const trianglesApprox = Math.round(accessorIndexCount / 3);
  return {
    bytes: buf.length,
    sha256: sha256Hex(buf),
    boneCount,
    skinCount: skins.length,
    meshCount: meshes.length,
    primitiveCount,
    trianglesApprox,
    nodeCount: nodes,
    materialCount: materials,
    imageCount: images.length,
    imageMimeTypes,
    clips,
    extensionsUsed,
    hasDraco: extensionsUsed.includes('KHR_draco_mesh_compression'),
    hasMeshopt: extensionsUsed.includes('EXT_meshopt_compression'),
  };
}

function resolveClipContract(clips) {
  const byLower = new Map();
  for (const clip of clips) {
    const key = clip.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, clip);
  }
  const mapped = {};
  const missingStrict = [];
  for (const [logical, aliases] of Object.entries(LOGICAL_CLIP_ALIASES)) {
    let hit = null;
    for (const alias of aliases) {
      if (byLower.has(alias)) {
        hit = byLower.get(alias);
        break;
      }
    }
    if (hit) {
      mapped[logical] = hit;
    } else {
      missingStrict.push(logical);
    }
  }
  return {
    mapped,
    missingStrict,
    contractReady: clips.length > 0 && Boolean(mapped.idle) && Boolean(mapped.attack) && Boolean(mapped.die),
  };
}

function compressGlb(srcPath, dstPath, textureSize) {
  if (!existsSync(cliPath)) {
    throw new Error(`未找到 @gltf-transform/cli：${cliPath}`);
  }
  mkdirSync(dirname(dstPath), { recursive: true });
  execFileSync(
    process.execPath,
    [
      cliPath,
      'optimize',
      srcPath,
      dstPath,
      '--compress',
      'false',
      '--texture-compress',
      'webp',
      '--texture-size',
      String(textureSize),
      '--join',
      'false',
      '--flatten',
      'false',
      '--instance',
      'false',
      '--palette',
      'false',
      '--simplify',
      'false',
    ],
    { stdio: 'pipe', timeout: 120_000 },
  );
}

function scanHero2DBatches() {
  const result = {};
  let totalDirs = 0;
  let totalBytes = 0;
  for (const batch of HERO_2D_BATCHES) {
    const dir = join(runsRoot, batch);
    if (!existsSync(dir)) {
      result[batch] = { count: 0, bytes: 0, hasGlb: 0 };
      continue;
    }
    let count = 0;
    let bytes = 0;
    let hasGlb = 0;
    for (const entry of readdirSync(dir)) {
      const itemDir = join(dir, entry);
      if (!statSync(itemDir).isDirectory()) continue;
      count += 1;
      for (const file of readdirSync(itemDir)) {
        const fp = join(itemDir, file);
        if (!statSync(fp).isFile()) continue;
        bytes += statSync(fp).size;
        if (file.endsWith('.glb')) hasGlb += 1;
      }
    }
    result[batch] = { count, bytes, hasGlb };
    totalDirs += count;
    totalBytes += bytes;
  }
  return { totalDirs, totalBytes, batches: result };
}

function loadHeroStemUsage() {
  const usage = new Map();
  if (!existsSync(modelMapPath)) return usage;
  const raw = readJson(modelMapPath);
  const heroes = raw.heroes ?? raw.mapping ?? raw;
  if (!heroes || typeof heroes !== 'object') return usage;
  for (const [heroId, info] of Object.entries(heroes)) {
    const stem = info && typeof info === 'object' ? info.stem : null;
    if (typeof stem !== 'string' || !stem) continue;
    if (!usage.has(stem)) usage.set(stem, []);
    usage.get(stem).push(heroId);
  }
  return usage;
}

function formatRatio(rawBytes, compressedBytes) {
  if (rawBytes <= 0) return '0%';
  return `${(((compressedBytes - rawBytes) / rawBytes) * 100).toFixed(1)}%`;
}

function summarizeGroup(items) {
  const rawBytes = items.reduce((s, x) => s + x.rawBytes, 0);
  const compressedBytes = items.reduce((s, x) => s + x.compressedBytes, 0);
  const failed = items.filter((x) => x.error).length;
  const ok = items.filter((x) => !x.error);
  const sorted = [...ok].sort((a, b) => a.compressedBytes - b.compressedBytes);
  const medianBytes = sorted.length > 0 ? sorted[Math.floor(sorted.length / 2)].compressedBytes : 0;
  const maxItem = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const overBudgetCount = ok.filter((x) => x.compressedBytes > TARGET_BUDGET_BYTES).length;
  return {
    total: items.length,
    ok: ok.length,
    failed,
    rawBytes,
    rawMB: Number((rawBytes / 1048576).toFixed(2)),
    compressedBytes,
    compressedMB: Number((compressedBytes / 1048576).toFixed(2)),
    deltaPercent: formatRatio(rawBytes, compressedBytes),
    medianKB: Number((medianBytes / 1024).toFixed(1)),
    maxKB: maxItem ? Number((maxItem.compressedBytes / 1024).toFixed(1)) : 0,
    maxItem: maxItem ? `${maxItem.batch ?? 'rigs'}/${maxItem.stem}` : null,
    overBudgetCount,
  };
}

function processGlbItem({ batch, stem, srcPath, dstPath, textureSize, isRig, heroIds }) {
  const rawStats = parseGlbSummary(srcPath);
  const start = Date.now();
  let compressedBytes = rawStats.bytes;
  let dstSummary = rawStats;
  let status = DRY_RUN ? 'dry-run' : 'compressed';
  let error = null;

  if (!DRY_RUN) {
    try {
      const needRun = FORCE || !existsSync(dstPath) || statSync(dstPath).mtimeMs < statSync(srcPath).mtimeMs;
      if (needRun) {
        compressGlb(srcPath, dstPath, textureSize);
      } else {
        status = 'cached';
      }
      dstSummary = parseGlbSummary(dstPath);
      compressedBytes = dstSummary.bytes;
      if (dstSummary.hasDraco || dstSummary.hasMeshopt) {
        throw new Error('检测到禁止的 Draco/Meshopt 扩展');
      }
    } catch (err) {
      status = 'error';
      error = err instanceof Error ? err.message : String(err);
    }
  }

  const clipContract = isRig ? resolveClipContract(dstSummary.clips) : null;
  const tier =
    error
      ? 'blocked'
      : isRig
        ? PILOT_SPECS.some((p) => p.stem === stem)
          ? 'pilot'
          : (heroIds?.length ?? 0) >= 3
            ? 'core-roster'
            : compressedBytes <= TARGET_BUDGET_BYTES
              ? 'tiered'
              : 'cdn'
        : batch === 'batch_05c_scenes_and_misc_fx'
          ? compressedBytes <= TARGET_BUDGET_BYTES
            ? 'scene-core'
            : 'scene-chapter-cdn'
          : compressedBytes <= 512 * 1024
            ? 'scene-chapter-inline'
            : 'scene-chapter-cdn';

  return {
    batch,
    stem,
    tier,
    status,
    elapsedMs: Date.now() - start,
    rawBytes: rawStats.bytes,
    compressedBytes,
    savedPercent: formatRatio(rawStats.bytes, compressedBytes),
    boneCount: dstSummary.boneCount,
    meshCount: dstSummary.meshCount,
    trianglesApprox: dstSummary.trianglesApprox,
    materialCount: dstSummary.materialCount,
    imageCount: dstSummary.imageCount,
    imageMimeTypes: dstSummary.imageMimeTypes,
    clips: dstSummary.clips,
    hasDraco: dstSummary.hasDraco,
    hasMeshopt: dstSummary.hasMeshopt,
    heroRefCount: heroIds ? heroIds.length : 0,
    clipContract,
    error,
  };
}

function main() {
  const t0 = Date.now();
  console.log(
    `[compress-3d-upgrade] scope=${SCOPE} sceneTex=${SCENE_TEX_SIZE} heroTex=${HERO_TEX_SIZE} ` +
      `targetMB=${(TARGET_BUDGET_BYTES / 1048576).toFixed(2)} dryRun=${DRY_RUN} emitPilots=${EMIT_PILOTS} staging=${STAGING_ROOT}`,
  );

  const heroStemUsage = loadHeroStemUsage();
  const hero2dSummary = scanHero2DBatches();
  const sceneResults = [];
  const rigResults = [];

  if (SCOPE === 'all' || SCOPE === 'scenes') {
    let processed = 0;
    for (const batchSpec of SCENE_BATCHES) {
      const batchDir = join(runsRoot, batchSpec.id);
      if (!existsSync(batchDir)) continue;
      for (const stem of readdirSync(batchDir).sort()) {
        if (LIMIT > 0 && processed >= LIMIT) break;
        const itemDir = join(batchDir, stem);
        if (!statSync(itemDir).isDirectory()) continue;
        const srcPath = join(itemDir, 'upgraded.glb');
        if (!existsSync(srcPath)) continue;
        const dstPath = join(STAGING_ROOT, 'scenes', batchSpec.id, `${stem}.glb`);
        const rec = processGlbItem({
          batch: batchSpec.id,
          stem,
          srcPath,
          dstPath,
          textureSize: SCENE_TEX_SIZE,
          isRig: false,
          heroIds: null,
        });
        sceneResults.push(rec);
        processed += 1;
        if (processed % 15 === 0 || rec.error) {
          console.log(
            `  [scene ${processed}] ${batchSpec.id}/${stem}: ${(rec.rawBytes / 1024).toFixed(0)}KB -> ${(rec.compressedBytes / 1024).toFixed(0)}KB (${rec.savedPercent}) [${rec.status}]${rec.error ? ' ERR=' + rec.error : ''}`,
          );
        }
      }
    }
  }

  if (SCOPE === 'all' || SCOPE === 'heroes' || SCOPE === 'pilots') {
    const rigsDir = join(runsRoot, '_shared_rigs');
    const pilotStems = new Set(PILOT_SPECS.map((p) => p.stem));
    let processed = 0;
    if (existsSync(rigsDir)) {
      for (const stem of readdirSync(rigsDir).sort()) {
        if (SCOPE === 'pilots' && !pilotStems.has(stem)) continue;
        if (LIMIT > 0 && processed >= LIMIT) break;
        const itemDir = join(rigsDir, stem);
        if (!statSync(itemDir).isDirectory()) continue;
        const srcPath = join(itemDir, 'upgraded.glb');
        if (!existsSync(srcPath)) continue;
        const dstPath = join(STAGING_ROOT, 'rigs', `${stem}.glb`);
        const heroIds = heroStemUsage.get(stem) ?? [];
        const rec = processGlbItem({
          batch: '_shared_rigs',
          stem,
          srcPath,
          dstPath,
          textureSize: HERO_TEX_SIZE,
          isRig: true,
          heroIds,
        });
        rigResults.push(rec);
        processed += 1;
        if (pilotStems.has(stem) || processed % 25 === 0 || rec.error) {
          console.log(
            `  [rig ${processed}] ${stem}: bones=${rec.boneCount} clips=${rec.clips.length} ` +
              `${(rec.rawBytes / 1024).toFixed(0)}KB -> ${(rec.compressedBytes / 1024).toFixed(0)}KB (${rec.savedPercent}) ` +
              `ready=${rec.clipContract?.contractReady} [${rec.status}]${rec.error ? ' ERR=' + rec.error : ''}`,
          );
        }
      }
    }
  }

  const emittedPilots = [];
  if (EMIT_PILOTS && !DRY_RUN) {
    mkdirSync(pilotsOutDir, { recursive: true });
    for (const spec of PILOT_SPECS) {
      const stagedPath = join(STAGING_ROOT, 'rigs', `${spec.stem}.glb`);
      const srcPath = join(runsRoot, '_shared_rigs', spec.stem, 'upgraded.glb');
      if (!existsSync(stagedPath)) {
        if (!existsSync(srcPath)) throw new Error(`缺少试点武将源 GLB：${srcPath}`);
        compressGlb(srcPath, stagedPath, HERO_TEX_SIZE);
      }
      const dstPath = join(pilotsOutDir, spec.targetFile);
      copyFileSync(stagedPath, dstPath);
      const rawStats = parseGlbSummary(srcPath);
      const finalStats = parseGlbSummary(dstPath);
      const contract = resolveClipContract(finalStats.clips);
      if (finalStats.hasDraco || finalStats.hasMeshopt) {
        throw new Error(`试点 GLB 含禁用压缩扩展：${spec.targetFile}`);
      }
      emittedPilots.push({
        heroId: spec.heroId,
        name: spec.name,
        stem: spec.stem,
        matchKind: spec.matchKind,
        publicPath: `/assets/models/heroes_pilot/${spec.targetFile}`,
        file: spec.targetFile,
        rawBytes: rawStats.bytes,
        bytes: finalStats.bytes,
        savedPercent: formatRatio(rawStats.bytes, finalStats.bytes),
        sha256: finalStats.sha256,
        boneCount: finalStats.boneCount,
        meshCount: finalStats.meshCount,
        trianglesApprox: finalStats.trianglesApprox,
        materialCount: finalStats.materialCount,
        imageCount: finalStats.imageCount,
        imageMimeTypes: finalStats.imageMimeTypes,
        clips: finalStats.clips,
        actionClipMap: contract.mapped,
        missingStrictClips: contract.missingStrict,
        contractReady: contract.contractReady,
        textureSizeCap: HERO_TEX_SIZE,
      });
    }
    const manifest = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      generator: 'apps/client/scripts/compress-3d-upgrade-assets.mjs',
      compression: {
        tool: '@gltf-transform/cli optimize',
        draco: false,
        meshopt: false,
        textureCompress: 'webp',
        textureSize: HERO_TEX_SIZE,
        preserveSkeletonAndAnimations: true,
      },
      pilots: emittedPilots,
    };
    writeFileSync(join(pilotsOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
    console.log(`[compress-3d-upgrade] emitted ${emittedPilots.length} pilot GLBs to ${pilotsOutDir}`);
  }

  // 生成分档统计与风险清单（缺 idle/attack/die 的坏骨架、超预算资产）
  const sceneTierCounts = {};
  for (const r of sceneResults) sceneTierCounts[r.tier] = (sceneTierCounts[r.tier] ?? 0) + 1;
  const rigTierCounts = {};
  for (const r of rigResults) rigTierCounts[r.tier] = (rigTierCounts[r.tier] ?? 0) + 1;
  const brokenRigs = rigResults
    .filter((r) => r.error || !r.clipContract?.contractReady)
    .map((r) => ({
      stem: r.stem,
      bones: r.boneCount,
      clips: r.clips,
      missingStrict: r.clipContract?.missingStrict ?? [],
      heroRefCount: r.heroRefCount,
      error: r.error,
    }));
  const overBudgetScenes = sceneResults
    .filter((r) => !r.error && r.compressedBytes > TARGET_BUDGET_BYTES)
    .sort((a, b) => b.compressedBytes - a.compressedBytes)
    .slice(0, 20)
    .map((r) => ({ batch: r.batch, stem: r.stem, compressedKB: Number((r.compressedBytes / 1024).toFixed(1)) }));
  const overBudgetRigs = rigResults
    .filter((r) => !r.error && r.compressedBytes > TARGET_BUDGET_BYTES)
    .sort((a, b) => b.compressedBytes - a.compressedBytes)
    .map((r) => ({ stem: r.stem, bones: r.boneCount, compressedKB: Number((r.compressedBytes / 1024).toFixed(1)), heroRefCount: r.heroRefCount }));

  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: SCOPE,
    dryRun: DRY_RUN,
    elapsedSec: Number(((Date.now() - t0) / 1000).toFixed(1)),
    options: {
      sceneTexSize: SCENE_TEX_SIZE,
      heroTexSize: HERO_TEX_SIZE,
      targetBudgetMB: Number((TARGET_BUDGET_BYTES / 1048576).toFixed(2)),
      draco: false,
      meshopt: false,
      textureCompress: 'webp',
    },
    stagingRoot: relative(workspaceRoot, STAGING_ROOT).replace(/\\/g, '/'),
    hero2DBatches: hero2dSummary,
    scenes: {
      summary: summarizeGroup(sceneResults),
      byBatch: Object.fromEntries(
        SCENE_BATCHES.map((b) => [b.id, summarizeGroup(sceneResults.filter((x) => x.batch === b.id))]),
      ),
      tierCounts: sceneTierCounts,
      topOverBudget: overBudgetScenes,
      items: sceneResults.map(({ error, batch, stem, tier, rawBytes, compressedBytes, savedPercent, meshCount, trianglesApprox, imageCount, hasDraco, hasMeshopt }) => ({
        batch, stem, tier, rawBytes, compressedBytes, savedPercent, meshCount, trianglesApprox, imageCount, hasDraco, hasMeshopt, ...(error ? { error } : {}),
      })),
    },
    rigs: {
      summary: summarizeGroup(rigResults),
      boneStats: rigResults.length
        ? {
            min: Math.min(...rigResults.map((x) => x.boneCount)),
            max: Math.max(...rigResults.map((x) => x.boneCount)),
            range36to47: rigResults.filter((x) => x.boneCount >= 36 && x.boneCount <= 47).length,
            over47: rigResults.filter((x) => x.boneCount > 47).length,
            under36: rigResults.filter((x) => x.boneCount > 0 && x.boneCount < 36).length,
            unskinned: rigResults.filter((x) => x.boneCount === 0).length,
          }
        : null,
      tierCounts: rigTierCounts,
      brokenOrIncompleteRigs: brokenRigs,
      overBudgetRigs,
      items: rigResults.map(({ error, stem, tier, rawBytes, compressedBytes, savedPercent, boneCount, trianglesApprox, imageCount, heroRefCount, clips, clipContract }) => ({
        stem, tier, rawBytes, compressedBytes, savedPercent, boneCount, trianglesApprox, imageCount, heroRefCount, clipCount: clips.length, contractReady: clipContract?.contractReady ?? false, ...(error ? { error } : {}),
      })),
    },
    emittedPilots,
  };

  if (!SKIP_REPORT) {
    mkdirSync(dirname(reportOutPath), { recursive: true });
    writeFileSync(reportOutPath, JSON.stringify(report, null, 2) + '\n', 'utf-8');
    console.log(`[compress-3d-upgrade] report saved -> ${reportOutPath}`);
  }
  console.log(
    `[compress-3d-upgrade] done in ${report.elapsedSec}s | ` +
      `scenes=${report.scenes.summary.ok}/${report.scenes.summary.total} (${report.scenes.summary.rawMB}MB -> ${report.scenes.summary.compressedMB}MB, ${report.scenes.summary.deltaPercent}) | ` +
      `rigs=${report.rigs.summary.ok}/${report.rigs.summary.total} (${report.rigs.summary.rawMB}MB -> ${report.rigs.summary.compressedMB}MB, ${report.rigs.summary.deltaPercent}) | ` +
      `incompleteRigs=${brokenRigs.length}`,
  );
  if (report.scenes.summary.failed > 0 || report.rigs.summary.failed > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
