import { memo, useEffect, useState, type ReactElement } from 'react';
import type * as THREE from 'three';
import { disposeObject3D } from '../../assets/asset-registry';

export interface BattleSceneBackdropProps {
  /** 相对 public/assets 的场景 GLB 路径 */
  url: string;
  /** 场景 id（用于日志与测试定位） */
  sceneId: string;
}

/**
 * 背景场景只作远景：原版场景高宽比很大（如 chapter_chuangdifu 高约 0.51 倍足迹），
 * 直接铺到 46 单位会让 15m 高的地形/建筑穿过相机并遮挡 4×4 棋盘与武将。
 * 缩到 40 单位并下沉 5m、后移到 z=-28，确保最近边缘仍在竞技场后方且顶部低于相机。
 */
const BACKDROP_TARGET_SIZE = 40;
const BACKDROP_POSITION: readonly [number, number, number] = [0, -5, -28];

/**
 * Ch.81 按章节懒加载的 3D 战场场景层：
 * - 仅在真正进入战斗且存在章节场景时动态 import 资本加载器并加载单套场景；
 * - 与 `BattleArena` 战斗棋盘分层组合（场景提供地貌/建筑氛围，棋盘保证 4×4 站位可读）；
 * - 网络/资源失败静默回退原石台，不阻断战斗回放。
 */
export const BattleSceneBackdrop = memo(function BattleSceneBackdrop({
  url,
  sceneId,
}: BattleSceneBackdropProps): ReactElement | null {
  const [root, setRoot] = useState<THREE.Group | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRoot(null);
    void import('../capital/creature-glb-cache')
      .then(({ loadNormalizedCapitalGlb }) =>
        loadNormalizedCapitalGlb(url, {
          targetSize: BACKDROP_TARGET_SIZE,
          fitAxis: 'footprint',
          groundY: true,
          castShadow: false,
          receiveShadow: false,
          batchStatic: true,
        }),
      )
      .then((loaded) => {
        if (!loaded) return;
        if (cancelled) {
          disposeObject3D(loaded.root);
          return;
        }
        setRoot(loaded.root);
      })
      .catch(() => {
        // 场景资产缺失时静默回退单石台
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    if (!root) return undefined;
    return () => {
      disposeObject3D(root);
    };
  }, [root]);

  if (!root) return null;
  return (
    <group name={`battle-scene-${sceneId}`} position={BACKDROP_POSITION}>
      <primitive object={root} />
    </group>
  );
});
