import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  DoubleSide,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import type { BuildingState, BuildingType } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import { BUILDING_LAYOUT, GROUND_Y } from './layout';

/**
 * 原版 APK 主城粒子与建筑特效底座接入层（CapitalOriginalFxLayer）：
 * - 飘落桃花瓣：raw_assets/original_motion_fx/textures/zhucheng_huaban/hua_zhucheng.png -> petal_peach.webp（InstancedMesh 1 DrawCall）
 * - 灵泉水花 3x3 序列帧：WaterSplash3x3.png -> water_splash_3x3.webp
 * - 建筑专属原版光环与灵气光柱：ui_buildingeffect/ui_zhucheng_*.png + championRing_beam_diff.png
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

function loadOriginalTexture(url: string, onLoad?: (tex: Texture) => void): Texture | null {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null;
  const loader = new TextureLoader();
  const tex = loader.load(url, (loaded) => {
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

    const splashTex = loadOriginalTexture('/assets/vfx/capital/water_splash_3x3.webp', (t) => {
      t.repeat.set(1 / 3, 1 / 3);
    });
    if (splashTex) {
      splashTex.repeat.set(1 / 3, 1 / 3);
      loadedTex.push(splashTex);
    }

    const beamTex = loadOriginalTexture('/assets/vfx/capital/beam_pillar.webp');
    if (beamTex) loadedTex.push(beamTex);

    const pMat = new MeshBasicMaterial({
      map: petalTex,
      color: '#ffdbe6',
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const sMat = new MeshBasicMaterial({
      map: splashTex,
      color: '#bfefff',
      transparent: true,
      opacity: 0.62,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const bMat = new MeshBasicMaterial({
      map: beamTex,
      color: '#ffe299',
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const aMats = {} as Record<BuildingType, MeshBasicMaterial>;
    (Object.keys(BUILDING_FX_TEXTURES) as BuildingType[]).forEach((bt) => {
      const tex = loadOriginalTexture(BUILDING_FX_TEXTURES[bt]);
      if (tex) loadedTex.push(tex);
      aMats[bt] = new MeshBasicMaterial({
        map: tex,
        color: '#fff4d4',
        transparent: true,
        opacity: 0.68,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: false,
      });
    });

    return { petalMat: pMat, splashMat: sMat, beamMat: bMat, auraMats: aMats, textures: loadedTex };
  }, []);

  useEffect(() => {
    return () => {
      petalGeo.dispose();
      splashGeo.dispose();
      beamGeo.dispose();
      auraGeo.dispose();
      petalMat.dispose();
      splashMat.dispose();
      beamMat.dispose();
      Object.values(auraMats).forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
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

    // 2. 灵泉 3x3 原版水花序列帧（10 fps 循环）
    const splashTex = splashMat.map;
    if (splashTex) {
      const frame = Math.floor(t * 10) % 9;
      const col = frame % 3;
      const row = 2 - Math.floor(frame / 3);
      splashTex.offset.set(col / 3, row / 3);
    }
    if (splashMeshRef.current) {
      splashMeshRef.current.lookAt(state.camera.position.x, groundY + 0.95, state.camera.position.z);
    }

    // 3. 选中/主殿建筑光柱与原版建筑光效呼吸脉动
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
    if (beamMeshRef.current) {
      beamMeshRef.current.lookAt(state.camera.position.x, groundY + 3.2, state.camera.position.z);
      beamMat.opacity = selectedBuildingType ? 0.34 + pulse * 0.24 : 0.12 + pulse * 0.08;
    }
    if (auraMeshRef.current) {
      auraMeshRef.current.rotation.z = Math.sin(t * 0.9) * 0.06;
      const mat = auraMats[activeBuilding];
      if (mat) {
        mat.opacity = selectedBuildingType ? 0.55 + pulse * 0.3 : 0.22 + pulse * 0.1;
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
