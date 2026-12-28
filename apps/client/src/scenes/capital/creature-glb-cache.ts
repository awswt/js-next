import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { resolveAssetUrl } from '../../net/endpoints';
import { markSharedAsset } from '../../assets/asset-registry';
import { batchNormalizedHierarchy } from './capital-batch';

export interface NormalizedCapitalGlb {
  root: THREE.Group;
  animations: THREE.AnimationClip[];
  width: number;
  height: number;
  depth: number;
}

export interface NormalizeGlbOptions {
  /** 目标世界尺寸（米） */
  targetSize: number;
  /** 缩放参考维度：footprint 按 XZ 最大跨度，height 按高度，max 按三轴最大值 */
  fitAxis?: 'footprint' | 'height' | 'max';
  /** 是否将底部贴齐 y = 0（建筑/植被/陆地生物默认 true，飞行生物可 false 居中） */
  groundY?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** 是否对静态同材质子网格进行合批（默认 true）；传入正则时仅保留匹配动画片段的目标节点不被合批 */
  batchStatic?: boolean;
  activeAnimationPattern?: RegExp | null;
}

export interface WingFlapShaderOptions {
  /** 躯干半宽（该范围内保持稳定不弯折） */
  bodyHalfWidth: number;
  /** 翼尖上下扑动幅度 */
  amplitude: number;
  /** 沿翼展传播的弹性相位延迟 */
  waveFreq: number;
  /** 扑翼角速度 */
  flapSpeed: number;
  /** 初始相位 */
  phase: number;
}

export interface DragonSwimShaderOptions {
  /** 龙身游动摆幅 */
  amplitude: number;
  /** 沿身体轴线的波数 */
  waveFreq: number;
  /** 游动频率 */
  swimSpeed: number;
  /** 初始相位 */
  phase: number;
}

const loader = new GLTFLoader();
const rawGltfCache = new Map<string, Promise<GLTF | null>>();

export function loadRawCapitalGltf(relativePath: string): Promise<GLTF | null> {
  const existing = rawGltfCache.get(relativePath);
  if (existing) return existing;
  const url = /^https?:\/\//i.test(relativePath) ? relativePath : resolveAssetUrl(relativePath);
  const task = new Promise<GLTF | null>((resolve) => {
    loader.load(
      url,
      (gltf) => {
        // 原始缓存场景会被 SkeletonUtils.clone 共享几何体/材质/贴图，标记为跨场共享资产，
        // 防止退出战斗时 disposeObject3D 误销毁缓存资源。
        markSharedAsset(gltf.scene);
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.frustumCulled = false;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (mat instanceof THREE.MeshStandardMaterial) {
                mat.envMapIntensity = Math.max(mat.envMapIntensity, 1.15);
                mat.roughness = Math.min(0.88, Math.max(0.28, mat.roughness));
                // 开启各向异性过滤与三线性过滤，减轻 41° 斜视角下远景背景贴图拉伸颗粒感与闪烁
                for (const tex of [mat.map, mat.emissiveMap, mat.normalMap, mat.roughnessMap]) {
                  if (!tex) continue;
                  tex.anisotropy = Math.max(tex.anisotropy, 4);
                  tex.minFilter = THREE.LinearMipmapLinearFilter;
                  tex.magFilter = THREE.LinearFilter;
                  tex.generateMipmaps = true;
                }
                mat.needsUpdate = true;
              }
            }
          }
        });
        resolve(gltf);
      },
      undefined,
      () => {
        rawGltfCache.delete(relativePath);
        resolve(null);
      },
    );
  });
  rawGltfCache.set(relativePath, task);
  return task;
}

/**
 * 计算模型在自身坐标系下的真实包围盒。
 * 注意：THREE.Box3.setFromObject 对 SkinnedMesh 只取未蒙皮的绑定几何包围盒（原版灵兽该盒既偏移又偏小），
 * 会导致蒙皮生物居中错位、贴地悬空、归一化尺寸失真；这里对蒙皮网格改用蒙皮后的顶点范围参与并集，
 * 静态网格与 setFromObject 语义保持一致。
 */
function computeModelBounds(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  const temp = new THREE.Box3();
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      obj.computeBoundingBox();
      if (obj.boundingBox) {
        temp.copy(obj.boundingBox).applyMatrix4(obj.matrixWorld);
        bounds.union(temp);
      }
      return;
    }
    if (obj instanceof THREE.Mesh) {
      const geometry = obj.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (geometry.boundingBox) {
        temp.copy(geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        bounds.union(temp);
      }
    }
  });
  if (bounds.isEmpty()) bounds.setFromObject(root);
  return bounds;
}

function collectAnimatedNodeNames(
  animations: readonly THREE.AnimationClip[],
  pattern?: RegExp | null,
): Set<string> {
  const names = new Set<string>();
  if (!pattern) return names;
  for (const clip of animations) {
    if (!pattern.test(clip.name)) continue;
    for (const track of clip.tracks) {
      const nodeName = track.name.split('.')[0];
      if (nodeName) names.add(nodeName);
    }
  }
  return names;
}

/**
 * 加载、独立克隆并按包围盒自动居中、贴地与等比缩放任意主城 GLB 模型。
 * 默认会将静态子网格合并为极少 DrawCall（仅保留 activeAnimationPattern 命中的动画节点）。
 */
