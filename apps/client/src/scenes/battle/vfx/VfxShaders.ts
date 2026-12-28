import * as THREE from 'three';

/**
 * NaN-safe 风格化战斗 VFX ShaderMaterial 工厂：
 * - 极坐标扭曲流场旋涡/冲击盘（火海、八卦震波、音爆环、星涡）
 * - 书法感动态能量剑气/刀光/箭束带
 * - 菲涅尔能量盾/治愈穹顶
 * - 6 种程序化 SDF 阵法印记（六芒、星盘、八卦星阵、高能雷环、暗蚀魔环、锁敌阵）
 */

export function createGroundVortexMaterial(noiseTex: THREE.Texture, flowTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uNoise: { value: noiseTex },
      uFlow: { value: flowTex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDissolve: { value: 0 },
      uSwirlTwist: { value: 2.6 },
      uSpinSpeed: { value: 1.8 },
      uColorOuter: { value: new THREE.Color('#0c4a6e') },
      uColorMid: { value: new THREE.Color('#22d3ee') },
      uColorHot: { value: new THREE.Color('#fffbeb') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform sampler2D uFlow;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDissolve;
      uniform float uSwirlTwist;
      uniform float uSpinSpeed;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;
        float angle = vUv.x;
        float rad = clamp(vUv.y, 0.0, 1.0);
        float twist = pow(max(0.0001, 1.0 - rad), 1.35) * uSwirlTwist;
        vec2 baseUV = vec2(angle * 3.0 + twist - uTime * uSpinSpeed, rad * 1.8 + uTime * 0.55);

        vec2 flowVec = (texture2D(uFlow, vec2(angle * 2.0, rad * 1.5)).rg * 2.0 - 1.0) * 0.14;
        float fTime = uTime * 0.7;
        float p0 = fract(fTime);
        float p1 = fract(fTime + 0.5);
        float blend = abs(p0 * 2.0 - 1.0);
        vec4 n1 = mix(texture2D(uNoise, baseUV + flowVec * p0), texture2D(uNoise, baseUV + flowVec * p1), blend);
        vec4 n2 = texture2D(uNoise, baseUV * 1.55 + vec2((n1.r - 0.5) * 0.22, -uTime * 0.35));

        float rDist = rad + (n2.g - 0.45) * 0.2 + (n1.b - 0.4) * 0.14;
        float radialMask = smoothstep(0.06, 0.22, rDist) * (1.0 - smoothstep(0.76, 0.98, rDist));
        float energy = clamp(n1.r * 0.44 + n2.g * 0.34 + n1.b * 0.32, 0.0, 1.0) * radialMask;
        float mask = smoothstep(uDissolve, uDissolve + 0.18, energy);
        float erodeEdge = smoothstep(uDissolve, uDissolve + 0.05, energy) *
                          (1.0 - smoothstep(uDissolve + 0.05, uDissolve + 0.18, energy));

        vec3 col = mix(uColorOuter * 1.15, uColorMid * 1.45, smoothstep(0.14, 0.54, energy));
        col = mix(col, uColorHot * 1.75, smoothstep(0.62, 0.92, energy));
        col += uColorHot * erodeEdge * 1.05;

        col = col / (vec3(1.0) + col * 0.24);
        float alpha = clamp(mask * uOpacity, 0.0, 0.92);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createEnergyRibbonMaterial(noiseTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uNoise: { value: noiseTex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDissolve: { value: 0 },
      uScrollSpeed: { value: 3.2 },
      uColorOuter: { value: new THREE.Color('#0c4a6e') },
      uColorMid: { value: new THREE.Color('#22e4c8') },
      uColorHot: { value: new THREE.Color('#fffef0') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDissolve;
      uniform float uScrollSpeed;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;
        vec2 uv1 = vec2(vUv.x * 2.4 - uTime * uScrollSpeed, vUv.y * 1.15);
        vec4 n = texture2D(uNoise, uv1);

        float endFade = smoothstep(0.0, 0.12, vUv.x) * (1.0 - smoothstep(0.78, 1.0, vUv.x));
        float crossCenter = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float coreBand = pow(max(0.0001, crossCenter), 1.55);

        float energy = clamp((coreBand * 0.72 + n.g * 0.34 + n.b * 0.28) * endFade, 0.0, 1.0);
        float mask = smoothstep(uDissolve, uDissolve + 0.16, energy);

        vec3 col = mix(uColorOuter * 1.2, uColorMid * 1.5, smoothstep(0.14, 0.54, energy));
        col = mix(col, uColorHot * 1.8, smoothstep(0.58, 0.9, energy));

        col = col / (vec3(1.0) + col * 0.24);
        float alpha = clamp(mask * uOpacity, 0.0, 0.95);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function createEnergyDomeMaterial(noiseTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uNoise: { value: noiseTex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColorBase: { value: new THREE.Color('#1e1b4b') },
      uColorRim: { value: new THREE.Color('#a78bfa') },
      uColorHot: { value: new THREE.Color('#f5f3ff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal + vec3(1e-5));
        vViewDir = normalize(cameraPosition - wp.xyz + vec3(1e-5));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorBase;
      uniform vec3 uColorRim;
      uniform vec3 uColorHot;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vViewDir;

      void main() {
        if (uOpacity <= 0.002) discard;
        float ndotv = clamp(abs(dot(normalize(vNormalW), normalize(vViewDir))), 0.0, 1.0);
        float fresnel = pow(max(0.0001, 1.0 - ndotv), 2.1);
        vec4 n1 = texture2D(uNoise, vec2(vUv.x * 3.0 - uTime * 0.35, vUv.y * 2.2 + uTime * 0.25));
        float caustics = smoothstep(0.42, 0.9, n1.a);
        float baseRim = (1.0 - smoothstep(0.0, 0.16, vUv.y)) * 0.75;

        vec3 col = mix(uColorBase, uColorRim * 1.35, clamp(fresnel + caustics * 0.5, 0.0, 1.0));
        col += uColorHot * (baseRim + fresnel * caustics * 0.8) * 1.4;

        col = col / (vec3(1.0) + col * 0.24);
        float alpha = clamp((0.18 + fresnel * 0.72 + caustics * 0.26 + baseRim * 0.6) * uOpacity, 0.0, 1.0);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export type SdfSigilStyle = 0 | 1 | 2 | 3 | 4 | 5;

export function createSdfSigilMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uStyle: { value: 2 },
      uSpinDir: { value: 1.0 },
      uCoreColor: { value: new THREE.Color('#fff8e0') },
      uPrimaryColor: { value: new THREE.Color('#63d6b8') },
      uSecondaryColor: { value: new THREE.Color('#f4d382') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform float uStyle;
      uniform float uSpinDir;
      uniform vec3 uCoreColor;
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      varying vec2 vUv;

      float sdPolygon(vec2 p, float r, float n) {
        float a = atan(p.y, p.x);
        float seg = 6.2831853 / n;
        return cos(floor(0.5 + a / seg) * seg - a) * length(p) - r;
      }

      float glowLine(float d, float sharp) {
        float x = d * sharp;
        return exp(-(x * x));
      }

      void main() {
        if (uIntensity <= 0.002) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.02) discard;

        float a0 = atan(p.y, p.x);
        float rot1 = uTime * 2.1 * uSpinDir;
        float rot2 = -uTime * 3.0 * uSpinDir;
        vec2 p1 = vec2(p.x * cos(rot1) - p.y * sin(rot1), p.x * sin(rot1) + p.y * cos(rot1));
        vec2 p2 = vec2(p.x * cos(rot2) - p.y * sin(rot2), p.x * sin(rot2) + p.y * cos(rot2));

        float line = 0.0;
        float accent = 0.0;

        if (uStyle < 0.5) {
          line = glowLine(abs(sdPolygon(p1, 0.72, 6.0)), 24.0) * 1.15 +
                 glowLine(abs(sdPolygon(p2, 0.48, 6.0)), 28.0) * 0.9 +
                 glowLine(r - 0.88, 26.0) * 0.75;
          accent = smoothstep(0.9, 0.99, cos(atan(p1.y, p1.x) * 6.0)) *
                   smoothstep(0.44, 0.52, r) * (1.0 - smoothstep(0.84, 0.92, r)) * 1.3;
        } else if (uStyle < 1.5) {
          float teeth = smoothstep(0.45, 0.75, cos(atan(p1.y, p1.x) * 12.0)) *
                        smoothstep(0.76, 0.82, r) * (1.0 - smoothstep(0.90, 0.94, r));
          line = glowLine(r - 0.82, 30.0) + glowLine(r - 0.60, 32.0) * 0.9 + teeth;
          accent = (exp(-abs(p2.x) * 34.0) + exp(-abs(p2.y) * 34.0)) * (1.0 - smoothstep(0.42, 0.58, r));
        } else if (uStyle < 2.5) {
          line = (glowLine(abs(sdPolygon(p1, 0.66, 8.0)), 26.0) +
                  glowLine(abs(sdPolygon(p2, 0.52, 4.0)), 28.0)) * 0.95 +
                 glowLine(r - 0.88, 28.0) * 0.95;
          accent = smoothstep(0.68, 0.94, sin(atan(p2.y, p2.x) * 16.0)) *
                   smoothstep(0.64, 0.72, r) * (1.0 - smoothstep(0.80, 0.86, r)) * 1.25;
        } else if (uStyle < 3.5) {
          float waveR = 0.68 + 0.10 * sin(a0 * 8.0 + uTime * 8.0 * uSpinDir);
          line = glowLine(r - waveR, 26.0) * 1.25 + glowLine(r - 0.88, 28.0) * 0.7;
          accent = glowLine(r - 0.36, 24.0) * (0.5 + 0.5 * cos(a0 * 12.0 - uTime * 10.0));
        } else if (uStyle < 4.5) {
          float corona = glowLine(r - 0.64, 17.0) * (0.75 + 0.35 * sin(a0 * 5.0 + uTime * 5.0));
          line = corona * 1.3 + glowLine(r - 0.88, 24.0) * 0.65;
          accent = glowLine(r - 0.48, 24.0) * 1.15;
        } else {
          vec2 ap = abs(p);
          float boxOuter = max(ap.x, ap.y);
          float cornerMask = step(0.45, min(ap.x, ap.y));
          line = glowLine(boxOuter - 0.78, 28.0) * (0.35 + 0.85 * cornerMask) +
                 glowLine(boxOuter - 0.44, 30.0) * 0.75;
          accent = (exp(-abs(p.x) * 38.0) + exp(-abs(p.y) * 38.0)) *
                   smoothstep(0.24, 0.30, r) * (1.0 - smoothstep(0.82, 0.88, r));
        }

        float edgeFade = 1.0 - smoothstep(0.92, 1.0, r);
        vec3 col = uPrimaryColor * line * 1.45 + uSecondaryColor * accent * 1.55 +
                   uCoreColor * max(line, accent) * 0.65;
        vec3 outCol = col * uIntensity;
        outCol = outCol / (vec3(1.0) + outCol * 0.22);
        float alpha = clamp((line + accent) * edgeFade * uIntensity, 0.0, 0.94);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(outCol, alpha);
      }
    `,
  });
}

export function createSkyPillarMaterial(noiseTex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uNoise: { value: noiseTex },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uDirection: { value: -1.0 },
      uColorOuter: { value: new THREE.Color('#1d4ed8') },
      uColorMid: { value: new THREE.Color('#f4d382') },
      uColorHot: { value: new THREE.Color('#ffffff') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uDirection;
      uniform vec3 uColorOuter;
      uniform vec3 uColorMid;
      uniform vec3 uColorHot;
      varying vec2 vUv;

      void main() {
        if (uOpacity <= 0.002) discard;
        vec2 uv = vec2(vUv.x * 3.0, vUv.y * 1.8 - uTime * 3.6 * uDirection);
        vec4 n = texture2D(uNoise, uv);
        float verticalFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.74, 1.0, vUv.y));
        float streak = clamp(0.45 + n.b * 0.65 + n.g * 0.35, 0.0, 1.0);
        vec3 col = mix(uColorOuter * 1.2, uColorMid * 1.55, smoothstep(0.22, 0.7, streak));
        col = mix(col, uColorHot * 1.8, smoothstep(0.72, 0.95, streak));
        col = col / (vec3(1.0) + col * 0.24);
        float alpha = clamp(verticalFade * streak * uOpacity, 0.0, 0.92);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}
