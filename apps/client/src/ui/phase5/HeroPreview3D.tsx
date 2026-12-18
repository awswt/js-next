import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HeroState } from '@js/shared';

/** 已完成 15 骨绑骨与 PBR 贴图导出的武将模型清单（随 Phase 3 量产持续扩充） */
export const BUILT_HERO_GLB_IDS: ReadonlySet<string> = new Set([
  'hero_main',
  'hero_zhaoyun',
  'hero_zhugeliang',
  'hero_guanyu',
  'hero_diaochan',
  'hero_lvbu',
  'hero_sunshangxiang',
  'hero_zhouyu',
  'hero_caocao',
  'hero_zhangfei',
  'hero_huangzhong',
  'hero_dianwei',
  'hero_zhangliao',
]);

export function hasBuiltHeroGlb(heroId: string): boolean {
  return BUILT_HERO_GLB_IDS.has(heroId);
}

export function getHeroModelUrl(heroId: string): string {
  return `/assets/models/heroes/${heroId}.glb`;
}

/** 4 阶卡通渐变贴图：在保留 PBR 贴图的前提下叠加三渲二明暗色阶 */
function makeToonGradient(): THREE.DataTexture {
  const data = new Uint8Array([95, 95, 95, 255, 160, 160, 160, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
  const texture = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function applyToonMaterial(root: THREE.Object3D, gradient: THREE.DataTexture): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const source = Array.isArray(object.material) ? object.material[0] : object.material;
    const isStandard = source instanceof THREE.MeshStandardMaterial;
    const map = isStandard ? source.map : null;
    const color = map
      ? new THREE.Color(0xffffff)
      : isStandard
        ? source.color.clone()
        : new THREE.Color(0xcccccc);
    const toon = new THREE.MeshToonMaterial({
      color,
      map,
      gradientMap: gradient,
      transparent: isStandard ? source.transparent : false,
      alphaTest: isStandard ? source.alphaTest : 0,
      side: isStandard ? source.side : THREE.FrontSide,
    });
    object.material = toon;
    if (source) {
      // 保留转移给 MeshToonMaterial 的主贴图引用，避免误释放
      if (isStandard && map) {
        source.map = null;
      }
      source.dispose();
    }
    object.castShadow = true;
    object.frustumCulled = false;
  });
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const item of materials) {
      if ('map' in item && item.map instanceof THREE.Texture) {
        item.map.dispose();
      }
      item.dispose();
    }
    object.geometry.dispose();
  });
}

interface HeroPreview3DProps {
  hero: HeroState | null;
}

