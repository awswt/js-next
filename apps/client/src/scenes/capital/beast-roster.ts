import * as THREE from 'three';

/**
 * 主城岛屿「灵兽来袭」事件的原版灵兽外观轮换表（Wave A1）。
 *
 * 素材来源：art/unified_upgrade_runs/batch_04_beasts_and_opening（原版 APK 灵兽 GLB，
 * 经 gltf-transform 转 512 WebP 贴图后存放于 public/assets/models/beasts/，共 4 只约 2.2MB）。
 * 外观仅按事件 id 做确定性哈希轮换（同 id 永远同外观），不改变任何服务端数值、战斗敌人或掉落逻辑。
 */
export interface BeastVisual {
  /** 素材短名（与原版资源包名一致，便于回溯） */
  id: string;
  /** 灵兽称谓（仅用于调试/日志，不直接展示给玩家） */
  name: string;
  /** 相对 public/assets 的 GLB 路径（交给 loadNormalizedCapitalGlb） */
  url: string;
  /** 目标 XZ 占地跨度（米） */
  targetSize: number;
  /** 网格数量（用于主城 DrawCall 估算：本体 + 投影各 1 DrawCall/网格） */
  meshes: number;
  /** 待机动画名匹配正则 */
  idlePattern: RegExp;
  /** 左右巡视摆首幅度（弧度） */
  swayAmplitude: number;
}

export const BEAST_ROSTER: readonly BeastVisual[] = [
  {
    id: 'whitetiger',
    name: '白虎',
    url: 'models/beasts/whitetiger.glb',
    targetSize: 3.0,
    meshes: 1,
    idlePattern: /stand/i,
    swayAmplitude: 0.32,
  },
  {
    id: 'hundun',
    name: '混沌',
    url: 'models/beasts/hundun.glb',
    targetSize: 3.0,
    meshes: 2,
    idlePattern: /stand/i,
    swayAmplitude: 0.36,
  },
  {
    id: 'lion01b',
    name: '瑞狮',
    url: 'models/beasts/lion01b.glb',
    targetSize: 2.9,
    meshes: 1,
    idlePattern: /stand/i,
    swayAmplitude: 0.34,
  },
  {
    id: 'beast01b',
    name: '上古异兽',
    url: 'models/beasts/beast01b.glb',
    targetSize: 2.8,
    meshes: 1,
    idlePattern: /stand/i,
    swayAmplitude: 0.38,
  },
];

/** FNV-1a 32 位哈希：把事件 id 映射到灵兽外观下标（确定性、无随机源、不依赖 Math.random） */
export function pickBeastForEvent(eventId: string): BeastVisual {
  let hash = 2166136261;
  for (let i = 0; i < eventId.length; i += 1) {
    hash ^= eventId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % BEAST_ROSTER.length;
  return BEAST_ROSTER[index] ?? BEAST_ROSTER[0]!;
}

/**
 * 把原版灵兽的 BLEND 材质稳定为「镂空裁切」的不透明渲染：
 * beast01b / hundun 的 baseColor 贴图 alpha 仅用于毛发与翼膜边缘镂空，但 GLTFLoader 会将其标为
 * transparent（不写深度、走透明队列），结果被事件光柱的加色混合整片冲淡、且无法投射阴影。
 * 改为 alphaTest 裁切后走不透明队列：本体可正确遮挡身后光柱、深度关系稳定，并恢复投影。
 * 仅处理 transparent 的 MeshStandardMaterial（含 MeshPhysicalMaterial）；已是 OPAQUE 的材质原样保留。
 *
 * Wave A1 P2 修复：先克隆材质再修改，绝不原地改动 SkeletonUtils/GLTF 缓存共享的材质，
 * 因此同一模型未来复用到战场/其他场景不会被连带改写；返回本次实例独占的克隆材质供卸载时 dispose。
 */
export function stabilizeBeastMaterials(root: THREE.Object3D): THREE.Material[] {
  const cloneCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
    let hasConverted = false;
    const nextMaterials = materials.map((material) => {
      if (!(material instanceof THREE.MeshStandardMaterial) || !material.transparent) {
        return material;
      }
      let cloned = cloneCache.get(material);
      if (!cloned) {
        cloned = material.clone();
        cloned.transparent = false;
        cloned.depthWrite = true;
        cloned.alphaTest = Math.max(cloned.alphaTest, 0.45);
        cloned.needsUpdate = true;
        cloneCache.set(material, cloned);
      }
      hasConverted = true;
      return cloned;
    });
    if (hasConverted) {
      obj.material = Array.isArray(obj.material) ? nextMaterials : nextMaterials[0]!;
      obj.castShadow = true;
    }
  });
  return Array.from(cloneCache.values());
}

/**
 * 释放单个灵兽实例独占的运行时资源（Wave A1 P2 收口）：
 * - AnimationMixer：stopAllAction + uncacheRoot 清空骨骼动作缓存与根绑定；
 * - 仅释放 stabilizeBeastMaterials 返回的克隆材质（不碰共享缓存几何体、贴图与原始材质）。
 */
export function disposeBeastRuntimeResources(params: {
  root: THREE.Object3D | null;
  mixer: THREE.AnimationMixer | null;
  ownedMaterials: readonly THREE.Material[];
}): void {
  const { root, mixer, ownedMaterials } = params;
  if (mixer) {
    mixer.stopAllAction();
    if (root) mixer.uncacheRoot(root);
  }
  for (const material of ownedMaterials) {
    material.dispose();
  }
}
