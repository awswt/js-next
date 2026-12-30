#!/usr/bin/env node
/**
 * Wave R3-D（报告第 81 章 · 36–47 骨全量武将 GLB 替换）：共享骨架压缩产物入库与实例索引生成。
 *
 * 输入（仓外离线生产产物，不入 Git）：
 *   - art/unified_upgrade_runs/_compressed_staging/rigs/<stem>.glb   136 套 gltf-transform 压缩骨架（零 Draco/Meshopt，全 WebP）
 *   - art/vfx_base/hero_original_model_map.json                      武将 ID → 原版骨架 stem 映射（由原版资源提取生成）
 *   - docs/art/wave-c-3d-pipeline-report.json                        Wave C 体检结论（骨架分档 tier / 契约状态）
 *
 * 输出（入库，走 Git LFS，见根 .gitattributes `apps/client/public/assets/**`）：
 *   - apps/client/public/assets/models/heroes_rigs/<stem>.glb        按 stem 去重的共享骨架实例（同一 stem 的武将共用一份）
 *   - apps/client/src/assets/hero-rig-index.generated.json           客户端运行时索引（heroId → stem → 公共路径 / 契约可用性）
 *
 * 契约红线：
 *   - 缺失蒙皮、无动画或动作别名表无法解析出 idle/attack/ultimate/hit/die 的骨架标记 `usable=false`，
 *     运行时绝不加载，自动回退到 15 骨基线 `/assets/models/heroes/<heroId>.glb`；
 *   - 同一 heroId 只按映射表指向自己的 stem，绝不跨武将借用骨架；
 *   - 压缩格式红线：禁止 Draco / Meshopt 扩展（移动端零 decoder 依赖）。
 *
 * 用法：
 *   node scripts/art/import-wave-r3-hero-rigs.mjs --dry-run
 *   node scripts/art/import-wave-r3-hero-rigs.mjs
 *   node scripts/art/import-wave-r3-hero-rigs.mjs --art-root=E:\google\workspace\js\art
 */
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
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..');
const clientRoot = resolve(repoRoot, 'apps', 'client');
const stagingRigsDir = (artRoot) => join(artRoot, 'unified_upgrade_runs', '_compressed_staging', 'rigs');
const modelMapPath = (artRoot) => join(artRoot, 'vfx_base', 'hero_original_model_map.json');
const reportPath = resolve(repoRoot, 'docs', 'art', 'wave-c-3d-pipeline-report.json');
const outputRigsDir = resolve(clientRoot, 'public', 'assets', 'models', 'heroes_rigs');
const outputIndexPath = resolve(clientRoot, 'src', 'assets', 'hero-rig-index.generated.json');
const PUBLIC_ENTRY_PREFIX = '/assets/models/heroes_rigs';

const DRY_RUN = process.argv.includes('--dry-run');
const argValue = (name) => {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
};

function detectArtRoot() {
  const explicit = argValue('art-root');
  const explicitSrc = argValue('src-dir');
  const candidates = [
    explicit,
    process.env.WAVE_R3_ART_ROOT,
    resolve(repoRoot, '..', '..', 'art'),
    resolve(repoRoot, '..', 'art'),
    resolve(repoRoot, 'art'),
  ].filter(Boolean);
  return candidates.find((dir) => (explicitSrc ? existsSync(resolve(repoRoot, explicitSrc)) : existsSync(stagingRigsDir(dir))) && existsSync(modelMapPath(dir))) ?? null;
}

// 与客户端 HeroGlbCache.HERO_GLB_CLIP_ALIASES 保持严格一致的动作别名契约（脚本为 .mjs，不能直接 import TS）。
const CLIP_ALIASES = {
  idle: ['idle', 'stand', 'stand01', 'idle01'],
  attack: ['attack', 'attack01', 'attack03', 'atk'],
  ultimate: ['ultimate', 'attack02', 'attack04', 'skill', 'skill01', 'jump'],
  hit: ['hit', 'damage', 'hurt', 'blow'],
  die: ['die', 'dead', 'death'],
};

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

