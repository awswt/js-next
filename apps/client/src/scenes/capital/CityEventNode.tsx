import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import {
  AdditiveBlending,
  AnimationMixer,
  Color,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  type Material,
  Object3D,
  RingGeometry,
  ShaderMaterial,
} from 'three';
import type { CityEventState, CityEventType } from '@js/shared';
import {
  createEventModel,
  getSharedProceduralMaterials,
} from '../../assets/procedural-meshes';
import { isDragGestureActive } from './CameraRig';
import { disposeBeastRuntimeResources, pickBeastForEvent, stabilizeBeastMaterials } from './beast-roster';
import {
  computeEventOverlayMetrics,
  resolveEventModelHeight,
  resolveLoadedBeastHeight,
} from './city-event-metrics';
import { registerBubbleAnchor, unregisterBubbleAnchor } from './bubble-registry';
import { getSharedHitResources } from './capital-batch';
import { loadNormalizedCapitalGlb } from './creature-glb-cache';
import { interactWithCityEvent } from './event-actions';
import { GROUND_Y } from './layout';
import { EVENT_PILLAR_FRAGMENT, EVENT_PILLAR_VERTEX } from './shaders';

const SHARED_EVENT_RING_GEO = new RingGeometry(0.62, 1, 48);
const SHARED_EVENT_PILLAR_GEO = (() => {
  const geo = new CylinderGeometry(0.6, 0.94, 1, 24, 1, true);
  geo.translate(0, 0.5, 0);
  return geo;
})();

export interface CityEventNodeProps {
  event: CityEventState;
}

interface EventVisual {
  /** 地面光环/光柱主色（sRGB 十六进制，用于加色 MeshBasicMaterial） */
  accent: string;
  /** 光柱 HDR 线性色（在 composer ACES + Bloom 下发光） */
  pillarRgb: readonly [number, number, number];
  ringRadius: number;
  pillarHeight: number;
  pillarOpacity: number;
  /** 上下浮动振幅与频率 */
  amplitude: number;
  speed: number;
  phase: number;
  /** 轻微自转（rad/s）；为 0 时改为左右轻摆 */
  spin: number;
  sway: number;
  lift: number;
  actionLabel: string;
  actionClass: string;
}

export const EVENT_VISUALS: Record<CityEventType, EventVisual> = {
  TREASURE: {
    accent: '#ffd166',
    pillarRgb: [1.45, 0.95, 0.38],
    ringRadius: 1.15,
    pillarHeight: 2.6,
    pillarOpacity: 0.5,
    amplitude: 0.06,
    speed: 1.7,
    phase: 0.6,
    spin: 0,
    sway: 0.14,
    lift: 0.05,
    actionLabel: '开启宝箱',
    actionClass: 'border-gold-200/75 from-[#523b1c]/88 to-[#2c1e0e]/92 text-gold-200 backdrop-blur-md',
  },
  ORE: {
    accent: '#6fe3ff',
    pillarRgb: [0.32, 1.0, 1.55],
    ringRadius: 1.2,
    pillarHeight: 3.2,
    pillarOpacity: 0.46,
    amplitude: 0.075,
    speed: 1.25,
    phase: 1.9,
    spin: 0.28,
    sway: 0,
    lift: 0.07,
    actionLabel: '采集灵矿',
    actionClass: 'border-sky-300/70 from-[#163d54]/88 to-[#0c2233]/92 text-sky-100 backdrop-blur-md',
  },
  BEAST: {
    accent: '#ff8a5c',
    pillarRgb: [1.65, 0.5, 0.3],
    ringRadius: 1.55,
    pillarHeight: 3.8,
    pillarOpacity: 0.42,
    amplitude: 0.1,
    speed: 2.1,
    phase: 3.1,
    spin: 0,
    sway: 0.22,
    lift: 0.1,
    actionLabel: '迎战灵兽',
    actionClass: 'border-rose-300/70 from-[#5e1f26]/88 to-[#351016]/92 text-rose-100 backdrop-blur-md',
  },
};

/**
 * 浮空岛动态事件节点（宝箱 / 灵矿 / 灵兽）。
 * - 模型几何体来自共享缓存；节点只自建并释放自己的材质
 * - 浮动/自转/光环脉动/光柱全部在 useFrame 里直接改 ref 与 uniforms
 * - 3D 点击（含透明放大命中球）或 DOM 气泡按钮（world-bubbles）触发权威服务端交互
 * - 本节点只注册气泡锚点世界坐标，不直接渲染 DOM
 */
