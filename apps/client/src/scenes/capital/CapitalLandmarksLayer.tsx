import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type ThreeEvent } from '@react-three/fiber';
import { CylinderGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { disposeObject3D, markSharedMaterial } from '../../assets/asset-registry';
import { useUiStore } from '../../stores/ui-store';
import { getSharedCapitalPbrMaterial, getSharedHitResources } from './capital-batch';
import { isDragGestureActive } from './CameraRig';
import { loadNormalizedCapitalGlb, type NormalizedCapitalGlb } from './creature-glb-cache';
import { GROUND_Y } from './layout';

export interface CapitalLandmarkSpec {
  readonly id: string;
  readonly label: string;
  readonly modelPath: string;
  /** 卫星仙坊浮台中心 [x, y, z]（位于主岛外环，避开全部 6 座核心地标与 9 席 WP12 槽位） */
  readonly position: readonly [number, number, number];
  /** 建筑归一化占地尺寸 */
  readonly targetSize: number;
  /** 浮台底座半径 */
  readonly platformRadius: number;
  /** 点击打开对应玩法入口 */
  readonly action: 'wp12' | 'recruit' | 'spirits' | 'equipment' | 'barracks';
}

/**
 * 原版 capital0 10 座经典景观建筑群（Wave R4-Art-3 压缩自 baked/glb/capital0，合计仅 0.76 MB）。
 * 环绕主岛布置在 10 座浮空仙坊台座上，让主城自 1 级起即呈现完整的仙侠主城群落。
 */
export const CAPITAL_LANDMARKS: readonly CapitalLandmarkSpec[] = [
  { id: 'zc_juhuntai', label: '聚魂台', modelPath: 'models/capital/landmarks/zc_juhuntai.glb', position: [-12.6, GROUND_Y + 0.35, -6.2], targetSize: 3.8, platformRadius: 2.3, action: 'recruit' },
  { id: 'zc_zhaohuanshoutai', label: '御兽台', modelPath: 'models/capital/landmarks/zc_zhaohuanshoutai.glb', position: [12.8, GROUND_Y + 0.35, -5.8], targetSize: 3.6, platformRadius: 2.2, action: 'spirits' },
  { id: 'zc_linqichi', label: '古灵气池', modelPath: 'models/capital/landmarks/zc_linqichi.glb', position: [-10.4, GROUND_Y - 0.1, -10.8], targetSize: 3.5, platformRadius: 2.2, action: 'wp12' },
  { id: 'zc_bingjiapu', label: '兵甲铺', modelPath: 'models/capital/landmarks/zc_bingjiapu.glb', position: [-13.6, GROUND_Y - 0.05, 0.2], targetSize: 3.2, platformRadius: 2.0, action: 'equipment' },
  { id: 'zc_tongqipu', label: '铜器铺', modelPath: 'models/capital/landmarks/zc_tongqipu.glb', position: [13.8, GROUND_Y - 0.05, 0.6], targetSize: 3.2, platformRadius: 2.0, action: 'equipment' },
  { id: 'zc_cangku', label: '镇库仓', modelPath: 'models/capital/landmarks/zc_cangku.glb', position: [10.6, GROUND_Y - 0.15, -10.6], targetSize: 3.0, platformRadius: 1.9, action: 'wp12' },
  { id: 'zc_yuefang', label: '霓裳乐坊', modelPath: 'models/capital/landmarks/zc_yuefang.glb', position: [11.8, GROUND_Y + 0.1, 7.2], targetSize: 3.8, platformRadius: 2.3, action: 'wp12' },
  { id: 'zc_yutang', label: '云津鱼塘', modelPath: 'models/capital/landmarks/zc_yutang.glb', position: [-11.8, GROUND_Y - 0.35, 7.6], targetSize: 3.6, platformRadius: 2.2, action: 'wp12' },
  { id: 'zc_haozhai01', label: '名士豪宅', modelPath: 'models/capital/landmarks/zc_haozhai01.glb', position: [6.4, GROUND_Y - 0.25, -12.8], targetSize: 3.1, platformRadius: 1.95, action: 'wp12' },
  { id: 'zc_mingju01', label: '青瓦民居', modelPath: 'models/capital/landmarks/zc_mingju01.glb', position: [-6.2, GROUND_Y - 0.25, -12.9], targetSize: 2.9, platformRadius: 1.85, action: 'barracks' },
];

function openLandmarkAction(action: CapitalLandmarkSpec['action']): void {
  const ui = useUiStore.getState();
  switch (action) {
    case 'recruit':
      ui.openModal({ type: 'recruit' });
      break;
    case 'spirits':
      ui.openModal({ type: 'growth', initialTab: 'fairy' });
      break;
    case 'equipment':
      ui.openModal({ type: 'equipment' });
      break;
    case 'barracks':
      ui.openModal({ type: 'building', buildingType: 'BARRACKS' });
      break;
    case 'wp12':
    default:
      ui.openModal({ type: 'wp12', initialTab: 'city' });
      break;
  }
}

function CapitalLandmarkNode({
  spec,
}: {
  spec: CapitalLandmarkSpec;
}) {
  const hitResources = useMemo(() => getSharedHitResources(), []);
  const [glbAsset, setGlbAsset] = useState<NormalizedCapitalGlb | null>(null);

  useEffect(() => {
    setGlbAsset(null);
    let cancelled = false;
    let mounted: NormalizedCapitalGlb | null = null;
    void loadNormalizedCapitalGlb(spec.modelPath, {
      targetSize: spec.targetSize,
      fitAxis: 'footprint',
      groundY: true,
      castShadow: false,
      receiveShadow: true,
    }).then((loaded) => {
      if (!loaded) return;
      if (cancelled) {
        disposeObject3D(loaded.root);
        return;
      }
      // 修正原版烘焙 GLB 省略 metallicFactor（glTF 默认 1.0）导致木构建筑发黑的问题，
      // 并用贴图自身微弱自发光提亮背光暗面，保留原有木石彩绘纹理；跳过全局共享 PBR 材质避免污染全主城。
      const sharedPbr = getSharedCapitalPbrMaterial();
      loaded.root.traverse((obj) => {
        if (!(obj instanceof Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat === sharedPbr) continue;
          if (mat instanceof MeshStandardMaterial) {
            mat.metalness = Math.min(mat.metalness, 0.08);
            mat.roughness = Math.max(mat.roughness, 0.68);
            mat.envMapIntensity = 1.65;
            if (mat.map && !mat.emissiveMap) {
              mat.emissiveMap = mat.map;
              mat.emissive.set('#fff3dc');
              mat.emissiveIntensity = 0.28;
            }
            mat.needsUpdate = true;
          }
        }
      });
      mounted = loaded;
      setGlbAsset(loaded);
    });
    return () => {
      cancelled = true;
      if (mounted) {
        disposeObject3D(mounted.root);
        mounted = null;
      }
    };
  }, [spec.modelPath, spec.targetSize]);

  const rotationY = Math.atan2(-spec.position[0], -spec.position[2]);
  const r = spec.platformRadius;

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    if (event.delta > 8 || isDragGestureActive()) return;
    event.stopPropagation();
    openLandmarkAction(spec.action);
  };

  return (
    <group position={spec.position} name={`capital-landmark-${spec.id}`} onClick={handleClick}>
      <group rotation={[0, rotationY, 0]}>
        {glbAsset ? <primitive object={glbAsset.root} /> : null}
      </group>
      {/* 隐形点击柱 */}
      <mesh
        position={[0, 1.8, 0]}
        scale={[r * 0.9, 3.8, r * 0.9]}
        geometry={hitResources.cylinderGeo}
        material={hitResources.hitMat}
        dispose={null}
      />
    </group>
  );
}

