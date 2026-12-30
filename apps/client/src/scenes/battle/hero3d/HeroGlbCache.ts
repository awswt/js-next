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
import heroArtAliases from '../../../assets/hero-art-aliases.generated.json';
import heroRigIndex from '../../../assets/hero-rig-index.generated.json';

const HERO_ART_ALIASES = heroArtAliases as Readonly<Record<string, string>>;

function resolveHeroAliasId(templateId: string): string {
  if (Object.prototype.hasOwnProperty.call(HERO_ART_ALIASES, templateId)) {
    return HERO_ART_ALIASES[templateId]!;
  }
  return templateId;
}

export interface LoadedHeroGlb {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  /** 逻辑动作名 → 实际 GLB clip 名；由索引动作映射与原版 clip 别名表解析。 */
  actionClipNames: Partial<Record<Hero3DActionName, string>>;
  /** 骨架与材质显存体检摘要（用于 Wave C 试点与后续全量 A4 排雷）。 */
  rigDiagnostics?: HeroGlbRigDiagnostics;
}

export interface HeroGlbRigDiagnostics {
  boneCount: number;
  skinnedMeshCount: number;
  meshCount: number;
  materialCount: number;
  textureCount: number;
  estimatedTextureVramBytes: number;
  isPilotRig: boolean;
  sourceEntry: string;
  /** Wave R3-D：本次实例是否加载自共享高骨数骨架（原版 36–47 骨压缩产物）。 */
  isSharedRig?: boolean;
  /** Wave R3-D：共享骨架 stem（同一 stem 的武将共用一份 GLB，绝不跨武将借用）。 */
  rigStem?: string;
  rawSize?: readonly [number, number, number];
  normalizedScale?: number;
}

/**
 * 原版 Unity 36–49 骨 / 24 骨共享骨架的 clip 命名别名表：
 * - 修正旧逻辑仅匹配 idle/attack/ultimate/hit/die 时回退 animations[0]（会把 attack01 误当作待机循环！）的缺陷。
 */
export const HERO_GLB_CLIP_ALIASES: Readonly<Record<Hero3DActionName, readonly string[]>> = {
  idle: ['idle', 'stand', 'stand01', 'idle01'],
  showcase_idle: ['showcase_idle', 'idle', 'stand', 'stand01', 'idle01'],
  attack: ['attack', 'attack01', 'attack03', 'atk'],
  ultimate: ['ultimate', 'attack02', 'attack04', 'skill', 'skill01', 'jump'],
  hit: ['hit', 'damage', 'hurt', 'blow'],
  die: ['die', 'dead', 'death'],
};

/**
 * 轨道 3（Wave C）3 名试点武将的压缩 GLB 原型映射（用户当前上阵阵容：云霄、美猴王、孟获）：
 * - 默认对这 3 名试点武将开启，并预留 `?pilot3d=0` 或 `localStorage.setItem('js_pilot_3d', '0')`
 *   开关随时回退 15 骨基线做 A/B 对比，其余 392 名武将保持基线零回归。
 */
export const PILOT_HERO_GLB_URLS: Readonly<Record<string, string>> = {
  hero_gen_276: '/assets/models/heroes_pilot/hero_gen_276_pilot.glb', // 云霄（swordmaster03，21 骨）
  hero_gen_3007: '/assets/models/heroes_pilot/hero_gen_3007_pilot.glb', // 美猴王（monkey01b，35 骨）
  hero_gen_90: '/assets/models/heroes_pilot/hero_gen_90_pilot.glb', // 孟获（beastrider01b，最大单 Skin 30 骨，3 skins）
};

const PILOT_STORAGE_KEY = 'js_pilot_3d';

