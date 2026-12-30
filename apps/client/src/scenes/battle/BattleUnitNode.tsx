import { memo, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  AnimationAction,
  AnimationMixer,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LinearFilter,
  LoopOnce,
  LoopRepeat,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
} from 'three';
import { DEFAULT_MAIN_HERO_FORM_ID, type SpiritActionFrame, type TurnActionFrame } from '@js/shared';
import { getHeroQualityMeta } from '../../assets/hero-visuals';
import type { BattleSharedGeometries } from './battle-geometries';
import { BATTLE_PEDESTAL_EMISSIVE_BASE } from './battle-perf-constants';
import { drawOverheadCanvas, type BattleTextureManager } from './battle-textures';
import {
  ARENA_DECK_Y,
  slotToBattleWorldPosition,
  type BattleUnitFrameState,
} from './battle-timeline';
import { computeGlbActionTimeScale } from './hero3d/hero3d-animator';
import { getHero3DBlueprint } from './hero3d/hero3d-blueprints';
import { buildHero3DRig } from './hero3d/Hero3DModelFactory';
import { acquireClonedHeroGlb, type LoadedHeroGlb } from './hero3d/HeroGlbCache';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { usePlayerStore } from '../../stores/player-store';

export interface PlaybackClockState {
  actionIndex: number;
  triggerToken: number;
  age: number;
  activeAction: TurnActionFrame | null;
  activeSpiritAction: SpiritActionFrame | null;
  unitPositions: Record<string, readonly [number, number, number]>;
}

export interface BattleUnitNodeProps {
  unit: BattleUnitFrameState;
  templateId: string;
  geometries: BattleSharedGeometries;
  textureManager: BattleTextureManager;
  clockRef: MutableRefObject<PlaybackClockState>;
  isActing: boolean;
  isTargeted: boolean;
  auraMeshRef: MutableRefObject<InstancedMesh | null>;
  shadowMeshRef: MutableRefObject<InstancedMesh | null>;
  pedestalMeshRef: MutableRefObject<InstancedMesh | null>;
  haloMeshRef: MutableRefObject<InstancedMesh | null> | null;
  haloSlot: number;
  unitIndex: number;
}

const WHITE_FLASH_HEX = '#ffffff';
const CRIT_FLASH_HEX = '#ffe070';
const DOT_FLASH_HEX = '#c084fc';
const HEAL_FLASH_HEX = '#5effad';
const FLASH_INTENSITY_STEP = 0.15;
const MAX_FLASH_STEP = 9;

interface UnitMeshMaterialSlot {
  mesh: Mesh;
  base: Material | Material[];
  appliedKey: string;
}

const flashVariantCache = new WeakMap<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();

/** 闪光变体按「基材质 + 颜色 + 离散强度档」全场共享，避免每单位 clone/dispose 整套 PBR 材质。 */
function resolveFlashMaterial(
  base: MeshStandardMaterial,
  colorHex: string,
  step: number,
): MeshStandardMaterial {
  if (step <= 0) return base;
  let variants = flashVariantCache.get(base);
  if (!variants) {
    variants = new Map();
    flashVariantCache.set(base, variants);
  }
  const key = `${colorHex}|${step}`;
  let variant = variants.get(key);
  if (!variant) {
    variant = base.clone();
    variant.emissive.set(colorHex);
    variant.emissiveIntensity = step * FLASH_INTENSITY_STEP;
    variant.onBeforeCompile = base.onBeforeCompile;
    variant.customProgramCacheKey = base.customProgramCacheKey;
    variants.set(key, variant);
  }
  return variant;
}

function applyUnitMaterialFlash(slots: UnitMeshMaterialSlot[], colorHex: string, step: number): void {
  const nextKey = step <= 0 ? '0' : `${colorHex}|${step}`;
  for (const slot of slots) {
    if (slot.appliedKey === nextKey) continue;
    slot.appliedKey = nextKey;
    if (step <= 0) {
      slot.mesh.material = slot.base;
      continue;
    }
    if (Array.isArray(slot.base)) {
      slot.mesh.material = slot.base.map((mat) =>
        mat instanceof MeshStandardMaterial ? resolveFlashMaterial(mat, colorHex, step) : mat,
      );
    } else if (slot.base instanceof MeshStandardMaterial) {
      slot.mesh.material = resolveFlashMaterial(slot.base, colorHex, step);
    }
  }
}

