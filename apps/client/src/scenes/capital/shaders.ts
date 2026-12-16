/**
 * 浮空主城 GLSL 片段（WebGL2 / GLSL ES 1.00 兼容写法：three 的 ShaderMaterial 会自动加版本兼容前缀）。
 * 所有片元在结尾统一走 tonemapping + colorspace chunk，保证 composer 开/关两条路径色彩一致。
 */

export const CLOUD_SEA_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const CLOUD_SEA_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uScale;
uniform float uSpeed;
uniform float uSeed;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uSun;
uniform vec3 uSunDir;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    value += amp * vnoise(p);
    p = rot * p * 2.03 + vec2(17.1, 9.2);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec2 p = vWorldPos.xz * uScale + vec2(uSeed, uSeed * 0.37);
  float t = uTime * uSpeed;

  // 两层 domain warping，形成翻涌的云团体积感
  vec2 q = vec2(
    fbm(p + vec2(0.0, t * 0.32)),
    fbm(p + vec2(5.2, 1.3) - vec2(t * 0.21, 0.0))
  );
  vec2 r = vec2(
    fbm(p + 2.0 * q + vec2(1.7, 9.2) + vec2(t * 0.16, 0.0)),
    fbm(p + 2.0 * q + vec2(8.3, 2.8) - vec2(0.0, t * 0.13))
  );
  float f = fbm(p + 2.6 * r);
  float billow = f + 0.22 * length(r - 0.5);
  float density = smoothstep(0.3, 0.78, billow);

  // 径向淡出，隐藏平面边缘，让云海自然融入天幕
  float dist = length(vWorldPos.xz);
  float edge = 1.0 - smoothstep(30.0, 68.0, dist);

  vec3 cool = mix(uDeep, uMid, smoothstep(0.15, 0.75, f));
  float crest = smoothstep(0.5, 0.95, f + 0.3 * r.x);
  vec3 col = mix(cool, uLight, crest * 0.72);

  // 朝向晴空暖阳方向的云脊染上柔和鎏金（NaN-safe）
  vec3 surfaceDir = normalize(vec3(vWorldPos.x, 7.0, vWorldPos.z - 5.0) + vec3(1e-5));
  float sunFacing = max(dot(surfaceDir, normalize(uSunDir + vec3(1e-5))), 0.0);
  float sheen = crest * pow(max(0.0001, sunFacing), 2.6);
  col = mix(col, uSun, clamp(sheen * 0.78, 0.0, 1.0));

  float alpha = density * edge * uOpacity;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;

void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uSunDir;

varying vec3 vDir;