export function HeroPreview3D({ hero }: HeroPreview3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const heroId = hero?.templateId ?? 'hero_main';
  const modelBuilt = hasBuiltHeroGlb(heroId);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unbuilt' | 'error'>(
    modelBuilt ? 'loading' : 'unbuilt',
  );
  const rotationRef = useRef({
    y: 0.35,
    x: -0.08,
    targetY: 0.35,
    targetX: -0.08,
    zoom: 1,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!modelBuilt) {
      setStatus('unbuilt');
      return;
    }

    let disposed = false;
    setStatus('loading');

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.cursor = 'grab';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 1.25, 4.6);
    camera.lookAt(0, 1.0, 0);

    const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x2a2140, 1.35);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff1d6, 2.4);
    key.position.set(2.5, 4, 3.5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fb6ff, 2.0);
    rim.position.set(-3, 2.5, -3);
    scene.add(rim);

    const gradient = makeToonGradient();
    const pivot = new THREE.Group();
    scene.add(pivot);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.82, 48),
      new THREE.MeshBasicMaterial({ color: 0xffd88a, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.002;
    scene.add(ring);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.95, 0.08, 48),
      new THREE.MeshStandardMaterial({ color: 0x1b2340, roughness: 0.6, metalness: 0.35 }),
    );
    pedestal.position.y = -0.04;
    scene.add(pedestal);

    let mixer: THREE.AnimationMixer | null = null;
    let modelRoot: THREE.Object3D | null = null;
    const loader = new GLTFLoader();

    const mount = (gltf: GLTF) => {
      if (disposed) {
        disposeObjectTree(gltf.scene);
        return;
      }
      modelRoot = gltf.scene;
      applyToonMaterial(modelRoot, gradient);
      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = box.getSize(new THREE.Vector3());
      const height = Math.max(size.y, 0.001);
      const scale = 1.9 / height;
      modelRoot.scale.setScalar(scale);
      box.setFromObject(modelRoot);
      modelRoot.position.y -= box.min.y;
      modelRoot.position.x -= (box.min.x + box.max.x) / 2;
      modelRoot.position.z -= (box.min.z + box.max.z) / 2;
      pivot.add(modelRoot);
      mixer = new THREE.AnimationMixer(modelRoot);
      const clips = gltf.animations;
      const idleClip = clips.find((clip) => clip.name === 'idle') ?? clips[0];
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      setStatus('ready');
    };

    loader.load(
      getHeroModelUrl(heroId),
      mount,
      undefined,
      () => {
        if (disposed) return;
        setStatus('error');
      },
    );

    const resize = () => {
      const width = host.clientWidth || 480;
      const height = host.clientHeight || 360;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const state = rotationRef.current;
    const canvas = renderer.domElement;
    const onPointerDown = (event: PointerEvent) => {
      state.dragging = true;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor = 'grabbing';
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!state.dragging) return;
      const dx = event.clientX - state.lastX;
      const dy = event.clientY - state.lastY;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      state.targetY += dx * 0.012;
      state.targetX = Math.max(-0.6, Math.min(0.5, state.targetX + dy * 0.006));
    };
    const onPointerUp = (event: PointerEvent) => {
      state.dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      canvas.style.cursor = 'grab';
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      state.zoom = Math.max(0.65, Math.min(1.6, state.zoom + event.deltaY * 0.001));
    };
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    const clock = new THREE.Clock();
    let raf = 0;
    const tick = () => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);
      const delta = Math.min(clock.getDelta(), 0.05);
      if (mixer) mixer.update(delta);
      if (!state.dragging) state.targetY += delta * 0.25;
      state.y += (state.targetY - state.y) * 0.12;
      state.x += (state.targetX - state.x) * 0.12;
      pivot.rotation.y = state.y;
      pivot.rotation.x = state.x;
      camera.position.set(0, 1.25 * state.zoom + 0.1, 4.6 * state.zoom);
      camera.lookAt(0, 1.0, 0);
      ring.rotation.z += delta * 0.4;
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      if (mixer) mixer.stopAllAction();
      mixer = null;
      if (modelRoot) disposeObjectTree(modelRoot);
      gradient.dispose();
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      pedestal.geometry.dispose();
      (pedestal.material as THREE.Material).dispose();
      renderer.dispose();
      if (canvas.parentElement === host) host.removeChild(canvas);
    };
  }, [heroId, modelBuilt]);

  return (
    <div className="relative h-full w-full" data-testid="hero-preview-3d">
      <div ref={hostRef} className="h-full w-full" />
      {status === 'loading' ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-mist-200">
          正在加载 3D 模型…
        </div>
      ) : null}
      {status === 'unbuilt' ? (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-center">
          <div className="rounded-full border border-gold-300/35 bg-ink-900/75 px-3 py-1 text-xs font-medium text-gold-100">
            {hero?.name ?? heroId} · 3D 模型待制作
          </div>
          <div className="text-[11px] text-mist-300">
            专属 15 骨高精模型排产中（不借用其他武将模型）
          </div>
        </div>
      ) : null}
      {status === 'error' ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-rose-200">
          模型加载失败，请稍后重试
        </div>
      ) : null}
      {status === 'ready' ? (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-gold-300/30 bg-ink-900/70 px-3 py-1 text-[11px] text-gold-100">
          {hero?.name ?? '云策'} · {heroId}.glb
        </div>
      ) : null}
    </div>
  );
}
