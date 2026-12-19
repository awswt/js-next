import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BuildingType, CityEventType } from '@js/shared';
import { applyCelShading } from '../scenes/stylized-materials';
import { getProceduralTextureSet } from './procedural-textures';

type Group = 'base' | 'glow';
type Vec3 = readonly [number, number, number];

const QUARTER = Math.PI / 4;
const HALF_PI = Math.PI / 2;
const GLOW_GAIN = 2.3;

const PALETTE = {
  stone: '#ddd5c5',
  stoneLight: '#f2ece0',
  stoneDark: '#a39a8a',
  jade: '#1d5e66',
  jadeLight: '#2b7c84',
  jadeDeep: '#123e45',
  jadeGlow: '#5ce8dc',
  glazeGold: '#c98e2c',
  glazeGoldBright: '#e8b54c',
  glazeGoldDeep: '#8c5d18',
  vermilion: '#9b2922',
  bannerRed: '#c22922',
  wood: '#5c2d1f',
  woodDark: '#361b14',
  wall: '#ede5d5',
  ink: '#202d3a',
  bronze: '#66715e',
  bronzeDark: '#3c4538',
  vineDark: '#234f36',
  vineLeaf: '#3b7d52',
  vineGlow: '#6df0ba',
  gold: '#dca642',
  goldLight: '#f6d27d',
  lantern: '#ffb860',
  lanternBlue: '#4ee6ff',
  warmGlow: '#ffd884',
  furnace: '#ff8038',
  crystal: '#6ce8ff',
  crystalViolet: '#a78fff',
  beastBody: '#354858',
  beastDark: '#202e3a',
  beastLight: '#506f78',
  bone: '#ede0c4',
} as const;

interface Placement {
  pos?: Vec3;
  rot?: Vec3;
  scale?: Vec3;
}

class ModelBuilder {
  private readonly base: BufferGeometry[] = [];
  private readonly glow: BufferGeometry[] = [];

  private add(group: Group, geometry: BufferGeometry, colorHex: string, placement: Placement = {}): void {
    const source = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geometry.dispose();

    const pos = placement.pos ?? [0, 0, 0];
    const rot = placement.rot ?? [0, 0, 0];
    const scale = placement.scale ?? [1, 1, 1];
    const matrix = new Matrix4().compose(
      new Vector3(pos[0], pos[1], pos[2]),
      new Quaternion().setFromEuler(new Euler(rot[0], rot[1], rot[2])),
      new Vector3(scale[0], scale[1], scale[2]),
    );
    source.applyMatrix4(matrix);

    const color = new Color(colorHex);
    const gain = group === 'glow' ? GLOW_GAIN : 1;
    const position = source.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) {
      colors[i * 3] = color.r * gain;
      colors[i * 3 + 1] = color.g * gain;
      colors[i * 3 + 2] = color.b * gain;
    }
    source.setAttribute('color', new Float32BufferAttribute(colors, 3));
    (group === 'glow' ? this.glow : this.base).push(source);
  }

  box(group: Group, color: string, w: number, h: number, d: number, x: number, y: number, z: number, rot?: Vec3): void {
    this.add(group, new BoxGeometry(w, h, d), color, { pos: [x, y, z], rot });
  }

  cyl(
    group: Group,
    color: string,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    segments: number,
    x: number,
    y: number,
    z: number,
    rot?: Vec3,
    scale?: Vec3,
  ): void {
    this.add(group, new CylinderGeometry(radiusTop, radiusBottom, height, segments), color, {
      pos: [x, y, z],
      rot,
      scale,
    });
  }

  cone(
    group: Group,
    color: string,
    radius: number,
    height: number,
    segments: number,
    x: number,
    y: number,
    z: number,
    rot?: Vec3,
    scale?: Vec3,
  ): void {
    this.add(group, new ConeGeometry(radius, height, segments), color, { pos: [x, y, z], rot, scale });
  }

  sphere(
    group: Group,
    color: string,
    radius: number,
    x: number,
    y: number,
    z: number,
    scale?: Vec3,
    widthSegments = 10,
    heightSegments = 7,
  ): void {
    this.add(group, new SphereGeometry(radius, widthSegments, heightSegments), color, {
      pos: [x, y, z],
      scale,
    });
  }

  torus(
    group: Group,
    color: string,
    radius: number,
    tube: number,
    x: number,
    y: number,
    z: number,
    rot?: Vec3,
    radialSegments = 6,
    tubularSegments = 16,
  ): void {
    this.add(group, new TorusGeometry(radius, tube, radialSegments, tubularSegments), color, {
      pos: [x, y, z],
      rot,
    });
  }

  octa(group: Group, color: string, radius: number, x: number, y: number, z: number, scale?: Vec3, rot?: Vec3): void {
    this.add(group, new OctahedronGeometry(radius, 0), color, { pos: [x, y, z], scale, rot });
  }

  ico(
    group: Group,
    color: string,
    radius: number,
    detail: number,
    x: number,
    y: number,
    z: number,
    scale?: Vec3,
    rot?: Vec3,
  ): void {
    this.add(group, new IcosahedronGeometry(radius, detail), color, { pos: [x, y, z], scale, rot });
  }

  dodeca(group: Group, color: string, radius: number, x: number, y: number, z: number, scale?: Vec3, rot?: Vec3): void {
    this.add(group, new DodecahedronGeometry(radius, 0), color, { pos: [x, y, z], scale, rot });
  }

  roof(group: Group, color: string, width: number, depth: number, height: number, x: number, y: number, z: number): void {
    // 四角锥旋转 45° 后成为轴向对齐的方形屋顶，再按宽/深拉伸。
    this.add(group, new ConeGeometry(Math.SQRT1_2, height, 4, 1), color, {
      pos: [x, y, z],
      rot: [0, QUARTER, 0],
      scale: [width, 1, depth],
    });
  }

  build(): ProceduralModel {
    return {
      base: mergeOrEmpty(this.base),
      glow: mergeOrEmpty(this.glow),
    };
  }
}

function mergeOrEmpty(list: BufferGeometry[]): BufferGeometry {
  if (list.length === 0) return new BufferGeometry();
  const merged = mergeGeometries(list, false);
  for (const geometry of list) geometry.dispose();
  if (!merged) return new BufferGeometry();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export interface ProceduralModel {
  base: BufferGeometry;
  glow: BufferGeometry;
}

export interface ProceduralMaterials {
  base: MeshStandardMaterial;
  glow: MeshBasicMaterial;
}

export function createProceduralMaterials(): ProceduralMaterials {
  const textures = getProceduralTextureSet();
  const base = applyCelShading(
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.24,
      envMapIntensity: 1.18,
      bumpMap: textures?.palaceBump ?? null,
      bumpScale: 0.032,
    }),
    {
      shadowTint: '#4f73a8',
      shadowLift: 0.08,
      rimColor: '#ffdfa0',
      rimPower: 3.0,
      rimStrength: 0.42,
      cacheKey: 'js-ue5-palace-pbr-v2',
    },
  );
  return {
    base,
    glow: new MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      fog: false,
    }),
  };
}

