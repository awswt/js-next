#!/usr/bin/env node
/**
 * Wave R4-Art-2：全量剩余翻新 VFX 压缩入包与元数据对齐脚本（覆盖 780 套完整目录）。
 *
 * 设计要点（遵循 docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md）：
 * - 零重复 GLB：
 *   - `upgraded_pro/`（34 套）与 `skill_fx/`（84 套）保持原样，不重复打包；
 *   - `models/battle_scenes/battle/`（23 套）、`models/battle_scenes/campaign/`（63 套）、
 *     `models/spirit_beasts/ui/`（5 套）与 `models/spirit_beasts/`（10 套）直接复用既有压缩 GLB，
 *     仅补写紧凑 `meta.json` 与去重粒子贴图；
 * - 其余含 GLB 的未入包翻新条目经 `@gltf-transform/cli optimize`（禁 Draco/Meshopt，WebP 256）
 *   输出至 `apps/client/public/assets/vfx/all_fx/<safeKey>.glb` + `.meta.json`；
 * - 纯粒子无 GLB 条目仅输出 `.meta.json`（particleOnly: true），粒子贴图按 sha1[:12] 内容寻址
 *   写入 `apps/client/public/assets/vfx/upgraded_particles/pt_<hash>.png`；
 * - 支持断点续跑与并发控制（默认 4 路，避免拉满 CPU）。
 *
 * 用法：
 *   node scripts/art/bundle-all-remaining-vfx.mjs [--dry-run] [--concurrency=4] [--texture-size=256] [--force]
 */
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
function dirname(p) { return path.dirname(p); }
const repoRoot = path.resolve(__dirname, '../..');
const workspaceRoot = path.resolve(repoRoot, '..');
const clientRoot = path.resolve(repoRoot, 'apps/client');
const runsRoot = path.resolve(workspaceRoot, 'art/unified_upgrade_runs');
const assetsRoot = path.resolve(clientRoot, 'public/assets');
const vfxRoot = path.resolve(assetsRoot, 'vfx');
const allFxDir = path.resolve(vfxRoot, 'all_fx');
const particlesDir = path.resolve(vfxRoot, 'upgraded_particles');
const cliPath = path.resolve(repoRoot, 'node_modules/@gltf-transform/cli/bin/cli.js');
const catalogPath = path.resolve(clientRoot, 'src/scenes/battle/vfx/batch-vfx-catalog.generated.json');
const tierCdnPath = path.resolve(vfxRoot, 'catalog/tier-cdn.ndjson');
const tierCorePath = path.resolve(vfxRoot, 'catalog/tier-core.ndjson');
const tierTieredPath = path.resolve(vfxRoot, 'catalog/tier-tiered.ndjson');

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
const DRY_RUN = process.argv.includes('--dry-run');
const FORCE = process.argv.includes('--force');
const CONCURRENCY = Math.max(1, Math.min(8, Number(argValue('concurrency', '4'))));
const TEXTURE_SIZE = Math.max(64, Number(argValue('texture-size', '256')));

const META_KEEP_KEYS = [
  'mainClip',
  'hasDissolveAlpha',
  'clips',
  'materials',
  'particleSystems',
  'legacyParticles',
  'trails',
  'nodeTransformClips',
];

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf-8'));
}

function safeFileKey(id) {
  return id.replace(/[^a-zA-Z0-9._-]+/g, '_');
}

function collectExistingGlbMap() {
  const map = new Map();
  const addDir = (relDir, keyFn) => {
    const abs = path.resolve(assetsRoot, relDir);
    if (!existsSync(abs)) return;
    for (const f of readdirSync(abs)) {
      if (!f.endsWith('.glb')) continue;
      const base = f.slice(0, -4);
      map.set(keyFn(base), `${relDir}/${f}`);
    }
  };
  addDir('models/battle_scenes/battle', (b) => b);
  addDir('models/battle_scenes/campaign', (b) => b);
  addDir('models/spirit_beasts', (b) => b);
  addDir('models/spirit_beasts/ui', (b) => b);
  return map;
}

function readBundledSetFromShards() {
  const ids = new Set();
  for (const p of [tierCorePath, tierTieredPath]) {
    if (!existsSync(p)) continue;
    const text = readFileSync(p, 'utf-8').trim();
    if (!text) continue;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      ids.add(JSON.parse(line).id);
    }
  }
  return ids;
}

