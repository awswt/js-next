import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDING_TYPES } from '@js/shared';
import {
  DEFAULT_BUILDING_ID,
  DEFAULT_CHAPTER_SLUG,
  DEFAULT_ITEM_ID,
  DEFAULT_SKILL_ID,
  P7_ASSET_COUNTS,
  P7_BUILDING_IDS,
  P7_CHAPTER_SLUGS,
  P7_CLASSIC_BGM_TRACKS,
  P7_ITEM_IDS,
  P7_SKILL_ICON_COUNT,
  getBuildingIconUrl,
  getChapterMapUrl,
  getClassicBgmUrl,
  getItemIconUrl,
  getSkillIconUrl,
  resolveBuildingIcon,
  resolveChapterMap,
  resolveItemIcon,
  resolveSkillIcon,
} from '../lib/p7-assets';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SEED_DIR = path.join(REPO_ROOT, 'data/tables/seed');
const P7_PUBLIC_DIR = path.resolve(__dirname, '../../public/assets/p7');
const MANIFEST_PATH = path.join(P7_PUBLIC_DIR, 'p7-assets-manifest.json');

describe('p7-assets 章节地图解析与优雅降级', () => {
  it('覆盖全量 63 张章节地图且第 3~65 章一对一精确命中', () => {
    expect(P7_CHAPTER_SLUGS).toHaveLength(P7_ASSET_COUNTS.chapters);

    const uniqueKeys = new Set<string>();
    for (let ch = 3; ch <= 65; ch += 1) {
      const res = resolveChapterMap(ch);
      expect(res.isFallback).toBe(false);
      expect(res.url).toMatch(/^\/assets\/p7\/chapters\/chapter_.+_s\.webp$/);
      expect(getChapterMapUrl(ch)).toBe(res.url);
      uniqueKeys.add(res.assetKey);
    }
    expect(uniqueKeys.size).toBe(63);
  });

  it('支持关卡 ID、slug 字符串与不完整前缀解析', () => {
    expect(resolveChapterMap('chapter_chibi_s')).toMatchObject({
      assetKey: 'chapter_chibi_s',
      isFallback: false,
    });
    expect(resolveChapterMap('chibi')).toMatchObject({
      assetKey: 'chapter_chibi_s',
      isFallback: false,
    });
    expect(resolveChapterMap('stage_6_2')).toMatchObject({
      assetKey: 'chapter_chibi_s',
      isFallback: false,
    });
    expect(resolveChapterMap('19')).toMatchObject({
      assetKey: 'chapter_baguazhen_s',
      isFallback: false,
    });
  });

  it('缺图章节（1~2, 66~75）与异常入参均触发优雅降级且返回有效 URL', () => {
    for (const ch of [1, 2, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75]) {
      const res = resolveChapterMap(ch);
      expect(res.isFallback).toBe(true);
      expect(P7_CHAPTER_SLUGS).toContain(res.assetKey);
      expect(res.url).toMatch(/^\/assets\/p7\/chapters\/chapter_.+_s\.webp$/);
    }

    for (const bad of [0, -1, NaN, '', '   ', 'unknown_chapter_xyz', null, undefined]) {
      const res = resolveChapterMap(bad);
      expect(res.isFallback).toBe(true);
      expect(res.assetKey).toBe(DEFAULT_CHAPTER_SLUG);
      expect(getChapterMapUrl(bad)).toBe(`/assets/p7/chapters/${DEFAULT_CHAPTER_SLUG}.webp`);
    }
  });
});

