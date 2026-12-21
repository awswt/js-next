import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveArtifactIcon, resolveItemIcon } from '../lib/p7-assets';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const CODEX_PATH = path.join(REPO_ROOT, 'data/tables/seed/p7-items-codex.json');
const P7_ITEMS_DIR = path.resolve(__dirname, '../../public/assets/p7/items');

describe('p7-items-codex 全量 692 物品真实原版图标校验', () => {
  it('全量 692 项均精确命中（isFallback=false）且磁盘 WebP 零缺失', () => {
    const codex = JSON.parse(fs.readFileSync(CODEX_PATH, 'utf8')) as {
      summary: { total: number; equipment: number; material: number; consumable: number; treasure: number; gemRune: number };
      items: Array<{ id: string; name: string; category: string; icon: string }>;
    };

    expect(codex.items.length).toBe(codex.summary.total);
    expect(codex.summary.total).toBe(692);
    expect(codex.items.some((item) => /^饰品\d+$/.test(item.name))).toBe(false);

    const fallbacks: string[] = [];
    const missingFiles: string[] = [];

    for (const entry of codex.items) {
      const res = resolveItemIcon(entry.icon);
      if (res.isFallback) {
        fallbacks.push(`${entry.id}(${entry.name}):${entry.icon}`);
      }
      const filename = `${res.assetKey}.webp`;
      if (!fs.existsSync(path.join(P7_ITEMS_DIR, filename))) {
        missingFiles.push(`${entry.id}(${entry.name})->${filename}`);
      }
    }

    expect(fallbacks).toEqual([]);
    expect(missingFiles).toEqual([]);
  });

  it('各分类代表条目均精确对应原版真实贴图，无跨类错位', () => {
    const codex = JSON.parse(fs.readFileSync(CODEX_PATH, 'utf8')) as {
      items: Array<{ id: string; name: string; category: string; quality: string; icon: string }>;
    };
    const byName = new Map(codex.items.map((item) => [item.name, item]));

    // 重制版核心装备：使用未被图鉴其他条目占用的原版贴图，避免“同图不同品质”撞图
    expect(resolveItemIcon(byName.get('青龙偃月刀')?.icon).assetKey).toBe('item16');
    expect(resolveItemIcon(byName.get('丈八蛇矛')?.icon).assetKey).toBe('item17');
    expect(resolveItemIcon(byName.get('龙胆亮银枪')?.icon).assetKey).toBe('item90036');
    expect(resolveItemIcon(byName.get('方天画戟')?.icon).assetKey).toBe('item90099');
    expect(resolveItemIcon(byName.get('玄武宝甲')?.icon).assetKey).toBe('item103');
    expect(resolveItemIcon(byName.get('藤甲')?.icon).assetKey).toBe('item101');
    expect(resolveItemIcon(byName.get('玉佩')?.icon).assetKey).toBe('item90026');
    expect(resolveItemIcon(byName.get('护心镜')?.icon).assetKey).toBe('item90030');
    expect(resolveItemIcon(byName.get('赤兔马')?.icon).assetKey).toBe('item90035');
    expect(resolveItemIcon(byName.get('的卢马')?.icon).assetKey).toBe('item90053');
    // 原版装备保留各自原表 icon，不被核心装备挤占
    expect(resolveItemIcon(byName.get('古锭刀')?.icon).assetKey).toBe('item519');
    expect(resolveItemIcon(byName.get('古电矛')?.icon).assetKey).toBe('item541');
    expect(resolveItemIcon(byName.get('乌光戟')?.icon).assetKey).toBe('item527');
    expect(resolveItemIcon(byName.get('缄灵衣')?.icon).assetKey).toBe('item524');
    expect(resolveItemIcon(byName.get('龟纹甲')?.icon).assetKey).toBe('item520');
    expect(resolveItemIcon(byName.get('铜奔马')?.icon).assetKey).toBe('item90010');
    // 原版魂器贴图本身就是同底图换色（3003 蓝 / 3004 粉紫 / 3005 粉紫），保持原版一一对应
    expect(resolveItemIcon(byName.get('红木魂')?.icon).assetKey).toBe('item3003');
    expect(resolveItemIcon(byName.get('铁脊魂')?.icon).assetKey).toBe('item3004');
    expect(resolveItemIcon(byName.get('筋木魂')?.icon).assetKey).toBe('item3005');
    expect(resolveItemIcon(byName.get('军粮丸')?.icon).assetKey).toBe('spirit_food');
    expect(resolveItemIcon(byName.get('龙胆银枪')?.icon).assetKey).toBe('item90036');
    expect(resolveItemIcon(byName.get('焦尾七弦琴')?.icon).assetKey).toBe('item90012');
    expect(resolveItemIcon(byName.get('神机锦囊')?.icon).assetKey).toBe('item90018');
    expect(resolveItemIcon(byName.get('玄铁')?.icon).assetKey).toBe('dark_iron');
    expect(resolveItemIcon(byName.get('铁矿石')?.icon).assetKey).toBe('weapon_material_1');
    expect(resolveItemIcon(byName.get('1级伤害符石')?.icon).assetKey).toBe('rune1');
    expect(resolveItemIcon(byName.get('10级韧性符石')?.icon).assetKey).toBe('rune90');
    expect(resolveItemIcon(byName.get('1级苍空太一石')?.icon).assetKey).toBe('baoshi2_1');
    expect(byName.get('1级苍空太一石')?.category).toBe('GEM_RUNE');
    expect(resolveItemIcon(byName.get('灵龟护符')?.icon).assetKey).toBe('hufu2_1');
    expect(resolveItemIcon(byName.get('神机锦囊')?.icon).assetKey).toBe('item90018');
    expect(resolveItemIcon(byName.get('灵兽仙果')?.icon).assetKey).toBe('spirit_food');
    expect(resolveItemIcon(byName.get('八卦体力')?.icon).assetKey).toBe('energy');
    expect(byName.get('橙魂')?.quality).toBe('GOLD');
    expect(byName.get('红魂')?.quality).toBe('RED');
  });

  it('107 件神器图鉴全部按原版 icon / 2 规则命中真实贴图', () => {
    const artifactTable = JSON.parse(
      fs.readFileSync(path.resolve(REPO_ROOT, 'data/tables/seed/p7-artifact-gem-rune.json'), 'utf8'),
    ) as {
      artifacts: {
        templates: Array<{
          id: string;
          templateId: number;
          name: string;
          quality: string;
          icon: number;
          baseTier: { icon: number };
        }>;
      };
    };
    expect(artifactTable.artifacts.templates).toHaveLength(107);
    const codex = JSON.parse(fs.readFileSync(CODEX_PATH, 'utf8')) as {
      items: Array<{ id: string; name: string; quality: string; icon: string }>;
    };
    const codexById = new Map(codex.items.map((item) => [item.id, item]));

    for (const artifact of artifactTable.artifacts.templates) {
      const resolved = resolveArtifactIcon(artifact.icon);
      expect(resolved.isFallback, `${artifact.name} icon=${artifact.icon}`).toBe(false);
      expect(resolved.assetKey).toBe(`item${artifact.icon / 2}`);
      expect(fs.existsSync(path.join(P7_ITEMS_DIR, `${resolved.assetKey}.webp`)), artifact.name).toBe(true);
      expect(artifact.baseTier.icon).toBe(artifact.icon);
      if (artifact.templateId <= 31) {
        const codexItem = codexById.get(`item_treasure_orig_${16777216 + artifact.templateId}`);
        expect(codexItem).toMatchObject({
          name: artifact.name,
          quality: artifact.quality,
          icon: `item${artifact.icon / 2}`,
        });
      }
    }
  });

  it('装备分类 58 条图标两两不重复，跨类撞图仅保留原版同源（同枪/同马）', () => {
    const codex = JSON.parse(fs.readFileSync(CODEX_PATH, 'utf8')) as {
      items: Array<{ id: string; name: string; category: string; quality: string; icon: string }>;
    };
    const equipment = codex.items.filter((item) => item.category === 'EQUIPMENT');
    expect(equipment).toHaveLength(58);
    const equipmentKeys = equipment.map((item) => resolveItemIcon(item.icon).assetKey);
    expect(new Set(equipmentKeys).size).toBe(equipment.length);

    const byKey = new Map<string, string[]>();
    for (const item of codex.items) {
      const key = resolveItemIcon(item.icon).assetKey;
      byKey.set(key, [...(byKey.get(key) ?? []), item.name]);
    }
    const allowedSameSourceGroups = [
      ['龙胆亮银枪', '龙胆银枪'],
      ['战神驹', '赤兔马'],
    ];
    const equipmentNames = new Set(equipment.map((item) => item.name));
    const unexpected = [...byKey.entries()]
      .filter(([, names]) => names.some((name) => equipmentNames.has(name)) && names.length > 1)
      .filter(
        ([, names]) =>
          !allowedSameSourceGroups.some(
            (group) => group.length === names.length && group.every((name) => names.includes(name)),
          ),
      )
      .map(([key, names]) => `${key}: ${names.join('/')}`);
    expect(unexpected).toEqual([]);
  });
});