/**
 * 写实重檐歇山飞檐屋顶：
 * - 分层叠坡营造真实反宇弧度（下缓上陡）
 * - 鎏金正脊 + 两端螭吻脊兽 + 四角飞翘翼角
 * - 檐下斗拱暗层 + 可选青铜风铃与朱红灵幡
 */
function addXieshanRoof(
  b: ModelBuilder,
  tileColor: string,
  width: number,
  depth: number,
  height: number,
  x: number,
  y: number,
  z: number,
  options: {
    trim?: string;
    bells?: boolean;
    banners?: boolean;
    ridgeOrnaments?: boolean;
  } = {},
): void {
  const trim = options.trim ?? PALETTE.goldLight;
  const eaveY = y - height * 0.5;

  // 檐下深木斗拱结构层（强光影纵深，消除积木感）
  b.box('base', PALETTE.woodDark, width * 0.86, 0.12, depth * 0.84, x, eaveY - 0.06, z);
  b.box('base', PALETTE.gold, width * 0.92, 0.045, depth * 0.9, x, eaveY + 0.015, z);

  // 分层反宇坡面：下层宽缓出檐 + 中层收拢 + 顶层歇山正脊
  b.roof('base', tileColor, width * 1.04, depth * 1.04, height * 0.42, x, eaveY + height * 0.21, z);
  b.roof('base', tileColor, width * 0.84, depth * 0.82, height * 0.44, x, eaveY + height * 0.56, z);
  b.roof('base', PALETTE.glazeGoldDeep, width * 0.64, depth * 0.56, height * 0.28, x, eaveY + height * 0.84, z);

  // 鎏金正脊与两端高耸螭吻脊兽
  const ridgeLen = width * 0.48;
  const ridgeY = eaveY + height * 0.97;
  b.box('base', trim, ridgeLen, 0.11, 0.12, x, ridgeY, z);
  if (options.ridgeOrnaments !== false) {
    for (const sx of [-1, 1]) {
      b.box('base', trim, 0.14, 0.28, 0.15, x + sx * (ridgeLen * 0.48), ridgeY + 0.13, z, [0, 0, -sx * 0.22]);
      b.cone('base', PALETTE.goldLight, 0.08, 0.2, 4, x + sx * (ridgeLen * 0.52), ridgeY + 0.28, z, [0, 0, -sx * 0.36]);
    }
  }

  // 四角翘起飞檐翼角 + 垂脊 + 檐角青铜风铃 + 朱红灵幡
  const cornerX = width * 0.5;
  const cornerZ = depth * 0.49;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = x + sx * cornerX;
      const cz = z + sz * cornerZ;
      // 向上反翘的飞檐翼尖
      b.box('base', tileColor, 0.28, 0.07, 0.28, cx, eaveY + 0.08, cz, [sz * 0.32, 0, -sx * 0.32]);
      b.cone('base', trim, 0.075, 0.34, 4, cx + sx * 0.1, eaveY + 0.22, cz + sz * 0.1, [
        sz * 0.68,
        0,
        -sx * 0.68,
      ]);

      // 檐角青铜风铃
      if (options.bells) {
        b.cyl('base', PALETTE.bronzeDark, 0.012, 0.012, 0.22, 5, cx, eaveY - 0.11, cz);
        b.cone('base', PALETTE.bronze, 0.07, 0.14, 7, cx, eaveY - 0.24, cz);
        b.sphere('glow', PALETTE.warmGlow, 0.025, cx, eaveY - 0.32, cz, [1, 1, 1], 6, 4);
      }

      // 檐角朱红灵幡
      if (options.banners) {
        const bx = cx - sx * 0.24;
        const bz = cz - sz * 0.08;
        b.cyl('base', PALETTE.gold, 0.018, 0.018, 0.18, 6, bx, eaveY - 0.06, bz);
        b.box('base', PALETTE.bannerRed, 0.16, 0.78, 0.025, bx, eaveY - 0.5, bz, [0.06, 0, sx * 0.08]);
        b.box('base', PALETTE.goldLight, 0.17, 0.045, 0.032, bx, eaveY - 0.15, bz);
        b.box('base', PALETTE.goldLight, 0.17, 0.045, 0.032, bx, eaveY - 0.86, bz);
      }
    }
  }
}

function addPagodaRoof(
  b: ModelBuilder,
  color: string,
  width: number,
  depth: number,
  height: number,
  x: number,
  y: number,
  z: number,
  trim: string = PALETTE.gold,
): void {
  addXieshanRoof(b, color, width, depth, height, x, y, z, {
    trim,
    bells: true,
    banners: false,
    ridgeOrnaments: true,
  });
}

/** 盘龙白玉柱：修长汉白玉柱身 + 鎏金莲花柱础斗拱 + 三圈螺旋升腾鎏金盘龙浮雕 */
function addDragonJadePillar(b: ModelBuilder, x: number, baseY: number, z: number, height: number): void {
  // 汉白玉柱础与鎏金莲座
  b.cyl('base', PALETTE.stoneDark, 0.2, 0.24, 0.14, 10, x, baseY + 0.07, z);
  b.cyl('base', PALETTE.gold, 0.16, 0.19, 0.09, 10, x, baseY + 0.17, z);
  // 白玉巨柱主体
  b.cyl('base', PALETTE.stoneLight, 0.135, 0.148, height, 12, x, baseY + height * 0.5, z);
  // 螺旋缠绕柱身的鎏金盘龙浮雕（3 圈斜绕金龙带 + 龙脊鳞纹）
  for (let i = 0; i < 3; i += 1) {
    const py = baseY + height * (0.24 + i * 0.25);
    b.torus('base', PALETTE.gold, 0.158, 0.032, x, py, z, [Math.PI * 0.34, i * 1.1, 0.28], 6, 14);
    b.sphere('base', PALETTE.goldLight, 0.048, x + Math.cos(i * 2.1) * 0.16, py + 0.05, z + Math.sin(i * 2.1) * 0.16);
  }
  // 顶部鎏金斗拱与额枋垫块
  b.box('base', PALETTE.gold, 0.34, 0.11, 0.34, x, baseY + height - 0.04, z);
  b.box('base', PALETTE.vermilion, 0.42, 0.09, 0.42, x, baseY + height + 0.05, z);
}

