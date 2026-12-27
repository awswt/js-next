import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  RingGeometry,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { markSharedMaterial } from '../../assets/asset-registry';

/**
 * 主城 3D 场景静态几何合批与共享材质工具：
 * - 将无贴图 GLB 材质的 baseColor / roughness / metalness / emissive 编码进顶点属性，
 *   全主城静态建筑与园林共用 1 个 Shader Program（CapitalPackedPbrMaterial），大幅压降 DrawCall；
 * - 对共享同一 baseColorTexture 的有贴图子网格（如 wolf_hd 毛发）按贴图分组合并，
 *   同样保持原始贴图与线性顶点色乘算完全一致；
 * - 为 BuildingNode / CityEventNode 提供 visible=false 共享射线命中材质，保留大触控热区且零渲染 DrawCall。
 */

const SHARED_PBR_CACHE_KEY = 'js-capital-packed-pbr-v1';

let sharedCapitalPbrMaterial: MeshStandardMaterial | null = null;
let sharedHitResources: {
  cylinderGeo: CylinderGeometry;
  sphereGeo: SphereGeometry;
  ringGeo: RingGeometry;
  hitMat: MeshBasicMaterial;
} | null = null;

/**
 * 获取全主城共享的打包 PBR 材质：
 * 保持与 loadRawGltf 一致的 envMapIntensity(1.15) 与 roughness([0.28, 0.88]) 范围，
 * 同时通过顶点属性 aPbr(roughness, metalness) 与 aEmissive(vec3) 保留各材质原本光影表现。
 */
export function getSharedCapitalPbrMaterial(): MeshStandardMaterial {
  if (sharedCapitalPbrMaterial) return sharedCapitalPbrMaterial;
  const material = new MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 1,
    metalness: 1,
    envMapIntensity: 1.15,
  });
  material.customProgramCacheKey = () => SHARED_PBR_CACHE_KEY;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec2 aPbr;
attribute vec3 aEmissive;
varying vec2 vCapPbr;
varying vec3 vCapEmissive;`,
      )
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
vCapPbr = aPbr;
vCapEmissive = aEmissive;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vCapPbr;
varying vec3 vCapEmissive;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(vCapPbr.x, 0.28, 0.88);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
metalnessFactor = clamp(vCapPbr.y, 0.0, 1.0);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vCapEmissive;`,
      );
  };
  material.needsUpdate = true;
  markSharedMaterial(material);
  sharedCapitalPbrMaterial = material;
  return material;
}

/** 共享隐形射线命中资源（material.visible=false 会跳过渲染，Raycaster 仍正常命中）。 */
export function getSharedHitResources() {
  if (sharedHitResources) return sharedHitResources;
  sharedHitResources = {
    cylinderGeo: new CylinderGeometry(1, 1, 1, 12),
    sphereGeo: new SphereGeometry(1, 12, 8),
    ringGeo: new RingGeometry(0.93, 1, 48),
    hitMat: new MeshBasicMaterial({
      visible: false,
      depthWrite: false,
    }),
  };
  markSharedMaterial(sharedHitResources.hitMat);
  return sharedHitResources;
}

/** 场景彻底卸载时释放共享资源引用，下次进城自动重建。 */
export function disposeSharedCapitalResources(): void {
  if (sharedCapitalPbrMaterial) {
    sharedCapitalPbrMaterial.dispose();
    sharedCapitalPbrMaterial = null;
  }
  if (sharedHitResources) {
    sharedHitResources.cylinderGeo.dispose();
    sharedHitResources.sphereGeo.dispose();
    sharedHitResources.ringGeo.dispose();
    sharedHitResources.hitMat.dispose();
    sharedHitResources = null;
  }
}

interface MaterialParams {
  r: number;
  g: number;
  b: number;
  roughness: number;
  metalness: number;
  emR: number;
  emG: number;
  emB: number;
}

function readMaterialParams(material: Material): MaterialParams {
  const std = material as Partial<MeshStandardMaterial>;
  const color = std.color instanceof Color ? std.color : new Color('#ffffff');
  const emissive = std.emissive instanceof Color ? std.emissive : new Color('#000000');
  const emissiveIntensity = typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1;
  const rawRoughness = typeof std.roughness === 'number' ? std.roughness : 0.72;
  const roughness = Math.min(0.88, Math.max(0.28, rawRoughness));
  const metalness = typeof std.metalness === 'number' ? Math.min(1, Math.max(0, std.metalness)) : 0;
  return {
    r: color.r,
    g: color.g,
    b: color.b,
    roughness,
    metalness,
    emR: emissive.r * emissiveIntensity,
    emG: emissive.g * emissiveIntensity,
    emB: emissive.b * emissiveIntensity,
  };
}