describe('p7-assets 技能图标解析与优雅降级', () => {
  it('覆盖全量 121 个原始技能编号 (0..120) 及核心名将技能', () => {
    expect(P7_SKILL_ICON_COUNT).toBe(P7_ASSET_COUNTS.skills);
    for (let i = 0; i < P7_SKILL_ICON_COUNT; i += 1) {
      const fromNum = resolveSkillIcon(i);
      const fromStr = resolveSkillIcon(`skill${i}`);
      expect(fromNum.isFallback).toBe(false);
      expect(fromStr.isFallback).toBe(false);
      expect(fromNum.assetKey).toBe(`skill${i}`);
      expect(fromStr.url).toBe(`/assets/p7/skills/skill${i}.webp`);
    }

    expect(resolveSkillIcon('skill_main_ult').isFallback).toBe(false);
    expect(resolveSkillIcon('skill_gen_ult_67').assetKey).toBe('skill42');
    expect(resolveSkillIcon('skill_gen_ult_67').isFallback).toBe(false);
    expect(resolveSkillIcon('skill_gen_ult_1266').assetKey).toBe('skill2');
  });

  it('seed/skills.json 全量 415 个技能均可解析且同一 ID 确定性稳定', () => {
    const skills = JSON.parse(fs.readFileSync(path.join(SEED_DIR, 'skills.json'), 'utf8')) as Array<{ id: string }>;
    expect(skills.length).toBeGreaterThanOrEqual(400);
    for (const s of skills) {
      const url1 = getSkillIconUrl(s.id);
      const url2 = getSkillIconUrl(s.id);
      expect(url1).toBe(url2);
      expect(url1).toMatch(/^\/assets\/p7\/skills\/skill\d+\.webp$/);
      const idx = Number.parseInt(url1.replace(/^.*\/skill(\d+)\.webp$/, '$1'), 10);
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(P7_SKILL_ICON_COUNT);
    }
  });

  it('异常与越界技能 ID 触发语义或默认降级，不抛出异常', () => {
    expect(resolveSkillIcon('custom_heal_aura').assetKey).toBe('skill109');
    expect(resolveSkillIcon('custom_fire_storm').isFallback).toBe(true);
    for (const bad of [-5, 9999, NaN, '', '  ', null, undefined]) {
      const res = resolveSkillIcon(bad);
      expect(res.isFallback).toBe(true);
      expect(res.assetKey).toBe(`skill${DEFAULT_SKILL_ID}`);
      expect(getSkillIconUrl(bad)).toBe(`/assets/p7/skills/skill${DEFAULT_SKILL_ID}.webp`);
    }
  });
});

