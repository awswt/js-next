import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
} from 'three';
import type { BuildingState, BuildingType } from '@js/shared';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { useUiStore } from '../../stores/ui-store';
import { BUILDING_LAYOUT, GROUND_Y } from './layout';

/**
 * 原版 APK 主城粒子与建筑特效底座接入层（CapitalOriginalFxLayer）：
 * - 飘落桃花瓣：hua_zhucheng.png -> petal_peach.webp（InstancedMesh 1 DrawCall，接入破晓暖粉调色与场景色调映射）
 * - 灵泉水花 3x3 序列帧：WaterSplash3x3.png -> water_splash_3x3.webp（风格化 Shader：亮度抠像 + 边缘羽化 + 仙侠天青调色）
 * - 建筑专属原版光环与灵气光柱：ui_zhucheng_*.webp + beam_pillar.webp（风格化 Shader：去除 2013 黑底/硬边/旧色偏，统一映射到暖玉仙金 HDR 辉光）
 */

const BUILDING_FX_TEXTURES: Record<BuildingType, string> = {
  MAIN_HALL: '/assets/vfx/capital/ui_zhucheng_zhujuefudi.webp',
  BARRACKS: '/assets/vfx/capital/ui_zhucheng_dongtian.webp',
  BANK: '/assets/vfx/capital/ui_zhucheng_shangpu.webp',
  SPIRIT_SPRING: '/assets/vfx/capital/ui_zhucheng_lingqichi.webp',
  FORGE: '/assets/vfx/capital/ui_zhucheng_lianbaoshi.webp',
  RECRUIT_HALL: '/assets/vfx/capital/ui_zhucheng_fengshentai.webp',
};

const PETAL_COUNT = 36;

interface PetalSeed {
  x: number;
  y: number;
  z: number;
  speedY: number;
  driftX: number;
  driftZ: number;
  phase: number;
  scale: number;
  spin: number;
}

const CAPITAL_FX_VERT = /* glsl */ `
  uniform vec2 uUvRepeat;
  uniform vec2 uUvOffset;
  varying vec2 vUv;
  varying vec2 vLocalUv;
  void main() {
    vLocalUv = uv;
    vUv = uv * uUvRepeat + uUvOffset;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CAPITAL_FX_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uOpacity;
  uniform float uHdrGain;
  uniform float uRadialFeather;
  uniform vec3 uOuterColor;
  uniform vec3 uHotColor;

  varying vec2 vUv;
  varying vec2 vLocalUv;

  void main() {
    vec2 centered = vLocalUv - vec2(0.5);
    float r = length(centered) * 2.0;
    float edgeMask = uRadialFeather > 0.5
      ? smoothstep(1.0, 0.66, r)
      : smoothstep(0.0, 0.14, vLocalUv.y) * smoothstep(1.0, 0.72, vLocalUv.y)
        * smoothstep(0.0, 0.18, vLocalUv.x) * smoothstep(1.0, 0.82, vLocalUv.x);
    if (edgeMask < 0.005) discard;

    vec4 tex = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(0.0);
    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    // 亮度抠像：清除 2013 原版贴图残留暗底与锯齿半透边
    float lumaAlpha = smoothstep(0.06, 0.32, luma);
    float alpha = max(tex.a * lumaAlpha, smoothstep(0.16, 0.64, luma)) * edgeMask * uOpacity;
    if (alpha < 0.012) discard;

    // 保留原版纹样明度骨架，重映射到破晓仙侠暖金/玉青双色阶，避免旧版高饱和杂色违和
    float softLuma = pow(clamp(luma, 0.0, 1.0), 0.88);
    vec3 graded = mix(uOuterColor, uHotColor, smoothstep(0.22, 0.85, softLuma));
    vec3 finalRgb = graded * (0.45 + 0.85 * softLuma) * uHdrGain;
    finalRgb = clamp(finalRgb, vec3(0.0), vec3(4.5));

    gl_FragColor = vec4(finalRgb, clamp(alpha, 0.0, 1.0));
  }
`;

function createCapitalFxMaterial(opts: {
  map: Texture | null;
  outerHex: string;
  hotHex: string;
  opacity: number;
  hdrGain: number;
  radialFeather: boolean;
  uvRepeat?: [number, number];
}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: CAPITAL_FX_VERT,
    fragmentShader: CAPITAL_FX_FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uMap: { value: opts.map },
      uHasMap: { value: opts.map ? 1.0 : 0.0 },
      uOpacity: { value: opts.opacity },
      uHdrGain: { value: opts.hdrGain },
      uRadialFeather: { value: opts.radialFeather ? 1.0 : 0.0 },
      uOuterColor: { value: new Color(opts.outerHex) },
      uHotColor: { value: new Color(opts.hotHex) },
      uUvRepeat: { value: new Vector2(opts.uvRepeat?.[0] ?? 1, opts.uvRepeat?.[1] ?? 1) },
      uUvOffset: { value: new Vector2(0, 0) },
    },
  });
}