export function isPilotHero3DEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    const param = params.get('pilot3d');
    if (param === '0' || param === 'false') return false;
    if (param === '1' || param === 'true') return true;
    const saved = window.localStorage?.getItem(PILOT_STORAGE_KEY);
    if (saved === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function getPilotHeroModel3DUrl(templateId: string): string | null {
  const targetId = Object.prototype.hasOwnProperty.call(PILOT_HERO_GLB_URLS, templateId)
    ? templateId
    : resolveHeroAliasId(templateId);
  if (!Object.prototype.hasOwnProperty.call(PILOT_HERO_GLB_URLS, targetId)) return null;
  return PILOT_HERO_GLB_URLS[targetId] ?? null;
}

/* ============================================================================
 * Wave R3-D（报告第 81 章 · 36–47 骨武将 GLB 全量替换）：共享骨架索引
 * ----------------------------------------------------------------------------
 * - 索引由 scripts/art/import-wave-r3-hero-rigs.mjs 从仓外离线压缩产物生成：
 *   136 套按 stem 去重的共享骨架 GLB（零 Draco/Meshopt、全 WebP），395 名武将中
 *   280 名有原版骨架映射，其中 264 名满足完整五动作契约（idle/attack/ultimate/hit/die）。
 * - 映射缺失（115 名）或骨架契约不完整（16 名，含蒙皮缺失/缺动作）的武将一律
 *   走基线 15 骨 GLB，由程序化姿态兜底；严禁跨武将借用骨架。
 * - 可用 `?rig3d=0` 或 `localStorage.setItem('js_rig_3d', '0')` 一键回退基线做 A/B。
 * ========================================================================== */

export interface HeroRigIndexEntry {
  entry: string;
  bytes: number;
  sha256: string;
  bones: number;
  skins: number;
  meshes: number;
  clips: string[];
  clipMap: Partial<Record<Hero3DActionName, string>>;
  tier: string;
  contractReady: boolean;
  usable: boolean;
  rejectReason?: string;
  reportMissingClips?: string[];
}

interface HeroRigIndexShape {
  schemaVersion: number;
  rigs: Record<string, HeroRigIndexEntry>;
  heroes: Record<string, { stem: string }>;
}

const HERO_RIG_INDEX = heroRigIndex as unknown as HeroRigIndexShape;
const RIG_STORAGE_KEY = 'js_rig_3d';

export interface HeroRigBinding {
  heroId: string;
  stem: string;
  entry: string;
  bones: number;
  tier: string;
}

/**
 * 原版男女主角四形态（1001 乱世 / 1002 不败 / 1003 神翎 / 1004 灵法）高骨数共享骨架映射：
 * - batch_14_all_heroes_cel_pro 已为 hero1（8动作）、heroine01（8动作）、heroine03（9动作）补齐完整动作与净边赛璐璐贴图，
 *   男女主角四形态现全部绑定各自独立高模骨架，不再借用 hero02 / heroine02。
 */
const PROTAGONIST_FORM_RIG_MAP: Readonly<Record<'MALE' | 'FEMALE', Readonly<Record<string, { stem: string; bones: number }>>>> = {
  MALE: {
    '1001': { stem: 'hero1', bones: 54 },
    '1002': { stem: 'hero03', bones: 48 },
    '1003': { stem: 'hero02', bones: 54 },
    '1004': { stem: 'hero04', bones: 54 },
  },
  FEMALE: {
    '1001': { stem: 'heroine01', bones: 31 },
    '1002': { stem: 'heroine03', bones: 31 },
    '1003': { stem: 'heroine02', bones: 31 },
    '1004': { stem: 'heroine04', bones: 30 },
  },
};

export function resolveProtagonistRigBinding(
  templateId: string,
  mainHeroFormId?: string | null,
): HeroRigBinding | null {
  if (templateId !== 'hero_main' && templateId !== 'hero_main_female') return null;
  const gender = templateId === 'hero_main_female' ? 'FEMALE' : 'MALE';
  const formKey = mainHeroFormId && Object.prototype.hasOwnProperty.call(PROTAGONIST_FORM_RIG_MAP[gender], mainHeroFormId)
    ? mainHeroFormId
    : '1001';
  const chosen = PROTAGONIST_FORM_RIG_MAP[gender][formKey]!;
  return {
    heroId: templateId,
    stem: chosen.stem,
    entry: `/assets/models/heroes_rigs/${chosen.stem}.glb`,
    bones: chosen.bones,
    tier: 'protagonist-form',
  };
}

export function isHeroRig3DEnabled(): boolean {
  try {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    const param = params.get('rig3d');
    if (param === '0' || param === 'false') return false;
    if (param === '1' || param === 'true') return true;
    const saved = window.localStorage?.getItem(RIG_STORAGE_KEY);
    if (saved === '0') return false;
    return true;
  } catch {
    return true;
  }
}

/**
 * 运行时排除的共享骨架 stem：
 * Wave R4-Art-6 已从原版 `.unity3d` 包无损重建全部 6 套骑兵/孙权（3 SMR 或 2 SMR+挂骨剑）
 * 并为 3 套弓兵补回原版贴图且通过 WebP 512 校验，当前排除集合已清空。
 */
export const RUNTIME_EXCLUDED_RIG_STEMS: ReadonlySet<string> = new Set([]);

/** 原版共享骨架中混入的未蒙皮特效/控制器节点名，运行期隐藏且不参与包围盒归一化。 */
const RIG_FX_NODE_NAME_RE = /^(han\d*|v\d+(?:\.\d+)?|airbain\d*|cast_\d+|hicube_\d+|1juezheng(?:\.\d+)?|judubaofa.*|ctl\s)/i;
const RIG_FX_PARENT_NAME_RE = /^(airb|light_di|st|firering_l(?:\.\d+)?)$/i;
const RIG_FX_MATERIAL_NAME_RE = /^(fbfb_\d+|feng_hit\d+|zhujiao_magic1|zhujiao_cyb\d+|zhujiao_gsj|light_di-change_\d+|mingyue_g\d+|yan\s*\d*|dragonk_\d+)$/i;

function hasFxAncestor(obj: THREE.Object3D): boolean {
  let cur = obj.parent;
  while (cur) {
    if (RIG_FX_PARENT_NAME_RE.test(cur.name || '')) return true;
    cur = cur.parent;
  }
  return false;
}

function isFxMaterialName(obj: THREE.Mesh): boolean {
  const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
  return mats.length > 0 && mats.every((m) => m && RIG_FX_MATERIAL_NAME_RE.test(m.name || ''));
}

/**
 * 清理原版 Unity 导出共享骨架中的未蒙皮特效面片（如 dengchanyu01 的 y=126 han1、
 * nezha01 的 60 倍大 v1/v2、lvbu 的脚底光环 airbain/cast/hicube、xiezijing 的 ctl 控制器）。
 * 仅在场景包含 SkinnedMesh 时执行，绝不隐藏挂骨武器（如 houyi 弓 / medic 杖 / wizard 法杖）。
 */
export function sanitizeHeroRigScene(root: THREE.Object3D): number {
  let hasSkinnedMesh = false;
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) hasSkinnedMesh = true;
  });
  if (!hasSkinnedMesh) return 0;

  let hiddenCount = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.SkinnedMesh) return;
    const nodeName = obj.name || '';
    const parentName = obj.parent?.name || '';
    const shouldHide =
      RIG_FX_NODE_NAME_RE.test(nodeName) ||
      RIG_FX_NODE_NAME_RE.test(parentName) ||
      hasFxAncestor(obj) ||
      isFxMaterialName(obj);
    if (shouldHide && obj.visible) {
      obj.visible = false;
      hiddenCount += 1;
    }
  });
  return hiddenCount;
}

