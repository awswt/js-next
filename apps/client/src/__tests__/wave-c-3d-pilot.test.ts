import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { AnimationClip, Box3, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Texture, VectorKeyframeTrack } from 'three';
import {
  HERO_GLB_CLIP_ALIASES,
  PILOT_HERO_GLB_URLS,
  disposeSharedGlbScene,
  getPilotHeroModel3DUrl,
  isWeaponMeshName,
  normalizeHeroGlbInstance,
  resolveHeroActionClipNames,
} from '../scenes/battle/hero3d/HeroGlbCache';
import {
  computeGlbActionTimeScale,
  resolveHeroLogicalAction,
  validateHeroClipContract,
} from '../scenes/battle/hero3d/hero3d-animator';

const CLIENT_ROOT = path.resolve(__dirname, '..', '..');
const PILOT_DIR = path.join(CLIENT_ROOT, 'public/assets/models/heroes_pilot');
const REPORT_PATH = path.resolve(CLIENT_ROOT, '../../docs/art/wave-c-3d-pipeline-report.json');

interface GlbParsed {
  bytes: number;
  boneCount: number;
  skinCount: number;
  imageMimeTypes: string[];
  extensionsUsed: string[];
  clips: string[];
}

function parseGlbFile(filePath: string): GlbParsed {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    skins?: Array<{ joints?: number[] }>;
    images?: Array<{ mimeType?: string }>;
    extensionsUsed?: string[];
    animations?: Array<{ name?: string }>;
  };
  const skins = json.skins ?? [];
  const boneCount = skins.reduce((max, skin) => Math.max(max, skin.joints?.length ?? 0), 0);
  return {
    bytes: buf.length,
    boneCount,
    skinCount: skins.length,
    imageMimeTypes: [...new Set((json.images ?? []).map((img) => img.mimeType ?? '').filter(Boolean))],
    extensionsUsed: json.extensionsUsed ?? [],
    clips: (json.animations ?? []).map((anim) => anim.name ?? '').filter(Boolean),
  };
}

