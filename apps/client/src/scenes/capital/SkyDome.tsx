import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BackSide, Color, ShaderMaterial, Vector3 } from 'three';
import { SKY_DOME_RADIUS } from './layout';
import { SKY_FRAGMENT, SKY_VERTEX } from './shaders';

const SKY_SUN_DIR = new Vector3(0.46, 0.22, -0.86).normalize();

/**
 * 电影级破晓晨曦天幕：深邃仙穹靛青 → 晨雾烟蓝 → 炽烈暖金云霞地平线 + 旭日金轮（背光映衬主殿飞檐）。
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
          uZenith: { value: new Color('#152c52') },
          uMid: { value: new Color('#3f6fa6') },
          uHorizon: { value: new Color('#f2bd7c') },
          uGlow: { value: new Color('#ffd48c') },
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