/** 武将 → 可用共享骨架绑定（同名补录别名复用基准骨架）；无映射、骨架缺失、契约不可用或已知散架/灰模时严格返回 null（回退基线）。 */
export function getHeroRigBinding(templateId: string): HeroRigBinding | null {
  const targetId = Object.prototype.hasOwnProperty.call(HERO_RIG_INDEX.heroes, templateId)
    ? templateId
    : resolveHeroAliasId(templateId);
  if (!Object.prototype.hasOwnProperty.call(HERO_RIG_INDEX.heroes, targetId)) return null;
  const mapped = HERO_RIG_INDEX.heroes[targetId];
  if (!mapped || !Object.prototype.hasOwnProperty.call(HERO_RIG_INDEX.rigs, mapped.stem)) return null;
  if (RUNTIME_EXCLUDED_RIG_STEMS.has(mapped.stem)) return null;
  const rig = HERO_RIG_INDEX.rigs[mapped.stem];
  if (!rig || !rig.usable || !rig.entry) return null;
  return { heroId: templateId, stem: mapped.stem, entry: rig.entry, bones: rig.bones, tier: rig.tier };
}

export function getHeroRigModel3DUrl(templateId: string): string | null {
  return getHeroRigBinding(templateId)?.entry ?? null;
}

export type HeroGlbSourceKind = 'pilot' | 'rig' | 'baseline';

export interface HeroGlbCandidate {
  kind: HeroGlbSourceKind;
  entry: string;
  stem?: string;
}

/**
 * 解析某武将的 GLB 候选加载顺序：试点高精（若命中且开启）→ 共享高骨数骨架（若映射可用且开启）→ 基线 15 骨。
 * 纯函数，不触网；调用方按序尝试，首个加载成功者生效，失败继续向后回退。
 */
export function resolveHeroGlbCandidates(
  templateId: string,
  options: { preferPilot?: boolean; preferRig?: boolean; baselineEntry?: string | null; mainHeroFormId?: string | null } = {},
): HeroGlbCandidate[] {
  const baselineEntry = options.baselineEntry ?? getHeroModel3DUrl(templateId);
  if (!baselineEntry) return [];
  const candidates: HeroGlbCandidate[] = [];
  const usePilot = options.preferPilot ?? isPilotHero3DEnabled();
  const pilotEntry = usePilot ? getPilotHeroModel3DUrl(templateId) : null;
  if (pilotEntry) candidates.push({ kind: 'pilot', entry: pilotEntry });
  const useRig = options.preferRig ?? isHeroRig3DEnabled();
  if (useRig) {
    // 仅当调用方显式传入主角形态（1001..1004）时启用男女主四形态高骨数骨架，保持未传形态时的旧索引契约不变。
    const protagRig = options.mainHeroFormId
      ? resolveProtagonistRigBinding(templateId, options.mainHeroFormId)
      : null;
    const rig = protagRig ?? getHeroRigBinding(templateId);
    if (rig && rig.entry !== pilotEntry && rig.entry !== baselineEntry) {
      candidates.push({ kind: 'rig', entry: rig.entry, stem: rig.stem });
    }
  }
  candidates.push({ kind: 'baseline', entry: baselineEntry });
  return candidates;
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
 * 1) 显式 binding.actions[logical].clip 精确匹配；
 * 2) 原版/现代别名表匹配（stand → idle, attack01 → attack, attack02/04 → ultimate, damage/blow → hit, dead → die）；
 * 3) 回退已解析出的 idleClip（不再盲目回退 animations[0]，防止将 attack01 当成待机循环）。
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
  const findAlias = (logical: Hero3DActionName): string | undefined => {
    for (const alias of HERO_GLB_CLIP_ALIASES[logical]) {
      const hit = byLower.get(alias);
      if (hit) return hit;
    }
    return undefined;
  };
  const idleConfigured = binding?.actions?.idle?.clip;
  const idleExact = idleConfigured ? animations.find((clip) => clip.name === idleConfigured)?.name : undefined;
  const idleClip = idleExact ?? findAlias('idle') ?? animations[0]?.name;
  const resolved: Partial<Record<Hero3DActionName, string>> = {};
  for (const logical of HERO_3D_ACTION_NAMES) {
    const configured = binding?.actions?.[logical]?.clip;
    const exact = configured ? animations.find((clip) => clip.name === configured)?.name : undefined;
    const clipName = exact ?? findAlias(logical) ?? idleClip;
    if (clipName) resolved[logical] = clipName;
  }
  return resolved;
}