function flipWinding(geo: BufferGeometry): void {
  const index = geo.getIndex();
  if (index) {
    const arr = index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1]!;
      arr[i + 1] = arr[i + 2]!;
      arr[i + 2] = tmp;
    }
    index.needsUpdate = true;
    return;
  }
  for (const attr of Object.values(geo.attributes)) {
    if (!(attr instanceof BufferAttribute)) continue;
    const size = attr.itemSize;
    const arr = attr.array as Float32Array;
    for (let i = 0; i + 2 < attr.count; i += 3) {
      const i1 = (i + 1) * size;
      const i2 = (i + 2) * size;
      for (let k = 0; k < size; k += 1) {
        const tmp = arr[i1 + k]!;
        arr[i1 + k] = arr[i2 + k]!;
        arr[i2 + k] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
}

function ensureFloat32VecAttribute(geo: BufferGeometry, name: string, itemSize: 2 | 3): void {
  const attr = geo.getAttribute(name);
  if (!attr) return;
  if (attr instanceof Float32BufferAttribute && attr.itemSize === itemSize && !attr.normalized) {
    return;
  }
  const count = attr.count;
  const arr = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i += 1) {
    arr[i * itemSize] = attr.getX(i);
    arr[i * itemSize + 1] = attr.getY(i);
    if (itemSize === 3) arr[i * itemSize + 2] = attr.getZ(i);
  }
  geo.setAttribute(name, new Float32BufferAttribute(arr, itemSize));
}

function preparePackedGeometry(
  sourceGeo: BufferGeometry,
  material: Material,
  transform: Matrix4,
  options: { includeUv: boolean; includePackedPbr: boolean },
): BufferGeometry {
  const cloned = sourceGeo.clone();
  const allowed = new Set<string>(['position', 'normal']);
  if (options.includeUv && cloned.getAttribute('uv')) allowed.add('uv');

  const existingColor = cloned.getAttribute('color');
  for (const key of Object.keys(cloned.attributes)) {
    if (!allowed.has(key)) cloned.deleteAttribute(key);
  }

  // 反量化 KHR_mesh_quantization (Int16 normalized) 到 Float32，防止 applyMatrix4 溢出及 mergeGeometries gpuType 不一致
  ensureFloat32VecAttribute(cloned, 'position', 3);
  ensureFloat32VecAttribute(cloned, 'normal', 3);
  if (options.includeUv) ensureFloat32VecAttribute(cloned, 'uv', 2);

  cloned.applyMatrix4(transform);
  if (transform.determinant() < 0) flipWinding(cloned);

  const pos = cloned.getAttribute('position');
  const count = pos ? pos.count : 0;
  if (!cloned.getAttribute('normal') && count > 0) cloned.computeVertexNormals();

  if (options.includeUv && !cloned.getAttribute('uv')) {
    cloned.setAttribute('uv', new Float32BufferAttribute(new Float32Array(count * 2), 2));
  }

  const p = readMaterialParams(material);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const cr = existingColor ? existingColor.getX(i) : 1;
    const cg = existingColor ? existingColor.getY(i) : 1;
    const cb = existingColor ? existingColor.getZ(i) : 1;
    colors[i * 3] = cr * p.r;
    colors[i * 3 + 1] = cg * p.g;
    colors[i * 3 + 2] = cb * p.b;
  }
  cloned.setAttribute('color', new Float32BufferAttribute(colors, 3));

  if (options.includePackedPbr) {
    const pbr = new Float32Array(count * 2);
    const emissive = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      pbr[i * 2] = p.roughness;
      pbr[i * 2 + 1] = p.metalness;
      emissive[i * 3] = p.emR;
      emissive[i * 3 + 1] = p.emG;
      emissive[i * 3 + 2] = p.emB;
    }
    cloned.setAttribute('aPbr', new Float32BufferAttribute(pbr, 2));
    cloned.setAttribute('aEmissive', new Float32BufferAttribute(emissive, 3));
  }

  return cloned;
}

/**
 * 合并一组几何体：若存在混合索引/非索引状态，自动统一转换为非索引再合并，
 * 避免 BufferGeometryUtils.mergeGeometries 返回 null。
 */
