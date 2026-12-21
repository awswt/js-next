#!/usr/bin/env node
/**
 * Phase 7.5 旧版原版内容迁移与适配改造脚本 (p7_5_migrate_data.mjs)
 * - 严格只读 data/tables/extracted/*.json（绝不修改解包基线）。
 * - 幂等 upsert 至 data/tables/seed/{skills,star-spirits,tech-tree,items}.json：
 *   - 绝不覆盖既有手写/武将绑定条目；
 *   - Skills 以 rawId (skill_<N>) 为唯一主键，先分级过滤怪物/测试/空描述条目并产出
 *     docs/p7-5/skills-classification.csv、skills-denylist.json、p7-skills-absorb-report.md；
 *   - Star Spirits (6 -> 30)、Tech Tree (7 -> 41)、有效 Items (14 -> 62) 幂等迁移。
 * - 二次运行 diff = 0。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const JS_ROOT = 'E:\\google\\workspace\\js\\js-next';
const SEED_DIR = join(JS_ROOT, 'data', 'tables', 'seed');
const EXT_DIR = join(JS_ROOT, 'data', 'tables', 'extracted');
const DOCS_DIR = join(JS_ROOT, 'docs', 'p7-5');

mkdirSync(DOCS_DIR, { recursive: true });

const loadJson = (p) => JSON.parse(readFileSync(p, 'utf-8'));
const saveJsonIfChanged = (p, data) => {
  const next = JSON.stringify(data, null, 2) + '\n';
  const prev = readFileSync(p, 'utf-8');
  if (prev === next) return false;
  writeFileSync(p, next, 'utf-8');
  return true;
};

// 1) P0-1: Skills 分级迁移（主键 = rawId skill_<N>，保护既有手写/武将绑定项）
const DENY_PATTERNS = [
  /测试|test|debug|temp|占位|废弃|无名|未配置|待定|空技能/i,
  /^(怪物|小怪|野怪|副本|boss|npc)/i,
  /^skill_\d+$/i,
];

function classifySkill(s) {
  const name = String(s.name || '').trim();
  const desc = String(s.description || '').trim();
  if (!name || name.length < 2) return { category: 'DEPRECATED', reason: 'empty_or_too_short_name' };
  for (const re of DENY_PATTERNS) {
    if (re.test(name)) return { category: 'INTERNAL_OR_MONSTER', reason: `matched_denylist_pattern:${re.source}` };
  }
  const hasMeaningfulDesc = desc.length >= 4 && desc !== name;
  const hasCombatValue = Number(s.multiplier || 0) > 0 || (Array.isArray(s.effects) && s.effects.length > 0);
  if (!hasMeaningfulDesc && !hasCombatValue) {
    return { category: 'INTERNAL_BUFF_TEMPLATE', reason: 'no_meaningful_desc_and_zero_combat_effect' };
  }
  return { category: 'PLAYER_VISIBLE', reason: hasMeaningfulDesc ? 'valid_desc_and_schema' : 'valid_combat_multiplier_or_effect' };
}

const seedSkillsPath = join(SEED_DIR, 'skills.json');
const seedSkills = loadJson(seedSkillsPath);
const extSkills = loadJson(join(EXT_DIR, 'skills.json'));

const existingSkillIds = new Set(seedSkills.map((s) => s.id));
const beforeSkillCount = seedSkills.length;
const beforeUniqueSkillNames = new Set(seedSkills.map((s) => String(s.name || '').trim().toLowerCase())).size;

const classificationRows = ['id,name,category,reason'];
const denylist = [];
const addedSkills = [];

for (const s of extSkills) {
  const id = String(s.id || '').trim();
  if (!id || existingSkillIds.has(id)) continue;
  const cls = classifySkill(s);
  const safeName = String(s.name || '').replace(/[",\r\n]/g, ' ');
  classificationRows.push(`"${id}","${safeName}","${cls.category}","${cls.reason}"`);
  if (cls.category === 'PLAYER_VISIBLE') {
    addedSkills.push(s);
    existingSkillIds.add(id);
  } else {
    denylist.push({ id, name: s.name || '', category: cls.category, reason: cls.reason });
  }
}

const mergedSkills = [...seedSkills, ...addedSkills];
const skillsChanged = saveJsonIfChanged(seedSkillsPath, mergedSkills);
const afterUniqueSkillNames = new Set(mergedSkills.map((s) => String(s.name || '').trim().toLowerCase())).size;

writeFileSync(join(DOCS_DIR, 'skills-classification.csv'), classificationRows.join('\n') + '\n', 'utf-8');
writeFileSync(join(DOCS_DIR, 'skills-denylist.json'), JSON.stringify(denylist, null, 2) + '\n', 'utf-8');
writeFileSync(
  join(DOCS_DIR, 'p7-skills-absorb-report.md'),
  [
    '# P0-1: Skills 分级吸收报告',
    '',
    `- 主键策略：\`rawId\`（\`skill_<N>\`），既有 ${beforeSkillCount} 条手写/武将绑定技能 100% 保留未覆盖。`,
    `- 吸收前：\`seed/skills.json\` = **${beforeSkillCount}** 条（唯一名 **${beforeUniqueSkillNames}**）`,
    `- 本次新增（\`PLAYER_VISIBLE\`）：**${addedSkills.length}** 条`,
    `- 拦截进 \`denylist\`：**${denylist.length}** 条（见 \`docs/p7-5/skills-denylist.json\` 与 \`skills-classification.csv\`）`,
    `- 吸收后：\`seed/skills.json\` = **${mergedSkills.length}** 条（唯一名 **${afterUniqueSkillNames}**）`,
    `- 文件是否变更：\`${skillsChanged}\``,
    '',
  ].join('\n'),
  'utf-8'
);

// 2) P2-1: Star Spirits (6 -> 30)
const seedSpiritsPath = join(SEED_DIR, 'star-spirits.json');
const seedSpirits = loadJson(seedSpiritsPath);
const extSpirits = loadJson(join(EXT_DIR, 'star-spirits.json'));
const spiritIds = new Set(seedSpirits.map((x) => x.id));
let spiritsAdded = 0;
for (const sp of extSpirits) {
  if (sp.id && !spiritIds.has(sp.id)) {
    seedSpirits.push(sp);
    spiritIds.add(sp.id);
    spiritsAdded++;
  }
}
const spiritsChanged = saveJsonIfChanged(seedSpiritsPath, seedSpirits);

// 3) P2-1: Tech Tree (7 -> 41, server-loaded only; cap level curve cleanly if needed while preserving schema)
const seedTechPath = join(SEED_DIR, 'tech-tree.json');
const seedTech = loadJson(seedTechPath);
const extTech = loadJson(join(EXT_DIR, 'tech-tree.json'));
const techIds = new Set(seedTech.map((x) => x.id));
let techAdded = 0;
for (const tc of extTech) {
  if (tc.id && !techIds.has(tc.id)) {
    seedTech.push(tc);
    techIds.add(tc.id);
    techAdded++;
  }
}
const techChanged = saveJsonIfChanged(seedTechPath, seedTech);

// 4) P2-1: Items (14 -> 62) — preserve authentic extracted rarities, skipping unimplemented placeholder accessories.
const seedItemsPath = join(SEED_DIR, 'items.json');
const isPlaceholderAccessory = (it) =>
  /^(?:equip|item_orig)_acc_\d+$/.test(String(it.id || '')) &&
  (String(it.icon || '').toLowerCase() === 'icon_acc_16' || /^饰品\d+$/.test(String(it.name || '').trim()));
const seedItems = loadJson(seedItemsPath).filter(
  (x) => !/^equip_(?:main|acc)_/.test(x.id) && !isPlaceholderAccessory(x),
);
const extItems = loadJson(join(EXT_DIR, 'items.json'));
const itemIds = new Set(seedItems.map((x) => x.id));
let itemsAdded = 0;
for (const it of extItems) {
  if (!it.id || isPlaceholderAccessory(it)) continue;
  const normalizedId = it.id.replace(/^equip_/, 'item_orig_');
  const adapted = { ...it, id: normalizedId };
  const idx = seedItems.findIndex((x) => x.id === adapted.id);
  if (idx === -1) {
    seedItems.push(adapted);
    itemIds.add(adapted.id);
    itemsAdded++;
  } else if (adapted.id.startsWith('item_orig_') && JSON.stringify(seedItems[idx]) !== JSON.stringify(adapted)) {
    seedItems[idx] = adapted;
  }
}
const itemsChanged = saveJsonIfChanged(seedItemsPath, seedItems);

console.log(JSON.stringify({
  skills: { before: beforeSkillCount, added: addedSkills.length, after: mergedSkills.length, denylist: denylist.length, changed: skillsChanged },
  starSpirits: { added: spiritsAdded, after: seedSpirits.length, changed: spiritsChanged },
  techTree: { added: techAdded, after: seedTech.length, changed: techChanged },
  items: { added: itemsAdded, after: seedItems.length, changed: itemsChanged },
}, null, 2));