function collectParticleAndMeta(runDir) {
  const metaFile = path.join(runDir, 'unity_meta.json');
  const raw = existsSync(metaFile) ? readJson(metaFile) : {};
  const meta = {};
  for (const key of META_KEEP_KEYS) {
    if (raw[key] !== undefined) meta[key] = raw[key];
  }
  const fileMap = {};
  const upgradedDir = path.join(runDir, 'particle_textures', 'upgraded');
  const upgradedNames = Array.isArray(raw.particleTexUpgraded) ? raw.particleTexUpgraded : [];
  let addedParticles = 0;
  let addedParticleBytes = 0;
  if (existsSync(upgradedDir)) {
    const fallbackNames = upgradedNames.length > 0 ? upgradedNames : readdirSync(upgradedDir);
    for (const filename of fallbackNames) {
      if (typeof filename !== 'string' || !filename) continue;
      const src = path.join(upgradedDir, filename);
      if (!existsSync(src) || !statSync(src).isFile()) continue;
      const bytes = readFileSync(src);
      const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 12);
      const targetName = `pt_${hash}.png`;
      fileMap[filename] = targetName;
      const withoutExt = filename.replace(/\.[a-z0-9]+$/i, '');
      if (withoutExt && withoutExt !== filename) fileMap[withoutExt] = targetName;
      const dst = path.join(particlesDir, targetName);
      if (!DRY_RUN && !existsSync(dst)) {
        copyFileSync(src, dst);
        addedParticles += 1;
        addedParticleBytes += bytes.length;
      } else if (DRY_RUN && !existsSync(dst)) {
        addedParticles += 1;
        addedParticleBytes += bytes.length;
      }
    }
  }
  meta.particleTexFileMap = fileMap;
  return { meta, addedParticles, addedParticleBytes };
}

function runOptimize(srcGlb, dstGlb) {
  return new Promise((resolvePromise, rejectPromise) => {
    const tmp = `${dstGlb}.tmp.glb`;
    const child = spawn(
      process.execPath,
      [
        cliPath,
        'optimize',
        srcGlb,
        tmp,
        '--compress',
        'false',
        '--texture-compress',
        'webp',
        '--texture-size',
        String(TEXTURE_SIZE),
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
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code !== 0) {
        if (existsSync(tmp)) unlinkSync(tmp);
        rejectPromise(new Error(`gltf-transform failed (${code}) for ${srcGlb}: ${stderr.slice(0, 300)}`));
        return;
      }
      try {
        if (!existsSync(tmp) || statSync(tmp).size < 12) {
          throw new Error(`empty output for ${srcGlb}`);
        }
        const buf = readFileSync(tmp);
        if (buf.toString('ascii', 0, 4) !== 'glTF') {
          throw new Error(`invalid GLB header for ${srcGlb}`);
        }
        const jsonLen = buf.readUInt32LE(12);
        const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
        const exts = json.extensionsUsed ?? [];
        if (exts.includes('KHR_draco_mesh_compression') || exts.includes('EXT_meshopt_compression')) {
          throw new Error(`unexpected Draco/Meshopt extension in ${srcGlb}`);
        }
        renameSync(tmp, dstGlb);
        resolvePromise(statSync(dstGlb).size);
      } catch (err) {
        if (existsSync(tmp)) unlinkSync(tmp);
        rejectPromise(err);
      }
    });
  });
}

async function processEntry(entry, existingGlbMap) {
  const runDir = path.join(runsRoot, entry.batchId, entry.stem);
  const srcGlb = path.join(runDir, 'upgraded.glb');
  const hasSrcGlb = existsSync(srcGlb);
  const key = safeFileKey(entry.id);
  const outMetaName = `${key}.meta.json`;
  const outMetaAbs = path.join(allFxDir, outMetaName);
  const reusedGlbPath = existingGlbMap.get(entry.id) ?? existingGlbMap.get(entry.stem) ?? null;

  if (!existsSync(runDir)) {
    return { status: 'missing_dir', id: entry.id, batchId: entry.batchId, stem: entry.stem };
  }

  const { meta, addedParticles, addedParticleBytes } = collectParticleAndMeta(runDir);
  if (!DRY_RUN) {
    writeFileSync(outMetaAbs, JSON.stringify(meta), 'utf-8');
  }
  const metaBytes = DRY_RUN ? Buffer.byteLength(JSON.stringify(meta), 'utf-8') : statSync(outMetaAbs).size;

  if (reusedGlbPath) {
    const glbBytes = statSync(path.resolve(assetsRoot, reusedGlbPath)).size;
    return {
      status: 'reused',
      catalogId: entry.id,
      stem: entry.stem,
      batchId: entry.batchId,
      group: entry.group,
      keepSolid: Boolean(entry.keepSolid),
      particleOnly: false,
      reusedGlb: true,
      glbPath: reusedGlbPath,
      metaPath: `vfx/all_fx/${outMetaName}`,
      glbBytes,
      metaBytes,
      addedParticles,
      addedParticleBytes,
    };
  }

  if (!hasSrcGlb || entry.particleOnly) {
    return {
      status: 'particle_only',
      catalogId: entry.id,
      stem: entry.stem,
      batchId: entry.batchId,
      group: entry.group,
      keepSolid: Boolean(entry.keepSolid),
      particleOnly: true,
      reusedGlb: false,
      glbPath: null,
      metaPath: `vfx/all_fx/${outMetaName}`,
      glbBytes: 0,
      metaBytes,
      addedParticles,
      addedParticleBytes,
    };
  }

  const outGlbName = `${key}.glb`;
  const outGlbAbs = path.join(allFxDir, outGlbName);
  let glbBytes = 0;
  let status = 'compressed';
  if (!FORCE && existsSync(outGlbAbs) && statSync(outGlbAbs).size > 12) {
    glbBytes = statSync(outGlbAbs).size;
    status = 'cached';
  } else if (DRY_RUN) {
    glbBytes = statSync(srcGlb).size;
    status = 'would_compress';
  } else {
    glbBytes = await runOptimize(srcGlb, outGlbAbs);
  }
  return {
    status,
    catalogId: entry.id,
    stem: entry.stem,
    batchId: entry.batchId,
    group: entry.group,
    keepSolid: Boolean(entry.keepSolid),
    particleOnly: false,
    reusedGlb: false,
    glbPath: `vfx/all_fx/${outGlbName}`,
    metaPath: `vfx/all_fx/${outMetaName}`,
    glbBytes,
    metaBytes,
    addedParticles,
    addedParticleBytes,
  };
}