function loadOriginalTexture(url: string, onLoad?: (tex: Texture) => void): Texture | null {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  const loader = new TextureLoader();
  const tex = loader.load(resolvePublicAssetUrl(url), (loaded) => {
    loaded.colorSpace = SRGBColorSpace;
    loaded.needsUpdate = true;
    onLoad?.(loaded);
  });
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

export interface CapitalOriginalFxLayerProps {
  buildings: readonly BuildingState[];
  groundY?: number;
}

export function CapitalOriginalFxLayer({
  buildings,
  groundY = GROUND_Y,
}: CapitalOriginalFxLayerProps) {
  const petalMeshRef = useRef<InstancedMesh | null>(null);
  const splashMeshRef = useRef<Mesh | null>(null);
  const beamMeshRef = useRef<Mesh | null>(null);
  const auraMeshRef = useRef<Mesh | null>(null);

  const selectedBuildingType = useUiStore((state) => {
    for (let i = state.modalStack.length - 1; i >= 0; i -= 1) {
      const entry = state.modalStack[i];
      if (entry?.type === 'building') return entry.buildingType;
    }
    return null;
  });

  const dummy = useMemo(() => new Object3D(), []);
  const petalGeo = useMemo(() => new PlaneGeometry(0.42, 0.42), []);
  const splashGeo = useMemo(() => new PlaneGeometry(2.6, 1.8), []);
  const beamGeo = useMemo(() => new PlaneGeometry(3.2, 6.4), []);
  const auraGeo = useMemo(() => new PlaneGeometry(5.6, 2.55), []);

  const petalSeeds = useMemo<PetalSeed[]>(() => {
    const out: PetalSeed[] = [];
    for (let i = 0; i < PETAL_COUNT; i += 1) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 3.2 + ((i * 7.31) % 13.5);
      out.push({
        x: Math.cos(a) * r,
        y: groundY + 1.2 + ((i * 1.93) % 8.5),
        z: Math.sin(a) * r * 0.85,
        speedY: 0.32 + (i % 5) * 0.08,
        driftX: 0.38 + (i % 4) * 0.11,
        driftZ: 0.18 + (i % 3) * 0.07,
        phase: i * 0.77,
        scale: 0.65 + (i % 5) * 0.16,
        spin: 0.9 + (i % 4) * 0.35,
      });
    }
    return out;
  }, [groundY]);

  const { petalMat, splashMat, beamMat, auraMats, textures } = useMemo(() => {
    const loadedTex: Texture[] = [];
    const petalTex = loadOriginalTexture('/assets/vfx/capital/petal_peach.webp');
    if (petalTex) loadedTex.push(petalTex);

    const splashTex = loadOriginalTexture('/assets/vfx/capital/water_splash_3x3.webp');
    if (splashTex) loadedTex.push(splashTex);

    const beamTex = loadOriginalTexture('/assets/vfx/capital/beam_pillar.webp');
    if (beamTex) loadedTex.push(beamTex);

    // 桃花瓣接入主城 ACESFilmic 场景光照色调与雾化，柔和暖粉不刺眼
    const pMat = new MeshBasicMaterial({
      map: petalTex,
      color: '#ffe5ee',
      transparent: true,
      alphaTest: 0.08,
      opacity: 0.84,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: true,
    });

    // 灵泉水花 3x3 序列帧：风格化天青玉光 Shader
    const sMat = createCapitalFxMaterial({
      map: splashTex,
      outerHex: '#7dd3fc',
      hotHex: '#e0f7ff',
      opacity: 0.56,
      hdrGain: 1.35,
      radialFeather: true,
      uvRepeat: [1 / 3, 1 / 3],
    });

    // 灵气光柱：柔和仙金竖向衰减 Shader
    const bMat = createCapitalFxMaterial({
      map: beamTex,
      outerHex: '#eab308',
      hotHex: '#fef3c7',
      opacity: 0.38,
      hdrGain: 1.45,
      radialFeather: false,
    });

    // 建筑原版专属光环：保留原版纹样骨架，重映射暖玉仙金色板并羽化边缘
    const aMats = {} as Record<BuildingType, ShaderMaterial>;
    (Object.keys(BUILDING_FX_TEXTURES) as BuildingType[]).forEach((bt) => {
      const tex = loadOriginalTexture(BUILDING_FX_TEXTURES[bt]);
      if (tex) loadedTex.push(tex);
      aMats[bt] = createCapitalFxMaterial({
        map: tex,
        outerHex: bt === 'SPIRIT_SPRING' ? '#5eead4' : '#f59e0b',
        hotHex: bt === 'SPIRIT_SPRING' ? '#ecfeff' : '#fffbeb',
        opacity: 0.58,
        hdrGain: 1.4,
        radialFeather: true,
      });
    });

    return { petalMat: pMat, splashMat: sMat, beamMat: bMat, auraMats: aMats, textures: loadedTex };
  }, []);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // 延迟释放，兼容 React 18 StrictMode 同步 cleanup + remount 复用 useMemo 资源的场景
      window.setTimeout(() => {
        if (mountedRef.current) return;
        petalGeo.dispose();
        splashGeo.dispose();
        beamGeo.dispose();
        auraGeo.dispose();
        petalMat.dispose();
        splashMat.dispose();
        beamMat.dispose();
        Object.values(auraMats).forEach((m) => m.dispose());
        textures.forEach((t) => t.dispose());
      }, 0);
    };
  }, [petalGeo, splashGeo, beamGeo, auraGeo, petalMat, splashMat, beamMat, auraMats, textures]);

  const springPos = BUILDING_LAYOUT.SPIRIT_SPRING;
  const activeBuilding: BuildingType =
    selectedBuildingType ??
    (buildings.find((b) => b.buildingType === 'MAIN_HALL')?.buildingType ?? 'MAIN_HALL');
  const activePos = BUILDING_LAYOUT[activeBuilding];

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    // 1. 飘落桃花瓣（InstancedMesh 1 DrawCall）
    const petalMesh = petalMeshRef.current;
    if (petalMesh) {
      for (let i = 0; i < PETAL_COUNT; i += 1) {
        const s = petalSeeds[i]!;
        const span = 9.0;
        const y = groundY + 0.4 + (((s.y - groundY - t * s.speedY) % span) + span) % span;
        const x = s.x + Math.sin(t * 0.55 + s.phase) * 1.45 + ((t * s.driftX) % 4.0) - 2.0;
        const z = s.z + Math.cos(t * 0.48 + s.phase) * 1.1;
        dummy.position.set(x, y, z);
        dummy.rotation.set(
          Math.sin(t * s.spin + s.phase) * 0.9,
          t * s.spin * 0.7 + s.phase,
          Math.cos(t * s.spin * 0.8 + s.phase) * 0.7,
        );
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();
        petalMesh.setMatrixAt(i, dummy.matrix);
      }
      petalMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. 灵泉 3x3 原版水花序列帧（10 fps 循环，Shader UV offset 驱动）
    const frame = Math.floor(t * 10) % 9;
    const col = frame % 3;
    const row = 2 - Math.floor(frame / 3);
    (splashMat.uniforms.uUvOffset!.value as Vector2).set(col / 3, row / 3);
    if (splashMeshRef.current) {
      splashMeshRef.current.lookAt(state.camera.position.x, groundY + 0.95, state.camera.position.z);
    }

    // 3. 选中/主殿建筑光柱与原版建筑光效呼吸脉动
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
    if (beamMeshRef.current) {
      beamMeshRef.current.lookAt(state.camera.position.x, groundY + 3.2, state.camera.position.z);
      beamMat.uniforms.uOpacity!.value = selectedBuildingType ? 0.34 + pulse * 0.22 : 0.14 + pulse * 0.08;
    }
    if (auraMeshRef.current) {
      auraMeshRef.current.rotation.z = Math.sin(t * 0.9) * 0.06;
      const mat = auraMats[activeBuilding];
      if (mat) {
        mat.uniforms.uOpacity!.value = selectedBuildingType ? 0.54 + pulse * 0.28 : 0.22 + pulse * 0.1;
      }
    }
  });

  return (
    <group name="capital-original-fx-layer">
      {/* 原版主城桃花瓣飘落粒子 */}
      <instancedMesh
        ref={petalMeshRef}
        name="capital-original-petals"
        args={[petalGeo, petalMat, PETAL_COUNT]}
        renderOrder={4}
        frustumCulled={false}
        dispose={null}
      />

      {/* 灵泉 3x3 原版水花序列帧 */}
      <mesh
        ref={splashMeshRef}
        name="capital-original-water-splash"
        position={[springPos[0], groundY + 0.85, springPos[1] + 1.1]}
        geometry={splashGeo}
        material={splashMat}
        renderOrder={4}
        dispose={null}
      />

      {/* 原版建筑底座光效 + 竖向灵气光柱 */}
      <group position={[activePos[0], groundY, activePos[1]]}>
        <mesh
          ref={auraMeshRef}
          name="capital-original-building-aura"
          position={[0, 0.12, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          geometry={auraGeo}
          material={auraMats[activeBuilding]}
          renderOrder={3}
          dispose={null}
        />
        <mesh
          ref={beamMeshRef}
          name="capital-original-building-beam"
          position={[0, 3.1, 0]}
          geometry={beamGeo}
          material={beamMat}
          renderOrder={4}
          dispose={null}
        />
      </group>
    </group>
  );
}

export default CapitalOriginalFxLayer;