/** 飞檐缠绕千年灵藤：沿巨柱攀爬至飞檐角的青碧藤蔓与荧光灵叶 */
function addSpiritVine(b: ModelBuilder, startX: number, startY: number, startZ: number, endX: number, endY: number, endZ: number): void {
  const steps = 10;
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    const swirl = Math.sin(t * Math.PI * 3.5) * 0.24;
    const vx = startX + (endX - startX) * t + swirl;
    const vy = startY + (endY - startY) * t;
    const vz = startZ + (endZ - startZ) * t + Math.cos(t * Math.PI * 3.5) * 0.2;
    const r = 0.055 * (1 - t * 0.45);
    b.sphere('base', i % 2 === 0 ? PALETTE.vineDark : PALETTE.vineLeaf, r, vx, vy, vz, [1.3, 0.9, 1.3], 6, 5);
    if (i % 3 === 1) {
      b.sphere('base', PALETTE.vineLeaf, 0.11, vx + 0.08, vy + 0.04, vz + 0.06, [1.5, 0.55, 1.1], 6, 4);
    }
    if (i % 4 === 2) {
      b.sphere('glow', PALETTE.vineGlow, 0.045, vx - 0.06, vy + 0.06, vz + 0.07, [1, 1, 1], 6, 4);
    }
  }
}

/** 幽蓝长明灯座（殿前御阶冷光点缀） */
function addBlueEternalLamp(b: ModelBuilder, x: number, y: number, z: number): void {
  b.cyl('base', PALETTE.stoneLight, 0.16, 0.22, 0.14, 8, x, y + 0.07, z);
  b.cyl('base', PALETTE.bronzeDark, 0.065, 0.09, 0.62, 8, x, y + 0.44, z);
  b.cyl('base', PALETTE.gold, 0.14, 0.09, 0.09, 8, x, y + 0.78, z);
  b.octa('glow', PALETTE.lanternBlue, 0.125, x, y + 0.96, z, [0.75, 1.35, 0.75]);
  b.cone('base', PALETTE.bronze, 0.17, 0.16, 6, x, y + 1.18, z);
}

function addLantern(b: ModelBuilder, x: number, y: number, z: number, scale = 1, color: string = PALETTE.lantern): void {
  b.cyl('base', PALETTE.woodDark, 0.022 * scale, 0.022 * scale, 0.26 * scale, 6, x, y + 0.22 * scale, z);
  b.sphere('glow', color, 0.13 * scale, x, y, z, [0.9, 1.18, 0.9], 8, 6);
  b.cyl('base', PALETTE.gold, 0.09 * scale, 0.09 * scale, 0.04 * scale, 8, x, y + 0.14 * scale, z);
  b.cyl('base', PALETTE.gold, 0.07 * scale, 0.07 * scale, 0.035 * scale, 8, x, y - 0.14 * scale, z);
}

function addWindow(b: ModelBuilder, x: number, y: number, z: number, width = 0.32, height = 0.36): void {
  b.box('glow', PALETTE.warmGlow, width, height, 0.05, x, y, z);
  b.box('base', PALETTE.woodDark, width + 0.1, 0.05, 0.07, x, y + height * 0.5 + 0.025, z + 0.005);
  b.box('base', PALETTE.woodDark, width + 0.1, 0.05, 0.07, x, y - height * 0.5 - 0.025, z + 0.005);
  b.box('base', PALETTE.woodDark, 0.045, height, 0.075, x, y, z + 0.01);
  b.box('base', PALETTE.woodDark, width + 0.1, 0.04, 0.07, x, y, z + 0.008);
}

/**
 * 悬空仙宫核心主殿：
 * - 三层高耸汉白玉须弥座台基 + 汉白玉雕栏 + 御道丹陛
 * - 九根盘龙白玉巨柱（前廊 5 根 + 侧/后廊 4 根）撑起殿宇
 * - 双层重檐歇山顶覆鎏金琉璃瓦，四角翘檐悬青铜风铃与朱红灵幡
 * - 千年灵藤沿柱攀附飞檐，殿前幽蓝长明灯映照白玉长阶
 */
