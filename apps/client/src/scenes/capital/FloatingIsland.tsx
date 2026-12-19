import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  TubeGeometry,
  Vector3,
  type Group,
  type InstancedMesh,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRng } from '@js/shared';
import { getProceduralTextureSet } from '../../assets/procedural-textures';
import {
  buildPackedPbrGeometryFromScene,
  getSharedCapitalPbrMaterial,
  mergeNormalizedGeometries,
} from './capital-batch';
import { loadRawCapitalGltf } from './creature-glb-cache';
import {
  GROUND_Y,
  ISLAND_SEGMENTS,
  LANTERN_POSITIONS,
  PATH_TARGETS,
  PLAZA_CENTER,
  PLAZA_INNER_RADIUS,
  PLAZA_OUTER_RADIUS,
  STREAM_HALF_WIDTHS,
  STREAM_PATH,
  WATERFALL_BOTTOM_Y,
  WATERFALL_MOUTH,
  WATERFALL_OUTWARD,
  WATERFALL_TANGENT,
  buildRockSpecs,
  islandRadius,
} from './layout';
import {
  STREAM_FRAGMENT,
  STREAM_VERTEX,
  WATERFALL_FRAGMENT,
  WATERFALL_VERTEX,
} from './shaders';

const ROCK_COUNT = 18;
const ROCK_SEED = 20261216;

const STREAM_CURVE = new CatmullRomCurve3(
  STREAM_PATH.map(([x, z]) => new Vector3(x, 0, z)),
  false,
  'catmullrom',
  0.5,
);
const STREAM_LENGTH = STREAM_CURVE.getLength();

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/* -------------------------------------------------------------------------- */
/*                       1. 写实仙山主峰地形与青岩峭壁                          */
/* -------------------------------------------------------------------------- */

