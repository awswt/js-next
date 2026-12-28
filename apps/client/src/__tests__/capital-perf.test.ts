import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  InstancedMesh,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Raycaster,
  Vector3,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { BEAST_ROSTER } from '../scenes/capital/beast-roster';
import {
  batchNormalizedHierarchy,
  buildPackedPbrGeometryFromScene,
  disposeSharedCapitalResources,
  getSharedCapitalPbrMaterial,
  getSharedHitResources,
  mergeNormalizedGeometries,
} from '../scenes/capital/capital-batch';
import {
  buildMergedGodRaysGeometry,
  buildMergedPeaksGeometry,
} from '../scenes/capital/CelestialWonders';
import { CAPITAL_LANDMARKS } from '../scenes/capital/CapitalLandmarksLayer';
import { CLOUD_SEA_LAYERS } from '../scenes/capital/layout';

const CAPITAL_MODELS_DIR = path.resolve(__dirname, '../../public/assets/models/capital');
const CAPITAL_ASSETS_DIR = path.resolve(__dirname, '../../public/assets');
// node 环境下 three 的 GLTFLoader 解析 WebP 贴图时会读取 self
(globalThis as unknown as { self: unknown }).self = globalThis;

/** 按 loadNormalizedCapitalGlb 的口径（不保留动画节点、不投影）统计单个 R4 模型的绘制数 */
async function countBatchedCapitalModelDraws(assetRelativePath: string): Promise<number> {
  const buf = fs.readFileSync(path.join(CAPITAL_ASSETS_DIR, assetRelativePath));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise<GLTF>((resolve, reject) => {
    new GLTFLoader().parse(ab, '', resolve, reject);
  });
  const batched = batchNormalizedHierarchy(gltf.scene, { preserveNodeNames: new Set() });
  batched.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = true;
  });
  return countSceneDrawCalls(batched);
}

function parseGlbFile(fileName: string): Promise<GLTF> {
  const loader = new GLTFLoader();
  const buf = fs.readFileSync(path.join(CAPITAL_MODELS_DIR, fileName));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => {
    loader.parse(ab, '', resolve, reject);
  });
}

function countSceneDrawCalls(
  root: Object3D,
  options: { includeShadowPass: boolean } = { includeShadowPass: true },
): number {
  let calls = 0;
  root.traverse((obj) => {
    if (!obj.visible) return;
    if (!(obj instanceof Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || !mat.visible) continue;
      // Three.js WebGLRenderer 对 DoubleSide + transparent 且未设置 forceSinglePass 的材质会提交 2 次 DrawCall
      const doublePass = mat.transparent === true && mat.side === 2 && mat.forceSinglePass !== true;
      calls += doublePass ? 2 : 1;
      if (options.includeShadowPass && obj.castShadow) {
        calls += 1;
      }
    }
  });
  return calls;
}

