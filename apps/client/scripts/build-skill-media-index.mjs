#!/usr/bin/env node
/**
 * Wave A2 / Ch.80 + Ch.79：从原版数值表生成技能级媒体派发索引（确定性可复现，零运行时解析）。
 *
 * 输入（只读）：
 *   - data/tables/seed/battle-parity.json  : 原版 skills / skill_animations / battle_effects / skill_sounds
 *   - data/tables/seed/skills.json         : 现代技能表（skill_<num> 直映原版 skills.id；命名技能按中文名精确匹配）
 *   - apps/client/src/scenes/battle/vfx/batch-vfx-catalog.generated.json : 780 套 VFX 目录索引
 *   - apps/client/public/assets/vfx/upgraded_pro/*.glb|*.meta.json      : 已内置核心 34 套 GLB
 *   - apps/client/public/assets/vfx/skill_fx/*.glb|*.meta.json          : `bundle-skill-vfx.mjs` 产出的压缩技能批次
 *   - apps/client/public/assets/audio/sfx_v2/*.mp3                      : 88 个原版战斗音效落盘校验
 *
 * 输出（写入仓库，供运行时直接 import）：
 *   - apps/client/src/scenes/battle/vfx/skill-vfx-index.generated.json
 *   - apps/client/src/audio/skill-sfx-index.generated.json
 *
 * 关键口径（与 Assembly-CSharp-firstpass.dll 反汇编一致）：
 *   - skill_animations 四槽：skill_handle_effect / skill_attack_effect / skill_fly_effect_id / skill_hit_effect
 *     → battle_effects.name（stem）→ VFX 目录条目 → 已内置 GLB；
 *   - skill_sounds.id === skill_animations.id；handle/attack/fly_effect/hit_effect 四段音效名；
 *   - `winds_07` 为源表悬空引用，别名回退 `winds_06`；`"-"` 表示静音；
 *   - 不臆造映射：现代命名技能（如 `skill_guanyu_ult`「武圣·青龙横斩」）若在 skills.json 与
 *     battle-parity.skills 中找不到同名或 `skill_<num>` 关联，则不进入索引，由核心武将 VFX/音频档案兜底。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');
const clientRoot = resolve(__dirname, '..');
const seedDir = resolve(repoRoot, 'data', 'tables', 'seed');
const assetsRoot = resolve(clientRoot, 'public', 'assets');
const vfxRoot = resolve(assetsRoot, 'vfx');
const sfxDir = resolve(assetsRoot, 'audio', 'sfx_v2');

const VFX_INDEX_OUT = resolve(clientRoot, 'src', 'scenes', 'battle', 'vfx', 'skill-vfx-index.generated.json');
const SFX_INDEX_OUT = resolve(clientRoot, 'src', 'audio', 'skill-sfx-index.generated.json');

const LEGACY_SFX_ALIASES = { winds_07: 'winds_06' };
const LEGACY_SFX_PATTERN = /^[a-z][a-z0-9_]*$/;
const LEGACY_SFX_DEFAULT = 'chop_03';

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

function num(value, fallback) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeLegacySound(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (!name || name === '-') return null;
  const resolved = LEGACY_SFX_ALIASES[name] ?? name;
  if (!LEGACY_SFX_PATTERN.test(resolved)) {
    throw new Error(`非法原版音效名：${JSON.stringify(raw)}`);
  }
  return resolved;
}

// ---------------------------------------------------------------------------
// 1. 读取源码表
// ---------------------------------------------------------------------------
const parity = readJson(resolve(seedDir, 'battle-parity.json'));
const T = parity.tables;
const modernSkills = readJson(resolve(seedDir, 'skills.json'));
const catalog = readJson(
  resolve(clientRoot, 'src', 'scenes', 'battle', 'vfx', 'batch-vfx-catalog.generated.json'),
);

const origSkillsById = new Map(T.skills.map((row) => [row.id, row]));
const origSkillsByName = new Map();
for (const row of [...T.skills].sort((a, b) => a.id - b.id)) {
  if (typeof row.name === 'string' && row.name && !origSkillsByName.has(row.name)) {
    origSkillsByName.set(row.name, row);
  }
}
const skillAnimationsById = new Map(
  T.skill_animations.filter((row) => row.id !== undefined).map((row) => [row.id, row]),
);
const battleEffectsById = new Map(T.battle_effects.map((row) => [row.id, row]));
const skillSoundsById = new Map(
  T.skill_sounds.filter((row) => row.id !== undefined).map((row) => [row.id, row]),
);

const catalogById = new Map(catalog.entries.map((entry) => [entry.id, entry]));
const catalogByStem = new Map();
for (const entry of catalog.entries) {
  if (!catalogByStem.has(entry.stem)) catalogByStem.set(entry.stem, entry);
}

// ---------------------------------------------------------------------------
// 2. 扫描已内置的 VFX 资产（核心 34 套 + 压缩技能批次）
// ---------------------------------------------------------------------------
/** @type {Record<string, {g: string, m: string, k: boolean, t: 'core' | 'skill'}>} */
const bundledAssets = {};
const bundledStats = { core: 0, skill: 0, skippedMissingMeta: 0, duplicateStems: 0 };

