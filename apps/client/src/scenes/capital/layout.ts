import type { BuildingType } from '@js/shared';

/** 浮空岛顶部可行走地面的高度（建筑/事件/植被均落在此高度之上）。 */
export const GROUND_Y = 0.5;

/** 主岛平均半径（轮廓函数在 10.1 ~ 11.85 之间起伏，均值约 11）。 */
export const ISLAND_RADIUS = 11.5;

/** 主岛轮廓的角向分段数。 */
export const ISLAND_SEGMENTS = 96;

/** 电影级低角度广角仰拍相机参数（留出主殿顶天际呼吸感，兼顾桌面与移动横屏）。 */
export const CAMERA_FOV = 46;
export const CAMERA_NEAR = 0.1;
export const CAMERA_FAR = 220;
export const CAMERA_LOOK_Y = 2.45;
export const CAMERA_MIN_DISTANCE = 11.5;
export const CAMERA_MAX_DISTANCE = 34;
export const CAMERA_INITIAL_DISTANCE = 22.8;
export const CAMERA_INITIAL_AZIMUTH = 0;
export const CAMERA_INITIAL_ELEVATION = 0.24;
export const CAMERA_MIN_ELEVATION = 0.14;
export const CAMERA_MAX_ELEVATION = 0.98;
export const CAMERA_FOCUS_BOX = 6.5;
export const CAMERA_FOCUS_RADIUS = 7.2;

/** 六大建筑中轴尊位布局：主殿坐镇中轴制高，前方让出蜿蜒白玉长阶，东西配殿弧形错开不重影。 */
export const BUILDING_LAYOUT = {
  MAIN_HALL: [0, -3.5],
  BARRACKS: [-6.9, -2.1],
  BANK: [7.0, -2.5],
  SPIRIT_SPRING: [-5.6, 3.7],
  FORGE: [5.4, 5.2],
  RECRUIT_HALL: [7.4, 1.4],
} as const satisfies Record<BuildingType, readonly [number, number]>;

export const BUILDING_ORDER: readonly BuildingType[] = [
  'MAIN_HALL',
  'BARRACKS',
  'BANK',
  'SPIRIT_SPRING',
  'FORGE',
  'RECRUIT_HALL',
];

/**
 * WP12 2D 主城已建造建筑在 3D 浮空岛上的外环落位（9 席）。
 * 全部避开六座地标、灵泉溪流、瀑布口与广场草坪，建筑按建造顺序稳定入座。
 */
export const CAPITAL_WP12_SLOTS = [
  [-7.09, -5.54],
  [-4.36, -7.87],
  [-0.94, -8.95],
  [2.63, -8.61],
  [5.79, -6.89],
  [2.98, 8.17],
  [0, 8.7],
  [-2.98, 8.17],
  [-8.62, 1.21],
] as const;

/** 云海三层平面（电影级晨曦破晓：深幽蓝灰云谷 → 暖雾青蓝 → 翻涌亮白云峰 → 熔金朝阳云脊）。 */
export const CLOUD_SEA_LAYERS = [
  { y: -4.2, scale: 0.08, speed: 0.56, opacity: 0.94, seed: 0.0, deep: '#243a59', mid: '#56769d', light: '#dfe9f5', sun: '#ffbe6b' },
  { y: -5.8, scale: 0.056, speed: 0.38, opacity: 0.9, seed: 31.7, deep: '#1b2e49', mid: '#416085', light: '#bfd3ea', sun: '#f2a957' },
  { y: -7.5, scale: 0.038, speed: 0.24, opacity: 0.86, seed: 73.1, deep: '#122138', mid: '#2d4769', light: '#95b2d4', sun: '#d98e46' },
] as const;

export const CLOUD_SEA_PLANE_SIZE = 210;

/** 天幕球半径（须小于相机 far）。 */
export const SKY_DOME_RADIUS = 165;

/**
 * 岛屿基准轮廓半径：两个低频瓣叠加，形成有机的非正圆岛形。
 */
