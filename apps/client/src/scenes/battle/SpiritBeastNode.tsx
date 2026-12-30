import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BattleSide } from '@js/shared';
import type { QualityLevel } from '../../stores/ui-store';
import {
  loadNormalizedCapitalGlb,
} from '../capital/creature-glb-cache';
import {
  disposeBeastRuntimeResources,
  stabilizeBeastMaterials,
} from '../capital/beast-roster';
import type { PlaybackClockState } from './BattleUnitNode';
import {
  SPIRIT_BEAST_FALLBACK_URL,
  spiritBeastModelUrl,
  spiritCastWorldPosition,
  spiritMountWorldPosition,
} from './spirit-beast-assets';

export interface SpiritBeastNodeProps {
  side: BattleSide;
  beastId?: number;
  modelName?: string | null;
  quality?: QualityLevel;
  playbackSpeed?: number;
  clockRef: MutableRefObject<PlaybackClockState>;
}

interface LoadedSpiritModel {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  alignPos: THREE.Vector3;
  alignQuat: THREE.Quaternion;
}

const SPLINE_YAW_AXIS = new THREE.Vector3(0, 1, 0);
const SPLINE_PITCH_AXIS = new THREE.Vector3(0, 0, 1);
const SPLINE_YAW_QUAT = new THREE.Quaternion();
const SPLINE_PITCH_QUAT = new THREE.Quaternion();
const TEMP_WORLD_POS = new THREE.Vector3();
const MIN_DRAGON_WORLD_Y = 1.35;

interface SplineBonePose {
  bone: THREE.Object3D;
  baseQuat: THREE.Quaternion;
}

/**
 * 战斗回放灵兽 3D 节点（纯只读可视化）：
 * - 灵兽常驻己方阵后挂点待机；当导演推进到本方 spiritActions 帧时，播放攻击动作 + 蓄势脉冲；
 * - 模型懒加载自原版 batch_04 压缩 GLB，失败时回退既有原版白虎，再失败则静默隐藏（不阻断战斗回放）。
 */
