import { z } from 'zod';
import {
  BufferGeometry,
  Line,
  Material,
  Mesh,
  Points,
  ShaderMaterial,
  Texture,
} from 'three';
import type { Object3D } from 'three';
import type { BuildingType } from '@js/shared';
import { resolveAssetUrl } from '../net/endpoints';

const AssetEntrySchema = z.object({
  id: z.string().min(1),
  kind: z.string().min(1),
  category: z.string().min(1),
  bundle: z.string().optional(),
  name: z.string().min(1),
  path: z.string().min(1),
  format: z.string().min(1),
  bytes: z.number().nonnegative().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  source: z.string().optional(),
});

export type AssetEntry = z.infer<typeof AssetEntrySchema>;

const CategoryStatSchema = z.object({
  count: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  bundleCount: z.number().int().nonnegative().optional(),
});

export type AssetCategoryStat = z.infer<typeof CategoryStatSchema>;

export const AssetManifestSchema = z.object({
  schemaVersion: z.number().int().positive(),
  generatedAt: z.string().optional(),
  generator: z.string().optional(),
  base: z.string().min(1),
  note: z.string().optional(),
  scope: z.unknown().optional(),
  counts: z.object({
    textures: z.number().int().nonnegative(),
    audio: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    failures: z.number().int().nonnegative(),
  }),
  byCategory: z.record(z.string(), CategoryStatSchema).optional(),
  elapsedSec: z.number().optional(),
  assets: z.array(AssetEntrySchema),
  failures: z.array(z.unknown()).optional(),
});

export type AssetManifest = z.infer<typeof AssetManifestSchema>;

export function createEmptyManifest(): AssetManifest {
  return {
    schemaVersion: 1,
    base: '/assets/',
    counts: { textures: 0, audio: 0, total: 0, bytes: 0, failures: 0 },
    byCategory: {},
    assets: [],
    failures: [],
  };
}

export interface AssetRegistryOptions {
  fetcher?: typeof fetch;
  urlResolver?: (assetPath: string) => string;
}

/**
 * 双轨资产注册表：
 * 1) 预读 public/assets/manifest.json（当前为 549 WebP + 93 MP3）；
 * 2) .glb 模型为空时由 procedural-meshes.ts 提供程序化 PBR 国风模型。
 */
export class AssetRegistry {
  private manifest: AssetManifest | null = null;
  private loadPromise: Promise<AssetManifest> | null = null;
  private error: string | null = null;
  private readonly fetcher: typeof fetch;
  private readonly urlResolver: (assetPath: string) => string;

  constructor(options: AssetRegistryOptions = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.urlResolver = options.urlResolver ?? resolveAssetUrl;
  }

  load(force = false): Promise<AssetManifest> {
    if (this.manifest && !force) return Promise.resolve(this.manifest);
    if (this.loadPromise && !force) return this.loadPromise;
    this.error = null;
    const promise = this.fetchManifest().finally(() => {
      if (this.loadPromise === promise) this.loadPromise = null;
    });
    this.loadPromise = promise;
    return promise;
  }

  private async fetchManifest(): Promise<AssetManifest> {
    try {
      const response = await this.fetcher(this.urlResolver('manifest.json'), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`manifest 请求失败（HTTP ${response.status}）`);
      const raw: unknown = await response.json();
      const parsed = AssetManifestSchema.safeParse(raw);
      if (!parsed.success) {
        throw new Error(`manifest 校验失败：${parsed.error.issues[0]?.message ?? '格式错误'}`);
      }
      this.manifest = parsed.data;
      return parsed.data;
    } catch (error) {
      this.error = error instanceof Error ? error.message : '资产清单加载失败';
      const fallback = createEmptyManifest();
      this.manifest = fallback;
      return fallback;
    }
  }

  getManifest(): AssetManifest | null {
    return this.manifest;
  }

  getError(): string | null {
    return this.error;
  }

  isLoaded(): boolean {
    return this.manifest !== null;
  }

  getAssets(): AssetEntry[] {
    return this.manifest?.assets ?? [];
  }

  getByKind(kind: string): AssetEntry[] {
    return this.getAssets().filter((asset) => asset.kind === kind);
  }

  getByCategory(category: string): AssetEntry[] {
    return this.getAssets().filter((asset) => asset.category === category);
  }

