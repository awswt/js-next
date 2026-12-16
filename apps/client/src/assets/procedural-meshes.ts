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

type Group = 'base' | 'glow';
type Vec3 = readonly [number, number, number];

const QUARTER = Math.PI / 4;
const HALF_PI = Math.PI / 2;
const GLOW_GAIN = 2.3;

const PALETTE = {
  stone: '#cfc2a9',
  stoneLight: '#e6dac1',
  stoneDark: '#9e9483',
  jade: '#1f6a63',
  jadeLight: '#2b8478',
  jadeDeep: '#164b48',
  jadeGlow: '#4fd9c0',
  vermilion: '#a83d2d',
  wood: '#6b3a28',
  woodDark: '#3d241d',
  wall: '#e9dcc0',
  ink: '#1b2c33',
  gold: '#dfb15d',
  goldLight: '#f6d68c',
  lantern: '#ff9c4a',
  warmGlow: '#ffd27a',
  furnace: '#ff7a3a',
  crystal: '#6fe9ff',
  crystalViolet: '#a18cff',
  beastBody: '#294552',
  beastDark: '#1b303a',
  beastLight: '#3d6b6a',
  bone: '#ead9b5',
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
  return {
    base: new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.1,
      envMapIntensity: 0.7,
    }),
    glow: new MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
      fog: false,
    }),
  };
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
  b.roof('base', color, width, depth, height, x, y, z);
  const eaveY = y - height * 0.5;
  b.box('base', PALETTE.jadeDeep, width * 0.9, 0.07, depth * 0.9, x, eaveY - 0.035, z);
  b.box('base', trim, width * 0.97, 0.05, depth * 0.97, x, eaveY + 0.025, z);

  const cornerX = width * 0.46;
  const cornerZ = depth * 0.46;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.cone('base', trim, 0.07, 0.22, 4, x + sx * cornerX, eaveY + 0.07, z + sz * cornerZ, [
        sz * 0.75,
        0,
        -sx * 0.75,
      ]);
    }
  }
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