interface SharedUnitStatusAssets {
  shieldSphereGeo: IcosahedronGeometry;
  buffRingGeo: TorusGeometry;
  debuffRingGeo: TorusGeometry;
  shieldMat: MeshBasicMaterial;
  shieldInnerMat: MeshBasicMaterial;
  buffMat: MeshBasicMaterial;
  debuffMat: MeshBasicMaterial;
  stunMat: MeshBasicMaterial;
}

let sharedUnitStatusAssets: SharedUnitStatusAssets | null = null;

/** 全场所有 BattleUnitNode 共享 3 个状态几何与 5 个状态材质，消除每单位重复实例化与 GPU 缓冲分配。 */
function getSharedUnitStatusAssets(): SharedUnitStatusAssets {
  if (sharedUnitStatusAssets) return sharedUnitStatusAssets;
  sharedUnitStatusAssets = {
    shieldSphereGeo: new IcosahedronGeometry(1.16, 1),
    buffRingGeo: new TorusGeometry(0.84, 0.032, 6, 24),
    debuffRingGeo: new TorusGeometry(0.76, 0.042, 5, 16),
    shieldMat: new MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.34,
      wireframe: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    shieldInnerMat: new MeshBasicMaterial({
      color: '#0ea5e9',
      transparent: true,
      opacity: 0.14,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      forceSinglePass: true,
    }),
    buffMat: new MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.78,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    debuffMat: new MeshBasicMaterial({
      color: '#c026d3',
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
    stunMat: new MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }),
  };
  return sharedUnitStatusAssets;
}

/** 单帧头顶血条残影 Canvas 上传配额，防止 AOE 命中 5–9 名单位时同帧批量触发 texImage2D 造成卡顿尖峰。 */
let lastOverheadUploadFrame = -1;
let overheadUploadsThisFrame = 0;
const MAX_OVERHEAD_UPLOADS_PER_FRAME = 2;

function tryConsumeOverheadUploadSlot(elapsedTime: number): boolean {
  const frameBucket = Math.floor(elapsedTime * 60);
  if (frameBucket !== lastOverheadUploadFrame) {
    lastOverheadUploadFrame = frameBucket;
    overheadUploadsThisFrame = 0;
  }
  if (overheadUploadsThisFrame >= MAX_OVERHEAD_UPLOADS_PER_FRAME) return false;
  overheadUploadsThisFrame += 1;
  return true;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp01(t);
  return 1 - u * u * u;
}

/**
 * 真·高精 3D 骨骼动画武将战斗节点（Hunyuan3D-2 + Blender 绑定骨骼 .glb）：
 * - 通过 GLTFLoader + SkeletonUtils.clone 加载独立带 PBR 贴图与人形骨骼的 .glb 角色；
 * - 使用 THREE.AnimationMixer 驱动 5 条独立骨骼动画（idle / attack / ultimate / hit / die）；
 * - 品阶专属竖直背光神环（RED / GOD 专属）+ 清晰可辨的 3D 持续护盾/Buff/Debuff/眩晕特效。
 */
