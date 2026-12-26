#!/usr/bin/env node
/**
 * Wave A2 / Ch.80：技能级 VFX 精选批次构建器（`gltf-transform optimize` 压缩 + 紧凑 unity_meta + 粒子贴图内容寻址）。
 *
 * 背景与红线（见 docs/HANDOFF-20261226-WAVE-A1-DONE.md 下一步 Wave A2）：
 *   - 780 套目录裸塞 APK 不可接受；仅按「技能引用热度」精选小批次内置，且必须经 gltf-transform 压缩 + 体积预算门禁；
 *   - 不启用 Draco / Meshopt 解码依赖（GLTFLoader 零新增 decoder），只做 WebP 贴图压缩与尺寸收敛；
 *   - 保持节点/动画轨道名不变（UnityVfxRuntime 依赖节点路径烘焙粒子与 bvh node tracks）。
 *
 * 输入：
 *   - data/tables/seed/battle-parity.json（skill_animations / battle_effects / skills）
 *   - data/tables/seed/skills.json
 *   - art/unified_upgrade_runs/<batch>/<stem>/{upgraded.glb,unity_meta.json,particle_textures/upgraded/*.png}
 * 输出：
 *   - apps/client/public/assets/vfx/skill_fx/<stem>__<stem>.glb
 *   - apps/client/public/assets/vfx/skill_fx/<stem>__<stem>.meta.json
 *   - apps/client/public/assets/vfx/upgraded_particles/pt_<sha1[:12]>.png（与已有核心 34 套同命名规则）
 *   - apps/client/public/assets/vfx/skill_fx/manifest.json
 *
 * 预算默认：最多 40 个 stem、新增文件总量 ≤ 9 MB（glb + meta + 新增粒子贴图），超出即停止挑选。
 * 主力阵容优先：`scripts/skill-vfx-hero-priority.json` 列出的 heroId 的 ULTIMATE 技能所引用、且有 upgraded.glb 源的
 *   stem 排在候选队首（真机实测发现热度排序会让当前上阵武将的奥义特效落选，如美猴王「如意金箍棒」）；
 *   当前批次命令：`node scripts/bundle-skill-vfx.mjs --max-files=84 --budget-mb=10`。
 * 用法：node scripts/bundle-skill-vfx.mjs [--max-files=40] [--budget-mb=9] [--texture-size=256] [--force] [--dry-run]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');
const workspaceRoot = resolve(repoRoot, '..');
const clientRoot = resolve(__dirname, '..');
const seedDir = resolve(repoRoot, 'data', 'tables', 'seed');
const runsRoot = resolve(workspaceRoot, 'art', 'unified_upgrade_runs');
const assetsVfx = resolve(clientRoot, 'public', 'assets', 'vfx');
const upgradedProDir = resolve(assetsVfx, 'upgraded_pro');
const skillFxDir = resolve(assetsVfx, 'skill_fx');
const particlesDir = resolve(assetsVfx, 'upgraded_particles');
const cliPath = resolve(repoRoot, 'node_modules', '@gltf-transform', 'cli', 'bin', 'cli.js');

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

const MAX_FILES = Math.max(1, Number(argValue('max-files', '40')));
const BUDGET_BYTES = Math.round(Number(argValue('budget-mb', '9')) * 1024 * 1024);
const TEXTURE_SIZE = Number(argValue('texture-size', '256'));
const FORCE = hasFlag('force');
const DRY_RUN = hasFlag('dry-run');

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

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

// ---------------------------------------------------------------------------
// 1. 扫描 art/unified_upgrade_runs 中已完成升级的 stem
// ---------------------------------------------------------------------------
/** @type {Map<string, {batch: string, dir: string, glbBytes: number}>} */
const upgraded = new Map();
if (existsSync(runsRoot)) {
  for (const batch of readdirSync(runsRoot).sort()) {
    if (batch.startsWith('_') || /icons/i.test(batch)) continue;
    const batchDir = join(runsRoot, batch);
    if (!statSync(batchDir).isDirectory()) continue;
    for (const stem of readdirSync(batchDir).sort()) {
      const dir = join(batchDir, stem);
      try {
        if (!statSync(dir).isDirectory()) continue;
      } catch {
        continue;
      }
      const glb = join(dir, 'upgraded.glb');
      const meta = join(dir, 'unity_meta.json');
      if (!existsSync(glb) || !existsSync(meta)) continue;
      if (!upgraded.has(stem)) {
        upgraded.set(stem, { batch, dir, glbBytes: statSync(glb).size });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 2. 统计每个 battle_effects stem 被多少条可映射现代技能引用（热度）
// ---------------------------------------------------------------------------
const parity = readJson(resolve(seedDir, 'battle-parity.json'));
const T = parity.tables;
const modernSkills = readJson(resolve(seedDir, 'skills.json'));
const catalog = readJson(resolve(clientRoot, 'src', 'scenes', 'battle', 'vfx', 'batch-vfx-catalog.generated.json'));
const catalogById = new Map(catalog.entries.map((e) => [e.id, e]));
const catalogByStem = new Map();
for (const e of catalog.entries) if (!catalogByStem.has(e.stem)) catalogByStem.set(e.stem, e);

const origSkillsById = new Map(T.skills.map((r) => [r.id, r]));
const origByName = new Map();
for (const r of [...T.skills].sort((a, b) => a.id - b.id)) {
  if (typeof r.name === 'string' && r.name && !origByName.has(r.name)) origByName.set(r.name, r);
}
const animById = new Map(T.skill_animations.filter((r) => r.id !== undefined).map((r) => [r.id, r]));
const effectById = new Map(T.battle_effects.map((r) => [r.id, r]));
const EFFECT_COLS = ['skill_handle_effect', 'skill_attack_effect', 'skill_fly_effect_id', 'skill_hit_effect'];

const refCount = new Map();
for (const modern of modernSkills) {
  let orig = null;
  const m = /^skill_(\d+)$/.exec(modern.id);
  if (m) orig = origSkillsById.get(Number(m[1])) ?? null;
  if (!orig && typeof modern.name === 'string' && modern.name) orig = origByName.get(modern.name) ?? null;
  if (!orig) continue;
  const anim = animById.get(orig.idskill_animation);
  if (!anim) continue;
  const seen = new Set();
  for (const col of EFFECT_COLS) {
    const stem = effectById.get(anim[col])?.name;
    if (typeof stem !== 'string' || !stem || stem === '-' || seen.has(stem)) continue;
    seen.add(stem);
    refCount.set(stem, (refCount.get(stem) ?? 0) + 1);
  }
}

// 已内置核心 34 套（upgraded_pro）不重复打包
const coreBundledStems = new Set();
if (existsSync(upgradedProDir)) {
  for (const file of readdirSync(upgradedProDir)) {
    if (!file.endsWith('.glb')) continue;
    const key = file.replace(/\.glb$/, '').split('__')[0];
    const entry = catalogById.get(key) ?? catalogByStem.get(key);
    coreBundledStems.add(entry?.stem ?? key);
  }
}

// 2.5 主力阵容终极技能优先（数据驱动：heroes.json → skills.json(ULTIMATE) → 原版 skills → skill_animations 四槽）
const PRIORITY_PATH = resolve(__dirname, 'skill-vfx-hero-priority.json');
const heroPriorityStems = new Set();
if (existsSync(PRIORITY_PATH)) {
  const priority = readJson(PRIORITY_PATH);
  const rosterHeroIds = Array.isArray(priority.rosterHeroIds) ? priority.rosterHeroIds : [];
  const modernById = new Map(modernSkills.map((r) => [r.id, r]));
  const heroesById = new Map(readJson(resolve(seedDir, 'heroes.json')).map((h) => [h.id, h]));
  for (const heroId of rosterHeroIds) {
    const hero = heroesById.get(heroId);
    if (!hero) continue;
    for (const skillId of hero.skillIds ?? []) {
      const modern = modernById.get(skillId);
      if (!modern || modern.type !== 'ULTIMATE') continue;
      let orig = null;
      const m = /^skill_(\d+)$/.exec(modern.id);
      if (m) orig = origSkillsById.get(Number(m[1])) ?? null;
      if (!orig && typeof modern.name === 'string' && modern.name) orig = origByName.get(modern.name) ?? null;
      if (!orig) continue;
      const anim = animById.get(orig.idskill_animation);
      if (!anim) continue;
      for (const col of EFFECT_COLS) {
        const stem = effectById.get(anim[col])?.name;
        if (typeof stem === 'string' && stem && stem !== '-' && upgraded.has(stem)) heroPriorityStems.add(stem);
      }
    }
  }
}
const priorityCandidates = [...heroPriorityStems]
  .filter((stem) => !coreBundledStems.has(stem))
  .map((stem) => [stem, refCount.get(stem) ?? 0])
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const prioritySet = new Set(priorityCandidates.map(([stem]) => stem));
const rankedCandidates = [...refCount.entries()]
  .filter(([stem, refs]) => refs >= 2 && !coreBundledStems.has(stem) && upgraded.has(stem))
  .sort((a, b) => b[1] - a[1] || upgraded.get(a[0]).glbBytes - upgraded.get(b[0]).glbBytes || a[0].localeCompare(b[0]))
  .filter(([stem]) => !prioritySet.has(stem));
const candidates = [...priorityCandidates, ...rankedCandidates];

console.log(
  `[bundle-skill-vfx] upgraded stems=${upgraded.size} | hero-priority=${priorityCandidates.length} | ranked candidates=${rankedCandidates.length} | ` +
    `budget=${(BUDGET_BYTES / 1048576).toFixed(1)}MB | maxFiles=${MAX_FILES} | textureSize=${TEXTURE_SIZE} | dryRun=${DRY_RUN}`,
);

// ---------------------------------------------------------------------------
// 3. 工具函数：GLB 校验 / 紧凑 meta / 粒子贴图内容寻址
// ---------------------------------------------------------------------------
function readGlbJson(glbPath) {
  const buf = readFileSync(glbPath);
  if (buf.toString('ascii', 0, 4) !== 'glTF') throw new Error(`非 GLB 文件：${glbPath}`);
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
}

function compactMeta(runDir) {
  const raw = readJson(join(runDir, 'unity_meta.json'));
  const meta = {};
  for (const key of META_KEEP_KEYS) {
    if (raw[key] !== undefined) meta[key] = raw[key];
  }
  const fileMap = {};
  const upgradedDir = join(runDir, 'particle_textures', 'upgraded');
  const upgradedNames = Array.isArray(raw.particleTexUpgraded) ? raw.particleTexUpgraded : [];
  let addedParticleBytes = 0;
  /** @type {Array<{src: string, dst: string}>} */
  const pendingParticleCopies = [];
  const plannedTargets = new Set();
  for (const filename of upgradedNames) {
    if (typeof filename !== 'string' || !filename) continue;
    const src = join(upgradedDir, filename);
    if (!existsSync(src)) continue;
    const bytes = readFileSync(src);
    const hash = createHash('sha1').update(bytes).digest('hex').slice(0, 12);
    const targetName = `pt_${hash}.png`;
    fileMap[filename] = targetName;
    const withoutExt = filename.replace(/\.[a-z0-9]+$/i, '');
    if (withoutExt && withoutExt !== filename) fileMap[withoutExt] = targetName;
    const dst = join(particlesDir, targetName);
    if (!existsSync(dst) && !plannedTargets.has(targetName)) {
      plannedTargets.add(targetName);
      addedParticleBytes += bytes.length;
      pendingParticleCopies.push({ src, dst });
    }
  }
  meta.particleTexFileMap = fileMap;
  return { meta, addedParticleBytes, pendingParticleCopies };
}

// ---------------------------------------------------------------------------
// 4. 逐个压缩挑选（按热度降序，达预算即停）
// ---------------------------------------------------------------------------
mkdirSync(skillFxDir, { recursive: true });
mkdirSync(particlesDir, { recursive: true });
const staging = mkdtempSync(join(tmpdir(), 'vfx-skill-bundle-'));

const manifestPath = resolve(skillFxDir, 'manifest.json');
const previous = existsSync(manifestPath) ? readJson(manifestPath) : { entries: [] };
/** @type {Map<string, any>} */
const kept = FORCE ? new Map() : new Map((previous.entries ?? []).map((e) => [e.stem, e]));
let totals = { glbBytes: 0, metaBytes: 0, particleBytes: 0 };

function accountFor(stem, entry) {
  kept.set(stem, entry);
}

let processed = 0;
try {
  for (const [stem, refs] of candidates) {
    if (kept.size >= MAX_FILES) break;
    const run = upgraded.get(stem);
    const entry = catalogById.get(stem) ?? catalogByStem.get(stem) ?? null;
    const fileBase = `${stem}__${stem}`;
    const outGlb = resolve(skillFxDir, `${fileBase}.glb`);
    const outMeta = resolve(skillFxDir, `${fileBase}.meta.json`);

    if (!FORCE && existsSync(outGlb) && existsSync(outMeta) && kept.has(stem)) {
      totals.glbBytes += statSync(outGlb).size;
      totals.metaBytes += statSync(outMeta).size;
      continue;
    }
    if (DRY_RUN) {
      processed += 1;
      console.log(`  [dry-run] #${kept.size + 1} ${stem} refs=${refs} raw=${(run.glbBytes / 1024).toFixed(0)}KB batch=${run.batch}`);
      if (processed >= 8) break;
      continue;
    }

    const stageOut = join(staging, `${fileBase}.glb`);
    execFileSync(
      process.execPath,
      [
        cliPath,
        'optimize',
        join(run.dir, 'upgraded.glb'),
        stageOut,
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
      { stdio: 'pipe' },
    );

    const glbBytes = statSync(stageOut).size;
    const srcJson = readGlbJson(join(run.dir, 'upgraded.glb'));
    const dstJson = readGlbJson(stageOut);
    const ext = dstJson.extensionsUsed ?? [];
    if (ext.includes('KHR_draco_mesh_compression') || ext.includes('EXT_meshopt_compression')) {
      throw new Error(`${stem}: 产出含 Draco/Meshopt 压缩，违反零新增解码器约束`);
    }
    const srcAnimCount = (srcJson.animations ?? []).length;
    const dstAnimCount = (dstJson.animations ?? []).length;
    if (srcAnimCount > 0 && dstAnimCount === 0) {
      throw new Error(`${stem}: 压缩后动画丢失（${srcAnimCount} → 0）`);
    }

    const { meta, addedParticleBytes, pendingParticleCopies } = compactMeta(run.dir);
    const metaJson = JSON.stringify(meta);
    const metaBytes = Buffer.byteLength(metaJson, 'utf-8');

    // 预算门禁（增量判断，超预算则放弃该 stem，零磁盘写入）
    const projected =
      totals.glbBytes + totals.metaBytes + totals.particleBytes + glbBytes + metaBytes + addedParticleBytes;
    if (projected > BUDGET_BYTES) {
      const needKb = ((glbBytes + metaBytes + addedParticleBytes) / 1024).toFixed(0);
      const currentMb = ((totals.glbBytes + totals.metaBytes + totals.particleBytes) / 1048576).toFixed(2);
      console.warn(
        `  [budget] 跳过 ${stem}：需 ${needKb}KB，将超过预算 ${(BUDGET_BYTES / 1048576).toFixed(1)}MB（当前 ${currentMb}MB）`,
      );
      continue;
    }

    // 预算通过后再落盘粒子贴图、GLB 与 meta，避免超预算产生孤儿贴图
    mkdirSync(particlesDir, { recursive: true });
    for (const copy of pendingParticleCopies) {
      if (!existsSync(copy.dst)) copyFileSync(copy.src, copy.dst);
    }
    copyFileSync(stageOut, outGlb);
    writeFileSync(outMeta, `${metaJson}\n`, 'utf-8');
    totals.glbBytes += glbBytes;
    totals.metaBytes += metaBytes;
    totals.particleBytes += addedParticleBytes;
    accountFor(stem, {
      stem,
      catalogId: entry?.id ?? stem,
      keepSolid: Boolean(entry?.keepSolid),
      refs,
      batch: run.batch,
      rawBytes: run.glbBytes,
      glbBytes,
      metaBytes,
      glb: `vfx/skill_fx/${fileBase}.glb`,
      meta: `vfx/skill_fx/${fileBase}.meta.json`,
      animations: { src: srcAnimCount, out: dstAnimCount },
      extensionsUsed: ext,
      particleTextures: new Set(Object.values(meta.particleTexFileMap)).size,
    });
    console.log(
      `  #${kept.size} ${stem}: raw ${(run.glbBytes / 1024).toFixed(0)}KB → glb ${(glbBytes / 1024).toFixed(0)}KB` +
        ` (${Math.round((glbBytes / run.glbBytes) * 100)}%) + meta ${(metaBytes / 1024).toFixed(1)}KB + pt ${(addedParticleBytes / 1024).toFixed(1)}KB | refs=${refs}`,
    );
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}

if (!DRY_RUN) {
  const entries = [...kept.values()].sort((a, b) => a.stem.localeCompare(b.stem));
  const manifest = {
    schemaVersion: '1.0.0',
    generatedBy: 'apps/client/scripts/bundle-skill-vfx.mjs',
    tool: '@gltf-transform/cli@4.5.1 optimize (texture-compress=webp, texture-size=' + TEXTURE_SIZE + ', compress=false, join=false, flatten=false)',
    budgets: { maxFiles: MAX_FILES, budgetMb: Number(argValue('budget-mb', '9')) },
    totals: {
      files: entries.length,
      glbBytes: entries.reduce((s, e) => s + e.glbBytes, 0),
      metaBytes: entries.reduce((s, e) => s + e.metaBytes, 0),
      rawBytes: entries.reduce((s, e) => s + e.rawBytes, 0),
      glbTotalBytes: entries.reduce((s, e) => s + e.glbBytes, 0),
    },
    entries,
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  console.log(
    `[bundle-skill-vfx] done files=${entries.length} | raw=${(manifest.totals.rawBytes / 1048576).toFixed(2)}MB → ` +
      `glb=${(manifest.totals.glbBytes / 1048576).toFixed(2)}MB + meta=${(manifest.totals.metaBytes / 1024).toFixed(0)}KB`,
  );
}