/** 目标标准战台身高（与 15 骨基线 hero_gen_276 / 3007 / 90 的 1.95m 严格对齐）。 */
export const HERO_GLB_TARGET_HEIGHT: Readonly<Record<string, number>> = {
  hero_gen_90: 2.2, // 孟获骑乘巨兽（按 stand 首帧实测身高归一化，保持骑士气势不过巨）
};
const DEFAULT_HERO_GLB_HEIGHT = 1.95;

/** 武器/外伸挂件网格名匹配：归一化居中与测高时优先取躯干网格，防止大剑/弯刀/金箍棒拉偏站位。 */
const WEAPON_MESH_NAME_RE = /(?:^|[^a-z])(blade|sword|weapon|gun|spear|bow|staff|axe|halberd|prop|fx)(?:[^a-z]|$)/i;
/** 躯干/主体名称守卫：避免 axe_body、spear_hero 等主体网格在全量推广时被误判为武器剔除。 */
const BODY_MESH_NAME_RE = /(?:^|[^a-z])(body|torso|head|hero|character)(?:[^a-z]|$)/i;

export function isWeaponMeshName(name: string): boolean {
  if (!name) return false;
  if (BODY_MESH_NAME_RE.test(name)) return false;
  return WEAPON_MESH_NAME_RE.test(name);
}

export interface NormalizeHeroGlbOptions {
  /** 可选待机动画 clip：传入时先采样 t=0 姿态再算包围盒，避免 rest pose 挂件偏移或猛兽起身/趴伏差。 */
  idleClip?: THREE.AnimationClip | null;
}

interface HeroNormalizationSpec {
  applied: boolean;
  rawSize: [number, number, number];
  scaleFactor: number;
  pivotPosition: [number, number, number];
  hiddenNodePaths: string[];
}

// 同一 entry 的克隆体拓扑完全一致，归一化缩放/偏移/隐藏节点可复用，避免每单位重复 CPU 蒙皮采样。
const heroNormalizationCache = new Map<string, HeroNormalizationSpec>();
const heroDiagnosticsCache = new Map<string, HeroGlbRigDiagnostics>();

function clearHeroDerivedCacheForEntry(entry: string): void {
  const prefix = `${entry}|`;
  for (const key of [...heroNormalizationCache.keys()]) {
    if (key.startsWith(prefix)) heroNormalizationCache.delete(key);
  }
  for (const key of [...heroDiagnosticsCache.keys()]) {
    if (key.startsWith(prefix)) heroDiagnosticsCache.delete(key);
  }
}

function collectChildPath(obj: THREE.Object3D, root: THREE.Object3D): string | null {
  const segments: number[] = [];
  let current: THREE.Object3D | null = obj;
  while (current && current !== root) {
    const parent: THREE.Object3D | null = current.parent;
    if (!parent) return null;
    segments.push(parent.children.indexOf(current));
    current = parent;
  }
  return current === root ? segments.reverse().join('/') : null;
}

function resolveChildPath(root: THREE.Object3D, path: string): THREE.Object3D | null {
  if (!path) return null;
  let current: THREE.Object3D = root;
  for (const segment of path.split('/')) {
    const next = current.children[Number(segment)];
    if (!next) return null;
    current = next;
  }
  return current;
}

