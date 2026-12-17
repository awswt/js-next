import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  LinearFilter,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Texture,
} from 'three';
import type { TurnActionFrame } from '@js/shared';
import {
  getFactionTheme,
  getHeroCatalogEntry,
  getHeroQualityMeta,
} from '../../assets/hero-visuals';
import { applyCelShading } from '../stylized-materials';
import type { BattleSharedGeometries } from './battle-geometries';
import { drawOverheadCanvas, type BattleTextureManager } from './battle-textures';
import {
  ARENA_DECK_Y,
  slotToBattleWorldPosition,
  type BattleUnitFrameState,
} from './battle-timeline';

export interface PlaybackClockState {
  actionIndex: number;
  triggerToken: number;
  age: number;
  activeAction: TurnActionFrame | null;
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
  /** 全场共享的光环实例化网格（见 BattleStage），本组件只负责写回自己槽位的矩阵与颜色。 */
  auraMeshRef: MutableRefObject<InstancedMesh | null>;
  unitIndex: number;
}

const WHITE_COLOR = new Color('#ffffff');
const CRIT_FLASH_COLOR = new Color('#ffe070');
const DOT_FLASH_COLOR = new Color('#b55cff');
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
 * 3D 武将棋子 + 立牌头像 + 头顶血条/怒气条组件：
 * - 依据 heroClass 展示不同低模剪影（披风/光环/头冠/武器）与阵营配色
 * - 头像通过 BattleTextureManager 安全加载，失败自动回退纯色纹章，绝不崩溃
 * - 头顶名牌/血条/怒气条使用 Sprite + CanvasTexture 绘制，零外部字体请求
 * - 全部逐帧位移动画、受击闪白、闪避残影与阵亡倒地均在 useFrame 内零分配驱动
 */