const LANDMARK_PLATFORM_MATERIAL = new MeshStandardMaterial({ color: '#d8d2c3', roughness: 0.72, metalness: 0.05 });
const LANDMARK_CONE_MATERIAL = new MeshStandardMaterial({ color: '#4a5f70', roughness: 0.92, metalness: 0.04 });
markSharedMaterial(LANDMARK_PLATFORM_MATERIAL);
markSharedMaterial(LANDMARK_CONE_MATERIAL);

/** 原版主城外环 10 座经典景观建筑层（与既有 6 地标和 WP12 9 席零重叠）。 */
export function CapitalLandmarksLayer() {
  const hitResources = useMemo(() => getSharedHitResources(), []);
  const baseConeGeo = useMemo(() => new CylinderGeometry(1, 0.24, 1, 12), []);
  const platformRef = useRef<InstancedMesh | null>(null);
  const coneRef = useRef<InstancedMesh | null>(null);
  const aliveRef = useRef(true);

  useLayoutEffect(() => {
    const matrix = new Matrix4();
    const position = new Vector3();
    const quaternion = new Quaternion();
    const scale = new Vector3();
    const platform = platformRef.current;
    const cone = coneRef.current;
    if (platform && cone) {
      CAPITAL_LANDMARKS.forEach((spec, index) => {
        const r = spec.platformRadius;
        position.set(spec.position[0], spec.position[1] - 0.18, spec.position[2]);
        scale.set(r, 0.36, r);
        platform.setMatrixAt(index, matrix.compose(position, quaternion, scale));
        position.set(spec.position[0], spec.position[1] - 1.05, spec.position[2]);
        scale.set(r * 0.94, 1.5, r * 0.94);
        cone.setMatrixAt(index, matrix.compose(position, quaternion, scale));
      });
      platform.instanceMatrix.needsUpdate = true;
      cone.instanceMatrix.needsUpdate = true;
      platform.computeBoundingSphere();
      cone.computeBoundingSphere();
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (!aliveRef.current) baseConeGeo.dispose();
      }, 0);
    };
  }, [baseConeGeo]);

  return (
    <group name="capital-landmarks-layer">
      {/* 10 座卫星仙坊的白玉台面 + 倒锥青岩底座：两类几何各自 InstancedMesh 合批（2 次 DrawCall 取代 20 次） */}
      <instancedMesh
        ref={platformRef}
        name="landmark-platforms"
        args={[hitResources.cylinderGeo, LANDMARK_PLATFORM_MATERIAL, CAPITAL_LANDMARKS.length]}
        receiveShadow
        frustumCulled={false}
        dispose={null}
      />
      <instancedMesh
        ref={coneRef}
        name="landmark-cones"
        args={[baseConeGeo, LANDMARK_CONE_MATERIAL, CAPITAL_LANDMARKS.length]}
        frustumCulled={false}
        dispose={null}
      />
      {CAPITAL_LANDMARKS.map((spec) => (
        <CapitalLandmarkNode key={spec.id} spec={spec} />
      ))}
    </group>
  );
}

export default CapitalLandmarksLayer;