export function mergeNormalizedGeometries(geometries: BufferGeometry[]): BufferGeometry {
  if (geometries.length === 0) return new BufferGeometry();
  if (geometries.length === 1) {
    const single = geometries[0]!;
    single.computeBoundingBox();
    single.computeBoundingSphere();
    return single;
  }

  const allIndexed = geometries.every((g) => g.index !== null);
  const allNonIndexed = geometries.every((g) => g.index === null);
  const normalized =
    allIndexed || allNonIndexed
      ? geometries
      : geometries.map((g) => {
          if (!g.index) return g;
          const nonIdx = g.toNonIndexed();
          g.dispose();
          return nonIdx;
        });

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) return new BufferGeometry();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

function isOpaqueUntexturedStandard(material: Material): material is MeshStandardMaterial {
  if (!(material instanceof MeshStandardMaterial)) return false;
  if (material.transparent || material.alphaTest > 0) return false;
  return (
    !material.map &&
    !material.normalMap &&
    !material.roughnessMap &&
    !material.metalnessMap &&
    !material.emissiveMap &&
    !material.aoMap &&
    !material.bumpMap
  );
}

function getTextureBucketKey(material: Material): string | null {
  if (!(material instanceof MeshStandardMaterial)) return null;
  if (material.transparent || material.alphaTest > 0 || !material.map) return null;
  if (
    material.normalMap ||
    material.roughnessMap ||
    material.metalnessMap ||
    material.emissiveMap ||
    material.aoMap ||
    material.bumpMap
  ) {
    return null;
  }
  const r = Math.min(0.88, Math.max(0.28, material.roughness)).toFixed(2);
  const m = material.metalness.toFixed(2);
  return `${material.map.uuid}:${r}:${m}:${material.side}`;
}

export interface BatchHierarchyOptions {
  /** 需要保留原层级节点的名称集合（用于仍需播放 AnimationClip 的骨骼/部件） */
  preserveNodeNames?: ReadonlySet<string>;
}

/**
 * 将已归一化（已缩放/贴地）的主城根节点静态子网格按材质合批：
 * - 无贴图不透明 MeshStandardMaterial -> 合并为 1 个共享 CapitalPackedPbrMaterial 网格；
 * - 同贴图且 PBR 参数相近的 MeshStandardMaterial -> 合并为 1 个顶点色+贴图网格；
 * - 透明材质（如 bank.glb 的 glass）与 alphaTest 硬边遮罩材质按材质合批，并保留原 alphaMode 语义；
 * - 动画目标节点保留原位并可内部合批同材质。
 */
export function batchNormalizedHierarchy(
  root: Object3D,
  options: BatchHierarchyOptions = {},
): Object3D {
  root.updateMatrixWorld(true);
  const rootInv = root.matrixWorld.clone().invert();
  const preserveNames = options.preserveNodeNames ?? new Set<string>();

  const packedGeos: BufferGeometry[] = [];
  const texturedBuckets = new Map<string, { mat: MeshStandardMaterial; geos: BufferGeometry[] }>();
  const transparentBuckets = new Map<string, { mat: Material; geos: BufferGeometry[] }>();
  const preservedNodes: Object3D[] = [];

  const visit = (node: Object3D, insidePreserved: boolean): void => {
    const isPreservedRoot = !insidePreserved && preserveNames.has(node.name);
    if (isPreservedRoot) {
      // 保留该动画节点自身的局部变换，由外层 carrier 承接父级偏移，确保 AnimationMixer 轨道完全兼容
      if (node.parent && node.parent !== root) {
        const parentToRoot = rootInv.clone().multiply(node.parent.matrixWorld);
        const carrier = new Object3D();
        carrier.name = `${node.name}-carrier`;
        parentToRoot.decompose(carrier.position, carrier.quaternion, carrier.scale);
        carrier.add(node);
        preservedNodes.push(carrier);
      } else {
        preservedNodes.push(node);
      }
      return;
    }

    if (node instanceof Mesh && !Array.isArray(node.material)) {
      const mat = node.material;
      const rel = rootInv.clone().multiply(node.matrixWorld);

      if (mat.transparent || mat.alphaTest > 0) {
        const key = mat.uuid;
        let bucket = transparentBuckets.get(key);
        if (!bucket) {
          bucket = { mat, geos: [] };
          transparentBuckets.set(key, bucket);
        }
        bucket.geos.push(
          preparePackedGeometry(node.geometry, mat, rel, {
            includeUv: Boolean((mat as MeshStandardMaterial).map),
            includePackedPbr: false,
          }),
        );
      } else if (isOpaqueUntexturedStandard(mat)) {
        packedGeos.push(
          preparePackedGeometry(node.geometry, mat, rel, {
            includeUv: false,
            includePackedPbr: true,
          }),
        );
      } else {
        const texKey = getTextureBucketKey(mat);
        if (texKey) {
          let bucket = texturedBuckets.get(texKey);
          if (!bucket) {
            const sharedTexMat = mat.clone();
            sharedTexMat.color.set('#ffffff');
            sharedTexMat.vertexColors = true;
            sharedTexMat.needsUpdate = true;
            bucket = { mat: sharedTexMat, geos: [] };
            texturedBuckets.set(texKey, bucket);
          }
          bucket.geos.push(
            preparePackedGeometry(node.geometry, mat, rel, {
              includeUv: true,
              includePackedPbr: false,
            }),
          );
        } else {
          // 兜底保留未覆盖的特殊材质网格
          const fallbackGeo = node.geometry.clone();
          fallbackGeo.applyMatrix4(rel);
          const fallbackMesh = new Mesh(fallbackGeo, mat);
          fallbackMesh.name = node.name;
          preservedNodes.push(fallbackMesh);
        }
      }
    }

    for (const child of [...node.children]) {
      visit(child, insidePreserved || isPreservedRoot);
    }
  };

  visit(root, false);

  const batchedRoot = new Object3D();
  batchedRoot.name = `${root.name || 'capital-model'}-batched`;
  const pbrMaterial = getSharedCapitalPbrMaterial();

  if (packedGeos.length > 0) {
    const mesh = new Mesh(mergeNormalizedGeometries(packedGeos), pbrMaterial);
    mesh.name = 'batched-opaque';
    mesh.frustumCulled = false;
    batchedRoot.add(mesh);
  }

  for (const [key, bucket] of texturedBuckets) {
    const mesh = new Mesh(mergeNormalizedGeometries(bucket.geos), bucket.mat);
    mesh.name = `batched-tex-${key.slice(0, 8)}`;
    mesh.frustumCulled = false;
    batchedRoot.add(mesh);
  }

  for (const [key, bucket] of transparentBuckets) {
    const mat = bucket.mat.clone();
    if (mat.side === DoubleSide) mat.forceSinglePass = true;
    const mesh = new Mesh(mergeNormalizedGeometries(bucket.geos), mat);
    mesh.name = `batched-trans-${key.slice(0, 8)}`;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    batchedRoot.add(mesh);
  }

  for (const preserved of preservedNodes) {
    batchedRoot.add(preserved);
  }

  return batchedRoot;
}

