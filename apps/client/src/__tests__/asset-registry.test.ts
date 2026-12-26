import { describe, expect, it, vi } from 'vitest';
import {
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  Texture,
} from 'three';
import {
  AssetRegistry,
  AssetManifestSchema,
  createEmptyManifest,
  disposeObject3D,
  markSharedAsset,
  markSharedMaterial,
} from '../assets/asset-registry';
import {
  createBuildingModel,
  createEventModel,
  createProceduralMaterials,
  disposeProceduralModels,
} from '../assets/procedural-meshes';
import { BUILDING_TYPES, CITY_EVENT_TYPES } from '@js/shared';

const validManifest = {
  schemaVersion: 1,
  base: '/assets/',
  counts: { textures: 2, audio: 1, total: 3, bytes: 300, failures: 0 },
  assets: [
    {
      id: 'tex-face',
      kind: 'texture',
      category: 'faces',
      name: 'face1268',
      path: 'textures/faces/face1268.webp',
      format: 'webp',
    },
    {
      id: 'tex-bg',
      kind: 'texture',
      category: 'ui',
      name: 'bg',
      path: 'textures/ui/bg.webp',
      format: 'webp',
    },
    {
      id: 'aud-1',
      kind: 'audio',
      category: 'bgm',
      name: 'main',
      path: 'audio/bgm/main.mp3',
      format: 'mp3',
    },
  ],
};