/** 解析 GLB 头部 JSON chunk（只读，不依赖 three.js）。 */
function parseGlb(buf) {
  const magic = buf.subarray(0, 4).toString('ascii');
  const version = buf.readUInt32LE(4);
  if (magic !== 'glTF' || version !== 2) {
    throw new Error(`非法 GLB 头（magic=${magic}, version=${version}）`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error('GLB 首个 chunk 不是 JSON');
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return json;
}

function analyzeGlb(buf) {
  const json = parseGlb(buf);
  const skins = Array.isArray(json.skins) ? json.skins : [];
  const bones = skins.reduce((max, skin) => Math.max(max, Array.isArray(skin.joints) ? skin.joints.length : 0), 0);
  const clips = (Array.isArray(json.animations) ? json.animations : [])
    .map((anim) => (typeof anim.name === 'string' ? anim.name : ''))
    .filter(Boolean);
  const exts = Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
  const images = Array.isArray(json.images) ? json.images : [];
  const imageMimes = [...new Set(images.map((img) => img.mimeType).filter(Boolean))];
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const rootSceneNodes = new Set((json.scenes?.[json.scene ?? 0]?.nodes ?? []));
  // 统计挂在根层级的未蒙皮且非 FX 的网格节点（防止骑手/武器散架模型混入可用列表）
  const fxNameRe = /^(han\d*|v\d+(?:\.\d+)?|airbain\d*|cast_\d+|hicube_\d+|1juezheng(?:\.\d+)?|judubaofa.*|ctl\s)/i;
  let rootUnskinnedMeshes = 0;
  for (const ni of rootSceneNodes) {
    const n = nodes[ni];
    if (n && n.mesh !== undefined && n.skin === undefined && !fxNameRe.test(n.name || '')) {
      rootUnskinnedMeshes += 1;
    }
  }
  return {
    bones,
    skins: skins.length,
    meshes: Array.isArray(json.meshes) ? json.meshes.length : 0,
    clips,
    exts,
    imageCount: images.length,
    imageMimes,
    rootUnskinnedMeshes,
  };
}

function resolveClipMap(clips) {
  const lower = new Map(clips.map((name) => [name.toLowerCase(), name]));
  const map = {};
  for (const [logical, aliases] of Object.entries(CLIP_ALIASES)) {
    for (const alias of aliases) {
      const hit = lower.get(alias);
      if (hit) {
        map[logical] = hit;
        break;
      }
    }
  }
  return map;
}

/** 契约与安全判定：有蒙皮、有贴图、无根节点散架部件、有有效 idle/attack 别名、无 Draco/Meshopt、贴图全 WebP。 */
function evaluateUsable(stats, clipMap) {
  const forbidden = stats.exts.some((e) => e === 'KHR_draco_mesh_compression' || e === 'EXT_meshopt_compression');
  const hasSkin = stats.skins >= 1 && stats.bones >= 1;
  const hasIdle = Boolean(clipMap.idle);
  const hasAttack = Boolean(clipMap.attack);
  const missingTextures = stats.imageCount === 0;
  const nonWebpImage = stats.imageMimes.some((m) => m !== 'image/webp');
  const contractReady =
    !forbidden && hasSkin && !missingTextures && ['idle', 'attack', 'ultimate', 'hit', 'die'].every((k) => Boolean(clipMap[k]));
  return {
    contractReady,
    forbidden,
    missingTextures,
    nonWebpImage,
    usable: contractReady && !forbidden && !missingTextures && !nonWebpImage && hasIdle && hasAttack,
  };
}

function main() {
  const artRoot = detectArtRoot();
  if (!artRoot) {
    console.error('[r3d] 未找到仓外离线产物目录（需要 art/unified_upgrade_runs/_compressed_staging/rigs 与 art/vfx_base/hero_original_model_map.json）');
    process.exit(2);
  }
  const explicitSrc = argValue('src-dir');
  const srcDir = explicitSrc ? resolve(repoRoot, explicitSrc) : stagingRigsDir(artRoot);
  const report = existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, 'utf8')) : null;
  const reportItems = new Map((report?.rigs?.items ?? []).map((item) => [item.stem, item]));
  const brokenMap = new Map((report?.rigs?.brokenOrIncompleteRigs ?? []).map((item) => [item.stem, item]));

  const rawMap = JSON.parse(readFileSync(modelMapPath(artRoot), 'utf8'));
  const heroMap = rawMap.heroes ?? rawMap.mapping ?? rawMap;

  const stems = readdirSync(srcDir)
    .filter((f) => f.toLowerCase().endsWith('.glb'))
    .map((f) => f.slice(0, -4))
    .sort();

  const rigs = {};
  const stats = { copied: 0, skipped: 0, usable: 0, unusable: 0, totalBytes: 0, heroesMapped: 0, heroesUsable: 0 };

  if (!DRY_RUN) mkdirSync(outputRigsDir, { recursive: true });

  for (const stem of stems) {
    const srcPath = join(srcDir, `${stem}.glb`);
    const dstPath = join(outputRigsDir, `${stem}.glb`);
    const buf = readFileSync(srcPath);
    const glb = analyzeGlb(buf);
    const clipMap = resolveClipMap(glb.clips);
    const verdict = evaluateUsable(glb, clipMap);
    const rep = reportItems.get(stem);
    const broken = brokenMap.get(stem);
    const entry = {
      entry: `${PUBLIC_ENTRY_PREFIX}/${stem}.glb`,
      bytes: buf.length,
      sha256: sha256(buf),
      bones: glb.bones,
      skins: glb.skins,
      meshes: glb.meshes,
      clips: glb.clips,
      clipMap,
      tier: rep?.tier ?? 'tiered',
      contractReady: verdict.contractReady,
      usable: verdict.usable,
      ...(verdict.forbidden ? { rejectReason: 'forbidden-compression-extension' } : {}),
      ...(verdict.missingTextures ? { rejectReason: 'missing-textures' } : {}),
      ...(verdict.nonWebpImage ? { rejectReason: 'non-webp-image' } : {}),
      ...(!verdict.usable && !verdict.forbidden && !verdict.missingTextures && !verdict.nonWebpImage
        ? { rejectReason: glb.skins < 1 ? 'unskinned' : !clipMap.idle || !clipMap.attack ? 'incomplete-clip-contract' : 'incomplete-action-contract' }
        : {}),
      ...(glb.rootUnskinnedMeshes > 0 ? { rootUnskinnedMeshes: glb.rootUnskinnedMeshes } : {}),
      ...(broken?.missingStrict?.length ? { reportMissingClips: broken.missingStrict } : {}),
    };
    rigs[stem] = entry;
    stats.totalBytes += buf.length;
    if (verdict.usable) stats.usable += 1;
    else stats.unusable += 1;

    if (DRY_RUN) continue;
    const upToDate = existsSync(dstPath) && statSync(dstPath).size === buf.length && sha256(readFileSync(dstPath)) === entry.sha256;
    if (upToDate) {
      stats.skipped += 1;
    } else {
      copyFileSync(srcPath, dstPath);
      stats.copied += 1;
    }
  }

  const heroes = {};
  for (const [heroId, info] of Object.entries(heroMap)) {
    const stem = info && typeof info === 'object' ? info.stem : null;
    if (typeof stem !== 'string' || !rigs[stem]) continue;
    heroes[heroId] = { stem };
    stats.heroesMapped += 1;
    if (rigs[stem].usable) stats.heroesUsable += 1;
  }

  const out = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    generator: 'scripts/art/import-wave-r3-hero-rigs.mjs',
    compression: { tool: '@gltf-transform/cli optimize', draco: false, meshopt: false, textureCompress: 'webp' },
    stats,
    rigs,
    heroes,
  };

  if (DRY_RUN) {
    console.log('[r3d] dry-run', JSON.stringify({ artRoot, ...stats, rigs: Object.keys(rigs).length }));
    return;
  }
  writeFileSync(outputIndexPath, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  console.log('[r3d] imported', JSON.stringify({ artRoot, ...stats, rigs: Object.keys(rigs).length }));
}

main();
