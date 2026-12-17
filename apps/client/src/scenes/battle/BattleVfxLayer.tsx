import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  CylinderGeometry,
  DoubleSide,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  Object3D,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';
import type { BattleEvent, TurnActionFrame } from '@js/shared';
import { getFactionTheme, getHeroCatalogEntry } from '../../assets/hero-visuals';
import { drawFloatingCalloutCanvas } from './battle-textures';
import { ARENA_DECK_Y } from './battle-timeline';
import type { PlaybackClockState } from './BattleUnitNode';

export interface BattleVfxLayerProps {
  clockRef: MutableRefObject<PlaybackClockState>;
  templateByUnitId: Record<string, string>;
  traumaRef: MutableRefObject<number>;
}

const SLASH_POOL_SIZE = 6;
const RING_POOL_SIZE = 16;
const SPARK_POOL_SIZE = 32;
const SHIELD_POOL_SIZE = 8;
const CALLOUT_POOL_SIZE = 32;

interface SlashSlot {
  active: boolean;
  age: number;
  duration: number;
  delay: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  tiltZ: number;
  maxScale: number;
  color: Color;
}

interface RingSlot {
  active: boolean;
  age: number;
  duration: number;
  delay: number;
  x: number;
  y: number;
  z: number;
  startScale: number;
  endScale: number;
  riseY: number;
  tiltX: number;
  color: Color;
}

interface SparkSlot {
  active: boolean;
  age: number;
  duration: number;
  delay: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  color: Color;
}

interface ShieldSlot {
  active: boolean;
  age: number;
  duration: number;
  delay: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  color: Color;
}