describe('双轨资产注册表', () => {
  it('校验并加载 manifest，按 kind/category/path 查询', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(validManifest), { status: 200 }));
    const registry = new AssetRegistry({
      fetcher: fetcher as unknown as typeof fetch,
      urlResolver: (path) => `/assets/${path}`,
    });
    const manifest = await registry.load();
    expect(fetcher).toHaveBeenCalledWith('/assets/manifest.json', expect.any(Object));
    expect(manifest.counts.total).toBe(3);
    expect(registry.isLoaded()).toBe(true);
    expect(registry.getByKind('texture')).toHaveLength(2);
    expect(registry.getByCategory('faces')[0]?.name).toBe('face1268');
    expect(registry.getAsset('tex-bg')?.path).toBe('textures/ui/bg.webp');
    expect(registry.getGlbModels()).toEqual([]);
    expect(registry.getModelForBuilding('MAIN_HALL')).toBeNull();
    expect(registry.resolvePath('manifest.json')).toBe('/assets/manifest.json');
  });

  it('manifest 缺失或损坏时回退为空清单，不抛出异常', async () => {
    const fetcher = vi.fn(async () => new Response('not-json', { status: 200 }));
    const registry = new AssetRegistry({
      fetcher: fetcher as unknown as typeof fetch,
      urlResolver: (path) => `/assets/${path}`,
    });
    const manifest = await registry.load();
    expect(manifest.counts.total).toBe(0);
    expect(manifest.assets).toEqual([]);
    expect(registry.getError()).toBeTruthy();
    expect(createEmptyManifest().counts).toEqual({ textures: 0, audio: 0, total: 0, bytes: 0, failures: 0 });
    expect(AssetManifestSchema.safeParse(validManifest).success).toBe(true);
  });

  it('disposeObject3D 释放几何体、材质与贴图（含 ShaderMaterial uniforms）', () => {
    const geometry = new BufferGeometry();
    const texture = new Texture();
    const mapTexture = new Texture();
    const uniformTexture = new Texture();
    const material = new MeshStandardMaterial({ map: mapTexture });
    const shader = new ShaderMaterial({ uniforms: { uMap: { value: uniformTexture } } });
    const basic = new MeshBasicMaterial({ map: texture });
    const root = new Mesh(geometry, material);
    const childA = new Mesh(new BufferGeometry(), shader);
    const childB = new Mesh(new BufferGeometry(), basic);
    root.add(childA, childB);

    const geometrySpy = vi.spyOn(geometry, 'dispose');
    const materialSpy = vi.spyOn(material, 'dispose');
    const textureSpy = vi.spyOn(mapTexture, 'dispose');
    const uniformSpy = vi.spyOn(uniformTexture, 'dispose');
    const basicSpy = vi.spyOn(basic, 'dispose');
    const basicMapSpy = vi.spyOn(texture, 'dispose');

    disposeObject3D(root);
    expect(geometrySpy).toHaveBeenCalledOnce();
    expect(materialSpy).toHaveBeenCalledOnce();
    expect(textureSpy).toHaveBeenCalledOnce();
    expect(uniformSpy).toHaveBeenCalledOnce();
    expect(basicSpy).toHaveBeenCalledOnce();
    expect(basicMapSpy).toHaveBeenCalledOnce();
  });

  it('markSharedAsset 标记的共享几何体/材质/贴图不会被 disposeObject3D 误释放，实例级材质仍正常释放', () => {
    const sharedGeo = new BufferGeometry();
    const sharedTex = new Texture();
    const sharedMat = new MeshStandardMaterial({ map: sharedTex });
    const cachedTemplate = new Mesh(sharedGeo, sharedMat);
    markSharedAsset(cachedTemplate);

    // 模拟克隆实例复用共享几何体与贴图，既有替换的 ShaderMaterial，也有从共享材质 clone 出的实例材质
    const instanceShader = new ShaderMaterial({ uniforms: { uMap: { value: sharedTex } } });
    const clonedMat = sharedMat.clone();
    const clonedMesh = new Mesh(sharedGeo, [instanceShader, clonedMat]);

    const sharedGeoSpy = vi.spyOn(sharedGeo, 'dispose');
    const sharedTexSpy = vi.spyOn(sharedTex, 'dispose');
    const sharedMatSpy = vi.spyOn(sharedMat, 'dispose');
    const instanceShaderSpy = vi.spyOn(instanceShader, 'dispose');
    const clonedMatSpy = vi.spyOn(clonedMat, 'dispose');

    disposeObject3D(clonedMesh);
    expect(sharedGeoSpy).not.toHaveBeenCalled();
    expect(sharedTexSpy).not.toHaveBeenCalled();
    expect(sharedMatSpy).not.toHaveBeenCalled();
    expect(instanceShaderSpy).toHaveBeenCalledOnce();
    expect(clonedMatSpy).toHaveBeenCalledOnce();
  });

  it('markSharedMaterial 保护模块级共享材质及其贴图，克隆材质与实例几何体仍正常释放', () => {
    const sharedGeo = new BufferGeometry();
    const sharedTex = new Texture();
    const sharedMat = new MeshStandardMaterial({ map: sharedTex });
    markSharedMaterial(sharedMat);
    const clonedMat = sharedMat.clone();
    const root = new Mesh(sharedGeo, [sharedMat, clonedMat]);

    const geoSpy = vi.spyOn(sharedGeo, 'dispose');
    const texSpy = vi.spyOn(sharedTex, 'dispose');
    const sharedMatSpy = vi.spyOn(sharedMat, 'dispose');
    const clonedMatSpy = vi.spyOn(clonedMat, 'dispose');

    disposeObject3D(root);
    expect(geoSpy).toHaveBeenCalledOnce();
    expect(texSpy).not.toHaveBeenCalled();
    expect(sharedMatSpy).not.toHaveBeenCalled();
    expect(clonedMatSpy).toHaveBeenCalledOnce();
  });
});

describe('程序化双轨模型回退', () => {
  it('6 大建筑与 3 类事件均产出非空几何与顶点色，且按类型缓存共享', () => {
    for (const type of BUILDING_TYPES) {
      const model = createBuildingModel(type);
      expect(model.base.getAttribute('position').count).toBeGreaterThan(0);
      expect(model.glow.getAttribute('position').count).toBeGreaterThan(0);
      expect(model.base.getAttribute('color').count).toBe(model.base.getAttribute('position').count);
      expect(createBuildingModel(type)).toBe(model);
    }
    for (const type of CITY_EVENT_TYPES) {
      const model = createEventModel(type);
      expect(model.base.getAttribute('position').count).toBeGreaterThan(0);
      expect(model.glow.getAttribute('position').count).toBeGreaterThan(0);
      expect(createEventModel(type)).toBe(model);
    }
    const materials = createProceduralMaterials();
    expect(materials.base.vertexColors).toBe(true);
    expect(materials.base.metalness).toBeGreaterThan(0);
    expect(materials.glow.toneMapped).toBe(false);
    materials.base.dispose();
    materials.glow.dispose();
    expect(() => disposeProceduralModels()).not.toThrow();
  });
});