function buildMainHall(): ProceduralModel {
  const b = new ModelBuilder();

  // 三层白玉石台基与御道台阶
  b.box('base', PALETTE.stone, 3.7, 0.3, 3.1, 0, 0.15, 0);
  b.box('base', PALETTE.stoneLight, 3.25, 0.28, 2.7, 0, 0.44, 0);
  b.box('base', PALETTE.stone, 2.85, 0.26, 2.3, 0, 0.71, 0);
  b.box('base', PALETTE.gold, 3.3, 0.045, 2.74, 0, 0.585, 0);
  b.box('base', PALETTE.stoneLight, 1.5, 0.22, 0.42, 0, 0.11, 1.8);
  b.box('base', PALETTE.stoneLight, 1.5, 0.44, 0.42, 0, 0.22, 1.38);
  b.box('base', PALETTE.stoneLight, 1.5, 0.64, 0.42, 0, 0.32, 0.96);
  b.box('base', PALETTE.gold, 1.56, 0.035, 0.06, 0, 0.63, 1.18);

  // 一层殿身
  b.box('base', PALETTE.wood, 2.2, 1.2, 1.6, 0, 1.44, 0);
  b.box('base', PALETTE.vermilion, 2.24, 0.14, 1.64, 0, 2.02, 0);
  b.box('base', PALETTE.wall, 0.52, 0.82, 0.07, -0.72, 1.46, 0.82);
  b.box('base', PALETTE.wall, 0.52, 0.82, 0.07, 0.72, 1.46, 0.82);
  b.box('base', PALETTE.wall, 0.52, 0.82, 0.07, -0.72, 1.46, -0.82);
  b.box('base', PALETTE.wall, 0.52, 0.82, 0.07, 0.72, 1.46, -0.82);

  for (const x of [-1.02, -0.34, 0.34, 1.02]) {
    for (const z of [-0.82, 0.82]) {
      b.cyl('base', PALETTE.vermilion, 0.085, 0.095, 1.3, 8, x, 1.44, z);
      b.box('base', PALETTE.gold, 0.2, 0.07, 0.2, x, 2.08, z);
    }
  }

  // 正门、匾额与暖光窗
  b.box('base', PALETTE.woodDark, 0.56, 0.86, 0.08, 0, 1.34, 0.84);
  b.box('base', PALETTE.vermilion, 0.72, 0.12, 0.11, 0, 1.82, 0.85);
  b.box('glow', PALETTE.warmGlow, 0.04, 0.62, 0.04, 0, 1.36, 0.9);
  b.box('base', PALETTE.gold, 0.72, 0.28, 0.08, 0, 1.95, 0.88);
  b.box('base', PALETTE.jadeDeep, 0.58, 0.16, 0.04, 0, 1.95, 0.93);
  addWindow(b, -0.72, 1.48, 0.86, 0.28, 0.34);
  addWindow(b, 0.72, 1.48, 0.86, 0.28, 0.34);
  addWindow(b, -0.72, 1.48, -0.86, 0.28, 0.34);
  addWindow(b, 0.72, 1.48, -0.86, 0.28, 0.34);

  // 下层重檐
  addPagodaRoof(b, PALETTE.jade, 3.25, 2.65, 0.82, 0, 2.46, 0);

  // 二层楼阁
  b.box('base', PALETTE.vermilion, 1.45, 0.72, 1.1, 0, 3.02, 0);
  b.box('base', PALETTE.wall, 0.5, 0.46, 0.06, 0, 3.02, 0.56);
  addWindow(b, 0, 3.04, 0.6, 0.3, 0.3);
  addWindow(b, -0.62, 3.02, 0.52, 0.2, 0.28);
  addWindow(b, 0.62, 3.02, 0.52, 0.2, 0.28);
  b.box('base', PALETTE.gold, 1.62, 0.09, 1.25, 0, 2.84, 0);
  for (const x of [-0.66, 0.66]) {
    for (const z of [-0.48, 0.48]) {
      b.cyl('base', PALETTE.vermilion, 0.06, 0.07, 0.78, 8, x, 3.04, z);
    }
  }

  // 上层屋顶、金脊与宝珠
  addPagodaRoof(b, PALETTE.jadeLight, 2.4, 1.95, 0.8, 0, 3.72, 0);
  b.cyl('base', PALETTE.gold, 0.075, 0.11, 0.32, 8, 0, 4.28, 0);
  b.sphere('base', PALETTE.gold, 0.15, 0, 4.5, 0);
  b.cone('base', PALETTE.goldLight, 0.07, 0.26, 6, 0, 4.72, 0);
  b.sphere('glow', PALETTE.warmGlow, 0.1, 0, 4.86, 0, [1, 1, 1], 8, 6);

  // 檐角宫灯
  addLantern(b, -1.45, 2.06, 1.02, 0.9);
  addLantern(b, 1.45, 2.06, 1.02, 0.9);
  addLantern(b, -1.45, 2.06, -1.02, 0.75);
  addLantern(b, 1.45, 2.06, -1.02, 0.75);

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

  // 灵兽躯干与四足
  b.ico('base', PALETTE.beastBody, 0.56, 1, 0, 0.78, -0.04, [0.95, 0.82, 1.28]);
  b.sphere('base', PALETTE.beastLight, 0.43, 0, 0.72, 0.36, [0.78, 0.85, 0.52]);
  for (const x of [-0.32, 0.32]) {
    for (const z of [-0.36, 0.38]) {
      b.cyl('base', PALETTE.beastDark, 0.13, 0.15, 0.58, 8, x, 0.34, z);
      b.box('base', PALETTE.beastDark, 0.31, 0.14, 0.38, x, 0.07, z + 0.04);
    }
  }

  // 兽首、口鼻与双角
  b.ico('base', '#30505c', 0.4, 1, 0, 1.12, 0.52, [1.02, 0.95, 1.0]);
  b.sphere('base', '#426874', 0.23, 0, 1.02, 0.84, [1.12, 0.72, 0.95]);
  b.box('base', PALETTE.ink, 0.22, 0.06, 0.08, 0, 1.02, 1.05);
  for (const side of [-1, 1]) {
    b.cone('base', PALETTE.bone, 0.09, 0.46, 6, side * 0.24, 1.47, 0.46, [-0.22, 0, -side * 0.32]);
    b.cone('base', PALETTE.gold, 0.055, 0.24, 5, side * 0.1, 1.47, 0.56, [-0.3, 0, -side * 0.15]);
    b.sphere('glow', '#ff8b4c', 0.072, side * 0.16, 1.18, 0.87, [1, 0.72, 0.7], 8, 6);
    b.cone('base', PALETTE.bone, 0.045, 0.16, 5, side * 0.1, 0.93, 0.99, [0, 0, Math.PI]);
  }

  // 金鬃与背脊灵纹
  b.torus('base', PALETTE.gold, 0.34, 0.065, 0, 1.0, 0.4, [HALF_PI - 0.25, 0, 0], 6, 16);
  for (let i = 0; i < 4; i += 1) {
    b.cone('base', i % 2 === 0 ? PALETTE.gold : PALETTE.vermilion, 0.11, 0.32, 5, 0, 1.2 - i * 0.07, 0.22 - i * 0.22, [-0.55, 0, 0]);
  }
  for (const side of [-1, 1]) {
    b.sphere('glow', '#ffb347', 0.06, side * 0.4, 0.94, 0.2);
    b.box('glow', '#ffb347', 0.2, 0.035, 0.04, side * 0.38, 0.86, -0.05, [0, 0, side * 0.35]);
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
}