function buildMainHall(): ProceduralModel {
  const b = new ModelBuilder();

  // 一、三层高耸汉白玉须弥座台基（总高 1.56）
  b.box('base', PALETTE.stoneDark, 5.6, 0.48, 4.5, 0, 0.24, 0);
  b.box('base', PALETTE.stone, 5.1, 0.44, 4.05, 0, 0.7, 0);
  b.box('base', PALETTE.stoneLight, 4.65, 0.42, 3.65, 0, 1.13, 0);
  b.box('base', PALETTE.gold, 4.72, 0.055, 3.72, 0, 1.36, 0);

  // 白玉雕栏望柱（环绕须弥座台缘）
  for (let i = -3; i <= 3; i += 1) {
    if (Math.abs(i) <= 1) continue; // 前方预留御道入口
    b.cyl('base', PALETTE.stoneLight, 0.055, 0.065, 0.36, 6, i * 0.7, 1.52, 1.78);
    b.sphere('base', PALETTE.goldLight, 0.065, i * 0.7, 1.73, 1.78);
  }
  for (const sx of [-2.26, 2.26]) {
    for (let j = -2; j <= 2; j += 1) {
      b.cyl('base', PALETTE.stoneLight, 0.055, 0.065, 0.36, 6, sx, 1.52, j * 0.8);
      b.sphere('base', PALETTE.goldLight, 0.065, sx, 1.73, j * 0.8);
    }
  }

  // 殿前丹陛御道台阶（衔接地面与主殿平台）
  for (let s = 0; s < 5; s += 1) {
    const stepY = 0.14 + s * 0.24;
    const stepZ = 2.75 - s * 0.32;
    b.box('base', PALETTE.stoneLight, 1.85, 0.26, 0.42, 0, stepY, stepZ);
  }
  b.box('base', PALETTE.gold, 0.56, 0.07, 1.85, 0, 0.82, 2.1, [0.58, 0, 0]);

  // 二、九根盘龙白玉巨柱（前廊 5 柱 + 中侧 2 柱 + 后侧 2 柱 = 严格 9 根）
  const pillarBaseY = 1.36;
  const pillarHeight = 2.38;
  const ninePillars: readonly (readonly [number, number])[] = [
    [-1.92, 1.52],
    [-0.96, 1.52],
    [0.0, 1.52],
    [0.96, 1.52],
    [1.92, 1.52],
    [-1.92, 0.05],
    [1.92, 0.05],
    [-1.92, -1.42],
    [1.92, -1.42],
  ];
  for (const [px, pz] of ninePillars) {
    addDragonJadePillar(b, px, pillarBaseY, pz, pillarHeight);
  }

  // 三、一层朱红雕梁大殿核心
  b.box('base', PALETTE.wood, 3.25, 2.05, 2.25, 0, pillarBaseY + 1.04, -0.15);
  b.box('base', PALETTE.vermilion, 3.36, 0.24, 2.36, 0, pillarBaseY + 2.15, -0.15);
  // 朱红正门与鎏金匾额
  b.box('base', PALETTE.woodDark, 0.96, 1.38, 0.1, 0, pillarBaseY + 0.72, 1.0);
  b.box('glow', PALETTE.warmGlow, 0.16, 1.15, 0.05, 0, pillarBaseY + 0.72, 1.06);
  b.box('base', PALETTE.gold, 1.18, 0.36, 0.12, 0, pillarBaseY + 1.72, 1.05);
  b.box('base', PALETTE.ink, 0.96, 0.22, 0.06, 0, pillarBaseY + 1.72, 1.12);
  addWindow(b, -1.08, pillarBaseY + 1.0, 1.02, 0.44, 0.56);
  addWindow(b, 1.08, pillarBaseY + 1.0, 1.02, 0.44, 0.56);
  addWindow(b, -1.08, pillarBaseY + 1.0, -1.3, 0.44, 0.56);
  addWindow(b, 1.08, pillarBaseY + 1.0, -1.3, 0.44, 0.56);

  // 四、下层重檐歇山鎏金琉璃瓦顶（宽 5.9 × 深 4.6，悬青铜风铃与朱红灵幡）
  addXieshanRoof(b, PALETTE.glazeGold, 5.9, 4.6, 1.18, 0, 4.32, 0, {
    trim: PALETTE.goldLight,
    bells: true,
    banners: true,
    ridgeOrnaments: true,
  });

  // 飞檐缠绕千年灵藤（沿左右白玉巨柱攀上飞檐角）
  addSpiritVine(b, -1.96, 1.5, 1.56, -2.75, 4.15, 2.12);
  addSpiritVine(b, 1.96, 1.5, 1.56, 2.75, 4.15, 2.12);
  addSpiritVine(b, -1.96, 1.6, -1.42, -2.68, 4.05, -2.02);

  // 五、二层凌霄重楼高阁
  b.box('base', PALETTE.stoneLight, 2.95, 0.18, 2.2, 0, 4.98, -0.05);
  b.box('base', PALETTE.vermilion, 2.42, 1.08, 1.72, 0, 5.56, -0.05);
  for (const x of [-1.08, -0.36, 0.36, 1.08]) {
    for (const z of [-0.78, 0.68]) {
      b.cyl('base', PALETTE.stoneLight, 0.075, 0.085, 1.1, 8, x, 5.56, z);
      b.box('base', PALETTE.gold, 0.16, 0.06, 0.16, x, 6.12, z);
    }
  }
  addWindow(b, 0, 5.56, 0.84, 0.48, 0.44);
  addWindow(b, -0.78, 5.56, 0.84, 0.28, 0.38);
  addWindow(b, 0.78, 5.56, 0.84, 0.28, 0.38);

  // 六、上层鎏金琉璃瓦歇山大顶 + 聚灵金顶宝珠（总高约 7.75）
  addXieshanRoof(b, PALETTE.glazeGoldBright, 4.35, 3.4, 1.15, 0, 6.66, -0.05, {
    trim: PALETTE.goldLight,
    bells: true,
    banners: true,
    ridgeOrnaments: true,
  });
  b.cyl('base', PALETTE.gold, 0.11, 0.16, 0.42, 10, 0, 7.4, -0.05);
  b.sphere('base', PALETTE.goldLight, 0.22, 0, 7.66, -0.05);
  b.cone('base', PALETTE.goldLight, 0.09, 0.36, 8, 0, 7.98, -0.05);
  b.sphere('glow', PALETTE.warmGlow, 0.16, 0, 8.2, -0.05, [1, 1, 1], 10, 8);

  // 七、殿前左右幽蓝长明灯柱（冷蓝光点映衬白玉御阶）
  addBlueEternalLamp(b, -1.45, 0.0, 2.95);
  addBlueEternalLamp(b, 1.45, 0.0, 2.95);

  return b.build();
}

function buildBarracks(): ProceduralModel {
  const b = new ModelBuilder();

  b.box('base', PALETTE.stoneDark, 2.95, 0.34, 2.45, 0, 0.17, 0);
  b.box('base', PALETTE.stone, 2.6, 0.16, 2.15, 0, 0.4, 0);
  b.box('base', PALETTE.stoneLight, 1.2, 0.2, 0.38, 0, 0.1, 1.46);
  b.box('base', PALETTE.stoneLight, 1.2, 0.38, 0.38, 0, 0.19, 1.12);

  // 石砌城身与女墙
  b.box('base', '#b7ab95', 2.25, 1.18, 1.75, 0, 1.02, 0);
  b.box('base', '#9d917d', 2.3, 0.12, 1.8, 0, 1.64, 0);
  for (const x of [-0.9, -0.45, 0, 0.45, 0.9]) {
    for (const z of [-0.8, 0.8]) {
      b.box('base', PALETTE.stoneLight, 0.24, 0.24, 0.24, x, 1.8, z);
    }
  }
  for (const z of [-0.4, 0, 0.4]) {
    for (const x of [-1.08, 1.08]) {
      b.box('base', PALETTE.stoneLight, 0.24, 0.24, 0.24, x, 1.8, z);
    }
  }

  // 营门与火盆
  b.box('base', PALETTE.woodDark, 0.6, 0.82, 0.08, 0, 0.98, 0.9);
  b.box('base', PALETTE.vermilion, 0.86, 0.14, 0.12, 0, 1.46, 0.92);
  b.box('base', PALETTE.vermilion, 0.11, 0.86, 0.12, -0.42, 1.02, 0.92);
  b.box('base', PALETTE.vermilion, 0.11, 0.86, 0.12, 0.42, 1.02, 0.92);
  b.box('glow', PALETTE.warmGlow, 0.42, 0.05, 0.05, 0, 1.37, 0.95);
  b.sphere('glow', PALETTE.lantern, 0.09, -0.62, 1.36, 0.96, [1, 1.2, 1], 8, 6);
  b.sphere('glow', PALETTE.lantern, 0.09, 0.62, 1.36, 0.96, [1, 1.2, 1], 8, 6);

  // 点将楼与屋顶
  b.box('base', PALETTE.wood, 1.15, 0.62, 0.92, 0, 2.14, 0);
  b.box('base', PALETTE.vermilion, 1.22, 0.1, 1.0, 0, 2.44, 0);
  addWindow(b, 0, 2.15, 0.48, 0.34, 0.26);
  addWindow(b, -0.38, 2.15, 0.47, 0.18, 0.24);
  addWindow(b, 0.38, 2.15, 0.47, 0.18, 0.24);
  addPagodaRoof(b, '#215f58', 1.85, 1.58, 0.58, 0, 2.8, 0);
  b.cyl('base', PALETTE.gold, 0.05, 0.07, 0.2, 8, 0, 3.18, 0);
  b.sphere('base', PALETTE.gold, 0.09, 0, 3.32, 0);

  // 军旗与长枪架
  for (const side of [-1, 1]) {
    b.cyl('base', PALETTE.woodDark, 0.035, 0.045, 2.45, 8, side * 1.38, 1.6, 0.92);
    b.cone('base', PALETTE.gold, 0.075, 0.22, 6, side * 1.38, 2.92, 0.92);
    b.box('base', PALETTE.vermilion, 0.42, 0.62, 0.04, side * 1.58, 2.38, 0.92);
    b.box('base', PALETTE.gold, 0.44, 0.055, 0.055, side * 1.58, 2.7, 0.92);
    b.box('glow', '#ff8a5c', 0.16, 0.16, 0.055, side * 1.54, 2.38, 0.945);
  }
  for (let i = 0; i < 3; i += 1) {
    const x = -0.78 + i * 0.2;
    b.cyl('base', PALETTE.woodDark, 0.025, 0.03, 1.4, 6, x, 1.1, 1.02, [0.18, 0, -0.14]);
    b.cone('base', '#d8dde2', 0.055, 0.24, 5, x - 0.1, 1.86, 1.05, [0.18, 0, -0.14]);
  }
  b.box('base', PALETTE.wood, 0.75, 0.07, 0.1, -0.58, 1.42, 1.03);

  return b.build();
}