function registerBundledDir(dirName, tier) {
  const dir = resolve(vfxRoot, dirName);
  if (!existsSync(dir)) return;
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.glb'))
    .sort();
  for (const file of files) {
    const base = file.slice(0, -4);
    const metaFile = `${base}.meta.json`;
    if (!existsSync(resolve(dir, metaFile))) {
      bundledStats.skippedMissingMeta += 1;
      continue;
    }
    const [key, fileStem = key] = base.split('__');
    // 目录条目归属：优先精确 id，其次按 stem 找（zhaoyun_qiang → vfx_zhaoyun_qiang）。
    const entry =
      catalogById.get(key) ?? catalogById.get(fileStem) ?? catalogByStem.get(fileStem) ?? catalogByStem.get(key) ?? null;
    const stem = entry?.stem ?? fileStem ?? key;
    if (bundledAssets[stem]) {
      bundledStats.duplicateStems += 1;
      // 同名 stem 已有更高优先级资产（先扫描 upgraded_pro，再扫描 skill_fx）。
      continue;
    }
    bundledAssets[stem] = {
      g: `vfx/${dirName}/${file}`,
      m: `vfx/${dirName}/${metaFile}`,
      k: Boolean(entry?.keepSolid),
      t: tier,
    };
    bundledStats[tier] += 1;
  }
}

registerBundledDir('upgraded_pro', 'core');
registerBundledDir('skill_fx', 'skill');

// 注册 Wave R4-Art-2 全量压缩批次（含复用 battle_scenes/spirit_beasts 的 GLB 与纯粒子条目）
const allFxManifestPath = resolve(vfxRoot, 'all_fx', 'manifest.json');
if (existsSync(allFxManifestPath)) {
  const allFxManifest = readJson(allFxManifestPath);
  for (const item of allFxManifest.entries ?? []) {
    if (!item || !item.glbPath || !item.metaPath) continue;
    const absGlb = resolve(assetsRoot, item.glbPath);
    const absMeta = resolve(assetsRoot, item.metaPath);
    if (!existsSync(absGlb) || !existsSync(absMeta)) continue;
    const entry = catalogById.get(item.catalogId) ?? catalogByStem.get(item.stem) ?? null;
    const stem = entry?.stem ?? item.stem;
    if (!stem || bundledAssets[stem]) {
      bundledStats.duplicateStems += 1;
      continue;
    }
    bundledAssets[stem] = {
      g: item.glbPath,
      m: item.metaPath,
      k: Boolean(item.keepSolid ?? entry?.keepSolid),
      t: 'all',
    };
    bundledStats.all = (bundledStats.all ?? 0) + 1;
  }
}