export const SpiritBeastNode = memo(function SpiritBeastNode({
  side,
  beastId,
  modelName,
  quality = 'balanced',
  playbackSpeed = 1,
  clockRef,
}: SpiritBeastNodeProps) {
  const [loaded, setLoaded] = useState<LoadedSpiritModel | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const idleActionRef = useRef<THREE.AnimationAction | null>(null);
  const pulseRef = useRef(0);
  const castBlendRef = useRef(0);
  const lastTokenRef = useRef(-1);
  const groupRef = useRef<THREE.Group>(null);
  const splineBonesRef = useRef<SplineBonePose[]>([]);
  const glowMaterialsRef = useRef<THREE.MeshStandardMaterial[]>([]);

  const primaryUrl = useMemo(
    () => spiritBeastModelUrl(beastId, modelName, quality),
    [beastId, modelName, quality],
  );

  useEffect(() => {
    let cancelled = false;
    let instanceRoot: THREE.Object3D | null = null;
    let instanceMixer: THREE.AnimationMixer | null = null;
    let ownedMaterials: readonly THREE.Material[] = [];
    const glowMaterials: THREE.MeshStandardMaterial[] = [];
    setLoaded(null);

    const load = async (url: string): Promise<LoadedSpiritModel | null> => {
      const first = await loadNormalizedCapitalGlb(url, {
        targetSize: 4.6,
        fitAxis: 'max',
        groundY: false,
        castShadow: false,
        receiveShadow: false,
        batchStatic: false,
        activeAnimationPattern: /stand|idle|attack/i,
      });
      if (first) {
        return {
          root: first.root,
          animations: first.animations,
          alignPos: new THREE.Vector3(),
          alignQuat: new THREE.Quaternion(),
        };
      }
      if (url === SPIRIT_BEAST_FALLBACK_URL) return null;
      const fallback = await loadNormalizedCapitalGlb(SPIRIT_BEAST_FALLBACK_URL, {
        targetSize: 2.5,
        fitAxis: 'footprint',
        groundY: true,
        castShadow: false,
        receiveShadow: false,
        batchStatic: false,
        activeAnimationPattern: /stand|idle|attack/i,
      });
      return fallback
        ? {
            root: fallback.root,
            animations: fallback.animations,
            alignPos: new THREE.Vector3(),
            alignQuat: new THREE.Quaternion(),
          }
        : null;
    };

    void load(primaryUrl).then((model) => {
      if (cancelled || !model) return;
      ownedMaterials = stabilizeBeastMaterials(model.root);
      instanceRoot = model.root;
      const mixer = new THREE.AnimationMixer(model.root);
      instanceMixer = mixer;
      mixerRef.current = mixer;
      const idleClip =
        model.animations.find((clip) => /stand|idle/i.test(clip.name)) ?? model.animations[0];
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.loop = THREE.LoopRepeat;
        action.play();
        idleActionRef.current = action;
        // 先采样 stand 第 0 帧再测量脊柱方向，避免未更新姿态导致对齐偏差。
        mixer.update(0);
      }
      // 原版真龙（zhao_*long）是 31 节沿局部 +X 延伸的 Spline 骨链，且导出 GLB 静息脊柱斜倾 35° 左右；
      // 这里基于 Spline_1（龙头）与 Spline_31（龙尾）构造右手正交基纯旋转，将龙头统一对齐到 +X、龙背朝 +Y 并居中，
      // 彻底解决斜插地下被棋盘深度裁切的问题。
      const splineBones: SplineBonePose[] = [];
      model.root.traverse((obj) => {
        if (/^Spline_\d+$/.test(obj.name)) {
          splineBones.push({ bone: obj, baseQuat: obj.quaternion.clone() });
        }
      });
      splineBones.sort((a, b) => {
        return Number(a.bone.name.slice(7)) - Number(b.bone.name.slice(7));
      });
      splineBonesRef.current = splineBones;
      model.root.updateWorldMatrix(true, true);
      if (splineBones.length >= 2) {
        const headBone = splineBones[0]!.bone;
        const tailBone = splineBones[splineBones.length - 1]!.bone;
        const headPos = new THREE.Vector3();
        const tailPos = new THREE.Vector3();
        headBone.getWorldPosition(headPos);
        tailBone.getWorldPosition(tailPos);
        const spineForward = headPos.clone().sub(tailPos);
        if (spineForward.lengthSq() > 1e-6) {
          spineForward.normalize();
          const upRaw = new THREE.Vector3().setFromMatrixColumn(headBone.matrixWorld, 1);
          if (upRaw.lengthSq() < 1e-6 || Math.abs(upRaw.normalize().dot(spineForward)) > 0.95) {
            upRaw.set(0, 1, 0);
          }
          const spineUp = upRaw
            .sub(spineForward.clone().multiplyScalar(upRaw.dot(spineForward)))
            .normalize();
          if (spineUp.y < 0) spineUp.negate();
          const spineRight = new THREE.Vector3().crossVectors(spineUp, spineForward).normalize();
          const srcBasis = new THREE.Matrix4().makeBasis(spineRight, spineUp, spineForward);
          // 目标右手基：龙头朝 +X，龙背朝 +Y，右翼朝 -Z（外层 ENEMY 旋转 Y=PI 即可朝 -X）。
          const dstBasis = new THREE.Matrix4().makeBasis(
            new THREE.Vector3(0, 0, -1),
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(1, 0, 0),
          );
          const alignMatrix = dstBasis.multiply(srcBasis.invert());
          model.alignQuat.setFromRotationMatrix(alignMatrix);
          const center = headPos.add(tailPos).multiplyScalar(0.5);
          model.alignPos.copy(center).applyQuaternion(model.alignQuat).negate();
        }
      }
      // 保留原画黑金鳞片细节，只加轻微暖金边缘泛光（避免过曝烧成奶油白）；
      // 10 条真龙贴图均含 7.6%~10.9% 的 alpha==0 龙须/鬃毛空白区，启用 alphaTest 走不透明队列裁掉白边。
      model.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const source = mesh.material;
        if (!source) return;
        const list = Array.isArray(source) ? source : [source];
        const clones = list.map((mat) => {
          const std = mat as THREE.MeshStandardMaterial;
          if (!std.isMeshStandardMaterial) return mat;
          const clone = std.clone();
          clone.emissive = new THREE.Color(0xffb84d);
          clone.emissiveIntensity = 0.08;
          if (splineBones.length >= 2) {
            clone.alphaTest = Math.max(clone.alphaTest, 0.45);
            clone.transparent = false;
            clone.depthWrite = true;
            clone.side = THREE.DoubleSide;
          }
          clone.needsUpdate = true;
          glowMaterials.push(clone);
          return clone;
        });
        const nextMaterial = Array.isArray(source) ? clones : clones[0];
        if (nextMaterial) mesh.material = nextMaterial;
      });
      glowMaterialsRef.current = glowMaterials;
      ownedMaterials = [...ownedMaterials, ...glowMaterials];
      // 若模型加载完成时正处于本方灵兽施法帧，立刻补上脉冲与前冲，避免首帧错拍。
      const active = clockRef.current.activeSpiritAction;
      if (active && active.side === side && clockRef.current.triggerToken !== lastTokenRef.current) {
        lastTokenRef.current = clockRef.current.triggerToken;
        pulseRef.current = 1;
        castBlendRef.current = 0.65;
      }
      setLoaded(model);
    });

    return () => {
      cancelled = true;
      idleActionRef.current = null;
      mixerRef.current = null;
      splineBonesRef.current = [];
      glowMaterialsRef.current = [];
      disposeBeastRuntimeResources({
        root: instanceRoot,
        mixer: instanceMixer,
        ownedMaterials,
      });
    };
  }, [primaryUrl]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const speed = Math.max(0.5, Math.min(3, playbackSpeed));
    const clock = clockRef.current;
    mixerRef.current?.update(dt * speed);

    const active = clock.activeSpiritAction;
    const isCastingNow = Boolean(active && active.side === side);
    if (isCastingNow && clock.triggerToken !== lastTokenRef.current) {
      lastTokenRef.current = clock.triggerToken;
      pulseRef.current = 1;
    }
    pulseRef.current = Math.max(0, pulseRef.current - dt * 1.6);
    const targetBlend = isCastingNow ? 1 : 0;
    castBlendRef.current += (targetBlend - castBlendRef.current) * Math.min(1, dt * (targetBlend > 0 ? 7.5 : 4.2));
    const glowMaterials = glowMaterialsRef.current;
    if (glowMaterials.length > 0) {
      const glow = 0.08 + castBlendRef.current * 0.24 + pulseRef.current * 0.22;
      for (let i = 0; i < glowMaterials.length; i += 1) {
        const mat = glowMaterials[i];
        if (mat) mat.emissiveIntensity = glow;
      }
    }

    const splines = splineBonesRef.current;
    const elapsed = state.clock.elapsedTime;
    // 以水平左右 S 形蛇行（localY）为主、柔和竖直起伏（localZ）为辅；
    // 单节小幅偏转（yaw 0.085~0.13 rad / pitch 0.03~0.048 rad），避免 30 节串联累乘翻跟头扎穿棋盘。
    if (idleActionRef.current && splines.length > 1) {
      const last = splines.length - 1;
      const dir = side === 'PLAYER' ? 1 : -1;
      const yawAmp = 0.085 + castBlendRef.current * 0.045;
      const pitchAmp = 0.03 + castBlendRef.current * 0.018;
      for (let i = 1; i < splines.length; i += 1) {
        const entry = splines[i];
        if (!entry) continue;
        const u = (i - 1) / last;
        const phase = Math.PI * 2.4 * u - elapsed * 2.4 + dir * 0.8;
        SPLINE_YAW_QUAT.setFromAxisAngle(SPLINE_YAW_AXIS, yawAmp * Math.sin(phase));
        SPLINE_PITCH_QUAT.setFromAxisAngle(SPLINE_PITCH_AXIS, pitchAmp * Math.cos(phase));
        entry.bone.quaternion.copy(entry.baseQuat).multiply(SPLINE_YAW_QUAT).multiply(SPLINE_PITCH_QUAT);
      }
    }

    const group = groupRef.current;
    if (group) {
      const [mx, my, mz] = spiritMountWorldPosition(side);
      const [cx, cy, cz] = spiritCastWorldPosition(side);
      // 悬停空中安全区：待机高悬己方后上方（y=2.65），施法腾空至阵前中线上空（y=2.55, z=+0.7），
      // 既避开顶部「灵兽降临」横幅，也不遮挡前排关羽/美猴王或陷入棋盘地板。
      const idleX = side === 'PLAYER' ? mx + 0.85 : mx - 0.85;
      const idleY = my + 2.65;
      const idleZ = mz + 0.2;
      const castX = side === 'PLAYER' ? cx * 0.42 : cx * 0.42;
      const castY = cy + 2.55;
      const castZ = cz + 1.25;
      const blend = castBlendRef.current;
      const t = state.clock.elapsedTime;
      const breathe = Math.sin(t * 1.55 + (side === 'PLAYER' ? 0 : 1.7)) * 0.1;
      const px = idleX + (castX - idleX) * blend;
      const py = idleY + (castY - idleY) * blend + breathe;
      const pz = idleZ + (castZ - idleZ) * blend;
      group.position.set(px, py, pz);
      group.rotation.y = side === 'PLAYER' ? -0.14 * (1 - blend) : Math.PI + 0.14 * (1 - blend);
      const pulse = pulseRef.current;
      const scale = 0.92 + blend * 0.3 + pulse * 0.12 + Math.sin(t * 2.1) * 0.012;
      group.scale.setScalar(scale);

      // 安全防穿地钳制：仅采样头/中/尾 3 个关键骨世界高度，杜绝任何异常帧沉入地板以下。
      if (splines.length >= 2) {
        group.updateWorldMatrix(true, true);
        const probeIndexes = [0, splines.length >> 1, splines.length - 1];
        let minY = Infinity;
        for (let k = 0; k < probeIndexes.length; k += 1) {
          const idx = probeIndexes[k]!;
          const bone = splines[idx]?.bone;
          if (!bone) continue;
          bone.getWorldPosition(TEMP_WORLD_POS);
          if (TEMP_WORLD_POS.y < minY) minY = TEMP_WORLD_POS.y;
        }
        if (Number.isFinite(minY) && minY < MIN_DRAGON_WORLD_Y) {
          group.position.y += MIN_DRAGON_WORLD_Y - minY;
        }
      }
    }
  });

  if (!loaded) return null;
  return (
    <group ref={groupRef} name={`spirit-beast-${side}`} userData={{ side, beastId, modelName }}>
      <group position={loaded.alignPos} quaternion={loaded.alignQuat}>
        <primitive object={loaded.root} />
      </group>
    </group>
  );
});