function buildBank(): ProceduralModel {
  const b = new ModelBuilder();

  b.box('base', PALETTE.stone, 2.8, 0.3, 2.35, 0, 0.15, 0);
  b.box('base', PALETTE.gold, 2.45, 0.04, 2.0, 0, 0.32, 0);
  b.box('base', PALETTE.stoneLight, 1.3, 0.22, 0.36, 0, 0.11, 1.36);

  // 八角钱庄楼身
  b.cyl('base', '#dccfb4', 0.98, 1.04, 1.28, 8, 0, 0.96, 0, undefined, [1, 1, 0.86]);
  b.cyl('base', PALETTE.vermilion, 1.03, 1.03, 0.12, 8, 0, 1.6, 0, undefined, [1, 1, 0.86]);
  b.cyl('base', PALETTE.gold, 0.92, 0.92, 0.055, 8, 0, 0.48, 0, undefined, [1, 1, 0.86]);
  b.box('base', PALETTE.woodDark, 0.56, 0.82, 0.08, 0, 0.92, 0.87);
  b.box('base', PALETTE.vermilion, 0.78, 0.12, 0.1, 0, 1.38, 0.88);
  for (const x of [-0.74, 0.74]) {
    b.cyl('base', PALETTE.vermilion, 0.075, 0.085, 1.25, 8, x, 0.95, 0.72);
    b.box('base', PALETTE.gold, 0.17, 0.06, 0.17, x, 1.6, 0.72);
  }

  // 铜钱招牌：外圆内方
  b.torus('base', PALETTE.gold, 0.24, 0.065, 0, 1.42, 0.98, undefined, 8, 18);
  b.box('glow', PALETTE.warmGlow, 0.13, 0.13, 0.05, 0, 1.42, 0.99);
  addWindow(b, -0.6, 1.05, 0.75, 0.22, 0.3);
  addWindow(b, 0.6, 1.05, 0.75, 0.22, 0.3);

  // 重檐与金顶
  addPagodaRoof(b, PALETTE.jade, 2.72, 2.35, 0.72, 0, 2.04, 0);
  b.cyl('base', PALETTE.wall, 0.64, 0.68, 0.52, 8, 0, 2.56, 0);
  b.cyl('base', PALETTE.vermilion, 0.7, 0.7, 0.09, 8, 0, 2.82, 0);
  for (const angle of [-0.75, 0, 0.75]) {
    const x = Math.sin(angle) * 0.66;
    const z = Math.cos(angle) * 0.66;
    b.box('glow', PALETTE.warmGlow, 0.15, 0.22, 0.04, x, 2.58, z, [0, angle, 0]);
  }
  addPagodaRoof(b, PALETTE.jadeLight, 1.72, 1.55, 0.58, 0, 3.04, 0);
  b.cyl('base', PALETTE.gold, 0.07, 0.1, 0.26, 8, 0, 3.46, 0);
  b.torus('glow', PALETTE.goldLight, 0.13, 0.045, 0, 3.66, 0, [HALF_PI, 0, 0], 6, 14);
  b.box('glow', PALETTE.warmGlow, 0.07, 0.07, 0.07, 0, 3.66, 0);

  // 金元宝与铜钱堆
  for (let i = 0; i < 3; i += 1) {
    b.cyl('base', PALETTE.gold, 0.15, 0.16, 0.08, 10, 1.12, 0.37 + i * 0.075, 0.68);
  }
  b.cyl('glow', PALETTE.goldLight, 0.14, 0.14, 0.07, 10, 1.12, 0.65, 0.68);
  b.ico('base', PALETTE.gold, 0.2, 0, -1.1, 0.47, 0.72, [1.15, 0.72, 0.85]);
  b.sphere('glow', PALETTE.warmGlow, 0.055, -0.88, 0.4, 0.85);
  b.sphere('glow', PALETTE.warmGlow, 0.05, 0.9, 0.4, 0.9);

  addLantern(b, -1.14, 1.62, 0.82, 0.85);
  addLantern(b, 1.14, 1.62, 0.82, 0.85);

  return b.build();
}