// ---------------------------------------------------------------------------
// 3. 现代技能 → 原版 skills → skill_animations
// ---------------------------------------------------------------------------
function resolveOrigSkill(modern) {
  const id = typeof modern.id === 'string' ? modern.id : '';
  const numericMatch = /^skill_(\d+)$/.exec(id);
  if (numericMatch) {
    const byId = origSkillsById.get(Number(numericMatch[1]));
    if (byId) return byId;
  }
  if (typeof modern.name === 'string' && modern.name) {
    return origSkillsByName.get(modern.name) ?? null;
  }
  return null;
}

const EFFECT_ROLES = [
  ['h', 'skill_handle_effect', 'skill_handle_time', 0, 1.0],
  ['a', 'skill_attack_effect', 'skill_attack_effect_time', 0, 0.8],
  ['f', 'skill_fly_effect_id', 'skill_fly_effect_during_time', 'skill_fly_effect_start_time', 0.8],
  ['i', 'skill_hit_effect', 'skill_hit_effect_time', 'skill_hit_delay_time', 0.7],
];

/** 构造一条 skill_animations 行的 VFX 角色表（只保留能落到 battle_effects.name 的槽位）。 */
function buildAnimationCues(anim) {
  if (!anim) return null;
  const cues = {};
  for (const [role, effectCol, durationCol, delaySource, fallbackDur] of EFFECT_ROLES) {
    const effectRow = battleEffectsById.get(anim[effectCol]);
    const stem = effectRow?.name;
    if (typeof stem !== 'string' || !stem || stem === '-') continue;
    let delaySec = 0;
    let durationSec;
    if (role === 'f') {
      delaySec = num(anim[delaySource], 0);
      durationSec = num(anim.skill_fly_effect_during_time, 0) || num(anim.skill_fly_effect_time, fallbackDur);
    } else if (role === 'i') {
      delaySec = num(anim[delaySource], 0.12);
      durationSec = num(anim[durationCol], fallbackDur);
    } else {
      durationSec = num(anim[durationCol], fallbackDur);
    }
    cues[role] = {
      s: stem,
      d: Math.max(0, Math.min(2500, Math.round(delaySec * 1000))),
      dur: Math.max(0.35, Math.min(2.6, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : fallbackDur)),
    };
  }
  return Object.keys(cues).length > 0 ? cues : null;
}

const animationCueCache = new Map();
function animationCues(animId) {
  if (animationCueCache.has(animId)) return animationCueCache.get(animId);
  const cues = buildAnimationCues(skillAnimationsById.get(animId));
  animationCueCache.set(animId, cues);
  return cues;
}

// ---------------------------------------------------------------------------
// 4. VFX 索引：现代技能 → animationId → 四槽 stem → 已内置 GLB（未内置的槽位丢弃，绝不发 404）
// ---------------------------------------------------------------------------
const vfxSkills = {};
const vfxNames = {};
const vfxAnimations = {};
const vfxStats = {
  modernSkills: modernSkills.length,
  mappedToOriginal: 0,
  resolvedAnimations: 0,
  animationsWithAnyEffect: 0,
  animationsWithBundledFx: 0,
  skillsWithBundledFx: 0,
  namedLookupEntries: 0,
  droppedUnbundledSlots: 0,
};

function pruneToBundled(cues) {
  const out = {};
  for (const role of ['h', 'a', 'f', 'i']) {
    const cue = cues?.[role];
    if (!cue) continue;
    if (!bundledAssets[cue.s]) {
      vfxStats.droppedUnbundledSlots += 1;
      continue;
    }
    out[role] = { ...cue };
  }
  // 仅当 handle 槽也已内置播放时，attack 槽才顺延 handle 时长；避免 handle 被丢弃后 attack 空等 2~2.5s。
  if (out.h && out.a && out.a.d === 0) {
    out.a.d = Math.max(0, Math.min(2500, Math.round(out.h.dur * 1000)));
  }
  return Object.keys(out).length > 0 ? out : null;
}