describe('p7-assets 建筑与道具图标解析与优雅降级', () => {
  it('覆盖全量 61 个建筑图标、6 大现代建筑类型及 seed/buildings.json', () => {
    expect(P7_BUILDING_IDS).toHaveLength(P7_ASSET_COUNTS.buildings);
    for (const id of P7_BUILDING_IDS) {
      expect(resolveBuildingIcon(id).isFallback).toBe(false);
      expect(resolveBuildingIcon(`building${id}`).assetKey).toBe(`building${id}`);
      expect(resolveBuildingIcon(`bld_orig_${id}`).url).toBe(`/assets/p7/buildings/building${id}.webp`);
    }

    for (const bType of BUILDING_TYPES) {
      const res = resolveBuildingIcon(bType);
      expect(res.isFallback).toBe(false);
      expect(res.url).toMatch(/^\/assets\/p7\/buildings\/building\d+\.webp$/);
    }

    const buildings = JSON.parse(fs.readFileSync(path.join(SEED_DIR, 'buildings.json'), 'utf8')) as Array<{
      id: string;
      icon: string;
    }>;
    for (const b of buildings) {
      expect(resolveBuildingIcon(b.id).isFallback).toBe(false);
      expect(getBuildingIconUrl(b.icon)).toBe(getBuildingIconUrl(b.id));
    }

    for (const bad of [8, 24, 25, 'building_drawing', 'unknown_bld', '', null, undefined]) {
      const res = resolveBuildingIcon(bad);
      expect(res.isFallback).toBe(true);
      expect(res.assetKey).toBe(`building${DEFAULT_BUILDING_ID}`);
    }
  });

  it('覆盖全量 273 个道具图标、seed/items.json 全量条目与语义降级', () => {
    expect(P7_ITEM_IDS).toHaveLength(P7_ASSET_COUNTS.items);
    for (const id of P7_ITEM_IDS) {
      expect(resolveItemIcon(id).isFallback).toBe(false);
      expect(getItemIconUrl(`item${id}`)).toBe(`/assets/p7/items/item${id}.webp`);
    }

    const items = JSON.parse(fs.readFileSync(path.join(SEED_DIR, 'items.json'), 'utf8')) as Array<{
      id: string;
      name: string;
      icon: string;
    }>;
    expect(items.some((item) => /^饰品\d+$/.test(item.name))).toBe(false);
    for (const item of items) {
      const fromId = resolveItemIcon(item.id);
      const fromIcon = resolveItemIcon(item.icon);
      expect(fromId.isFallback).toBe(false);
      expect(fromIcon.isFallback).toBe(false);
      expect(fromId.url).toBe(fromIcon.url);
    }

    expect(resolveItemIcon('equip_main_1').isFallback).toBe(true);
    expect(resolveItemIcon('equip_acc_3').isFallback).toBe(true);
    expect(resolveItemIcon('equip_acc_7')).toMatchObject({ assetKey: 'item3001', isFallback: true });
    expect(resolveItemIcon('mystery_treasure_chest').assetKey).toBe('item90029');

    for (const bad of [-1, 999999, NaN, '', '   ', null, undefined]) {
      const res = resolveItemIcon(bad);
      expect(res.isFallback).toBe(true);
      expect(res.assetKey).toBe(`item${DEFAULT_ITEM_ID}`);
    }
  });

  it('经典怀旧 BGM 解析稳定且支持优雅降级', () => {
    expect(P7_CLASSIC_BGM_TRACKS.campaign).toBe('p7/audio/bgm_campaign.mp3');
    expect(P7_CLASSIC_BGM_TRACKS.capital).toBe('p7/audio/bgm_capital.mp3');
    expect(getClassicBgmUrl('campaign')).toBe('/assets/p7/audio/bgm_campaign.mp3');
    expect(getClassicBgmUrl('capital')).toBe('/assets/p7/audio/bgm_capital.mp3');
    expect(getClassicBgmUrl('unknown')).toBe('/assets/p7/audio/bgm_campaign.mp3');
  });
});

describe('p7-assets 本地提取产物一致性校验（若已运行脚本落盘）', () => {
  it('清单计数与磁盘实际输出一一对应且零缺失', () => {
    if (!fs.existsSync(MANIFEST_PATH)) {
      return;
    }
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as {
      counts: { chapters: number; skills: number; buildings: number; items: number; audio: number; total: number; failures: number };
      assets: Array<{ path: string }>;
    };
    expect(manifest.counts).toMatchObject({
      chapters: 63,
      skills: 121,
      buildings: 61,
      items: 273,
      audio: 2,
      total: 520,
      failures: 0,
    });
    expect(manifest.assets).toHaveLength(520);

    for (const entry of manifest.assets) {
      expect(fs.existsSync(path.join(P7_PUBLIC_DIR, entry.path)), entry.path).toBe(true);
    }

    // 校验所有解析器返回的每个资产在磁盘上均存在
    for (let ch = 1; ch <= 75; ch += 1) {
      const rel = resolveChapterMap(ch).assetPath.replace(/^p7\//, '');
      expect(fs.existsSync(path.join(P7_PUBLIC_DIR, rel)), rel).toBe(true);
    }
    for (let i = 0; i < P7_SKILL_ICON_COUNT; i += 1) {
      const rel = resolveSkillIcon(i).assetPath.replace(/^p7\//, '');
      expect(fs.existsSync(path.join(P7_PUBLIC_DIR, rel)), rel).toBe(true);
    }
    for (const bid of P7_BUILDING_IDS) {
      const rel = resolveBuildingIcon(bid).assetPath.replace(/^p7\//, '');
      expect(fs.existsSync(path.join(P7_PUBLIC_DIR, rel)), rel).toBe(true);
    }
    for (const iid of P7_ITEM_IDS) {
      const rel = resolveItemIcon(iid).assetPath.replace(/^p7\//, '');
      expect(fs.existsSync(path.join(P7_PUBLIC_DIR, rel)), rel).toBe(true);
    }
  });
});