function buildSpiritSpring(): ProceduralModel {
  const b = new ModelBuilder();

  // 环形灵池
  b.cyl('base', PALETTE.stoneDark, 1.12, 1.2, 0.32, 12, 0, 0.16, 0);
  b.torus('base', PALETTE.stoneLight, 0.98, 0.13, 0, 0.38, 0, [HALF_PI, 0, 0], 8, 22);
  b.cyl('base', PALETTE.jadeDeep, 0.9, 0.94, 0.2, 12, 0, 0.36, 0);
  b.cyl('glow', PALETTE.jadeGlow, 0.82, 0.82, 0.07, 16, 0, 0.5, 0);
  b.torus('base', PALETTE.gold, 0.97, 0.045, 0, 0.47, 0, [HALF_PI, 0, 0], 6, 24);

  // 池中灵石与莲叶
  for (const angle of [0.5, 2.1, 3.8, 5.4]) {
    const x = Math.cos(angle) * 0.62;
    const z = Math.sin(angle) * 0.62;
    b.cyl('base', '#2f7f63', 0.17, 0.17, 0.035, 8, x, 0.55, z, undefined, [1, 1, 0.8]);
  }
  b.cyl('base', PALETTE.stone, 0.34, 0.42, 0.34, 8, 0, 0.7, 0);
  b.cyl('base', PALETTE.gold, 0.36, 0.36, 0.06, 8, 0, 0.9, 0);
  b.octa('glow', PALETTE.jadeGlow, 0.44, 0, 1.48, 0, [0.78, 1.38, 0.78]);
  b.octa('glow', '#b7fff2', 0.2, -0.42, 1.18, 0.2, [0.7, 1.35, 0.7], [0.2, 0, 0.35]);
  b.octa('glow', '#86f0ff', 0.18, 0.4, 1.04, -0.16, [0.7, 1.3, 0.7], [-0.15, 0, -0.3]);
  b.octa('glow', '#a6fff0', 0.13, 0.18, 1.86, -0.1, [0.7, 1.2, 0.7], [0.1, 0.4, 0.1]);

  // 灵泉牌坊
  for (const x of [-0.95, 0.95]) {
    b.cyl('base', PALETTE.stone, 0.13, 0.16, 1.55, 8, x, 1.12, -0.72);
    b.box('base', PALETTE.gold, 0.36, 0.1, 0.36, x, 0.37, -0.72);
    b.sphere('base', PALETTE.goldLight, 0.12, x, 1.95, -0.72);
  }
  b.box('base', PALETTE.vermilion, 2.25, 0.16, 0.22, 0, 1.72, -0.72);
  b.box('base', PALETTE.gold, 2.3, 0.055, 0.26, 0, 1.62, -0.72);
  b.box('base', PALETTE.jadeDeep, 0.66, 0.24, 0.06, 0, 1.72, -0.59);
  b.box('glow', PALETTE.warmGlow, 0.1, 0.1, 0.04, 0, 1.72, -0.55);
  addPagodaRoof(b, PALETTE.jadeLight, 2.35, 0.78, 0.36, 0, 2.03, -0.72);
  b.cyl('base', PALETTE.gold, 0.05, 0.07, 0.18, 8, 0, 2.32, -0.72);
  b.sphere('glow', PALETTE.jadeGlow, 0.09, 0, 2.44, -0.72);

  // 池畔灵石与宫灯
  b.ico('base', PALETTE.stoneDark, 0.32, 0, -1.02, 0.42, 0.3, [1, 1.25, 0.9], [0.2, 0.4, 0]);
  b.ico('base', '#7f8d8a', 0.24, 0, 1.0, 0.3, 0.46, [1, 0.9, 1]);
  b.ico('base', PALETTE.stoneDark, 0.22, 0, -0.92, 0.25, -0.46, [1.1, 1, 0.9]);
  addLantern(b, -1.02, 1.06, 0.54, 0.85, '#7ff5e4');
  addLantern(b, 1.02, 1.06, 0.54, 0.85, '#7ff5e4');

  return b.build();
}

function buildForge(): ProceduralModel {
  const b = new ModelBuilder();

  b.box('base', PALETTE.stoneDark, 2.75, 0.28, 2.35, 0, 0.14, 0);
  b.box('base', PALETTE.stone, 2.4, 0.14, 2.0, 0, 0.33, 0);
  b.box('base', PALETTE.stoneLight, 1.2, 0.18, 0.34, 0, 0.09, 1.38);

  // 铁匠铺主体
  b.box('base', '#5d3b2c', 2.0, 1.18, 1.55, 0, 0.98, 0);
  b.box('base', PALETTE.woodDark, 2.06, 0.12, 1.62, 0, 1.58, 0);
  b.box('base', PALETTE.vermilion, 2.04, 0.09, 1.6, 0, 0.43, 0);

  // 高炉烟囱
  b.box('base', '#887d6e', 0.58, 2.15, 0.58, -0.58, 1.62, -0.35);
  b.box('base', PALETTE.stoneDark, 0.72, 0.13, 0.72, -0.58, 2.74, -0.35);
  b.box('base', PALETTE.gold, 0.78, 0.06, 0.78, -0.58, 2.82, -0.35);
  b.box('glow', PALETTE.furnace, 0.26, 0.07, 0.26, -0.58, 2.87, -0.35);

  // 斜顶
  addPagodaRoof(b, '#285456', 2.45, 2.15, 0.68, 0.12, 1.9, 0.05);

  // 炉口与火光
  b.box('base', PALETTE.stoneDark, 0.86, 0.78, 0.12, 0.35, 0.94, 0.8);
  b.box('glow', PALETTE.furnace, 0.56, 0.52, 0.08, 0.35, 0.9, 0.86);
  b.box('glow', '#ffd07a', 0.3, 0.28, 0.06, 0.35, 0.84, 0.91);
  b.box('base', PALETTE.ink, 0.72, 0.12, 0.14, 0.35, 1.36, 0.82);
  b.box('base', PALETTE.ink, 0.13, 0.64, 0.14, -0.02, 0.95, 0.82);
  b.box('base', PALETTE.ink, 0.13, 0.64, 0.14, 0.72, 0.95, 0.82);

  // 铁砧与炽热铁胚
  b.cyl('base', PALETTE.woodDark, 0.24, 0.3, 0.36, 8, 1.08, 0.57, 0.72);
  b.box('base', '#3c474e', 0.62, 0.17, 0.3, 1.08, 0.82, 0.72);
  b.box('base', '#56636c', 0.38, 0.14, 0.24, 1.32, 0.78, 0.72);
  b.box('glow', '#ffb347', 0.34, 0.055, 0.13, 1.06, 0.93, 0.72);

  // 兵器架
  b.cyl('base', PALETTE.woodDark, 0.04, 0.045, 1.45, 6, -1.02, 1.06, 0.82);
  b.cyl('base', PALETTE.woodDark, 0.04, 0.045, 1.45, 6, -0.68, 1.06, 0.82);
  b.box('base', PALETTE.wood, 0.46, 0.07, 0.1, -0.85, 1.44, 0.82);
  b.box('base', '#d7dde0', 0.075, 1.1, 0.055, -0.93, 1.36, 0.86, [0, 0, 0.18]);
  b.box('base', PALETTE.gold, 0.2, 0.06, 0.09, -1.04, 0.84, 0.86, [0, 0, 0.18]);
  b.box('base', '#d7dde0', 0.07, 1.0, 0.055, -0.76, 1.32, 0.86, [0, 0, -0.16]);
  b.box('base', PALETTE.gold, 0.2, 0.06, 0.09, -0.68, 0.84, 0.86, [0, 0, -0.16]);

  addLantern(b, 0.95, 1.62, 0.9, 0.8, PALETTE.lantern);
  addLantern(b, -1.06, 1.66, 0.56, 0.75, PALETTE.lantern);

  return b.build();
}

