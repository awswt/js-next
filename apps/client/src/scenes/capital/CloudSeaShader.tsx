import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Color, DoubleSide, ShaderMaterial, Vector3 } from 'three';
import { CLOUD_SEA_LAYERS, CLOUD_SEA_PLANE_SIZE } from './layout';
import { CLOUD_SEA_FRAGMENT, CLOUD_SEA_VERTEX } from './shaders';

/** 晨光来向（世界空间，右前上方），云脊朝它染金。 */
const CLOUD_SUN_DIR = new Vector3(0.52, 0.42, 0.56).normalize();

/**
 * 三层程序化云海：hash/value noise + 5 层 FBM + domain warping，随时间缓慢翻涌。
 * 纯 ShaderMaterial，无贴图、无远程资源；uTime 仅在 useFrame 里直接写入 uniform。
 */
export function CloudSea() {
  const materials = useMemo(
    () =>
      CLOUD_SEA_LAYERS.map(
        (layer) =>
          new ShaderMaterial({
            name: `CloudSeaLayer-${layer.y}`,
            vertexShader: CLOUD_SEA_VERTEX,
            fragmentShader: CLOUD_SEA_FRAGMENT,
            uniforms: {
              uTime: { value: 0 },
              uOpacity: { value: layer.opacity },
              uScale: { value: layer.scale },
              uSpeed: { value: layer.speed },
              uSeed: { value: layer.seed },
              uDeep: { value: new Color(layer.deep) },
              uMid: { value: new Color(layer.mid) },
              uLight: { value: new Color(layer.light) },
              uSun: { value: new Color(layer.sun) },
              uSunDir: { value: CLOUD_SUN_DIR.clone() },
            },
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            forceSinglePass: true,
            fog: false,
            toneMapped: true,
          }),
      ),
    [],
  );

  // StrictMode 下 effect 会「挂载→清理→再挂载」，延迟到宏任务再释放，避免误释放仍在渲染的材质
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const timer = window.setTimeout(() => {
        if (mountedRef.current) return;
        for (const material of materials) material.dispose();
      }, 0);
      void timer;
    };
  }, [materials]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    for (const material of materials) {
      const uniform = material.uniforms.uTime;
      if (uniform) uniform.value = t;
    }
  });

  return (
    <group name="cloud-sea">
      {CLOUD_SEA_LAYERS.map((layer, index) => {
        const material = materials[index];
        if (!material) return null;
        return (
          <mesh
            key={layer.y}
            name={`cloud-sea-layer-${index}`}
            position={[0, layer.y, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            material={material}
            renderOrder={4 + index}
            frustumCulled={false}
            dispose={null}
          >
            <planeGeometry args={[CLOUD_SEA_PLANE_SIZE, CLOUD_SEA_PLANE_SIZE, 1, 1]} />
          </mesh>
        );
      })}
    </group>
  );
}

export { CloudSea as CloudSeaShader };
