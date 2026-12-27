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
import { CAPITAL_LANDMARKS } from './CapitalLandmarksLayer';
import { BUILDING_LAYOUT, GROUND_Y } from './layout';

/**
 * 原版 APK 主城粒子与建筑特效底座接入层（CapitalOriginalFxLayer）：
 * - 飘落桃花瓣：hua_zhucheng.png -> petal_peach.webp（InstancedMesh 1 DrawCall，接入破晓暖粉调色与场景色调映射）
 * - 灵泉水花 3x3 序列帧：WaterSplash3x3.png -> water_splash_3x3.webp（风格化 Shader：亮度抠像 + 边缘羽化 + 仙侠天青调色）
 * - 建筑专属原版光环与灵气光柱：仅语义匹配的 ui_zhucheng_*.webp（主角府邸/灵气池/炼宝室）+ beam_pillar.webp（风格化 Shader：去除 2013 黑底/硬边/旧色偏，统一映射到暖玉仙金 HDR 辉光）；
 *   其余建筑使用同一 Shader 的程序化径向光环（uHasMap=0）与各自配色，不再错贴洞天/封神台/商铺等建筑插画
 */

/**
 * 原版建筑卡片贴图与主城建筑类型的语义映射（Wave A1 修复）：
 * - ui_zhucheng_zhujuefudi「主角府邸」→ MAIN_HALL
 * - ui_zhucheng_lingqichi「灵气池」→ SPIRIT_SPRING
 * - ui_zhucheng_lianbaoshi「炼宝室」→ FORGE
 * 原版 388x175 建筑插画内烙有书法题字，其余建筑（洞天/封神台/商铺/特产集市/天机阁）与兵营/聚贤馆/银库无对应关系，故不映射。
 */
export const BUILDING_FX_TEXTURES: Partial<Record<BuildingType, string>> = {
  MAIN_HALL: '/assets/vfx/capital/ui_zhucheng_zhujuefudi.webp',
  SPIRIT_SPRING: '/assets/vfx/capital/ui_zhucheng_lingqichi.webp',
  FORGE: '/assets/vfx/capital/ui_zhucheng_lianbaoshi.webp',
};

/** 建筑光环配色：有贴图建筑沿用原暖玉仙金/天青，无贴图建筑走差异化程序化光环 */
export const BUILDING_AURA_PALETTE: Record<BuildingType, { outerHex: string; hotHex: string }> = {
  MAIN_HALL: { outerHex: '#f59e0b', hotHex: '#fffbeb' },
  BARRACKS: { outerHex: '#e0532f', hotHex: '#ffe4c4' },
  BANK: { outerHex: '#eab308', hotHex: '#fef9c3' },
  SPIRIT_SPRING: { outerHex: '#5eead4', hotHex: '#ecfeff' },
  FORGE: { outerHex: '#f97316', hotHex: '#fff7ed' },
  RECRUIT_HALL: { outerHex: '#a78bfa', hotHex: '#f5f3ff' },
};

