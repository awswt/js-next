import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type Group,
  type InstancedMesh,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createSeededRng } from '@js/shared';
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
  buildTreeSpecs,
  islandRadius,
} from './layout';
import {
  STREAM_FRAGMENT,
  STREAM_VERTEX,
  WATERFALL_FRAGMENT,
  WATERFALL_VERTEX,
} from './shaders';

const ROCK_COUNT = 16;
const ROCK_SEED = 20261216;
const TREE_SEED = 771206;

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
/*                              地形几何构建器                                  */
/* -------------------------------------------------------------------------- */

/** 顶部草地圆盘：径向环 + 低频色斑顶点色，岛缘做 0.42 的圆角下压。 */
function buildIslandTopGeometry(): BufferGeometry {
  const rings = 16;
  const segments = ISLAND_SEGMENTS;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const grassDeep = new Color('#235e52');
  const grassMid = new Color('#3d8a6c');
  const grassLight = new Color('#7fbf8f');
  const grassWarm = new Color('#b7b478');
  const tmp = new Color();

  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    for (let j = 0; j < segments; j += 1) {
      const theta = (j / segments) * Math.PI * 2;
      const rim = islandRadius(theta);
      const r = rim * t;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const lip = smoothstep(0.88, 1.0, t);
      const y = GROUND_Y - 0.42 * Math.pow(lip, 1.35);
      positions.push(x, y, z);

      const patch = 0.5 + 0.5 * Math.sin(x * 0.62 + 1.3) * Math.cos(z * 0.55 - 0.4);
      const grain = 0.5 + 0.5 * Math.sin(x * 2.7 + z * 1.9 + Math.sin(z * 3.1) * 1.4);
      tmp.copy(grassDeep).lerp(grassMid, clamp01(0.22 + patch * 0.55 + grain * 0.2));
      tmp.lerp(grassLight, clamp01((patch - 0.55) * 1.6 + grain * 0.15) * 0.62);
      tmp.lerp(grassWarm, lip * 0.52 * (0.6 + 0.4 * patch));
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

  return finishGeometry(positions, colors, indices);
}

function finishGeometry(positions: number[], colors: number[], indices: number[]): BufferGeometry {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/** 岛底倒锥岩体：上宽下尖的分层岩壁，顶点色随深度变暗，flatShading 出岩面。 */
function buildCliffGeometry(): BufferGeometry {
  const segments = ISLAND_SEGMENTS;
  const layers = [
    { y: GROUND_Y - 0.42, scale: 1.0, color: '#3a6a58' },
    { y: -0.35, scale: 1.035, color: '#33525a' },
    { y: -1.2, scale: 0.975, color: '#3b4d5b' },
    { y: -2.15, scale: 0.85, color: '#324351' },
    { y: -3.2, scale: 0.67, color: '#293946' },
    { y: -4.35, scale: 0.47, color: '#21303c' },
    { y: -5.5, scale: 0.29, color: '#1a2732' },
    { y: -6.5, scale: 0.13, color: '#141f29' },
  ] as const;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const tmp = new Color();

  for (let li = 0; li < layers.length; li += 1) {
    const layer = layers[li];
    if (!layer) continue;
    const baseColor = new Color(layer.color);
    for (let j = 0; j < segments; j += 1) {
      const theta = (j / segments) * Math.PI * 2;
      const rim = islandRadius(theta);
      const isTop = li === 0;
      const rockNoise = isTop
        ? 1
        : 1 +
          0.055 * Math.sin(3 * theta + layer.y * 1.3 + 0.7) +
          0.035 * Math.sin(7 * theta - layer.y * 1.9 + 1.1) +
          0.02 * Math.sin(13 * theta + layer.y * 2.7);
      const radius = rim * layer.scale * rockNoise;
      const y = isTop ? layer.y : layer.y + 0.12 * Math.sin(4 * theta + li * 1.7);
      positions.push(Math.cos(theta) * radius, y, Math.sin(theta) * radius);

      const shade = 0.8 + 0.36 * (0.5 + 0.5 * Math.sin(5 * theta + layer.y * 2.1 + 0.9));
      tmp.copy(baseColor).multiplyScalar(shade);
      if (isTop) tmp.lerp(new Color('#4d8f6a'), 0.35 + 0.25 * Math.sin(3 * theta + 0.6));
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
  // 底部尖锥
  const tipIndex = positions.length / 3;
  positions.push(0.35, -7.4, -0.25);
  colors.push(0.05, 0.085, 0.12);
  const lastRow = (rows - 1) * segments;
  for (let j = 0; j < segments; j += 1) {
    const a = lastRow + j;
    const b = lastRow + ((j + 1) % segments);
    indices.push(a, b, tipIndex);
  }

  return finishGeometry(positions, colors, indices);
}

/** 环岛金边：沿岛缘轮廓的闭合金绳。 */
function buildGoldRingGeometry(): BufferGeometry {
  const points: Vector3[] = [];
  const count = 72;
  for (let i = 0; i < count; i += 1) {
    const theta = (i / count) * Math.PI * 2;
    const r = islandRadius(theta) * 1.05;
    points.push(new Vector3(Math.cos(theta) * r, GROUND_Y - 0.52, Math.sin(theta) * r));
  }
  const curve = new CatmullRomCurve3(points, true, 'catmullrom', 0.5);
  return new TubeGeometry(curve, 160, 0.06, 6, true);
}

/** 石径条带：从广场中心指向各建筑，略收腰的梯形带。 */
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
    const w = halfWidth * (0.9 + 0.1 * Math.sin(t * Math.PI));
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
    pieces.push(buildPathRibbon(PLAZA_CENTER, target, 0.42, GROUND_Y + 0.018, 5));
  }
  const merged = mergeGeometries(pieces, false);
  for (const piece of pieces) piece.dispose();
  if (merged) {
    merged.computeBoundingSphere();
    return merged;
  }
  return new BufferGeometry();
}

/** 灵泉溪流带：沿 CatmullRom 中心线展开的带状网格，uv.x 沿流向，uv.y 横跨水面。 */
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
    const y = GROUND_Y + 0.036;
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

/** 岛缘瀑布水帘：从瀑布口向外下方抛出的弧面，底部加宽并雾化。 */
function buildWaterfallGeometry(): BufferGeometry {
  const rows = 20;
  const cols = 6;
  const y0 = GROUND_Y + 0.03;
  const height = y0 - WATERFALL_BOTTOM_Y;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const [ox, oz] = WATERFALL_OUTWARD;
  const [tx, tz] = WATERFALL_TANGENT;
  for (let i = 0; i <= rows; i += 1) {
    const v = i / rows;
    // 先快速外抛避开岩壁外凸，再随下落略微外扩
    const out = 0.02 + 0.5 * smoothstep(0, 0.14, v) + 0.72 * Math.pow(v, 1.5);
    const width = 1.02 + 1.0 * Math.pow(v, 1.25);
    const y = y0 - v * height;
    const cx = WATERFALL_MOUTH[0] + ox * out;
    const cz = WATERFALL_MOUTH[1] + oz * out;
    for (let j = 0; j <= cols; j += 1) {
      const across = j / cols - 0.5;
      const bulge = Math.cos(across * Math.PI) * 0.12 * (0.3 + v);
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

/**
 * 整座浮空城（地形 + 建筑 + 事件节点）的共同父级：整体缓慢上下呼吸并带极轻微倾斜。
 * 仅修改 group.position / rotation，不触发任何 React 状态更新。
 */
export function FloatingWorld({ children }: { children: ReactNode }) {
  const groupRef = useRef<Group>(null);
  useFrame((state) => {
    const group = groupRef.current;
    if (!group) return;
    const t = state.clock.elapsedTime;
    group.position.y = Math.sin(t * 0.55) * 0.14;
    group.rotation.z = Math.sin(t * 0.37) * 0.006;
    group.rotation.x = Math.cos(t * 0.29) * 0.005;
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

const TREE_COUNT = 24;
const LANTERN_COUNT = LANTERN_POSITIONS.length;

export function FloatingIsland() {
  const rocksRef = useRef<InstancedMesh | null>(null);
  const trunkRef = useRef<InstancedMesh | null>(null);
  const canopyRef = useRef<InstancedMesh | null>(null);
  const postRef = useRef<InstancedMesh | null>(null);
  const lampRef = useRef<InstancedMesh | null>(null);

  const dummy = useMemo(() => new Object3D(), []);
  const scratchColor = useMemo(() => new Color(), []);

  const rocks = useMemo(() => buildRockSpecs(createSeededRng(ROCK_SEED), ROCK_COUNT), []);
  const trees = useMemo(() => buildTreeSpecs(createSeededRng(TREE_SEED), TREE_COUNT), []);

  const topGeo = useMemo(() => buildIslandTopGeometry(), []);
  const cliffGeo = useMemo(() => buildCliffGeometry(), []);
  const goldRingGeo = useMemo(() => buildGoldRingGeometry(), []);
  const pathsGeo = useMemo(() => buildPathsGeometry(), []);
  const streamGeo = useMemo(() => buildStreamGeometry(), []);
  const waterfallGeo = useMemo(() => buildWaterfallGeometry(), []);
  const trunkGeo = useMemo(() => {
    const geo = new CylinderGeometry(0.07, 0.12, 1, 6);
    geo.translate(0, 0.5, 0);
    return geo;
  }, []);
  const lanternPostGeo = useMemo(() => {
    const geo = new CylinderGeometry(0.04, 0.06, 1.55, 6);
    geo.translate(0, 0.775, 0);
    return geo;
  }, []);
  const lanternLampGeo = useMemo(() => new SphereGeometry(0.16, 8, 6), []);

  const topMat = useMemo(
    () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }),
    [],
  );
  const cliffMat = useMemo(
    () =>
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.04,
        flatShading: true,
      }),
    [],
  );
  const goldMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#e2b25f',
        roughness: 0.3,
        metalness: 0.88,
        emissive: new Color('#5a370c'),
        emissiveIntensity: 0.55,
      }),
    [],
  );
  const pathMat = useMemo(
    () => new MeshStandardMaterial({ color: '#b9ab92', roughness: 0.8, metalness: 0.03 }),
    [],
  );
  const plazaMat = useMemo(
    () => new MeshStandardMaterial({ color: '#a99b83', roughness: 0.76, metalness: 0.04 }),
    [],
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
          uDeep: { value: new Color('#145e6e') },
          uShallow: { value: new Color('#39b3b0') },
          uFoam: { value: new Color('#e8fff8') },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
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
          uDeep: { value: new Color('#1c7a8a') },
          uBright: { value: new Color('#7fe3dc') },
          uFoam: { value: new Color('#f2fffb') },
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        toneMapped: true,
      }),
    [],
  );
  const lampMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: new Color().setRGB(2.1, 1.25, 0.52),
        toneMapped: true,
        fog: false,
      }),
    [],
  );

  // 静态实例矩阵：浮石初始姿态、树干/树冠、灯笼柱/灯球
  useLayoutEffect(() => {
    const rockMesh = rocksRef.current;
    if (rockMesh) {
      rocks.forEach((rock, i) => {
        dummy.position.set(rock.x, rock.y, rock.z);
        dummy.rotation.set(rock.rotX, rock.rotY, rock.rotZ);
        dummy.scale.set(rock.scaleX, rock.scaleY, rock.scaleZ);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
        scratchColor.setHSL(0.5 - rock.tone * 0.07, 0.16 + rock.tone * 0.12, 0.25 + rock.tone * 0.13);
        rockMesh.setColorAt(i, scratchColor);
      });
      rockMesh.instanceMatrix.needsUpdate = true;
      if (rockMesh.instanceColor) rockMesh.instanceColor.needsUpdate = true;
      rockMesh.computeBoundingSphere();
    }

    const trunkMesh = trunkRef.current;
    const canopyMesh = canopyRef.current;
    if (trunkMesh && canopyMesh) {
      trees.forEach((tree, i) => {
        const trunkScale = tree.trunkRadius / 0.09;
        dummy.position.set(tree.x, GROUND_Y, tree.z);
        dummy.rotation.set(0, tree.rotY, 0);
        dummy.scale.set(trunkScale, tree.trunkHeight, trunkScale);
        dummy.updateMatrix();
        trunkMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tree.x, GROUND_Y + tree.trunkHeight + tree.canopyRadius * 0.7, tree.z);
        dummy.rotation.set(0, tree.rotY, 0);
        dummy.scale.set(tree.canopyRadius, tree.canopyRadius * 1.22, tree.canopyRadius);
        dummy.updateMatrix();
        canopyMesh.setMatrixAt(i, dummy.matrix);

        if (tree.tone > 0.9) {
          scratchColor.set('#c99a4e');
        } else {
          scratchColor.setHSL(0.36 + tree.tone * 0.08, 0.36 + tree.tone * 0.16, 0.25 + tree.tone * 0.13);
        }
        canopyMesh.setColorAt(i, scratchColor);
      });
      trunkMesh.instanceMatrix.needsUpdate = true;
      canopyMesh.instanceMatrix.needsUpdate = true;
      if (canopyMesh.instanceColor) canopyMesh.instanceColor.needsUpdate = true;
      trunkMesh.computeBoundingSphere();
      canopyMesh.computeBoundingSphere();
    }

    const postMesh = postRef.current;
    const lampMesh = lampRef.current;
    if (postMesh && lampMesh) {
      LANTERN_POSITIONS.forEach(([x, z], i) => {
        dummy.position.set(x, GROUND_Y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postMesh.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, GROUND_Y + 1.68, z);
        dummy.rotation.set(0, i * 0.7, 0);
        dummy.scale.set(0.95, 1.3, 0.95);
        dummy.updateMatrix();
        lampMesh.setMatrixAt(i, dummy.matrix);
      });
      postMesh.instanceMatrix.needsUpdate = true;
      lampMesh.instanceMatrix.needsUpdate = true;
      postMesh.computeBoundingSphere();
      lampMesh.computeBoundingSphere();
    }
  }, [rocks, trees, dummy, scratchColor]);

  // 卸载时只释放本组件自建的材质/几何体（延迟到宏任务，避开 StrictMode 的假卸载）
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        for (const geo of [topGeo, cliffGeo, goldRingGeo, pathsGeo, streamGeo, waterfallGeo, trunkGeo, lanternPostGeo, lanternLampGeo]) {
          geo.dispose();
        }
        for (const mat of [topMat, cliffMat, goldMat, pathMat, plazaMat, streamMat, waterfallMat, lampMat]) {
          mat.dispose();
        }
      }, 0);
    };
  }, [
    topGeo,
    cliffGeo,
    goldRingGeo,
    pathsGeo,
    streamGeo,
    waterfallGeo,
    trunkGeo,
    lanternPostGeo,
    lanternLampGeo,
    topMat,
    cliffMat,
    goldMat,
    pathMat,
    plazaMat,
    streamMat,
    waterfallMat,
    lampMat,
  ]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    // 水流动画：只写 uniform
    const streamTime = streamMat.uniforms.uTime;
    if (streamTime) streamTime.value = t;
    const fallTime = waterfallMat.uniforms.uTime;
    if (fallTime) fallTime.value = t;

    // 外围浮石：缓慢上下呼吸 + 轻微自转（直接改 instanceMatrix）
    const rockMesh = rocksRef.current;
    if (rockMesh) {
      for (let i = 0; i < rocks.length; i += 1) {
        const rock = rocks[i];
        if (!rock) continue;
        dummy.position.set(rock.x, rock.y + Math.sin(t * rock.bobSpeed + rock.phase) * rock.bobAmp, rock.z);
        dummy.rotation.set(
          rock.rotX + Math.sin(t * 0.31 + rock.phase) * 0.09,
          rock.rotY + t * rock.spin,
          rock.rotZ + Math.cos(t * 0.23 + rock.phase) * 0.07,
        );
        dummy.scale.set(rock.scaleX, rock.scaleY, rock.scaleZ);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(i, dummy.matrix);
      }
      rockMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group name="floating-island">
      {/* 顶部草地 */}
      <mesh name="island-top" geometry={topGeo} material={topMat} receiveShadow dispose={null} />
      {/* 岛底倒锥岩体 */}
      <mesh name="island-cliff" geometry={cliffGeo} material={cliffMat} castShadow receiveShadow dispose={null} />
      {/* 金边环 */}
      <mesh name="island-gold-ring" geometry={goldRingGeo} material={goldMat} dispose={null} />
      {/* 中央广场 */}
      <mesh
        name="island-plaza"
        position={[PLAZA_CENTER[0], GROUND_Y + 0.022, PLAZA_CENTER[1]]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={plazaMat}
        receiveShadow
        dispose={null}
      >
        <ringGeometry args={[PLAZA_INNER_RADIUS, PLAZA_OUTER_RADIUS, 56]} />
      </mesh>
      {/* 石径 */}
      <mesh name="island-paths" geometry={pathsGeo} material={pathMat} receiveShadow dispose={null} />
      {/* 灵泉溪流 */}
      <mesh
        name="spirit-stream"
        geometry={streamGeo}
        material={streamMat}
        renderOrder={2}
        frustumCulled={false}
        dispose={null}
      />
      {/* 岛缘瀑布 */}
      <mesh
        name="spirit-waterfall"
        geometry={waterfallGeo}
        material={waterfallMat}
        renderOrder={3}
        dispose={null}
      />

      {/* 外围浮石（InstancedMesh × 16） */}
      <instancedMesh
        ref={rocksRef}
        name="floating-rocks"
        args={[undefined, undefined, ROCK_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.95} metalness={0.05} flatShading />
      </instancedMesh>

      {/* 树干（InstancedMesh × 24） */}
      <instancedMesh
        ref={trunkRef}
        name="tree-trunks"
        args={[undefined, undefined, TREE_COUNT]}
        geometry={trunkGeo}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#4b3528" roughness={0.9} metalness={0.02} />
      </instancedMesh>
      {/* 树冠（InstancedMesh × 24） */}
      <instancedMesh
        ref={canopyRef}
        name="tree-canopies"
        args={[undefined, undefined, TREE_COUNT]}
        castShadow
        receiveShadow
        frustumCulled={false}
      >
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.82} metalness={0.02} flatShading />
      </instancedMesh>

      {/* 灯笼柱（InstancedMesh × 12） */}
      <instancedMesh
        ref={postRef}
        name="lantern-posts"
        args={[undefined, undefined, LANTERN_COUNT]}
        geometry={lanternPostGeo}
        castShadow
      >
        <meshStandardMaterial color="#3d2a20" roughness={0.78} metalness={0.12} />
      </instancedMesh>
      {/* 灯笼灯球（InstancedMesh × 12，HDR 暖光供 Bloom 拾取） */}
      <instancedMesh
        ref={lampRef}
        name="lantern-lamps"
        args={[undefined, undefined, LANTERN_COUNT]}
        geometry={lanternLampGeo}
        material={lampMat}
        frustumCulled={false}
      />
    </group>
  );
}
