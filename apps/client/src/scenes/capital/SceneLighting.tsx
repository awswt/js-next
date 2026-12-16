import { useEffect, useRef } from 'react';
import { Environment, Lightformer } from '@react-three/drei';
import type { DirectionalLight } from 'three';
import { QUALITY_META, type QualityLevel } from '../../stores/ui-store';

export interface SceneLightingProps {
  quality: QualityLevel;
}

/** 阴影相机覆盖整座岛（半径 11.5 + 建筑高度余量） */
const SHADOW_EXTENT = 15;
const SHADOW_NEAR = 1;
const SHADOW_FAR = 60;

/**
 * 场景灯光 + 程序化 IBL：
 * - 暖色主定向光（右前上方，投影随画质切换 shadow-mapSize）
 * - 冷青半球天光 + 青绿轮廓背光
 * - 灵泉 / 铁匠铺两处少量暖色点光（不投影）
 * - drei Environment + Lightformer 程序化生成环境贴图，零远程 HDR 请求
 */
export function SceneLighting({ quality }: SceneLightingProps) {
  const sunRef = useRef<DirectionalLight>(null);
  const shadowSize = QUALITY_META[quality].shadowMapSize;

  useEffect(() => {
    const light = sunRef.current;
    if (!light) return;
    const shadow = light.shadow;
    shadow.mapSize.set(shadowSize, shadowSize);
    const cam = shadow.camera;
    cam.left = -SHADOW_EXTENT;
    cam.right = SHADOW_EXTENT;
    cam.top = SHADOW_EXTENT;
    cam.bottom = -SHADOW_EXTENT;
    cam.near = SHADOW_NEAR;
    cam.far = SHADOW_FAR;
    cam.updateProjectionMatrix();
    shadow.bias = -0.0005;
    shadow.normalBias = 0.04;
    // 画质切换：释放旧尺寸的阴影贴图，three 下一帧按新 mapSize 重建
    if (shadow.map) {
      shadow.map.dispose();
      shadow.map = null;
    }
  }, [shadowSize]);

  return (
    <>
      {/* 主光：右前上方暖色晨光 */}
      <directionalLight
        ref={sunRef}
        castShadow
        color="#ffe7c2"
        intensity={2.5}
        position={[13, 21, 12]}
      />

      {/* 半球天光：冷青天空 + 深青绿地面反射 */}
      <hemisphereLight color="#bfe9ff" groundColor="#244c42" intensity={1.0} />

      {/* 青绿轮廓背光：从岛后左侧勾出屋脊与岩壁边缘 */}
      <directionalLight color="#59e0d6" intensity={0.9} position={[-12, 9, -14]} />

      {/* 灵泉暖点光 / 铁匠铺炉火点光（不投影，控制数量 ≤ 2） */}
      <pointLight color="#ffb45e" intensity={6} distance={6.5} decay={2} position={[-3.4, 2.6, 5.0]} />
      <pointLight color="#ff9a4d" intensity={5} distance={6} decay={2} position={[5.4, 2.4, 4.6]} />

      {/* 程序化 IBL：不使用任何远程 HDR / CDN */}
      <Environment resolution={128} frames={1} background={false} environmentIntensity={0.6}>
        <group>
          <Lightformer form="rect" intensity={2.4} color="#fff0d6" position={[0, 9, -13]} scale={[16, 7, 1]} />
          <Lightformer form="circle" intensity={1.8} color="#ffc27a" position={[11, 3, 7]} scale={6} />
          <Lightformer
            form="rect"
            intensity={1.0}
            color="#7fe3ff"
            position={[-11, 4, -4]}
            scale={[10, 8, 1]}
            rotation={[0, Math.PI / 2, 0]}
          />
          <Lightformer
            form="rect"
            intensity={0.6}
            color="#2a9a8e"
            position={[0, -7, 0]}
            scale={[26, 26, 1]}
            rotation={[-Math.PI / 2, 0, 0]}
          />
        </group>
      </Environment>
    </>
  );
}

export default SceneLighting;
