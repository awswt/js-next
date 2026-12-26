import { useEffect, useState, type ReactElement } from 'react';
import type * as THREE from 'three';
import { disposeObject3D } from '../../assets/asset-registry';

export interface BattleSceneBackdropProps {
  /** 相对 public/assets 的场景 GLB 路径 */
  url: string;
  /** 场景 id（用于日志与测试定位） */
  sceneId: string;
}

/**
 * Ch.81 按章节懒加载的 3D 战场场景层：
 * - 仅在真正进入战斗且存在章节场景时动态 import 资本加载器并加载单套场景；
 * - 与 `BattleArena` 战斗棋盘分层组合（场景提供地貌/建筑氛围，棋盘保证 4×4 站位可读）；
 * - 网络/资源失败静默回退原石台，不阻断战斗回放。
 */
export function BattleSceneBackdrop({ url, sceneId }: BattleSceneBackdropProps): ReactElement | null {
  const [root, setRoot] = useState<THREE.Group | null>(null);

  useEffect(() => {
    let cancelled = false;
    setRoot(null);
    void import('../capital/creature-glb-cache')
      .then(({ loadNormalizedCapitalGlb }) =>
        loadNormalizedCapitalGlb(url, {
          targetSize: 46,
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
    <group name={`battle-scene-${sceneId}`} position={[0, -0.72, 0]}>
      <primitive object={root} />
    </group>
  );
}