async function main() {
  const catalog = readJson(catalogPath);
  const bundledIds = readBundledSetFromShards();
  // 处理 catalog 中尚未进入 core/tiered 的全部条目，或读取已落盘 manifest 补齐
  const existingManifestPath = path.join(allFxDir, 'manifest.json');
  const prevEntries = existsSync(existingManifestPath)
    ? new Map((readJson(existingManifestPath).entries ?? []).map((e) => [e.catalogId, e]))
    : new Map();
  const candidates = catalog.entries.filter((e) => !bundledIds.has(e.id) || prevEntries.has(e.id));
  const existingGlbMap = collectExistingGlbMap();

  console.log(
    `[bundle-all-remaining-vfx] catalog=${catalog.entries.length} candidates=${candidates.length} ` +
      `reusableGlbs=${existingGlbMap.size} concurrency=${CONCURRENCY} tex=${TEXTURE_SIZE} dryRun=${DRY_RUN}`,
  );

  if (!DRY_RUN) {
    mkdirSync(allFxDir, { recursive: true });
    mkdirSync(particlesDir, { recursive: true });
  }

  const results = [];
  const errors = [];
  let cursor = 0;
  let done = 0;
  const started = Date.now();

  async function worker() {
    while (cursor < candidates.length) {
      const idx = cursor;
      cursor += 1;
      const entry = candidates[idx];
      try {
        const res = await processEntry(entry, existingGlbMap);
        results.push(res);
      } catch (err) {
        errors.push({ id: entry.id, batchId: entry.batchId, stem: entry.stem, error: String(err.message || err) });
        console.error(`[ERROR] ${entry.batchId}/${entry.stem}: ${err.message || err}`);
      }
      done += 1;
      if (done % 50 === 0 || done === candidates.length) {
        const sec = ((Date.now() - started) / 1000).toFixed(1);
        console.log(`  progress: ${done}/${candidates.length} (${sec}s, errors=${errors.length})`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const counts = {};
  let newGlbBytes = 0;
  let reusedGlbBytes = 0;
  let metaBytes = 0;
  let addedParticles = 0;
  let addedParticleBytes = 0;
  for (const r of results) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    if (r.reusedGlb) reusedGlbBytes += r.glbBytes ?? 0;
    else newGlbBytes += r.glbBytes ?? 0;
    metaBytes += r.metaBytes ?? 0;
    addedParticles += r.addedParticles ?? 0;
    addedParticleBytes += r.addedParticleBytes ?? 0;
  }

  const summary = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    textureSize: TEXTURE_SIZE,
    counts,
    newGlbCount: results.filter((r) => r.glbPath && !r.reusedGlb).length,
    newGlbBytes,
    reusedGlbCount: results.filter((r) => r.reusedGlb).length,
    reusedGlbBytes,
    particleOnlyCount: results.filter((r) => r.particleOnly).length,
    metaBytes,
    addedParticles,
    addedParticleBytes,
    errorCount: errors.length,
    errors,
    entries: results
      .filter((r) => r.status !== 'missing_dir')
      .sort((a, b) => a.catalogId.localeCompare(b.catalogId))
      .map(({ status: _s, addedParticles: _p, addedParticleBytes: _pb, ...rest }) => rest),
  };

  console.log('[summary]', JSON.stringify({
    counts,
    newGlbCount: summary.newGlbCount,
    newGlbMB: (newGlbBytes / 1048576).toFixed(2),
    reusedGlbCount: summary.reusedGlbCount,
    particleOnlyCount: summary.particleOnlyCount,
    metaMB: (metaBytes / 1048576).toFixed(2),
    addedParticles,
    addedParticleMB: (addedParticleBytes / 1048576).toFixed(2),
    errors: errors.length,
  }, null, 2));

  if (!DRY_RUN) {
    writeFileSync(existingManifestPath, JSON.stringify(summary, null, 2) + '\n', 'utf-8');
  }
  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
