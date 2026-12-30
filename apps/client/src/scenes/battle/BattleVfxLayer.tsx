import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import {
  BatchedRenderer,
  ConstantColor,
  ConstantValue,
  IntervalValue,
  ParticleSystem,
  RenderMode,
  SphereEmitter,
  Vector4,
} from 'three.quarks';
import type { TurnActionFrame } from '@js/shared';
import { getHeroCatalogEntry, type HeroQualityKey } from '../../assets/hero-visuals';
import { drawFloatingCalloutCanvas } from './battle-textures';
import { ARENA_DECK_Y } from './battle-timeline';
import { spiritCastWorldPosition, spiritMountWorldPosition } from './spirit-beast-assets';
import type { PlaybackClockState } from './BattleUnitNode';
import { createVfxTextureAtlas } from './vfx/ProceduralVfxTextures';
import { OriginalParticlePulsePlayer } from './vfx/OriginalParticlePulsePlayer';
import {
  createArcRibbonGeometry,
  createBeamGeometry,
  createBeamHelixGeometry,
  createEnergyDomeGeometry,
  createLightningStrip,
  createPolarRingGeometry,
  createShardGeometry,
  createSkyPillarGeometry,
  type DynamicLightningStrip,
} from './vfx/VfxGeometry';
import {
  createEnergyDomeMaterial,
  createEnergyRibbonMaterial,
  createGroundVortexMaterial,
  createSdfSigilMaterial,
  createSkyPillarMaterial,
} from './vfx/VfxShaders';
import { clamp01, createSeededRng, easeOutExpo, pulseEnvelope } from './vfx/VfxTimeline';
import { getHeroVfxProfile, type HeroVfxProfile } from './vfx/hero-vfx-profiles';
import { OriginalFxProPlayer } from './vfx/OriginalFxProPlayer';
import type { SkillVfxQuery } from './vfx/vfx-catalog';

export interface BattleVfxLayerProps {
  clockRef: MutableRefObject<PlaybackClockState>;
  templateByUnitId: Record<string, string>;
  traumaRef: MutableRefObject<number>;
  /** 切换新战报（再战/下一关）时触发活跃特效与对象池清零。 */
  resetKey?: unknown;
  /** Ch.80：本场权威战报里出现过的技能查询集合（skillId + skillName，用于 `skill_animations` 技能级 VFX 预热）。 */
  skillQueries?: readonly SkillVfxQuery[];
  /** 本场战报中出现过的灵兽技能名列表，用于提前预热 zhao_* 灵兽 3D 特效与粒子。 */
  spiritSkillNames?: readonly string[];
  /** 战斗回放倍速（1 / 2 / 3），用于让技能四槽 VFX 延迟与时长同音频倍速保持同步。 */
  playbackSpeed?: number;
}

const SLASH_POOL = 6;
const BEAM_POOL = 6;
const PILLAR_POOL = 6;
const LIGHTNING_POOL = 5;
const SHARD_POOL = 64;
const CALLOUT_POOL = 28;

interface SlashSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  startScale: number;
  endScale: number;
  sweepSpin: number;
}

interface BeamSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  from: Vector3;
  to: Vector3;
  radius: number;
  helix: boolean;
}

interface PillarSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  x: number;
  z: number;
  height: number;
  radius: number;
  riseMode: boolean;
}

interface LightningSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  start: Vector3;
  end: Vector3;
  jitter: number;
  width: number;
  seedOffset: number;
}

interface ShardSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  spin: number;
  color: Color;
}

interface CalloutSlot {
  active: boolean;
  age: number;
  delay: number;
  duration: number;
  x: number;
  y: number;
  z: number;
  emphasize: boolean;
}

const UP_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const TMP_DIR = new Vector3();
const TMP_QUAT = new Quaternion();

const QUALITY_VFX_SCALE: Readonly<Record<HeroQualityKey, { scale: number; burstCount: number; pillarCount: number }>> = {
  BLUE: { scale: 0.78, burstCount: 12, pillarCount: 2 },
  PURPLE: { scale: 0.9, burstCount: 18, pillarCount: 3 },
  GOLD: { scale: 1.02, burstCount: 28, pillarCount: 4 },
  RED: { scale: 1.18, burstCount: 44, pillarCount: 5 },
  GOD: { scale: 1.32, burstCount: 64, pillarCount: 6 },
};

/**
 * AAA 级零分配 3D 战斗特效编排层（集成开源 three.quarks 批处理粒子 + 定制风格化 3D Shader）：
 * - 启动一次性烘焙无缝噪声/流场/星芒贴图，零外部请求
 * - 13 位核心武将各自拥有专属拓扑组合（书法刀弧、螺旋贯通枪束、天降神剑/陨星光柱、
 *   24fps 动态分形闪电链、极坐标流场火海/星涡、6 种 SDF 阵法印记、菲涅尔能量护盾穹顶）
 * - 与权威战报事件严格同步，暴击/绝技精准驱动震屏 Trauma 与悬浮战报飘字
 */