function finishGeometry(
  positions: number[],
  colors: number[],
  uvs: number[],
  indices: number[],
): BufferGeometry {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** 仙山顶部台地：苍翠墨青苔草 + 青石岩脉过渡，远离塑料荧光绿。 */
function buildIslandTopGeometry(): BufferGeometry {
  const rings = 18;
  const segments = ISLAND_SEGMENTS;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const mossDeep = new Color('#1e3d35');
  const mossMid = new Color('#2e5846');
  const mossSun = new Color('#4d7352');
  const rimRock = new Color('#5a626a');
  const tmp = new Color();

  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    for (let j = 0; j < segments; j += 1) {
      const theta = (j / segments) * Math.PI * 2;
      const rim = islandRadius(theta);
      const r = rim * t;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const lip = smoothstep(0.84, 1.0, t);
      const undulate = (1 - lip) * 0.045 * Math.sin(x * 0.45) * Math.cos(z * 0.45);
      const y = GROUND_Y + undulate - 0.56 * Math.pow(lip, 1.3);
      positions.push(x, y, z);
      uvs.push(x * 0.08 + 0.5, z * 0.08 + 0.5);

      const patch = 0.5 + 0.5 * Math.sin(x * 0.58 + 1.1) * Math.cos(z * 0.52 - 0.3);
      const grain = 0.5 + 0.5 * Math.sin(x * 2.4 + z * 1.8);
      tmp.copy(mossDeep).lerp(mossMid, clamp01(0.28 + patch * 0.52 + grain * 0.16));
      tmp.lerp(mossSun, clamp01((patch - 0.52) * 1.6) * 0.45);
      tmp.lerp(rimRock, lip * 0.78);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  for (let i = 0; i < rings; i += 1) {
    for (let j = 0; j < segments; j += 1) {
      const a = i * segments + j;
      const b = i * segments + ((j + 1) % segments);
      const c = (i + 1) * segments + j;
      const d = (i + 1) * segments + ((j + 1) % segments);
      indices.push(a, b, c, b, d, c);
    }
  }

  return finishGeometry(positions, colors, uvs, indices);
}

/** 巍峨悬空青岩山体：陡峭嶙峋的深青灰仙山绝壁，自上而下渐隐入云海。 */
function buildCliffGeometry(): BufferGeometry {
  const segments = ISLAND_SEGMENTS;
  const layers = [
    { y: GROUND_Y - 0.56, scale: 1.0, color: '#465259' },
    { y: -0.6, scale: 1.05, color: '#4e555e' },
    { y: -1.8, scale: 0.98, color: '#404854' },
    { y: -3.2, scale: 0.86, color: '#333d4b' },
    { y: -4.8, scale: 0.68, color: '#273140' },
    { y: -6.5, scale: 0.48, color: '#1e2836' },
    { y: -8.2, scale: 0.28, color: '#161f2d' },
    { y: -9.8, scale: 0.12, color: '#101723' },
  ] as const;

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tmp = new Color();

  for (let li = 0; li < layers.length; li += 1) {
    const layer = layers[li]!;
    const baseColor = new Color(layer.color);
    for (let j = 0; j < segments; j += 1) {
      const theta = (j / segments) * Math.PI * 2;
      const rim = islandRadius(theta);
      const isTop = li === 0;
      const rockNoise = isTop
        ? 1
        : 1 +
          0.085 * Math.sin(3 * theta + layer.y * 1.1 + 0.5) +
          0.055 * Math.sin(7 * theta - layer.y * 1.6 + 1.2) +
          0.03 * Math.sin(13 * theta + layer.y * 2.4);
      const radius = rim * layer.scale * rockNoise;
      const y = isTop ? layer.y : layer.y + 0.18 * Math.sin(5 * theta + li * 1.6);
      positions.push(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
      uvs.push(j / segments, li / (layers.length - 1));

      const shade = 0.78 + 0.4 * (0.5 + 0.5 * Math.sin(6 * theta + layer.y * 1.8));
      tmp.copy(baseColor).multiplyScalar(shade);
      if (isTop) tmp.lerp(new Color('#325444'), 0.35);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  const rows = layers.length;
  for (let li = 0; li < rows - 1; li += 1) {
    for (let j = 0; j < segments; j += 1) {
      const a = li * segments + j;
      const b = li * segments + ((j + 1) % segments);
      const c = (li + 1) * segments + j;
      const d = (li + 1) * segments + ((j + 1) % segments);
      indices.push(a, b, c, b, d, c);
    }
  }

  const tipIndex = positions.length / 3;
  positions.push(0.4, -11.2, -0.3);
  colors.push(0.06, 0.09, 0.14);
  uvs.push(0.5, 1);
  const lastRow = (rows - 1) * segments;
  for (let j = 0; j < segments; j += 1) {
    indices.push(lastRow + j, lastRow + ((j + 1) % segments), tipIndex);
  }

  return finishGeometry(positions, colors, uvs, indices);
}

/* -------------------------------------------------------------------------- */
/*               2. 殿前蜿蜒入云的白玉长阶 & 两侧幽蓝长明灯                     */
/* -------------------------------------------------------------------------- */

interface GrandStairResult {
  stairsGeo: BufferGeometry;
  lampPositions: readonly (readonly [number, number, number])[];
}

/**
 * 殿前白玉长阶：从主殿丹陛前出发，蜿蜒绵延跨过岛缘并盘旋没入云海深处；
 * 同步返回沿长阶两侧排布的幽蓝长明灯精确世界坐标。
 */
function buildGrandJadeStairs(): GrandStairResult {
  const pieces: BufferGeometry[] = [];
  const lampPositions: [number, number, number][] = [];

  const stepCount = 30;
  for (let i = 0; i < stepCount; i += 1) {
    const t = i / (stepCount - 1);
    const z = -0.35 + t * 17.8;
    // 前段中轴笔直庄严，越过岛缘后呈仙道优雅蜿蜒入云
    const curveFactor = smoothstep(0.45, 1.0, t);
    const x = Math.sin(curveFactor * Math.PI * 1.15) * 1.65;
    const drop = Math.pow(smoothstep(0.42, 1.0, t), 1.35) * 6.2;
    const y = GROUND_Y + 0.06 - drop;
    const width = 2.65 - t * 0.42;

    const step = new BoxGeometry(width, 0.22, 0.64);
    step.translate(x, y, z);
    pieces.push(step);
    // 每级台阶下沿微缩暗阶基座，拉出清晰的逐级石阶立体阴影
    const riser = new BoxGeometry(width * 0.96, 0.12, 0.52);
    riser.translate(x, y - 0.16, z - 0.05);
    pieces.push(riser);

    // 每隔 2 级立汉白玉雕栏望柱，前 14 处安放幽蓝长明灯座
    if (i % 2 === 0) {
      const railOffset = width * 0.5 + 0.14;
      for (const sx of [-1, 1]) {
        const post = new BoxGeometry(0.16, 0.56, 0.16);
        post.translate(x + sx * railOffset, y + 0.34, z);
        pieces.push(post);
      }
      if (i % 4 === 0 && lampPositions.length < 14) {
        const lampOffset = width * 0.5 + 0.42;
        lampPositions.push([x - lampOffset, y + 0.1, z]);
        lampPositions.push([x + lampOffset, y + 0.1, z]);
      }
    }
  }

  const merged = mergeGeometries(pieces, false);
  for (const p of pieces) p.dispose();
  const stairsGeo = merged ?? new BufferGeometry();
  stairsGeo.computeBoundingSphere();

  return { stairsGeo, lampPositions };
}

/** 环岛汉白玉鎏金护栏边圈 */
function buildGoldRingGeometry(): BufferGeometry {
  const points: Vector3[] = [];
  const count = 72;
  for (let i = 0; i < count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    const r = islandRadius(theta) * 1.02;
    points.push(new Vector3(Math.cos(theta) * r, GROUND_Y - 0.58, Math.sin(theta) * r));
  }
  const curve = new CatmullRomCurve3(points, true, 'catmullrom', 0.5);
  return new TubeGeometry(curve, 160, 0.055, 6, true);
}

function buildPathRibbon(
  from: readonly [number, number],
  to: readonly [number, number],
  halfWidth: number,
  y: number,
  steps: number,
): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const cx = from[0] + dx * t;
    const cz = from[1] + dz * t;
    const w = halfWidth * (0.92 + 0.08 * Math.sin(t * Math.PI));
    positions.push(cx + nx * w, y, cz + nz * w, cx - nx * w, y, cz - nz * w);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, t, 1, t);
  }
  for (let i = 0; i < steps; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildPathsGeometry(): BufferGeometry {
  const pieces: BufferGeometry[] = [];
  for (const target of PATH_TARGETS) {
    pieces.push(buildPathRibbon(PLAZA_CENTER, target, 0.44, GROUND_Y + 0.025, 5));
  }
  const merged = mergeGeometries(pieces, false);
  for (const piece of pieces) piece.dispose();
  if (merged) {
    merged.computeBoundingSphere();
    return merged;
  }
  return new BufferGeometry();
}

function buildStreamGeometry(): BufferGeometry {
  const samples = 48;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const point = new Vector3();
  const tangent = new Vector3();
  const widths = STREAM_HALF_WIDTHS;
  const lastIndex = widths.length - 1;
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    STREAM_CURVE.getPoint(t, point);
    STREAM_CURVE.getTangent(t, tangent);
    const len = Math.hypot(tangent.x, tangent.z) || 1;
    const nx = -tangent.z / len;
    const nz = tangent.x / len;
    const fi = t * lastIndex;
    const i0 = Math.min(lastIndex - 1, Math.floor(fi));
    const frac = fi - i0;
    const w0 = widths[i0] ?? 0.45;
    const w1 = widths[i0 + 1] ?? w0;
    const w = w0 + (w1 - w0) * frac;
    const y = GROUND_Y + 0.04;
    positions.push(point.x + nx * w, y, point.z + nz * w, point.x - nx * w, y, point.z - nz * w);
    uvs.push(t, 0, t, 1);
  }
  for (let i = 0; i < samples; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/** 殿基倾泻的百丈银白仙瀑：大幅加宽加长，直落下方云海深渊。 */
function buildWaterfallGeometry(): BufferGeometry {
  const rows = 24;
  const cols = 8;
  const y0 = GROUND_Y + 0.04;
  const height = y0 - WATERFALL_BOTTOM_Y;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const [ox, oz] = WATERFALL_OUTWARD;
  const [tx, tz] = WATERFALL_TANGENT;
  for (let i = 0; i <= rows; i += 1) {
    const v = i / rows;
    const out = 0.04 + 0.56 * smoothstep(0, 0.14, v) + 0.92 * Math.pow(v, 1.45);
    const width = 1.45 + 1.55 * Math.pow(v, 1.2);
    const y = y0 - v * height;
    const cx = WATERFALL_MOUTH[0] + ox * out;
    const cz = WATERFALL_MOUTH[1] + oz * out;
    for (let j = 0; j <= cols; j += 1) {
      const across = j / cols - 0.5;
      const bulge = Math.cos(across * Math.PI) * 0.15 * (0.3 + v);
      positions.push(cx + tx * across * width + ox * bulge, y, cz + tz * across * width + oz * bulge);
      uvs.push(j / cols, v);
    }
  }
  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const a = i * (cols + 1) + j;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

/* -------------------------------------------------------------------------- */
/*                              世界悬浮容器                                    */
/* -------------------------------------------------------------------------- */

export function FloatingWorld({ children }: { children: ReactNode }) {
  const groupRef = useRef<Group>(null);
  useFrame((state) => {
    const group = groupRef.current;
    if (!group) return;
    const t = state.clock.elapsedTime;
    group.position.y = Math.sin(t * 0.45) * 0.12;
    group.rotation.z = Math.sin(t * 0.31) * 0.004;
    group.rotation.x = Math.cos(t * 0.25) * 0.003;
  });
  return (
    <group ref={groupRef} name="floating-world">
      {children}
    </group>
  );
}

/* -------------------------------------------------------------------------- */
/*                              主岛地形组件                                    */
/* -------------------------------------------------------------------------- */

export function FloatingIsland() {
  const textures = useMemo(() => getProceduralTextureSet(), []);
  const rocksRef = useRef<InstancedMesh | null>(null);
  const postRef = useRef<InstancedMesh | null>(null);
  const lampRef = useRef<InstancedMesh | null>(null);

  const dummy = useMemo(() => new Object3D(), []);
  const scratchColor = useMemo(() => new Color(), []);

  const rocks = useMemo(() => buildRockSpecs(createSeededRng(ROCK_SEED), ROCK_COUNT), []);
  const { stairsGeo, lampPositions } = useMemo(() => buildGrandJadeStairs(), []);

  // 合并殿前白玉长阶幽蓝长明灯与环岛灵灯位置
  const allLampCoords = useMemo(() => {
    const coords: [number, number, number, boolean][] = [];
    for (const [lx, ly, lz] of lampPositions) {
      coords.push([lx, ly, lz, true]); // 殿前长阶幽蓝长明灯
    }
    for (const [x, z] of LANTERN_POSITIONS) {
      coords.push([x, GROUND_Y, z, false]);
    }
    return coords;
  }, [lampPositions]);

  const topGeo = useMemo(() => buildIslandTopGeometry(), []);
  const cliffGeo = useMemo(() => buildCliffGeometry(), []);
  const goldRingGeo = useMemo(() => buildGoldRingGeometry(), []);
  const plazaGeo = useMemo(() => new RingGeometry(PLAZA_INNER_RADIUS, PLAZA_OUTER_RADIUS, 56), []);
  const pathsGeo = useMemo(() => buildPathsGeometry(), []);
  const streamGeo = useMemo(() => buildStreamGeometry(), []);
  const waterfallGeo = useMemo(() => buildWaterfallGeometry(), []);
  const rocksGeo = useMemo(() => new IcosahedronGeometry(1, 2), []);
  const lanternPostGeo = useMemo(() => {
    const geo = new CylinderGeometry(0.055, 0.085, 1.05, 7);
    geo.translate(0, 0.525, 0);
    return geo;
  }, []);
  const lanternLampGeo = useMemo(() => new OctahedronGeometry(0.145, 0), []);

  const topMat = useMemo(
    () =>
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.05,
        bumpMap: textures?.terrainBump ?? null,
        bumpScale: 0.04,
      }),
    [textures],
  );
  const cliffMat = useMemo(
    () =>
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.08,
        flatShading: true,
        bumpMap: textures?.cliffBump ?? null,
        bumpScale: 0.065,
      }),
    [textures],
  );
  const jadeStoneMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#cbc2b2',
        roughness: 0.68,
        metalness: 0.06,
        envMapIntensity: 0.72,
        bumpMap: textures?.palaceBump ?? null,
        bumpScale: 0.028,
      }),
    [textures],
  );
  const goldMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#dca848',
        roughness: 0.3,
        metalness: 0.85,
        emissive: new Color('#5c380e'),
        emissiveIntensity: 0.38,
      }),
    [],
  );
  const pathMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#dfd6c6',
        roughness: 0.52,
        metalness: 0.08,
        bumpMap: textures?.terrainBump ?? null,
        bumpScale: 0.02,
      }),
    [textures],
  );
  const streamMat = useMemo(
    () =>
      new ShaderMaterial({
        name: 'SpiritStream',
        vertexShader: STREAM_VERTEX,
        fragmentShader: STREAM_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uLength: { value: STREAM_LENGTH },
          uDeep: { value: new Color('#135f78') },
          uShallow: { value: new Color('#4ac4d4') },
          uFoam: { value: new Color('#eefbff') },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        toneMapped: true,
      }),
    [],
  );
  const waterfallMat = useMemo(
    () =>
      new ShaderMaterial({
        name: 'SpiritWaterfall',
        vertexShader: WATERFALL_VERTEX,
        fragmentShader: WATERFALL_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uDeep: { value: new Color('#247fa0') },
          uBright: { value: new Color('#a6ecfa') },
          uFoam: { value: new Color('#ffffff') },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        toneMapped: true,
      }),
    [],
  );
  const rocksMat = useMemo(
    () => new MeshStandardMaterial({ color: '#ffffff', roughness: 0.86, metalness: 0.05 }),
    [],
  );
  const postMat = useMemo(
    () => new MeshStandardMaterial({ color: '#374238', roughness: 0.48, metalness: 0.62 }),
    [],
  );
  const lampMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#ffffff',
        toneMapped: false,
        fog: false,
      }),
    [],
  );

  useLayoutEffect(() => {
    const rockMesh = rocksRef.current;
    if (rockMesh) {
      rocks.forEach((rock, i) => {
        dummy.position.set(rock.x, rock.y, rock.z);
        dummy.rotation.set(rock.rotX, rock.rotY, rock.rotZ);
        dummy.scale.set(rock.scaleX * 1.15, rock.scaleY * 1.5, rock.scaleZ * 1.15);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        scratchColor.setHSL(0.58 - rock.tone * 0.06, 0.14 + rock.tone * 0.06, 0.24 + rock.tone * 0.12);
        rockMesh.setColorAt(i, scratchColor);
      });
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
      rockMesh.computeBoundingSphere();
    }

    // 幽蓝长明灯柱与灯焰（长阶两侧冷幽蓝，环岛偏青金）
    const postMesh = postRef.current;
    const lampMesh = lampRef.current;
    if (postMesh && lampMesh) {
      allLampCoords.forEach(([x, y, z, isStairLamp], i) => {
        dummy.position.set(x, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, isStairLamp ? 1.0 : 1.25, 1);
        dummy.updateMatrix();
        postMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + (isStairLamp ? 1.18 : 1.45), z);
        dummy.rotation.set(0, i * 0.55, 0);
        dummy.scale.set(0.85, 1.38, 0.85);
        dummy.updateMatrix();
        lampMesh.setMatrixAt(i, dummy.matrix);

        if (isStairLamp) {
          // 幽蓝长明灯：HDR 冷冽青蓝焰心
          scratchColor.setRGB(0.28, 1.55, 2.45);
        } else {
          // 殿侧幽青仙火
          scratchColor.setRGB(0.45, 1.38, 2.05);
        }
        lampMesh.setColorAt(i, scratchColor);
      });
      postMesh.instanceMatrix.needsUpdate = true;
      lampMesh.instanceMatrix.needsUpdate = true;
      if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true;
      postMesh.computeBoundingSphere();
      lampMesh.computeBoundingSphere();
    }
  }, [rocks, allLampCoords, dummy, scratchColor]);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        for (const geo of [
          topGeo,
          cliffGeo,
          stairsGeo,
          goldRingGeo,
          plazaGeo,
          pathsGeo,
          streamGeo,
          waterfallGeo,
          rocksGeo,
          lanternPostGeo,
          lanternLampGeo,
        ]) {
          geo.dispose();
        }
        for (const mat of [
          topMat,
          cliffMat,
          jadeStoneMat,
          goldMat,
          pathMat,
          streamMat,
          waterfallMat,
          rocksMat,
          postMat,
          lampMat,
        ]) {
          mat.dispose();
        }
      }, 0);
    };
  }, [
    topGeo,
    cliffGeo,
    stairsGeo,
    goldRingGeo,
    plazaGeo,
    pathsGeo,
    streamGeo,
    waterfallGeo,
    rocksGeo,
    lanternPostGeo,
    lanternLampGeo,
    topMat,
    cliffMat,
    jadeStoneMat,
    goldMat,
    pathMat,
    streamMat,
    waterfallMat,
    rocksMat,
    postMat,
    lampMat,
  ]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const streamTime = streamMat.uniforms.uTime;
    if (streamTime) streamTime.value = t;
    const fallTime = waterfallMat.uniforms.uTime;
    if (fallTime) fallTime.value = t;

    const rockMesh = rocksRef.current;
    if (rockMesh) {
      for (let i = 0; i < rocks.length; i += 1) {
        const rock = rocks[i]!;
        dummy.position.set(rock.x, rock.y + Math.sin(t * rock.bobSpeed + rock.phase) * rock.bobAmp, rock.z);
        dummy.rotation.set(
          rock.rotX + Math.sin(t * 0.28 + rock.phase) * 0.08,
          rock.rotY + t * rock.spin,
          rock.rotZ + Math.cos(t * 0.21 + rock.phase) * 0.06,
        );
        dummy.scale.set(rock.scaleX * 1.15, rock.scaleY * 1.5, rock.scaleZ * 1.15);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group name="floating-island">
      {/* 仙山台地与陡峭青岩绝壁 */}
      <mesh name="island-top" geometry={topGeo} material={topMat} receiveShadow dispose={null} />
      <mesh name="island-cliff" geometry={cliffGeo} material={cliffMat} receiveShadow dispose={null} />
      <mesh name="island-gold-ring" geometry={goldRingGeo} material={goldMat} dispose={null} />

      {/* 殿前蜿蜒入云的汉白玉长阶与白玉雕栏 */}
      <mesh name="grand-jade-stairs" geometry={stairsGeo} material={jadeStoneMat} castShadow receiveShadow dispose={null} />

      {/* 中央汉白玉玉坪广场 */}
      <mesh
        name="island-plaza"
        position={[PLAZA_CENTER[0], GROUND_Y + 0.025, PLAZA_CENTER[1]]}
        rotation={[-Math.PI / 2, 0, 0]}
        geometry={plazaGeo}
        material={jadeStoneMat}
        receiveShadow
        dispose={null}
      />
      <mesh name="island-paths" geometry={pathsGeo} material={pathMat} receiveShadow dispose={null} />

      {/* 灵泉溪流与自殿基倾泻的百丈白练飞瀑 */}
      <mesh name="spirit-stream" geometry={streamGeo} material={streamMat} renderOrder={2} frustumCulled={false} dispose={null} />
      <mesh name="spirit-waterfall" geometry={waterfallGeo} material={waterfallMat} renderOrder={3} dispose={null} />

      {/* 外围小浮石群（高细分柔和山石，消除硬棱十二面体） */}
      <instancedMesh
        ref={rocksRef}
        name="floating-rocks"
        args={[rocksGeo, rocksMat, ROCK_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
        dispose={null}
      />

      {/* 仙境实景园林：InstancedMesh 仙梅/翠竹 + 合批地标 */}
      <FairylandGardenLayer />

      {/* 青铜灯柱与幽蓝长明灯焰（InstancedMesh） */}
      <instancedMesh
        ref={postRef}
        name="lantern-posts"
        args={[lanternPostGeo, postMat, allLampCoords.length]}
        castShadow
        dispose={null}
      />
      <instancedMesh
        ref={lampRef}
        name="lantern-lamps"
        args={[lanternLampGeo, lampMat, allLampCoords.length]}
        frustumCulled={false}
        dispose={null}
      />
    </group>
  );
}

interface GardenPlacement {
  path: string;
  pos: readonly [number, number, number];
  rotY: number;
  targetSize: number;
  fitAxis?: 'height' | 'footprint' | 'max';
}

const PLUM_PLACEMENTS: readonly GardenPlacement[] = [
  { path: 'models/capital/plum_blossom.glb', pos: [-4.1, GROUND_Y, -5.2], rotY: 0.4, targetSize: 3.4, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [4.2, GROUND_Y, -5.1], rotY: -0.9, targetSize: 3.5, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [-8.6, GROUND_Y, 1.4], rotY: 1.5, targetSize: 3.0, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [-3.4, GROUND_Y, 6.8], rotY: 2.2, targetSize: 2.9, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [3.2, GROUND_Y, 7.2], rotY: -1.6, targetSize: 3.1, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [8.8, GROUND_Y, 4.4], rotY: 0.8, targetSize: 2.8, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [-7.8, GROUND_Y, -6.2], rotY: 2.8, targetSize: 3.2, fitAxis: 'height' },
  { path: 'models/capital/plum_blossom.glb', pos: [7.6, GROUND_Y, -6.0], rotY: -2.4, targetSize: 3.2, fitAxis: 'height' },
];

const BAMBOO_PLACEMENTS: readonly GardenPlacement[] = [
  { path: 'models/capital/bamboo_clump.glb', pos: [-3.8, GROUND_Y, 1.4], rotY: 0.3, targetSize: 2.8, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [-7.4, GROUND_Y, 5.2], rotY: 1.2, targetSize: 3.1, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [-9.0, GROUND_Y, -0.4], rotY: 2.1, targetSize: 2.9, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [4.0, GROUND_Y, 1.8], rotY: -0.6, targetSize: 2.7, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [9.2, GROUND_Y, -0.6], rotY: -1.9, targetSize: 3.0, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [2.8, GROUND_Y, -7.8], rotY: 0.7, targetSize: 3.2, fitAxis: 'height' },
  { path: 'models/capital/bamboo_clump.glb', pos: [-2.8, GROUND_Y, -7.8], rotY: -0.7, targetSize: 3.2, fitAxis: 'height' },
];

const LANDMARK_PLACEMENTS: readonly GardenPlacement[] = [
  { path: 'models/capital/guardian_lions.glb', pos: [0, GROUND_Y, -0.4], rotY: 0, targetSize: 2.1, fitAxis: 'footprint' },
  { path: 'models/capital/bronze_cauldron.glb', pos: [0, GROUND_Y + 0.03, 0.35], rotY: 0, targetSize: 1.05, fitAxis: 'height' },
  { path: 'models/capital/arched_bridge.glb', pos: [-4.75, GROUND_Y - 0.06, 1.85], rotY: 0.52, targetSize: 2.5, fitAxis: 'footprint' },
];

function applyPlacementMatrices(
  mesh: InstancedMesh,
  placements: readonly GardenPlacement[],
): void {
  const dummy = new Object3D();
  for (let i = 0; i < placements.length; i += 1) {
    const spec = placements[i]!;
    dummy.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    dummy.rotation.set(0, spec.rotY, 0);
    dummy.scale.setScalar(spec.targetSize);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
}

function FairylandGardenLayer() {
  const pbrMaterial = useMemo(() => getSharedCapitalPbrMaterial(), []);
  const plumRef = useRef<InstancedMesh | null>(null);
  const bambooRef = useRef<InstancedMesh | null>(null);

  const [gardenGeos, setGardenGeos] = useState<{
    plum: BufferGeometry | null;
    bamboo: BufferGeometry | null;
    landmarks: BufferGeometry | null;
  }>({ plum: null, bamboo: null, landmarks: null });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      loadRawCapitalGltf('models/capital/plum_blossom.glb'),
      loadRawCapitalGltf('models/capital/bamboo_clump.glb'),
      ...LANDMARK_PLACEMENTS.map((spec) => loadRawCapitalGltf(spec.path)),
    ]).then(([plumGltf, bambooGltf, ...landmarkGltfs]) => {
      if (cancelled) return;
      const plum = plumGltf
        ? buildPackedPbrGeometryFromScene(plumGltf.scene, {
            targetSize: 1,
            fitAxis: 'height',
            groundY: true,
          })
        : null;
      const bamboo = bambooGltf
        ? buildPackedPbrGeometryFromScene(bambooGltf.scene, {
            targetSize: 1,
            fitAxis: 'height',
            groundY: true,
          })
        : null;

      const landmarkParts: BufferGeometry[] = [];
      const quat = new Quaternion();
      const euler = new Euler();
      const pos = new Vector3();
      const one = new Vector3(1, 1, 1);
      LANDMARK_PLACEMENTS.forEach((spec, idx) => {
        const gltf = landmarkGltfs[idx];
        if (!gltf) return;
        pos.set(spec.pos[0], spec.pos[1], spec.pos[2]);
        euler.set(0, spec.rotY, 0);
        quat.setFromEuler(euler);
        const worldMatrix = new Matrix4().compose(pos, quat, one);
        const geo = buildPackedPbrGeometryFromScene(gltf.scene, {
          targetSize: spec.targetSize,
          fitAxis: spec.fitAxis ?? 'footprint',
          groundY: true,
          worldMatrix,
        });
        if (geo) landmarkParts.push(geo);
      });

      const landmarks =
        landmarkParts.length > 0 ? mergeNormalizedGeometries(landmarkParts) : null;
      setGardenGeos({ plum, bamboo, landmarks });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useLayoutEffect(() => {
    if (plumRef.current && gardenGeos.plum) {
      applyPlacementMatrices(plumRef.current, PLUM_PLACEMENTS);
    }
    if (bambooRef.current && gardenGeos.bamboo) {
      applyPlacementMatrices(bambooRef.current, BAMBOO_PLACEMENTS);
    }
  }, [gardenGeos]);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        gardenGeos.plum?.dispose();
        gardenGeos.bamboo?.dispose();
        gardenGeos.landmarks?.dispose();
      }, 0);
    };
  }, [gardenGeos]);

  return (
    <group name="fairyland-garden-glbs">
      {gardenGeos.plum ? (
        <instancedMesh
          ref={plumRef}
          name="plum-blossoms"
          args={[gardenGeos.plum, pbrMaterial, PLUM_PLACEMENTS.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
          dispose={null}
        />
      ) : null}
      {gardenGeos.bamboo ? (
        <instancedMesh
          ref={bambooRef}
          name="bamboo-clumps"
          args={[gardenGeos.bamboo, pbrMaterial, BAMBOO_PLACEMENTS.length]}
          castShadow
          receiveShadow
          frustumCulled={false}
          dispose={null}
        />
      ) : null}
      {gardenGeos.landmarks ? (
        <mesh
          name="fairyland-landmarks"
          geometry={gardenGeos.landmarks}
          material={pbrMaterial}
          castShadow
          receiveShadow
          dispose={null}
        />
      ) : null}
    </group>
  );
}