export async function loadNormalizedCapitalGlb(
  relativePath: string,
  options: NormalizeGlbOptions,
): Promise<NormalizedCapitalGlb | null> {
  const gltf = await loadRawCapitalGltf(relativePath);
  if (!gltf) return null;

  const cloned = SkeletonUtils.clone(gltf.scene);
  const shouldBatch = options.batchStatic !== false;
  const preserveNodeNames = collectAnimatedNodeNames(
    gltf.animations,
    options.activeAnimationPattern,
  );
  const modelRoot = shouldBatch
    ? batchNormalizedHierarchy(cloned, { preserveNodeNames })
    : cloned;
  modelRoot.updateMatrixWorld(true);

  const rawBox = computeModelBounds(modelRoot);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const fitAxis = options.fitAxis ?? 'max';
  const refSpan =
    fitAxis === 'footprint'
      ? Math.max(0.001, rawSize.x, rawSize.z)
      : fitAxis === 'height'
        ? Math.max(0.001, rawSize.y)
        : Math.max(0.001, rawSize.x, rawSize.y, rawSize.z);
  const scale = options.targetSize / refSpan;

  const groundY = options.groundY ?? true;
  modelRoot.scale.setScalar(scale);
  modelRoot.position.set(
    -rawCenter.x * scale,
    groundY ? -rawBox.min.y * scale : -rawCenter.y * scale,
    -rawCenter.z * scale,
  );

  const castShadow = options.castShadow ?? false;
  const receiveShadow = options.receiveShadow ?? false;
  modelRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const isTransparent = Boolean(mat?.transparent);
      obj.castShadow = castShadow && !isTransparent;
      obj.receiveShadow = receiveShadow;
      obj.frustumCulled = false;
    }
  });

  const root = new THREE.Group();
  root.add(modelRoot);
  return {
    root,
    animations: gltf.animations,
    width: rawSize.x * scale,
    height: rawSize.y * scale,
    depth: rawSize.z * scale,
  };
}

/**
 * 为高模展翅飞禽与真 3D 蝴蝶注入 GPU 弹性波浪振翅着色器（零 CPU 蒙皮开销，翼尖柔和滞后弯曲）。
 * 返回可供 useFrame 推进的 uTime uniform 引用数组。
 */
export function attachWingFlapShader(
  root: THREE.Object3D,
  opts: WingFlapShaderOptions,
): Array<{ value: number }> {
  const timeUniforms: Array<{ value: number }> = [];
  const matCache = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = srcMats.map((src) => {
      const cached = matCache.get(src);
      if (cached) return cached;
      const clonedMat = src.clone();
      const uTime = { value: 0 };
      timeUniforms.push(uTime);
      clonedMat.customProgramCacheKey = () =>
        `wing-flap-${opts.bodyHalfWidth.toFixed(3)}-${opts.waveFreq.toFixed(2)}`;
      clonedMat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uFlapTime = uTime;
        shader.uniforms.uBodyHalf = { value: opts.bodyHalfWidth };
        shader.uniforms.uFlapAmp = { value: opts.amplitude };
        shader.uniforms.uWaveFreq = { value: opts.waveFreq };
        shader.uniforms.uFlapSpeed = { value: opts.flapSpeed };
        shader.uniforms.uFlapPhase = { value: opts.phase };
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uFlapTime;
uniform float uBodyHalf;
uniform float uFlapAmp;
uniform float uWaveFreq;
uniform float uFlapSpeed;
uniform float uFlapPhase;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
float wfSpan = max(0.0, abs(transformed.x) - uBodyHalf);
if (wfSpan > 0.0001) {
  float wfAngle = uFlapTime * uFlapSpeed + uFlapPhase - wfSpan * uWaveFreq;
  float wfBend = sin(wfAngle);
  transformed.y += wfBend * pow(wfSpan, 1.28) * uFlapAmp;
  transformed.x -= (1.0 - cos(wfBend * 0.42)) * wfSpan * 0.22 * sign(transformed.x);
}`,
          );
      };
      clonedMat.needsUpdate = true;
      matCache.set(src, clonedMat);
      return clonedMat;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0]!;
  });

  return timeUniforms;
}

/**
 * 为东方神龙注入 GPU 蜿蜒御空游动着色器（沿身体纵轴产生柔和 S 形波浪律动）。
 */
export function attachDragonSwimShader(
  root: THREE.Object3D,
  opts: DragonSwimShaderOptions,
): Array<{ value: number }> {
  const timeUniforms: Array<{ value: number }> = [];
  const matCache = new Map<THREE.Material, THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = srcMats.map((src) => {
      const cached = matCache.get(src);
      if (cached) return cached;
      const clonedMat = src.clone();
      const uTime = { value: 0 };
      timeUniforms.push(uTime);
      clonedMat.customProgramCacheKey = () => `dragon-swim-${opts.waveFreq.toFixed(2)}`;
      clonedMat.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uSwimTime = uTime;
        shader.uniforms.uSwimAmp = { value: opts.amplitude };
        shader.uniforms.uSwimFreq = { value: opts.waveFreq };
        shader.uniforms.uSwimSpeed = { value: opts.swimSpeed };
        shader.uniforms.uSwimPhase = { value: opts.phase };
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uSwimTime;
uniform float uSwimAmp;
uniform float uSwimFreq;
uniform float uSwimSpeed;
uniform float uSwimPhase;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
float drWave = uSwimTime * uSwimSpeed + uSwimPhase - transformed.z * uSwimFreq;
transformed.x += sin(drWave) * uSwimAmp;
transformed.y += cos(drWave * 0.72) * (uSwimAmp * 0.55);`,
          );
      };
      clonedMat.needsUpdate = true;
      matCache.set(src, clonedMat);
      return clonedMat;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0]!;
  });

  return timeUniforms;
}