describe('主城 3D 场景 DrawCall 与合批优化', () => {
  it('真实 GLB 建筑静态网格大幅合批并保留材质属性与动画节点', async () => {
    const expectations: Array<{
      file: string;
      pattern: RegExp | null;
      expectedMeshes: number;
      expectedTransparent: number;
      expectedDrawCallsWithShadow: number;
    }> = [
      { file: 'main_hall.glb', pattern: /idle|bell|drum/i, expectedMeshes: 1, expectedTransparent: 0, expectedDrawCallsWithShadow: 2 },
      { file: 'barracks.glb', pattern: /idle|bell|drum/i, expectedMeshes: 4, expectedTransparent: 0, expectedDrawCallsWithShadow: 8 },
      { file: 'bank.glb', pattern: /idle|bell|drum/i, expectedMeshes: 2, expectedTransparent: 1, expectedDrawCallsWithShadow: 3 },
      { file: 'spirit_spring.glb', pattern: /idle|bell|drum/i, expectedMeshes: 1, expectedTransparent: 0, expectedDrawCallsWithShadow: 2 },
      { file: 'forge.glb', pattern: /idle|bell|drum/i, expectedMeshes: 1, expectedTransparent: 0, expectedDrawCallsWithShadow: 2 },
      { file: 'recruit_hall.glb', pattern: /idle|bell|drum/i, expectedMeshes: 1, expectedTransparent: 0, expectedDrawCallsWithShadow: 2 },
    ];

    let totalBuildingModelDraws = 0;
    const sharedMat = getSharedCapitalPbrMaterial();

    for (const item of expectations) {
      const gltf = await parseGlbFile(item.file);
      const preserve = new Set<string>();
      if (item.pattern) {
        for (const clip of gltf.animations) {
          if (!item.pattern.test(clip.name)) continue;
          for (const track of clip.tracks) {
            const name = track.name.split('.')[0];
            if (name) preserve.add(name);
          }
        }
      }

      const batched = batchNormalizedHierarchy(gltf.scene, { preserveNodeNames: preserve });
      let meshCount = 0;
      let transparentCount = 0;
      batched.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        meshCount += 1;
        const mat = obj.material as Material;
        const isTrans = Boolean(mat.transparent);
        if (isTrans) transparentCount += 1;
        obj.castShadow = !isTrans;
        if (!isTrans && obj.name === 'batched-opaque') {
          expect(mat).toBe(sharedMat);
          const geo = obj.geometry;
          expect(geo.getAttribute('position')).toBeDefined();
          expect(geo.getAttribute('normal')).toBeDefined();
          expect(geo.getAttribute('color')).toBeDefined();
          expect(geo.getAttribute('aPbr')).toBeDefined();
          expect(geo.getAttribute('aEmissive')).toBeDefined();
          expect(geo.boundingSphere).not.toBeNull();
          expect(Number.isFinite(geo.boundingSphere?.radius)).toBe(true);
        }
      });

      expect(meshCount).toBe(item.expectedMeshes);
      expect(transparentCount).toBe(item.expectedTransparent);
      const draws = countSceneDrawCalls(batched);
      expect(draws).toBe(item.expectedDrawCallsWithShadow);
      totalBuildingModelDraws += draws;
    }

    // 6 大建筑模型本体（含投影 Pass）合计仅 19 DrawCalls（原为 ~260 DrawCalls）
    expect(totalBuildingModelDraws).toBe(19);
    disposeSharedCapitalResources();
  });

  it('园林仙梅、翠竹 InstancedMesh 与静态地标合并正常', async () => {
    const plum = await parseGlbFile('plum_blossom.glb');
    const bamboo = await parseGlbFile('bamboo_clump.glb');
    const lions = await parseGlbFile('guardian_lions.glb');
    const cauldron = await parseGlbFile('bronze_cauldron.glb');
    const bridge = await parseGlbFile('arched_bridge.glb');

    const plumGeo = buildPackedPbrGeometryFromScene(plum.scene, { targetSize: 1, fitAxis: 'height', groundY: true });
    const bambooGeo = buildPackedPbrGeometryFromScene(bamboo.scene, { targetSize: 1, fitAxis: 'height', groundY: true });
    expect(plumGeo).not.toBeNull();
    expect(bambooGeo).not.toBeNull();

    const landmarkGeos = [lions, cauldron, bridge]
      .map((g) => buildPackedPbrGeometryFromScene(g.scene, { targetSize: 2, fitAxis: 'footprint', groundY: true }))
      .filter((g): g is BufferGeometry => g !== null);
    expect(landmarkGeos.length).toBe(3);
    const mergedLandmarks = mergeNormalizedGeometries(landmarkGeos);
    expect(mergedLandmarks.getAttribute('position').count).toBeGreaterThan(0);

    const pbrMat = getSharedCapitalPbrMaterial();
    const gardenGroup = new Object3D();
    const plumInst = new InstancedMesh(plumGeo!, pbrMat, 8);
    plumInst.receiveShadow = true;
    const bambooInst = new InstancedMesh(bambooGeo!, pbrMat, 7);
    bambooInst.receiveShadow = true;
    const landmarkMesh = new Mesh(mergedLandmarks, pbrMat);
    landmarkMesh.receiveShadow = true;
    gardenGroup.add(plumInst, bambooInst, landmarkMesh);

    // 8 棵仙梅 + 7 丛翠竹 + 3 座礼制地标总共仅 3 DrawCalls（原为 88 DrawCalls；小件不参与主光投影以守住预算）
    expect(countSceneDrawCalls(gardenGroup)).toBe(3);

    plumGeo?.dispose();
    bambooGeo?.dispose();
    mergedLandmarks.dispose();
    disposeSharedCapitalResources();
  });

  it('同贴图网格按贴图合批并保留 UV 与顶点色', () => {
    const tex = new CanvasTexture({ width: 4, height: 4 } as unknown as HTMLCanvasElement);
    const matA = new MeshStandardMaterial({ map: tex, color: new Color('#807060'), roughness: 0.9, metalness: 0 });
    const matB = new MeshStandardMaterial({ map: tex, color: new Color('#d0c0b0'), roughness: 0.9, metalness: 0 });
    const matClaw = new MeshStandardMaterial({ color: new Color('#cccccc'), roughness: 0.45, metalness: 0 });

    const root = new Object3D();
    const m1 = new Mesh(new BoxGeometry(1, 1, 1), matA);
    const m2 = new Mesh(new BoxGeometry(0.5, 0.5, 0.5), matB);
    m2.position.set(1, 0, 0);
    const m3 = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), matClaw);
    root.add(m1, m2, m3);

    const batched = batchNormalizedHierarchy(root);
    let meshes = 0;
    batched.traverse((obj) => {
      if (obj instanceof Mesh) meshes += 1;
    });
    expect(meshes).toBe(2);

    tex.dispose();
    matA.dispose();
    matB.dispose();
    matClaw.dispose();
    disposeSharedCapitalResources();
  });

  it('CelestialWonders 浮空山峰与体积光柱合批后各为 1 个几何体', () => {
    const peaksGeo = buildMergedPeaksGeometry();
    const raysGeo = buildMergedGodRaysGeometry();
    expect(peaksGeo.getAttribute('position').count).toBeGreaterThan(100);
    expect(peaksGeo.getAttribute('color')).toBeDefined();
    expect(raysGeo.getAttribute('position').count).toBeGreaterThan(40);
    expect(raysGeo.getAttribute('aRayOpacity')).toBeDefined();
    expect(raysGeo.getAttribute('aRaySeed')).toBeDefined();
    peaksGeo.dispose();
    raysGeo.dispose();
  });

  it('隐形热区 hitMat 保持 Raycaster 命中且提交 0 DrawCall', () => {
    const hit = getSharedHitResources();
    expect(hit.hitMat.visible).toBe(false);

    const hitMesh = new Mesh(hit.cylinderGeo, hit.hitMat);
    hitMesh.position.set(0, 0, 0);
    hitMesh.updateMatrixWorld(true);

    expect(countSceneDrawCalls(hitMesh)).toBe(0);

    const raycaster = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1));
    const hits = raycaster.intersectObject(hitMesh, false);
    expect(hits.length).toBe(1);

    disposeSharedCapitalResources();
  });

  it('主城全量场景估算 DrawCall（含阴影、R4 地标与 3 个事件）严格 <= 80', async () => {
    // 统计口径：主渲染 pass + 主光阴影 pass 的场景绘制次数（three renderer.info.render.calls 口径）；
    // 后处理全屏 pass（EffectComposer 的 Bloom/ToneMapping/Vignette）不计入该基线，
    // 玩家自建 wp12 建筑（Wp12CityLayer）按已建数量增量叠加，也不计入默认城基线。
    const skyDraws = 1;
    const cloudSeaDraws = CLOUD_SEA_LAYERS.length; // forceSinglePass: 3
    const wondersDraws = 1 + 1 + 1; // peaks + instanced chains + god rays
    const islandTerrainDraws =
      1 + // island-top
      1 + // island-cliff (receiveShadow only)
      1 + // island-gold-ring
      1 + // grand-jade-stairs (仅 receiveShadow，不投影)
      1 + // island-plaza
      1 + // island-paths
      1 + // spirit-stream (forceSinglePass)
      1 + // spirit-waterfall (forceSinglePass)
      1 + // floating-rocks InstancedMesh (不投影)
      1 + // lantern-posts InstancedMesh (不投影)
      1 + // lantern-lamps InstancedMesh
      1 + // plum-blossoms InstancedMesh (不投影)
      1 + // bamboo-clumps InstancedMesh (不投影)
      1; // fairyland-landmarks merged (不投影)
    expect(islandTerrainDraws).toBe(14);
    // 6 大建筑：main_hall 2(本体+影) + barracks 4(4 网格合批, 关闭投影) + bank 3(1 透明 + 1 不透明含影)
    // + spirit_spring 2 + forge 2 + recruit_hall 2（三座单网格建筑仍参与主光投影）
    const buildingBodyDraws = 2 + 4 + 3 + 2 + 2 + 2;
    const buildingsDraws = buildingBodyDraws + 1; // + BuildingRingsLayer InstancedMesh
    expect(buildingsDraws).toBe(16);
    // CapitalOriginalFxLayer：桃花瓣 + 灵泉水花 + 激活建筑底座光效 + 竖向灵气光柱
    const fxDraws = 4;
    // R4 外环 10 座地标：真实 GLB 合批结果 + 平台/底座 2 个 InstancedMesh
    const landmarkModelDraws = (
      await Promise.all(CAPITAL_LANDMARKS.map((landmark) => countBatchedCapitalModelDraws(landmark.modelPath)))
    ).reduce((sum, draws) => sum + draws, 0);
    expect(CAPITAL_LANDMARKS.length).toBe(10);
    expect(landmarkModelDraws).toBe(23);
    const landmarksDraws = landmarkModelDraws + 2;
    // TREASURE(5) + ORE(5) + BEAST（原版灵兽本体+投影 = 网格数 * 2，加 ring + pillar 各 1）
    const eventsDrawsBase = 5 + 5 + 2;
    const baseDraws =
      skyDraws +
      cloudSeaDraws +
      wondersDraws +
      islandTerrainDraws +
      buildingsDraws +
      fxDraws +
      landmarksDraws +
      eventsDrawsBase;
    const beastMeshCounts = BEAST_ROSTER.map((beast) => beast.meshes);
    // 灵兽本体不投影（stabilizeBeastMaterials 后每个网格 1 DrawCall）
    const minBeastDraws = Math.min(...beastMeshCounts);
    const maxBeastDraws = Math.max(...beastMeshCounts);

    // 基线 78；最轻灵兽（单网格）79 DrawCalls；最重灵兽（混沌双网格）80 DrawCalls
    expect(baseDraws).toBe(78);
    expect(baseDraws + minBeastDraws).toBe(79);
    expect(baseDraws + maxBeastDraws).toBeLessThanOrEqual(80);
  });

  it('CapitalOriginalFxLayer 全部双面透明材质均设置 forceSinglePass，防止真实绘制翻倍', () => {
    const fxSrc = fs.readFileSync(
      path.resolve(__dirname, '../scenes/capital/CapitalOriginalFxLayer.tsx'),
      'utf8',
    );
    const doubleSideMatches = fxSrc.match(/side:\s*DoubleSide/g) ?? [];
    const singlePassMatches = fxSrc.match(/forceSinglePass:\s*true/g) ?? [];
    expect(doubleSideMatches.length).toBeGreaterThanOrEqual(2);
    expect(singlePassMatches.length).toBeGreaterThanOrEqual(doubleSideMatches.length);
  });
});