for (const modern of modernSkills) {
  const orig = resolveOrigSkill(modern);
  if (!orig) continue;
  vfxStats.mappedToOriginal += 1;
  const animId = orig.idskill_animation;
  if (animId === undefined || animId === null || !skillAnimationsById.has(animId)) continue;
  vfxStats.resolvedAnimations += 1;
  const rawCues = animationCues(animId);
  if (rawCues) vfxStats.animationsWithAnyEffect += 1;
  const pruned = pruneToBundled(rawCues);
  if (!pruned) continue;
  vfxAnimations[animId] = pruned;
  vfxSkills[modern.id] = animId;
  vfxStats.skillsWithBundledFx += 1;
}

// 原版技能名直接查（`_skillName` 为非现代命名或调试场景）
for (const orig of T.skills) {
  if (typeof orig.name !== 'string' || !orig.name) continue;
  const animId = orig.idskill_animation;
  if (animId === undefined || !vfxAnimations[animId]) continue;
  if (!(orig.name in vfxNames)) {
    vfxNames[orig.name] = animId;
    vfxStats.namedLookupEntries += 1;
  }
}
vfxStats.animationsWithBundledFx = Object.keys(vfxAnimations).length;

const vfxIndex = {
  schemaVersion: '1.0.0',
  generatedBy: 'apps/client/scripts/build-skill-media-index.mjs',
  source: {
    battleParity: 'data/tables/seed/battle-parity.json',
    skills: 'data/tables/seed/skills.json',
    catalog: 'apps/client/src/scenes/battle/vfx/batch-vfx-catalog.generated.json',
  },
  stats: {
    ...vfxStats,
    bundledCoreCount: bundledStats.core,
    bundledSkillCount: bundledStats.skill,
  },
  assets: bundledAssets,
  skills: vfxSkills,
  names: vfxNames,
  animations: vfxAnimations,
};

mkdirSync(dirname(VFX_INDEX_OUT), { recursive: true });
writeFileSync(VFX_INDEX_OUT, `${JSON.stringify(vfxIndex)}\n`, 'utf-8');

// ---------------------------------------------------------------------------
// 5. SFX 索引：skill_sounds.id === skill_animations.id，四段音效名 → 落盘校验
// ---------------------------------------------------------------------------
const SFX_ROLES = [
  ['h', 'handle', 'handle'],
  ['a', 'attack', 'attack'],
  ['f', 'fly_effect', 'fly'],
  ['i', 'hit_effect', 'hit'],
];

function buildSfxRow(animId) {
  const sounds = skillSoundsById.get(animId);
  if (!sounds) return null;
  const anim = skillAnimationsById.get(animId) ?? {};
  const handleDurSec = num(anim.skill_handle_time, 0);
  const row = {};
  let count = 0;
  for (const [role, column] of SFX_ROLES) {
    const name = normalizeLegacySound(sounds[column]);
    if (!name) continue;
    let delaySec = 0;
    if (role === 'a') {
      delaySec = handleDurSec > 0 ? handleDurSec : 0;
    } else if (role === 'f') {
      delaySec = num(anim.skill_fly_effect_start_time, 0);
    } else if (role === 'i') {
      const hitDelay = anim.skill_hit_delay_time;
      delaySec = num(hitDelay !== undefined && hitDelay !== null ? hitDelay : 0.12, 0.12);
    }
    row[role] = {
      n: name,
      d: Math.max(0, Math.min(2500, Math.round(delaySec * 1000))),
    };
    count += 1;
  }
  return count > 0 ? row : null;
}

const sfxRows = {};
const sfxSkills = {};
const sfxNames = {};
const sfxStats = {
  modernSkills: modernSkills.length,
  mappedToOriginal: 0,
  resolvedAnimations: 0,
  animationsWithSfx: 0,
  skillsWithSfx: 0,
  distinctSoundNames: 0,
  missingOnDisk: 0,
  emptySkillSoundRows: 0,
  mappedWithoutSfx: 0,
};