export function islandBaseRadius(theta: number): number {
  return 11.0 + 0.45 * Math.cos(2 * theta - 0.5) + 0.3 * Math.cos(5 * theta + 1.1);
}

/** 瀑布口所在的岛缘点（岛面左前侧，自殿基灵泉倾泻直落云海，在低角度广角构图中一览无余）。 */
export const WATERFALL_MOUTH = [-6.8, 7.1] as const;
export const WATERFALL_ANGLE = Math.atan2(WATERFALL_MOUTH[1], WATERFALL_MOUTH[0]);
export const WATERFALL_MOUTH_RADIUS = Math.hypot(WATERFALL_MOUTH[0], WATERFALL_MOUTH[1]);
/** 瀑布口处的单位外法线（XZ 平面）。 */
export const WATERFALL_OUTWARD = [
  WATERFALL_MOUTH[0] / WATERFALL_MOUTH_RADIUS,
  WATERFALL_MOUTH[1] / WATERFALL_MOUTH_RADIUS,
] as const;
/** 瀑布口处的水平切线（XZ 平面，与法线垂直）。 */
export const WATERFALL_TANGENT = [WATERFALL_OUTWARD[1], -WATERFALL_OUTWARD[0]] as const;
export const WATERFALL_BOTTOM_Y = -9.5;

function wrapAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

/**
 * 岛缘轮廓半径：在基准轮廓上、朝瀑布口方向切出一个平滑的凹湾，让溪流恰好在岛缘跌落入云海。
 */
export function islandRadius(theta: number): number {
  const base = islandBaseRadius(theta);
  const delta = wrapAngle(theta - WATERFALL_ANGLE);
  const depth = islandBaseRadius(WATERFALL_ANGLE) - WATERFALL_MOUTH_RADIUS;
  const notch = depth * Math.exp(-(delta * delta) / (0.2 * 0.2));
  return base - notch;
}

/** 灵泉溪流中心线（从主殿西侧与灵泉汇流直奔悬崖瀑布口）。 */
export const STREAM_PATH = [
  [-2.6, -1.2],
  [-4.2, 0.8],
  [-5.2, 2.8],
  [-5.8, 4.6],
  [-6.3, 6.0],
  [-6.8, 7.1],
] as const;

/** 溪流各控制点处的半宽。 */
export const STREAM_HALF_WIDTHS = [0.44, 0.56, 0.62, 0.66, 0.68, 0.78] as const;

/** 石径的六个方向（从广场中心指向各建筑中心）。 */
export const PATH_TARGETS = [
  [0, -3.4],
  [-6.4, -1.6],
  [6.4, -1.6],
  [-5.4, 3.6],
  [5.4, 4.6],
  [6.0, 1.4],
] as const;

/** 广场中心与内外半径。 */
export const PLAZA_CENTER = [0, 0.35] as const;
export const PLAZA_INNER_RADIUS = 1.1;
export const PLAZA_OUTER_RADIUS = 3.25;

/** 灯笼的 [x, z] 位置（12 盏，避开建筑与石径）。 */
export const LANTERN_POSITIONS = [
  [-2.38, -3.0],
  [1.42, -3.5],
  [3.76, -1.35],
  [3.85, 1.95],
  [1.95, 4.06],
  [-1.95, 4.05],
  [-3.52, 2.6],
  [-4.15, 0.4],
  [-5.0, 6.3],
  [7.3, 5.4],
  [1.9, -6.0],
  [-6.4, 1.4],
] as const;

export interface RockSpec {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  bobAmp: number;
  bobSpeed: number;
  phase: number;
  spin: number;
  tone: number;
}

export interface TreeSpec {
  x: number;
  z: number;
  trunkHeight: number;
  trunkRadius: number;
  canopyRadius: number;
  rotY: number;
  tone: number;
}

export interface SceneSeed {
  next: () => number;
  range: (min: number, max: number) => number;
}