export const BattleVfxLayer = memo(function BattleVfxLayer({
  clockRef,
  templateByUnitId,
  traumaRef,
  resetKey,
  skillQueries: skillQueriesProp,
  spiritSkillNames: spiritSkillNamesProp,
  playbackSpeed = 1,
}: BattleVfxLayerProps) {
  const kit = useMemo(() => {
    let quarksMatRef: MeshBasicMaterial | null = null;
    const atlas = createVfxTextureAtlas((key, tex) => {
      // 原版 APK 战斗星芒粒子加载完成后无缝替换程序化兜底贴图
      if (key === 'starLight' && quarksMatRef) {
        quarksMatRef.map = tex;
        quarksMatRef.needsUpdate = true;
      }
    });
    const quarksBatch = new BatchedRenderer();
    const quarksMat = new MeshBasicMaterial({
      map: atlas.originalParticles.starLight ?? atlas.starGlint,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    quarksMatRef = quarksMat;
    const quarksBurst = new ParticleSystem({
      duration: 0.65,
      looping: false,
      startLife: new IntervalValue(0.28, 0.58),
      startSpeed: new IntervalValue(2.4, 6.2),
      startSize: new IntervalValue(0.22, 0.52),
      startColor: new ConstantColor(new Vector4(1, 0.9, 0.65, 1)),
      worldSpace: true,
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [{ time: 0, count: new ConstantValue(28), cycle: 1, interval: 0.01, probability: 1 }],
      shape: new SphereEmitter({ radius: 0.35, thickness: 1 }),
      material: quarksMat,
      renderMode: RenderMode.BillBoard,
      renderOrder: 20,
    });
    quarksBurst.pause();
    quarksBatch.addSystem(quarksBurst);

    const arcGeo = createArcRibbonGeometry({
      radiusStart: 0.78,
      radiusEnd: 1.18,
      width: 0.58,
      arcAngle: Math.PI * 1.15,
      yArch: 0.18,
      bankAngle: 0.28,
    });
    const vortexGeo = createPolarRingGeometry(0.15, 3.6, 56, 8, 0.08);
    const sigilGeo = new PlaneGeometry(4.8, 4.8);
    const beamGeo = createBeamGeometry(1.0, 0.09, 0.19, 12, 8);
    const helixGeo = createBeamHelixGeometry(1.0, 0.34, 3.2, 0.2, 40);
    const pillarGeo = createSkyPillarGeometry(0.62, 0.26);
    const domeGeo = createEnergyDomeGeometry(1.5, 32, 16);
    const shardGeo = createShardGeometry();

    const vortexMat = createGroundVortexMaterial(atlas.noise, atlas.flowmap);
    const sigilMat = createSdfSigilMaterial();
    const domeMat = createEnergyDomeMaterial(atlas.noise);

    const slashMats = Array.from({ length: SLASH_POOL }, () => createEnergyRibbonMaterial(atlas.noise));
    const beamMats = Array.from({ length: BEAM_POOL }, () => createEnergyRibbonMaterial(atlas.noise));
    const pillarMats = Array.from({ length: PILLAR_POOL }, () => createSkyPillarMaterial(atlas.noise));
    const lightningMats = Array.from({ length: LIGHTNING_POOL }, () => createEnergyRibbonMaterial(atlas.noise));
    const lightnings: DynamicLightningStrip[] = lightningMats.map((mat) => createLightningStrip(16, mat));

    const shardMat = new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.96,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const calloutItems = Array.from({ length: CALLOUT_POOL }, () => {
      const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (canvas) {
        canvas.width = 340;
        canvas.height = 96;
      }
      const texture = canvas ? new CanvasTexture(canvas) : null;
      if (texture) {
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = LinearFilter;
        texture.magFilter = LinearFilter;
        texture.wrapS = ClampToEdgeWrapping;
        texture.wrapT = ClampToEdgeWrapping;
      }
      const material = new SpriteMaterial({
        map: texture ?? undefined,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
      });
      return { canvas, texture, material, lastKey: '' };
    });

    const pulsePlayer = new OriginalParticlePulsePlayer(atlas.originalParticles);

    return {
      atlas,
      pulsePlayer,
      quarksBatch,
      quarksBurst,
      quarksMat,
      arcGeo,
      vortexGeo,
      sigilGeo,
      beamGeo,
      helixGeo,
      pillarGeo,
      domeGeo,
      shardGeo,
      vortexMat,
      sigilMat,
      domeMat,
      slashMats,
      beamMats,
      pillarMats,
      lightningMats,
      lightnings,
      shardMat,
      calloutItems,
    };
  }, []);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        kit.atlas.dispose();
        kit.pulsePlayer.dispose();
        kit.quarksBurst.dispose();
        kit.quarksMat.dispose();
        kit.arcGeo.dispose();
        kit.vortexGeo.dispose();
        kit.sigilGeo.dispose();
        kit.beamGeo.dispose();
        kit.helixGeo.dispose();
        kit.pillarGeo.dispose();
        kit.domeGeo.dispose();
        kit.shardGeo.dispose();
        kit.vortexMat.dispose();
        kit.sigilMat.dispose();
        kit.domeMat.dispose();
        kit.shardMat.dispose();
        for (const m of kit.slashMats) m.dispose();
        for (const m of kit.beamMats) m.dispose();
        for (const m of kit.pillarMats) m.dispose();
        for (const m of kit.lightningMats) m.dispose();
        for (const l of kit.lightnings) l.dispose();
        for (const c of kit.calloutItems) {
          c.material.dispose();
          c.texture?.dispose();
        }
      }, 0);
    };
  }, [kit]);

  const vortexRef = useRef<Mesh>(null);
  const sigilRef = useRef<Mesh>(null);
  const domeRef = useRef<Mesh>(null);
  const slashRefs = useRef<(Mesh | null)[]>([]);
  const beamCoreRefs = useRef<(Mesh | null)[]>([]);
  const beamHelixRefs = useRef<(Mesh | null)[]>([]);
  const pillarRefs = useRef<(Mesh | null)[]>([]);
  const shardMeshRef = useRef<InstancedMesh>(null);
  const calloutSpritesRef = useRef<(Sprite | null)[]>([]);
  const dummy = useMemo(() => new Object3D(), []);

  // 舞台级特效状态（旋涡、法阵、能量盾）
  const stageStateRef = useRef({
    vortex: { active: false, age: 0, delay: 0, duration: 0.7, x: 0, z: 0, scale: 1 },
    sigil: { active: false, age: 0, delay: 0, duration: 0.75, x: 0, z: 0, scale: 1 },
    dome: { active: false, age: 0, delay: 0, duration: 0.85, x: 0, z: 0, scale: 1 },
  });

  const slashSlotsRef = useRef<SlashSlot[]>(
    Array.from({ length: SLASH_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.4,
      x: 0,
      y: 1.2,
      z: 0,
      rotY: 0,
      tiltX: 0,
      tiltZ: 0,
      startScale: 0.8,
      endScale: 1.8,
      sweepSpin: 2.2,
    })),
  );

  const beamSlotsRef = useRef<BeamSlot[]>(
    Array.from({ length: BEAM_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.4,
      from: new Vector3(),
      to: new Vector3(),
      radius: 1,
      helix: true,
    })),
  );

  const pillarSlotsRef = useRef<PillarSlot[]>(
    Array.from({ length: PILLAR_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.55,
      x: 0,
      z: 0,
      height: 7,
      radius: 1,
      riseMode: false,
    })),
  );

  const lightningSlotsRef = useRef<LightningSlot[]>(
    Array.from({ length: LIGHTNING_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.42,
      start: new Vector3(),
      end: new Vector3(),
      jitter: 0.55,
      width: 0.24,
      seedOffset: 1,
    })),
  );

  const shardSlotsRef = useRef<ShardSlot[]>(
    Array.from({ length: SHARD_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.6,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      scale: 1,
      spin: 4,
      color: new Color('#ffffff'),
    })),
  );

  const calloutSlotsRef = useRef<CalloutSlot[]>(
    Array.from({ length: CALLOUT_POOL }, () => ({
      active: false,
      age: 0,
      delay: 0,
      duration: 0.9,
      x: 0,
      y: 2.5,
      z: 0,
      emphasize: false,
    })),
  );

  const cursorsRef = useRef({
    slash: 0,
    beam: 0,
    pillar: 0,
    lightning: 0,
    shard: 0,
    callout: 0,
  });

  const lastTokenRef = useRef(-1);
  const vfxRuntimeFailedRef = useRef(false);

  const proFxPlayer = useMemo(() => new OriginalFxProPlayer(), []);
  useEffect(() => {
    return () => {
      proFxPlayer.dispose();
    };
  }, [proFxPlayer]);

  // Ch.80：灵兽开场 VFX 立即预热避免首回合漏播；普通技能 VFX 延后 650ms 错开进战首秒长任务峰值。
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (spiritSkillNamesProp && spiritSkillNamesProp.length > 0) {
      proFxPlayer.preloadForSpiritSkills(spiritSkillNamesProp);
    }
    if (!skillQueriesProp || skillQueriesProp.length === 0) return undefined;
    const timer = window.setTimeout(() => {
      proFxPlayer.preloadForSkills(skillQueriesProp);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [proFxPlayer, skillQueriesProp, spiritSkillNamesProp]);

  // 切换新战报（再战/下一关）时清空上一场残留的所有特效池与飘字，避免带入新战场开局。
  useEffect(() => {
    lastTokenRef.current = -1;
    stageStateRef.current.vortex.active = false;
    stageStateRef.current.sigil.active = false;
    stageStateRef.current.dome.active = false;
    if (vortexRef.current) vortexRef.current.visible = false;
    if (sigilRef.current) sigilRef.current.visible = false;
    if (domeRef.current) domeRef.current.visible = false;
    for (let i = 0; i < slashSlotsRef.current.length; i += 1) {
      slashSlotsRef.current[i]!.active = false;
      const m = slashRefs.current[i];
      if (m) m.visible = false;
    }
    for (let i = 0; i < beamSlotsRef.current.length; i += 1) {
      beamSlotsRef.current[i]!.active = false;
      const core = beamCoreRefs.current[i];
      const helix = beamHelixRefs.current[i];
      if (core) core.visible = false;
      if (helix) helix.visible = false;
    }
    for (let i = 0; i < pillarSlotsRef.current.length; i += 1) {
      pillarSlotsRef.current[i]!.active = false;
      const p = pillarRefs.current[i];
      if (p) p.visible = false;
    }
    for (let i = 0; i < lightningSlotsRef.current.length; i += 1) {
      lightningSlotsRef.current[i]!.active = false;
      const strip = kit.lightnings[i];
      if (strip) strip.mesh.visible = false;
    }
    for (const s of shardSlotsRef.current) s.active = false;
    const shardMesh = shardMeshRef.current;
    if (shardMesh) {
      dummy.position.set(0, -100, 0);
      dummy.scale.setScalar(0.0001);
      dummy.updateMatrix();
      for (let i = 0; i < SHARD_POOL; i += 1) {
        shardMesh.setMatrixAt(i, dummy.matrix);
      }
      shardMesh.instanceMatrix.needsUpdate = true;
    }
    for (let i = 0; i < calloutSlotsRef.current.length; i += 1) {
      calloutSlotsRef.current[i]!.active = false;
      const sp = calloutSpritesRef.current[i];
      if (sp) sp.visible = false;
    }
    proFxPlayer.clearActive();
    kit.pulsePlayer.clearActive();
  }, [resetKey, proFxPlayer, kit, dummy]);

  // 仅按本场参战武将限流预热所需特效 GLB，复用模块级缓存避免开场卡顿。
  useEffect(() => {
    const uniqueTemplateIds = new Set(Object.values(templateByUnitId));
    const profiles: HeroVfxProfile[] = [];
    for (const templateId of uniqueTemplateIds) {
      profiles.push(getHeroVfxProfile(templateId));
    }
    if (profiles.length > 0) {
      proFxPlayer.preloadForProfiles(profiles);
    }
  }, [proFxPlayer, templateByUnitId]);

  const templateByUnitIdRef = useRef(templateByUnitId);
  templateByUnitIdRef.current = templateByUnitId;
  const playbackSpeedRef = useRef(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;

  // 将 9 个动作派发/粒子槽位写入闭包提到 useFrame 外（仅随 kit/proFxPlayer 初始化一次），消除 60Hz 闭包分配与 GC 压力。
  const vfxDispatcher = useMemo(() => {
    const applyProfilePalette = (mat: { uniforms: Record<string, { value: unknown }> }, profile: HeroVfxProfile) => {
      (mat.uniforms.uColorOuter?.value as Color | undefined)?.set(profile.outerHex);
      (mat.uniforms.uColorMid?.value as Color | undefined)?.set(profile.midHex);
      (mat.uniforms.uColorHot?.value as Color | undefined)?.set(profile.hotHex);
    };

    const spawnSlash = (
      profile: HeroVfxProfile,
      opts: Omit<SlashSlot, 'active' | 'age'>,
    ) => {
      const idx = cursorsRef.current.slash % SLASH_POOL;
      cursorsRef.current.slash += 1;
      const slot = slashSlotsRef.current[idx]!;
      Object.assign(slot, opts, { active: true, age: 0 });
      applyProfilePalette(kit.slashMats[idx]!, profile);
    };

    const spawnBeam = (
      profile: HeroVfxProfile,
      from: readonly [number, number, number],
      to: readonly [number, number, number],
      opts: { delay: number; duration: number; radius: number; helix: boolean },
    ) => {
      const idx = cursorsRef.current.beam % BEAM_POOL;
      cursorsRef.current.beam += 1;
      const slot = beamSlotsRef.current[idx]!;
      slot.active = true;
      slot.age = 0;
      slot.delay = opts.delay;
      slot.duration = opts.duration;
      slot.from.set(from[0], from[1], from[2]);
      slot.to.set(to[0], to[1], to[2]);
      slot.radius = opts.radius;
      slot.helix = opts.helix;
      applyProfilePalette(kit.beamMats[idx]!, profile);
    };

    const spawnPillar = (
      profile: HeroVfxProfile,
      opts: Omit<PillarSlot, 'active' | 'age'>,
    ) => {
      const idx = cursorsRef.current.pillar % PILLAR_POOL;
      cursorsRef.current.pillar += 1;
      const slot = pillarSlotsRef.current[idx]!;
      Object.assign(slot, opts, { active: true, age: 0 });
      const mat = kit.pillarMats[idx]!;
      applyProfilePalette(mat, profile);
      mat.uniforms.uDirection!.value = opts.riseMode ? 1.0 : -1.0;
    };

    const spawnLightning = (
      profile: HeroVfxProfile,
      start: readonly [number, number, number],
      end: readonly [number, number, number],
      opts: { delay: number; duration: number; jitter: number; width: number; seedOffset: number },
    ) => {
      const idx = cursorsRef.current.lightning % LIGHTNING_POOL;
      cursorsRef.current.lightning += 1;
      const slot = lightningSlotsRef.current[idx]!;
      slot.active = true;
      slot.age = 0;
      slot.delay = opts.delay;
      slot.duration = opts.duration;
      slot.start.set(start[0], start[1], start[2]);
      slot.end.set(end[0], end[1], end[2]);
      slot.jitter = opts.jitter;
      slot.width = opts.width;
      slot.seedOffset = opts.seedOffset;
      applyProfilePalette(kit.lightningMats[idx]!, profile);
    };

    const spawnShards = (
      x: number,
      y: number,
      z: number,
      count: number,
      delay: number,
      colorHex: string,
      seed: number,
      riseOnly = false,
    ) => {
      const rng = createSeededRng(seed);
      for (let i = 0; i < count; i += 1) {
        const idx = cursorsRef.current.shard % SHARD_POOL;
        cursorsRef.current.shard += 1;
        const s = shardSlotsRef.current[idx]!;
        const ang = rng() * Math.PI * 2;
        const spd = riseOnly ? 0.5 + rng() * 1.1 : 2.2 + rng() * 4.2;
        s.active = true;
        s.age = 0;
        s.delay = delay + rng() * 0.08;
        s.duration = 0.45 + rng() * 0.35;
        s.x = x + (rng() - 0.5) * 0.6;
        s.y = y + rng() * 0.6;
        s.z = z + (rng() - 0.5) * 0.6;
        s.vx = Math.cos(ang) * spd;
        s.vy = riseOnly ? 2.4 + rng() * 2.2 : 1.6 + rng() * 3.8;
        s.vz = Math.sin(ang) * spd;
        s.scale = 0.22 + rng() * 0.32;
        s.spin = (rng() - 0.5) * 14;
        s.color.set(colorHex);
      }
    };

    const spawnCallout = (
      x: number,
      y: number,
      z: number,
      text: string,
      fillHex: string,
      strokeHex: string,
      emphasize: boolean,
      delay: number,
    ) => {
      const idx = cursorsRef.current.callout % CALLOUT_POOL;
      cursorsRef.current.callout += 1;
      const slot = calloutSlotsRef.current[idx]!;
      const item = kit.calloutItems[idx]!;
      if (item.canvas && item.texture) {
        const key = `${text}|${fillHex}|${strokeHex}|${emphasize ? '1' : '0'}`;
        if (item.lastKey !== key) {
          item.lastKey = key;
          drawFloatingCalloutCanvas(item.canvas, text, fillHex, strokeHex, emphasize);
          item.texture.needsUpdate = true;
        }
      }
      slot.active = true;
      slot.age = 0;
      slot.delay = delay;
      slot.duration = emphasize ? 1.05 : 0.85;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.emphasize = emphasize;
    };

    const triggerHeroAction = (action: TurnActionFrame, token: number) => {
      const clock = clockRef.current;
      const actorTpl = templateByUnitIdRef.current[action.actorId] ?? 'hero_main';
      const actorCatalog = getHeroCatalogEntry(actorTpl);
      const qScale = QUALITY_VFX_SCALE[actorCatalog.quality] ?? QUALITY_VFX_SCALE.GOLD;
      const profile = getHeroVfxProfile(actorTpl, action.skillName ?? '');
      const actorPos = clock.unitPositions[action.actorId] ?? [-3.5, ARENA_DECK_Y, 0];
      const isPlayerActor = actorPos[0] < 0;
      const facing = isPlayerActor ? 1 : -1;
      const isUlt = action.actionType === 'ULTIMATE_SKILL';

      // 收集目标坐标列表与敌阵中心
      const targetCoords: Array<readonly [number, number, number]> = [];
      for (const tid of action.targetIds) {
        const p = clock.unitPositions[tid];
        if (p) targetCoords.push(p);
      }
      if (targetCoords.length === 0) {
        for (const ev of action.events) {
          if ('targetId' in ev) {
            const p = clock.unitPositions[ev.targetId];
            if (p) targetCoords.push(p);
          }
        }
      }
      const primaryTarget = targetCoords[0] ?? [facing * 3.8, ARENA_DECK_Y, 0];
      let centerX = 0;
      let centerZ = 0;
      if (targetCoords.length > 0) {
        for (const p of targetCoords) {
          centerX += p[0];
          centerZ += p[2];
        }
        centerX /= targetCoords.length;
        centerZ /= targetCoords.length;
      } else {
        centerX = facing * 4.2;
        centerZ = 0;
      }

      const stage = stageStateRef.current;

      const triggerQuarksBurst = (bx: number, by: number, bz: number, hex: string, count: number) => {
        const c = new Color(hex);
        kit.quarksBurst.emitter.position.set(bx, by, bz);
        kit.quarksBurst.startColor = new ConstantColor(new Vector4(c.r, c.g, c.b, 1));
        if (kit.quarksBurst.emissionBursts[0]) {
          kit.quarksBurst.emissionBursts[0].count = new ConstantValue(count);
        }
        kit.quarksBurst.restart();
      };

      if (action.actionType === 'NORMAL_ATTACK') {
        const yaw = Math.atan2(primaryTarget[0] - actorPos[0], primaryTarget[2] - actorPos[2]);
        // Ch.80：优先按 `_skillName` / `skill_animations` 精确派发目录 tiered 技能特效；
        // 未命中目录或资产尚未就绪时回退核心 34 套 normalKind 特效，绝不静默全播同一个特效。
        const catalogNormalHit = proFxPlayer.spawnSkillCatalog(
          action.skillId,
          action.skillName,
          action.actionType,
          profile,
          actorPos[0],
          ARENA_DECK_Y,
          actorPos[2],
          primaryTarget[0],
          ARENA_DECK_Y,
          primaryTarget[2],
          yaw,
          qScale.scale,
        );
        if (!catalogNormalHit) {
          proFxPlayer.spawnNormal(profile, primaryTarget[0], ARENA_DECK_Y, primaryTarget[2], yaw, qScale.scale, 0.05);
        }
        kit.pulsePlayer.spawn({
          kind: 'rageSpark',
          x: primaryTarget[0],
          y: ARENA_DECK_Y + 0.95,
          z: primaryTarget[2],
          outerHex: profile.outerHex,
          hotHex: profile.hotHex,
          startScale: 0.55 * qScale.scale,
          endScale: 2.05 * qScale.scale,
          duration: 0.36,
          hdrBoost: 1.75,
          isGround: false,
        });
        triggerQuarksBurst(primaryTarget[0], ARENA_DECK_Y + 1.1, primaryTarget[2], profile.hotHex, Math.round(qScale.burstCount * 0.45));
        switch (profile.normalKind) {
          case 'spear_lance':
          case 'arrow_bolt':
            spawnBeam(
              profile,
              [actorPos[0] + facing * 0.55, ARENA_DECK_Y + 1.15, actorPos[2]],
              [primaryTarget[0], ARENA_DECK_Y + 1.05, primaryTarget[2]],
              { delay: 0.06, duration: 0.48, radius: profile.normalKind === 'spear_lance' ? 1.1 : 0.72, helix: true },
            );
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.0, primaryTarget[2], 12, 0.14, profile.hotHex, token * 19 + 3);
            break;
          case 'thunder_strike':
            spawnLightning(
              profile,
              [primaryTarget[0], ARENA_DECK_Y + 7.2, primaryTarget[2]],
              [primaryTarget[0], ARENA_DECK_Y + 0.4, primaryTarget[2]],
              { delay: 0.08, duration: 0.48, jitter: 0.52, width: 0.34, seedOffset: token * 13 },
            );
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.0, primaryTarget[2], 12, 0.14, profile.midHex, token * 23);
            break;
          case 'cross_cleave':
            spawnSlash(profile, {
              delay: 0.08,
              duration: 0.46,
              x: primaryTarget[0],
              y: ARENA_DECK_Y + 1.1,
              z: primaryTarget[2],
              rotY: yaw,
              tiltX: 0.65,
              tiltZ: 0.55,
              startScale: 0.65,
              endScale: 1.25 * qScale.scale,
              sweepSpin: 2.2,
            });
            spawnSlash(profile, {
              delay: 0.14,
              duration: 0.46,
              x: primaryTarget[0],
              y: ARENA_DECK_Y + 1.1,
              z: primaryTarget[2],
              rotY: yaw,
              tiltX: -0.65,
              tiltZ: -0.55,
              startScale: 0.65,
              endScale: 1.25 * qScale.scale,
              sweepSpin: -2.2,
            });
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.05, primaryTarget[2], 10, 0.15, profile.hotHex, token * 29);
            break;
          default:
            spawnSlash(profile, {
              delay: 0.08,
              duration: 0.48,
              x: primaryTarget[0],
              y: ARENA_DECK_Y + 1.1,
              z: primaryTarget[2],
              rotY: yaw,
              tiltX: profile.normalKind === 'heavy_cleave' ? 0.32 : 0.18,
              tiltZ: profile.normalKind === 'wind_arc' ? -0.45 : 0.28,
              startScale: 0.62,
              endScale: (profile.normalKind === 'heavy_cleave' ? 1.38 : 1.15) * qScale.scale,
              sweepSpin: facing * 2.4,
            });
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.05, primaryTarget[2], 10, 0.14, profile.midHex, token * 17);
            break;
        }
        traumaRef.current = Math.max(traumaRef.current, 0.14 * qScale.scale);
      } else if (isUlt) {
        triggerQuarksBurst(centerX, ARENA_DECK_Y + 1.25, centerZ, profile.hotHex, qScale.burstCount);
      kit.pulsePlayer.spawn({
        kind: 'baguaRune',
        x: centerX,
        y: ARENA_DECK_Y + 0.09,
        z: centerZ,
        outerHex: profile.outerHex,
        hotHex: profile.accentHex,
        startScale: 1.4 * qScale.scale,
        endScale: 4.8 * qScale.scale,
        duration: 0.95,
        hdrBoost: 1.85,
        isGround: true,
      });
      kit.pulsePlayer.spawn({
        kind: 'blastwave',
        x: centerX,
        y: ARENA_DECK_Y + 0.14,
        z: centerZ,
        outerHex: profile.outerHex,
        hotHex: profile.hotHex,
        startScale: 0.9 * qScale.scale,
        endScale: 5.4 * qScale.scale,
        duration: 0.62,
        hdrBoost: 2.15,
        isGround: true,
      });
        // 绝技统一配置法阵 & 旋涡色彩
        applyProfilePalette(kit.vortexMat, profile);
        (kit.sigilMat.uniforms.uPrimaryColor!.value as Color).set(profile.midHex);
        (kit.sigilMat.uniforms.uSecondaryColor!.value as Color).set(profile.outerHex);
        (kit.sigilMat.uniforms.uCoreColor!.value as Color).set(profile.hotHex);
        kit.sigilMat.uniforms.uStyle!.value = profile.sigilStyle;
        (kit.domeMat.uniforms.uColorBase!.value as Color).set(profile.outerHex);
        (kit.domeMat.uniforms.uColorRim!.value as Color).set(profile.midHex);
        (kit.domeMat.uniforms.uColorHot!.value as Color).set(profile.hotHex);

        // 脚下或目标区展开专属 SDF 阵法（持续饱满 1.25s，绝不瞬间消失）
        stage.sigil = {
          active: true,
          age: 0,
          delay: 0.0,
          duration: 1.25,
          x: profile.ultKind === 'lunar_blossom' || profile.ultKind === 'roar_bastion' ? actorPos[0] : centerX,
          z: profile.ultKind === 'lunar_blossom' || profile.ultKind === 'roar_bastion' ? actorPos[2] : centerZ,
          scale: targetCoords.length >= 3 ? 1.75 : 1.35,
        };
        // 绝技保底追加地面流场旋涡，增强视觉层次
        stage.vortex = {
          active: true,
          age: 0,
          delay: 0.08,
          duration: 1.15,
          x: centerX,
          z: centerZ,
          scale: 1.55,
        };

        traumaRef.current = Math.max(traumaRef.current, profile.ultTrauma);

        const ultYaw = Math.atan2(centerX - actorPos[0], centerZ - actorPos[2]);
        const catalogUltHit = proFxPlayer.spawnSkillCatalog(
          action.skillId,
          action.skillName,
          action.actionType,
          profile,
          actorPos[0],
          ARENA_DECK_Y,
          actorPos[2],
          centerX,
          ARENA_DECK_Y,
          centerZ,
          ultYaw,
          qScale.scale,
        );
        if (!catalogUltHit) {
          proFxPlayer.spawnUlt(
            profile,
            actorPos[0],
            ARENA_DECK_Y,
            actorPos[2],
            centerX,
            ARENA_DECK_Y,
            centerZ,
            ultYaw,
            qScale.scale,
          );
        }

        switch (profile.ultKind) {
          case 'starfall_swords': {
            // 云策：星穹破云斩 — 巨幅交叉星穹剑气 + 天降星剑光柱
            spawnSlash(profile, {
              delay: 0.18,
              duration: 0.5,
              x: centerX,
              y: ARENA_DECK_Y + 1.5,
              z: centerZ,
              rotY: facing > 0 ? 0.3 : Math.PI - 0.3,
              tiltX: 0.65,
              tiltZ: 0.4,
              startScale: 1.0,
              endScale: 2.8,
              sweepSpin: facing * 3.2,
            });
            spawnSlash(profile, {
              delay: 0.26,
              duration: 0.48,
              x: centerX,
              y: ARENA_DECK_Y + 1.4,
              z: centerZ,
              rotY: facing > 0 ? -0.3 : Math.PI + 0.3,
              tiltX: -0.58,
              tiltZ: -0.35,
              startScale: 1.0,
              endScale: 2.6,
              sweepSpin: -facing * 3.0,
            });
            targetCoords.slice(0, 4).forEach((pos, idx) => {
              spawnPillar(profile, {
                delay: 0.16 + idx * 0.06,
                duration: 0.56,
                x: pos[0],
                z: pos[2],
                height: 8.5,
                radius: 1.15,
                riseMode: false,
              });
            });
            stage.vortex = { active: true, age: 0, delay: 0.2, duration: 0.72, x: centerX, z: centerZ, scale: 1.35 };
            spawnShards(centerX, ARENA_DECK_Y + 1.5, centerZ, 26, 0.22, profile.hotHex, token * 31);
            break;
          }
          case 'dragon_pierce': {
            // 赵云：龙胆破阵 — 青龙贯通纵列螺旋枪束 + 双重螺旋斩
            const endX = facing * 7.2;
            spawnBeam(
              profile,
              [actorPos[0], ARENA_DECK_Y + 1.3, actorPos[2]],
              [endX, ARENA_DECK_Y + 1.3, primaryTarget[2]],
              { delay: 0.14, duration: 0.56, radius: 2.4, helix: true },
            );
            spawnBeam(
              profile,
              [actorPos[0], ARENA_DECK_Y + 1.5, actorPos[2]],
              [endX, ARENA_DECK_Y + 1.1, primaryTarget[2]],
              { delay: 0.2, duration: 0.48, radius: 1.6, helix: true },
            );
            spawnSlash(profile, {
              delay: 0.22,
              duration: 0.45,
              x: centerX,
              y: ARENA_DECK_Y + 1.4,
              z: centerZ,
              rotY: 0,
              tiltX: 1.25,
              tiltZ: 0.2,
              startScale: 0.8,
              endScale: 2.3,
              sweepSpin: 5.5,
            });
            stage.vortex = { active: true, age: 0, delay: 0.18, duration: 0.65, x: centerX, z: centerZ, scale: 1.15 };
            spawnShards(centerX, ARENA_DECK_Y + 1.3, centerZ, 24, 0.2, profile.midHex, token * 37);
            break;
          }
          case 'bagua_meteors': {
            // 诸葛亮：八阵星落 — 巨型八卦阵 + 多道天降翠金星柱轰击
            stage.vortex = { active: true, age: 0, delay: 0.1, duration: 0.85, x: centerX, z: centerZ, scale: 1.7 };
            const targets = targetCoords.length > 0 ? targetCoords : [[centerX, ARENA_DECK_Y, centerZ] as const];
            targets.slice(0, 6).forEach((pos, idx) => {
              spawnPillar(profile, {
                delay: 0.16 + idx * 0.055,
                duration: 0.58,
                x: pos[0],
                z: pos[2],
                height: 9.5,
                radius: 1.2,
                riseMode: false,
              });
              spawnShards(pos[0], ARENA_DECK_Y + 1.0, pos[2], 8, 0.24 + idx * 0.05, profile.hotHex, token * 41 + idx);
            });
            break;
          }
          case 'azure_moon_sweep': {
            // 关羽：青龙斩月 — 三重超巨幅横扫青龙偃月刀弧
            for (let k = 0; k < 3; k += 1) {
              spawnSlash(profile, {
                delay: 0.16 + k * 0.07,
                duration: 0.48,
                x: centerX,
                y: ARENA_DECK_Y + 1.15 + k * 0.35,
                z: centerZ,
                rotY: facing > 0 ? -0.4 + k * 0.3 : Math.PI + 0.4 - k * 0.3,
                tiltX: 0.18 + k * 0.12,
                tiltZ: (k - 1) * 0.25,
                startScale: 1.15,
                endScale: 3.1 + k * 0.35,
                sweepSpin: facing * (3.6 + k * 0.6),
              });
            }
            stage.vortex = { active: true, age: 0, delay: 0.22, duration: 0.7, x: centerX, z: centerZ, scale: 1.45 };
            spawnShards(centerX, ARENA_DECK_Y + 1.3, centerZ, 26, 0.22, profile.hotHex, token * 43);
            break;
          }
          case 'lunar_blossom': {
            // 貂蝉：闭月霓裳舞 — 全队治愈光柱 + 月华旋舞穹顶 + 上升花瓣星光
            stage.dome = { active: true, age: 0, delay: 0.12, duration: 0.82, x: actorPos[0], z: actorPos[2], scale: 1.65 };
            stage.vortex = { active: true, age: 0, delay: 0.1, duration: 0.85, x: actorPos[0], z: actorPos[2], scale: 1.45 };
            const allies = targetCoords.length > 0 ? targetCoords : [actorPos];
            allies.slice(0, 5).forEach((pos, idx) => {
              spawnPillar(profile, {
                delay: 0.14 + idx * 0.05,
                duration: 0.65,
                x: pos[0],
                z: pos[2],
                height: 5.5,
                radius: 0.95,
                riseMode: true,
              });
              spawnShards(pos[0], ARENA_DECK_Y + 0.6, pos[2], 7, 0.18 + idx * 0.04, profile.midHex, token * 47 + idx, true);
            });
            break;
          }
          case 'demonic_halberd': {
            // 吕布：天下无双 — 魔神血红雷霆天降 + 狂暴画戟裂空双斩 + 全场红黑震波
            stage.vortex = { active: true, age: 0, delay: 0.18, duration: 0.82, x: centerX, z: centerZ, scale: 1.8 };
            spawnSlash(profile, {
              delay: 0.18,
              duration: 0.5,
              x: centerX,
              y: ARENA_DECK_Y + 1.4,
              z: centerZ,
              rotY: 0,
              tiltX: 0.4,
              tiltZ: 0.5,
              startScale: 1.2,
              endScale: 3.4,
              sweepSpin: facing * 4.2,
            });
            const targets = targetCoords.length > 0 ? targetCoords : [[centerX, ARENA_DECK_Y, centerZ] as const];
            targets.slice(0, 4).forEach((pos, idx) => {
              spawnLightning(
                profile,
                [pos[0] + (idx - 1.5) * 0.8, ARENA_DECK_Y + 9.0, pos[2]],
                [pos[0], ARENA_DECK_Y + 0.3, pos[2]],
                { delay: 0.18 + idx * 0.05, duration: 0.52, jitter: 0.72, width: 0.34, seedOffset: token * 53 + idx * 7 },
              );
            });
            spawnPillar(profile, { delay: 0.2, duration: 0.62, x: centerX, z: centerZ, height: 9.5, radius: 1.8, riseMode: false });
            spawnShards(centerX, ARENA_DECK_Y + 1.4, centerZ, 34, 0.22, profile.hotHex, token * 59);
            break;
          }
          case 'phoenix_barrage': {
            // 孙尚香：凤舞连珠箭 — 多支交错烈焰箭束齐射 + 凤凰翼展赤焰弧
            const targets = targetCoords.length > 0 ? targetCoords : [primaryTarget];
            for (let i = 0; i < 5; i += 1) {
              const tp = targets[i % targets.length]!;
              spawnBeam(
                profile,
                [actorPos[0] + facing * 0.5, ARENA_DECK_Y + 1.4 + (i % 3 - 1) * 0.25, actorPos[2] + (i - 2) * 0.28],
                [tp[0], ARENA_DECK_Y + 1.15, tp[2] + (i - 2) * 0.18],
                { delay: 0.12 + i * 0.05, duration: 0.38, radius: 1.15, helix: true },
              );
            }
            spawnSlash(profile, {
              delay: 0.24,
              duration: 0.45,
              x: centerX,
              y: ARENA_DECK_Y + 1.3,
              z: centerZ,
              rotY: facing > 0 ? 0 : Math.PI,
              tiltX: 0.15,
              tiltZ: 0,
              startScale: 1.0,
              endScale: 2.6,
              sweepSpin: facing * 3.0,
            });
            spawnShards(centerX, ARENA_DECK_Y + 1.3, centerZ, 26, 0.2, profile.hotHex, token * 61);
            break;
          }
          case 'chibi_inferno': {
            // 周瑜：赤壁业火 — 铺满敌阵的翻滚业火旋涡 + 多道炎柱喷发 + 火星余烬
            stage.vortex = { active: true, age: 0, delay: 0.12, duration: 0.9, x: centerX, z: centerZ, scale: 1.85 };
            const targets = targetCoords.length > 0 ? targetCoords : [[centerX, ARENA_DECK_Y, centerZ] as const];
            targets.slice(0, 6).forEach((pos, idx) => {
              spawnPillar(profile, {
                delay: 0.18 + idx * 0.05,
                duration: 0.62,
                x: pos[0],
                z: pos[2],
                height: 7.2,
                radius: 1.3,
                riseMode: true,
              });
            });
            spawnShards(centerX, ARENA_DECK_Y + 0.8, centerZ, 30, 0.2, profile.hotHex, token * 67, true);
            break;
          }
          case 'imperial_thunder': {
            // 曹操：魏武霸业 — 紫微天罚多道分形紫雷齐劈 + 君王暗紫旋涡
            stage.vortex = { active: true, age: 0, delay: 0.14, duration: 0.84, x: centerX, z: centerZ, scale: 1.65 };
            const targets = targetCoords.length > 0 ? targetCoords : [[centerX, ARENA_DECK_Y, centerZ] as const];
            targets.slice(0, 5).forEach((pos, idx) => {
              spawnLightning(
                profile,
                [pos[0], ARENA_DECK_Y + 9.2, pos[2]],
                [pos[0], ARENA_DECK_Y + 0.35, pos[2]],
                { delay: 0.15 + idx * 0.055, duration: 0.5, jitter: 0.65, width: 0.32, seedOffset: token * 71 + idx * 11 },
              );
              spawnShards(pos[0], ARENA_DECK_Y + 1.0, pos[2], 7, 0.2 + idx * 0.05, profile.midHex, token * 73 + idx);
            });
            break;
          }
          case 'roar_bastion': {
            // 张飞：当阳雷吼 — 巨型音爆双层旋涡横扫 + 自身玄甲金钟穹顶
            stage.vortex = { active: true, age: 0, delay: 0.16, duration: 0.78, x: actorPos[0] + facing * 1.4, z: actorPos[2], scale: 1.95 };
            stage.dome = { active: true, age: 0, delay: 0.14, duration: 0.85, x: actorPos[0], z: actorPos[2], scale: 1.25 };
            spawnSlash(profile, {
              delay: 0.18,
              duration: 0.48,
              x: centerX,
              y: ARENA_DECK_Y + 1.3,
              z: centerZ,
              rotY: 0,
              tiltX: 0.08,
              tiltZ: 0,
              startScale: 1.2,
              endScale: 3.3,
              sweepSpin: 2.8,
            });
            spawnShards(actorPos[0], ARENA_DECK_Y + 1.2, actorPos[2], 22, 0.18, profile.hotHex, token * 79);
            break;
          }
          case 'solar_snipe': {
            // 黄忠：百步裂日 — 蓄力超粗螺旋裂日贯通箭束 + 太阳爆破光柱
            spawnBeam(
              profile,
              [actorPos[0] + facing * 0.5, ARENA_DECK_Y + 1.4, actorPos[2]],
              [primaryTarget[0], ARENA_DECK_Y + 1.3, primaryTarget[2]],
              { delay: 0.14, duration: 0.55, radius: 2.5, helix: true },
            );
            spawnPillar(profile, {
              delay: 0.22,
              duration: 0.58,
              x: primaryTarget[0],
              z: primaryTarget[2],
              height: 8.5,
              radius: 1.5,
              riseMode: false,
            });
            stage.vortex = { active: true, age: 0, delay: 0.22, duration: 0.68, x: primaryTarget[0], z: primaryTarget[2], scale: 1.45 };
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.4, primaryTarget[2], 28, 0.22, profile.hotHex, token * 83);
            break;
          }
          case 'thunder_aegis': {
            // 典韦：恶来雷盾 — 交叉双戟重劈 + 自身六边形紫雷晶盾穹顶 + 双道天雷劈落
            stage.dome = { active: true, age: 0, delay: 0.06, duration: 1.25, x: actorPos[0], z: actorPos[2], scale: 1.45 };
            spawnSlash(profile, {
              delay: 0.08,
              duration: 0.95,
              x: primaryTarget[0],
              y: ARENA_DECK_Y + 1.15,
              z: primaryTarget[2],
              rotY: 0,
              tiltX: 0.6,
              tiltZ: 0.5,
              startScale: 1.05,
              endScale: 2.85,
              sweepSpin: 3.2,
            });
            spawnSlash(profile, {
              delay: 0.16,
              duration: 0.95,
              x: primaryTarget[0],
              y: ARENA_DECK_Y + 1.15,
              z: primaryTarget[2],
              rotY: 0,
              tiltX: -0.6,
              tiltZ: -0.5,
              startScale: 1.05,
              endScale: 2.85,
              sweepSpin: -3.2,
            });
            spawnLightning(
              profile,
              [primaryTarget[0], ARENA_DECK_Y + 8.5, primaryTarget[2]],
              [primaryTarget[0], ARENA_DECK_Y + 0.35, primaryTarget[2]],
              { delay: 0.1, duration: 0.92, jitter: 0.68, width: 0.48, seedOffset: token * 89 },
            );
            spawnLightning(
              profile,
              [actorPos[0], ARENA_DECK_Y + 7.5, actorPos[2]],
              [primaryTarget[0], ARENA_DECK_Y + 1.1, primaryTarget[2]],
              { delay: 0.18, duration: 0.85, jitter: 0.6, width: 0.38, seedOffset: token * 91 },
            );
            spawnPillar(profile, {
              delay: 0.12,
              duration: 0.95,
              x: primaryTarget[0],
              z: primaryTarget[2],
              height: 7.5,
              radius: 1.35,
              riseMode: false,
            });
            spawnShards(primaryTarget[0], ARENA_DECK_Y + 1.1, primaryTarget[2], 28, 0.14, profile.hotHex, token * 97);
            break;
          }
          case 'chain_lightning': {
            // 张辽：逍遥断怒斩 — 横扫雷弧斩 + 敌将间跳跃的连锁分形闪电
            spawnSlash(profile, {
              delay: 0.16,
              duration: 0.48,
              x: centerX,
              y: ARENA_DECK_Y + 1.3,
              z: centerZ,
              rotY: facing > 0 ? 0 : Math.PI,
              tiltX: 0.2,
              tiltZ: 0.15,
              startScale: 1.1,
              endScale: 2.9,
              sweepSpin: facing * 4.0,
            });
            const chain = [actorPos, ...targetCoords.slice(0, 4)];
            for (let i = 0; i < chain.length - 1; i += 1) {
              const a = chain[i]!;
              const b = chain[i + 1]!;
              spawnLightning(
                profile,
                [a[0], ARENA_DECK_Y + 1.35, a[2]],
                [b[0], ARENA_DECK_Y + 1.35, b[2]],
                { delay: 0.14 + i * 0.06, duration: 0.48, jitter: 0.52, width: 0.26, seedOffset: token * 101 + i * 9 },
              );
            }
            stage.vortex = { active: true, age: 0, delay: 0.2, duration: 0.68, x: centerX, z: centerZ, scale: 1.35 };
            spawnShards(centerX, ARENA_DECK_Y + 1.3, centerZ, 24, 0.22, profile.hotHex, token * 103);
            break;
          }
        }
      }

      // 遍历事件：生成战报悬浮飘字与精准暴击/治疗/格挡反馈
      const hitDelay = isUlt ? 0.24 : 0.16;
      const offsetByUnit = new Map<string, number>();
      const nextStackY = (uid: string) => {
        const count = offsetByUnit.get(uid) ?? 0;
        offsetByUnit.set(uid, count + 1);
        return ARENA_DECK_Y + 2.65 + count * 0.56;
      };

      for (const ev of action.events) {
        if (ev.kind === 'DAMAGE') {
          const pos = clock.unitPositions[ev.targetId];
          if (!pos) continue;
          const y = nextStackY(ev.targetId);
          if (ev.critical) {
            traumaRef.current = Math.max(traumaRef.current, 0.36);
            spawnCallout(pos[0], y, pos[2], `暴击 -${ev.amount}`, '#fde047', '#581c0c', true, hitDelay);
          } else if (ev.blocked) {
            spawnCallout(pos[0], y, pos[2], `格挡 -${ev.amount}`, '#67e8f9', '#082f49', false, hitDelay);
          } else {
            spawnCallout(pos[0], y, pos[2], `-${ev.amount}`, '#fca5a5', '#450a0a', false, hitDelay);
          }
        } else if (ev.kind === 'DODGE') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], nextStackY(ev.targetId), pos[2], '闪避', '#67e8f9', '#0c4a6e', false, hitDelay);
        } else if (ev.kind === 'HEAL' || ev.kind === 'HOT') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], nextStackY(ev.targetId), pos[2], `+${ev.amount}`, '#6ee7b7', '#064e3b', false, hitDelay);
        } else if (ev.kind === 'DOT') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], nextStackY(ev.targetId), pos[2], `灼蚀 -${ev.amount}`, '#d8b4fe', '#3b0764', false, 0.08);
        } else if (ev.kind === 'STUN_SKIPPED') {
          const pos = clock.unitPositions[ev.actorId];
          if (pos) spawnCallout(pos[0], nextStackY(ev.actorId), pos[2], '眩晕', '#fde047', '#422006', false, 0.05);
        }
      }
    };

    const triggerSpiritAction = (spiritAction: NonNullable<PlaybackClockState['activeSpiritAction']>, token: number) => {
      const clock = clockRef.current;
      const isPlayerSide = spiritAction.side === 'PLAYER';
      const profile = getHeroVfxProfile('hero_main', spiritAction.skillName);
      const [mountX, , mountZ] = spiritCastWorldPosition(spiritAction.side);
      const qScale = QUALITY_VFX_SCALE[profile.quality] ?? QUALITY_VFX_SCALE.GOD;
      traumaRef.current = Math.max(traumaRef.current, 0.3 * qScale.scale);
      const targetCoords: Array<readonly [number, number, number]> = [];
      for (const tid of spiritAction.targetIds) {
        const p = clock.unitPositions[tid];
        if (p) targetCoords.push(p);
      }
      let centerX = isPlayerSide ? 3.8 : -3.8;
      let centerZ = 0;
      if (targetCoords.length > 0) {
        centerX = 0;
        centerZ = 0;
        for (const p of targetCoords) {
          centerX += p[0];
          centerZ += p[2];
        }
        centerX /= targetCoords.length;
        centerZ /= targetCoords.length;
      }
      const spiritYaw = Math.atan2(centerX - mountX, centerZ - mountZ);
      proFxPlayer.spawnSpiritSkill(
        spiritAction.skillName,
        profile,
        mountX,
        ARENA_DECK_Y + 1.8,
        mountZ,
        centerX,
        ARENA_DECK_Y,
        centerZ,
        spiritYaw,
        qScale.scale,
      );
      const accentHex = isPlayerSide ? '#6ee7b7' : '#fb7185';
      kit.pulsePlayer.spawn({
        kind: 'blastwave',
        x: centerX,
        y: ARENA_DECK_Y + 0.18,
        z: centerZ,
        outerHex: profile.outerHex,
        hotHex: accentHex,
        startScale: 0.8,
        endScale: 3.0,
        duration: 0.62,
        hdrBoost: 2.1,
        isGround: true,
      });
      kit.pulsePlayer.spawn({
        kind: 'rageSpark',
        x: mountX,
        y: ARENA_DECK_Y + 2.2,
        z: mountZ,
        outerHex: profile.outerHex,
        hotHex: '#fde68a',
        startScale: 0.7,
        endScale: 2.4,
        duration: 0.52,
        hdrBoost: 1.8,
        isGround: false,
      });
      for (const targetPos of targetCoords) {
        kit.pulsePlayer.spawn({
          kind: 'baguaRune',
          x: targetPos[0],
          y: ARENA_DECK_Y + 0.06,
          z: targetPos[2],
          outerHex: profile.outerHex,
          hotHex: accentHex,
          startScale: 0.45,
          endScale: 1.1,
          duration: 0.5,
          hdrBoost: 1.6,
          isGround: true,
        });
      }
      spawnShards(centerX, ARENA_DECK_Y + 1.1, centerZ, 20, 0.1, accentHex, token * 131 + 7);
      const offsets = new Map<string, number>();
      const stackY = (uid: string) => {
        const count = offsets.get(uid) ?? 0;
        offsets.set(uid, count + 1);
        return ARENA_DECK_Y + 2.65 + count * 0.56;
      };
      for (const ev of spiritAction.events) {
        if (ev.kind === 'DAMAGE') {
          const pos = clock.unitPositions[ev.targetId];
          if (!pos) continue;
          const y = stackY(ev.targetId);
          if (ev.critical) {
            traumaRef.current = Math.max(traumaRef.current, 0.28);
            spawnCallout(pos[0], y, pos[2], `暴击 -${ev.amount}`, '#fde047', '#581c0c', true, 0.2);
          } else {
            spawnCallout(pos[0], y, pos[2], `-${ev.amount}`, '#fca5a5', '#450a0a', false, 0.2);
          }
        } else if (ev.kind === 'HEAL' || ev.kind === 'HOT') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], stackY(ev.targetId), pos[2], `+${ev.amount}`, '#6ee7b7', '#064e3b', false, 0.2);
        } else if (ev.kind === 'DODGE') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], stackY(ev.targetId), pos[2], '闪避', '#67e8f9', '#0c4a6e', false, 0.2);
        } else if (ev.kind === 'DOT') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) spawnCallout(pos[0], stackY(ev.targetId), pos[2], `灼蚀 -${ev.amount}`, '#d8b4fe', '#3b0764', false, 0.12);
        } else if (ev.kind === 'BUFF_APPLIED') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) {
            const debuff = /DOWN|POISON|BURN|STUN|SILENCE/.test(ev.buffType);
            spawnCallout(
              pos[0],
              stackY(ev.targetId),
              pos[2],
              debuff ? '减益' : '增益',
              debuff ? '#fca5a5' : '#86efac',
              debuff ? '#450a0a' : '#052e16',
              false,
              0.16,
            );
          }
        } else if (ev.kind === 'RAGE_CHANGED') {
          const pos = clock.unitPositions[ev.targetId];
          if (pos) {
            spawnCallout(
              pos[0],
              stackY(ev.targetId),
              pos[2],
              `怒气 ${ev.amount > 0 ? '+' : ''}${ev.amount}`,
              '#fde047',
              '#422006',
              false,
              0.16,
            );
          }
        }
      }
    };

    return { triggerHeroAction, triggerSpiritAction };
  }, [kit, proFxPlayer, clockRef, traumaRef]);

  useFrame((state, delta) => {
    if (vfxRuntimeFailedRef.current) return;
    try {
    const dt = Math.min(delta, 0.05);
    const speedFactor = Math.max(0.5, Math.min(3, playbackSpeedRef.current));
    proFxPlayer.update(dt * speedFactor, state.camera);
    kit.pulsePlayer.update(dt, state.camera.quaternion);
    const t = state.clock.elapsedTime;
    const clock = clockRef.current;

    if (clock.triggerToken !== lastTokenRef.current) {
      lastTokenRef.current = clock.triggerToken;
      if (clock.activeAction) {
        vfxDispatcher.triggerHeroAction(clock.activeAction, clock.triggerToken);
      } else if (clock.activeSpiritAction) {
        vfxDispatcher.triggerSpiritAction(clock.activeSpiritAction, clock.triggerToken);
      }
    }

    // —— 逐帧驱动全部 VFX 池 + 开源 three.quarks 批处理粒子引擎 ——
    kit.quarksBatch.update(dt);
    const stage = stageStateRef.current;

    // 1. 地面流场旋涡
    const vortexMesh = vortexRef.current;
    if (vortexMesh) {
      const v = stage.vortex;
      if (v.active) {
        v.age += dt;
        const localT = v.age - v.delay;
        if (localT >= v.duration) {
          v.active = false;
          vortexMesh.visible = false;
        } else if (localT >= 0) {
          const p = clamp01(localT / v.duration);
          vortexMesh.visible = true;
          vortexMesh.position.set(v.x, ARENA_DECK_Y + 0.09, v.z);
          const s = v.scale * (0.45 + easeOutExpo(p) * 0.85);
          vortexMesh.scale.set(s, 1, s);
          kit.vortexMat.uniforms.uTime!.value = t;
          kit.vortexMat.uniforms.uOpacity!.value = pulseEnvelope(p, 0, 0.14, 0.6, 1.0) * 0.95;
          kit.vortexMat.uniforms.uDissolve!.value = p > 0.55 ? (p - 0.55) * 1.8 : 0;
        }
      } else if (vortexMesh.visible) {
        vortexMesh.visible = false;
      }
    }

    // 2. 地面 SDF 阵法印记
    const sigilMesh = sigilRef.current;
    if (sigilMesh) {
      const s = stage.sigil;
      if (s.active) {
        s.age += dt;
        const localT = s.age - s.delay;
        if (localT >= s.duration) {
          s.active = false;
          sigilMesh.visible = false;
        } else if (localT >= 0) {
          const p = clamp01(localT / s.duration);
          sigilMesh.visible = true;
          sigilMesh.position.set(s.x, ARENA_DECK_Y + 0.06, s.z);
          const sc = s.scale * (0.7 + easeOutExpo(p) * 0.45);
          sigilMesh.scale.set(sc, sc, 1);
          kit.sigilMat.uniforms.uTime!.value = t;
          kit.sigilMat.uniforms.uIntensity!.value = pulseEnvelope(p, 0, 0.15, 0.65, 1.0) * 1.2;
        }
      } else if (sigilMesh.visible) {
        sigilMesh.visible = false;
      }
    }

    // 3. 菲涅尔能量盾/治愈穹顶
    const domeMesh = domeRef.current;
    if (domeMesh) {
      const d = stage.dome;
      if (d.active) {
        d.age += dt;
        const localT = d.age - d.delay;
        if (localT >= d.duration) {
          d.active = false;
          domeMesh.visible = false;
        } else if (localT >= 0) {
          const p = clamp01(localT / d.duration);
          domeMesh.visible = true;
          domeMesh.position.set(d.x, ARENA_DECK_Y + 0.04, d.z);
          const sc = d.scale * (0.65 + easeOutExpo(p) * 0.45);
          domeMesh.scale.setScalar(sc);
          kit.domeMat.uniforms.uTime!.value = t;
          kit.domeMat.uniforms.uOpacity!.value = pulseEnvelope(p, 0, 0.16, 0.62, 1.0);
        }
      } else if (domeMesh.visible) {
        domeMesh.visible = false;
      }
    }

    // 4. 书法能量刀气弧光池
    for (let i = 0; i < SLASH_POOL; i += 1) {
      const slot = slashSlotsRef.current[i]!;
      const mesh = slashRefs.current[i];
      const mat = kit.slashMats[i]!;
      if (!mesh) continue;
      if (!slot.active) {
        if (mesh.visible) mesh.visible = false;
        continue;
      }
      slot.age += dt;
      const localT = slot.age - slot.delay;
      if (localT < 0) {
        mesh.visible = false;
        continue;
      }
      if (localT >= slot.duration) {
        slot.active = false;
        mesh.visible = false;
        continue;
      }
      const p = clamp01(localT / slot.duration);
      mesh.visible = true;
      mesh.position.set(slot.x, slot.y, slot.z);
      mesh.rotation.set(slot.tiltX, slot.rotY + p * slot.sweepSpin, slot.tiltZ);
      const sc = slot.startScale + (slot.endScale - slot.startScale) * easeOutExpo(p);
      mesh.scale.setScalar(sc);
      mat.uniforms.uTime!.value = t;
      mat.uniforms.uOpacity!.value = pulseEnvelope(p, 0, 0.12, 0.45, 1.0);
      mat.uniforms.uDissolve!.value = p > 0.45 ? (p - 0.45) * 1.7 : 0;
    }

    // 5. 螺旋光束/枪芒/箭束池
    for (let i = 0; i < BEAM_POOL; i += 1) {
      const slot = beamSlotsRef.current[i]!;
      const coreMesh = beamCoreRefs.current[i];
      const helixMesh = beamHelixRefs.current[i];
      const mat = kit.beamMats[i]!;
      if (!coreMesh || !helixMesh) continue;
      if (!slot.active) {
        if (coreMesh.visible) coreMesh.visible = false;
        if (helixMesh.visible) helixMesh.visible = false;
        continue;
      }
      slot.age += dt;
      const localT = slot.age - slot.delay;
      if (localT < 0) {
        coreMesh.visible = false;
        helixMesh.visible = false;
        continue;
      }
      if (localT >= slot.duration) {
        slot.active = false;
        coreMesh.visible = false;
        helixMesh.visible = false;
        continue;
      }
      const p = clamp01(localT / slot.duration);
      TMP_DIR.subVectors(slot.to, slot.from);
      const dist = Math.max(0.1, TMP_DIR.length());
      TMP_DIR.divideScalar(dist);
      TMP_QUAT.setFromUnitVectors(Z_AXIS, TMP_DIR);

      const grow = easeOutExpo(Math.min(1, p * 3.2));
      const thickness = slot.radius * pulseEnvelope(p, 0, 0.15, 0.55, 1.0);

      coreMesh.visible = true;
      coreMesh.position.copy(slot.from);
      coreMesh.quaternion.copy(TMP_QUAT);
      coreMesh.scale.set(thickness, thickness, dist * grow);

      helixMesh.visible = slot.helix;
      if (slot.helix) {
        helixMesh.position.copy(slot.from);
        helixMesh.quaternion.copy(TMP_QUAT);
        helixMesh.rotateZ(t * 14);
        helixMesh.scale.set(thickness * 1.15, thickness * 1.15, dist * grow);
      }

      mat.uniforms.uTime!.value = t;
      mat.uniforms.uOpacity!.value = pulseEnvelope(p, 0, 0.1, 0.6, 1.0);
      mat.uniforms.uDissolve!.value = p > 0.6 ? (p - 0.6) * 2.2 : 0;
    }

    // 6. 天降神剑/陨星/业火/治愈光柱池
    for (let i = 0; i < PILLAR_POOL; i += 1) {
      const slot = pillarSlotsRef.current[i]!;
      const mesh = pillarRefs.current[i];
      const mat = kit.pillarMats[i]!;
      if (!mesh) continue;
      if (!slot.active) {
        if (mesh.visible) mesh.visible = false;
        continue;
      }
      slot.age += dt;
      const localT = slot.age - slot.delay;
      if (localT < 0) {
        mesh.visible = false;
        continue;
      }
      if (localT >= slot.duration) {
        slot.active = false;
        mesh.visible = false;
        continue;
      }
      const p = clamp01(localT / slot.duration);
      const env = pulseEnvelope(p, 0, 0.14, 0.58, 1.0);
      mesh.visible = true;
      mesh.position.set(slot.x, ARENA_DECK_Y + 0.04, slot.z);
      mesh.rotation.y = t * 4.5 + i;
      const rScale = slot.radius * (0.5 + env * 0.7);
      const hScale = slot.height * (slot.riseMode ? easeOutExpo(p) : 1.0);
      mesh.scale.set(rScale, hScale, rScale);
      mat.uniforms.uTime!.value = t;
      mat.uniforms.uOpacity!.value = env * 0.95;
    }

    // 7. 24fps 分形闪电链池
    const stepSeed = Math.floor(t * 24);
    for (let i = 0; i < LIGHTNING_POOL; i += 1) {
      const slot = lightningSlotsRef.current[i]!;
      const strip = kit.lightnings[i]!;
      const mat = kit.lightningMats[i]!;
      if (!slot.active) {
        if (strip.mesh.visible) strip.mesh.visible = false;
        continue;
      }
      slot.age += dt;
      const localT = slot.age - slot.delay;
      if (localT < 0) {
        strip.mesh.visible = false;
        continue;
      }
      if (localT >= slot.duration) {
        slot.active = false;
        strip.mesh.visible = false;
        continue;
      }
      const p = clamp01(localT / slot.duration);
      const env = pulseEnvelope(p, 0, 0.08, 0.55, 1.0);
      strip.update(slot.start, slot.end, {
        cameraPos: state.camera.position,
        seed: stepSeed + slot.seedOffset,
        jitter: slot.jitter,
        widthStart: slot.width * env,
        widthEnd: slot.width * 0.4 * env,
      });
      mat.uniforms.uTime!.value = t;
      mat.uniforms.uOpacity!.value = env;
      mat.uniforms.uDissolve!.value = 0;
    }

    // 8. 实例化晶碎/火星/花瓣粒子池（1 DrawCall）
    const shardMesh = shardMeshRef.current;
    if (shardMesh) {
      let dirty = false;
      for (let i = 0; i < SHARD_POOL; i += 1) {
        const s = shardSlotsRef.current[i]!;
        if (!s.active) {
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          shardMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        s.age += dt;
        const localT = s.age - s.delay;
        if (localT < 0) {
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          shardMesh.setMatrixAt(i, dummy.matrix);
          continue;
        }
        if (localT >= s.duration) {
          s.active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0);
          dummy.updateMatrix();
          shardMesh.setMatrixAt(i, dummy.matrix);
          dirty = true;
          continue;
        }
        const p = clamp01(localT / s.duration);
        const curX = s.x + s.vx * localT;
        const curY = s.y + s.vy * localT - 3.6 * localT * localT;
        const curZ = s.z + s.vz * localT;
        dummy.position.set(curX, Math.max(ARENA_DECK_Y + 0.05, curY), curZ);
        dummy.rotation.set(localT * s.spin, localT * s.spin * 0.7, 0);
        dummy.scale.setScalar(s.scale * (1 - p * 0.85));
        dummy.updateMatrix();
        shardMesh.setMatrixAt(i, dummy.matrix);
        shardMesh.setColorAt(i, s.color);
        dirty = true;
      }
      if (dirty) {
        shardMesh.instanceMatrix.needsUpdate = true;
        if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;
      }
    }

    // 9. 战报飘字池
    for (let i = 0; i < CALLOUT_POOL; i += 1) {
      const slot = calloutSlotsRef.current[i]!;
      const sprite = calloutSpritesRef.current[i];
      const item = kit.calloutItems[i]!;
      if (!sprite) continue;
      if (!slot.active) {
        if (sprite.visible) sprite.visible = false;
        continue;
      }
      slot.age += dt;
      const localT = slot.age - slot.delay;
      if (localT < 0) {
        sprite.visible = false;
        continue;
      }
      if (localT >= slot.duration) {
        slot.active = false;
        sprite.visible = false;
        continue;
      }
      const p = clamp01(localT / slot.duration);
      const pop = p < 0.16 ? 0.6 + easeOutExpo(p / 0.16) * 0.65 : 1.25 - (p - 0.16) * 0.25;
      sprite.visible = true;
      sprite.position.set(slot.x, slot.y + easeOutExpo(p) * 1.15, slot.z);
      const baseW = slot.emphasize ? 2.65 : 2.05;
      const baseH = slot.emphasize ? 0.75 : 0.58;
      sprite.scale.set(baseW * pop, baseH * pop, 1);
      item.material.opacity = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
    }

    void UP_AXIS;
    } catch (error) {
      // 特效帧内任何异常（缺粒子、坏 Shader、异常场景图）都只停用特效更新，绝不影响战斗节拍与结算。
      vfxRuntimeFailedRef.current = true;
      console.warn('[BattleVfxLayer] 特效更新异常，已仅停用本场特效更新，不影响战斗流程与结算：', error);
      try {
        proFxPlayer.dispose();
      } catch {
        // dispose 失败不应继续向外冒泡。
      }
    }
  });

  return (
    <group name="battle-vfx-layer">
      {/* 开源 three.quarks 高性能粒子批处理渲染器 */}
      <primitive object={kit.quarksBatch} />
      <primitive object={kit.quarksBurst.emitter} />
      {/* 极坐标流场地面旋涡 */}
      <mesh
        ref={vortexRef}
        visible={false}
        geometry={kit.vortexGeo}
        material={kit.vortexMat}
        renderOrder={11}
        frustumCulled={false}
        dispose={null}
      />

      {/* 地面 SDF 阵法印记 */}
      <mesh
        ref={sigilRef}
        visible={false}
        geometry={kit.sigilGeo}
        material={kit.sigilMat}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={10}
        frustumCulled={false}
        dispose={null}
      />

      {/* 原版烘焙 3D 战斗特效 → 现代 Pro 级 Shader 渲染层 */}
      <primitive object={proFxPlayer.group} />
      {/* 原版 2D 粒子贴图 → 现代国风仙侠风格化冲击波/八卦阵脉冲池 */}
      <primitive object={kit.pulsePlayer.group} />

      {/* 菲涅尔能量盾/治愈穹顶 */}
      <mesh
        ref={domeRef}
        visible={false}
        geometry={kit.domeGeo}
        material={kit.domeMat}
        renderOrder={14}
        frustumCulled={false}
        dispose={null}
      />

      {/* 书法能量刀气弧光池 */}
      {kit.slashMats.map((mat, idx) => (
        <mesh
          key={`slash-${idx}`}
          ref={(el) => {
            slashRefs.current[idx] = el;
          }}
          visible={false}
          geometry={kit.arcGeo}
          material={mat}
          renderOrder={15}
          frustumCulled={false}
          dispose={null}
        />
      ))}

      {/* 贯通光束 + 螺旋枪气池 */}
      {kit.beamMats.map((mat, idx) => (
        <group key={`beam-${idx}`}>
          <mesh
            ref={(el) => {
              beamCoreRefs.current[idx] = el;
            }}
            visible={false}
            geometry={kit.beamGeo}
            material={mat}
            renderOrder={15}
            frustumCulled={false}
            dispose={null}
          />
          <mesh
            ref={(el) => {
              beamHelixRefs.current[idx] = el;
            }}
            visible={false}
            geometry={kit.helixGeo}
            material={mat}
            renderOrder={16}
            frustumCulled={false}
            dispose={null}
          />
        </group>
      ))}

      {/* 天降神剑/陨星/业火/治愈光柱池 */}
      {kit.pillarMats.map((mat, idx) => (
        <mesh
          key={`pillar-${idx}`}
          ref={(el) => {
            pillarRefs.current[idx] = el;
          }}
          visible={false}
          geometry={kit.pillarGeo}
          material={mat}
          renderOrder={14}
          frustumCulled={false}
          dispose={null}
        />
      ))}

      {/* 24fps 分形闪电链池 */}
      {kit.lightnings.map((strip, idx) => (
        <primitive key={`lightning-${idx}`} object={strip.mesh} renderOrder={17} />
      ))}

      {/* 晶碎/火星/花瓣实例化粒子池 */}
      <instancedMesh
        ref={shardMeshRef}
        args={[kit.shardGeo, kit.shardMat, SHARD_POOL]}
        renderOrder={18}
        frustumCulled={false}
        dispose={null}
      />

      {/* 战报悬浮飘字池 */}
      {kit.calloutItems.map((item, idx) => (
        <sprite
          key={`callout-${idx}`}
          ref={(el) => {
            calloutSpritesRef.current[idx] = el;
          }}
          visible={false}
          material={item.material}
          renderOrder={30}
        />
      ))}
    </group>
  );
});