describe('轨道 3（Wave C）：3D 离线压缩管线与云霄/美猴王/孟获试点契约', () => {
  it('PILOT_HERO_GLB_URLS 精确绑定云霄、美猴王、孟获，拒绝原型链或未知 ID', () => {
    expect(Object.keys(PILOT_HERO_GLB_URLS).sort()).toEqual([
      'hero_gen_276',
      'hero_gen_3007',
      'hero_gen_90',
    ]);
    expect(getPilotHeroModel3DUrl('hero_gen_276')).toBe('/assets/models/heroes_pilot/hero_gen_276_pilot.glb');
    expect(getPilotHeroModel3DUrl('hero_gen_3007')).toBe('/assets/models/heroes_pilot/hero_gen_3007_pilot.glb');
    expect(getPilotHeroModel3DUrl('hero_gen_90')).toBe('/assets/models/heroes_pilot/hero_gen_90_pilot.glb');
    expect(getPilotHeroModel3DUrl('unknown_hero')).toBeNull();
    expect(getPilotHeroModel3DUrl('__proto__')).toBeNull();
  });

  it('3 名试点 GLB 零 Draco/Meshopt、全 WebP、单文件 <= 1 MB 且满足完整动作契约', () => {
    const manifestPath = path.join(PILOT_DIR, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      compression: { draco: boolean; meshopt: boolean; textureCompress: string };
      pilots: Array<{
        heroId: string;
        name: string;
        stem: string;
        file: string;
        bytes: number;
        boneCount: number;
        contractReady: boolean;
        actionClipMap: Record<string, string>;
      }>;
    };

    expect(manifest.compression.draco).toBe(false);
    expect(manifest.compression.meshopt).toBe(false);
    expect(manifest.compression.textureCompress).toBe('webp');
    expect(manifest.pilots.map((p) => p.heroId).sort()).toEqual([
      'hero_gen_276',
      'hero_gen_3007',
      'hero_gen_90',
    ]);

    let totalBytes = 0;
    for (const pilot of manifest.pilots) {
      const glbPath = path.join(PILOT_DIR, pilot.file);
      expect(fs.existsSync(glbPath), `缺失试点 GLB: ${pilot.file}`).toBe(true);
      const parsed = parseGlbFile(glbPath);
      expect(parsed.bytes).toBe(pilot.bytes);
      expect(parsed.bytes).toBeLessThanOrEqual(1024 * 1024);
      expect(parsed.extensionsUsed).not.toContain('KHR_draco_mesh_compression');
      expect(parsed.extensionsUsed).not.toContain('EXT_meshopt_compression');
      expect(parsed.imageMimeTypes).toEqual(['image/webp']);
      expect(parsed.boneCount).toBe(pilot.boneCount);
      expect(parsed.boneCount).toBeGreaterThanOrEqual(20);
      expect(pilot.contractReady).toBe(true);

      const clips = parsed.clips.map((name) => new AnimationClip(name, 1.0, []));
      const resolved = resolveHeroActionClipNames(null, clips);
      expect(resolved.idle, `${pilot.name} idle 不得误绑为 dead/attack01`).toBe('stand');
      expect(resolved.showcase_idle).toBe('stand');
      expect(resolved.attack).toBe('attack01');
      expect(resolved.ultimate).toBe('attack02');
      expect(resolved.hit).toBe('damage');
      expect(resolved.die).toBe('dead');

      const check = validateHeroClipContract(resolved, clips.length);
      expect(check.ready).toBe(true);
      expect(check.missing).toEqual([]);
      expect(check.usesProceduralFallback).toBe(false);
      totalBytes += parsed.bytes;
    }

    // 3 名试点合计压缩后 <= 1.5 MB（实测约 1.13 MB）
    expect(totalBytes).toBeLessThanOrEqual(Math.round(1.5 * 1024 * 1024));
  });

  it('回归：孟获 beastrider01b 的 clips[0] 为 dead，别名映射绝不可将其选作 idle', () => {
    const menghuoClips = ['dead', 'damage', 'jump', 'stand', 'attack01', 'attack04', 'attack02'].map(
      (name) => new AnimationClip(name, 1.0, []),
    );
    const resolved = resolveHeroActionClipNames(null, menghuoClips);
    expect(resolved.idle).toBe('stand');
    expect(resolved.die).toBe('dead');
    expect(HERO_GLB_CLIP_ALIASES.idle).toContain('stand');
  });

  it('normalizeHeroGlbInstance 可把极小 0.01 缩放或 12.87m 巨型偏移模型统一贴地到目标身高', () => {
    const makeTestScene = (minY: number, maxY: number, scale: number) => {
      const root = new Group();
      const geom = new BufferGeometry();
      geom.setAttribute(
        'position',
        new Float32BufferAttribute(
          [
            -0.5, minY, -0.5,
            0.5, maxY, 0.5,
          ],
          3,
        ),
      );
      const mesh = new Mesh(geom, new MeshBasicMaterial());
      root.add(mesh);
      root.scale.setScalar(scale);
      return root;
    };

    // 模拟云霄/美猴王 0.01 缩放节点（世界高约 0.017m）
    const tiny = makeTestScene(0, 1.7, 0.01);
    const resTiny = normalizeHeroGlbInstance(tiny, 1.95);
    const boxTiny = new Box3().setFromObject(resTiny.wrapper);
    expect(boxTiny.min.y).toBeCloseTo(0, 3);
    expect(boxTiny.max.y - boxTiny.min.y).toBeCloseTo(1.95, 2);

    // 模拟孟获巨型偏移节点（min.y=-5.71, max.y=7.16, 高 12.87m）
    const giant = makeTestScene(-5.71, 7.16, 1);
    const resGiant = normalizeHeroGlbInstance(giant, 2.2);
    const boxGiant = new Box3().setFromObject(resGiant.wrapper);
    expect(boxGiant.min.y).toBeCloseTo(0, 3);
    expect(boxGiant.max.y - boxGiant.min.y).toBeCloseTo(2.2, 2);
  });

  it('normalizeHeroGlbInstance 剔除外伸武器网格并支持按待机首帧采样归一化', () => {
    const root = new Group();
    root.position.set(1.5, 0.2, -0.8);

    const bodyGeom = new BufferGeometry();
    bodyGeom.setAttribute('position', new Float32BufferAttribute([-0.4, 0, -0.3, 0.4, 2.0, 0.3], 3));
    const body = new Mesh(bodyGeom, new MeshBasicMaterial());
    body.name = 'body';
    root.add(body);

    // 模拟 swordmaster03 的 blade-01 外伸武器，不能拉偏躯干中心与脚底
    const bladeGeom = new BufferGeometry();
    bladeGeom.setAttribute('position', new Float32BufferAttribute([2.5, -1.5, 3.0, 3.0, 4.0, 3.5], 3));
    const blade = new Mesh(bladeGeom, new MeshBasicMaterial());
    blade.name = 'blade-01';
    root.add(blade);

    const resWeaponExcluded = normalizeHeroGlbInstance(root, 1.95);
    const bodyAfter = resWeaponExcluded.wrapper.getObjectByName('body') as Mesh;
    const bodyBox = new Box3().setFromObject(bodyAfter);
    const bodyCenterX = (bodyBox.min.x + bodyBox.max.x) / 2;
    const bodyCenterZ = (bodyBox.min.z + bodyBox.max.z) / 2;
    expect(bodyCenterX).toBeCloseTo(0, 3);
    expect(bodyCenterZ).toBeCloseTo(0, 3);
    expect(bodyBox.min.y).toBeCloseTo(0, 3);
    expect(bodyBox.max.y - bodyBox.min.y).toBeCloseTo(1.95, 2);

    // 模拟待机动画首帧将躯干压低一半（例如骑兽待机趴低）
    const crouchRoot = new Group();
    const crouchBodyGeom = new BufferGeometry();
    crouchBodyGeom.setAttribute('position', new Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 2.0, 0.5], 3));
    const crouchBody = new Mesh(crouchBodyGeom, new MeshBasicMaterial());
    crouchBody.name = 'body';
    crouchRoot.add(crouchBody);
    const idleClip = new AnimationClip('stand', 1.0, [
      new VectorKeyframeTrack('body.scale', [0], [1, 0.5, 1]),
    ]);
    const resCrouch = normalizeHeroGlbInstance(crouchRoot, 2.2, { idleClip });
    expect(resCrouch.rawSize[1]).toBeCloseTo(1.0, 2);
    expect(resCrouch.scaleFactor).toBeCloseTo(2.2, 2);
  });

  it('hero3d-animator 动作契约与倍速钳制逻辑安全可靠', () => {
    expect(resolveHeroLogicalAction({ alive: false, isActing: true, isUltimate: true, hasHit: true, hitAge: 0.1 })).toBe('die');
    expect(resolveHeroLogicalAction({ alive: true, isActing: false, isUltimate: false, hasHit: true, hitAge: 0.1 })).toBe('hit');
    expect(resolveHeroLogicalAction({ alive: true, isActing: true, isUltimate: true, hasHit: false, hitAge: 9 })).toBe('ultimate');
    expect(resolveHeroLogicalAction({ alive: true, isActing: true, isUltimate: false, hasHit: false, hitAge: 9 })).toBe('attack');
    expect(resolveHeroLogicalAction({ alive: true, isActing: false, isUltimate: false, hasHit: false, hitAge: 9 })).toBe('idle');
    expect(computeGlbActionTimeScale('attack', 1.0, 'spear_thrust')).toBeGreaterThan(1);
    expect(computeGlbActionTimeScale('ultimate', 99, 'halberd_smash')).toBe(2.2);
    expect(computeGlbActionTimeScale('hit', 0.1, 'sword_combo')).toBe(0.55);
  });

  it('全量压缩体检报告覆盖 96 套场景与 136 套骨架且零失败', () => {
    expect(fs.existsSync(REPORT_PATH)).toBe(true);
    const report = JSON.parse(fs.readFileSync(REPORT_PATH, 'utf8')) as {
      scenes: { summary: { total: number; ok: number; failed: number; compressedBytes: number; rawBytes: number } };
      rigs: { summary: { total: number; ok: number; failed: number; compressedBytes: number; rawBytes: number } };
    };
    expect(report.scenes.summary.total).toBe(96);
    expect(report.scenes.summary.ok).toBe(96);
    expect(report.scenes.summary.failed).toBe(0);
    expect(report.scenes.summary.compressedBytes).toBeLessThan(report.scenes.summary.rawBytes * 0.15);

    expect(report.rigs.summary.total).toBe(136);
    expect(report.rigs.summary.ok).toBe(136);
    expect(report.rigs.summary.failed).toBe(0);
    expect(report.rigs.summary.compressedBytes).toBeLessThan(report.rigs.summary.rawBytes * 0.5);
  });

  it('武器网格过滤守卫不会误排躯干网格，且共享 GLB 释放会真实 dispose GPU 资源', () => {
    expect(isWeaponMeshName('blade-01')).toBe(true);
    expect(isWeaponMeshName('gun')).toBe(true);
    expect(isWeaponMeshName('weapon_01')).toBe(true);
    expect(isWeaponMeshName('body')).toBe(false);
    expect(isWeaponMeshName('axe_body')).toBe(false);
    expect(isWeaponMeshName('spear_hero')).toBe(false);

    const root = new Group();
    const geom = new BufferGeometry();
    const tex = new Texture();
    const mat = new MeshStandardMaterial({ map: tex });
    const geomSpy = vi.spyOn(geom, 'dispose');
    const matSpy = vi.spyOn(mat, 'dispose');
    const texSpy = vi.spyOn(tex, 'dispose');
    root.add(new Mesh(geom, mat));

    disposeSharedGlbScene(root);
    expect(geomSpy).toHaveBeenCalledTimes(1);
    expect(matSpy).toHaveBeenCalledTimes(1);
    expect(texSpy).toHaveBeenCalledTimes(1);

    const rawReport = JSON.parse(fs.readFileSync(REPORT_PATH, 'utf8')) as {
      stagingRoot: string;
      scenes: {
        summary: { compressedBytes: number };
        byBatch: Record<string, { compressedBytes: number }>;
      };
    };
    expect(rawReport.stagingRoot).not.toMatch(/^[A-Za-z]:\\/);
    const batchSum = Object.values(rawReport.scenes.byBatch).reduce((s, b) => s + b.compressedBytes, 0);
    expect(batchSum).toBe(rawReport.scenes.summary.compressedBytes);
  });
});