float hash21Sky(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float skyNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21Sky(i), hash21Sky(i + vec2(1.0, 0.0)), u.x),
    mix(hash21Sky(i + vec2(0.0, 1.0)), hash21Sky(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float skyFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * skyNoise(p);
    p = rot * p * 2.02 + vec2(11.3, 5.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir + vec3(1e-5));
  float h = clamp(dir.y, -1.0, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(-0.04, 0.34, h));
  col = mix(col, uZenith, smoothstep(0.28, 0.88, h));

  // 璃月晴空柔云丝絮（仅在高空铺展，轻盈飘动）
  if (h > 0.04) {
    vec2 cloudUv = dir.xz / (h + 0.32) * 1.45 + vec2(uTime * 0.012, -uTime * 0.008);
    float wisp = skyFbm(cloudUv);
    float wispMask = smoothstep(0.48, 0.82, wisp) * smoothstep(0.04, 0.24, h) * (1.0 - smoothstep(0.68, 0.96, h));
    col = mix(col, vec3(0.99, 0.98, 0.95), wispMask * 0.45);
  }

  // 晴空暖阳日轮与柔和金霞地平光带（NaN-safe）
  float sunDot = max(dot(dir, normalize(uSunDir + vec3(1e-5))), 0.0);
  col += uGlow * pow(max(0.0001, sunDot), 5.0) * 0.38;
  col += vec3(1.0, 0.97, 0.88) * pow(max(0.0001, sunDot), 240.0) * 0.85;
  col += uGlow * exp(-abs(h) * 6.5) * 0.16;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const STREAM_VERTEX = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec3 p = position;
  p.y += sin(uv.x * 38.0 - uTime * 2.6) * 0.022 + sin(uv.x * 17.0 + uv.y * 5.0 + uTime * 1.7) * 0.014;
  vec4 worldPos = modelMatrix * vec4(p, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const STREAM_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uLength;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * vnoise(p);
    p = p * 2.02 + vec2(13.7, 7.1);
    amp *= 0.5;
  }
  return value;
}

void main() {
  float x = vUv.x * uLength;
  float t = uTime;
  vec2 flow = vec2(x * 0.85 - t * 0.85, vUv.y * 3.0);
  float n = fbm(flow + vec2(fbm(flow * 0.6 + t * 0.2), 0.0));
  float streak = smoothstep(0.55, 0.82, fbm(vec2(x * 1.7 - t * 1.35, vUv.y * 6.0 + 3.0)));
  float edge = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
  float foam = smoothstep(0.56, 0.86, n) * 0.75 + streak * 0.42;

  vec3 col = mix(uDeep, uShallow, smoothstep(0.28, 0.72, n));
  col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);

  float glint = pow(max(0.0001, vnoise(vec2(x * 5.0 - t * 2.2, vUv.y * 14.0))), 6.0);
  col += vec3(1.0, 0.95, 0.82) * glint * 0.85;

  float alpha = (0.78 + 0.2 * n) * edge;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const WATERFALL_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const WATERFALL_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uBright;
uniform vec3 uFoam;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * vnoise(p);
    p = p * 2.05 + vec2(9.3, 4.7);
    amp *= 0.5;
  }
  return value;
}

void main() {
  float u = vUv.x;
  float v = vUv.y;
  float t = uTime;

  // 竖向水帘：噪声随 v 增大（向下）滚动
  float warp = fbm(vec2(u * 3.0 + 1.7, v * 1.6 - t * 0.45));
  float streaks = fbm(vec2(u * 9.0 + warp * 1.4, v * 2.6 - t * 1.5));
  float fine = vnoise(vec2(u * 22.0 + warp, v * 6.0 - t * 2.4));
  float body = smoothstep(0.22, 0.72, streaks * 0.7 + warp * 0.45);
  float foam = smoothstep(0.55, 0.9, streaks + fine * 0.35);

  float side = smoothstep(0.0, 0.2, u) * smoothstep(1.0, 0.8, u);
  float fadeTop = smoothstep(0.0, 0.06, v);
  float fadeBottom = 1.0 - smoothstep(0.6, 1.0, v);
  // 底部逐渐雾化散开
  float dissolve = mix(1.0, smoothstep(0.22, 0.62, streaks + 0.2), smoothstep(0.55, 1.0, v));

  vec3 col = mix(uDeep, uBright, body);
  col = mix(col, uFoam, foam * 0.82);
  col *= 1.0 + foam * 0.18;

  float alpha = (0.5 + 0.42 * body) * side * fadeTop * fadeBottom * dissolve;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** 事件节点底部的柔光光柱（向上渐隐）。 */
export const EVENT_PILLAR_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const EVENT_PILLAR_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  // 圆柱 uv.y：1 为顶部、0 为底部；底部最亮，向上渐隐
  float rise = 1.0 - clamp(vUv.y, 0.0, 1.0);
  float baseFade = pow(max(0.0001, rise), 2.2);
  float bands = 0.82 + 0.18 * sin(vUv.y * 14.0 - uTime * 2.4 + vUv.x * 6.2831);
  float alpha = baseFade * bands * uOpacity;
  gl_FragColor = vec4(uColor * (0.9 + 0.5 * baseFade), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
