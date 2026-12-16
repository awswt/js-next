import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, Color, ShaderMaterial, Vector3 } from 'three';
import { SKY_DOME_RADIUS } from './layout';
import { SKY_FRAGMENT, SKY_VERTEX } from './shaders';

const SKY_SUN_DIR = new Vector3(0.55, 0.14, 0.5).normalize();

/**
 * 渐变天幕：墨青穹顶 → 雾蓝中段 → 暖金地平线辉光 + 程序化闪烁星点（单 mesh、无贴图）。
 */
export function SkyDome() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: 'CapitalSkyDome',
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uZenith: { value: new Color('#04131b') },
          uMid: { value: new Color('#0c2f3d') },
          uHorizon: { value: new Color('#235860') },
          uGlow: { value: new Color('#ffc27a') },
          uSunDir: { value: SKY_SUN_DIR.clone() },
        },
        side: BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: true,
      }),
    [],
  );

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const timer = window.setTimeout(() => {
        if (mountedRef.current) return;
        material.dispose();
      }, 0);
      void timer;
    };
  }, [material]);

  useFrame((state) => {
    const uniform = material.uniforms.uTime;
    if (uniform) uniform.value = state.clock.elapsedTime;
  });

  return (
    <mesh name="sky-dome" material={material} renderOrder={-100} frustumCulled={false} dispose={null}>
      <sphereGeometry args={[SKY_DOME_RADIUS, 32, 16]} />
    </mesh>
  );
}
