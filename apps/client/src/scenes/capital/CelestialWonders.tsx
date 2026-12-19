import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  AdditiveBlending,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  ShaderMaterial,
  TorusGeometry,
  Vector3,
  type InstancedMesh,
} from 'three';
import { createSeededRng } from '@js/shared';
import { getProceduralTextureSet } from '../../assets/procedural-textures';
import { mergeNormalizedGeometries } from './capital-batch';

/* -------------------------------------------------------------------------- */
/*                    1. 晨雾金色体积光柱 (God Rays Shader)                    */
/* -------------------------------------------------------------------------- */

const GOD_RAY_VERTEX = /* glsl */ `
attribute float aRayOpacity;
attribute float aRaySeed;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying float vOpacity;
varying float vSeed;

void main() {
  vUv = uv;
  vOpacity = aRayOpacity;
  vSeed = aRaySeed;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewPos = -mvPosition.xyz;
  vNormalView = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const GOD_RAY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;

varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewPos;
varying float vOpacity;
varying float vSeed;

void main() {
  vec3 n = normalize(vNormalView + vec3(1e-5));
  vec3 v = normalize(vViewPos + vec3(1e-5));
  float edgeFade = pow(max(0.0001, abs(dot(n, v))), 1.75);
  float verticalFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
  float streak1 = 0.72 + 0.28 * sin(vUv.x * 18.84 + uTime * 0.35 + vSeed);
  float streak2 = 0.8 + 0.2 * sin(vUv.x * 31.4 - uTime * 0.22 + vUv.y * 5.0 + vSeed * 2.1);
  float shimmer = 0.85 + 0.15 * sin(uTime * 0.6 + vSeed * 4.0);

  float alpha = edgeFade * verticalFade * streak1 * streak2 * shimmer * vOpacity;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(uColor * (1.1 + 0.4 * vUv.y), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* -------------------------------------------------------------------------- */
/*                  2. 柔滑青绿山水浮空仙峰 + 垂坠玄铁巨锁链                   */
/* -------------------------------------------------------------------------- */

interface FloatingPeakSpec {
  pos: readonly [number, number, number];
  radius: number;
  height: number;
  anchorIsland: readonly [number, number, number];
  anchorPeak: readonly [number, number, number];
  sag: number;
}

const FLOATING_PEAKS: readonly FloatingPeakSpec[] = [
  { pos: [-18.2, 1.2, -9.8], radius: 2.7, height: 14.5, anchorIsland: [-9.8, 0.3, -3.2], anchorPeak: [-15.2, 1.2, -8.0], sag: 2.2 },
  { pos: [18.6, 1.8, -10.2], radius: 2.9, height: 15.8, anchorIsland: [9.8, 0.3, -3.2], anchorPeak: [15.4, 1.5, -8.2], sag: 2.3 },
  { pos: [-15.8, -1.4, 4.8], radius: 2.2, height: 10.8, anchorIsland: [-9.6, 0.1, 3.0], anchorPeak: [-13.4, -0.2, 4.2], sag: 1.6 },
  { pos: [16.2, -1.0, 5.0], radius: 2.3, height: 11.4, anchorIsland: [9.6, 0.1, 3.1], anchorPeak: [13.7, 0.1, 4.4], sag: 1.7 },
  { pos: [-15.2, 4.4, -25.5], radius: 3.6, height: 21.0, anchorIsland: [-6.8, 0.2, -9.4], anchorPeak: [-12.4, 2.5, -20.6], sag: 3.0 },
  { pos: [15.8, 5.0, -26.2], radius: 3.8, height: 22.5, anchorIsland: [6.8, 0.2, -9.4], anchorPeak: [13.0, 2.9, -21.2], sag: 3.1 },
];

function buildSmoothPeakGeometry(radius: number, height: number, seed: number): BufferGeometry {
  const rng = createSeededRng(seed);
  const radial = 24;
  const rows = 16;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profile = [
    { yFrac: 0.5, scale: 0.06, col: '#5c8373' },
    { yFrac: 0.45, scale: 0.24, col: '#4d7768' },
    { yFrac: 0.39, scale: 0.46, col: '#476e66' },
    { yFrac: 0.32, scale: 0.68, col: '#4c676c' },
    { yFrac: 0.24, scale: 0.86, col: '#526673' },
    { yFrac: 0.15, scale: 0.98, col: '#4d5f70' },
    { yFrac: 0.05, scale: 1.0, col: '#44566a' },
    { yFrac: -0.05, scale: 0.92, col: '#3b4d62' },
    { yFrac: -0.16, scale: 0.8, col: '#33455a' },
    { yFrac: -0.27, scale: 0.66, col: '#2c3d52' },
    { yFrac: -0.38, scale: 0.51, col: '#253549' },
    { yFrac: -0.49, scale: 0.36, col: '#1f2e42' },
    { yFrac: -0.59, scale: 0.23, col: '#1a2739' },
    { yFrac: -0.68, scale: 0.12, col: '#162232' },
    { yFrac: -0.75, scale: 0.05, col: '#131d2c' },
    { yFrac: -0.8, scale: 0.01, col: '#111a28' },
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
        0.18 * Math.sin(3 * theta + phaseA + ri * 0.28) +
        0.11 * Math.cos(5 * theta + phaseB - ri * 0.42);
      const r = radius * p.scale * crag;
      const y = p.yFrac * height + 0.22 * Math.sin(2 * theta + phaseA) * (1 - Math.abs(p.yFrac));
      positions.push(Math.cos(theta) * r, y, Math.sin(theta) * r);
      uvs.push(j / radial, ri / (rows - 1));
      tmp.copy(baseCol).multiplyScalar(0.88 + 0.24 * (0.5 + 0.5 * Math.sin(3 * theta + ri * 0.7)));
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

const GOD_RAYS_CONFIG = [
  { pos: [-5.2, 11.5, -5.5] as const, rot: [0.18, 0.1, -0.42] as const, rTop: 1.6, rBot: 6.2, h: 28, opacity: 0.16, seed: 1.1 },
  { pos: [1.4, 12.8, -3.2] as const, rot: [0.16, 0.05, -0.44] as const, rTop: 2.1, rBot: 7.8, h: 31, opacity: 0.19, seed: 2.7 },
  { pos: [7.8, 10.6, -2.0] as const, rot: [0.2, -0.05, -0.4] as const, rTop: 1.5, rBot: 5.6, h: 26, opacity: 0.14, seed: 4.3 },
  { pos: [-1.2, 9.5, 4.2] as const, rot: [0.15, 0.08, -0.43] as const, rTop: 1.4, rBot: 5.4, h: 24, opacity: 0.12, seed: 6.1 },
] as const;

const CHAIN_LINKS_PER_PEAK = 28;
const TOTAL_CHAIN_LINKS = FLOATING_PEAKS.length * CHAIN_LINKS_PER_PEAK;

/** 将 6 座外围浮空仙峰合并为单份静态几何体，从 6–12 DrawCall 降至 1 DrawCall。 */
export function buildMergedPeaksGeometry(): BufferGeometry {
  const parts = FLOATING_PEAKS.map((peak, idx) => {
    const geo = buildSmoothPeakGeometry(peak.radius, peak.height, 4401 + idx * 97);
    geo.translate(peak.pos[0], peak.pos[1], peak.pos[2]);
    return geo;
  });
  return mergeNormalizedGeometries(parts);
}

/** 将 4 道体积光柱合并为单份静态几何体，用顶点属性区分透明度与相位，从 8 DrawCall 降至 1 DrawCall。 */
export function buildMergedGodRaysGeometry(): BufferGeometry {
  const parts = GOD_RAYS_CONFIG.map((cfg) => {
    const geo = new CylinderGeometry(cfg.rTop, cfg.rBot, cfg.h, 20, 1, true);
    const matrix = new Matrix4().compose(
      new Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
      new Quaternion().setFromEuler(new Euler(cfg.rot[0], cfg.rot[1], cfg.rot[2])),
      new Vector3(1, 1, 1),
    );
    geo.applyMatrix4(matrix);
    const count = geo.getAttribute('position').count;
    const opacities = new Float32Array(count).fill(cfg.opacity);
    const seeds = new Float32Array(count).fill(cfg.seed);
    geo.setAttribute('aRayOpacity', new Float32BufferAttribute(opacities, 1));
    geo.setAttribute('aRaySeed', new Float32BufferAttribute(seeds, 1));
    return geo;
  });
  return mergeNormalizedGeometries(parts);
}

/**
 * 悬空仙宫纯净氛围奇观层：
 * - 6 座平滑青绿山水浮空仙峰合批为 1 网格 + 垂坠玄铁巨锁链（InstancedMesh）
 * - 4 道穿透晨雾的电影级金色体积光柱合批为 1 网格与 1 个 ShaderMaterial
 */
export function CelestialWonders() {
  const textures = useMemo(() => getProceduralTextureSet(), []);
  const peaksGeo = useMemo(() => buildMergedPeaksGeometry(), []);
  const peakMat = useMemo(
    () =>
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.05,
        flatShading: false,
        bumpMap: textures?.cliffBump ?? null,
        bumpScale: 0.04,
      }),
    [textures],
  );

  const chainGeo = useMemo(() => new TorusGeometry(0.28, 0.085, 8, 16), []);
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

  const godRaysGeo = useMemo(() => buildMergedGodRaysGeometry(), []);
  const godRayMat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: GOD_RAY_VERTEX,
        fragmentShader: GOD_RAY_FRAGMENT,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new Color('#ffd994') },
        },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        forceSinglePass: true,
        fog: false,
      }),
    [],
  );

  const dummy = useMemo(() => new Object3D(), []);
  const upVec = useMemo(() => new Vector3(0, 1, 0), []);

  useLayoutEffect(() => {
    const chainMesh = chainMeshRef.current;
    if (!chainMesh) return;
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
  }, [dummy, upVec]);

  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.setTimeout(() => {
        if (mountedRef.current) return;
        peaksGeo.dispose();
        peakMat.dispose();
        chainGeo.dispose();
        chainMat.dispose();
        godRaysGeo.dispose();
        godRayMat.dispose();
      }, 0);
    };
  }, [peaksGeo, peakMat, chainGeo, chainMat, godRaysGeo, godRayMat]);

  useFrame((state) => {
    const u = godRayMat.uniforms.uTime;
    if (u) u.value = state.clock.elapsedTime;
  });

  return (
    <group name="celestial-wonders">
      <mesh
        name="floating-peaks"
        geometry={peaksGeo}
        material={peakMat}
        receiveShadow
        dispose={null}
      />

      <instancedMesh
        ref={chainMeshRef}
        name="iron-chains"
        args={[chainGeo, chainMat, TOTAL_CHAIN_LINKS]}
        frustumCulled={false}
      />

      <mesh
        name="god-rays"
        geometry={godRaysGeo}
        material={godRayMat}
        renderOrder={7}
        frustumCulled={false}
        dispose={null}
      />
    </group>
  );
}
