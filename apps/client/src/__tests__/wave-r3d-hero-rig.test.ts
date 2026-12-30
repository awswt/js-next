import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  PILOT_HERO_GLB_URLS,
  RUNTIME_EXCLUDED_RIG_STEMS,
  getHeroRigBinding,
  getHeroRigModel3DUrl,
  isHeroRig3DEnabled,
  resolveHeroGlbCandidates,
  sanitizeHeroRigScene,
  type HeroRigIndexEntry,
} from '../scenes/battle/hero3d/HeroGlbCache';

const CLIENT_ROOT = path.resolve(__dirname, '..', '..');
const INDEX_PATH = path.join(CLIENT_ROOT, 'src/assets/hero-rig-index.generated.json');
const PUBLIC_ROOT = path.join(CLIENT_ROOT, 'public');

interface RigIndex {
  schemaVersion: number;
  compression: { draco: boolean; meshopt: boolean; textureCompress: string };
  stats: { usable: number; unusable: number; heroesMapped: number; heroesUsable: number };
  rigs: Record<string, HeroRigIndexEntry>;
  heroes: Record<string, { stem: string }>;
}

const index = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')) as RigIndex;
const REQUIRED_ACTIONS = ['idle', 'attack', 'ultimate', 'hit', 'die'] as const;