function computeHeroNormalizationSpec(
  clonedScene: THREE.Object3D,
  targetHeight = DEFAULT_HERO_GLB_HEIGHT,
  options: NormalizeHeroGlbOptions = {},
): HeroNormalizationSpec {
  const hiddenNodePaths: string[] = [];

  let tempMixer: THREE.AnimationMixer | null = null;
  if (options.idleClip) {
    try {
      tempMixer = new THREE.AnimationMixer(clonedScene);
      const act = tempMixer.clipAction(options.idleClip);
      act.reset().play();
      tempMixer.update(0);
    } catch {
      // 若动画轨道与骨架不完全匹配，安全回退至绑定姿势
      tempMixer = null;
    }
  }
  clonedScene.updateMatrixWorld(true);

  const bodyBox = new THREE.Box3();
  const skinnedBox = new THREE.Box3();
  const allBox = new THREE.Box3();
  const meshBox = new THREE.Box3();
  const skinnedVertices = new THREE.Vector3();
  const blended = new THREE.Vector3();
  const tempPt = new THREE.Vector3();
  const skinMat = new THREE.Matrix4();
  const skinMats: THREE.Matrix4[] = [];
  let foundBody = false;
  let foundSkinned = false;
  let foundAny = false;
  const outlierCandidates: Array<{ obj: THREE.Mesh; box: THREE.Box3 }> = [];

  clonedScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
    // 祖先被隐藏时同样跳过
    let ancestor: THREE.Object3D | null = obj.parent;
    while (ancestor) {
      if (!ancestor.visible) return;
      ancestor = ancestor.parent;
    }
    const isWeaponMesh = isWeaponMeshName(obj.name || '');
    meshBox.makeEmpty();
    let computed = false;
    if (obj instanceof THREE.SkinnedMesh) {
      const geom = obj.geometry;
      const pos = geom.getAttribute('position');
      const skinIndex = geom.getAttribute('skinIndex');
      const skinWeight = geom.getAttribute('skinWeight');
      const skeleton = obj.skeleton;
      if (pos && pos.count > 0 && skinIndex && skinWeight && skeleton && skeleton.bones.length > 0) {
        // 按 glTF 蒙皮规范直接用 bones[j].matrixWorld × boneInverses[j] 求真实世界坐标，
        // 避免 applyBoneTransform 受 bindMatrix/attached 模式影响导致 rot/scale 双重相乘或偏移。
        skeleton.update();
        const boneCount = Math.min(skeleton.bones.length, skeleton.boneInverses.length);
        while (skinMats.length < boneCount) skinMats.push(new THREE.Matrix4());
        for (let b = 0; b < boneCount; b += 1) {
          skinMats[b]!.multiplyMatrices(skeleton.bones[b]!.matrixWorld, skeleton.boneInverses[b]!);
        }
        const step = Math.max(1, Math.floor(pos.count / 512));
        for (let i = 0; i < pos.count; i += step) {
          skinnedVertices.fromBufferAttribute(pos, i);
          blended.set(0, 0, 0);
          let wSum = 0;
          for (let k = 0; k < 4; k += 1) {
            const w = skinWeight.getComponent(i, k);
            if (w <= 0) continue;
            const j = skinIndex.getComponent(i, k);
            if (j < 0 || j >= boneCount) continue;
            skinMat.copy(skinMats[j]!);
            tempPt.copy(skinnedVertices).applyMatrix4(skinMat);
            blended.addScaledVector(tempPt, w);
            wSum += w;
          }
          if (wSum <= 1e-6) {
            blended.copy(skinnedVertices).applyMatrix4(obj.matrixWorld);
          } else if (Math.abs(wSum - 1) > 1e-3) {
            blended.multiplyScalar(1 / wSum);
          }
          if (Number.isFinite(blended.x) && Number.isFinite(blended.y) && Number.isFinite(blended.z)) {
            meshBox.expandByPoint(blended);
          }
        }
        computed = !meshBox.isEmpty();
      }
    }
    if (!computed) {
      meshBox.setFromObject(obj);
    }
    if (!meshBox.isEmpty()) {
      if (obj instanceof THREE.SkinnedMesh) {
        skinnedBox.union(meshBox);
        foundSkinned = true;
        allBox.union(meshBox);
        foundAny = true;
        if (!isWeaponMesh) {
          bodyBox.union(meshBox);
          foundBody = true;
        }
      } else {
        outlierCandidates.push({ obj, box: meshBox.clone() });
      }
    }
  });

  // 异常偏移/超大未蒙皮网格安全阀：若已有蒙皮主体，排除尺寸 > 主体身高 3 倍或远离主体中心 > 6 倍身高的残留特效片
  const refHeight = foundSkinned && !skinnedBox.isEmpty() ? Math.max(skinnedBox.getSize(new THREE.Vector3()).y, 1e-4) : 0;
  const refCenter = foundSkinned && !skinnedBox.isEmpty() ? skinnedBox.getCenter(new THREE.Vector3()) : null;
  for (const cand of outlierCandidates) {
    if (refHeight > 0 && refCenter) {
      const cSize = cand.box.getSize(new THREE.Vector3());
      const cCenter = cand.box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(cSize.x, cSize.y, cSize.z);
      const dist = cCenter.distanceTo(refCenter);
      if (maxDim > refHeight * 3 || dist > refHeight * 6) {
        cand.obj.visible = false;
        const hiddenPath = collectChildPath(cand.obj, clonedScene);
        if (hiddenPath) hiddenNodePaths.push(hiddenPath);
        continue;
      }
    }
    allBox.union(cand.box);
    foundAny = true;
    if (!isWeaponMeshName(cand.obj.name || '')) {
      bodyBox.union(cand.box);
      foundBody = true;
    }
  }

  if (tempMixer) {
    tempMixer.stopAllAction();
    tempMixer.uncacheRoot(clonedScene);
  }

  const activeBox = foundBody && !bodyBox.isEmpty() ? bodyBox : allBox;
  if (!foundAny || activeBox.isEmpty()) {
    return { applied: false, rawSize: [0, 0, 0], scaleFactor: 1, pivotPosition: [0, 0, 0], hiddenNodePaths };
  }

  const size = activeBox.getSize(new THREE.Vector3());
  const center = activeBox.getCenter(new THREE.Vector3());
  const rawSize: [number, number, number] = [
    Number(size.x.toFixed(4)),
    Number(size.y.toFixed(4)),
    Number(size.z.toFixed(4)),
  ];
  const height = Math.max(size.y, 1e-4);
  const scaleFactor = targetHeight / height;
  const applicable = Number.isFinite(scaleFactor) && scaleFactor > 1e-4 && scaleFactor < 1e4;
  return {
    applied: applicable,
    rawSize,
    scaleFactor,
    pivotPosition: [-center.x * scaleFactor, -activeBox.min.y * scaleFactor, -center.z * scaleFactor],
    hiddenNodePaths,
  };
}

