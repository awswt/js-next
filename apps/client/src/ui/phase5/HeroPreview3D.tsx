import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_MAIN_HERO_FORM_ID, type HeroState } from '@js/shared';
import {
  getHeroModel3DBinding,
  getHeroModel3DUrl,
  hasHeroModel3D,
} from '../../assets/hero-visual-registry';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { usePlayerStore } from '../../stores/player-store';
import {
  normalizeHeroGlbInstance,
  resolveHeroActionClipNames,
  resolveHeroGlbCandidates,
  sanitizeHeroRigScene,
  type HeroGlbCandidate,
} from '../../scenes/battle/hero3d/HeroGlbCache';

export { BUILT_HERO_GLB_IDS } from '../../scenes/battle/hero3d/HeroGlbCache';

export function hasBuiltHeroGlb(heroId: string): boolean {
  return hasHeroModel3D(heroId);
}

/** 返回该武将专属 3D 模型的站内 URL；未绑定索引时返回 null（绝不借用他人模型）。 */
export function getHeroModelUrl(heroId: string): string | null {
  return getHeroModel3DUrl(heroId);
}

/** 保留完整 PBR 贴图通道，通过 onBeforeCompile 叠加柔和三渲二色阶与边缘轮廓光 */
function applyStylizedPbrMaterial(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      // 关键修复：glTF 2.0 省略 metallicFactor 时 Three.js 默认 metalness=1.0（纯金属导致整身发黑），
      // 仅在无 metalnessMap 且命中默认 1.0 时回落为 0.08；有 roughnessMap/metalnessMap 时严格尊重 PBR 贴图
      if (!mat.metalnessMap && mat.metalness >= 0.95) {
        mat.metalness = 0.08;
      }
      if (!mat.roughnessMap && mat.roughness >= 0.85) {
        mat.roughness = 0.72;
      }
      mat.envMapIntensity = 0.52;
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <dithering_fragment>',
          `
          // 轻度三渲二明暗分段 + 柔和菲涅尔边缘轮廓光（NaN-safe 保护，完整保留 PBR Normal/ORM 细节）
          float nLen = length(vNormal);
          vec3 nrm = nLen > 1e-5 ? (vNormal / nLen) : vec3(0.0, 1.0, 0.0);
          float vLen = length(vViewPosition);
          vec3 viewDir = vLen > 1e-5 ? (vViewPosition / vLen) : vec3(0.0, 0.0, 1.0);
          float fresnel = pow(max(0.0, 1.0 - clamp(dot(nrm, viewDir), 0.0, 1.0)), 3.4);
          float lum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          float band = smoothstep(0.18, 0.24, lum) * 0.03 + smoothstep(0.55, 0.62, lum) * 0.02;
          gl_FragColor.rgb += gl_FragColor.rgb * band;
          gl_FragColor.rgb += vec3(0.55, 0.68, 0.92) * fresnel * 0.08;
          #include <dithering_fragment>
          `,
        );
      };
      mat.customProgramCacheKey = () => 'js-hero-preview-stylized-pbr-v4';
      mat.needsUpdate = true;
    }
    object.castShadow = true;
    object.receiveShadow = true;
    object.frustumCulled = false;
  });
}

function disposeObjectTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const item of materials) {
      if (item instanceof THREE.MeshStandardMaterial) {
        item.map?.dispose();
        item.normalMap?.dispose();
        item.roughnessMap?.dispose();
        item.metalnessMap?.dispose();
        item.aoMap?.dispose();
        item.emissiveMap?.dispose();
      } else if ('map' in item && item.map instanceof THREE.Texture) {
        item.map.dispose();
      }
      item.dispose();
    }
    object.geometry.dispose();
  });
}

interface HeroPreview3DProps {
  hero?: HeroState | null;
  /** 无完整 HeroState 时（例如图鉴/舞台占位）仅按 templateId 加载。 */
  templateId?: string;
  className?: string;
  /** 是否显示底部文件名胶囊（嵌入舞台/画廊时默认关闭，避免与底部形态切换条重叠）。 */
  showCaption?: boolean;
  /** 3D 不可用（无 WebGL / 模型加载失败）时通知上层自动降级到下一视觉形态。 */
  onUnavailable?: (reason: string) => void;
}