function readGlbJsonHeader(absPath: string): {
  skins?: Array<{ joints?: number[] }>;
  images?: Array<{ mimeType?: string }>;
  extensionsUsed?: string[];
  animations?: Array<{ name?: string }>;
} {
  const buf = fs.readFileSync(absPath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  const jsonLen = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
}

describe('Wave R3-D：36–47 骨原版武将共享骨架入库与运行时映射', () => {
  it('索引契约：137 套去重骨架 / 128 套契约可用 / 280 将映射 / 267 将可切高骨数骨架', () => {
    expect(index.schemaVersion).toBe(1);
    expect(index.compression).toMatchObject({ draco: false, meshopt: false, textureCompress: 'webp' });
    const rigEntries = Object.entries(index.rigs);
    expect(rigEntries.length).toBe(137);
    const usableRigs = rigEntries.filter(([, rig]) => rig.usable);
    expect(usableRigs.length).toBe(index.stats.usable);
    expect(usableRigs.length).toBeGreaterThanOrEqual(126);
    expect(usableRigs.length + index.stats.unusable).toBe(rigEntries.length);

    const heroIds = Object.keys(index.heroes);
    expect(heroIds.length).toBe(index.stats.heroesMapped);
    expect(heroIds.length).toBeGreaterThanOrEqual(279);
    const usableHeroIds = heroIds.filter((id) => index.rigs[index.heroes[id]!.stem]?.usable);
    expect(usableHeroIds.length).toBe(index.stats.heroesUsable);
    expect(usableHeroIds.length).toBeGreaterThanOrEqual(260);
  });

  it('每套可用骨架：五动作契约齐全、无 Draco/Meshopt、贴图全 WebP、文件存在且字节/哈希与索引一致', () => {
    const usableRigs = Object.entries(index.rigs).filter(([, rig]) => rig.usable);
    for (const [stem, rig] of usableRigs) {
      expect(rig.entry, stem).toBe(`/assets/models/heroes_rigs/${stem}.glb`);
      expect(rig.contractReady, stem).toBe(true);
      expect(rig.rejectReason, stem).toBeUndefined();
      for (const action of REQUIRED_ACTIONS) {
        expect(rig.clipMap[action], `${stem}:${action}`).toBeTruthy();
        expect(rig.clips, `${stem}:${action}`).toContain(rig.clipMap[action]);
      }
      const abs = path.join(PUBLIC_ROOT, rig.entry);
      expect(fs.existsSync(abs), stem).toBe(true);
      const buf = fs.readFileSync(abs);
      expect(buf.length, stem).toBe(rig.bytes);
      expect(createHash('sha256').update(buf).digest('hex'), stem).toBe(rig.sha256);
      const json = readGlbJsonHeader(abs);
      const exts = json.extensionsUsed ?? [];
      expect(exts, stem).not.toContain('KHR_draco_mesh_compression');
      expect(exts, stem).not.toContain('EXT_meshopt_compression');
      const mimes = (json.images ?? []).map((img) => img.mimeType).filter(Boolean);
      expect(mimes.every((m) => m === 'image/webp'), stem).toBe(true);
      const skins = json.skins ?? [];
      expect(skins.length, stem).toBeGreaterThanOrEqual(1);
      const maxBones = skins.reduce((mx, s) => Math.max(mx, s.joints?.length ?? 0), 0);
      expect(maxBones, stem).toBe(rig.bones);
    }
  });

  it('不可用骨架均有明确拒绝原因，且绝不进入可用绑定', () => {
    const allowed = new Set([
      'unskinned',
      'incomplete-clip-contract',
      'incomplete-action-contract',
      'forbidden-compression-extension',
      'missing-textures',
      'non-webp-image',
    ]);
    const unusable = Object.entries(index.rigs).filter(([, rig]) => !rig.usable);
    expect(unusable.length).toBe(9);
    for (const [stem, rig] of unusable) {
      expect(allowed.has(rig.rejectReason ?? ''), `${stem}:${rig.rejectReason}`).toBe(true);
      expect(rig.contractReady, stem).toBe(false);
    }
    const unskinned = unusable.filter(([, rig]) => rig.rejectReason === 'unskinned').map(([stem]) => stem);
    expect(unskinned).toEqual(['huluwa7']);
    // hero03 已于 Wave R4-Art-6 移植真实 damage 动画并升级为 usable
    expect(index.rigs.hero03?.usable).toBe(true);
    expect(index.rigs.hero03?.clips).toContain('damage');
  });

  it('getHeroRigBinding：可用映射返回站内路径，坏骨架/未映射/原型链键严格返回 null', () => {
    const usableHeroId = Object.keys(index.heroes).find((id) => {
      const stem = index.heroes[id]!.stem;
      return index.rigs[stem]?.usable && !RUNTIME_EXCLUDED_RIG_STEMS.has(stem);
    })!;
    const binding = getHeroRigBinding(usableHeroId);
    expect(binding).not.toBeNull();
    expect(binding!.heroId).toBe(usableHeroId);
    expect(binding!.entry).toBe(`/assets/models/heroes_rigs/${binding!.stem}.glb`);
    expect(binding!.bones).toBeGreaterThanOrEqual(1);
    expect(getHeroRigModel3DUrl(usableHeroId)).toBe(binding!.entry);

    // 映射到不可用骨架（huluwa7 等剩余未修骨架）→ 回退基线；hero_main 指向 hero03 已修复可用
    expect(index.rigs[index.heroes.hero_main!.stem]?.usable).toBe(true);
    expect(getHeroRigBinding('hero_main')).not.toBeNull();
    for (const badHeroId of ['hero_gen_219', 'hero_gen_3005']) {
      expect(index.heroes[badHeroId], badHeroId).toBeDefined();
      expect(index.rigs[index.heroes[badHeroId]!.stem]?.usable, badHeroId).toBe(false);
      expect(getHeroRigBinding(badHeroId), badHeroId).toBeNull();
    }
    // 未映射武将（hero_gen_117 于吉等 115 将）
    expect(index.heroes.hero_gen_117).toBeUndefined();
    expect(getHeroRigBinding('hero_gen_117')).toBeNull();
    expect(getHeroRigBinding('unknown_hero')).toBeNull();
    expect(getHeroRigBinding('__proto__')).toBeNull();
    expect(getHeroRigBinding('constructor')).toBeNull();
  });

  it('候选顺序：试点 → 共享骨架 → 基线；开关与坏骨架均正确退回', () => {
    // 试点武将且同时有可用共享骨架
    const pilotRigHero = 'hero_gen_276';
    expect(PILOT_HERO_GLB_URLS[pilotRigHero]).toBeTruthy();
    const pilotBinding = getHeroRigBinding(pilotRigHero);
    const all = resolveHeroGlbCandidates(pilotRigHero, { preferPilot: true, preferRig: true });
    expect(all[0]).toMatchObject({ kind: 'pilot', entry: PILOT_HERO_GLB_URLS[pilotRigHero] });
    expect(all.at(-1)).toMatchObject({ kind: 'baseline', entry: `/assets/models/heroes/${pilotRigHero}.glb` });
    if (pilotBinding) {
      expect(all.map((c) => c.kind)).toEqual(['pilot', 'rig', 'baseline']);
      expect(all[1]).toMatchObject({ kind: 'rig', entry: pilotBinding.entry, stem: pilotBinding.stem });
    } else {
      expect(all.map((c) => c.kind)).toEqual(['pilot', 'baseline']);
    }

    // 关闭试点、开启共享骨架
    const rigOnly = resolveHeroGlbCandidates(pilotRigHero, { preferPilot: false, preferRig: true });
    expect(rigOnly.some((c) => c.kind === 'pilot')).toBe(false);
    expect(rigOnly.at(-1)?.kind).toBe('baseline');

    // 关闭共享骨架
    const off = resolveHeroGlbCandidates(pilotRigHero, { preferPilot: false, preferRig: false });
    expect(off.map((c) => c.kind)).toEqual(['baseline']);

    // hero_main 对应 hero03 已于 Wave R4-Art-6 补齐 damage 动作恢复可用
    const mainCandidates = resolveHeroGlbCandidates('hero_main', { preferPilot: false, preferRig: true });
    expect(mainCandidates.map((c) => c.kind)).toEqual(['rig', 'baseline']);

    // 未映射武将 → 仅基线
    const unmapped = resolveHeroGlbCandidates('hero_gen_117', { preferPilot: false, preferRig: true });
    expect(unmapped.map((c) => c.kind)).toEqual(['baseline']);

    // 未绑定专属 GLB 的未知武将 → 空候选（由上层降级）
    expect(resolveHeroGlbCandidates('unknown_hero', { preferPilot: true, preferRig: true })).toEqual([]);
  });

  it('映射表只指向存在的骨架 stem（不悬空）', () => {
    for (const [heroId, mapped] of Object.entries(index.heroes)) {
      expect(index.rigs[mapped.stem], `${heroId}→${mapped.stem}`).toBeDefined();
    }
    // 每名可用武将的候选链长度恒为 1（基线）~ 3
    const usableHeroId = Object.keys(index.heroes).find((id) => {
      const stem = index.heroes[id]!.stem;
      return index.rigs[stem]?.usable && !RUNTIME_EXCLUDED_RIG_STEMS.has(stem);
    })!;
    const chain = resolveHeroGlbCandidates(usableHeroId, { preferPilot: false, preferRig: true });
    expect(chain.map((c) => c.kind)).toEqual(['rig', 'baseline']);
  });

  it('默认开关在非浏览器环境下开启（SSR 安全）', () => {
    expect(typeof window).toBe('undefined');
    expect(isHeroRig3DEnabled()).toBe(true);
  });

  it('传 mainHeroFormId 时男女主角四形态均命中完整动作高骨数共享骨架', () => {
    expect(resolveHeroGlbCandidates('hero_main', { preferPilot: false, preferRig: true, mainHeroFormId: '1001' })[0])
      .toMatchObject({ kind: 'rig', stem: 'hero1' });
    expect(resolveHeroGlbCandidates('hero_main', { preferPilot: false, preferRig: true, mainHeroFormId: '1002' })[0])
      .toMatchObject({ kind: 'rig', stem: 'hero03' });
    expect(resolveHeroGlbCandidates('hero_main', { preferPilot: false, preferRig: true, mainHeroFormId: '1003' })[0])
      .toMatchObject({ kind: 'rig', stem: 'hero02' });
    expect(resolveHeroGlbCandidates('hero_main', { preferPilot: false, preferRig: true, mainHeroFormId: '1004' })[0])
      .toMatchObject({ kind: 'rig', stem: 'hero04' });
    expect(resolveHeroGlbCandidates('hero_main_female', { preferPilot: false, preferRig: true, mainHeroFormId: '1001' })[0])
      .toMatchObject({ kind: 'rig', stem: 'heroine01' });
    expect(resolveHeroGlbCandidates('hero_main_female', { preferPilot: false, preferRig: true, mainHeroFormId: '1002' })[0])
      .toMatchObject({ kind: 'rig', stem: 'heroine03' });
    expect(resolveHeroGlbCandidates('hero_main_female', { preferPilot: false, preferRig: true, mainHeroFormId: '1003' })[0])
      .toMatchObject({ kind: 'rig', stem: 'heroine02' });
    expect(resolveHeroGlbCandidates('hero_main_female', { preferPilot: false, preferRig: true, mainHeroFormId: '1004' })[0])
      .toMatchObject({ kind: 'rig', stem: 'heroine04' });
  });

  it('Wave R4-Art-6：修复后的 9 套骑兵/弓兵/孙权骨架全部恢复可用并命中高骨数共享骨架', () => {
    expect(RUNTIME_EXCLUDED_RIG_STEMS.size).toBe(0);
    for (const heroId of ['hero_gen_102', 'hero_gen_76', 'hero_gen_96', 'hero_gen_123']) {
      expect(getHeroRigBinding(heroId), heroId).not.toBeNull();
      expect(resolveHeroGlbCandidates(heroId, { preferPilot: false, preferRig: true })[0]?.kind).toBe('rig');
    }
  });

  it('sanitizeHeroRigScene 隐藏未蒙皮特效面片与控制器节点且保留挂骨武器', () => {
    const root = new THREE.Group();
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    skinned.name = 'dengchanyu';
    root.add(skinned);

    const han1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    han1.name = 'han1';
    root.add(han1);

    const fxParent = new THREE.Group();
    fxParent.name = 'firering_l';
    const v1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    v1.name = 'v1';
    fxParent.add(v1);
    root.add(fxParent);

    const ctl = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    ctl.name = 'ctl l hand';
    root.add(ctl);

    const weaponParent = new THREE.Group();
    weaponParent.name = 'Dummy01';
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1), new THREE.MeshBasicMaterial());
    staff.name = 'staff';
    weaponParent.add(staff);
    root.add(weaponParent);

    const hidden = sanitizeHeroRigScene(root);
    expect(hidden).toBe(3);
    expect(skinned.visible).toBe(true);
    expect(han1.visible).toBe(false);
    expect(v1.visible).toBe(false);
    expect(ctl.visible).toBe(false);
    expect(staff.visible).toBe(true);
  });
});