function applyHeroNormalizationSpec(
  clonedScene: THREE.Object3D,
  spec: HeroNormalizationSpec,
): { wrapper: THREE.Group; rawSize: [number, number, number]; scaleFactor: number } {
  const wrapper = new THREE.Group();
  wrapper.name = 'hero-glb-normalized-root';
  const pivot = new THREE.Group();
  pivot.name = 'hero-glb-normalize-pivot';
  pivot.add(clonedScene);
  wrapper.add(pivot);
  for (const path of spec.hiddenNodePaths) {
    const node = resolveChildPath(clonedScene, path);
    if (node) node.visible = false;
  }
  if (spec.applied) {
    // 变换作用在独立 pivot 上，保留 clonedScene 原生平移/旋转/0.01 缩放不被覆盖
    pivot.scale.setScalar(spec.scaleFactor);
    pivot.position.set(spec.pivotPosition[0], spec.pivotPosition[1], spec.pivotPosition[2]);
    wrapper.updateMatrixWorld(true);
  }
  return {
    wrapper,
    rawSize: [spec.rawSize[0], spec.rawSize[1], spec.rawSize[2]],
    scaleFactor: Number(spec.scaleFactor.toFixed(4)),
  };
}

/**
 * 将原始 Unity 导出骨架（含 0.01cm 缩放节点或 12.87m 巨型偏移根节点的 beastrider01b）
 * 包裹进统一归一化 Group，缩放至目标身高、居中 X/Z 并把脚底精确贴合 Y=0。
 */
export function normalizeHeroGlbInstance(
  clonedScene: THREE.Object3D,
  targetHeight = DEFAULT_HERO_GLB_HEIGHT,
  options: NormalizeHeroGlbOptions = {},
): { wrapper: THREE.Group; rawSize: [number, number, number]; scaleFactor: number } {
  const spec = computeHeroNormalizationSpec(clonedScene, targetHeight, options);
  return applyHeroNormalizationSpec(clonedScene, spec);
}

/** 估算 GLB 场景骨架数量与未压缩 GPU 贴图显存占用（RGBA8 × 1.33 mipmap 因子）。 */
export function analyzeHeroGlbSkeleton(
  scene: THREE.Object3D,
  options: { isPilotRig?: boolean; sourceEntry?: string } = {},
): HeroGlbRigDiagnostics {
  let maxBoneCount = 0;
  let skinnedMeshCount = 0;
  let meshCount = 0;
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  let estimatedTextureVramBytes = 0;

  scene.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      skinnedMeshCount += 1;
      const len = obj.skeleton?.bones?.length ?? 0;
      if (len > maxBoneCount) maxBoneCount = len;
    }
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        materials.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial) {
          const slots = [
            mat.map,
            mat.normalMap,
            mat.roughnessMap,
            mat.metalnessMap,
            mat.emissiveMap,
            mat.aoMap,
          ];
          for (const tex of slots) {
            if (!tex || textures.has(tex)) continue;
            textures.add(tex);
            const img = tex.image as { width?: number; height?: number } | undefined;
            const w = img?.width ?? 0;
            const h = img?.height ?? 0;
            if (w > 0 && h > 0) {
              estimatedTextureVramBytes += Math.round(w * h * 4 * 1.33);
            }
          }
        }
      }
    }
  });

  return {
    boneCount: maxBoneCount,
    skinnedMeshCount,
    meshCount,
    materialCount: materials.size,
    textureCount: textures.size,
    estimatedTextureVramBytes,
    isPilotRig: Boolean(options.isPilotRig),
    sourceEntry: options.sourceEntry ?? '',
  };
}

/**
 * 复用战场英雄轻量轮廓光注入与程序缓存键（供真实英雄材质与休眠期着色器预热共用，避免键漂移）。
 */