interface CalloutSlot {
  active: boolean;
  age: number;
  duration: number;
  delay: number;
  x: number;
  y: number;
  z: number;
  emphasize: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutExpo(t: number): number {
  const c = clamp01(t);
  return c === 1 ? 1 : 1 - Math.pow(2, -10 * c);
}

/**
 * 零 GC 预分配 3D 战斗特效池：
 * - 斩击弧光（普攻/绝技扇形剑气）
 * - 扩散光环（暴击金环、护盾青环、Buff/Debuff 升降环、DOT 紫环）
 * - 立体光点粒子（治疗绿色上升光点、暴击金星迸溅、DOT 紫色腐蚀）
 * - 悬浮战报飘字池（暴击、伤害、格挡、闪避、治疗、眩晕）
 */
export function BattleVfxLayer({
  clockRef,
  templateByUnitId,
  traumaRef,
}: BattleVfxLayerProps) {
  const shared = useMemo(() => {
    const slashGeo = new RingGeometry(0.58, 1.18, 20, 1, -Math.PI * 0.45, Math.PI * 0.9);
    const ringGeo = new RingGeometry(0.42, 0.56, 24);
    const sparkGeo = new OctahedronGeometry(0.085, 0);
    const shieldGeo = new CylinderGeometry(0.68, 0.72, 1.35, 16, 1, true, -Math.PI * 0.42, Math.PI * 0.84);

    const slashMat = new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    // 扩散光环 16 枚、立体光点 32 枚：同几何同混合模式，实例化合批为各 1 次 DrawCall。
    const ringMat = new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const sparkMat = new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const shieldMat = new MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.78,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });

    const calloutItems = Array.from({ length: CALLOUT_POOL_SIZE }, () => {
      const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
      if (canvas) {
        canvas.width = 320;
        canvas.height = 84;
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
      return { canvas, texture, material };
    });

    return {
      slashGeo,
      ringGeo,
      sparkGeo,
      shieldGeo,
      slashMat,
      ringMat,
      sparkMat,
      shieldMat,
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
        shared.slashGeo.dispose();
        shared.ringGeo.dispose();
        shared.sparkGeo.dispose();
        shared.shieldGeo.dispose();
        shared.slashMat.dispose();
        shared.ringMat.dispose();
        shared.sparkMat.dispose();
        shared.shieldMat.dispose();
        for (const c of shared.calloutItems) {
          c.material.dispose();
          c.texture?.dispose();
        }
      }, 0);
    };
  }, [shared]);

  const slashMeshRef = useRef<InstancedMesh>(null);
  const ringMeshRef = useRef<InstancedMesh>(null);
  const sparkMeshRef = useRef<InstancedMesh>(null);
  const vfxDummy = useMemo(() => new Object3D(), []);
  const shieldMeshRef = useRef<InstancedMesh>(null);
  const calloutSpritesRef = useRef<(Sprite | null)[]>([]);

  const slashSlotsRef = useRef<SlashSlot[]>(
    Array.from({ length: SLASH_POOL_SIZE }, () => ({
      active: false,
      age: 0,
      duration: 0.35,
      delay: 0,
      x: 0,
      y: 0,
      z: 0,
      rotY: 0,
      tiltZ: 0,
      maxScale: 1,
      color: new Color('#ffe399'),
    })),
  );
  const ringSlotsRef = useRef<RingSlot[]>(
    Array.from({ length: RING_POOL_SIZE }, () => ({
      active: false,
      age: 0,
      duration: 0.45,
      delay: 0,
      x: 0,
      y: 0,
      z: 0,
      startScale: 0.5,
      endScale: 2,
      riseY: 0,
      tiltX: -Math.PI / 2,
      color: new Color('#ffffff'),
    })),
  );
  const sparkSlotsRef = useRef<SparkSlot[]>(
    Array.from({ length: SPARK_POOL_SIZE }, () => ({
      active: false,
      age: 0,
      duration: 0.55,
      delay: 0,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 1,
      vz: 0,
      scale: 1,
      color: new Color('#ffffff'),
    })),
  );
  const shieldSlotsRef = useRef<ShieldSlot[]>(
    Array.from({ length: SHIELD_POOL_SIZE }, () => ({
      active: false,
      age: 0,
      duration: 0.45,
      delay: 0,
      x: 0,
      y: 0,
      z: 0,
      rotY: 0,
      color: new Color('#6ce8ff'),
    })),
  );
  const calloutSlotsRef = useRef<CalloutSlot[]>(
    Array.from({ length: CALLOUT_POOL_SIZE }, () => ({
      active: false,
      age: 0,
      duration: 0.65,
      delay: 0,
      x: 0,
      y: 0,
      z: 0,
      emphasize: false,
    })),
  );

  const lastTriggeredTokenRef = useRef<number>(-1);
  const templateMapRef = useRef(templateByUnitId);
  templateMapRef.current = templateByUnitId;

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const clock = clockRef.current;

    // 动作切换时精确触发本回合所有事件的特效（零 React 重渲染）
    if (lastTriggeredTokenRef.current !== clock.triggerToken) {
      lastTriggeredTokenRef.current = clock.triggerToken;

      if (!clock.activeAction) {
        // 退回开场或跳至终局时清空瞬态特效
        for (const s of slashSlotsRef.current) s.active = false;
        for (const r of ringSlotsRef.current) r.active = false;
        for (const p of sparkSlotsRef.current) p.active = false;
        for (const sh of shieldSlotsRef.current) sh.active = false;
        for (const c of calloutSlotsRef.current) c.active = false;
      } else {
        spawnEffectsForAction(clock.activeAction, clock.unitPositions, templateMapRef.current);
      }
    }

    updateSlashPool(dt);
    updateRingPool(dt);
    updateSparkPool(dt);
    updateShieldPool(dt);
    updateCalloutPool(dt);
  });

  function allocateSlash(): SlashSlot | null {
    return slashSlotsRef.current.find((s) => !s.active) ?? slashSlotsRef.current[0] ?? null;
  }
  function allocateRing(): RingSlot | null {
    return ringSlotsRef.current.find((r) => !r.active) ?? ringSlotsRef.current[0] ?? null;
  }
  function allocateSpark(): SparkSlot | null {
    return sparkSlotsRef.current.find((s) => !s.active) ?? sparkSlotsRef.current[0] ?? null;
  }
  function allocateShield(): ShieldSlot | null {
    return shieldSlotsRef.current.find((s) => !s.active) ?? shieldSlotsRef.current[0] ?? null;
  }
  function allocateCallout(): { slot: CalloutSlot; idx: number } | null {
    for (let i = 0; i < CALLOUT_POOL_SIZE; i += 1) {
      const slot = calloutSlotsRef.current[i];
      if (slot && !slot.active) return { slot, idx: i };
    }
    return null;
  }

  function spawnEffectsForAction(
    action: TurnActionFrame,
    unitPositions: Record<string, readonly [number, number, number]>,
    templates: Record<string, string>,
  ): void {
    const actorPos = unitPositions[action.actorId];
    const actorTemplate = templates[action.actorId] ?? 'hero_main';
    const actorTheme = getFactionTheme(getHeroCatalogEntry(actorTemplate).faction);
    const isUlt = action.actionType === 'ULTIMATE_SKILL';
    const impactDelay = action.actionType === 'NORMAL_ATTACK' || isUlt ? 0.17 : 0.04;

    if (isUlt && actorPos) {
      traumaRef.current = Math.max(traumaRef.current, 0.22);
      // 绝技蓄力脚底金色星环 + 上升光点
      const castRing = allocateRing();
      if (castRing) {
        castRing.active = true;
        castRing.age = 0;
        castRing.delay = 0;
        castRing.duration = 0.42;
        castRing.x = actorPos[0];
        castRing.y = ARENA_DECK_Y + 0.06;
        castRing.z = actorPos[2];
        castRing.startScale = 0.8;
        castRing.endScale = 2.8;
        castRing.riseY = 0.5;
        castRing.tiltX = -Math.PI / 2;
        castRing.color.set(actorTheme.accentHex).multiplyScalar(1.4);
      }
    }

    // 主体攻击斩击弧（面向首目标）
    if ((action.actionType === 'NORMAL_ATTACK' || isUlt) && action.targetIds.length > 0) {
      const primaryPos = unitPositions[action.targetIds[0] ?? ''];
      if (primaryPos) {
        const slash = allocateSlash();
        if (slash) {
          slash.active = true;
          slash.age = 0;
          slash.delay = impactDelay * 0.85;
          slash.duration = isUlt ? 0.42 : 0.3;
          slash.x = primaryPos[0];
          slash.y = ARENA_DECK_Y + 0.95;
          slash.z = primaryPos[2];
          slash.rotY = action.actorSide === 'PLAYER' ? 0 : Math.PI;
          slash.tiltZ = isUlt ? 0.28 : -0.35;
          slash.maxScale = isUlt ? 2.4 : 1.35;
          slash.color.set(isUlt ? '#ffe48f' : actorTheme.accentHex).multiplyScalar(1.35);
        }
      }
    }

    const perTargetStack = new Map<string, number>();
    const nextYOffset = (unitId: string): number => {
      const count = perTargetStack.get(unitId) ?? 0;
      perTargetStack.set(unitId, count + 1);
      return count * 0.44;
    };

    const spawnCallout = (
      unitId: string,
      text: string,
      fillHex: string,
      strokeHex: string,
      emphasize: boolean,
      delay: number,
    ): void => {
      const pos = unitPositions[unitId];
      const alloc = allocateCallout();
      if (!pos || !alloc) return;
      const item = shared.calloutItems[alloc.idx];
      if (item?.canvas && item.texture) {
        drawFloatingCalloutCanvas(item.canvas, text, fillHex, strokeHex, emphasize);
        item.texture.needsUpdate = true;
      }
      alloc.slot.active = true;
      alloc.slot.age = 0;
      alloc.slot.delay = delay;
      alloc.slot.duration = emphasize ? 0.72 : 0.58;
      alloc.slot.x = pos[0];
      alloc.slot.y = ARENA_DECK_Y + 2.0 + nextYOffset(unitId);
      alloc.slot.z = pos[2];
      alloc.slot.emphasize = emphasize;
    };

    const spawnBurstSparks = (
      pos: readonly [number, number, number],
      count: number,
      colorHex: string,
      upwardOnly: boolean,
      delay: number,
      seedBase: number,
    ): void => {
      for (let i = 0; i < count; i += 1) {
        const sp = allocateSpark();
        if (!sp) break;
        const angle = ((i + seedBase) / Math.max(1, count)) * Math.PI * 2;
        const speed = upwardOnly ? 0.55 + (i % 3) * 0.25 : 2.1 + (i % 3) * 0.85;
        sp.active = true;
        sp.age = 0;
        sp.delay = delay;
        sp.duration = upwardOnly ? 0.62 : 0.42;
        sp.x = pos[0] + Math.cos(angle) * (upwardOnly ? 0.45 : 0.12);
        sp.y = ARENA_DECK_Y + (upwardOnly ? 0.4 : 0.95);
        sp.z = pos[2] + Math.sin(angle) * (upwardOnly ? 0.45 : 0.12);
        sp.vx = upwardOnly ? Math.cos(angle) * 0.35 : Math.cos(angle) * speed;
        sp.vy = upwardOnly ? 1.8 + (i % 4) * 0.45 : 0.8 + (i % 3) * 0.75;
        sp.vz = upwardOnly ? Math.sin(angle) * 0.35 : Math.sin(angle) * speed;
        sp.scale = upwardOnly ? 0.9 : 1.15;
        sp.color.set(colorHex).multiplyScalar(1.3);
      }
    };

    for (let i = 0; i < action.events.length; i += 1) {
      const ev: BattleEvent | undefined = action.events[i];
      if (!ev) continue;

      switch (ev.kind) {
        case 'DAMAGE': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          traumaRef.current = Math.max(traumaRef.current, ev.critical ? 0.2 : 0.08);

          // 冲击光环（暴击金光显著增强）
          const ring = allocateRing();
          if (ring) {
            ring.active = true;
            ring.age = 0;
            ring.delay = impactDelay;
            ring.duration = ev.critical ? 0.48 : 0.34;
            ring.x = pos[0];
            ring.y = ARENA_DECK_Y + 0.85;
            ring.z = pos[2];
            ring.startScale = 0.45;
            ring.endScale = ev.critical ? 2.65 : 1.55;
            ring.riseY = 0;
            ring.tiltX = -Math.PI / 2;
            ring.color.set(ev.critical ? '#ffde6b' : '#ffaa70').multiplyScalar(ev.critical ? 1.6 : 1.15);
          }

          if (ev.critical) {
            // 暴击强光冲击内环 + 金星火花
            const innerCrit = allocateRing();
            if (innerCrit) {
              innerCrit.active = true;
              innerCrit.age = 0;
              innerCrit.delay = impactDelay;
              innerCrit.duration = 0.38;
              innerCrit.x = pos[0];
              innerCrit.y = ARENA_DECK_Y + 1.05;
              innerCrit.z = pos[2];
              innerCrit.startScale = 0.3;
              innerCrit.endScale = 2.0;
              innerCrit.riseY = 0.25;
              innerCrit.tiltX = 0;
              innerCrit.color.set('#fff2a6').multiplyScalar(1.8);
            }
            spawnBurstSparks(pos, 6, '#ffd866', false, impactDelay, i + 1);
          }

          // 格挡 / 护盾吸收：青色护盾环
          if (ev.blocked || ev.shieldAbsorbed > 0) {
            const shield = allocateShield();
            if (shield) {
              shield.active = true;
              shield.age = 0;
              shield.delay = impactDelay;
              shield.duration = 0.42;
              shield.x = pos[0];
              shield.y = ARENA_DECK_Y + 0.88;
              shield.z = pos[2];
              shield.rotY = action.actorSide === 'PLAYER' ? -Math.PI / 2 : Math.PI / 2;
              shield.color.set('#5ce8dc').multiplyScalar(1.45);
            }
          }

          const dmgLabel = ev.critical
            ? `暴击 -${ev.amount}`
            : ev.blocked
              ? `格挡 -${ev.amount}`
              : `-${ev.amount}`;
          spawnCallout(
            ev.targetId,
            dmgLabel,
            ev.critical ? '#ffe46e' : ev.blocked ? '#8bf2ea' : '#fff5e6',
            ev.critical ? '#7c1912' : '#121c2e',
            ev.critical,
            impactDelay,
          );
          break;
        }
        case 'DODGE': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          const dodgeRing = allocateRing();
          if (dodgeRing) {
            dodgeRing.active = true;
            dodgeRing.age = 0;
            dodgeRing.delay = impactDelay * 0.8;
            dodgeRing.duration = 0.36;
            dodgeRing.x = pos[0];
            dodgeRing.y = ARENA_DECK_Y + 0.7;
            dodgeRing.z = pos[2];
            dodgeRing.startScale = 0.7;
            dodgeRing.endScale = 1.65;
            dodgeRing.riseY = 0.2;
            dodgeRing.tiltX = -Math.PI / 2;
            dodgeRing.color.set('#96f0ff').multiplyScalar(1.3);
          }
          spawnCallout(ev.targetId, '闪避', '#9ef5ff', '#112a3d', false, impactDelay * 0.8);
          break;
        }
        case 'HEAL':
        case 'HOT': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          const healDelay = ev.kind === 'HOT' ? 0.02 : impactDelay;
          spawnBurstSparks(pos, 5, '#52f59d', true, healDelay, i + 3);
          const healRing = allocateRing();
          if (healRing) {
            healRing.active = true;
            healRing.age = 0;
            healRing.delay = healDelay;
            healRing.duration = 0.5;
            healRing.x = pos[0];
            healRing.y = ARENA_DECK_Y + 0.18;
            healRing.z = pos[2];
            healRing.startScale = 0.75;
            healRing.endScale = 1.45;
            healRing.riseY = 1.25;
            healRing.tiltX = -Math.PI / 2;
            healRing.color.set('#5effad').multiplyScalar(1.3);
          }
          spawnCallout(ev.targetId, `+${ev.amount}`, '#6effb0', '#0c2f21', false, healDelay);
          break;
        }
        case 'DOT': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          spawnBurstSparks(pos, 5, '#c06bff', true, 0.02, i + 5);
          const dotRing = allocateRing();
          if (dotRing) {
            dotRing.active = true;
            dotRing.age = 0;
            dotRing.delay = 0.02;
            dotRing.duration = 0.45;
            dotRing.x = pos[0];
            dotRing.y = ARENA_DECK_Y + 1.0;
            dotRing.z = pos[2];
            dotRing.startScale = 1.4;
            dotRing.endScale = 0.55;
            dotRing.riseY = -0.35;
            dotRing.tiltX = -Math.PI / 2;
            dotRing.color.set('#b85cff').multiplyScalar(1.35);
          }
          spawnCallout(ev.targetId, `-${ev.amount}`, '#d894ff', '#2c0f3d', false, 0.02);
          break;
        }
        case 'BUFF_APPLIED': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          const isPositive =
            ev.buffType === 'ATK_UP' ||
            ev.buffType === 'DEF_UP' ||
            ev.buffType === 'CRIT_UP' ||
            ev.buffType === 'DODGE_UP' ||
            ev.buffType === 'SHIELD' ||
            ev.buffType === 'RAGE_UP' ||
            ev.buffType === 'RAGE_BOOST' ||
            ev.buffType === 'HEAL_OVER_TIME';
          const auraRing = allocateRing();
          if (auraRing) {
            auraRing.active = true;
            auraRing.age = 0;
            auraRing.delay = 0.18;
            auraRing.duration = 0.45;
            auraRing.x = pos[0];
            auraRing.y = ARENA_DECK_Y + 0.15;
            auraRing.z = pos[2];
            auraRing.startScale = 0.85;
            auraRing.endScale = 1.25;
            auraRing.riseY = 1.1;
            auraRing.tiltX = -Math.PI / 2;
            auraRing.color.set(isPositive ? '#f4d382' : '#b77aff').multiplyScalar(1.25);
          }
          break;
        }
        case 'BUFF_EXPIRED': {
          const pos = unitPositions[ev.targetId];
          if (!pos) break;
          const expRing = allocateRing();
          if (expRing) {
            expRing.active = true;
            expRing.age = 0;
            expRing.delay = 0.05;
            expRing.duration = 0.38;
            expRing.x = pos[0];
            expRing.y = ARENA_DECK_Y + 0.55;
            expRing.z = pos[2];
            expRing.startScale = 0.9;
            expRing.endScale = 1.65;
            expRing.riseY = 0.15;
            expRing.tiltX = -Math.PI / 2;
            expRing.color.set('#93acc9');
          }
          break;
        }
        case 'STUN_SKIPPED': {
          spawnCallout(ev.actorId, '眩晕', '#ffe45e', '#402c06', false, 0.02);
          break;
        }
        case 'RAGE_CHANGED':
          break;
      }
    }
  }

  function updateSlashPool(dt: number): void {
    const mesh = slashMeshRef.current;
    if (!mesh) return;
    const dummy = vfxDummy;
    for (let i = 0; i < SLASH_POOL_SIZE; i += 1) {
      const slot = slashSlotsRef.current[i];
      if (!slot) continue;
      let drawable = slot.active;
      if (drawable && slot.delay > 0) {
        slot.delay -= dt;
        drawable = false;
      } else if (drawable) {
        slot.age += dt;
        const p = slot.age / slot.duration;
        if (p >= 1) {
          slot.active = false;
          drawable = false;
        } else {
          const ease = easeOutExpo(p);
          const fade = Math.sin(p * Math.PI);
          dummy.position.set(slot.x, slot.y, slot.z);
          dummy.rotation.set(Math.PI * 0.28, slot.rotY, slot.tiltZ + (ease - 0.5) * 1.45);
          dummy.scale.setScalar((0.5 + (slot.maxScale - 0.5) * ease) * (0.4 + 0.6 * fade));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          mesh.setColorAt(i, slot.color);
        }
      }
      if (!drawable) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, slot.color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function updateRingPool(dt: number): void {
    const mesh = ringMeshRef.current;
    if (!mesh) return;
    const dummy = vfxDummy;
    for (let i = 0; i < RING_POOL_SIZE; i += 1) {
      const slot = ringSlotsRef.current[i];
      if (!slot) continue;
      let drawable = slot.active;
      if (drawable && slot.delay > 0) {
        slot.delay -= dt;
        drawable = false;
      } else if (drawable) {
        slot.age += dt;
        const p = slot.age / slot.duration;
        if (p >= 1) {
          slot.active = false;
          drawable = false;
        } else {
          const ease = easeOutExpo(p);
          dummy.position.set(slot.x, slot.y + slot.riseY * ease, slot.z);
          dummy.rotation.set(slot.tiltX, 0, 0);
          dummy.scale.setScalar((slot.startScale + (slot.endScale - slot.startScale) * ease) * (0.55 + 0.45 * (1 - p)));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          mesh.setColorAt(i, slot.color);
        }
      }
      if (!drawable) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, slot.color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function updateSparkPool(dt: number): void {
    const mesh = sparkMeshRef.current;
    if (!mesh) return;
    const dummy = vfxDummy;
    for (let i = 0; i < SPARK_POOL_SIZE; i += 1) {
      const slot = sparkSlotsRef.current[i];
      if (!slot) continue;
      let drawable = slot.active;
      if (drawable && slot.delay > 0) {
        slot.delay -= dt;
        drawable = false;
      } else if (drawable) {
        slot.age += dt;
        const p = slot.age / slot.duration;
        if (p >= 1) {
          slot.active = false;
          drawable = false;
        } else {
          const fade = Math.sin(p * Math.PI);
          dummy.position.set(
            slot.x + slot.vx * slot.age,
            slot.y + slot.vy * slot.age,
            slot.z + slot.vz * slot.age,
          );
          dummy.rotation.set(0, slot.age * 6, 0);
          dummy.scale.setScalar(slot.scale * (1 - p * 0.55) * (0.35 + 0.65 * fade));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          mesh.setColorAt(i, slot.color);
        }
      }
      if (!drawable) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, slot.color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function updateShieldPool(dt: number): void {
    const mesh = shieldMeshRef.current;
    if (!mesh) return;
    const dummy = vfxDummy;
    for (let i = 0; i < SHIELD_POOL_SIZE; i += 1) {
      const slot = shieldSlotsRef.current[i];
      if (!slot) continue;
      let drawable = slot.active;
      if (drawable && slot.delay > 0) {
        slot.delay -= dt;
        drawable = false;
      } else if (drawable) {
        slot.age += dt;
        const p = slot.age / slot.duration;
        if (p >= 1) {
          slot.active = false;
          drawable = false;
        } else {
          const fade = Math.sin(p * Math.PI);
          dummy.position.set(slot.x, slot.y, slot.z);
          dummy.rotation.set(0, slot.rotY, 0);
          dummy.scale.setScalar((0.85 + 0.25 * easeOutExpo(p)) * (0.55 + 0.45 * fade));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          mesh.setColorAt(i, slot.color);
        }
      }
      if (!drawable) {
        dummy.position.set(0, 0, 0);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, slot.color);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function updateCalloutPool(dt: number): void {
    for (let i = 0; i < CALLOUT_POOL_SIZE; i += 1) {
      const slot = calloutSlotsRef.current[i];
      const sprite = calloutSpritesRef.current[i];
      const item = shared.calloutItems[i];
      if (!slot || !sprite || !item) continue;

      if (!slot.active) {
        sprite.visible = false;
        continue;
      }
      if (slot.delay > 0) {
        slot.delay -= dt;
        sprite.visible = false;
        continue;
      }
      slot.age += dt;
      const p = slot.age / slot.duration;
      if (p >= 1) {
        slot.active = false;
        sprite.visible = false;
        continue;
      }
      const ease = easeOutExpo(p);
      sprite.visible = true;
      sprite.position.set(slot.x, slot.y + ease * 0.85, slot.z);
      const popScale = slot.emphasize ? 1.25 + Math.sin(clamp01(p * 3.5) * Math.PI) * 0.25 : 1.0;
      sprite.scale.set(2.2 * popScale, 0.58 * popScale, 1);
      item.material.opacity = p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28;
    }
  }

  return (
    <group name="battle-vfx-layer">
      {/* 6 道斩击弧光实例化为 1 次 DrawCall；8 面护盾同理 */}
      <instancedMesh
        ref={slashMeshRef}
        args={[shared.slashGeo, shared.slashMat, SLASH_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={12}
        dispose={null}
      />

      {/* 16 枚扩散光环实例化为 1 次 DrawCall；32 枚立体光点实例化为 1 次 DrawCall */}
      <instancedMesh
        ref={ringMeshRef}
        args={[shared.ringGeo, shared.ringMat, RING_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={11}
        dispose={null}
      />
      <instancedMesh
        ref={sparkMeshRef}
        args={[shared.sparkGeo, shared.sparkMat, SPARK_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={13}
        dispose={null}
      />

      <instancedMesh
        ref={shieldMeshRef}
        args={[shared.shieldGeo, shared.shieldMat, SHIELD_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={12}
        dispose={null}
      />

      {shared.calloutItems.map((item, idx) => (
        <sprite
          key={`callout-${idx}`}
          ref={(el) => {
            calloutSpritesRef.current[idx] = el;
          }}
          visible={false}
          material={item.material}
          renderOrder={25}
        />
      ))}
    </group>
  );
}