function buildRecruitHall(): ProceduralModel {
  const b = new ModelBuilder();

  b.box('base', PALETTE.stone, 2.65, 0.3, 2.35, 0, 0.15, 0);
  b.box('base', PALETTE.stoneLight, 2.25, 0.16, 1.95, 0, 0.38, 0);
  b.box('base', PALETTE.stoneLight, 1.15, 0.2, 0.34, 0, 0.1, 1.38);
  b.box('base', PALETTE.stoneLight, 1.15, 0.38, 0.34, 0, 0.19, 1.06);

  // 一层
  b.box('base', PALETTE.wall, 1.75, 1.0, 1.45, 0, 0.96, 0);
  b.box('base', PALETTE.vermilion, 1.8, 0.12, 1.5, 0, 1.45, 0);
  b.box('base', PALETTE.woodDark, 0.5, 0.74, 0.08, 0, 0.9, 0.75);
  b.box('base', PALETTE.vermilion, 0.68, 0.11, 0.1, 0, 1.3, 0.76);
  for (const x of [-0.82, -0.27, 0.27, 0.82]) {
    for (const z of [-0.68, 0.68]) {
      b.cyl('base', PALETTE.vermilion, 0.065, 0.075, 1.12, 8, x, 0.95, z);
    }
  }
  addWindow(b, -0.56, 0.98, 0.75, 0.25, 0.32);
  addWindow(b, 0.56, 0.98, 0.75, 0.25, 0.32);
  addWindow(b, -0.56, 0.98, -0.75, 0.25, 0.32);
  addWindow(b, 0.56, 0.98, -0.75, 0.25, 0.32);

  addPagodaRoof(b, PALETTE.jade, 2.48, 2.22, 0.62, 0, 1.86, 0);

  // 二层
  b.box('base', PALETTE.wood, 1.2, 0.68, 0.98, 0, 2.36, 0);
  b.box('base', PALETTE.vermilion, 1.26, 0.09, 1.04, 0, 2.02, 0);
  b.box('base', PALETTE.gold, 1.34, 0.06, 1.1, 0, 2.04, 0);
  for (const x of [-0.52, 0.52]) {
    for (const z of [-0.42, 0.42]) {
      b.cyl('base', PALETTE.vermilion, 0.05, 0.06, 0.72, 8, x, 2.36, z);
    }
  }
  addWindow(b, 0, 2.38, 0.52, 0.3, 0.3);
  addWindow(b, -0.58, 2.36, 0.3, 0.18, 0.26);
  addWindow(b, 0.58, 2.36, 0.3, 0.18, 0.26);

  addPagodaRoof(b, PALETTE.jadeLight, 1.9, 1.68, 0.56, 0, 2.98, 0);

  // 三层与宝顶
  b.box('base', PALETTE.vermilion, 0.74, 0.46, 0.62, 0, 3.44, 0);
  addWindow(b, 0, 3.45, 0.34, 0.24, 0.24);
  addPagodaRoof(b, '#359489', 1.3, 1.14, 0.48, 0, 3.9, 0);
  b.cyl('base', PALETTE.gold, 0.055, 0.085, 0.28, 8, 0, 4.28, 0);
  b.sphere('base', PALETTE.gold, 0.12, 0, 4.45, 0);
  b.sphere('glow', PALETTE.warmGlow, 0.085, 0, 4.6, 0);

  addLantern(b, -1.08, 1.52, 0.86, 0.85);
  addLantern(b, 1.08, 1.52, 0.86, 0.85);
  addLantern(b, -1.08, 1.52, -0.86, 0.7);
  addLantern(b, 1.08, 1.52, -0.86, 0.7);

  // 求贤卷轴灯牌
  b.cyl('base', PALETTE.woodDark, 0.035, 0.04, 1.4, 6, 1.25, 1.0, 0.8);
  b.box('base', PALETTE.wall, 0.34, 0.7, 0.05, 1.25, 1.55, 0.86);
  b.box('base', PALETTE.gold, 0.42, 0.07, 0.08, 1.25, 1.9, 0.86);
  b.box('base', PALETTE.gold, 0.42, 0.07, 0.08, 1.25, 1.2, 0.86);
  b.box('glow', PALETTE.warmGlow, 0.05, 0.4, 0.055, 1.25, 1.55, 0.9);

  return b.build();
}

function buildTreasure(): ProceduralModel {
  const b = new ModelBuilder();

  // 宝箱主体
  b.box('base', '#7a3d24', 1.15, 0.52, 0.72, 0, 0.28, 0);
  b.box('base', PALETTE.gold, 1.2, 0.09, 0.78, 0, 0.06, 0);
  b.box('base', PALETTE.gold, 1.2, 0.07, 0.78, 0, 0.5, 0);
  for (const x of [-0.4, 0.4]) {
    b.box('base', PALETTE.gold, 0.09, 0.58, 0.76, x, 0.3, 0);
  }
  // 半圆拱盖
  b.cyl('base', '#8e4c2d', 0.36, 0.36, 1.16, 12, 0, 0.56, 0, [0, 0, HALF_PI]);
  for (const x of [-0.4, 0.4]) {
    b.cyl('base', PALETTE.gold, 0.375, 0.375, 0.085, 12, x, 0.56, 0, [0, 0, HALF_PI]);
  }
  b.box('base', PALETTE.gold, 0.06, 0.72, 0.72, 0, 0.56, 0);
  b.box('glow', PALETTE.warmGlow, 0.94, 0.055, 0.05, 0, 0.545, 0.39);
  b.box('base', PALETTE.goldLight, 0.24, 0.3, 0.09, 0, 0.42, 0.42);
  b.box('glow', '#fff0b8', 0.11, 0.14, 0.05, 0, 0.42, 0.47);
  // 宝石与金币
  b.sphere('glow', '#7ff5e4', 0.08, -0.56, 0.36, 0.36);
  b.sphere('glow', '#ff9d6c', 0.075, 0.56, 0.34, 0.36);
  for (let i = 0; i < 3; i += 1) {
    b.cyl('base', PALETTE.goldLight, 0.12, 0.13, 0.055, 10, 0.78 + i * 0.07, 0.06 + i * 0.02, 0.34 + i * 0.05);
  }
  b.sphere('glow', '#ffe6a3', 0.06, 0.84, 0.11, 0.45);

  return b.build();
}

