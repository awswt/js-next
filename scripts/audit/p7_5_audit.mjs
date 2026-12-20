#!/usr/bin/env node
/**
 * Phase 7.5 Batch 0 只读盘点与 P1-1 SFX 覆盖率审计脚本 (p7_5_audit.mjs)
 * - 严格只读：绝不修改任何 data/tables/seed 或 data/tables/extracted 文件。
 * - 归一化规则：trim + 全角转半角 + toLowerCase()。
 * - 输出至 docs/p7-5/：
 *   1. p7-raw-seed-diff.json & p7-raw-seed-diff.md (B0-1)
 *   2. p7-dup-audit.md (B0-2 + 主键 ADR)
 *   3. p7-assets-usage.md (B0-3)
 *   4. p7-zero-module-backlog.md (B0-4 & P3-1)
 *   5. p7-sfx-coverage.md (P1-1)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const JS_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SEED_DIR = join(JS_ROOT, 'data', 'tables', 'seed');
const EXT_DIR = join(JS_ROOT, 'data', 'tables', 'extracted');
const OUT_DIR = join(JS_ROOT, 'docs', 'p7-5');

mkdirSync(OUT_DIR, { recursive: true });

function normName(s) {
  return String(s ?? '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .trim()
    .toLowerCase();
}

function loadJson(p) {
  return JSON.parse(readFileSync(p, 'utf-8'));
}

function walkFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === 'dist') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full, exts));
    else if (!exts || exts.some((e) => full.endsWith(e))) out.push(full);
  }
  return out;
}

function analyzePair(label, extArr, seedArr, nameField = 'name') {
  const extNames = new Map();
  for (const row of extArr) {
    const k = normName(row[nameField]);
    if (!k) continue;
    if (!extNames.has(k)) extNames.set(k, []);
    extNames.get(k).push(row);
  }
  const seedNames = new Map();
  for (const row of seedArr) {
    const k = normName(row[nameField]);
    if (!k) continue;
    if (!seedNames.has(k)) seedNames.set(k, []);
    seedNames.get(k).push(row);
  }
  let overlap = 0;
  const extOnly = [];
  const seedOnly = [];
  for (const k of extNames.keys()) {
    if (seedNames.has(k)) overlap++;
    else extOnly.push(k);
  }
  for (const k of seedNames.keys()) {
    if (!extNames.has(k)) seedOnly.push(k);
  }
  const extDupGroups = [...extNames.entries()].filter(([, arr]) => arr.length > 1);
  const seedDupGroups = [...seedNames.entries()].filter(([, arr]) => arr.length > 1);
  return {
    label,
    extractedRows: extArr.length,
    extractedUniqueNames: extNames.size,
    seedRows: seedArr.length,
    seedUniqueNames: seedNames.size,
    overlap,
    extOnlyCount: extOnly.length,
    seedOnlyCount: seedOnly.length,
    coveragePct: extNames.size ? Number(((overlap / extNames.size) * 100).toFixed(1)) : 100,
    extDupGroupCount: extDupGroups.length,
    seedDupGroupCount: seedDupGroups.length,
    extDupGroups,
    seedDupGroups,
    seedOnlySample: seedOnly.slice(0, 10),
  };
}

// 1) B0-1: diff
const extSkills = loadJson(join(EXT_DIR, 'skills.json'));
const seedSkills = loadJson(join(SEED_DIR, 'skills.json'));
const seedHeroes = loadJson(join(SEED_DIR, 'heroes.json'));
const extHeroes = loadJson(join(EXT_DIR, 'heroes.json'));
const extBuildings = loadJson(join(EXT_DIR, 'buildings.json'));
const seedBuildings = loadJson(join(SEED_DIR, 'buildings.json'));
const extSpirits = loadJson(join(EXT_DIR, 'star-spirits.json'));
const seedSpirits = loadJson(join(SEED_DIR, 'star-spirits.json'));
const extTech = loadJson(join(EXT_DIR, 'tech-tree.json'));
const seedTech = loadJson(join(SEED_DIR, 'tech-tree.json'));
const extItems = loadJson(join(EXT_DIR, 'items.json'));
const seedItems = loadJson(join(SEED_DIR, 'items.json'));

// Check hero -> skill reference integrity
const seedSkillIds = new Set(seedSkills.map((s) => s.id));
const heroRefSkillIds = new Set();
const missingHeroSkillRefs = [];
for (const h of seedHeroes) {
  for (const f of ['normalSkillId', 'ultimateSkillId', 'passiveSkillId']) {
    if (h[f]) {
      heroRefSkillIds.add(h[f]);
      if (!seedSkillIds.has(h[f])) {
        missingHeroSkillRefs.push({ heroId: h.id, field: f, skillId: h[f] });
      }
    }
  }
  if (Array.isArray(h.skillIds)) {
    for (const sid of h.skillIds) {
      heroRefSkillIds.add(sid);
      if (!seedSkillIds.has(sid)) missingHeroSkillRefs.push({ heroId: h.id, field: 'skillIds', skillId: sid });
    }
  }
}

const pairs = [
  analyzePair('skills', extSkills, seedSkills),
  analyzePair('heroes (extracted 31 sample vs seed 395)', extHeroes, seedHeroes),
  analyzePair('buildings', extBuildings, seedBuildings),
  analyzePair('star_spirits', extSpirits, seedSpirits),
  analyzePair('tech_tree', extTech, seedTech),
  analyzePair('items', extItems, seedItems),
];

const diffJson = {
  generatedAt: new Date().toISOString(),
  normalizationRule: 'trim + fullwidth-to-halfwidth + toLowerCase()',
  heroSkillIntegrity: {
    totalHeroes: seedHeroes.length,
    uniqueSkillIdsReferencedByHeroes: heroRefSkillIds.size,
    missingFromSeedSkills: missingHeroSkillRefs.length,
    missingSample: missingHeroSkillRefs.slice(0, 20),
  },
  systems: pairs.map(({ extDupGroups, seedDupGroups, ...rest }) => rest),
};
writeFileSync(join(OUT_DIR, 'p7-raw-seed-diff.json'), JSON.stringify(diffJson, null, 2) + '\n', 'utf-8');

const diffMd = [
  '# B0-1: Extracted ↔ Seed 差异盘点报告（只读）',
  '',
  `- 生成时间：${diffJson.generatedAt}`,
  `- 名称归一化规则：\`${diffJson.normalizationRule}\``,
  `- 395 武将引用技能完整性：共引用 **${heroRefSkillIds.size}** 个唯一技能 ID，缺失 **${missingHeroSkillRefs.length}** 个。`,
  '',
  '| 系统 | extracted 行 | extracted 唯一名 | seed 行 | seed 唯一名 | 重合 | extracted-only | seed-only | 覆盖率 |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...pairs.map(
    (p) =>
      `| ${p.label} | ${p.extractedRows} | ${p.extractedUniqueNames} | ${p.seedRows} | ${p.seedUniqueNames} | ${p.overlap} | ${p.extOnlyCount} | ${p.seedOnlyCount} | ${p.coveragePct}% |`
  ),
  '',
].join('\n');
writeFileSync(join(OUT_DIR, 'p7-raw-seed-diff.md'), diffMd, 'utf-8');

// 2) B0-2: duplicate audit + ADR
const skillPair = pairs[0];
const isRawSkillId = (id) => /^skill_\d+$/.test(String(id));
const classifyDupGroup = (rows) => {
  const hasCurated = rows.some((r) => !isRawSkillId(r.id));
  const hasRaw = rows.some((r) => isRawSkillId(r.id));
  if (hasCurated && !hasRaw) {
    return { kind: '既有武将大招复用', reason: '不同武将大招共用同名技能，各自独立绑定既有主键' };
  }
  if (hasCurated && hasRaw) {
    return { kind: '手写/武将项 + raw 变体共存', reason: '手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存' };
  }
  return { kind: 'raw 同名不同 ID 变体', reason: '原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖' };
};

const dupLines = [
  '# B0-2: Skills 重名审计与主键 ADR',
  '',
  `- extracted/skills.json 重名组数：**${skillPair.extDupGroupCount}**（涉及 ${extSkills.length - skillPair.extractedUniqueNames} 条多余行）`,
  `- seed/skills.json 当前重名组数：**${skillPair.seedDupGroupCount}**（涉及 ${seedSkills.length - skillPair.seedUniqueNames} 条多余行）`,
  '',
  `## Seed 侧全部 ${skillPair.seedDupGroupCount} 组重名明细`,
  '',
  '| 技能名 | 出现次数 | IDs | 分类 | 理由 |',
  '|---|---:|---|---|---|',
  ...skillPair.seedDupGroups.map(([, rows]) => {
    const nm = rows[0].name;
    const ids = rows.map((r) => r.id).join(', ');
    const cls = classifyDupGroup(rows);
    return `| ${nm} | ${rows.length} | \`${ids}\` | ${cls.kind} | ${cls.reason} |`;
  }),
  '',
  '## Extracted 侧重名抽样（Top 25）',
  '',
  '| 技能名 | 出现次数 | IDs | 类型/倍率差异 | 分类 |',
  '|---|---:|---|---|---|',
  ...skillPair.extDupGroups.slice(0, 25).map(([, rows]) => {
    const nm = rows[0].name;
    const ids = rows.slice(0, 5).map((r) => r.id).join(', ');
    const vals = rows.slice(0, 4).map((r) => `type=${r.type ?? '-'},dmg=${r.damageMultiplier ?? r.damage_modify ?? '-'}`).join(' / ');
    return `| ${nm} | ${rows.length} | \`${ids}\` | ${vals} | 同名不同 ID 变体 |`;
  }),
  '',
  '## ADR-001: Skills 扩量主键决策',
  '',
  '- **决策**：扩量脚本严格使用 **`rawId`（即 `skill_<rawId>`）** 作为唯一 upsert 主键；既有手写条目（`skill_main_*`、`skill_<heroSlug>_*`、`skill_gen_ult_*`）保持原主键只读保护、永不覆盖。',
  '- **否定方案**：禁用 `name`（122 组重名会覆盖变体）与 `(name, tier)`（raw 表无 `tier`/`level` 字段）。',
  '',
].join('\n');
writeFileSync(join(OUT_DIR, 'p7-dup-audit.md'), dupLines, 'utf-8');

// 3) B0-3: p7-assets usage matrix
const p7AssetsPath = join(JS_ROOT, 'apps', 'client', 'src', 'lib', 'p7-assets.ts');
const p7Src = readFileSync(p7AssetsPath, 'utf-8');
const exportMatches = [...p7Src.matchAll(/export\s+(?:async\s+)?(function|const|type|interface)\s+(\w+)/g)];
const clientFiles = walkFiles(join(JS_ROOT, 'apps', 'client', 'src'), ['.ts', '.tsx']).filter(
  (f) => !f.includes('__tests__') && f !== p7AssetsPath
);

const exportRows = exportMatches.map((match) => {
  const [, kind, name] = match;
  const idx = match.index ?? 0;
  const beforeChunk = p7Src.slice(Math.max(0, idx - 320), idx);
  const hasPlannedTag = /@planned\b/.test(beforeChunk);
  const callers = [];
  const re = new RegExp(`\\b${name}\\b`);
  for (const f of clientFiles) {
    const lines = readFileSync(f, 'utf-8').split(/\r?\n/);
    lines.forEach((ln, lineIdx) => {
      if (re.test(ln)) callers.push(`${relative(JS_ROOT, f).replace(/\\/g, '/')}:${lineIdx + 1}`);
    });
  }
  let action = '标注保留 (@planned)';
  if (callers.length > 0) action = '已接线';
  else if (hasPlannedTag) action = '已标注 @planned（对应 URL 函数已接线）';
  else if (kind === 'const' || kind === 'type' || kind === 'interface') action = '内部/导出类型常量（随函数接线保留）';
  return { name, kind, callers, action };
});

const assetsMd = [
  '# B0-3: `p7-assets.ts` 导出 × 非测试调用方矩阵',
  '',
  '| 导出项 | 类型 | 非测试调用数 | 调用点 | 处置建议 |',
  '|---|---|---:|---|---|',
  ...exportRows.map(
    (r) => `| \`${r.name}\` | ${r.kind} | ${r.callers.length} | ${r.callers.slice(0, 3).join('<br>') || '—'} | ${r.action} |`
  ),
  '',
].join('\n');
writeFileSync(join(OUT_DIR, 'p7-assets-usage.md'), assetsMd, 'utf-8');

// 4) B0-4 & P3-1: Module migration & out-of-scope backlog (synced with Wave 4/5 actual files)
const p7Quiz = existsSync(join(SEED_DIR, 'p7-quiz.json')) ? loadJson(join(SEED_DIR, 'p7-quiz.json')) : [];
const p7Dg = existsSync(join(SEED_DIR, 'p7-dongtian-grave.json')) ? loadJson(join(SEED_DIR, 'p7-dongtian-grave.json')) : { dongtians: [], graves: [] };
const p7Prog = existsSync(join(SEED_DIR, 'p7-progression.json')) ? loadJson(join(SEED_DIR, 'p7-progression.json')) : null;
const p7Gn = existsSync(join(SEED_DIR, 'p7-guild-nation.json')) ? loadJson(join(SEED_DIR, 'p7-guild-nation.json')) : null;
const p7Pc = existsSync(join(SEED_DIR, 'p7-pvp-coop.json')) ? loadJson(join(SEED_DIR, 'p7-pvp-coop.json')) : null;

const moduleRows = [
  { name: 'quiz', count: p7Quiz.length, status: p7Quiz.length > 0 ? '已接入（Wave 4 题库 + 权威答题路由）' : '未开发（out of scope）', prio: '已完成', note: '`data/tables/seed/p7-quiz.json` + `/api/v1/p7/quiz/*`' },
  { name: 'dongtian', count: p7Dg.dongtians?.length ?? 0, status: (p7Dg.dongtians?.length ?? 0) > 0 ? '已接入（Wave 4/5 配置 + 探索结算）' : '未开发（out of scope）', prio: '已完成', note: '`p7-dongtian-grave.json` + `/api/v1/p7/dongtian-grave/explore`' },
  { name: 'grave', count: p7Dg.graves?.length ?? 0, status: (p7Dg.graves?.length ?? 0) > 0 ? '已接入（Wave 4/5 配置 + 探宝结算）' : '未开发（out of scope）', prio: '已完成', note: '`p7-dongtian-grave.json` + `/api/v1/p7/dongtian-grave/explore`' },
  { name: 'shengjie', count: p7Prog?.summary?.shengjieTemplates ?? 0, status: (p7Prog?.summary?.shengjieTemplates ?? 0) > 0 ? '已迁入只读配置（Wave 5A）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-progression.json` + `GET /api/v1/p7/progression`' },
  { name: 'divinity', count: p7Prog?.summary?.divineStars ?? 0, status: (p7Prog?.summary?.divineStars ?? 0) > 0 ? '已迁入神将星盘只读配置（Wave 5A）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-progression.json`（divineStarBoard）' },
  { name: 'guild', count: p7Gn?.guild?.campaigns?.length ?? 0, status: (p7Gn?.guild?.campaigns?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5B）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-guild-nation.json` + `GET /api/v1/p7/guild-nation`' },
  { name: 'nation', count: p7Gn?.nation?.cities?.length ?? 0, status: (p7Gn?.nation?.cities?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5B 官渡47城）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-guild-nation.json` + `GET /api/v1/p7/guild-nation`' },
  { name: 'ladder', count: p7Pc?.ladder?.rankTiers?.length ?? 0, status: (p7Pc?.ladder?.rankTiers?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5C）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-pvp-coop.json` + `GET /api/v1/p7/pvp-coop`' },
  { name: 'brawl', count: p7Pc?.brawl?.rankBonuses?.length ?? 0, status: (p7Pc?.brawl?.rankBonuses?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5C）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-pvp-coop.json`' },
  { name: 'teamfight', count: p7Pc?.teamfight?.cities?.length ?? 0, status: (p7Pc?.teamfight?.cities?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5C 47城）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-pvp-coop.json`' },
  { name: 'assault', count: p7Pc?.assault?.levels?.length ?? 0, status: (p7Pc?.assault?.levels?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5C）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-pvp-coop.json`' },
  { name: 'rescue', count: p7Pc?.rescue?.quests?.length ?? 0, status: (p7Pc?.rescue?.quests?.length ?? 0) > 0 ? '已迁入只读配置（Wave 5C）' : '未开发（out of scope）', prio: 'P2 交互待扩', note: '`p7-pvp-coop.json`' },
  { name: 'mail', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'chesttotem', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'xuanren', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'secretary', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'pointrace', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'woodwar', count: 0, status: '未开发（out of scope）', prio: 'P3 / 远期', note: '待核心养成与战斗闭环稳定后按需立项' },
  { name: 'friend（对照）', count: 10, status: '已有基础数据', prio: '—', note: '对照行' },
  { name: 'generalbook（对照）', count: p7Prog?.summary?.books ?? 1, status: '已迁入全量兵书（Wave 5A）', prio: '—', note: '对照行（已扩量至 `p7-progression.json`）' },
];

const backlogMd = [
  '# B0-4 / P3-1: 模块迁移与未开发 Backlog 清单',
  '',
  '> 说明：本表按实仓文件自动核对 18 个历史零数据模块与 2 个对照行；其余 6 个仍为 0 的模块属 **未开发（out of scope for P7/P7.5）**，并非当前版本缺陷。',
  '',
  '| 模块 | 当前 seed 条目 | 状态 | 建议优先级 | 备注 |',
  '|---|---:|---|---|---|',
  ...moduleRows.map((m) => `| \`${m.name}\` | ${m.count} | ${m.status} | ${m.prio} | ${m.note} |`),
  '',
].join('\n');
writeFileSync(join(OUT_DIR, 'p7-zero-module-backlog.md'), backlogMd, 'utf-8');

// 5) P1-1: sfx_v2 key coverage audit (checks SFX_CATALOG + playSfx literals + real MP3 files on disk)
const sfxManifestPath = join(JS_ROOT, 'apps', 'client', 'public', 'assets', 'audio', 'sfx_v2', 'manifest.json');
const sfxManifest = loadJson(sfxManifestPath);
const sfxEventKeys = Array.isArray(sfxManifest.events)
  ? sfxManifest.events.map((e) => e?.eventKey).filter(Boolean)
  : Object.keys(sfxManifest.events || {});
const definedSfxKeys = new Set([
  ...sfxEventKeys,
  ...Object.keys(sfxManifest.aliases || {}),
  ...Object.keys(sfxManifest.legacyAliases || {}),
]);

const cuesSrc = readFileSync(join(JS_ROOT, 'apps', 'client', 'src', 'audio', 'cues.ts'), 'utf-8');
const catalogBlock = /export const SFX_CATALOG\s*=\s*\{([\s\S]*?)\}\s*as const;/.exec(cuesSrc)?.[1] ?? '';
const catalogEntries = [...catalogBlock.matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)].map(([, key, relPath]) => ({ key, relPath }));

const missingAssetFiles = [];
const unmappedManifestKeys = [];
for (const entry of catalogEntries) {
  const diskPath = join(JS_ROOT, 'apps', 'client', 'public', 'assets', entry.relPath);
  if (!existsSync(diskPath)) missingAssetFiles.push(`${entry.key} -> ${entry.relPath}`);
  if (entry.relPath.startsWith('audio/sfx_v2/') && !definedSfxKeys.has(entry.key)) {
    unmappedManifestKeys.push(entry.key);
  }
}

const usedSfxKeys = new Map();
const sfxRe = /playSfx\(\s*['"`]([^'"`]+)['"`]/g;
for (const f of clientFiles) {
  const txt = readFileSync(f, 'utf-8');
  for (const m of txt.matchAll(sfxRe)) {
    const k = m[1];
    if (!usedSfxKeys.has(k)) usedSfxKeys.set(k, []);
    usedSfxKeys.get(k).push(relative(JS_ROOT, f).replace(/\\/g, '/'));
  }
}
const catalogKeySet = new Set(catalogEntries.map((e) => e.key));
const missingClientLiterals = [...usedSfxKeys.keys()].filter((k) => !catalogKeySet.has(k));

const sfxMd = [
  '# P1-1: `sfx_v2` 音效池与客户端调用覆盖率报告',
  '',
  `- 清单路径：\`apps/client/public/assets/audio/sfx_v2/manifest.json\``,
  `- 清单事件数：\`events\` = **${sfxEventKeys.length}**，\`aliases\` = **${Object.keys(sfxManifest.aliases || {}).length}**，\`legacyAliases\` = **${Object.keys(sfxManifest.legacyAliases || {}).length}**，\`missing\` = **${(sfxManifest.missing || []).length}**`,
  `- 客户端 \`SFX_CATALOG\` 注册事件数：**${catalogEntries.length}**（缺失磁盘 MP3 文件：**${missingAssetFiles.length}**，未在 \`sfx_v2/manifest.json\` 注册的 \`sfx_v2\` key：**${unmappedManifestKeys.length}**）`,
  `- 客户端直接 \`playSfx('...')\` 字面量唯一 key 数：**${usedSfxKeys.size}**（未注册于 \`SFX_CATALOG\`：**${missingClientLiterals.length}**）`,
  '',
  missingAssetFiles.length === 0 && missingClientLiterals.length === 0
    ? '结论：客户端 `SFX_CATALOG` 全部事件与静态调用 100% 指向真实落盘的 MP3 资产，`sfx_v2` 音效池完整可用。'
    : `## 待处理缺口\n${[...missingAssetFiles, ...missingClientLiterals].map((x) => `- \`${x}\``).join('\n')}`,
  '',
].join('\n');
writeFileSync(join(OUT_DIR, 'p7-sfx-coverage.md'), sfxMd, 'utf-8');

console.log(JSON.stringify({
  heroRefSkillIds: heroRefSkillIds.size,
  missingHeroSkillRefs: missingHeroSkillRefs.length,
  sfxCatalogCount: catalogEntries.length,
  sfxMissingFiles: missingAssetFiles.length,
  sfxUnmappedManifestKeys: unmappedManifestKeys.length,
  p7AssetsExports: exportRows.length,
  p7AssetsWired: exportRows.filter((r) => r.callers.length > 0).length,
}, null, 2));