  getAsset(pathOrId: string): AssetEntry | null {
    return this.getAssets().find((asset) => asset.path === pathOrId || asset.id === pathOrId) ?? null;
  }

  getGlbModels(): AssetEntry[] {
    return this.getAssets().filter(
      (asset) => asset.format === 'glb' || asset.format === 'gltf' || /\.(glb|gltf)$/i.test(asset.path),
    );
  }

  /** 预留给后续 GLB 建筑资产；当前 manifest 无模型时返回 null，触发程序化模型回退。 */
  getModelForBuilding(_buildingType: BuildingType): AssetEntry | null {
    return null;
  }

  resolvePath(assetPath: string): string {
    return this.urlResolver(assetPath);
  }
}

export const assetRegistry = new AssetRegistry();

const TEXTURE_DISPOSE_KEYS: readonly string[] = [
  'map',
  'lightMap',
  'aoMap',
  'emissiveMap',
  'bumpMap',
  'normalMap',
  'displacementMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'envMap',
  'specularMap',
  'gradientMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'specularColorMap',
  'specularIntensityMap',
  'anisotropyMap',
];

const sharedAssets = new WeakSet<BufferGeometry | Material | Texture>();

function isSharedAsset(obj: BufferGeometry | Material | Texture | null | undefined): boolean {
  return obj != null && sharedAssets.has(obj);
}

/**
 * 标记模块级共享缓存的几何体、材质与贴图（如 HeroGlbCache、OriginalFxProPlayer）：
 * 场景卸载调用 disposeObject3D 时将跳过这些共享 GPU 资源，避免下一次进战场重复上传或材质损坏。
 * 使用 WeakSet 按对象引用标识，避免写入 userData 后被 Material.clone() / Geometry.clone() 静默继承。
 */
export function markSharedAsset(root: Object3D): void {
  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Line || object instanceof Points) {
      if (object.geometry instanceof BufferGeometry) {
        sharedAssets.add(object.geometry);
      }
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) {
        if (!(material instanceof Material)) continue;
        sharedAssets.add(material);
        const record = material as unknown as Record<string, unknown>;
        for (const key of TEXTURE_DISPOSE_KEYS) {
          const value = record[key];
          if (value instanceof Texture) {
            sharedAssets.add(value);
          }
        }
        if (material instanceof ShaderMaterial) {
          for (const uniform of Object.values(material.uniforms)) {
            const value: unknown = uniform.value;
            if (value instanceof Texture) {
              sharedAssets.add(value);
            }
          }
        }
      }
    }
  });
}

/** 标记单个模块级共享材质及其贴图，避免 disposeObject3D 误释放。 */
export function markSharedMaterial(material: Material): void {
  sharedAssets.add(material);
  const record = material as unknown as Record<string, unknown>;
  for (const key of TEXTURE_DISPOSE_KEYS) {
    const value = record[key];
    if (value instanceof Texture) sharedAssets.add(value);
  }
  if (material instanceof ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      const value: unknown = uniform.value;
      if (value instanceof Texture) sharedAssets.add(value);
    }
  }
}

/**
 * 切场景/卸载时统一释放非共享的几何体、材质与贴图，防止 WebGL 显存泄漏；
 * 已由 markSharedAsset 标记的模块级缓存资源会被自动保留。
 */
export function disposeObject3D(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse((object) => {
    if (object instanceof Mesh || object instanceof Line || object instanceof Points) {
      if (object.geometry instanceof BufferGeometry && !isSharedAsset(object.geometry)) {
        geometries.add(object.geometry);
      }
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) {
        if (material instanceof Material) materials.add(material);
      }
    }
  });

  for (const material of materials) {
    const record = material as unknown as Record<string, unknown>;
    for (const key of TEXTURE_DISPOSE_KEYS) {
      const value = record[key];
      if (value instanceof Texture && !isSharedAsset(value)) textures.add(value);
    }
    if (material instanceof ShaderMaterial) {
      for (const uniform of Object.values(material.uniforms)) {
        const value: unknown = uniform.value;
        if (value instanceof Texture && !isSharedAsset(value)) textures.add(value);
      }
    }
  }

  for (const texture of textures) texture.dispose();
  for (const material of materials) {
    if (!isSharedAsset(material)) material.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
}
