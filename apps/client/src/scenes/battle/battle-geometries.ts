import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { HeroClassKey } from '../../assets/hero-visuals';

/* -------------------------------------------------------------------------- */
/*                     1. 战场国风黄昏天幕 & 云雾光柱 GLSL                      */
/* -------------------------------------------------------------------------- */

export const BATTLE_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const BATTLE_SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uSunDir;

varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(11.3, 5.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir + vec3(1e-5));
  float h = clamp(dir.y, -1.0, 1.0);

  vec3 col = mix(uHorizon, uMid, smoothstep(-0.08, 0.28, h));
  col = mix(col, uZenith, smoothstep(0.24, 0.85, h));

  // 黄昏卷云丝带
  if (h > -0.02) {
    vec2 cloudUv = dir.xz / (max(0.05, h + 0.28)) * 1.35 + vec2(uTime * 0.01, -uTime * 0.006);
    float wisp = fbm(cloudUv);
    float mask = smoothstep(0.46, 0.82, wisp) * smoothstep(-0.02, 0.22, h) * (1.0 - smoothstep(0.62, 0.94, h));
    vec3 cloudTint = mix(vec3(0.95, 0.72, 0.54), vec3(0.99, 0.92, 0.78), smoothstep(0.15, 0.55, h));
    col = mix(col, cloudTint, mask * 0.42);
  }

  // 落日余晖与朱砂金霞光带（NaN-safe）
  float sunDot = max(dot(dir, normalize(uSunDir + vec3(1e-5))), 0.0);
  col += uGlow * pow(max(0.0001, sunDot), 6.0) * 0.45;
  col += vec3(1.0, 0.92, 0.76) * pow(max(0.0001, sunDot), 180.0) * 0.85;
  col += uGlow * exp(-abs(h + 0.03) * 5.8) * 0.22;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const BATTLE_CLOUD_VERTEX = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BATTLE_CLOUD_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uScale;
uniform float uSpeed;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uSun;

varying vec3 vWorldPos;

