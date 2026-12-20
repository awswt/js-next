import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BattleSide } from '@js/shared';
import { getProceduralTextureSet } from '../../assets/procedural-textures';
import type { QualityLevel } from '../../stores/ui-store';
import { applyCelShading } from '../stylized-materials';
import {
  BANNER_CLOTH_FRAGMENT,
  BANNER_CLOTH_VERTEX,
  BATTLE_CLOUD_FRAGMENT,
  BATTLE_CLOUD_VERTEX,
  BATTLE_PILLAR_FRAGMENT,
  BATTLE_PILLAR_VERTEX,
  BATTLE_SKY_FRAGMENT,
  BATTLE_SKY_VERTEX,
  type BattleSharedGeometries,
} from './battle-geometries';
import {
  ARENA_DECK_Y,
  GRID_LANE_COUNT,
  GRID_RANK_COUNT,
  slotToBattleWorldPosition,
} from './battle-timeline';

const SUN_DIRECTION = new Vector3(0.45, 0.24, -0.86).normalize();

const PILLAR_CORNERS: readonly { pos: readonly [number, number, number]; side: BattleSide }[] = [
  { pos: [-7.9, 0.26, -4.4], side: 'PLAYER' },
  { pos: [-7.9, 0.26, 4.4], side: 'PLAYER' },
  { pos: [7.9, 0.26, -4.4], side: 'ENEMY' },
  { pos: [7.9, 0.26, 4.4], side: 'ENEMY' },
];

const BANNER_POSITIONS: readonly { pos: readonly [number, number, number]; side: BattleSide; phase: number }[] = [
  { pos: [-8.55, 0.24, -1.6], side: 'PLAYER', phase: 0.4 },
  { pos: [-8.55, 0.24, 1.6], side: 'PLAYER', phase: 1.9 },
  { pos: [8.55, 0.24, -1.6], side: 'ENEMY', phase: 1.1 },
  { pos: [8.55, 0.24, 1.6], side: 'ENEMY', phase: 2.6 },
];

const DISTANT_PEAKS: readonly { pos: readonly [number, number, number]; scale: readonly [number, number, number]; rotY: number }[] = [
  { pos: [-19, -3.5, -18], scale: [3.2, 11.5, 3.2], rotY: 0.3 },
  { pos: [-9, -2.0, -24], scale: [4.2, 14.5, 4.0], rotY: 1.1 },
  { pos: [10, -2.2, -23], scale: [3.9, 13.8, 3.8], rotY: 2.0 },
  { pos: [20, -3.8, -17], scale: [3.1, 10.8, 3.1], rotY: 0.8 },
];

export interface BattleArenaProps {
  quality: QualityLevel;
  geometries: BattleSharedGeometries;
  occupiedSlots: ReadonlySet<string>;
  actingKey: string | null;
  targetedKeys: ReadonlySet<string>;
}

/**
 * 战场照明与本地程序化 IBL：
 * 落日暖金主光（按画质切换 shadowMapSize）+ 冷青补光 + 零外网 Lightformer 环境反射。
 */