function buildOre(): ProceduralModel {
  const b = new ModelBuilder();

  // 玄岩母矿
  b.ico('base', '#4c5b63', 0.58, 0, 0, 0.34, 0, [1.25, 0.72, 1.0]);
  b.ico('base', '#3c4a52', 0.36, 0, 0.46, 0.2, 0.14, [1.0, 0.85, 1.0], [0.2, 0.4, 0]);
  b.ico('base', '#5a6970', 0.32, 0, -0.46, 0.22, -0.12, [1.05, 0.9, 0.95], [0, 0.3, 0.2]);
  b.ico('base', '#3a474e', 0.24, 0, 0.08, 0.16, 0.48, [1.0, 0.8, 1.0]);
  b.dodeca('base', '#44535b', 0.26, -0.08, 0.18, -0.36, [1.1, 0.8, 1.0]);

  // 灵晶矿脉
  b.octa('glow', PALETTE.crystal, 0.26, 0, 0.86, 0, [0.78, 2.15, 0.78], [0.08, 0.2, 0.06]);
  b.octa('glow', PALETTE.crystalViolet, 0.18, 0.32, 0.68, 0.12, [0.78, 1.85, 0.78], [0.28, 0.4, 0.48]);
  b.octa('glow', '#62d8ff', 0.17, -0.3, 0.62, -0.08, [0.78, 1.75, 0.78], [-0.22, 0.2, -0.45]);
  b.octa('glow', '#9cf7ff', 0.12, 0.06, 0.55, 0.42, [0.8, 1.45, 0.8], [0.45, 0.1, 0.12]);
  b.octa('glow', '#ffd27a', 0.11, -0.12, 0.46, 0.38, [0.8, 1.4, 0.8], [0.3, 0.3, -0.25]);
  b.sphere('glow', '#8df4ff', 0.05, 0.52, 0.42, 0.3);
  b.sphere('glow', '#ffd27a', 0.045, -0.5, 0.38, 0.24);

  return b.build();
}

function buildBeast(): ProceduralModel {
  const b = new ModelBuilder();

  // 灵兽流线躯干与圆润四足（无方块硬边）
  b.sphere('base', PALETTE.beastBody, 0.56, 0, 0.78, -0.04, [0.95, 0.82, 1.32], 14, 10);
  b.sphere('base', PALETTE.beastLight, 0.43, 0, 0.72, 0.36, [0.78, 0.85, 0.56], 12, 8);
  for (const x of [-0.32, 0.32]) {
    for (const z of [-0.36, 0.38]) {
      b.cyl('base', PALETTE.beastDark, 0.11, 0.15, 0.56, 10, x, 0.34, z);
      b.sphere('base', PALETTE.beastDark, 0.16, x, 0.08, z + 0.06, [1.05, 0.52, 1.32], 10, 8);
    }
  }

  // 兽首、吻部与双角
  b.sphere('base', '#30505c', 0.4, 0, 1.12, 0.52, [1.02, 0.94, 1.04], 12, 10);
  b.sphere('base', '#426874', 0.23, 0, 1.02, 0.84, [1.1, 0.72, 0.98], 10, 8);
  b.sphere('base', PALETTE.ink, 0.085, 0, 1.04, 1.04, [1.25, 0.65, 0.8], 8, 6);
  for (const side of [-1, 1]) {
    b.cone('base', PALETTE.bone, 0.085, 0.48, 8, side * 0.24, 1.47, 0.46, [-0.22, 0, -side * 0.32]);
    b.cone('base', PALETTE.gold, 0.055, 0.26, 7, side * 0.1, 1.47, 0.56, [-0.3, 0, -side * 0.15]);
    b.sphere('glow', '#ff8b4c', 0.072, side * 0.16, 1.18, 0.87, [1, 0.72, 0.7], 8, 6);
    b.cone('base', PALETTE.bone, 0.042, 0.16, 6, side * 0.1, 0.93, 0.99, [0, 0, Math.PI]);
  }

  // 金鬃与背脊灵纹
  b.torus('base', PALETTE.gold, 0.34, 0.065, 0, 1.0, 0.4, [HALF_PI - 0.25, 0, 0], 8, 18);
  for (let i = 0; i < 4; i += 1) {
    b.cone('base', i % 2 === 0 ? PALETTE.gold : PALETTE.vermilion, 0.11, 0.32, 7, 0, 1.2 - i * 0.07, 0.22 - i * 0.22, [-0.55, 0, 0]);
  }
  for (const side of [-1, 1]) {
    b.sphere('glow', '#ffb347', 0.06, side * 0.4, 0.94, 0.2);
    b.sphere('glow', '#ffb347', 0.055, side * 0.38, 0.86, -0.05, [1.8, 0.55, 0.65], 8, 6);
  }

  // 火焰尾
  b.cone('base', PALETTE.beastBody, 0.17, 0.62, 6, 0, 1.0, -0.72, [-1.05, 0, 0]);
  b.cone('base', PALETTE.vermilion, 0.14, 0.42, 6, 0, 1.24, -0.98, [-1.2, 0, 0]);
  b.sphere('glow', '#ff8b4c', 0.09, 0, 1.42, -1.12, [0.85, 1.3, 0.85]);

  return b.build();
}

const buildingCache = new Map<BuildingType, ProceduralModel>();
const eventCache = new Map<CityEventType, ProceduralModel>();

function buildBuilding(type: BuildingType): ProceduralModel {
  switch (type) {
    case 'MAIN_HALL':
      return buildMainHall();
    case 'BARRACKS':
      return buildBarracks();
    case 'BANK':
      return buildBank();
    case 'SPIRIT_SPRING':
      return buildSpiritSpring();
    case 'FORGE':
      return buildForge();
    case 'RECRUIT_HALL':
      return buildRecruitHall();
  }
}

function buildEvent(type: CityEventType): ProceduralModel {
  switch (type) {
    case 'TREASURE':
      return buildTreasure();
    case 'ORE':
      return buildOre();
    case 'BEAST':
      return buildBeast();
  }
}

let sharedProceduralMaterials: ProceduralMaterials | null = null;

/** 主城所有程序化回退建筑与事件共用的共享材质实例，减少重复着色器编译与材质切换。 */
export function getSharedProceduralMaterials(): ProceduralMaterials {
  if (!sharedProceduralMaterials) {
    sharedProceduralMaterials = createProceduralMaterials();
  }
  return sharedProceduralMaterials;
}

export function createBuildingModel(type: BuildingType): ProceduralModel {
  const cached = buildingCache.get(type);
  if (cached) return cached;
  const model = buildBuilding(type);
  buildingCache.set(type, model);
  return model;
}

export function createEventModel(type: CityEventType): ProceduralModel {
  const cached = eventCache.get(type);
  if (cached) return cached;
  const model = buildEvent(type);
  eventCache.set(type, model);
  return model;
}

/** 场景卸载时与 disposeObject3D 配合调用，清空共享缓存，避免复用已释放的 GPU 几何体。 */
export function disposeProceduralModels(): void {
  for (const model of buildingCache.values()) {
    model.base.dispose();
    model.glow.dispose();
  }
  for (const model of eventCache.values()) {
    model.base.dispose();
    model.glow.dispose();
  }
  buildingCache.clear();
  eventCache.clear();
  if (sharedProceduralMaterials) {
    sharedProceduralMaterials.base.dispose();
    sharedProceduralMaterials.glow.dispose();
    sharedProceduralMaterials = null;
  }
}
