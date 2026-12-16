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
      {/* 主光：右后上方破晓暖金朝阳，营造强烈逆光/侧逆光仙宫立体层次与长投影 */}
      <directionalLight
        ref={sunRef}
        castShadow
        color="#ffca7a"
        intensity={2.65}
        position={[17, 15, -14]}
      />

      {/* 前侧柔暖补光：柔和勾勒九根白玉柱盘龙纹理，绝不过曝白玉长阶 */}
      <directionalLight color="#f5dec0" intensity={0.62} position={[-10, 9, 16]} />

      {/* 半球天光：冷青晨穹 + 幽深松石谷底反射，拉出 UE5 电影级冷暖反差 */}
      <hemisphereLight color="#7db2e8" groundColor="#1a2738" intensity={0.78} />

      {/* 殿前幽蓝长明灯氛围冷点光（与金色晨雾形成电影级冷暖冲撞，不投影） */}
      <pointLight color="#38d8ff" intensity={11} distance={13} decay={1.8} position={[0, 2.2, 5.4]} />
      <pointLight color="#ffb05c" intensity={4.8} distance={9} decay={2.0} position={[0, 5.2, -3.2]} />

      {/* 电影级晨曦 IBL：暖金旭日 + 冷蓝天穹反射，让鎏金琉璃瓦与汉白玉泛起温润真光泽 */}
      <Environment resolution={128} frames={1} background={false} environmentIntensity={0.78}>
        <group>
          <Lightformer form="circle" intensity={3.8} color="#ffd896" position={[10, 6, -15]} scale={8} />
          <Lightformer form="rect" intensity={1.8} color="#fff0d4" position={[-8, 9, 10]} scale={[14, 6, 1]} />
          <Lightformer
            form="rect"
            intensity={1.5}
            color="#6ca6e8"
            position={[0, 14, 0]}
            scale={[24, 24, 1]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <Lightformer
            form="rect"
            intensity={0.7}
            color="#2b5578"
            position={[0, -8, 0]}
            scale={[28, 28, 1]}
            rotation={[-Math.PI / 2, 0, 0]}
          />
        </group>
      </Environment>
    </>
  );
}

export default SceneLighting;