float hash21c(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoiseC(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21c(i), hash21c(i + vec2(1.0, 0.0)), u.x),
    mix(hash21c(i + vec2(0.0, 1.0)), hash21c(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmC(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoiseC(p);
    p = rot * p * 2.02 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 p = vWorldPos.xz * uScale;
  float t = uTime * uSpeed;
  vec2 q = vec2(fbmC(p + vec2(0.0, t * 0.28)), fbmC(p + vec2(4.2, 1.7) - vec2(t * 0.18, 0.0)));
  float f = fbmC(p + 2.1 * q);
  float density = smoothstep(0.32, 0.8, f);
  float dist = length(vWorldPos.xz);
  float edge = 1.0 - smoothstep(18.0, 44.0, dist);

  vec3 col = mix(uDeep, uMid, smoothstep(0.2, 0.72, f));
  float crest = smoothstep(0.55, 0.92, f);
  col = mix(col, uLight, crest * 0.58);
  col = mix(col, uSun, crest * smoothstep(-10.0, -28.0, vWorldPos.z) * 0.65);

  float alpha = density * edge * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const BATTLE_PILLAR_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const BATTLE_PILLAR_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vUv;

void main() {
  float rise = 1.0 - clamp(vUv.y, 0.0, 1.0);
  float fade = pow(max(0.0001, rise), 2.1) * smoothstep(0.0, 0.12, vUv.y);
  float wave = 0.78 + 0.22 * sin(vUv.y * 12.0 - uTime * 2.4 + vUv.x * 6.2831);
  float alpha = fade * wave * uOpacity;
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor * (1.0 + 0.55 * fade), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const BANNER_CLOTH_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPhase;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec3 pos = position;
  // uv.y = 1 为旗杆悬挂顶边，0 为下垂飘动底边
  float swayMask = clamp(1.0 - uv.y, 0.0, 1.0);
  float wave = sin(uv.y * 7.5 - uTime * 3.4 + uPhase) * 0.14 * swayMask;
  float twist = cos(uv.x * 4.0 + uTime * 2.5 + uPhase) * 0.06 * swayMask;
  pos.z += wave + twist;
  pos.x += sin(uTime * 1.9 + uPhase) * 0.04 * swayMask;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

export const BANNER_CLOTH_FRAGMENT = /* glsl */ `
uniform vec3 uPrimary;
uniform vec3 uTrim;
varying vec2 vUv;

void main() {
  float borderX = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);
  float borderY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
  float border = 1.0 - borderX * borderY;
  // 菱形战旗中心纹饰
  vec2 d = abs(vUv - vec2(0.5, 0.58));
  float diamond = step(d.x * 1.4 + d.y, 0.22) * (1.0 - step(d.x * 1.4 + d.y, 0.15));
  vec3 col = mix(uPrimary, uTrim, clamp(border + diamond * 0.85, 0.0, 1.0));
  float shade = 0.82 + 0.18 * vUv.y;
  gl_FragColor = vec4(col * shade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/* -------------------------------------------------------------------------- */
/*                       2. 几何体合并与配色工具                               */
/* -------------------------------------------------------------------------- */

interface PartTransform {
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number];
}

function appendPart(
  targetList: BufferGeometry[],
  rawGeo: BufferGeometry,
  colorHex: string,
  transform: PartTransform = {},
): void {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  const pos = transform.pos ?? [0, 0, 0];
  const rot = transform.rot ?? [0, 0, 0];
  const scale = transform.scale ?? [1, 1, 1];
  const matrix = new Matrix4().compose(
    new Vector3(pos[0], pos[1], pos[2]),
    new Quaternion().setFromEuler(new Euler(rot[0], rot[1], rot[2])),
    new Vector3(scale[0], scale[1], scale[2]),
  );
  geo.applyMatrix4(matrix);

  const color = new Color(colorHex);
  const posAttr = geo.getAttribute('position');
  const colors = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  targetList.push(geo);
}

function mergeParts(list: BufferGeometry[]): BufferGeometry {
  if (list.length === 0) return new BufferGeometry();
  const merged = mergeGeometries(list, false);
  for (const item of list) item.dispose();
  if (!merged) return new BufferGeometry();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/* -------------------------------------------------------------------------- */
/*                    3. 浮空八角石台与武将棋子共享几何库                       */
/* -------------------------------------------------------------------------- */

export interface ClassSilhouetteGeometries {
  body: BufferGeometry;
  /** body + cape(@y1.02) + crest(@y1.64) 的合批静态人形，1 次 DrawCall 渲染三件套。 */
  figure: BufferGeometry;
  /** 棋子底座 + figure + 静态武器整件合批，单次 DrawCall 渲染武将主体（残影继续使用 figure）。 */
  core: BufferGeometry;
  cape: BufferGeometry;
  weapon: BufferGeometry;
  crest: BufferGeometry;
}

export interface BattleSharedGeometries {
  arenaDeck: BufferGeometry;
  arenaRim: BufferGeometry;
  arenaCliff: BufferGeometry;
  gridPad: BufferGeometry;
  gridPadFrame: BufferGeometry;
  baguaRing: BufferGeometry;
  pillarStone: BufferGeometry;
  pillarLamp: BufferGeometry;
  bannerPole: BufferGeometry;
  unitPedestal: BufferGeometry;
  unitPedestalRing: BufferGeometry;
  portraitDisc: BufferGeometry;
  portraitBezel: BufferGeometry;
  stunHaloRing: BufferGeometry;
  stunStar: BufferGeometry;
  classKits: Record<HeroClassKey, ClassSilhouetteGeometries>;
  dispose: () => void;
}

function buildArenaDeckGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // 八角汉白玉台面（宽 16.4 × 深 10.6，兼容 3×3 双方阵列）
  const deck = new CylinderGeometry(1.0, 1.04, 0.36, 8);
  appendPart(parts, deck, '#cfd7dd', { pos: [0, 0.1, 0], rot: [0, Math.PI / 8, 0], scale: [9.8, 1, 6.2] });

  const innerStone = new CylinderGeometry(1.0, 1.0, 0.08, 8);
  appendPart(parts, innerStone, '#dce3e7', { pos: [0, 0.27, 0], rot: [0, Math.PI / 8, 0], scale: [8.8, 1, 5.4] });

  // 中线楚河汉界玉石纹带
  appendPart(parts, new BoxGeometry(0.18, 0.06, 9.4), '#b9c6d0', { pos: [0, 0.29, 0] });
  return mergeParts(parts);
}

function buildArenaRimGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const rim = new TorusGeometry(1.0, 0.025, 6, 8);
  appendPart(parts, rim, '#dfa94a', {
    pos: [0, 0.3, 0],
    rot: [Math.PI / 2, 0, Math.PI / 8],
    scale: [9.3, 5.75, 1],
  });
  const innerRim = new TorusGeometry(1.0, 0.015, 6, 8);
  appendPart(parts, innerRim, '#e9c36e', {
    pos: [0, 0.31, 0],
    rot: [Math.PI / 2, 0, Math.PI / 8],
    scale: [8.55, 5.2, 1],
  });
  return mergeParts(parts);
}

function buildArenaCliffGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const upperRock = new CylinderGeometry(1.02, 0.78, 1.45, 8);
  appendPart(parts, upperRock, '#2f3d52', { pos: [0, -0.78, 0], rot: [0, Math.PI / 8, 0], scale: [9.6, 1, 6.0] });

  const midRock = new CylinderGeometry(0.76, 0.42, 2.2, 8);
  appendPart(parts, midRock, '#202b3d', { pos: [0, -2.5, 0], rot: [0, Math.PI / 8, 0], scale: [9.0, 1, 5.5] });

  const tipRock = new ConeGeometry(0.45, 2.4, 8);
  appendPart(parts, tipRock, '#151e2c', {
    pos: [0, -4.6, 0],
    rot: [Math.PI, Math.PI / 8, 0],
    scale: [8.4, 1, 5.1],
  });
  return mergeParts(parts);
}

function buildPillarStoneGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  appendPart(parts, new CylinderGeometry(0.32, 0.4, 0.35, 8), '#404e62', { pos: [0, 0.175, 0] });
  appendPart(parts, new CylinderGeometry(0.22, 0.26, 1.35, 8), '#cfd7dd', { pos: [0, 1.0, 0] });
  appendPart(parts, new CylinderGeometry(0.3, 0.24, 0.18, 8), '#d8a448', { pos: [0, 1.72, 0] });
  appendPart(parts, new BoxGeometry(0.44, 0.14, 0.44), '#303b4d', { pos: [0, 2.22, 0] });
  appendPart(parts, new ConeGeometry(0.36, 0.28, 4), '#d8a448', { pos: [0, 2.42, 0], rot: [0, Math.PI / 4, 0] });
  return mergeParts(parts);
}

function buildBannerPoleGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  appendPart(parts, new CylinderGeometry(0.18, 0.28, 0.25, 8), '#3b475c', { pos: [0, 0.125, 0] });
  appendPart(parts, new CylinderGeometry(0.055, 0.075, 4.3, 8), '#603526', { pos: [0, 2.25, 0] });
  // 横梁挂杆
  appendPart(parts, new CylinderGeometry(0.035, 0.035, 1.15, 6), '#d8a448', {
    pos: [0, 4.15, 0.42],
    rot: [Math.PI / 2, 0, 0],
  });
  appendPart(parts, new OctahedronGeometry(0.14, 0), '#f2cf78', { pos: [0, 4.52, 0] });
  return mergeParts(parts);
}

function buildUnitPedestalGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  appendPart(parts, new CylinderGeometry(0.6, 0.68, 0.14, 8), '#263246', { pos: [0, 0.07, 0] });
  appendPart(parts, new CylinderGeometry(0.52, 0.56, 0.06, 8), '#d9a94c', { pos: [0, 0.17, 0] });
  return mergeParts(parts);
}

function buildBodyForClass(heroClass: HeroClassKey): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const shoulderW = heroClass === 'GUARDIAN' ? 0.24 : heroClass === 'WARRIOR' ? 0.2 : 0.16;
  const waistR = heroClass === 'GUARDIAN' ? 0.26 : heroClass === 'STRATEGIST' || heroClass === 'SUPPORT' ? 0.18 : 0.21;

  // 裙甲下摆
  appendPart(parts, new CylinderGeometry(waistR, waistR + 0.13, 0.48, 8), '#c9d2dc', { pos: [0, 0.44, 0] });
  // 束腰鎏金带
  appendPart(parts, new CylinderGeometry(waistR + 0.02, waistR + 0.02, 0.09, 8), '#e2b85c', { pos: [0, 0.68, 0] });
  // 上身战甲/仙衣
  appendPart(parts, new CylinderGeometry(waistR + 0.04, waistR - 0.02, 0.42, 8), '#dde5ed', { pos: [0, 0.9, 0] });
  // 双肩护甲（z 轴两侧，因为单位朝向 +X）
  appendPart(parts, new BoxGeometry(0.24, 0.14, shoulderW), '#e5be64', {
    pos: [0.02, 1.06, 0.28],
    rot: [0.24, 0, 0],
  });
  appendPart(parts, new BoxGeometry(0.24, 0.14, shoulderW), '#e5be64', {
    pos: [0.02, 1.06, -0.28],
    rot: [-0.24, 0, 0],
  });
  return mergeParts(parts);
}

function buildCapeForClass(heroClass: HeroClassKey): BufferGeometry {
  const parts: BufferGeometry[] = [];
  if (heroClass === 'STRATEGIST' || heroClass === 'SUPPORT') {
    // 谋士/辅助：背后悬浮风雅披帛 + 半弧光轮
    appendPart(parts, new BoxGeometry(0.06, 0.86, 0.44), '#e8eef5', {
      pos: [-0.22, -0.34, 0],
      rot: [0, 0, -0.26],
    });
    appendPart(parts, new TorusGeometry(0.46, 0.028, 6, 20), '#f2ce74', {
      pos: [-0.18, 0.12, 0],
      rot: [0, Math.PI / 2, 0],
    });
  } else {
    // 猛将/护卫/神射：猎猎战袍披风（原点在肩背上沿，便于随冲锋摆动）
    appendPart(parts, new BoxGeometry(0.06, 0.92, 0.56), '#dfe7f0', {
      pos: [-0.24, -0.42, 0],
      rot: [0, 0, -0.22],
    });
    appendPart(parts, new BoxGeometry(0.05, 0.72, 0.36), '#f0cc75', {
      pos: [-0.28, -0.45, 0],
      rot: [0, 0, -0.28],
    });
  }
  return mergeParts(parts);
}

function buildCrestForClass(heroClass: HeroClassKey): BufferGeometry {
  const parts: BufferGeometry[] = [];
  switch (heroClass) {
    case 'WARRIOR': {
      // 将军凤翅盔冠 + 双雉翎
      appendPart(parts, new ConeGeometry(0.14, 0.18, 6), '#f2c762', { pos: [0, 0.08, 0] });
      appendPart(parts, new BoxGeometry(0.05, 0.34, 0.06), '#f26a52', { pos: [-0.12, 0.22, 0.08], rot: [0.18, 0, 0.55] });
      appendPart(parts, new BoxGeometry(0.05, 0.34, 0.06), '#f26a52', { pos: [-0.12, 0.22, -0.08], rot: [-0.18, 0, 0.55] });
      break;
    }
    case 'GUARDIAN': {
      // 重甲巨角铁盔
      appendPart(parts, new BoxGeometry(0.24, 0.14, 0.28), '#cfd7e0', { pos: [0, 0.04, 0] });
      appendPart(parts, new ConeGeometry(0.06, 0.26, 5), '#f2c762', { pos: [0.02, 0.16, 0.16], rot: [0.45, 0, 0] });
      appendPart(parts, new ConeGeometry(0.06, 0.26, 5), '#f2c762', { pos: [0.02, 0.16, -0.16], rot: [-0.45, 0, 0] });
      break;
    }
    case 'STRATEGIST': {
      // 玉冠道簪
      appendPart(parts, new CylinderGeometry(0.08, 0.1, 0.18, 6), '#f2c762', { pos: [0, 0.08, 0] });
      appendPart(parts, new CylinderGeometry(0.02, 0.02, 0.38, 6), '#85e9d4', { pos: [0, 0.12, 0], rot: [Math.PI / 2, 0, 0] });
      break;
    }
    case 'ARCHER': {
      // 飒爽金羽发冠
      appendPart(parts, new OctahedronGeometry(0.1, 0), '#f2c762', { pos: [0, 0.08, 0] });
      appendPart(parts, new BoxGeometry(0.22, 0.06, 0.06), '#f58b60', { pos: [-0.14, 0.14, 0], rot: [0, 0, 0.38] });
      break;
    }
    case 'SUPPORT': {
      // 月华仙冕
      appendPart(parts, new TorusGeometry(0.15, 0.026, 6, 14, Math.PI * 1.2), '#f4d382', {
        pos: [0, 0.1, 0],
        rot: [0, Math.PI / 2, -0.45],
      });
      appendPart(parts, new OctahedronGeometry(0.07, 0), '#9ef2da', { pos: [0.04, 0.15, 0] });
      break;
    }
  }
  return mergeParts(parts);
}

function buildWeaponForClass(heroClass: HeroClassKey): BufferGeometry {
  const parts: BufferGeometry[] = [];
  switch (heroClass) {
    case 'WARRIOR': {
      // 龙胆长枪 / 方天画戟剪影（原点在握柄手部，便于挥砍旋转）
      appendPart(parts, new CylinderGeometry(0.032, 0.035, 1.55, 6), '#8c5332', { pos: [0.15, 0.38, 0], rot: [0, 0, -0.25] });
      appendPart(parts, new ConeGeometry(0.09, 0.34, 4), '#f2f6fa', { pos: [0.36, 1.15, 0], rot: [0, 0, -0.25] });
      appendPart(parts, new BoxGeometry(0.22, 0.08, 0.04), '#f0c45d', { pos: [0.29, 0.92, 0], rot: [0, 0, -0.25] });
      break;
    }
    case 'GUARDIAN': {
      // 左手厚重玄铁战盾 + 右手战斧（统一整合至前侧武器组）
      appendPart(parts, new BoxGeometry(0.1, 0.88, 0.58), '#3b4a5e', { pos: [0.28, 0.08, -0.48], rot: [0, -0.22, 0] });
      appendPart(parts, new BoxGeometry(0.12, 0.72, 0.42), '#e0b354', { pos: [0.3, 0.08, -0.48], rot: [0, -0.22, 0] });
      appendPart(parts, new CylinderGeometry(0.036, 0.036, 1.15, 6), '#6b4028', { pos: [0.18, 0.24, 0.08], rot: [0, 0, -0.2] });
      appendPart(parts, new BoxGeometry(0.28, 0.3, 0.06), '#d6e2ee', { pos: [0.32, 0.65, 0.08], rot: [0, 0, -0.2] });
      break;
    }
    case 'STRATEGIST': {
      // 星枢灵杖 / 八卦扇
      appendPart(parts, new CylinderGeometry(0.028, 0.032, 1.32, 6), '#f0c45d', { pos: [0.18, 0.24, 0], rot: [0, 0, -0.18] });
      appendPart(parts, new TorusGeometry(0.16, 0.025, 6, 14), '#f4d382', { pos: [0.31, 0.95, 0], rot: [0, Math.PI / 2, 0] });
      appendPart(parts, new OctahedronGeometry(0.09, 0), '#7ce8ff', { pos: [0.31, 0.95, 0] });
      break;
    }
    case 'ARCHER': {
      // 弯月长弓 + 羽箭
      appendPart(parts, new TorusGeometry(0.42, 0.03, 6, 14, Math.PI * 1.1), '#e8b354', {
        pos: [0.24, 0.22, 0],
        rot: [0, 0, -Math.PI * 0.55],
      });
      appendPart(parts, new CylinderGeometry(0.015, 0.015, 0.82, 5), '#fff0b8', {
        pos: [0.36, 0.22, 0],
        rot: [0, 0, -Math.PI / 2],
      });
      break;
    }
    case 'SUPPORT': {
      // 月华流光杖
      appendPart(parts, new CylinderGeometry(0.026, 0.028, 1.28, 6), '#e9c87a', { pos: [0.18, 0.22, 0], rot: [0, 0, -0.15] });
      appendPart(parts, new SphereGeometry(0.11, 8, 6), '#7cf2ce', { pos: [0.28, 0.92, 0] });
      appendPart(parts, new TorusGeometry(0.17, 0.02, 6, 14), '#f6d687', { pos: [0.28, 0.92, 0], rot: [0.4, 0.3, 0] });
      break;
    }
  }
  return mergeParts(parts);
}

/**
 * 构建并缓存战场全套共享低多边形几何体。
 * 组件卸载时统一调用 dispose() 清理显存。
 */
export function createBattleSharedGeometries(): BattleSharedGeometries {
  const arenaDeck = buildArenaDeckGeometry();
  const arenaRim = buildArenaRimGeometry();
  const arenaCliff = buildArenaCliffGeometry();
  const gridPad = new BoxGeometry(1.42, 0.06, 1.62);
  const gridPadFrame = new RingGeometry(0.62, 0.72, 4);
  const baguaRing = new RingGeometry(1.18, 1.32, 8);
  const pillarStone = buildPillarStoneGeometry();
  const pillarLamp = new OctahedronGeometry(0.18, 0);
  const bannerPole = buildBannerPoleGeometry();
  const unitPedestal = buildUnitPedestalGeometry();
  const unitPedestalRing = new RingGeometry(0.64, 0.76, 8);
  const portraitDisc = new CircleGeometry(0.36, 24);
  const portraitBezel = new RingGeometry(0.35, 0.42, 24);
  const stunHaloRing = new TorusGeometry(0.36, 0.025, 6, 18);
  const stunStar = new OctahedronGeometry(0.075, 0);

  const classes: readonly HeroClassKey[] = ['WARRIOR', 'GUARDIAN', 'STRATEGIST', 'ARCHER', 'SUPPORT'];
  const classKits = {} as Record<HeroClassKey, ClassSilhouetteGeometries>;
  for (const key of classes) {
    const body = buildBodyForClass(key);
    const cape = buildCapeForClass(key);
    const weapon = buildWeaponForClass(key);
    const crest = buildCrestForClass(key);
    // 把披风与头冠烘焙到躯干局部坐标后合并；保留原件供闪避残影与可追溯的独立部件使用。
    const capeBaked = cape.clone();
    capeBaked.translate(0, 1.02, 0);
    const crestBaked = crest.clone();
    crestBaked.translate(0, 1.64, 0);
    const mergedFigure = mergeGeometries([body.clone(), capeBaked, crestBaked], false);
    capeBaked.dispose();
    crestBaked.dispose();
    if (!mergedFigure) throw new Error(`武将人形几何合并失败: ${key}`);
    mergedFigure.computeBoundingBox();
    mergedFigure.computeBoundingSphere();
    // 棋子底座、人形与武器烘焙为同一件顶点色几何，整单位仅需 1 次实体绘制；
    // 原 weapon/crest 等独立件仍保留，供后续 GLB 替换或独立动画扩展使用。
    const weaponBaked = weapon.clone();
    weaponBaked.translate(0.08, 0.78, 0.34);
    const mergedCore = mergeGeometries([mergedFigure.clone(), weaponBaked, unitPedestal.clone()], false);
    weaponBaked.dispose();
    if (!mergedCore) throw new Error(`武将主体几何合并失败: ${key}`);
    mergedCore.computeBoundingBox();
    mergedCore.computeBoundingSphere();
    classKits[key] = {
      body,
      figure: mergedFigure,
      core: mergedCore,
      cape,
      weapon,
      crest,
    };
  }

  return {
    arenaDeck,
    arenaRim,
    arenaCliff,
    gridPad,
    gridPadFrame,
    baguaRing,
    pillarStone,
    pillarLamp,
    bannerPole,
    unitPedestal,
    unitPedestalRing,
    portraitDisc,
    portraitBezel,
    stunHaloRing,
    stunStar,
    classKits,
    dispose: () => {
      arenaDeck.dispose();
      arenaRim.dispose();
      arenaCliff.dispose();
      gridPad.dispose();
      gridPadFrame.dispose();
      baguaRing.dispose();
      pillarStone.dispose();
      pillarLamp.dispose();
      bannerPole.dispose();
      unitPedestal.dispose();
      unitPedestalRing.dispose();
      portraitDisc.dispose();
      portraitBezel.dispose();
      stunHaloRing.dispose();
      stunStar.dispose();
      for (const kit of Object.values(classKits)) {
        kit.body.dispose();
        kit.figure.dispose();
        kit.core.dispose();
        kit.cape.dispose();
        kit.weapon.dispose();
        kit.crest.dispose();
      }
    },
  };
}