export const BattleUnitNode = memo(function BattleUnitNode({
  unit,
  templateId,
  geometries,
  clockRef,
  isActing,
  isTargeted,
  auraMeshRef,
  shadowMeshRef,
  pedestalMeshRef,
  haloMeshRef,
  haloSlot,
  unitIndex,
}: BattleUnitNodeProps) {
  const bp = useMemo(() => getHero3DBlueprint(templateId), [templateId]);
  const ultFlashHex = useMemo(
    () => (typeof bp.palette.glow === 'string' ? bp.palette.glow : `#${new Color(bp.palette.glow).getHexString()}`),
    [bp.palette.glow],
  );
  const qualityMeta = useMemo(() => getHeroQualityMeta(bp.quality), [bp.quality]);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const mainHeroFormId = usePlayerStore((s) => s.snapshot?.player?.mainHeroFormId ?? DEFAULT_MAIN_HERO_FORM_ID);
  const visualTemplateId = resolveHeroVisualId(templateId, heroGender);
  const effectiveFormId =
    visualTemplateId === 'hero_main' || visualTemplateId === 'hero_main_female'
      ? mainHeroFormId
      : null;

  const [loadedGlb, setLoadedGlb] = useState<LoadedHeroGlb | null>(null);
  const [glbUnavailable, setGlbUnavailable] = useState(false);
  const mixerRef = useRef<AnimationMixer | null>(null);
  const actionsRef = useRef<Record<string, AnimationAction>>({});
  const currentClipRef = useRef<string>('idle');
  const meshMatSlotsRef = useRef<UnitMeshMaterialSlot[]>([]);

  useEffect(() => {
    let active = true;
    setLoadedGlb(null);
    setGlbUnavailable(false);
    void acquireClonedHeroGlb(visualTemplateId, { mainHeroFormId: effectiveFormId }).then((res) => {
      if (!active) return;
      if (!res) {
        // 专属 GLB 缺席：退回程序化关节占位模型，保证战斗站位/动作节奏仍可读，绝不借用他人模型。
        setGlbUnavailable(true);
        return;
      }
      // 记录网格与共享基材质引用：闪光时按离散档位切换到共享变体，平时零材质克隆/零 uniform 写入
      const slots: UnitMeshMaterialSlot[] = [];
      res.scene.traverse((obj) => {
        if (!(obj instanceof Mesh) || !obj.material) return;
        const mat = obj.material;
        if (Array.isArray(mat)) {
          if (mat.some((entry) => entry instanceof MeshStandardMaterial)) {
            slots.push({ mesh: obj, base: mat, appliedKey: '0' });
          }
        } else if (mat instanceof MeshStandardMaterial) {
          slots.push({ mesh: obj, base: mat, appliedKey: '0' });
        }
      });
      meshMatSlotsRef.current = slots;

      const mixer = new AnimationMixer(res.scene);
      const map: Record<string, AnimationAction> = {};
      const clipByName = new Map(res.animations.map((clip) => [clip.name, clip] as const));
      for (const logical of ['idle', 'attack', 'hit', 'ultimate', 'die'] as const) {
        const clipName = res.actionClipNames[logical];
        const clip = clipName ? clipByName.get(clipName) : undefined;
        if (!clip) continue;
        const key = logical;
        const act = mixer.clipAction(clip);
        if (key === 'idle') {
          act.setLoop(LoopRepeat, Infinity);
        } else {
          act.setLoop(LoopOnce, 1);
          act.clampWhenFinished = key === 'die';
          // 按原版 clip 时长与武将 AttackPoseKind 节奏自动匹配倍速，避免 36–49 骨高帧长/短动画滑步
          act.timeScale = computeGlbActionTimeScale(key, clip.duration, bp.attackPose);
        }
        map[key] = act;
      }
      mixerRef.current = mixer;
      actionsRef.current = map;
      currentClipRef.current = 'idle';
      map.idle?.reset().play();
      setLoadedGlb(res);
    });
    return () => {
      active = false;
      const mixer = mixerRef.current;
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(mixer.getRoot());
      }
      mixerRef.current = null;
      actionsRef.current = {};
      meshMatSlotsRef.current = [];
    };
  }, [visualTemplateId, effectiveFormId, bp.attackPose]);

  const fallbackRig = useMemo(() => {
    if (!glbUnavailable) return null;
    try {
      return buildHero3DRig(bp);
    } catch (error) {
      console.warn('[BattleUnitNode] 程序化兜底模型构建失败，仅保留底座与战斗数值：', error);
      return null;
    }
  }, [glbUnavailable, bp]);

  useEffect(
    () => () => {
      fallbackRig?.dispose();
    },
    [fallbackRig],
  );

  const homePos = useMemo(
    () => slotToBattleWorldPosition(unit.side, unit.slot, unit.gridRow, unit.gridCol),
    [unit.side, unit.slot, unit.gridRow, unit.gridCol],
  );
  const facingDir = unit.side === 'PLAYER' ? 1 : -1;
  const baseYaw = unit.side === 'PLAYER' ? Math.PI / 2 : -Math.PI / 2;

  const statusAssets = useMemo(() => getSharedUnitStatusAssets(), []);

  const overheadBundle = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 288;
    canvas.height = 104;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    const material = new SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    return { canvas, texture, material };
  }, []);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        if (overheadBundle) {
          overheadBundle.material.dispose();
          overheadBundle.texture.dispose();
        }
      }, 0);
    };
  }, [overheadBundle]);

  const displayHpRef = useRef(unit.hp);
  const lastRedrawAgeRef = useRef(0);
  const pendingOverheadRedrawRef = useRef(true);
  const latestDisplayRef = useRef({ unit, isActing, isTargeted });
  latestDisplayRef.current = { unit, isActing, isTargeted };

  useEffect(() => {
    if (!overheadBundle) return;
    if (unit.hp >= displayHpRef.current) displayHpRef.current = unit.hp;
    pendingOverheadRedrawRef.current = true;
  }, [overheadBundle, unit, isActing, isTargeted]);

  const rootRef = useRef<Group>(null);
  const modelWrapRef = useRef<Group>(null);
  const shieldGroupRef = useRef<Group>(null);
  const buffGroupRef = useRef<Group>(null);
  const debuffGroupRef = useRef<Group>(null);
  const stunGroupRef = useRef<Group>(null);
  const overheadSpriteRef = useRef<Sprite>(null);
  const auraDummy = useMemo(() => new Object3D(), []);
  const auraColorScratch = useMemo(() => new Color(), []);
  // 品阶底座的自发光色 = 品阶环色 × 旧版强度（共享材质 emissive 为白色基准强度，乘进实例色）。
  const pedestalTint = useMemo(() => {
    const intensity = bp.quality === 'GOD' ? 0.44 : bp.quality === 'RED' ? 0.32 : 0.2;
    return new Color(qualityMeta.ringHex).multiplyScalar(intensity / BATTLE_PEDESTAL_EMISSIVE_BASE);
  }, [bp.quality, qualityMeta.ringHex]);
  const pedestalTintRef = useRef<{ mesh: InstancedMesh; unitIndex: number; tint: Color } | null>(null);
  const haloRootDummy = useMemo(() => new Object3D(), []);
  const haloLocalDummy = useMemo(() => new Object3D(), []);
  const haloWriteMatrix = useMemo(() => new Matrix4(), []);
  const lastBaseTransformRef = useRef<{
    shadowMesh: InstancedMesh | null;
    pedestalMesh: InstancedMesh | null;
    unitIndex: number;
    x: number;
    y: number;
    z: number;
    hidden: boolean;
  } | null>(null);
  const lastAuraHiddenRef = useRef(false);
  const lastHaloHiddenRef = useRef(false);
  const deathBlendRef = useRef(unit.alive ? 0 : 1);
  const prevActionKeyRef = useRef(-999);
  const triggeredHitTokenRef = useRef(-999);

  const playClip = (name: string) => {
    const acts = actionsRef.current;
    const resolvedKey = acts[name] ? name : 'idle';
    const next = acts[resolvedKey];
    if (!next) return;
    if (currentClipRef.current === resolvedKey && resolvedKey === 'idle') return;
    const prev = acts[currentClipRef.current];
    if (prev && prev !== next) prev.fadeOut(0.12);
    next.reset().fadeIn(0.1).play();
    currentClipRef.current = resolvedKey;
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const clock = clockRef.current;
    const age = clock.age;
    const action = clock.activeAction;
    const spiritAction = clock.activeSpiritAction;
    const currentState = latestDisplayRef.current;
    const currentUnit = currentState.unit;

    mixerRef.current?.update(dt);

    if (overheadBundle && pendingOverheadRedrawRef.current && tryConsumeOverheadUploadSlot(t)) {
      pendingOverheadRedrawRef.current = false;
      if (currentUnit.hp >= displayHpRef.current) displayHpRef.current = currentUnit.hp;
      lastRedrawAgeRef.current = t;
      drawOverheadCanvas(overheadBundle.canvas, {
        unit: currentUnit,
        displayHp: displayHpRef.current,
        isActing: currentState.isActing,
        isTargeted: currentState.isTargeted,
      });
      overheadBundle.texture.needsUpdate = true;
    }

    let hasDamage = false;
    let hasCrit = false;
    let hasDodge = false;
    let hasHeal = false;
    let hasDot = false;
    let hasStunSkipped = false;

    if (action || spiritAction) {
      for (const ev of action?.events ?? spiritAction?.events ?? []) {
        if (ev.kind === 'DAMAGE' && ev.targetId === currentUnit.id) {
          hasDamage = true;
          if (ev.critical) hasCrit = true;
        } else if (ev.kind === 'DODGE' && ev.targetId === currentUnit.id) {
          hasDodge = true;
        } else if ((ev.kind === 'HEAL' || ev.kind === 'HOT') && ev.targetId === currentUnit.id) {
          hasHeal = true;
        } else if (ev.kind === 'DOT' && ev.targetId === currentUnit.id) {
          hasDot = true;
        } else if (ev.kind === 'STUN_SKIPPED' && ev.actorId === currentUnit.id) {
          hasStunSkipped = true;
        }
      }
    }

    const isActorNow = Boolean(
      action &&
      action.actorId === currentUnit.id &&
      (action.actionType === 'NORMAL_ATTACK' || action.actionType === 'ULTIMATE_SKILL'),
    );
    const isUltNow = Boolean(isActorNow && action?.actionType === 'ULTIMATE_SKILL');

    // 动作帧切换时触发对应骨骼 AnimationClip
    if (prevActionKeyRef.current !== clock.triggerToken) {
      prevActionKeyRef.current = clock.triggerToken;
      lastRedrawAgeRef.current = 0;
      if (!currentUnit.alive) {
        playClip('die');
      } else if (isUltNow) {
        playClip('ultimate');
      } else if (isActorNow) {
        playClip('attack');
      }
    }

    const hitStart = action?.actionType === 'ULTIMATE_SKILL' ? 0.26 : 0.16;
    const hitAge = age - hitStart;
    if (currentUnit.alive && hasDamage && hitAge >= 0 && triggeredHitTokenRef.current !== clock.triggerToken) {
      triggeredHitTokenRef.current = clock.triggerToken;
      playClip('hit');
    }

    // 招式播完自动丝滑过渡回 idle
    if (currentUnit.alive) {
      const curAct = actionsRef.current[currentClipRef.current];
      if (currentClipRef.current !== 'idle' && curAct && !curAct.isRunning()) {
        playClip('idle');
      }
    } else if (currentClipRef.current !== 'die') {
      playClip('die');
    }

    // 血条缓动残影（错峰节流 + 单帧上传配额，避免 AOE 多目标同帧上传阻塞）
    if (overheadBundle && currentUnit.alive && displayHpRef.current > currentUnit.hp + 0.5) {
      displayHpRef.current += (currentUnit.hp - displayHpRef.current) * Math.min(1, dt * 6.5);
      if (Math.abs(displayHpRef.current - currentUnit.hp) <= 0.8) displayHpRef.current = currentUnit.hp;
      const staggerInterval = 0.085 + (unitIndex % 3) * 0.015;
      const reachedEnd = displayHpRef.current === currentUnit.hp;
      if ((t - lastRedrawAgeRef.current > staggerInterval || reachedEnd) && tryConsumeOverheadUploadSlot(t)) {
        lastRedrawAgeRef.current = t;
        drawOverheadCanvas(overheadBundle.canvas, {
          unit: currentUnit,
          displayHp: displayHpRef.current,
          isActing: currentState.isActing,
          isTargeted: currentState.isTargeted,
        });
        overheadBundle.texture.needsUpdate = true;
      }
    }

    const targetDead = currentUnit.alive ? 0 : 1;
    deathBlendRef.current += (targetDead - deathBlendRef.current) * Math.min(1, dt * 6.0);
    const deadFactor = deathBlendRef.current;

    // 冲锋位移与面向目标
    let offsetX = 0;
    let offsetZ = 0;
    let dynamicYaw = baseYaw;
    if (isActorNow && action) {
      const firstTargetId = action.targetIds[0];
      const targetPos = firstTargetId ? clock.unitPositions[firstTargetId] : undefined;
      if (targetPos) {
        const toX = targetPos[0] - homePos[0];
        const toZ = targetPos[2] - homePos[2];
        const dist = Math.hypot(toX, toZ);
        if (dist > 0.2) dynamicYaw = Math.atan2(toX, toZ);
        const dashDist = bp.isMelee ? Math.max(0, dist - 1.55) : 0.32;
        const dx = dist > 0.01 ? (toX / dist) * dashDist : facingDir * 1.6;
        const dz = dist > 0.01 ? (toZ / dist) * dashDist : 0;
        const dur = isUltNow ? 0.95 : 0.62;
        const p = clamp01(age / dur);
        let dashWeight = 0;
        if (p < 0.26) dashWeight = easeOutCubic(p / 0.26);
        else if (p < 0.68) dashWeight = 1;
        else dashWeight = 1 - easeOutCubic((p - 0.68) / 0.32);
        offsetX += dx * dashWeight;
        offsetZ += dz * dashWeight;
      }
    }

    // 受击击退、闪白与闪避
    let flashIntensity = 0;
    let flashColorHex = WHITE_FLASH_HEX;
    if (hasDamage && hitAge >= 0 && hitAge < 0.42) {
      const decay = Math.exp(-hitAge * 8.5);
      offsetX -= facingDir * (hasCrit ? 0.5 : 0.26) * decay;
      offsetZ += Math.sin(hitAge * 58) * (hasCrit ? 0.14 : 0.08) * decay;
      if (hitAge < 0.18) {
        flashIntensity = (1 - hitAge / 0.18) * (hasCrit ? 1.35 : 0.85);
        flashColorHex = hasCrit ? CRIT_FLASH_HEX : WHITE_FLASH_HEX;
      }
    } else if (hasDot && age < 0.45) {
      flashIntensity = Math.exp(-age * 7) * 0.78;
      flashColorHex = DOT_FLASH_HEX;
    } else if (hasHeal && age < 0.48) {
      flashIntensity = (1 - age / 0.48) * 0.65;
      flashColorHex = HEAL_FLASH_HEX;
    }

    if (hasDodge && age >= 0.14 && age < 0.56) {
      const dp = (age - 0.14) / 0.42;
      offsetZ += Math.sin(dp * Math.PI) * 0.85 * (currentUnit.slot % 2 === 0 ? 1 : -1);
    }

    let flashHex = flashColorHex;
    if (isUltNow && age < 0.68) {
      flashHex = ultFlashHex;
      flashIntensity = Math.max(flashIntensity, 0.38 * Math.sin(clamp01(age / 0.68) * Math.PI));
    }
    if (flashIntensity > 0.02) {
      const flashStep = Math.min(
        MAX_FLASH_STEP,
        Math.max(1, Math.round(flashIntensity / FLASH_INTENSITY_STEP)),
      );
      applyUnitMaterialFlash(meshMatSlotsRef.current, flashHex, flashStep);
    } else {
      applyUnitMaterialFlash(meshMatSlotsRef.current, flashHex, 0);
    }

    if (rootRef.current) {
      rootRef.current.position.set(homePos[0] + offsetX, homePos[1], homePos[2] + offsetZ);
      rootRef.current.rotation.set(0, dynamicYaw, 0);
      rootRef.current.visible = deadFactor < 0.96;
    }

    if (shieldGroupRef.current) {
      const show = currentUnit.alive && currentUnit.hasShield;
      shieldGroupRef.current.visible = show;
      if (show) {
        shieldGroupRef.current.rotation.y = t * 1.2;
        shieldGroupRef.current.rotation.x = Math.sin(t * 1.5) * 0.14;
      }
    }

    if (buffGroupRef.current) {
      const show = currentUnit.alive && currentUnit.hasPositiveBuff;
      buffGroupRef.current.visible = show;
      if (show) {
        const cycle = (t * 0.9) % 1.2;
        const pulse = Math.sin((cycle / 1.2) * Math.PI);
        buffGroupRef.current.rotation.y = t * 2.5;
        buffGroupRef.current.position.y = 0.45 + cycle;
        buffGroupRef.current.scale.setScalar(0.86 + pulse * 0.2);
      }
    }

    if (debuffGroupRef.current) {
      const show = currentUnit.alive && currentUnit.hasNegativeBuff;
      debuffGroupRef.current.visible = show;
      if (show) {
        debuffGroupRef.current.rotation.y = -t * 3.0;
        debuffGroupRef.current.rotation.z = Math.sin(t * 4) * 0.16;
      }
    }

    if (stunGroupRef.current) {
      const show = currentUnit.alive && (currentUnit.isStunned || (hasStunSkipped && age < 0.65));
      stunGroupRef.current.visible = show;
      if (show) {
        stunGroupRef.current.rotation.y = t * 4.8;
        stunGroupRef.current.position.y = 2.28 + Math.sin(t * 4) * 0.05;
      }
    }

    if (overheadSpriteRef.current) {
      overheadSpriteRef.current.visible = currentUnit.alive;
      // 贴脸行动时微微抬高行动者血条，避免与受击目标血条重合
      overheadSpriteRef.current.position.y = isActorNow && bp.isMelee ? 2.72 : 2.38;
    }

    const auraMesh = auraMeshRef.current;
    if (auraMesh) {
      const dummy = auraDummy;
      if (currentUnit.alive) {
        lastAuraHiddenRef.current = false;
        const fullRage = currentUnit.rage >= currentUnit.maxRage;
        const pulse = 0.5 + 0.5 * Math.sin(t * (currentState.isActing || fullRage ? 5.2 : 2.2) + currentUnit.slot);
        let auraHex = currentUnit.side === 'PLAYER' ? '#38e8c6' : '#f87171';
        let auraOpacity = 0.34 + pulse * 0.14;
        let auraScale = 1.12;
        if (currentState.isActing) {
          auraHex = '#fde047';
          auraOpacity = 0.84;
          auraScale = 1.3 + pulse * 0.08;
        } else if (currentState.isTargeted) {
          auraHex = '#fb7185';
          auraOpacity = 0.86;
          auraScale = 1.26;
        } else if (fullRage) {
          auraHex = '#f59e0b';
          auraOpacity = 0.72;
          auraScale = 1.22;
        }
        dummy.position.set(homePos[0] + offsetX, ARENA_DECK_Y + 0.04, homePos[2] + offsetZ);
        dummy.rotation.set(-Math.PI / 2, 0, t * 0.45);
        dummy.scale.setScalar(auraScale);
        dummy.updateMatrix();
        auraMesh.setMatrixAt(unitIndex, dummy.matrix);
        auraColorScratch.set(auraHex).multiplyScalar(auraOpacity);
        auraMesh.setColorAt(unitIndex, auraColorScratch);
        auraMesh.instanceMatrix.needsUpdate = true;
        if (auraMesh.instanceColor) auraMesh.instanceColor.needsUpdate = true;
      } else if (!lastAuraHiddenRef.current) {
        lastAuraHiddenRef.current = true;
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        auraMesh.setMatrixAt(unitIndex, dummy.matrix);
        auraMesh.instanceMatrix.needsUpdate = true;
      }
    }

    // 全员接地软阴影 + 品阶鎏金底座：仅在坐标/显隐/槽位变化时写入矩阵并标脏，静止单位零上传。
    const hiddenBase = deadFactor >= 0.96;
    const shadowMesh = shadowMeshRef.current;
    const pedestalMesh = pedestalMeshRef.current;
    const worldX = homePos[0] + offsetX;
    const worldY = homePos[1];
    const worldZ = homePos[2] + offsetZ;
    const prevBase = lastBaseTransformRef.current;
    const baseDirty =
      !prevBase ||
      prevBase.shadowMesh !== shadowMesh ||
      prevBase.pedestalMesh !== pedestalMesh ||
      prevBase.unitIndex !== unitIndex ||
      prevBase.hidden !== hiddenBase ||
      (!hiddenBase &&
        (Math.abs(prevBase.x - worldX) > 1e-4 ||
          Math.abs(prevBase.y - worldY) > 1e-4 ||
          Math.abs(prevBase.z - worldZ) > 1e-4));

    if (baseDirty) {
      if (shadowMesh) {
        const dummy = auraDummy;
        if (hiddenBase) {
          dummy.position.set(0, -999, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0);
        } else {
          dummy.position.set(worldX, worldY + 0.02, worldZ);
          dummy.rotation.set(-Math.PI / 2, 0, 0);
          dummy.scale.setScalar(1);
        }
        dummy.updateMatrix();
        shadowMesh.setMatrixAt(unitIndex, dummy.matrix);
        shadowMesh.instanceMatrix.needsUpdate = true;
      }
      if (pedestalMesh) {
        const dummy = auraDummy;
        if (hiddenBase) {
          dummy.position.set(0, -999, 0);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0);
        } else {
          dummy.position.set(worldX, worldY + 0.05, worldZ);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1);
        }
        dummy.updateMatrix();
        pedestalMesh.setMatrixAt(unitIndex, dummy.matrix);
        pedestalMesh.instanceMatrix.needsUpdate = true;
      }
      lastBaseTransformRef.current = {
        shadowMesh,
        pedestalMesh,
        unitIndex,
        x: worldX,
        y: worldY,
        z: worldZ,
        hidden: hiddenBase,
      };
    }

    if (pedestalMesh && !hiddenBase) {
      const appliedTint = pedestalTintRef.current;
      if (
        !appliedTint ||
        appliedTint.mesh !== pedestalMesh ||
        appliedTint.unitIndex !== unitIndex ||
        appliedTint.tint !== pedestalTint
      ) {
        pedestalMesh.setColorAt(unitIndex, pedestalTint);
        if (pedestalMesh.instanceColor) pedestalMesh.instanceColor.needsUpdate = true;
        pedestalTintRef.current = { mesh: pedestalMesh, unitIndex, tint: pedestalTint };
      }
    }

    // 竖直悬浮于角色正后方的 RED / GOD 神环：写入 BattleStage 的共享实例网格（全队至多 2 次绘制）。
    const haloMesh = haloMeshRef?.current;
    if (haloMesh && haloSlot >= 0) {
      if (hiddenBase) {
        if (!lastHaloHiddenRef.current) {
          lastHaloHiddenRef.current = true;
          haloRootDummy.position.set(0, -999, 0);
          haloRootDummy.rotation.set(0, 0, 0);
          haloRootDummy.scale.setScalar(0);
          haloRootDummy.updateMatrix();
          haloMesh.setMatrixAt(haloSlot, haloRootDummy.matrix);
          haloMesh.instanceMatrix.needsUpdate = true;
        }
      } else {
        lastHaloHiddenRef.current = false;
        haloRootDummy.position.set(worldX, worldY, worldZ);
        haloRootDummy.rotation.set(0, dynamicYaw, 0);
        haloRootDummy.scale.setScalar(1);
        haloRootDummy.updateMatrix();
        haloLocalDummy.position.set(0, 1.38, -0.34);
        haloLocalDummy.rotation.set(0, 0, t * (bp.quality === 'GOD' ? 1.3 : 0.85));
        haloLocalDummy.scale.setScalar(1);
        haloLocalDummy.updateMatrix();
        haloWriteMatrix.multiplyMatrices(haloRootDummy.matrix, haloLocalDummy.matrix);
        haloMesh.setMatrixAt(haloSlot, haloWriteMatrix);
        haloMesh.instanceMatrix.needsUpdate = true;
      }
    }
  });

  return (
    <group
      ref={rootRef}
      name={`battle-unit-${unit.id}`}
      position={[homePos[0], homePos[1], homePos[2]]}
      rotation={[0, baseYaw, 0]}
    >
      {/* 真·高精 3D 骨骼动画角色模型（Hunyuan3D-2 + Blender 绑定骨骼） */}
      <group ref={modelWrapRef} position={[0, 0.1, 0]}>
        {loadedGlb ? (
          <primitive object={loadedGlb.scene} />
        ) : fallbackRig ? (
          <primitive object={fallbackRig.root} />
        ) : null}
      </group>

      {/* 持续 3D 护盾球壳 */}
      <group ref={shieldGroupRef} visible={false} position={[0, 1.1, 0]}>
        <mesh geometry={statusAssets.shieldSphereGeo} material={statusAssets.shieldMat} dispose={null} />
        <mesh geometry={statusAssets.shieldSphereGeo} material={statusAssets.shieldInnerMat} dispose={null} />
      </group>

      {/* 持续 3D 正面增益上升金环 */}
      <group ref={buffGroupRef} visible={false} position={[0, 0.5, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh geometry={statusAssets.buffRingGeo} material={statusAssets.buffMat} dispose={null} />
      </group>

      {/* 持续 3D 负面减益暗紫禁锢环 */}
      <group ref={debuffGroupRef} visible={false} position={[0, 0.96, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <mesh geometry={statusAssets.debuffRingGeo} material={statusAssets.debuffMat} dispose={null} />
      </group>

      {/* 眩晕旋转三金星环 */}
      <group ref={stunGroupRef} visible={false} position={[0, 2.28, 0]} rotation={[0.2, 0, 0.08]}>
        <mesh
          geometry={geometries.stunHaloRing}
          material={statusAssets.stunMat}
          rotation={[Math.PI / 2, 0, 0]}
          dispose={null}
        />
        {[0, 1, 2].map((idx) => {
          const angle = (idx / 3) * Math.PI * 2;
          return (
            <mesh
              key={idx}
              geometry={geometries.stunStar}
              material={statusAssets.stunMat}
              position={[Math.cos(angle) * 0.4, 0.04, Math.sin(angle) * 0.4]}
              dispose={null}
            />
          );
        })}
      </group>

      {/* 清晰加粗头顶血怒条 */}
      {overheadBundle && (
        <sprite
          ref={overheadSpriteRef}
          material={overheadBundle.material}
          position={[0, 2.38, 0]}
          scale={[1.82, 0.66, 1]}
          renderOrder={24}
        />
      )}
    </group>
  );
});