export function CityEventNode({ event }: CityEventNodeProps) {
  const eventType = event.eventType;
  const visual = EVENT_VISUALS[eventType];
  const model = useMemo(() => createEventModel(eventType), [eventType]);
  const materials = useMemo(() => getSharedProceduralMaterials(), []);
  const hitResources = useMemo(() => getSharedHitResources(), []);

  const pillarUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new Color().setRGB(visual.pillarRgb[0], visual.pillarRgb[1], visual.pillarRgb[2]) },
      uOpacity: { value: visual.pillarOpacity },
    }),
    [visual],
  );

  const pillarMaterial = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: pillarUniforms,
        vertexShader: EVENT_PILLAR_VERTEX,
        fragmentShader: EVENT_PILLAR_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        forceSinglePass: true,
      }),
    [pillarUniforms],
  );

  const ringMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: visual.accent,
        transparent: true,
        opacity: 0.75,
        blending: AdditiveBlending,
        depthWrite: false,
        side: FrontSide,
        toneMapped: false,
        fog: false,
      }),
    [visual.accent],
  );

  // StrictMode 安全：延迟释放，若已重新挂载则取消
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    const shader = pillarMaterial;
    const ringMaterial = ringMat;
    return () => {
      aliveRef.current = false;
      window.setTimeout(() => {
        if (aliveRef.current) return;
        shader.dispose();
        ringMaterial.dispose();
      }, 0);
    };
  }, [pillarMaterial, ringMat]);

  const floatRef = useRef<Group>(null);
  const ringRef = useRef<Mesh>(null);
  const [loadedBeast, setLoadedBeast] = useState<{ root: Object3D; height: number } | null>(null);
  const beastMixerRef = useRef<AnimationMixer | null>(null);
  const beastVisual = useMemo(
    () => (eventType === 'BEAST' ? pickBeastForEvent(event.id) : null),
    [eventType, event.id],
  );

  // 岛屿灵兽使用原版 APK batch_04 灵兽（白虎/混沌/瑞狮/异兽）的 36–55 骨蒙皮 GLB，按事件 id 确定性轮换外观
  useEffect(() => {
    if (!beastVisual) return undefined;
    let cancelled = false;
    let instanceRoot: Object3D | null = null;
    let instanceMixer: AnimationMixer | null = null;
    let ownedMaterials: readonly Material[] = [];
    setLoadedBeast(null);
    void loadNormalizedCapitalGlb(beastVisual.url, {
      targetSize: beastVisual.targetSize,
      fitAxis: 'footprint',
      groundY: true,
      // 灵兽本体不参与主光投影：双网格灵兽投影会使全场景越过 80 DrawCall 预算
      castShadow: false,
      receiveShadow: true,
      // 蒙皮网格不可参与静态合批，保留骨骼与材质绑定
      batchStatic: false,
      activeAnimationPattern: beastVisual.idlePattern,
    }).then((loaded) => {
      if (cancelled || !loaded) return;
      // BLEND 灵兽材质克隆后改为 alphaTest 镂空（不改共享缓存材质，卸载时仅释放克隆体）
      ownedMaterials = stabilizeBeastMaterials(loaded.root);
      const clip =
        loaded.animations.find((c) => beastVisual.idlePattern.test(c.name)) ?? loaded.animations[0];
      if (clip) {
        const mixer = new AnimationMixer(loaded.root);
        mixer.clipAction(clip).play();
        instanceMixer = mixer;
        beastMixerRef.current = mixer;
      }
      instanceRoot = loaded.root;
      setLoadedBeast({ root: loaded.root, height: resolveLoadedBeastHeight(loaded.height, loaded.root) });
    });
    return () => {
      cancelled = true;
      disposeBeastRuntimeResources({
        root: instanceRoot,
        mixer: instanceMixer,
        ownedMaterials,
      });
      if (beastMixerRef.current === instanceMixer) {
        beastMixerRef.current = null;
      }
    };
  }, [beastVisual]);

  const placeholderHeight = useMemo(() => {
    const baseTop = model.base.boundingBox?.max.y ?? 1.2;
    const glowTop = model.glow.boundingBox?.max.y ?? 0;
    return Math.max(baseTop, glowTop);
  }, [model]);

  // P2#1：灵兽加载完成后按真实高度（如混沌 3.12m）抬升气泡锚点与命中球；卸载/未加载回退占位高度
  const modelHeight = resolveEventModelHeight(
    placeholderHeight,
    loadedBeast ? loadedBeast.height : null,
  );
  const { bubbleY, hitCenterY, hitRadius } = computeEventOverlayMetrics(modelHeight);
  const bubbleId = `event:${event.id}`;

  // 把气泡锚点的世界坐标交给注册表（DOM 气泡由 BubbleProjector 每帧投影定位）
  useEffect(() => {
    if (event.status !== 'ACTIVE') return undefined;
    registerBubbleAnchor(bubbleId, [event.posX, GROUND_Y + bubbleY, event.posZ]);
    return () => unregisterBubbleAnchor(bubbleId);
  }, [bubbleId, event.status, event.posX, event.posZ, bubbleY]);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    beastMixerRef.current?.update(Math.min(delta, 0.05));
    pillarUniforms.uTime.value = t;
    pillarUniforms.uOpacity.value = visual.pillarOpacity + Math.sin(t * 1.8 + visual.phase) * 0.08;

    const float = floatRef.current;
    if (float) {
      if (eventType === 'BEAST' && loadedBeast) {
        // 原版灵兽稳稳踏在岛面上，缓慢巡视摆首而非悬空飘浮
        float.position.y = 0;
        float.rotation.y = Math.sin(t * 0.75 + visual.phase) * (beastVisual?.swayAmplitude ?? 0.35);
      } else {
        float.position.y = visual.lift + Math.sin(t * visual.speed + visual.phase) * visual.amplitude;
        if (visual.spin !== 0) {
          float.rotation.y += delta * visual.spin;
        } else {
          float.rotation.y = Math.sin(t * visual.speed * 0.55 + visual.phase) * visual.sway;
        }
      }
    }

    const ring = ringRef.current;
    if (ring) {
      ring.rotation.z += delta * 0.4;
      const wave = Math.sin(t * 2.4 + visual.phase);
      const scale = visual.ringRadius * (1 + wave * 0.07);
      ring.scale.set(scale, scale, 1);
      ringMat.opacity = 0.68 + wave * 0.22;
    }
  });

  // 父级已过滤 ACTIVE；这里再做一次防御（hooks 之后返回 null，保持 hooks 调用顺序稳定）
  if (event.status !== 'ACTIVE') return null;

  const handleModelClick = (clickEvent: ThreeEvent<MouseEvent>): void => {
    if (clickEvent.delta > 8 || isDragGestureActive()) return;
    clickEvent.stopPropagation();
    void interactWithCityEvent(event);
  };

  return (
    <group position={[event.posX, GROUND_Y, event.posZ]} name={`event-${eventType}`}>
      {/* 底部加色光环 */}
      <mesh
        ref={ringRef}
        position={[0, 0.06, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[visual.ringRadius, visual.ringRadius, 1]}
        geometry={SHARED_EVENT_RING_GEO}
        material={ringMat}
        renderOrder={2}
        dispose={null}
      />

      {/* 柔光光柱：向上渐隐，加色混合（forceSinglePass 避免 DoubleSide 透明重复绘制） */}
      <mesh
        position={[0, 0.03, 0]}
        scale={[visual.ringRadius, visual.pillarHeight, visual.ringRadius]}
        geometry={SHARED_EVENT_PILLAR_GEO}
        material={pillarMaterial}
        renderOrder={3}
        dispose={null}
      />

      {/* 浮动 + 自转的模型组；整组可点，命中球 material.visible=false 跳过渲染且保留射线命中 */}
      <group
        ref={floatRef}
        position={[0, eventType === 'BEAST' && loadedBeast ? 0 : visual.lift, 0]}
        onClick={handleModelClick}
        name={`event-model-${eventType}`}
      >
        {eventType === 'BEAST' && loadedBeast ? (
          <primitive object={loadedBeast.root} />
        ) : (
          <>
            <mesh geometry={model.base} material={materials.base} castShadow receiveShadow dispose={null} />
            <mesh geometry={model.glow} material={materials.glow} dispose={null} />
          </>
        )}
        <mesh
          position={[0, hitCenterY, 0]}
          scale={hitRadius}
          geometry={hitResources.sphereGeo}
          material={hitResources.hitMat}
          dispose={null}
        />
      </group>

    </group>
  );
}

export default CityEventNode;
