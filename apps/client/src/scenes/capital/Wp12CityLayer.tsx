import { useEffect, useMemo, useState } from 'react';
import { type ThreeEvent } from '@react-three/fiber';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useWp12CityStore } from '../../stores/wp12-city-store';
import { disposeObject3D } from '../../assets/asset-registry';
import { getSharedHitResources } from './capital-batch';
import { isDragGestureActive } from './CameraRig';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { loadNormalizedCapitalGlb, type NormalizedCapitalGlb } from './creature-glb-cache';
import { GROUND_Y } from './layout';
import {
  resolveWp12CapitalBuildings,
  type Wp12CapitalBuildingView,
} from './wp12-projection';

const FALLBACK_HEIGHT = 2.4;

/**
 * 单座 WP12 已建造建筑的 3D 节点：优先加载原版 capital0 GLB，缺失时退化为石台占位。
 * 点击与铭牌都打开「主城经营」2D 面板，保证建造/升级/生产只存在一套权威状态。
 */
function Wp12BuildingNode({ view }: { view: Wp12CapitalBuildingView }) {
  const { placed, slot, rotationY, modelPath, targetSize } = view;
  const hitResources = useMemo(() => getSharedHitResources(), []);
  const [glbAsset, setGlbAsset] = useState<NormalizedCapitalGlb | null>(null);

  useEffect(() => {
    setGlbAsset(null);
    if (!modelPath) return undefined;
    let cancelled = false;
    let mountedAsset: NormalizedCapitalGlb | null = null;
    void loadNormalizedCapitalGlb(modelPath, {
      targetSize,
      fitAxis: 'footprint',
      groundY: true,
      castShadow: true,
      receiveShadow: true,
    }).then((loaded) => {
      if (!loaded) return;
      if (cancelled) {
        disposeObject3D(loaded.root);
        return;
      }
      mountedAsset = loaded;
      setGlbAsset(loaded);
    });
    return () => {
      cancelled = true;
      if (mountedAsset) {
        disposeObject3D(mountedAsset.root);
        mountedAsset = null;
      }
    };
  }, [modelPath, targetSize]);

  const height = glbAsset ? Math.max(FALLBACK_HEIGHT, glbAsset.height) : FALLBACK_HEIGHT;
  const bubbleId = `wp12:${placed.id}`;

  useEffect(() => {
    registerBubbleAnchor(bubbleId, [slot[0], GROUND_Y + height + 0.4, slot[1]]);
    return () => unregisterBubbleAnchor(bubbleId);
  }, [bubbleId, slot, height]);

  const handleClick = (event: ThreeEvent<MouseEvent>): void => {
    if (event.delta > 8 || isDragGestureActive()) return;
    event.stopPropagation();
    useUiStore.getState().openModal({ type: 'wp12', initialTab: 'city' });
  };

  const hitHeight = Math.max(3.6, height + 0.8);
  const hitRadius = Math.max(1.5, targetSize * 0.5);

  return (
    <group
      position={[slot[0], GROUND_Y, slot[1]]}
      onClick={handleClick}
      name={`wp12-building-${placed.id}`}
    >
      {glbAsset ? (
        <group rotation={[0, rotationY, 0]}>
          <primitive object={glbAsset.root} />
        </group>
      ) : (
        <group rotation={[0, rotationY, 0]}>
          <mesh position={[0, 0.18, 0]} scale={[1.5, 0.36, 1.5]} geometry={hitResources.cylinderGeo} castShadow receiveShadow dispose={null}>
            <meshStandardMaterial color="#8d7c5f" roughness={0.82} metalness={0.08} />
          </mesh>
          <mesh position={[0, 0.5, 0]} scale={[0.62, 0.32, 0.62]} geometry={hitResources.cylinderGeo} castShadow receiveShadow dispose={null}>
            <meshStandardMaterial color="#c9b07a" roughness={0.6} metalness={0.2} />
          </mesh>
        </group>
      )}

      {/* 大热区隐形点击柱：material.visible=false 零 DrawCall，手机端也容易点到 */}
      <mesh
        position={[0, hitHeight * 0.5, 0]}
        scale={[hitRadius, hitHeight, hitRadius]}
        geometry={hitResources.cylinderGeo}
        material={hitResources.hitMat}
        dispose={null}
      />
    </group>
  );
}

/**
 * WP12 主城 3D 投影层：直接消费权威 /wp12/city 状态（与 2D 面板共用 wp12-city-store）。
 * 登录后首次进入主城自动拉取一次；2D 面板建造/升级/收获后刷新同一 store，3D 即刻同步。
 */
export function Wp12CityLayer() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const hasSnapshot = usePlayerStore((state) => state.snapshot !== null);
  const city = useWp12CityStore((state) => state.city);

  useEffect(() => {
    if (!isAuthenticated || !hasSnapshot) return;
    void useWp12CityStore.getState().fetchCity();
  }, [isAuthenticated, hasSnapshot]);

  const views = useMemo(() => resolveWp12CapitalBuildings(city), [city]);
  if (views.length === 0) return null;

  return (
    <group name="wp12-city-layer">
      {views.map((view) => (
        <Wp12BuildingNode key={view.placed.id} view={view} />
      ))}
    </group>
  );
}