export function applyHeroReadabilityShader(mat: THREE.MeshStandardMaterial): void {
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

function stabilizeHeroGlbMaterials(scene: THREE.Object3D): void {
  // 保留 PBR 贴图通道：仅在无 roughnessMap 时设保守默认，不压平哑光布料与皮肤；兼容可选 morphTargetInfluences
  // 战场使用假底座阴影不启用 shadowMap，显式关闭 castShadow/receiveShadow 避免保留多余阴影着色器变体
  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    if (Array.isArray(obj.morphTargetInfluences) && obj.morphTargetInfluences.length > 0) {
      obj.updateMorphTargets();
    }
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      // 屏蔽 Unity 重导出残留的空贴图白模材质
      if (mat && /^DefaultMaterial/i.test(mat.name || '') && mat instanceof THREE.MeshStandardMaterial && !mat.map) {
        obj.visible = false;
        continue;
      }
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      // 关键修复：glTF 2.0 省略 metallicFactor 时 Three.js 默认 metalness=1.0（纯金属无漫反射），
      // 会导致单材质烘焙贴图武将（脸/皮肤/衣袍）整身发黑！无 metalnessMap 且命中默认 1.0 时回落为 0.08 柔和介质。
      if (!mat.metalnessMap && mat.metalness >= 0.95) {
        mat.metalness = 0.08;
      }
      if (!mat.roughnessMap && mat.roughness >= 0.85) {
        mat.roughness = 0.68;
      }
      mat.envMapIntensity = 1.15;
      // 透明双面材质（如主角女法袍摆）默认会被 three 拆成背面+正面两趟绘制；强制单趟渲染，
      // 避免单个武将模型占用 2× 绘制数（视觉差异仅为极薄的透明层叠顺序）。
      if (mat.transparent && mat.side === THREE.DoubleSide) {
        mat.forceSinglePass = true;
      }
      // 轻度战台轮廓光：保留完整 PBR Normal/ORM 通道，拉出武将辨识度（NaN-safe 保护，防止 HDR Bloom 黑屏）
      applyHeroReadabilityShader(mat);
    }
  });
}

const SHARED_TEXTURE_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'displacementMap',
  'lightMap',
  'envMap',
] as const;

/** 显式释放模块级共享 GLB 场景持有的几何体、材质与贴图 GPU 资源（仅在 clearHeroGlbCache 时调用）。 */
export function disposeSharedGlbScene(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry instanceof THREE.BufferGeometry) {
        geometries.add(obj.geometry);
      }
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        if (mat instanceof THREE.Material) materials.add(mat);
      }
    }
  });

  for (const mat of materials) {
    const record = mat as unknown as Record<string, unknown>;
    for (const key of SHARED_TEXTURE_KEYS) {
      const tex = record[key];
      if (tex instanceof THREE.Texture) textures.add(tex);
    }
  }

  for (const tex of textures) tex.dispose();
  for (const mat of materials) mat.dispose();
  for (const geom of geometries) geom.dispose();
}

let cacheGeneration = 0;
const MAX_HERO_GLB_CACHE = 36;

function touchGltfCacheKey(cacheKey: string, value: Promise<GLTF | null>): void {
  gltfCache.delete(cacheKey);
  gltfCache.set(cacheKey, value);
}

/**
 * 温和裁剪 GLB 共享缓存（保留最近使用的 maxEntries 套骨架），
 * 退出战斗时调用它替代全清空，既控制移动端显存峰值，又避免热缓存进战重复解码与纹理重传。
 */
export function trimHeroGlbCache(maxEntries = MAX_HERO_GLB_CACHE): void {
  const limit = Math.max(0, Math.floor(maxEntries));
  while (gltfCache.size > limit) {
    const oldestKey = gltfCache.keys().next().value as string | undefined;
    if (!oldestKey) break;
    const evicted = gltfCache.get(oldestKey);
    gltfCache.delete(oldestKey);
    clearHeroDerivedCacheForEntry(oldestKey);
    if (evicted) {
      void evicted.then((gltf) => {
        if (gltf) disposeSharedGlbScene(gltf.scene);
      });
    }
  }
}

function loadRawGltf(entry: string): Promise<GLTF | null> {
  // GLB 场景与动画由 URL 唯一决定；按资源地址共享解码结果，避免不同 assetId 重复解码同一模型/骨架。
  const cacheKey = entry;
  const existing = gltfCache.get(cacheKey);
  if (existing) {
    touchGltfCacheKey(cacheKey, existing);
    return existing;
  }
  const generation = cacheGeneration;
  const url = toLoaderUrl(entry);
  let failedSynchronously = false;
  const task = new Promise<GLTF | null>((resolve) => {
    try {
      loader.load(
        url,
        (gltf) => {
          if (generation !== cacheGeneration) {
            disposeSharedGlbScene(gltf.scene);
            resolve(null);
            return;
          }
          stabilizeHeroGlbMaterials(gltf.scene);
          markSharedAsset(gltf.scene);
          resolve(gltf);
        },
        undefined,
        () => {
          // 加载失败不永久缓存，后续仍可重试（或由上层降级显示）。
          if (generation === cacheGeneration) gltfCache.delete(cacheKey);
          resolve(null);
        },
      );
    } catch (error) {
      console.warn('[HeroGlbCache] GLB 加载启动失败，已降级为无 3D 模型：', error);
      failedSynchronously = true;
      if (generation === cacheGeneration) gltfCache.delete(cacheKey);
      resolve(null);
    }
  });
  if (!failedSynchronously) {
    gltfCache.set(cacheKey, task);
    if (gltfCache.size > MAX_HERO_GLB_CACHE) {
      trimHeroGlbCache(MAX_HERO_GLB_CACHE);
    }
  }
  return task;
}