const PETAL_COUNT = 36;
const AMBIENT_MOTE_COUNT = 48;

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
    float texAlpha = max(tex.a * lumaAlpha, smoothstep(0.16, 0.64, luma)) * edgeMask * uOpacity;

    // 无原版贴图的建筑：程序化径向光环（外圈环带 + 中心柔光核），复用同一套配色与呼吸透明度
    float ring = (1.0 - smoothstep(0.72, 0.98, r)) * (0.5 + 0.5 * smoothstep(0.2, 0.86, r));
    float core = exp(-r * r * 3.4) * 0.5;
    float procAlpha = clamp((ring * 0.78 + core) * edgeMask * uOpacity, 0.0, 1.0);

    float alpha = mix(procAlpha, texAlpha, uHasMap);
    if (alpha < 0.012) discard;

    // 保留原版纹样明度骨架，重映射到破晓仙侠暖金/玉青双色阶，避免旧版高饱和杂色违和
    float softLuma = pow(clamp(luma, 0.0, 1.0), 0.88);
    vec3 graded = mix(uOuterColor, uHotColor, smoothstep(0.22, 0.85, softLuma));
    vec3 mappedRgb = graded * (0.45 + 0.85 * softLuma) * uHdrGain;
    vec3 procRgb = mix(uHotColor, uOuterColor, smoothstep(0.25, 0.95, r)) * uHdrGain;
    vec3 finalRgb = clamp(mix(procRgb, mappedRgb, uHasMap), vec3(0.0), vec3(4.5));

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
  const moteMeshRef = useRef<InstancedMesh | null>(null);
  const landmarkRingRef = useRef<InstancedMesh | null>(null);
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
  const moteGeo = useMemo(() => new PlaneGeometry(0.2, 0.2), []);
  const landmarkRingGeo = useMemo(() => new PlaneGeometry(4.4, 4.4), []);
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

  const { petalMat, moteMat, landmarkRingMat, splashMat, beamMat, auraMats, textures } = useMemo(() => {
    const loadedTex: Texture[] = [];
    const petalTex = loadOriginalTexture('/assets/vfx/capital/petal_peach.webp');
    if (petalTex) {
      // petal_peach.webp 为 4x4 花瓣图集，采样单瓣避免整张 16 宫格飘落
      petalTex.repeat.set(0.25, 0.25);
      petalTex.offset.set(0.25, 0.5);
      loadedTex.push(petalTex);
    }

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

    // 建筑原版专属光环：仅语义匹配的建筑加载原版纹样贴图，其余走无贴图程序化径向光环（uHasMap=0）
    const aMats = {} as Record<BuildingType, ShaderMaterial>;
    (Object.keys(BUILDING_AURA_PALETTE) as BuildingType[]).forEach((bt) => {
      const texPath = BUILDING_FX_TEXTURES[bt];
      const tex = texPath ? loadOriginalTexture(texPath) : null;
      if (tex) loadedTex.push(tex);
      const palette = BUILDING_AURA_PALETTE[bt];
      aMats[bt] = createCapitalFxMaterial({
        map: tex,
        outerHex: palette.outerHex,
        hotHex: palette.hotHex,
        opacity: 0.58,
        hdrGain: 1.4,
        radialFeather: true,
      });
    });

    // 全岛灵气浮尘与外环 10 座仙坊建筑共用柔和发光环（仅 +2 DrawCall）
    const mMat = createCapitalFxMaterial({
      map: null,
      outerHex: '#7dd3fc',
      hotHex: '#fffbeb',
      opacity: 0.48,
      hdrGain: 1.55,
      radialFeather: true,
    });
    const lrMat = createCapitalFxMaterial({
      map: null,
      outerHex: '#fbbf24',
      hotHex: '#fef9c3',
      opacity: 0.34,
      hdrGain: 1.25,
      radialFeather: true,
    });

    return { petalMat: pMat, moteMat: mMat, landmarkRingMat: lrMat, splashMat: sMat, beamMat: bMat, auraMats: aMats, textures: loadedTex };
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
        moteGeo.dispose();
        landmarkRingGeo.dispose();
        splashGeo.dispose();
        beamGeo.dispose();
        auraGeo.dispose();
        petalMat.dispose();
        moteMat.dispose();
        landmarkRingMat.dispose();
        splashMat.dispose();
        beamMat.dispose();
        Object.values(auraMats).forEach((m) => m.dispose());
        textures.forEach((t) => t.dispose());
      }, 0);
    };
  }, [petalGeo, moteGeo, landmarkRingGeo, splashGeo, beamGeo, auraGeo, petalMat, moteMat, landmarkRingMat, splashMat, beamMat, auraMats, textures]);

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

    // 1b. 全岛仙侠灵气浮尘与外环 10 座原版仙坊底座柔光（batch_07a capital0_fx 环境氛围收尾）
    const moteMesh = moteMeshRef.current;
    if (moteMesh) {
      for (let i = 0; i < AMBIENT_MOTE_COUNT; i += 1) {
        const angle = (i * 2.39996) % (Math.PI * 2);
        const radius = 2.4 + ((i * 5.71) % 13.8);
        const lift = ((t * (0.28 + (i % 4) * 0.08) + i * 1.1) % 7.2);
        dummy.position.set(
          Math.cos(angle + t * 0.04) * radius,
          groundY + 0.5 + lift,
          Math.sin(angle + t * 0.04) * radius,
        );
        dummy.lookAt(state.camera.position);
        const pulseScale = 0.55 + 0.45 * Math.sin(t * 2.2 + i * 0.8);
        dummy.scale.setScalar(pulseScale);
        dummy.updateMatrix();
        moteMesh.setMatrixAt(i, dummy.matrix);
      }
      moteMesh.instanceMatrix.needsUpdate = true;
    }
    const lrMesh = landmarkRingRef.current;
    if (lrMesh) {
      for (let i = 0; i < CAPITAL_LANDMARKS.length; i += 1) {
        const lm = CAPITAL_LANDMARKS[i]!;
        const s = (lm.platformRadius / 2.2) * (0.96 + 0.06 * Math.sin(t * 1.8 + i));
        dummy.position.set(lm.position[0], lm.position[1] + 0.04, lm.position[2]);
        dummy.rotation.set(-Math.PI / 2, 0, t * 0.15 + i);
        dummy.scale.set(s, s, 1);
        dummy.updateMatrix();
        lrMesh.setMatrixAt(i, dummy.matrix);
      }
      lrMesh.instanceMatrix.needsUpdate = true;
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

      {/* 全岛仙侠灵气微尘粒子（1 DrawCall） */}
      <instancedMesh
        ref={moteMeshRef}
        name="capital-ambient-motes"
        args={[moteGeo, moteMat, AMBIENT_MOTE_COUNT]}
        renderOrder={4}
        frustumCulled={false}
        dispose={null}
      />

      {/* 外环 10 座原版仙坊浮台灵气光环（1 DrawCall） */}
      <instancedMesh
        ref={landmarkRingRef}
        name="capital-landmark-rings"
        args={[landmarkRingGeo, landmarkRingMat, CAPITAL_LANDMARKS.length]}
        renderOrder={3}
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