const BattleLighting = memo(function BattleLighting() {
  return (
    <>
      {/* 正侧 3/4 暖昼主光（位于相机同侧 +Z），确保双方武将正面五官、甲胄与武器清晰可读，不再逆光发黑 */}
      <directionalLight color="#fff1d8" intensity={2.6} position={[8, 13, 13]} />
      {/* 左侧柔光补光，消除面部与战袍死黑阴影 */}
      <directionalLight color="#d6e8ff" intensity={1.15} position={[-11, 9, 10]} />
      {/* 背侧冷青轮廓光，拉出武将剪影与战场背景层次 */}
      <directionalLight color="#9cc8ff" intensity={1.35} position={[-6, 10, -11]} />
      <hemisphereLight color="#dbeafe" groundColor="#4b607c" intensity={1.15} />

      <Environment resolution={64} frames={1} background={false} environmentIntensity={1.25}>
        <group>
          <Lightformer form="rect" intensity={3.2} color="#fff4de" position={[4, 7, 14]} scale={[18, 9, 1]} />
          <Lightformer form="circle" intensity={2.6} color="#ffd89c" position={[10, 8, -12]} scale={8} />
          <Lightformer form="rect" intensity={1.8} color="#dbeeff" position={[-10, 9, 10]} scale={[14, 7, 1]} />
          <Lightformer
            form="rect"
            intensity={1.6}
            color="#8bbcf2"
            position={[0, 12, 0]}
            scale={[22, 22, 1]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <Lightformer
            form="rect"
            intensity={1.1}
            color="#5b7290"
            position={[0, -8, 0]}
            scale={[22, 22, 1]}
            rotation={[-Math.PI / 2, 0, 0]}
          />
        </group>
      </Environment>
    </>
  );
});

/**
 * 3D 浮空校场主舞台：
 * - 国风黄昏天幕（墨蓝天穹 → 暖金落霞）与下方云海雾层
 * - 八角汉白玉浮空石台、鎏金护边、中线八卦阵纹与 18 格九宫格符文座
 * - 阵营战旗（Shader 飘动）与四角灵灯柱光束
 */
export function BattleArena({
  quality,
  geometries,
  occupiedSlots,
  actingKey,
  targetedKeys,
}: BattleArenaProps) {
  const textures = useMemo(() => getProceduralTextureSet(), []);

  const materials = useMemo(() => {
    const sky = new ShaderMaterial({
      name: 'BattleSkyDome',
      vertexShader: BATTLE_SKY_VERTEX,
      fragmentShader: BATTLE_SKY_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: new Color('#132340') },
        uMid: { value: new Color('#294970') },
        uHorizon: { value: new Color('#cc8359') },
        uGlow: { value: new Color('#ffce82') },
        uSunDir: { value: SUN_DIRECTION.clone() },
      },
      side: BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: true,
    });

    const cloudTop = new ShaderMaterial({
      name: 'BattleCloudTop',
      vertexShader: BATTLE_CLOUD_VERTEX,
      fragmentShader: BATTLE_CLOUD_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.78 },
        uScale: { value: 0.082 },
        uSpeed: { value: 0.42 },
        uDeep: { value: new Color('#1b2d4a') },
        uMid: { value: new Color('#44648c') },
        uLight: { value: new Color('#c9d8eb') },
        uSun: { value: new Color('#f0a967') },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
      toneMapped: true,
    });

    const cloudBottom = new ShaderMaterial({
      name: 'BattleCloudBottom',
      vertexShader: BATTLE_CLOUD_VERTEX,
      fragmentShader: BATTLE_CLOUD_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.68 },
        uScale: { value: 0.055 },
        uSpeed: { value: 0.28 },
        uDeep: { value: new Color('#122038') },
        uMid: { value: new Color('#2f4b6e') },
        uLight: { value: new Color('#95b2d4') },
        uSun: { value: new Color('#d98d52') },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
      toneMapped: true,
    });

    const stone = applyCelShading(
      new MeshStandardMaterial({
        vertexColors: true,
        color: '#20304d',
        roughness: 0.42,
        metalness: 0.28,
        envMapIntensity: 1.05,
        bumpMap: textures?.palaceBump ?? null,
        bumpScale: 0.035,
      }),
      {
        shadowTint: '#162540',
        shadowLift: 0.16,
        rimColor: '#f5d27a',
        rimPower: 2.8,
        rimStrength: 0.42,
        cacheKey: 'battle-arena-obsidian-v2',
      },
    );

    const rimGold = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.9,
      emissive: new Color('#9a681c'),
      emissiveIntensity: 0.48,
      envMapIntensity: 1.35,
    });

    const cliff = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.12,
      flatShading: true,
      bumpMap: textures?.cliffBump ?? null,
      bumpScale: 0.055,
    });

    const padBase = new MeshStandardMaterial({
      color: '#1b2b48',
      roughness: 0.36,
      metalness: 0.45,
      emissive: new Color('#13233d'),
      emissiveIntensity: 0.32,
      transparent: true,
      opacity: 0.62,
      envMapIntensity: 1.0,
    });

    const playerPadFrame = new MeshBasicMaterial({
      color: '#5ce8dc',
      transparent: true,
      opacity: 0.34,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const playerPadFrameActive = new MeshBasicMaterial({
      color: '#ffe38a',
      transparent: true,
      opacity: 0.92,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const enemyPadFrame = new MeshBasicMaterial({
      color: '#f27862',
      transparent: true,
      opacity: 0.34,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const enemyPadFrameTarget = new MeshBasicMaterial({
      color: '#ff9070',
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const baguaMat = new MeshBasicMaterial({
      color: '#f0ca75',
      transparent: true,
      opacity: 0.55,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const playerPillar = new ShaderMaterial({
      vertexShader: BATTLE_PILLAR_VERTEX,
      fragmentShader: BATTLE_PILLAR_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color('#5ce8dc') },
        uOpacity: { value: 0.42 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    });

    const enemyPillar = new ShaderMaterial({
      vertexShader: BATTLE_PILLAR_VERTEX,
      fragmentShader: BATTLE_PILLAR_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new Color('#ff7f59') },
        uOpacity: { value: 0.42 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    });

    const playerLamp = new MeshBasicMaterial({ color: '#7ff8ec', toneMapped: false });
    const enemyLamp = new MeshBasicMaterial({ color: '#ff966e', toneMapped: false });

    // 同阵营的两面战旗合并为一个网格（相位取该阵营首面旗），全场战旗仅 2 次 DrawCall。
    const createBannerMat = (side: BattleSide) => {
      const sample = BANNER_POSITIONS.find((b) => b.side === side) ?? BANNER_POSITIONS[0];
      return new ShaderMaterial({
        vertexShader: BANNER_CLOTH_VERTEX,
        fragmentShader: BANNER_CLOTH_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: sample?.phase ?? 0 },
          uPrimary: { value: new Color(side === 'PLAYER' ? '#1c6b70' : '#9c2d27') },
          uTrim: { value: new Color('#ecc46e') },
        },
        side: DoubleSide,
        toneMapped: true,
      });
    };
    const playerBanner = createBannerMat('PLAYER');
    const enemyBanner = createBannerMat('ENEMY');

    const peakMat = new MeshStandardMaterial({
      color: '#20314a',
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    });

    const moteMat = new PointsMaterial({
      color: '#ffe29e',
      size: 0.14,
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
    });

    return {
      sky,
      cloudTop,
      cloudBottom,
      stone,
      rimGold,
      cliff,
      padBase,
      playerPadFrame,
      playerPadFrameActive,
      enemyPadFrame,
      enemyPadFrameTarget,
      baguaMat,
      playerPillar,
      enemyPillar,
      playerLamp,
      enemyLamp,
      playerBanner,
      enemyBanner,
      peakMat,
      moteMat,
    };
  }, [textures]);

  const moteGeometry = useMemo(() => {
    const count = quality === 'ultra' ? 96 : quality === 'balanced' ? 60 : 28;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const rx = Math.sin(i * 12.9898) * 43758.5453;
      const ry = Math.sin(i * 78.233) * 19341.123;
      const rz = Math.sin(i * 45.164) * 28419.871;
      const fx = rx - Math.floor(rx);
      const fy = ry - Math.floor(ry);
      const fz = rz - Math.floor(rz);
      positions[i * 3] = (fx - 0.5) * 20;
      positions[i * 3 + 1] = 0.6 + fy * 5.2;
      positions[i * 3 + 2] = (fz - 0.5) * 12;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    return geo;
  }, [quality]);

  /**
   * 静态合批几何：远峰共用锥体；光柱按阵营各合并 2 根；战旗按阵营各合并 2 面。
   * DrawCall 红线：单战场 < 80，因此同材质静态装饰全部合批或实例化。
   */
  const arenaExtras = useMemo(() => {
    const peaks = new ConeGeometry(1, 1, 6);

    const buildBeams = (side: BattleSide): BufferGeometry => {
      const parts: BufferGeometry[] = [];
      for (const corner of PILLAR_CORNERS) {
        if (corner.side !== side) continue;
        const beam = new CylinderGeometry(0.16, 0.42, 3.6, 12, 1, true);
        beam.translate(corner.pos[0], corner.pos[1] + 3.3, corner.pos[2]);
        parts.push(beam);
      }
      const merged = mergeGeometries(parts, false);
      for (const part of parts) part.dispose();
      if (!merged) throw new Error('战场光柱几何合并失败');
      return merged;
    };

    const buildCloth = (side: BattleSide): BufferGeometry => {
      const parts: BufferGeometry[] = [];
      for (const banner of BANNER_POSITIONS) {
        if (banner.side !== side) continue;
        const cloth = new PlaneGeometry(0.88, 1.95, 4, 12);
        const groupMatrix = new Matrix4().compose(
          new Vector3(banner.pos[0], banner.pos[1], banner.pos[2]),
          new Quaternion().setFromEuler(new Euler(0, side === 'PLAYER' ? 0 : Math.PI, 0)),
          new Vector3(1, 1, 1),
        );
        const localMatrix = new Matrix4().compose(
          new Vector3(0, 3.18, 0.48),
          new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0)),
          new Vector3(1, 1, 1),
        );
        cloth.applyMatrix4(groupMatrix.multiply(localMatrix));
        parts.push(cloth);
      }
      const merged = mergeGeometries(parts, false);
      for (const part of parts) part.dispose();
      if (!merged) throw new Error('战场战旗几何合并失败');
      return merged;
    };

    return {
      peaks,
      playerBeam: buildBeams('PLAYER'),
      enemyBeam: buildBeams('ENEMY'),
      playerCloth: buildCloth('PLAYER'),
      enemyCloth: buildCloth('ENEMY'),
    };
  }, []);

  useEffect(() => {
    return () => {
      window.setTimeout(() => {
        arenaExtras.peaks.dispose();
        arenaExtras.playerBeam.dispose();
        arenaExtras.enemyBeam.dispose();
        arenaExtras.playerCloth.dispose();
        arenaExtras.enemyCloth.dispose();
      }, 0);
    };
  }, [arenaExtras]);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    const currentMats = materials;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        currentMats.sky.dispose();
        currentMats.cloudTop.dispose();
        currentMats.cloudBottom.dispose();
        currentMats.stone.dispose();
        currentMats.rimGold.dispose();
        currentMats.cliff.dispose();
        currentMats.padBase.dispose();
        currentMats.playerPadFrame.dispose();
        currentMats.playerPadFrameActive.dispose();
        currentMats.enemyPadFrame.dispose();
        currentMats.enemyPadFrameTarget.dispose();
        currentMats.baguaMat.dispose();
        currentMats.playerPillar.dispose();
        currentMats.enemyPillar.dispose();
        currentMats.playerLamp.dispose();
        currentMats.enemyLamp.dispose();
        currentMats.peakMat.dispose();
        currentMats.moteMat.dispose();
        currentMats.playerBanner.dispose();
        currentMats.enemyBanner.dispose();
      }, 0);
    };
  }, [materials]);

  useEffect(() => {
    let alive = true;
    return () => {
      alive = false;
      window.setTimeout(() => {
        if (!alive) moteGeometry.dispose();
      }, 0);
    };
  }, [moteGeometry]);

  const motePointsRef = useRef<Points>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (materials.sky.uniforms.uTime) materials.sky.uniforms.uTime.value = t;
    if (materials.cloudTop.uniforms.uTime) materials.cloudTop.uniforms.uTime.value = t;
    if (materials.cloudBottom.uniforms.uTime) materials.cloudBottom.uniforms.uTime.value = t;
    if (materials.playerPillar.uniforms.uTime) materials.playerPillar.uniforms.uTime.value = t;
    if (materials.enemyPillar.uniforms.uTime) materials.enemyPillar.uniforms.uTime.value = t;
    if (materials.playerBanner.uniforms.uTime) materials.playerBanner.uniforms.uTime.value = t;
    if (materials.enemyBanner.uniforms.uTime) materials.enemyBanner.uniforms.uTime.value = t;
    if (motePointsRef.current) {
      motePointsRef.current.rotation.y = t * 0.035;
      motePointsRef.current.position.y = Math.sin(t * 0.8) * 0.14;
    }
  });

  const gridPads = useMemo(() => {
    const pads: Array<{ key: string; side: BattleSide; pos: [number, number, number] }> = [];
    for (const side of ['PLAYER', 'ENEMY'] as const) {
      for (let rank = 0; rank < GRID_RANK_COUNT; rank += 1) {
        for (let lane = 0; lane < GRID_LANE_COUNT; lane += 1) {
          const slot = rank * GRID_LANE_COUNT + lane;
          pads.push({
            key: `${side}:${slot}`,
            side,
            pos: slotToBattleWorldPosition(side, slot),
          });
        }
      }
    }
    return pads;
  }, []);

  const peaksRef = useRef<InstancedMesh>(null);
  const padBaseRef = useRef<InstancedMesh>(null);
  const pillarStoneRef = useRef<InstancedMesh>(null);
  const playerLampRef = useRef<InstancedMesh>(null);
  const enemyLampRef = useRef<InstancedMesh>(null);
  const bannerPoleRef = useRef<InstancedMesh>(null);
  const playerFrameRef = useRef<InstancedMesh>(null);
  const playerActiveFrameRef = useRef<InstancedMesh>(null);
  const enemyFrameRef = useRef<InstancedMesh>(null);
  const enemyTargetFrameRef = useRef<InstancedMesh>(null);

  // 静态实例矩阵：远峰 / 18 格底座 / 4 石灯柱 / 4 灵灯 / 4 旗杆。
  useLayoutEffect(() => {
    const dummy = new Object3D();
    const place = (
      mesh: InstancedMesh | null,
      index: number,
      x: number,
      y: number,
      z: number,
      rotY: number,
      sx: number,
      sy: number,
      sz: number,
    ) => {
      if (!mesh) return;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    };

    DISTANT_PEAKS.forEach((peak, idx) => {
      place(
        peaksRef.current,
        idx,
        peak.pos[0],
        peak.pos[1],
        peak.pos[2],
        peak.rotY,
        peak.scale[0],
        peak.scale[1],
        peak.scale[2],
      );
    });
    gridPads.forEach((pad, idx) => {
      place(padBaseRef.current, idx, pad.pos[0], ARENA_DECK_Y + 0.01, pad.pos[2], 0, 1, 1, 1);
    });
    PILLAR_CORNERS.forEach((corner, idx) => {
      place(pillarStoneRef.current, idx, corner.pos[0], corner.pos[1], corner.pos[2], 0, 1, 1, 1);
      if (corner.side === 'PLAYER') {
        place(playerLampRef.current, idx, corner.pos[0], corner.pos[1] + 2.02, corner.pos[2], 0, 1, 1, 1);
      } else {
        place(enemyLampRef.current, idx - 2, corner.pos[0], corner.pos[1] + 2.02, corner.pos[2], 0, 1, 1, 1);
      }
    });
    BANNER_POSITIONS.forEach((banner, idx) => {
      place(
        bannerPoleRef.current,
        idx,
        banner.pos[0],
        banner.pos[1],
        banner.pos[2],
        banner.side === 'PLAYER' ? 0 : Math.PI,
        1,
        1,
        1,
      );
    });
    for (const mesh of [
      peaksRef.current,
      padBaseRef.current,
      pillarStoneRef.current,
      playerLampRef.current,
      enemyLampRef.current,
      bannerPoleRef.current,
    ]) {
      if (mesh) mesh.instanceMatrix.needsUpdate = true;
    }
  }, [gridPads]);

  // 动态槽位框：按四种材质实例化，最多 4 次 DrawCall 取代原来的逐个 Mesh。
  useLayoutEffect(() => {
    const dummy = new Object3D();
    const buckets: Record<'player' | 'active' | 'enemy' | 'target', Array<{ pad: (typeof gridPads)[number]; scale: number }>> = {
      player: [],
      active: [],
      enemy: [],
      target: [],
    };
    for (const pad of gridPads) {
      const isOccupied = occupiedSlots.has(pad.key);
      const isActing = actingKey === pad.key;
      const isTargeted = targetedKeys.has(pad.key);
      if (!isOccupied && !isActing && !isTargeted) continue;
      const bucket = isActing ? 'active' : isTargeted ? 'target' : pad.side === 'PLAYER' ? 'player' : 'enemy';
      buckets[bucket].push({ pad, scale: isActing || isTargeted ? 1.15 : 1.0 });
    }
    const meshByBucket = {
      player: playerFrameRef.current,
      active: playerActiveFrameRef.current,
      enemy: enemyFrameRef.current,
      target: enemyTargetFrameRef.current,
    };
    (Object.keys(buckets) as Array<keyof typeof buckets>).forEach((key) => {
      const mesh = meshByBucket[key];
      if (!mesh) return;
      const items = buckets[key];
      mesh.count = items.length;
      items.forEach((item, idx) => {
        dummy.position.set(item.pad.pos[0], ARENA_DECK_Y + 0.048, item.pad.pos[2]);
        dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
        dummy.scale.setScalar(item.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    });
  }, [gridPads, occupiedSlots, actingKey, targetedKeys]);

  return (
    <group name="battle-arena">
      <BattleLighting />

      {/* 黄昏天幕球 */}
      <mesh name="battle-sky" material={materials.sky} renderOrder={-100} frustumCulled={false}>
        <sphereGeometry args={[120, 28, 16]} />
      </mesh>

      {/* 下方云海（saver 档仅渲染 1 层） */}
      <mesh
        position={[0, -3.6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={materials.cloudTop}
        renderOrder={-10}
        frustumCulled={false}
      >
        <planeGeometry args={[95, 95, 1, 1]} />
      </mesh>
      {quality !== 'saver' && (
        <mesh
          position={[0, -5.8, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          material={materials.cloudBottom}
          renderOrder={-11}
          frustumCulled={false}
        >
          <planeGeometry args={[105, 105, 1, 1]} />
        </mesh>
      )}

      {/* 远景浮空剑峰剪影（4 座实例化合批 1 次 DrawCall） */}
      <instancedMesh
        ref={peaksRef}
        args={[arenaExtras.peaks, materials.peakMat, DISTANT_PEAKS.length]}
        frustumCulled={false}
        dispose={null}
      />

      {/* 飘浮金色星尘微粒 */}
      <points
        ref={motePointsRef}
        geometry={moteGeometry}
        material={materials.moteMat}
        renderOrder={3}
      />

      {/* 主八角浮空石台与悬崖底部 */}
      <mesh
        geometry={geometries.arenaDeck}
        material={materials.stone}
        receiveShadow
        castShadow
        dispose={null}
      />
      <mesh geometry={geometries.arenaRim} material={materials.rimGold} dispose={null} />
      <mesh geometry={geometries.arenaCliff} material={materials.cliff} dispose={null} />

      {/* 中线八卦金环 */}
      <mesh
        geometry={geometries.baguaRing}
        material={materials.baguaMat}
        position={[0, ARENA_DECK_Y + 0.02, 0]}
        rotation={[-Math.PI / 2, 0, Math.PI / 8]}
        renderOrder={1}
        dispose={null}
      />

      {/* 双方 3x3 九宫格符文槽位 */}
      {/* 18 格底座实例化 1 次；槽位高亮框按材质分桶最多 4 次 */}
      <instancedMesh
        ref={padBaseRef}
        args={[geometries.gridPad, materials.padBase, gridPads.length]}
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        ref={playerFrameRef}
        args={[geometries.gridPadFrame, materials.playerPadFrame, gridPads.length]}
        frustumCulled={false}
        renderOrder={2}
        dispose={null}
      />
      <instancedMesh
        ref={playerActiveFrameRef}
        args={[geometries.gridPadFrame, materials.playerPadFrameActive, gridPads.length]}
        frustumCulled={false}
        renderOrder={2}
        dispose={null}
      />
      <instancedMesh
        ref={enemyFrameRef}
        args={[geometries.gridPadFrame, materials.enemyPadFrame, gridPads.length]}
        frustumCulled={false}
        renderOrder={2}
        dispose={null}
      />
      <instancedMesh
        ref={enemyTargetFrameRef}
        args={[geometries.gridPadFrame, materials.enemyPadFrameTarget, gridPads.length]}
        frustumCulled={false}
        renderOrder={2}
        dispose={null}
      />

      {/* 四角灵灯柱：石座 1 次 + 暖/冷灵灯各 1 次 + 阵营光柱各 1 次 */}
      <instancedMesh
        ref={pillarStoneRef}
        args={[geometries.pillarStone, materials.stone, PILLAR_CORNERS.length]}
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        ref={playerLampRef}
        args={[geometries.pillarLamp, materials.playerLamp, 2]}
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        ref={enemyLampRef}
        args={[geometries.pillarLamp, materials.enemyLamp, 2]}
        frustumCulled={false}
        dispose={null}
      />
      <mesh
        geometry={arenaExtras.playerBeam}
        material={materials.playerPillar}
        renderOrder={4}
        dispose={null}
      />
      <mesh
        geometry={arenaExtras.enemyBeam}
        material={materials.enemyPillar}
        renderOrder={4}
        dispose={null}
      />

      {/* 两侧阵营战旗：旗杆实例化 1 次，旗面按阵营各合并 1 次（Shader 飘动） */}
      <instancedMesh
        ref={bannerPoleRef}
        args={[geometries.bannerPole, materials.stone, BANNER_POSITIONS.length]}
        frustumCulled={false}
        dispose={null}
      />
      <mesh geometry={arenaExtras.playerCloth} material={materials.playerBanner} dispose={null} />
      <mesh geometry={arenaExtras.enemyCloth} material={materials.enemyBanner} dispose={null} />
    </group>
  );
}
