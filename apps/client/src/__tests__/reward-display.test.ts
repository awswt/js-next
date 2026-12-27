import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getTreasureIconUrl,
  getWp10AmuletIconUrl,
  getWp10ArtifactIconUrl,
  getWp10GemIconUrl,
  getWp10RuneIconUrl,
  rewardToDisplayItem,
  translateTreasureKey,
  TREASURE_KIND_META,
} from '../lib/reward-display';

const PUBLIC_ITEMS_DIR = path.resolve(__dirname, '../../public/assets/p7/items');
const WP12_SEED_PATH = path.resolve(__dirname, '../../../../data/tables/seed/wp12-content.json');

describe('reward-display (99 种原版道具中文名 + 升级版 p7/items 零 404 校验)', () => {
  it('TREASURE_KIND_META 里的每一个 iconStem 在 public/assets/p7/items 下均真实存在', () => {
    const missing: string[] = [];
    for (const [key, meta] of Object.entries(TREASURE_KIND_META)) {
      if (!meta.iconStem) continue;
      const fp = path.join(PUBLIC_ITEMS_DIR, `${meta.iconStem}.webp`);
      if (!fs.existsSync(fp)) missing.push(`${key}->${meta.iconStem}.webp`);
    }
    expect(missing).toEqual([]);
  });

  it('原版 wp12-content.json 全部 99 条 treasureKinds 均已收录并翻译为中文（含 iron->精铁）', () => {
    const raw = JSON.parse(fs.readFileSync(WP12_SEED_PATH, 'utf8')) as {
      treasureKinds: Array<{ name: string; desc: string }>;
    };
    expect(raw.treasureKinds.length).toBe(99);
    const untranslated: string[] = [];
    for (const entry of raw.treasureKinds) {
      const zh = translateTreasureKey(entry.name);
      if (!zh || zh === entry.name) untranslated.push(entry.name);
    }
    expect(untranslated).toEqual([]);
    expect(translateTreasureKey('enchant_stone')).toBe('强化石');
    expect(translateTreasureKey('spirit_skill_money')).toBe('灵兽技能碎片');
    expect(translateTreasureKey('dragon_soul')).toBe('龙灵');
    expect(translateTreasureKey('amulet_forge_tool')).toBe('天工宝具');
  });

  it('WP10 护符/宝石/符石/法宝图标路径全部命中真实升级 webp', () => {
    for (let q = 2; q <= 5; q++) {
      for (let s = 1; s <= 4; s++) {
        const url = getWp10AmuletIconUrl(q, s);
        expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, path.basename(url)))).toBe(true);
      }
      for (let t = 1; t <= 7; t++) {
        const url = getWp10GemIconUrl(q, t);
        expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, path.basename(url)))).toBe(true);
      }
    }
    for (let id = 1; id <= 90; id++) {
      const url = getWp10RuneIconUrl(id);
      expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, path.basename(url)))).toBe(true);
    }
    const artUrl = getWp10ArtifactIconUrl(180036);
    expect(artUrl).toContain('item90018.webp');
    expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, 'item90018.webp'))).toBe(true);
  });

  it('getTreasureIconUrl 与 rewardToDisplayItem 正确解析材料/货币/道具', () => {
    expect(getTreasureIconUrl('dark_iron')).toContain('/assets/p7/items/dark_iron.webp');
    expect(getTreasureIconUrl('item_mat_xuantie')).toContain('/assets/p7/items/dark_iron.webp');
    expect(getTreasureIconUrl('item_mat_enhance_stone')).toContain('/assets/p7/items/enchant_stone.webp');
    const item = rewardToDisplayItem({
      type: 'CURRENCY',
      amount: 12,
      currencyId: 'enchant_stone',
    });
    expect(item.label).toBe('强化石');
    expect(item.imageSrc).toContain('/assets/p7/items/enchant_stone.webp');
    // 基础货币与珍宝拼图 6 幅法宝（item90072..item90123）独立图标解析校验
    for (const key of ['money', 'copper', 'mana', 'practice', 'spirit', 'gold', 'experience', 'pve_ticket']) {
      const url = getTreasureIconUrl(key);
      expect(url, key).toBeTruthy();
      expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, path.basename(url!))), key).toBe(true);
    }
    for (const stem of ['item90072', 'item90091', 'item90094', 'item90110', 'item90113', 'item90123']) {
      const url = getTreasureIconUrl(stem);
      expect(url, stem).toContain(`/assets/p7/items/${stem}.webp`);
      expect(fs.existsSync(path.join(PUBLIC_ITEMS_DIR, `${stem}.webp`)), stem).toBe(true);
    }
  });
});
