import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  type Group,
  type InstancedMesh,
} from 'three';
import { createSeededRng } from '@js/shared';
import { getProceduralTextureSet } from '../../assets/procedural-textures';
import { BUILDING_LAYOUT, GROUND_Y } from './layout';

/* -------------------------------------------------------------------------- */
/*                    1. 晨雾金色体积光柱 (God Rays Shader)                    */
/* -------------------------------------------------------------------------- */

const GOD_RAY_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPosition.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const GOD_RAY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSeed;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;

void main() {
  vec3 n = normalize(vNormalView + vec3(1e-5));
  vec3 v = normalize(vViewPos + vec3(1e-5));
  // 边缘柔化：视线与圆锥面切线方向处完全淡出，彻底消除硬几何边
  float edgeFade = pow(max(0.0001, abs(dot(n, v))), 1.75);
  // 顶部与底部柔和渐隐
  float verticalFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
  // 光束内部缓慢流动的晨雾丝带感
  float streak1 = 0.72 + 0.28 * sin(vUv.x * 18.84 + uTime * 0.35 + uSeed);
  float streak2 = 0.8 + 0.2 * sin(vUv.x * 31.4 - uTime * 0.22 + vUv.y * 5.0 + uSeed * 2.1);
  float shimmer = 0.85 + 0.15 * sin(uTime * 0.6 + uSeed * 4.0);

  float alpha = edgeFade * verticalFade * streak1 * streak2 * shimmer * uOpacity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor * (1.1 + 0.4 * vUv.y), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* -------------------------------------------------------------------------- */
/*                  2. 环抱浮空仙峰巨石 + 垂坠玄铁巨锁链                       */
/* -------------------------------------------------------------------------- */

interface FloatingPeakSpec {
  pos: readonly [number, number, number];
  radius: number;
  height: number;
  anchorIsland: readonly [number, number, number];
  anchorPeak: readonly [number, number, number];
  sag: number;
}

/** 6 座环抱主仙宫的险峻浮空仙峰（错落拉远形成山水画远近纵深，绝不堵在主殿正背后） */
const FLOATING_PEAKS: readonly FloatingPeakSpec[] = [
  { pos: [-17.8, 1.5, -9.2], radius: 2.6, height: 15.0, anchorIsland: [-9.8, 0.3, -3.2], anchorPeak: [-14.8, 1.4, -7.4], sag: 2.2 },
  { pos: [18.2, 2.2, -9.6], radius: 2.8, height: 16.5, anchorIsland: [9.8, 0.3, -3.2], anchorPeak: [15.1, 1.8, -7.8], sag: 2.3 },
  { pos: [-15.2, -1.2, 4.6], radius: 2.1, height: 11.2, anchorIsland: [-9.6, 0.1, 3.0], anchorPeak: [-12.9, -0.1, 4.1], sag: 1.6 },
  { pos: [15.6, -0.8, 4.8], radius: 2.2, height: 11.8, anchorIsland: [9.6, 0.1, 3.1], anchorPeak: [13.2, 0.2, 4.2], sag: 1.7 },
  { pos: [-14.5, 4.8, -24.5], radius: 3.4, height: 22.0, anchorIsland: [-6.8, 0.2, -9.4], anchorPeak: [-11.8, 2.8, -19.8], sag: 3.0 },
  { pos: [15.2, 5.4, -25.2], radius: 3.6, height: 23.5, anchorIsland: [6.8, 0.2, -9.4], anchorPeak: [12.4, 3.2, -20.5], sag: 3.1 },
];

/** 构建奇崛尖削的仙侠剑峰巨石（尖耸峰巅 + 多棱峭壁 + 悬崖垂尾，摆脱圆胖石块感） */
function buildPeakGeometry(radius: number, height: number, seed: number): BufferGeometry {
  const rng = createSeededRng(seed);
  const radial = 12;
  const rows = 11;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profile = [
    { yFrac: 0.52, scale: 0.04, col: '#3a5746' },
    { yFrac: 0.44, scale: 0.34, col: '#2f4e3e' },
    { yFrac: 0.35, scale: 0.66, col: '#3d4c52' },
    { yFrac: 0.24, scale: 0.92, col: '#4a5360' },
    { yFrac: 0.12, scale: 1.0, col: '#3c4553' },
    { yFrac: -0.02, scale: 0.88, col: '#303948' },
    { yFrac: -0.16, scale: 0.72, col: '#263040' },
    { yFrac: -0.32, scale: 0.52, col: '#1e2736' },
    { yFrac: -0.46, scale: 0.32, col: '#161f2d' },
    { yFrac: -0.6, scale: 0.14, col: '#111824' },
    { yFrac: -0.74, scale: 0.02, col: '#0d131d' },
  ];

  const tmp = new Color();
  const phaseA = rng.range(0, 6.28);
  const phaseB = rng.range(0, 6.28);

  for (let ri = 0; ri < rows; ri += 1) {
    const p = profile[ri]!;
    const baseCol = new Color(p.col);
    for (let j = 0; j < radial; j += 1) {
      const theta = (j / radial) * Math.PI * 2;
      const crag =
        1 +
        0.28 * Math.sin(3 * theta + phaseA + ri * 0.45) +
        0.18 * Math.cos(5 * theta + phaseB - ri * 0.7) +
        0.1 * Math.sin(7 * theta + ri);
      const r = radius * p.scale * crag;
      const y = p.yFrac * height + 0.32 * Math.sin(2 * theta + phaseA) * (1 - Math.abs(p.yFrac));
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(j / radial, ri / (rows - 1));
      tmp.copy(baseCol).multiplyScalar(0.8 + 0.38 * (0.5 + 0.5 * Math.sin(4 * theta + ri * 1.1)));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }

  for (let ri = 0; ri < rows - 1; ri += 1) {
    for (let j = 0; j < radial; j += 1) {
      const a = ri * radial + j;
      const b = ri * radial + ((j + 1) % radial);
      const c = (ri + 1) * radial + j;
      const d = (ri + 1) * radial + ((j + 1) % radial);
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/* -------------------------------------------------------------------------- */
/*                     3. 振翅仙鹤群 & 绕柱发光灵蝶                            */
/* -------------------------------------------------------------------------- */

interface CraneSpec {
  orbitRx: number;
  orbitRz: number;
  baseY: number;
  speed: number;
  phase: number;
  scale: number;
  flapSpeed: number;
  direction: 1 | -1;
}

const CRANE_SPECS: readonly CraneSpec[] = [
  { orbitRx: 13.5, orbitRz: 10.5, baseY: 9.8, speed: 0.24, phase: 0.2, scale: 1.05, flapSpeed: 5.2, direction: 1 },
  { orbitRx: 14.2, orbitRz: 11.2, baseY: 10.3, speed: 0.24, phase: 0.42, scale: 0.92, flapSpeed: 5.5, direction: 1 },
  { orbitRx: 12.8, orbitRz: 9.9, baseY: 9.4, speed: 0.24, phase: 0.65, scale: 0.88, flapSpeed: 5.0, direction: 1 },
  { orbitRx: 17.5, orbitRz: 13.8, baseY: 12.4, speed: 0.19, phase: 2.1, scale: 1.15, flapSpeed: 4.8, direction: -1 },
  { orbitRx: 18.2, orbitRz: 14.4, baseY: 12.9, speed: 0.19, phase: 2.34, scale: 0.96, flapSpeed: 5.1, direction: -1 },
  { orbitRx: 16.5, orbitRz: 13.1, baseY: 11.8, speed: 0.19, phase: 2.58, scale: 0.9, flapSpeed: 4.9, direction: -1 },
  { orbitRx: 10.8, orbitRz: 8.6, baseY: 8.4, speed: 0.28, phase: 4.0, scale: 0.85, flapSpeed: 5.8, direction: 1 },
  { orbitRx: 11.5, orbitRz: 9.2, baseY: 8.8, speed: 0.28, phase: 4.25, scale: 0.82, flapSpeed: 5.6, direction: 1 },
  { orbitRx: 21.0, orbitRz: 16.0, baseY: 14.2, speed: 0.15, phase: 5.1, scale: 1.25, flapSpeed: 4.5, direction: -1 },
  { orbitRx: 21.8, orbitRz: 16.6, baseY: 14.8, speed: 0.15, phase: 5.32, scale: 1.08, flapSpeed: 4.7, direction: -1 },
];

interface ButterflySpec {
  centerX: number;
  centerZ: number;
  orbitR: number;
  baseY: number;
  speed: number;
  phase: number;
  flapSpeed: number;
  scale: number;
  isBlue: boolean;
}

const BUTTERFLY_COUNT = 34;

function buildButterflies(): ButterflySpec[] {
  const rng = createSeededRng(20261218);
  const [mhX, mhZ] = BUILDING_LAYOUT.MAIN_HALL;
  const list: ButterflySpec[] = [];
  for (let i = 0; i < BUTTERFLY_COUNT; i += 1) {
    // 22 只绕主殿九根白玉柱与飞檐飞舞，12 只绕殿前白玉长阶与幽蓝长明灯起舞
    const nearHall = i < 22;
    list.push({
      centerX: nearHall ? mhX + rng.range(-2.2, 2.2) : rng.range(-2.4, 2.4),
      centerZ: nearHall ? mhZ + rng.range(-1.4, 2.0) : rng.range(1.0, 9.5),
      orbitR: nearHall ? rng.range(0.55, 2.2) : rng.range(0.45, 1.5),
      baseY: nearHall ? GROUND_Y + rng.range(1.6, 5.4) : GROUND_Y + rng.range(0.4, 2.4),
      speed: rng.range(0.65, 1.45) * (i % 2 === 0 ? 1 : -1),
      phase: rng.range(0, Math.PI * 2),
      flapSpeed: rng.range(11.0, 17.5),
      scale: rng.range(0.085, 0.145),
      isBlue: i % 2 === 0,
    });
  }
  return list;
}

/* -------------------------------------------------------------------------- */
/*                       主组件：CelestialWonders                              */
/* -------------------------------------------------------------------------- */

const GOD_RAYS_CONFIG = [
  { pos: [-5.2, 11.5, -5.5] as const, rot: [0.18, 0.1, -0.42] as const, rTop: 1.6, rBot: 6.2, h: 28, opacity: 0.16, seed: 1.1 },
  { pos: [1.4, 12.8, -3.2] as const, rot: [0.16, 0.05, -0.44] as const, rTop: 2.1, rBot: 7.8, h: 31, opacity: 0.19, seed: 2.7 },
  { pos: [7.8, 10.6, -2.0] as const, rot: [0.2, -0.05, -0.4] as const, rTop: 1.5, rBot: 5.6, h: 26, opacity: 0.14, seed: 4.3 },
  { pos: [-1.2, 9.5, 4.2] as const, rot: [0.15, 0.08, -0.43] as const, rTop: 1.4, rBot: 5.4, h: 24, opacity: 0.12, seed: 6.1 },
] as const;

const CHAIN_LINKS_PER_PEAK = 28;
const TOTAL_CHAIN_LINKS = FLOATING_PEAKS.length * CHAIN_LINKS_PER_PEAK;

/**
 * 悬空仙宫史诗级动态奇观层：
 * - 6 座环抱主岛的险峻浮空仙峰巨石
 * - 6 条垂坠玄铁巨锁链（InstancedMesh 逐环扣接，仅 1 DrawCall）
 * - 4 道穿透晨雾斜射而下的电影级金色体积光柱（God Rays）
 * - 10 只振翅掠过云海与仙宫的丹顶仙鹤
 * - 34 只双翅高频扑扇的幽蓝/暖金灵蝶绕主殿玉柱与长阶飞舞
 */
export function CelestialWonders() {
  const textures = useMemo(() => getProceduralTextureSet(), []);
  const peakGeos = useMemo(
    () => FLOATING_PEAKS.map((p, idx) => buildPeakGeometry(p.radius, p.height, 4401 + idx * 97)),
    [],
  );
  const peakMat = useMemo(
    () =>
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.08,
        flatShading: true,
        bumpMap: textures?.cliffBump ?? null,
        bumpScale: 0.06,
      }),
    [textures],
  );

  // 加粗玄铁锁链单环与冷钢玄铁金属材质，令拉牵巨峰的铁链清晰壮观
  const chainGeo = useMemo(() => new TorusGeometry(0.28, 0.085, 7, 14), []);
  const chainMat = useMemo(
    () =>
      new MeshStandardMaterial({
        color: '#3f4959',
        roughness: 0.32,
        metalness: 0.88,
        envMapIntensity: 1.45,
      }),
    [],
  );
  const chainMeshRef = useRef<InstancedMesh | null>(null);

  // 金色体积光柱着色器材质
  const godRayMats = useMemo(
    () =>
      GOD_RAYS_CONFIG.map(
        (cfg) =>
          new ShaderMaterial({
            vertexShader: GOD_RAY_VERTEX,
            fragmentShader: GOD_RAY_FRAGMENT,
            uniforms: {
              uTime: { value: 0 },
              uColor: { value: new Color('#ffd994') },
              uOpacity: { value: cfg.opacity },
              uSeed: { value: cfg.seed },
            },
            transparent: true,
            depthWrite: false,
            blending: AdditiveBlending,
            side: DoubleSide,
            fog: false,
          }),
      ),
    [],
  );

  // 仙鹤群引用（每个鹤有身体 + 左右双翼实现真实优雅振翅）
  const craneRefs = useRef<(Group | null)[]>([]);
  const craneLeftWingRefs = useRef<(Group | null)[]>([]);
  const craneRightWingRefs = useRef<(Group | null)[]>([]);
  const craneWhiteMat = useMemo(
    () => new MeshStandardMaterial({ color: '#fbf8f2', roughness: 0.45, metalness: 0.05 }),
    [],
  );
  const craneTipMat = useMemo(
    () => new MeshStandardMaterial({ color: '#1e242e', roughness: 0.55, metalness: 0.08 }),
    [],
  );
  const craneCrownMat = useMemo(
    () => new MeshBasicMaterial({ color: '#e63b2e', toneMapped: true }),
    [],
  );

  // 发光灵蝶（双翼 InstancedMesh：左翼 + 右翼，仅 2 DrawCall 驱动 34 只动态扑翅灵蝶！）
  const butterflies = useMemo(() => buildButterflies(), []);
  const wingGeo = useMemo(() => {
    const g = new PlaneGeometry(1, 1.3);
    g.translate(0.5, 0, 0); // 以内侧叶柄为轴心扑翅
    return g;
  }, []);
  const wingMat = useMemo(
    () =>
      new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.88,
        blending: AdditiveBlending,
        side: DoubleSide,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      }),
    [],
  );
  const bflyLeftRef = useRef<InstancedMesh | null>(null);
  const bflyRightRef = useRef<InstancedMesh | null>(null);

  const dummy = useMemo(() => new Object3D(), []);
  const upVec = useMemo(() => new Vector3(0, 1, 0), []);
  const tmpColor = useMemo(() => new Color(), []);

  // 布局玄铁锁链（CatmullRom 抛物悬链线，相邻铁环旋转 90° 真实扣接）
  useLayoutEffect(() => {
    const chainMesh = chainMeshRef.current;
    if (chainMesh) {
      let instanceIdx = 0;
      const tangent = new Vector3();
      const quat = new Quaternion();
      const twistQuat = new Quaternion();
      const axisZ = new Vector3(0, 0, 1);

      for (const peak of FLOATING_PEAKS) {
        const start = new Vector3(...peak.anchorIsland);
        const end = new Vector3(...peak.anchorPeak);
        const mid = start.clone().lerp(end, 0.5);
        mid.y -= peak.sag;
        const curve = new CatmullRomCurve3([start, mid, end]);

        for (let i = 0; i < CHAIN_LINKS_PER_PEAK; i += 1) {
          const t = i / (CHAIN_LINKS_PER_PEAK - 1);
          const pos = curve.getPoint(t);
          curve.getTangent(t, tangent).normalize();
          dummy.position.copy(pos);
          quat.setFromUnitVectors(upVec, tangent);
          // 交错旋转 90° 呈现真实环环相扣的锁链质感
          twistQuat.setFromAxisAngle(axisZ, (i % 2) * (Math.PI * 0.5));
          dummy.quaternion.copy(quat).multiply(twistQuat);
          dummy.scale.set(1, 1.35, 1);
          dummy.updateMatrix();
          chainMesh.setMatrixAt(instanceIdx, dummy.matrix);
          instanceIdx += 1;
        }
      }
      chainMesh.instanceMatrix.needsUpdate = true;
      chainMesh.computeBoundingSphere();
    }

    // 灵蝶双翼颜色（幽蓝灵光与暖金星光交织）
    const leftMesh = bflyLeftRef.current;
    const rightMesh = bflyRightRef.current;
    if (leftMesh && rightMesh) {
      butterflies.forEach((b, i) => {
        if (b.isBlue) {
          tmpColor.setRGB(0.42, 1.55, 2.05);
        } else {
          tmpColor.setRGB(2.05, 1.48, 0.58);
        }
        leftMesh.setColorAt(i, tmpColor);
        rightMesh.setColorAt(i, tmpColor);
      });
      if (leftMesh.instanceColor) leftMesh.instanceColor.needsUpdate = true;
      if (rightMesh.instanceColor) rightMesh.instanceColor.needsUpdate = true;
    }
  }, [butterflies, dummy, upVec, tmpColor]);

  // 严格资源释放（StrictMode 延迟安全）
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        for (const g of peakGeos) g.dispose();
        peakMat.dispose();
        chainGeo.dispose();
        chainMat.dispose();
        for (const m of godRayMats) m.dispose();
        craneWhiteMat.dispose();
        craneTipMat.dispose();
        craneCrownMat.dispose();
        wingGeo.dispose();
        wingMat.dispose();
      }, 0);
    };
  }, [peakGeos, peakMat, chainGeo, chainMat, godRayMats, craneWhiteMat, craneTipMat, craneCrownMat, wingGeo, wingMat]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    // 更新金色体积光柱流动
    for (const mat of godRayMats) {
      const u = mat.uniforms.uTime;
      if (u) u.value = t;
    }

    // 更新 10 只仙鹤的优雅盘旋轨迹与双翼扇动
    for (let i = 0; i < CRANE_SPECS.length; i += 1) {
      const spec = CRANE_SPECS[i]!;
      const group = craneRefs.current[i];
      if (!group) continue;
      const angle = spec.phase + t * spec.speed * spec.direction;
      const x = Math.cos(angle) * spec.orbitRx;
      const z = Math.sin(angle) * spec.orbitRz - 2.0;
      const y = spec.baseY + Math.sin(t * 0.9 + spec.phase * 2.0) * 0.55;
      group.position.set(x, y, z);

      // 朝向飞行切线方向
      const dx = -Math.sin(angle) * spec.orbitRx * spec.direction;
      const dz = Math.cos(angle) * spec.orbitRz * spec.direction;
      group.rotation.y = Math.atan2(dx, dz);
      group.rotation.z = -spec.direction * 0.14;

      // 滑翔与振翅交替节律
      const flap = Math.sin(t * spec.flapSpeed + spec.phase * 3.0) * 0.52;
      const lw = craneLeftWingRefs.current[i];
      const rw = craneRightWingRefs.current[i];
      if (lw) lw.rotation.z = flap;
      if (rw) rw.rotation.z = -flap;
    }

    // 更新 34 只绕柱飞舞发光灵蝶（左翼 + 右翼同步高频扑扇）
    const leftMesh = bflyLeftRef.current;
    const rightMesh = bflyRightRef.current;
    if (leftMesh && rightMesh) {
      for (let i = 0; i < butterflies.length; i += 1) {
        const b = butterflies[i]!;
        const a = b.phase + t * b.speed;
        const bx = b.centerX + Math.cos(a) * b.orbitR;
        const bz = b.centerZ + Math.sin(a) * b.orbitR;
        const by = b.baseY + Math.sin(t * 1.9 + b.phase) * 0.36;
        const heading = Math.atan2(-Math.sin(a) * b.speed, Math.cos(a) * b.speed);
        const flap = 0.25 + Math.sin(t * b.flapSpeed + b.phase) * 0.85;

        // 左翼
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0.2, heading, flap);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        leftMesh.setMatrixAt(i, dummy.matrix);

        // 右翼（水平镜像反向扑动）
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(0.2, heading + Math.PI, flap);
        dummy.scale.setScalar(b.scale);
        dummy.updateMatrix();
        rightMesh.setMatrixAt(i, dummy.matrix);
      }
      leftMesh.instanceMatrix.needsUpdate = true;
      rightMesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group name="celestial-wonders">
      {/* 环抱主山体的 6 座浮空仙峰巨石 */}
      {FLOATING_PEAKS.map((peak, idx) => (
        <mesh
          key={`peak-${idx}`}
          name={`floating-peak-${idx}`}
          position={[peak.pos[0], peak.pos[1], peak.pos[2]]}
          geometry={peakGeos[idx]}
          material={peakMat}
          castShadow
          receiveShadow
          dispose={null}
        />
      ))}

      {/* 牵引主山体与 6 座浮空巨石的垂坠玄铁巨锁链（InstancedMesh） */}
      <instancedMesh
        ref={chainMeshRef}
        name="iron-chains"
        args={[chainGeo, chainMat, TOTAL_CHAIN_LINKS]}
        castShadow
        frustumCulled={false}
      />

      {/* 穿透晨雾斜射而下的 4 道电影级金色体积光柱 (God Rays) */}
      {GOD_RAYS_CONFIG.map((cfg, idx) => (
        <mesh
          key={`god-ray-${idx}`}
          name={`god-ray-${idx}`}
          position={[cfg.pos[0], cfg.pos[1], cfg.pos[2]]}
          rotation={[cfg.rot[0], cfg.rot[1], cfg.rot[2]]}
          material={godRayMats[idx]}
          renderOrder={7}
          frustumCulled={false}
          dispose={null}
        >
          <cylinderGeometry args={[cfg.rTop, cfg.rBot, cfg.h, 20, 1, true]} />
        </mesh>
      ))}

      {/* 成群振翅掠过仙宫与云海的丹顶仙鹤 */}
      {CRANE_SPECS.map((spec, idx) => (
        <group
          key={`crane-${idx}`}
          ref={(el) => {
            craneRefs.current[idx] = el;
          }}
          scale={spec.scale}
          name={`celestial-crane-${idx}`}
        >
          {/* 修长鹤身与长颈 */}
          <mesh material={craneWhiteMat} scale={[0.14, 0.11, 0.56]}>
            <octahedronGeometry args={[1, 0]} />
          </mesh>
          <mesh material={craneWhiteMat} position={[0, 0.04, 0.54]} rotation={[Math.PI * 0.44, 0, 0]}>
            <cylinderGeometry args={[0.025, 0.045, 0.42, 6]} />
          </mesh>
          {/* 丹顶红冠 */}
          <mesh material={craneCrownMat} position={[0, 0.09, 0.74]}>
            <sphereGeometry args={[0.042, 6, 5]} />
          </mesh>
          {/* 黑色修长尾羽 */}
          <mesh material={craneTipMat} position={[0, -0.02, -0.5]} scale={[0.14, 0.04, 0.3]}>
            <boxGeometry args={[1, 1, 1]} />
          </mesh>
          {/* 左翼 */}
          <group
            ref={(el) => {
              craneLeftWingRefs.current[idx] = el;
            }}
            position={[0.08, 0.02, 0.05]}
          >
            <mesh material={craneWhiteMat} position={[0.42, 0, -0.02]} scale={[0.84, 0.035, 0.34]}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
            <mesh material={craneTipMat} position={[0.92, 0, -0.08]} scale={[0.32, 0.025, 0.24]}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
          </group>
          {/* 右翼 */}
          <group
            ref={(el) => {
              craneRightWingRefs.current[idx] = el;
            }}
            position={[-0.08, 0.02, 0.05]}
          >
            <mesh material={craneWhiteMat} position={[-0.42, 0, -0.02]} scale={[0.84, 0.035, 0.34]}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
            <mesh material={craneTipMat} position={[-0.92, 0, -0.08]} scale={[0.32, 0.025, 0.24]}>
              <boxGeometry args={[1, 1, 1]} />
            </mesh>
          </group>
        </group>
      ))}

      {/* 绕柱与长阶飞舞的 34 只双翼发光灵蝶 */}
      <instancedMesh
        ref={bflyLeftRef}
        name="spirit-butterflies-left"
        args={[wingGeo, wingMat, BUTTERFLY_COUNT]}
        renderOrder={8}
        frustumCulled={false}
      />
      <instancedMesh
        ref={bflyRightRef}
        name="spirit-butterflies-right"
        args={[wingGeo, wingMat, BUTTERFLY_COUNT]}
        renderOrder={8}
        frustumCulled={false}
      />
    </group>
  );
}