/**
 * 将已包含单一（或少量）不透明无贴图材质的源 GLTF 场景归一化为「单位高度或指定尺寸」的单份打包 PBR BufferGeometry，
 * 供 InstancedMesh 或静态地标合并复用。
 */
export function buildPackedPbrGeometryFromScene(
  sourceScene: Object3D,
  options: {
    targetSize: number;
    fitAxis?: 'footprint' | 'height' | 'max';
    groundY?: boolean;
    worldMatrix?: Matrix4;
  },
): BufferGeometry | null {
  sourceScene.updateMatrixWorld(true);
  const rawBox = new Box3().setFromObject(sourceScene);
  const rawSize = new Vector3();
  const rawCenter = new Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const fitAxis = options.fitAxis ?? 'height';
  const refSpan =
    fitAxis === 'footprint'
      ? Math.max(0.001, rawSize.x, rawSize.z)
      : fitAxis === 'height'
        ? Math.max(0.001, rawSize.y)
        : Math.max(0.001, rawSize.x, rawSize.y, rawSize.z);
  const scale = options.targetSize / refSpan;
  const groundY = options.groundY ?? true;

  const normMatrix = new Matrix4().makeTranslation(
    -rawCenter.x * scale,
    groundY ? -rawBox.min.y * scale : -rawCenter.y * scale,
    -rawCenter.z * scale,
  );
  normMatrix.multiply(new Matrix4().makeScale(scale, scale, scale));

  const rootWorldInv = sourceScene.matrixWorld.clone().invert();
  const finalPrefix = options.worldMatrix
    ? options.worldMatrix.clone().multiply(normMatrix)
    : normMatrix;

  const geos: BufferGeometry[] = [];
  sourceScene.traverse((obj) => {
    if (!(obj instanceof Mesh) || Array.isArray(obj.material)) return;
    if (!isOpaqueUntexturedStandard(obj.material)) return;
    const localToScene = rootWorldInv.clone().multiply(obj.matrixWorld);
    const fullMatrix = finalPrefix.clone().multiply(localToScene);
    geos.push(
      preparePackedGeometry(obj.geometry, obj.material, fullMatrix, {
        includeUv: false,
        includePackedPbr: true,
      }),
    );
  });

  if (geos.length === 0) return null;
  return mergeNormalizedGeometries(geos);
}
