import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { resolveAssetUrl } from '../../../net/endpoints';

export interface LoadedHeroGlb {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
}

/**
 * 已构建落盘专属 3D GLB 模型的武将集合（严禁未建模型武将回退至其他武将 GLB）。
 */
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

const loader = new GLTFLoader();
const gltfCache = new Map<string, Promise<GLTF | null>>();

export function getHeroGlbAssetId(templateId: string): string | null {
  return BUILT_HERO_GLB_IDS.has(templateId) ? templateId : null;
}

function loadRawGltf(assetId: string): Promise<GLTF | null> {
  const existing = gltfCache.get(assetId);
  if (existing) return existing;
  const url = resolveAssetUrl(`models/heroes/${assetId}.glb`);
  const task = new Promise<GLTF | null>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        // 确保高精 PBR 贴图与材质在 WebGL2 ACESFilmic 管线下鲜明立体
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.roughness = Math.min(mat.roughness, 0.72);
                mat.envMapIntensity = 1.15;
                mat.needsUpdate = true;
              }
            }
          }
        });
        resolve(gltf);
      },
      undefined,
      () => resolve(null),
    );
  });
  gltfCache.set(assetId, task);
  return task;
}

/**
 * 异步获取并克隆独立骨骼的 3D 武将实例（使用 SkeletonUtils.clone 确保同场同名武将动画互不干扰）。
 * 未构建专属 GLB 的武将严格返回 null（禁止跨武将借用 hero_main 等模型）。
 */
export async function acquireClonedHeroGlb(templateId: string): Promise<LoadedHeroGlb | null> {
  const assetId = getHeroGlbAssetId(templateId);
  if (!assetId) return null;
  const gltf = await loadRawGltf(assetId);
  if (!gltf) return null;
  const cloned = SkeletonUtils.clone(gltf.scene);
  return {
    scene: cloned,
    animations: gltf.animations,
  };
}