/** 场景植被/浮石的确定性分布（纯函数，给定 rng 产生固定结果）。 */
export function buildRockSpecs(rng: SceneSeed, count = 16): RockSpec[] {
  const rocks: RockSpec[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + rng.range(-0.16, 0.16);
    const radius = rng.range(11.6, 15.8);
    const size = rng.range(0.24, 0.56);
    rocks.push({
      x: Math.cos(angle) * radius,
      y: rng.range(-6.2, -2.6),
      z: Math.sin(angle) * radius,
      scaleX: size * rng.range(0.95, 1.45),
      scaleY: size * rng.range(0.7, 1.05),
      scaleZ: size * rng.range(0.85, 1.25),
      rotX: rng.range(0, Math.PI * 2),
      rotY: rng.range(0, Math.PI * 2),
      rotZ: rng.range(0, Math.PI * 2),
      bobAmp: rng.range(0.12, 0.38),
      bobSpeed: rng.range(0.32, 0.72),
      phase: rng.range(0, Math.PI * 2),
      spin: rng.range(-0.09, 0.09),
      tone: rng.next(),
    });
  }
  return rocks;
}

function distanceToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lengthSq = abx * abx + abz * abz;
  const t = lengthSq > 1e-6 ? Math.min(1, Math.max(0, ((px - ax) * abx + (pz - az) * abz) / lengthSq)) : 0;
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

function distanceToPolyline(
  px: number,
  pz: number,
  points: readonly (readonly [number, number])[],
): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    best = Math.min(best, distanceToSegment(px, pz, a[0], a[1], b[0], b[1]));
  }
  return best;
}

const FORBIDDEN_BUILDINGS: readonly (readonly [number, number, number])[] = [
  ...BUILDING_ORDER.map((type) => {
    const [x, z] = BUILDING_LAYOUT[type];
    return [x, z, type === 'MAIN_HALL' ? 3.1 : 2.55] as const;
  }),
  ...CAPITAL_WP12_SLOTS.map(([x, z]) => [x, z, 2.15] as const),
];

const FORBIDDEN_EVENTS: readonly (readonly [number, number, number])[] = [
  [-5.2, 3.1, 1.5],
  [4.5, -2.5, 1.6],
  [2.4, 5.3, 1.5],
];

/** 树木分布：避开建筑、事件点、溪流、石径、灯笼，呈环岛林带。 */
export function buildTreeSpecs(rng: SceneSeed, count = 24): TreeSpec[] {
  const trees: TreeSpec[] = [];
  const pathPolylines: readonly (readonly (readonly [number, number])[])[] = PATH_TARGETS.map(
    (target) => [PLAZA_CENTER, target] as const,
  );
  let attempts = 0;
  while (trees.length < count && attempts < 900) {
    attempts += 1;
    const angle = rng.range(0, Math.PI * 2);
    const rim = islandRadius(angle);
    const radius = rng.range(7.9, rim - 1.45);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    let ok = true;
    for (const [bx, bz, br] of FORBIDDEN_BUILDINGS) {
      if (Math.hypot(x - bx, z - bz) < br) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const [ex, ez, er] of FORBIDDEN_EVENTS) {
      if (Math.hypot(x - ex, z - ez) < er) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (Math.hypot(x - PLAZA_CENTER[0], z - PLAZA_CENTER[1]) < PLAZA_OUTER_RADIUS + 0.9) continue;
    if (distanceToPolyline(x, z, STREAM_PATH) < 1.15) continue;
    if (Math.hypot(x - WATERFALL_MOUTH[0], z - WATERFALL_MOUTH[1]) < 2.0) continue;
    if (pathPolylines.some((line) => distanceToPolyline(x, z, line) < 0.95)) continue;
    if (LANTERN_POSITIONS.some(([lx, lz]) => Math.hypot(x - lx, z - lz) < 0.8)) continue;
    if (trees.some((tree) => Math.hypot(x - tree.x, z - tree.z) < 1.35)) continue;

    const trunkHeight = rng.range(0.85, 1.5);
    trees.push({
      x,
      z,
      trunkHeight,
      trunkRadius: rng.range(0.075, 0.115),
      canopyRadius: rng.range(0.52, 0.86),
      rotY: rng.range(0, Math.PI * 2),
      tone: rng.next(),
    });
  }
  return trees;
}