export function HeroPreview3D({ hero = null, templateId, className, showCaption = false, onUnavailable }: HeroPreview3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;
  const heroId = hero?.templateId ?? templateId ?? 'hero_main';
  const mainHeroFormId = usePlayerStore((s) => s.snapshot?.player?.mainHeroFormId ?? DEFAULT_MAIN_HERO_FORM_ID);
  const isProtagonist = heroId === 'hero_main' || heroId === 'hero_main_female';
  const effectiveFormId = isProtagonist ? mainHeroFormId : null;
  const modelBinding = getHeroModel3DBinding(heroId);
  const modelUrl = getHeroModel3DUrl(heroId);
  const modelBuilt = Boolean(modelBinding && modelUrl);
  const showcaseIdleClipName = modelBinding?.actions?.showcase_idle?.clip ?? null;
  const idleClipName = modelBinding?.actions?.idle?.clip ?? 'idle';
  const fitScale = modelBinding?.fit?.scale ?? 1;
  const fitOffsetX = modelBinding?.fit?.offsetX ?? 0;
  const fitOffsetY = modelBinding?.fit?.offsetY ?? 0;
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
    if (!modelBuilt || !modelUrl) {
      setStatus('unbuilt');
      return;
    }

    let disposed = false;
    setStatus('loading');

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch (error) {
      console.warn('[HeroPreview3D] WebGL 渲染器创建失败，已降级为无 3D 预览：', error);
      setStatus('error');
      onUnavailableRef.current?.('webgl-unavailable');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.cursor = 'grab';

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.58;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 1.25, 4.4);
    camera.lookAt(0, 1.0, 0);

    const hemi = new THREE.HemisphereLight(0xdcebff, 0x48526a, 0.95);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff4e0, 1.65);
    key.position.set(2.5, 4, 3.8);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xd2e4ff, 0.75);
    fill.position.set(-2.8, 2.2, 3.2);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0x9ac0ff, 1.45);
    rim.position.set(-3, 2.5, -3);
    scene.add(rim);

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
    let cameraBaseDist = 4.4;
    let cameraBaseY = 1.22;
    let cameraLookY = 0.96;
    const loader = new GLTFLoader();

    const mount = (gltf: GLTF, candidate: HeroGlbCandidate) => {
      if (disposed) {
        disposeObjectTree(gltf.scene);
        return;
      }
      const clips = gltf.animations;
      // Wave R3-D：高骨数共享骨架用别名表（showcase_idle → idle/stand）解析待机循环；基线保持原有解析链。
      let idleClip: THREE.AnimationClip | undefined;
      if (candidate.kind === 'baseline') {
        idleClip =
          (showcaseIdleClipName ? clips.find((clip) => clip.name === showcaseIdleClipName) : undefined) ??
          clips.find((clip) => clip.name.toLowerCase() === 'showcase_idle') ??
          clips.find((clip) => clip.name === idleClipName) ??
          clips.find((clip) => clip.name.toLowerCase() === 'idle') ??
          clips[0];
      } else {
        const resolvedIdle = resolveHeroActionClipNames(null, clips).showcase_idle;
        idleClip = (resolvedIdle ? clips.find((clip) => clip.name === resolvedIdle) : undefined) ?? clips[0];
      }

      const rawScene = gltf.scene;
      applyStylizedPbrMaterial(rawScene);
      const isMountedLvbu = heroId === 'hero_gen_86' && candidate.kind !== 'baseline';
      if (candidate.kind !== 'baseline') {
        sanitizeHeroRigScene(rawScene);
        // 骑乘/长兵器高模（如吕布 lvbu.glb）略高于步战但控制在台座比例内，统一脚底落在 Y=0
        const targetHeight = isMountedLvbu ? 2.05 : 1.92;
        const normalized = normalizeHeroGlbInstance(rawScene, targetHeight * fitScale, { idleClip: idleClip ?? null });
        modelRoot = normalized.wrapper;
        modelRoot.position.x += fitOffsetX * 0.01;
        modelRoot.position.y += fitOffsetY * 0.01;
      } else {
        modelRoot = rawScene;
        const box = new THREE.Box3().setFromObject(modelRoot);
        const size = box.getSize(new THREE.Vector3());
        const height = Math.max(size.y, 0.001);
        const scale = (1.92 / height) * fitScale;
        modelRoot.scale.setScalar(scale);
        box.setFromObject(modelRoot);
        modelRoot.position.y += -box.min.y + fitOffsetY * 0.01;
        modelRoot.position.x += -(box.min.x + box.max.x) / 2 + fitOffsetX * 0.01;
        modelRoot.position.z -= (box.min.z + box.max.z) / 2;
      }
      pivot.add(modelRoot);

      // 计算仅含可见节点的包围盒，避免已隐藏的特效面片（如 han1/v1/airbain）拉飞相机
      const fittedBox = new THREE.Box3();
      modelRoot.updateMatrixWorld(true);
      modelRoot.traverse((node) => {
        if (!(node instanceof THREE.Mesh) || !node.visible) return;
        let cur: THREE.Object3D | null = node.parent;
        while (cur) {
          if (!cur.visible) return;
          cur = cur.parent;
        }
        fittedBox.expandByObject(node);
      });
      if (fittedBox.isEmpty()) {
        fittedBox.setFromObject(modelRoot);
      }

      // 按可见主体自适应相机距离（fov=32° 下底部切换胶囊占下端约 25%，上沿留约 10% 余量，安全区≈65%），确保头翎、武器与四蹄圆台均不被裁切
      const fittedSize = fittedBox.getSize(new THREE.Vector3());
      const fovRad = THREE.MathUtils.degToRad(camera.fov);
      if (isMountedLvbu) {
        const halfSpanY = Math.max(fittedSize.y, 2.05) * 0.88;
        const distByHeight = halfSpanY / Math.tan(fovRad / 2);
        const widthDist = (Math.max(fittedSize.x, fittedSize.z) * 0.96 * 0.5) / (Math.tan(fovRad / 2) * Math.max(camera.aspect, 0.9));
        cameraBaseDist = THREE.MathUtils.clamp(Math.max(distByHeight, widthDist, 5.5), 5.5, 7.2);
        cameraLookY = Math.max(0.68, fittedBox.min.y + fittedSize.y * 0.42);
        cameraBaseY = cameraLookY + 0.34;
      } else {
        const focusHeight = Math.max(fittedSize.y, 1.5);
        const halfSpanY = focusHeight * 0.78;
        const distByHeight = halfSpanY / Math.tan(fovRad / 2);
        const widthDist = (Math.max(fittedSize.x, fittedSize.z) * 0.92 * 0.5) / (Math.tan(fovRad / 2) * Math.max(camera.aspect, 0.85));
        cameraBaseDist = THREE.MathUtils.clamp(Math.max(distByHeight, widthDist) * 1.08, 4.4, 6.2);
        cameraLookY = Math.max(0.62, fittedBox.min.y + focusHeight * 0.4);
        cameraBaseY = cameraLookY + 0.28;
      }

      mixer = new THREE.AnimationMixer(rawScene);
      if (idleClip) {
        const action = mixer.clipAction(idleClip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.play();
      }
      setStatus('ready');
    };

    // 候选顺序：试点高精 → 共享高骨数骨架（主角按性别+形态解析）→ 基线 15 骨；任一失败继续下一候选。
    const candidates = resolveHeroGlbCandidates(heroId, {
      baselineEntry: modelUrl,
      mainHeroFormId: effectiveFormId,
    });
    const tryLoad = (index: number): void => {
      if (disposed) return;
      const candidate = candidates[index];
      if (!candidate) {
        setStatus('error');
        onUnavailableRef.current?.('model-load-failed');
        return;
      }
      loader.load(
        resolvePublicAssetUrl(candidate.entry),
        (gltf) => {
          if (disposed) {
            disposeObjectTree(gltf.scene);
            return;
          }
          mount(gltf, candidate);
        },
        undefined,
        () => {
          if (disposed) return;
          tryLoad(index + 1);
        },
      );
    };
    tryLoad(0);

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
      camera.position.set(0, cameraLookY + (cameraBaseY - cameraLookY) * state.zoom, cameraBaseDist * state.zoom);
      camera.lookAt(0, cameraLookY, 0);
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
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      pedestal.geometry.dispose();
      (pedestal.material as THREE.Material).dispose();
      scene.environment = null;
      envRT.dispose();
      renderer.dispose();
      if (canvas.parentElement === host) host.removeChild(canvas);
    };
  }, [heroId, effectiveFormId, modelBuilt, modelUrl, showcaseIdleClipName, idleClipName, fitScale, fitOffsetX, fitOffsetY]);

  return (
    <div className={className ? `relative h-full w-full ${className}` : 'relative h-full w-full'} data-testid="hero-preview-3d">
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
      {status === 'ready' && showCaption ? (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-gold-300/30 bg-ink-900/70 px-3 py-1 text-[11px] text-gold-100">
          {hero?.name ?? '云策'} · {modelUrl?.split('/').pop() ?? `${heroId}.glb`}
        </div>
      ) : null}
    </div>
  );
}
