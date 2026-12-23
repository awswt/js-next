import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { HERO_3D_ACTION_NAMES, type Hero3DActionName, type Hero3DBinding } from '@js/shared';
import { markSharedAsset } from '../../../assets/asset-registry';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import {
  getHeroModel3DBinding,
  getHeroModel3DUrl,
  listHeroModel3DIds,
} from '../../../assets/hero-visual-registry';

export interface LoadedHeroGlb {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  /** 逻辑动作名 → 实际 GLB clip 名；由索引动作映射解析，缺省回退 idle。 */
  actionClipNames: Partial<Record<Hero3DActionName, string>>;
}

/**
 * 已构建专属 3D GLB 的武将集合：动态来自生成的视觉索引（tools/art-ingest），
 * 不再手写白名单；严禁未绑定模型的武将回退至其他武将 GLB。
 */
export const BUILT_HERO_GLB_IDS: ReadonlySet<string> = new Set(listHeroModel3DIds());

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF | null>>();

export function getHeroGlbAssetId(templateId: string): string | null {
  return getHeroModel3DBinding(templateId) ? templateId : null;
}

/** 将索引中的站内 `/assets/...` 路径挂到项目 BASE_URL 下，兼容子路径部署。 */
function toLoaderUrl(publicEntry: string): string {
  return resolvePublicAssetUrl(publicEntry);
}

/**
 * 为每个逻辑动作找到真实存在的 clip：
 * 显式 actions 优先（精确名），否则大小写不敏感匹配逻辑名，再回退 idle/首个 clip。
 * GLB 无任何动画时返回空映射，战斗节点不会创建无效 action。
 */
export function resolveHeroActionClipNames(
  binding: Hero3DBinding | null,
  animations: THREE.AnimationClip[],
): Partial<Record<Hero3DActionName, string>> {
  if (animations.length === 0) return {};
  const byLower = new Map<string, string>();
  for (const clip of animations) {
    const key = clip.name.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, clip.name);
  }
  const idleClip = byLower.get('idle') ?? animations[0]?.name;
  const resolved: Partial<Record<Hero3DActionName, string>> = {};
  for (const logical of HERO_3D_ACTION_NAMES) {
    const configured = binding?.actions?.[logical]?.clip;
    const exact = configured ? animations.find((clip) => clip.name === configured)?.name : undefined;
    const clipName = exact ?? byLower.get(logical) ?? idleClip;
    if (clipName) resolved[logical] = clipName;
  }
  return resolved;
}

function loadRawGltf(assetId: string, entry: string): Promise<GLTF | null> {
  const cacheKey = `${assetId}\u0000${entry}`;
  const existing = gltfCache.get(cacheKey);
  if (existing) return existing;
  const url = toLoaderUrl(entry);
  let failedSynchronously = false;
  const task = new Promise<GLTF | null>((resolve) => {
    try {
      loader.load(
        url,
        (gltf) => {
          // 保留 PBR 贴图通道：仅在无 roughnessMap 时设保守默认，不压平哑光布料与皮肤；兼容可选 morphTargetInfluences
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (Array.isArray(obj.morphTargetInfluences) && obj.morphTargetInfluences.length > 0) {
                obj.updateMorphTargets();
              }
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const mat of mats) {
                if (mat instanceof THREE.MeshStandardMaterial) {
                  // 关键修复：glTF 2.0 省略 metallicFactor 时 Three.js 默认 metalness=1.0（纯金属无漫反射），
                  // 会导致单材质烘焙贴图武将（脸/皮肤/衣袍）整身发黑！无 metalnessMap 且命中默认 1.0 时回落为 0.08 柔和介质。
                  if (!mat.metalnessMap && mat.metalness >= 0.95) {
                    mat.metalness = 0.08;
                  }
                  if (!mat.roughnessMap && mat.roughness >= 0.85) {
                    mat.roughness = 0.68;
                  }
                  mat.envMapIntensity = 1.15;
                  // 轻度战台轮廓光：保留完整 PBR Normal/ORM 通道，拉出武将辨识度（NaN-safe 保护，防止 HDR Bloom 黑屏）
                  mat.onBeforeCompile = (shader) => {
                    shader.fragmentShader = shader.fragmentShader.replace(
                      '#include <dithering_fragment>',
                      `
                      float bNLen = length(vNormal);
                      vec3 bNrm = bNLen > 1e-5 ? (vNormal / bNLen) : vec3(0.0, 1.0, 0.0);
                      float bVLen = length(vViewPosition);
                      vec3 bView = bVLen > 1e-5 ? (vViewPosition / bVLen) : vec3(0.0, 0.0, 1.0);
                      float bRim = pow(max(0.0, 1.0 - clamp(dot(bNrm, bView), 0.0, 1.0)), 3.0);
                      gl_FragColor.rgb += vec3(0.72, 0.84, 1.0) * bRim * 0.16;
                      #include <dithering_fragment>
                      `,
                    );
                  };
                  mat.customProgramCacheKey = () => 'js-battle-hero-pbr-readability-v3';
                  mat.needsUpdate = true;
                }
              }
            }
          });
          markSharedAsset(gltf.scene);
          resolve(gltf);
        },
        undefined,
        () => {
          // 加载失败不永久缓存，后续仍可重试（或由上层降级显示）。
          gltfCache.delete(cacheKey);
          resolve(null);
        },
      );
    } catch (error) {
      console.warn('[HeroGlbCache] GLB 加载启动失败，已降级为无 3D 模型：', error);
      failedSynchronously = true;
      gltfCache.delete(cacheKey);
      resolve(null);
    }
  });
  if (!failedSynchronously) gltfCache.set(cacheKey, task);
  return task;
}

/**
 * 异步获取并克隆独立骨骼的 3D 武将实例（使用 SkeletonUtils.clone 确保同场同名武将动画互不干扰）。
 * 未绑定专属 GLB 的武将严格返回 null（禁止跨武将借用 hero_main 等模型）。
 */
export async function acquireClonedHeroGlb(templateId: string): Promise<LoadedHeroGlb | null> {
  const assetId = getHeroGlbAssetId(templateId);
  const entry = getHeroModel3DUrl(templateId);
  if (!assetId || !entry) return null;
  const binding = getHeroModel3DBinding(templateId);
  let gltf: GLTF | null = null;
  try {
    gltf = await loadRawGltf(assetId, entry);
  } catch (error) {
    console.warn('[HeroGlbCache] 读取 GLB 失败，已降级为无 3D 模型：', error);
  }
  if (!gltf) return null;
  const cloned = SkeletonUtils.clone(gltf.scene);
  return {
    scene: cloned,
    animations: gltf.animations,
    actionClipNames: resolveHeroActionClipNames(binding, gltf.animations),
  };
}
