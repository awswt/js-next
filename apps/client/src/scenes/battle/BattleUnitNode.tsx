import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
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

const WHITE_COLOR = new Color('#ffffff');
const CRIT_FLASH_COLOR = new Color('#ffe070');
const DOT_FLASH_COLOR = new Color('#c084fc');
const HEAL_FLASH_COLOR = new Color('#5effad');
const ZERO_COLOR = new Color('#000000');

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
export function BattleUnitNode({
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
  const meshMatsRef = useRef<MeshStandardMaterial[]>([]);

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
      // 收集实例专属 PBR 材质，用于受击闪白与绝技高光
      const mats: MeshStandardMaterial[] = [];
      res.scene.traverse((obj) => {
        if (obj instanceof Mesh) {
          if (Array.isArray(obj.material)) {
            obj.material = obj.material.map((m) => m.clone());
            for (const m of obj.material) {
              if (m instanceof MeshStandardMaterial) mats.push(m);
            }
          } else if (obj.material) {
            obj.material = obj.material.clone();
            if (obj.material instanceof MeshStandardMaterial) mats.push(obj.material);
          }
        }
      });
      meshMatsRef.current = mats;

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
      for (const m of meshMatsRef.current) m.dispose();
      meshMatsRef.current = [];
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

  const statusAssets = useMemo(() => {
    const shieldSphereGeo = new IcosahedronGeometry(1.16, 1);
    const buffRingGeo = new TorusGeometry(0.84, 0.032, 6, 24);
    const debuffRingGeo = new TorusGeometry(0.76, 0.042, 5, 16);
    const shieldMat = new MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.34,
      wireframe: true,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const shieldInnerMat = new MeshBasicMaterial({
      color: '#0ea5e9',
      transparent: true,
      opacity: 0.14,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      forceSinglePass: true,
    });
    const buffMat = new MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.85,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const debuffMat = new MeshBasicMaterial({
      color: '#c026d3',
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const stunMat = new MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    return {
      shieldSphereGeo,
      buffRingGeo,
      debuffRingGeo,
      shieldMat,
      shieldInnerMat,
      buffMat,
      debuffMat,
      stunMat,
    };
  }, []);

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
        statusAssets.shieldSphereGeo.dispose();
        statusAssets.buffRingGeo.dispose();
        statusAssets.debuffRingGeo.dispose();
        statusAssets.shieldMat.dispose();
        statusAssets.shieldInnerMat.dispose();
        statusAssets.buffMat.dispose();
        statusAssets.debuffMat.dispose();
        statusAssets.stunMat.dispose();
        if (overheadBundle) {
          overheadBundle.material.dispose();
          overheadBundle.texture.dispose();
        }
      }, 0);
    };
  }, [statusAssets, overheadBundle]);

  const displayHpRef = useRef(unit.hp);
  const lastRedrawAgeRef = useRef(0);
  const latestDisplayRef = useRef({ unit, isActing, isTargeted });
  latestDisplayRef.current = { unit, isActing, isTargeted };

  useEffect(() => {
    if (!overheadBundle) return;
    if (unit.hp >= displayHpRef.current) displayHpRef.current = unit.hp;
    drawOverheadCanvas(overheadBundle.canvas, {
      unit,
      displayHp: displayHpRef.current,
      isActing,
      isTargeted,
    });
    overheadBundle.texture.needsUpdate = true;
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

    // 血条缓动残影
    if (overheadBundle && currentUnit.alive && displayHpRef.current > currentUnit.hp + 0.5) {
      displayHpRef.current += (currentUnit.hp - displayHpRef.current) * Math.min(1, dt * 6.5);
      if (Math.abs(displayHpRef.current - currentUnit.hp) <= 0.8) displayHpRef.current = currentUnit.hp;
      if (t - lastRedrawAgeRef.current > 0.045 || displayHpRef.current === currentUnit.hp) {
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
    let flashColor = ZERO_COLOR;
    if (hasDamage && hitAge >= 0 && hitAge < 0.42) {
      const decay = Math.exp(-hitAge * 8.5);
      offsetX -= facingDir * (hasCrit ? 0.5 : 0.26) * decay;
      offsetZ += Math.sin(hitAge * 58) * (hasCrit ? 0.14 : 0.08) * decay;
      if (hitAge < 0.18) {
        flashIntensity = (1 - hitAge / 0.18) * (hasCrit ? 1.35 : 0.85);
        flashColor = hasCrit ? CRIT_FLASH_COLOR : WHITE_COLOR;
      }
    } else if (hasDot && age < 0.45) {
      flashIntensity = Math.exp(-age * 7) * 0.78;
      flashColor = DOT_FLASH_COLOR;
    } else if (hasHeal && age < 0.48) {
      flashIntensity = (1 - age / 0.48) * 0.65;
      flashColor = HEAL_FLASH_COLOR;
    }

    if (hasDodge && age >= 0.14 && age < 0.56) {
      const dp = (age - 0.14) / 0.42;
      offsetZ += Math.sin(dp * Math.PI) * 0.85 * (currentUnit.slot % 2 === 0 ? 1 : -1);
    }

    for (const mat of meshMatsRef.current) {
      if (isUltNow && age < 0.68) {
        mat.emissive.set(bp.palette.glow);
        mat.emissiveIntensity = Math.max(flashIntensity, 0.38 * Math.sin(clamp01(age / 0.68) * Math.PI));
      } else if (flashIntensity > 0.02) {
        mat.emissive.copy(flashColor);
        mat.emissiveIntensity = flashIntensity;
      } else {
        mat.emissive.copy(ZERO_COLOR);
        mat.emissiveIntensity = 0;
      }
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
        buffGroupRef.current.rotation.y = t * 2.5;
        buffGroupRef.current.position.y = 0.45 + ((t * 0.9) % 1.2);
        statusAssets.buffMat.opacity = 0.85 * Math.sin((((t * 0.9) % 1.2) / 1.2) * Math.PI);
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
        const fullRage = currentUnit.rage >= currentUnit.maxRage;
        const pulse = 0.5 + 0.5 * Math.sin(t * (isActing || fullRage ? 5.2 : 2.2) + currentUnit.slot);
        let auraHex = currentUnit.side === 'PLAYER' ? '#38e8c6' : '#f87171';
        let auraOpacity = 0.34 + pulse * 0.14;
        let auraScale = 1.12;
        if (isActing) {
          auraHex = '#fde047';
          auraOpacity = 0.84;
          auraScale = 1.3 + pulse * 0.08;
        } else if (isTargeted) {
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
      } else {
        dummy.position.set(0, -999, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        auraMesh.setMatrixAt(unitIndex, dummy.matrix);
      }
      auraMesh.instanceMatrix.needsUpdate = true;
      if (auraMesh.instanceColor) auraMesh.instanceColor.needsUpdate = true;
    }

    // 全员接地软阴影 + 品阶鎏金底座：写入 BattleStage 共享的 InstancedMesh（2 次绘制覆盖全队）。
    const hiddenBase = deadFactor >= 0.96;
    const shadowMesh = shadowMeshRef.current;
    if (shadowMesh) {
      const dummy = auraDummy;
      if (hiddenBase) {
        dummy.position.set(0, -999, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
      } else {
        dummy.position.set(homePos[0] + offsetX, homePos[1] + 0.02, homePos[2] + offsetZ);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.setScalar(1);
      }
      dummy.updateMatrix();
      shadowMesh.setMatrixAt(unitIndex, dummy.matrix);
      shadowMesh.instanceMatrix.needsUpdate = true;
    }
    const pedestalMesh = pedestalMeshRef.current;
    if (pedestalMesh) {
      const dummy = auraDummy;
      if (hiddenBase) {
        dummy.position.set(0, -999, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
      } else {
        dummy.position.set(homePos[0] + offsetX, homePos[1] + 0.05, homePos[2] + offsetZ);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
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
      dummy.updateMatrix();
      pedestalMesh.setMatrixAt(unitIndex, dummy.matrix);
      pedestalMesh.instanceMatrix.needsUpdate = true;
    }
    // 竖直悬浮于角色正后方的 RED / GOD 神环：写入 BattleStage 的共享实例网格（全队至多 2 次绘制）。
    const haloMesh = haloMeshRef?.current;
    if (haloMesh && haloSlot >= 0) {
      if (hiddenBase) {
        haloRootDummy.position.set(0, -999, 0);
        haloRootDummy.rotation.set(0, 0, 0);
        haloRootDummy.scale.setScalar(0);
        haloRootDummy.updateMatrix();
        haloMesh.setMatrixAt(haloSlot, haloRootDummy.matrix);
      } else {
        haloRootDummy.position.set(homePos[0] + offsetX, homePos[1], homePos[2] + offsetZ);
        haloRootDummy.rotation.set(0, dynamicYaw, 0);
        haloRootDummy.scale.setScalar(1);
        haloRootDummy.updateMatrix();
        haloLocalDummy.position.set(0, 1.38, -0.34);
        haloLocalDummy.rotation.set(0, 0, t * (bp.quality === 'GOD' ? 1.3 : 0.85));
        haloLocalDummy.scale.setScalar(1);
        haloLocalDummy.updateMatrix();
        haloWriteMatrix.multiplyMatrices(haloRootDummy.matrix, haloLocalDummy.matrix);
        haloMesh.setMatrixAt(haloSlot, haloWriteMatrix);
      }
      haloMesh.instanceMatrix.needsUpdate = true;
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
}