/**
 * 清理共享 GLTF 缓存并释放已驻留的 GPU 几何体、材质与贴图资源（用于场景切换/显存压力回归）。
 */
export function clearHeroGlbCache(): void {
  cacheGeneration += 1;
  const pending = [...gltfCache.values()];
  gltfCache.clear();
  heroNormalizationCache.clear();
  heroDiagnosticsCache.clear();
  for (const task of pending) {
    void task.then((gltf) => {
      if (gltf) disposeSharedGlbScene(gltf.scene);
    });
  }
}

export interface AcquireHeroGlbOptions {
  /** 显式启用或禁用 Wave C 试点骨架；缺省读取 URL `?pilot3d=1` 或 localStorage。 */
  preferPilot?: boolean;
  /** 显式启用或禁用 Wave R3-D 共享高骨数骨架；缺省读取 URL `?rig3d=0` 或 localStorage。 */
  preferRig?: boolean;
  /** 主角当前形态 ID（1001/1002/1003/1004）；仅对 hero_main / hero_main_female 生效。 */
  mainHeroFormId?: string | null;
}

/**
 * 异步获取并克隆独立骨骼的 3D 武将实例（使用 SkeletonUtils.clone 确保同场同名武将动画互不干扰）。
 * 未绑定专属 GLB 的武将严格返回 null（禁止跨武将借用 hero_main 等模型）。
 * 加载顺序：试点压缩 GLB（若命中）→ 共享高骨数骨架（若映射可用）→ 基线 15 骨 GLB；
 * 任一环节失败自动回退下一候选，全部失败返回 null 由上层降级为无 3D 模型。
 */
export async function acquireClonedHeroGlb(
  templateId: string,
  options: AcquireHeroGlbOptions = {},
): Promise<LoadedHeroGlb | null> {
  const assetId = getHeroGlbAssetId(templateId);
  const baselineEntry = getHeroModel3DUrl(templateId);
  if (!assetId || !baselineEntry) return null;
  const binding = getHeroModel3DBinding(templateId);
  const candidates = resolveHeroGlbCandidates(templateId, {
    preferPilot: options.preferPilot,
    preferRig: options.preferRig,
    baselineEntry,
    mainHeroFormId: options.mainHeroFormId,
  });

  let gltf: GLTF | null = null;
  let activeEntry = baselineEntry;
  let isPilotRig = false;
  let rigStem: string | undefined;

  for (const candidate of candidates) {
    try {
      gltf = await loadRawGltf(candidate.entry);
    } catch (error) {
      console.warn(`[HeroGlbCache] ${candidate.kind} GLB 加载异常，尝试下一候选：`, error);
      gltf = null;
    }
    if (gltf) {
      activeEntry = candidate.entry;
      isPilotRig = candidate.kind === 'pilot';
      rigStem = candidate.kind === 'rig' ? candidate.stem : undefined;
      break;
    }
  }
  if (!gltf) return null;

  const usesRichSkeleton = isPilotRig || Boolean(rigStem);
  const cloned = SkeletonUtils.clone(gltf.scene);
  const actionClipNames = resolveHeroActionClipNames(usesRichSkeleton ? null : binding, gltf.animations);
  const diagnosticsKey = `${activeEntry}|${isPilotRig ? 'pilot' : 'base'}`;
  const cachedDiagnostics = heroDiagnosticsCache.get(diagnosticsKey);
  let diagnostics: HeroGlbRigDiagnostics;
  if (cachedDiagnostics) {
    diagnostics = { ...cachedDiagnostics };
  } else {
    diagnostics = analyzeHeroGlbSkeleton(cloned, { isPilotRig, sourceEntry: activeEntry });
    if (rigStem) {
      diagnostics.isSharedRig = true;
      diagnostics.rigStem = rigStem;
    }
    heroDiagnosticsCache.set(diagnosticsKey, { ...diagnostics });
  }
  let finalScene: THREE.Object3D = cloned;
  if (usesRichSkeleton) {
    sanitizeHeroRigScene(cloned);
    const targetHeight = HERO_GLB_TARGET_HEIGHT[templateId] ?? DEFAULT_HERO_GLB_HEIGHT;
    const idleClipName = actionClipNames.idle;
    const idleClip = idleClipName
      ? gltf.animations.find((clip) => clip.name === idleClipName) ?? null
      : null;
    const specKey = `${activeEntry}|${targetHeight}|${idleClip?.name ?? ''}`;
    let spec = heroNormalizationCache.get(specKey);
    if (!spec) {
      spec = computeHeroNormalizationSpec(cloned, targetHeight, { idleClip });
      heroNormalizationCache.set(specKey, spec);
    }
    const normalized = applyHeroNormalizationSpec(cloned, spec);
    finalScene = normalized.wrapper;
    diagnostics.rawSize = normalized.rawSize;
    diagnostics.normalizedScale = normalized.scaleFactor;
  }
  return {
    scene: finalScene,
    animations: gltf.animations,
    actionClipNames,
    rigDiagnostics: diagnostics,
  };
}