export function BattleUnitNode({
  unit,
  templateId,
  geometries,
  textureManager,
  clockRef,
  isActing,
  isTargeted,
  auraMeshRef,
  unitIndex,
}: BattleUnitNodeProps) {
  const catalog = useMemo(() => getHeroCatalogEntry(templateId), [templateId]);
  const theme = useMemo(() => getFactionTheme(catalog.faction), [catalog.faction]);
  const qualityMeta = useMemo(() => getHeroQualityMeta(catalog.quality), [catalog.quality]);
  const classKit = geometries.classKits[catalog.heroClass];

  const homePos = useMemo(
    () => slotToBattleWorldPosition(unit.side, unit.slot),
    [unit.side, unit.slot],
  );
  const facingDir = unit.side === 'PLAYER' ? 1 : -1;
  const baseYaw = unit.side === 'PLAYER' ? 0 : Math.PI;
  const isMelee = catalog.heroClass === 'WARRIOR' || catalog.heroClass === 'GUARDIAN';

  // 单位专属材质（随受击闪白、阵亡透明与满怒状态动态调节，卸载时释放）
  const materials = useMemo(() => {
    const factionCol = new Color(theme.accentHex);
    const bodyTint = new Color('#eef2f7').lerp(factionCol, 0.24);

    const body = applyCelShading(
      new MeshStandardMaterial({
        vertexColors: true,
        color: bodyTint,
        roughness: 0.48,
        metalness: 0.22,
        envMapIntensity: 0.9,
        side: DoubleSide,
      }),
      {
        shadowTint: '#5572a6',
        shadowLift: 0.14,
        rimColor: theme.accentHex,
        rimPower: 2.6,
        rimStrength: 0.45,
        cacheKey: `battle-unit-body-${catalog.faction}`,
      },
    );

    const bezel = new MeshStandardMaterial({
      color: qualityMeta.ringHex,
      roughness: 0.25,
      metalness: 0.85,
      emissive: new Color(theme.accentHex),
      emissiveIntensity: 0.25,
    });

    const portrait = new MeshBasicMaterial({
      color: '#ffffff',
      side: DoubleSide,
      toneMapped: false,
    });

    const ghost = new MeshBasicMaterial({
      color: '#9ceeff',
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const stunHalo = new MeshBasicMaterial({
      color: '#ffe45e',
      transparent: true,
      opacity: 0.9,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    return {
      body,
      bezel,
      portrait,
      ghost,
      stunHalo,
    };
  }, [theme.accentHex, catalog.faction, qualityMeta.ringHex]);

  // 头顶名牌/血条/怒气条 Sprite CanvasTexture
  const overheadBundle = useMemo(() => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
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

  // 安全加载英雄头像纹理（带纯色纹章兜底）
  useEffect(() => {
    let active = true;
    const initialTex: Texture | null = textureManager.acquireAvatar(
      templateId,
      unit.name,
      theme.accentHex,
      theme.secondaryHex,
      (loadedTex) => {
        if (!active) return;
        materials.portrait.map = loadedTex;
        materials.portrait.needsUpdate = true;
      },
    );
    if (initialTex) {
      materials.portrait.map = initialTex;
      materials.portrait.needsUpdate = true;
    }
    return () => {
      active = false;
    };
  }, [textureManager, templateId, unit.name, theme.accentHex, theme.secondaryHex, materials]);

  // StrictMode 安全清理材质与头顶 CanvasTexture
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    const mats = materials;
    const bundle = overheadBundle;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        mats.body.dispose();
        mats.bezel.dispose();
        mats.portrait.dispose();
        mats.ghost.dispose();
        mats.stunHalo.dispose();
        if (bundle) {
          bundle.material.dispose();
          bundle.texture.dispose();
        }
      }, 0);
    };
  }, [materials, overheadBundle]);

  // 状态变化时重绘头顶血条与怒气条，并同步缓动血量起点
  const displayHpRef = useRef(unit.hp);
  const lastRedrawAgeRef = useRef(0);
  const latestDisplayRef = useRef({ unit, isActing, isTargeted });
  latestDisplayRef.current = { unit, isActing, isTargeted };

  useEffect(() => {
    if (!overheadBundle) return;
    // 若血量突增（回退/重置/治疗），直接对齐显示血量
    if (unit.hp >= displayHpRef.current) {
      displayHpRef.current = unit.hp;
    }
    drawOverheadCanvas(overheadBundle.canvas, {
      unit,
      displayHp: displayHpRef.current,
      isActing,
      isTargeted,
    });
    overheadBundle.texture.needsUpdate = true;
  }, [
    overheadBundle,
    unit,
    isActing,
    isTargeted,
  ]);

  const rootRef = useRef<Group>(null);
  const bodyGroupRef = useRef<Group>(null);
  const medallionGroupRef = useRef<Group>(null);
  const stunGroupRef = useRef<Group>(null);
  const ghostGroupRef = useRef<Group>(null);
  const overheadSpriteRef = useRef<Sprite>(null);
  // 光环实例化写入复用的临时对象/颜色，逐帧零分配
  const auraDummy = useMemo(() => new Object3D(), []);
  const auraColorScratch = useMemo(() => new Color(), []);

  const deathBlendRef = useRef(unit.alive ? 0 : 1);
  const prevActionKeyRef = useRef<number>(-999);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const clock = clockRef.current;
    const age = clock.age;
    const action = clock.activeAction;
    const currentState = latestDisplayRef.current;
    const currentUnit = currentState.unit;

    if (prevActionKeyRef.current !== clock.triggerToken) {
      prevActionKeyRef.current = clock.triggerToken;
      lastRedrawAgeRef.current = 0;
    }

    // 1. 缓动白条扣血残影（仅在差值显著时节流重绘 CanvasTexture）
    if (overheadBundle && currentUnit.alive && displayHpRef.current > currentUnit.hp + 0.5) {
      displayHpRef.current += (currentUnit.hp - displayHpRef.current) * Math.min(1, dt * 6.5);
      if (Math.abs(displayHpRef.current - currentUnit.hp) <= 0.8) {
        displayHpRef.current = currentUnit.hp;
      }
      if (t - lastRedrawAgeRef.current > 0.05 || displayHpRef.current === currentUnit.hp) {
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

    // 2. 分析当前动作针对本单位的事件
    let hasDamage = false;
    let hasCrit = false;
    let hasDodge = false;
    let hasHeal = false;
    let hasDot = false;
    let hasStunSkipped = false;

    if (action) {
      for (const ev of action.events) {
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

    // 3. 阵亡渐隐 / 下沉过渡
    const targetDead = currentUnit.alive ? 0 : 1;
    deathBlendRef.current += (targetDead - deathBlendRef.current) * Math.min(1, dt * 7.5);
    const deadFactor = deathBlendRef.current;

    const opaque = deadFactor < 0.02;
    const unitOpacity = 1 - deadFactor * 0.72;
    for (const mat of [materials.body, materials.bezel, materials.portrait]) {
      if (mat.transparent !== !opaque) {
        mat.transparent = !opaque;
        mat.depthWrite = opaque;
        mat.needsUpdate = true;
      }
      mat.opacity = unitOpacity;
    }

    // 4. 位置与肢体动画计算
    const root = rootRef.current;
    const bodyGroup = bodyGroupRef.current;

    let offsetX = 0;
    let offsetY = 0;
    let offsetZ = 0;
    let tiltZ = 0;
    let weaponSwing = Math.sin(t * 2.4 + currentUnit.slot) * 0.05;
    let capeWave = Math.sin(t * 3.1 + currentUnit.slot * 0.7) * 0.07;

    // 存活待机呼吸悬浮
    if (currentUnit.alive) {
      offsetY += Math.sin(t * 2.2 + currentUnit.slot * 0.85) * 0.04;
    }

    // 当前行动者动效（约 600ms 节拍）
    if (action && action.actorId === currentUnit.id) {
      if (action.actionType === 'NORMAL_ATTACK' || action.actionType === 'ULTIMATE_SKILL') {
        const isUlt = action.actionType === 'ULTIMATE_SKILL';
        const firstTargetId = action.targetIds[0];
        const targetPos = firstTargetId ? clock.unitPositions[firstTargetId] : undefined;
        const dashFactor = isMelee ? 0.56 : 0.2;
        const targetX = targetPos ? targetPos[0] : facingDir * 2.35;
        const targetZ = targetPos ? targetPos[2] : 0;
        const dx = (targetX - homePos[0]) * dashFactor;
        const dz = (targetZ - homePos[2]) * dashFactor;

        if (age < 0.2) {
          const p = easeOutCubic(age / 0.2);
          offsetX += dx * p;
          offsetZ += dz * p;
          offsetY += Math.sin(p * Math.PI) * (isUlt ? 0.68 : 0.24);
          tiltZ -= 0.16 * p;
          weaponSwing = -0.75 * p;
          capeWave -= 0.35 * p;
        } else if (age < 0.34) {
          const p = clamp01((age - 0.2) / 0.14);
          offsetX += dx;
          offsetZ += dz;
          offsetY += isUlt ? 0.38 * (1 - p) : 0.05;
          tiltZ += 0.22 * Math.sin(p * Math.PI);
          weaponSwing = -0.75 + 1.95 * easeOutCubic(p);
          capeWave -= 0.45;
        } else if (age < 0.6) {
          const p = easeOutCubic((age - 0.34) / 0.26);
          offsetX += dx * (1 - p);
          offsetZ += dz * (1 - p);
          offsetY += (1 - p) * 0.06;
          weaponSwing = 1.2 * (1 - p);
          capeWave -= 0.2 * (1 - p);
        }
      } else if (action.actionType === 'STUN_SKIP' && age < 0.55) {
        const p = age / 0.55;
        offsetZ += Math.sin(p * Math.PI * 6) * 0.12 * (1 - p);
        tiltZ += Math.sin(p * Math.PI * 6) * 0.08 * (1 - p);
      }
    }

    // 受击反应（含受击抖动、闪白）
    let flashIntensity = 0;
    const flashTargetColor = ZERO_COLOR;
    flashTargetColor.copy(ZERO_COLOR);

    if (hasDamage && age >= 0.16 && age < 0.55) {
      const hitAge = age - 0.16;
      const decay = Math.exp(-hitAge * 9.0);
      const recoil = (hasCrit ? 0.38 : 0.22) * decay;
      offsetX -= facingDir * recoil;
      offsetZ += Math.sin(hitAge * 58) * (hasCrit ? 0.14 : 0.08) * decay;
      tiltZ += 0.26 * decay;
      if (hitAge < 0.16) {
        flashIntensity = (1 - hitAge / 0.16) * (hasCrit ? 1.8 : 1.15);
        flashTargetColor.copy(hasCrit ? CRIT_FLASH_COLOR : WHITE_COLOR);
      }
    } else if (hasDot && age < 0.48) {
      const decay = Math.exp(-age * 7.5);
      offsetZ += Math.sin(age * 45) * 0.08 * decay;
      flashIntensity = 0.85 * decay;
      flashTargetColor.copy(DOT_FLASH_COLOR);
    } else if (hasHeal && age < 0.48) {
      const p = age / 0.48;
      offsetY += Math.sin(p * Math.PI) * 0.14;
      flashIntensity = 0.65 * (1 - p);
      flashTargetColor.copy(HEAL_FLASH_COLOR);
    }

    // 闪避身法错步 + 青色残影
    const ghostGroup = ghostGroupRef.current;
    if (hasDodge && age >= 0.14 && age < 0.56) {
      const dodgeProgress = (age - 0.14) / 0.42;
      const sideSign = currentUnit.slot % 3 === 0 ? 1 : -1;
      const shift = Math.sin(dodgeProgress * Math.PI) * 0.72 * sideSign;
      offsetZ += shift;
      if (ghostGroup) {
        ghostGroup.visible = true;
        ghostGroup.position.set(homePos[0], ARENA_DECK_Y, homePos[2]);
        materials.ghost.opacity = (1 - dodgeProgress) * 0.55;
      }
    } else if (ghostGroup && ghostGroup.visible) {
      ghostGroup.visible = false;
      materials.ghost.opacity = 0;
    }

    // 应用发光闪白（若当前正在放绝技则叠加强化金辉）
    if (action && action.actorId === currentUnit.id && action.actionType === 'ULTIMATE_SKILL' && age < 0.52) {
      const ultGlow = Math.sin(clamp01(age / 0.52) * Math.PI) * 0.65;
      materials.body.emissive.copy(CRIT_FLASH_COLOR);
      materials.body.emissiveIntensity = Math.max(flashIntensity, ultGlow);
    } else {
      materials.body.emissive.copy(flashTargetColor);
      materials.body.emissiveIntensity = flashIntensity;
    }

    if (root) {
      root.position.set(
        homePos[0] + offsetX,
        homePos[1] + offsetY - deadFactor * 0.2,
        homePos[2] + offsetZ,
      );
      root.rotation.set(0, baseYaw, 0);
    }

    if (bodyGroup) {
      // 整件棋子绕脚底倾斜；攻击挥砍与前倾动势以轻微的全身摆动表达
      bodyGroup.rotation.z = tiltZ - deadFactor * 1.15 + weaponSwing * 0.045 + capeWave * 0.03;
    }

    // 头像立牌始终面向摄像机，清晰可读
    if (medallionGroupRef.current) {
      medallionGroupRef.current.lookAt(state.camera.position);
    }

    // 底座光环：全场共用一个实例化网格，写回本单位槽位的矩阵/颜色（阵亡零缩放隐藏）
    const auraMesh = auraMeshRef.current;
    if (auraMesh) {
      let auraHex = currentUnit.side === 'PLAYER' ? '#5ce8dc' : '#f27862';
      let auraOpacity = 0.26;
      let auraScale = 1.0;
      if (currentUnit.alive) {
        const fullRage = currentUnit.rage >= currentUnit.maxRage;
        const pulse = 0.5 + 0.5 * Math.sin(t * (isActing || fullRage ? 5.2 : 2.2) + currentUnit.slot);
        if (isActing) {
          auraHex = '#ffe48a';
          auraOpacity = 0.62 + pulse * 0.3;
          auraScale = 1.08 + pulse * 0.08;
        } else if (fullRage) {
          auraHex = '#f5c95e';
          auraOpacity = 0.52 + pulse * 0.34;
          auraScale = 1.04 + pulse * 0.07;
        } else if (isTargeted) {
          auraHex = '#ff7a61';
          auraOpacity = 0.65;
          auraScale = 1.08;
        } else {
          auraOpacity = 0.26 + pulse * 0.14;
        }
      }

      const dummy = auraDummy;
      if (currentUnit.alive) {
        dummy.position.set(
          homePos[0] + offsetX,
          homePos[1] + offsetY - deadFactor * 0.2 + 0.035,
          homePos[2] + offsetZ,
        );
        dummy.rotation.set(-Math.PI / 2, 0, Math.PI / 8);
        dummy.scale.setScalar(auraScale);
        dummy.updateMatrix();
        auraMesh.setMatrixAt(unitIndex, dummy.matrix);
        // 共享材质 opacity 固定为 1，使用实例颜色亮度承载原透明度，保持 Additive 发光层次
        auraColorScratch.set(auraHex).multiplyScalar(auraOpacity);
        auraMesh.setColorAt(unitIndex, auraColorScratch);
      } else {
        dummy.position.set(0, -999, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        auraMesh.setMatrixAt(unitIndex, dummy.matrix);
      }
      auraMesh.instanceMatrix.needsUpdate = true;
      if (auraMesh.instanceColor) auraMesh.instanceColor.needsUpdate = true;
    }

    // 眩晕星环动画
    const stunGroup = stunGroupRef.current;
    const showStun = currentUnit.alive && (currentUnit.isStunned || (hasStunSkipped && age < 0.65));
    if (stunGroup) {
      stunGroup.visible = showStun;
      if (showStun) {
        stunGroup.rotation.y = t * 4.2;
        stunGroup.position.y = 1.98 + Math.sin(t * 3.5) * 0.04;
      }
    }

    // 阵亡后微调头顶血条高度
    if (overheadSpriteRef.current) {
      overheadSpriteRef.current.position.y = currentUnit.alive ? 2.26 : 1.35;
    }
  });

  return (
    <>
      <group
        ref={rootRef}
        name={`battle-unit-${unit.id}`}
        position={[homePos[0], homePos[1], homePos[2]]}
        rotation={[0, baseYaw, 0]}
      >
        {/* 武将整件棋子（八角底座 + 躯干/披风/头冠 + 武器一次合批；光环在全场实例化网格中绘制） */}
        <group ref={bodyGroupRef}>
          <mesh
            geometry={classKit.core}
            material={materials.body}
            dispose={null}
          />

          {/* 面向镜头的二次元武将头像徽章立牌 */}
          <group ref={medallionGroupRef} position={[0.06, 1.24, 0]}>
            <mesh geometry={geometries.portraitBezel} material={materials.bezel} dispose={null} />
            <mesh
              geometry={geometries.portraitDisc}
              material={materials.portrait}
              position={[0, 0, 0.015]}
              dispose={null}
            />
          </group>
        </group>

        {/* 眩晕星环（三枚旋转金星 + 倾斜光环） */}
        <group ref={stunGroupRef} visible={false} position={[0, 1.98, 0]} rotation={[0.25, 0, 0.1]}>
          <mesh
            geometry={geometries.stunHaloRing}
            material={materials.stunHalo}
            rotation={[Math.PI / 2, 0, 0]}
            dispose={null}
          />
          {[0, 1, 2].map((idx) => {
            const angle = (idx / 3) * Math.PI * 2;
            return (
              <mesh
                key={idx}
                geometry={geometries.stunStar}
                material={materials.stunHalo}
                position={[Math.cos(angle) * 0.36, 0.04, Math.sin(angle) * 0.36]}
                dispose={null}
              />
            );
          })}
        </group>

        {/* 头顶名牌、血条与怒气条（Sprite + CanvasTexture，零外网字体） */}
        {overheadBundle && (
          <sprite
            ref={overheadSpriteRef}
            material={overheadBundle.material}
            position={[0, 2.26, 0]}
            scale={[1.85, 0.7, 1]}
            renderOrder={20}
          />
        )}
      </group>

      {/* 闪避残影（位于原位） */}
      <group
        ref={ghostGroupRef}
        visible={false}
        position={[homePos[0], homePos[1], homePos[2]]}
        rotation={[0, baseYaw, 0]}
      >
        <mesh geometry={classKit.figure} material={materials.ghost} dispose={null} />
      </group>
    </>
  );
}