for (const animId of skillAnimationsById.keys()) {
  const row = buildSfxRow(animId);
  if (row) {
    sfxRows[animId] = row;
  } else if (skillSoundsById.has(animId)) {
    sfxStats.emptySkillSoundRows += 1;
  }
}
sfxStats.animationsWithSfx = Object.keys(sfxRows).length;

for (const modern of modernSkills) {
  const orig = resolveOrigSkill(modern);
  if (!orig) continue;
  sfxStats.mappedToOriginal += 1;
  const animId = orig.idskill_animation;
  if (animId === undefined || animId === null || !skillAnimationsById.has(animId)) continue;
  sfxStats.resolvedAnimations += 1;
  if (!sfxRows[animId]) {
    sfxStats.mappedWithoutSfx += 1;
    continue;
  }
  sfxSkills[modern.id] = animId;
  sfxStats.skillsWithSfx += 1;
}

for (const orig of T.skills) {
  if (typeof orig.name !== 'string' || !orig.name) continue;
  const animId = orig.idskill_animation;
  if (animId === undefined || !sfxRows[animId]) continue;
  if (!(orig.name in sfxNames)) sfxNames[orig.name] = animId;
}

for (const modern of modernSkills) {
  if (typeof modern.name !== 'string' || !modern.name) continue;
  const animId = sfxSkills[modern.id];
  if (animId === undefined) continue;
  if (!(modern.name in sfxNames)) sfxNames[modern.name] = animId;
}

const distinctNames = new Set();
for (const row of Object.values(sfxRows)) {
  for (const cue of Object.values(row)) {
    distinctNames.add(cue.n);
    if (!existsSync(resolve(sfxDir, `${cue.n}.mp3`))) sfxStats.missingOnDisk += 1;
  }
}
sfxStats.distinctSoundNames = distinctNames.size;

const sfxIndex = {
  schemaVersion: '1.0.0',
  generatedBy: 'apps/client/scripts/build-skill-media-index.mjs',
  source: {
    battleParity: 'data/tables/seed/battle-parity.json',
    skills: 'data/tables/seed/skills.json',
    sfxDir: 'apps/client/public/assets/audio/sfx_v2',
  },
  constants: { defaultFallback: LEGACY_SFX_DEFAULT, aliases: LEGACY_SFX_ALIASES },
  stats: { ...sfxStats, soundNames: [...distinctNames].sort() },
  skills: sfxSkills,
  names: sfxNames,
  rows: sfxRows,
};

mkdirSync(dirname(SFX_INDEX_OUT), { recursive: true });
writeFileSync(SFX_INDEX_OUT, `${JSON.stringify(sfxIndex)}\n`, 'utf-8');

// ---------------------------------------------------------------------------
// 6. 汇总输出（供 CI / 文档引用）
// ---------------------------------------------------------------------------
console.log(
  `[skill-media-index] VFX: bundled(core=${bundledAssets && Object.values(bundledAssets).filter((a) => a.t === 'core').length}, skill=${Object.values(bundledAssets).filter((a) => a.t === 'skill').length}) ` +
    `| skillsWithBundledFx=${vfxStats.skillsWithBundledFx}/${vfxStats.modernSkills} | animations=${vfxStats.animationsWithBundledFx} | droppedUnbundledSlots=${vfxStats.droppedUnbundledSlots} | names=${vfxStats.namedLookupEntries}`,
);
console.log(
  `[skill-media-index] SFX: rows=${sfxStats.animationsWithSfx} | skillsWithSfx=${sfxStats.skillsWithSfx}/${sfxStats.modernSkills} | distinctNames=${sfxStats.distinctSoundNames} | missingOnDisk=${sfxStats.missingOnDisk} | emptyRows=${sfxStats.emptySkillSoundRows}`,
);
if (sfxStats.missingOnDisk > 0) {
  console.error('[skill-media-index] 存在未落盘的原版音效，索引已生成但请先补齐 sfx_v2 文件。');
  process.exitCode = 1;
}
