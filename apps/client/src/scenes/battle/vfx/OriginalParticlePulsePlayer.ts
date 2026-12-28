import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Texture,
} from 'three';
import type { OriginalBattleParticleTextures } from './ProceduralVfxTextures';

export type OriginalPulseKind =
  | 'blastwave'
  | 'rageSpark'
  | 'baguaRune'
  | 'healOrb'
  | 'energyOrb'
  | 'stunRing';

interface ActivePulse {
  mesh: Mesh;
  mat: ShaderMaterial;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
  spinSpeed: number;
  isGround: boolean;
}

const PULSE_POOL_SIZE = 10;

const ADAPTED_PARTICLE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * 原版 2D 粒子贴图 → 现代国风仙侠画风适配 Shader：
 * 1. 亮度抠像（Luma-key）彻底去除 2013 黑底与硬方框边缘；
 * 2. 径向羽化（Radial feather）柔和过渡边缘，杜绝贴纸感；
 * 3. 保留原版笔触明度结构，重映射到当代武将主/副 HDR 仙侠色板（去除旧版高饱和杂色）；
 * 4. 叠加脉冲高光与柔和消散，与 ACESFilmic + Bloom 管线无缝融合。
 */
const ADAPTED_PARTICLE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform float uProgress;
  uniform float uHdrBoost;
  uniform vec3 uOuterColor;
  uniform vec3 uHotColor;

  varying vec2 vUv;

  void main() {
    vec2 centered = vUv - vec2(0.5);
    float r = length(centered) * 2.0;
    float radialMask = smoothstep(1.0, 0.72, r);
    if (radialMask < 0.005) discard;

    vec4 tex = uHasMap > 0.5 ? texture2D(uMap, vUv) : vec4(vec3(smoothstep(1.0, 0.15, r)), 1.0);
    float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    float lumaAlpha = smoothstep(0.05, 0.28, luma);
    float alphaBase = uHasMap > 0.5 ? max(tex.a * lumaAlpha, smoothstep(0.14, 0.62, luma)) : lumaAlpha;

    float fadeIn = smoothstep(0.0, 0.14, uProgress);
    float fadeOut = 1.0 - smoothstep(0.52, 1.0, uProgress);
    float alpha = alphaBase * radialMask * fadeIn * fadeOut;
    if (alpha < 0.004) discard;

    // 去旧色偏 + 重映射现代双色阶仙侠色板（无 Bloom 直出下柔化高光避免硬边白斑）
    float desatLuma = pow(clamp(luma, 0.0, 1.0), 0.85);
    vec3 graded = mix(uOuterColor, uHotColor, smoothstep(0.22, 0.86, desatLuma));
    vec3 finalRgb = graded * (0.45 + 0.90 * desatLuma) * min(uHdrBoost, 2.2);
    finalRgb = finalRgb / (vec3(1.0) + finalRgb * 0.26);
    finalRgb = clamp(finalRgb, vec3(0.0), vec3(2.4));

    gl_FragColor = vec4(finalRgb, clamp(alpha, 0.0, 1.0));
  }
`;

export class OriginalParticlePulsePlayer {
  public readonly group = new Group();
  private readonly geo = new PlaneGeometry(1, 1);
  private readonly pool: ActivePulse[] = [];
  private cursor = 0;
  private disposed = false;

  constructor(private readonly textures: OriginalBattleParticleTextures) {
    this.group.name = 'original-particle-pulse-layer';
    for (let i = 0; i < PULSE_POOL_SIZE; i += 1) {
      const mat = new ShaderMaterial({
        vertexShader: ADAPTED_PARTICLE_VERT,
        fragmentShader: ADAPTED_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        blending: AdditiveBlending,
        toneMapped: false,
        uniforms: {
          uMap: { value: null },
          uHasMap: { value: 0 },
          uProgress: { value: 1 },
          uHdrBoost: { value: 1.8 },
          uOuterColor: { value: new Color('#38bdf8') },
          uHotColor: { value: new Color('#fef3c7') },
        },
      });
      const mesh = new Mesh(this.geo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 16;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        mat,
        age: 99,
        duration: 0.5,
        startScale: 1,
        endScale: 3,
        spinSpeed: 0,
        isGround: true,
      });
    }
  }

  public spawn(opts: {
    kind: OriginalPulseKind;
    x: number;
    y: number;
    z: number;
    outerHex: string;
    hotHex: string;
    startScale?: number;
    endScale?: number;
    duration?: number;
    hdrBoost?: number;
    spinSpeed?: number;
    isGround?: boolean;
  }): void {
    if (this.disposed) return;
    const tex: Texture | null = this.textures[opts.kind];
    if (!tex) return;

    const slot = this.pool[this.cursor % this.pool.length]!;
    this.cursor = (this.cursor + 1) % this.pool.length;

    slot.age = 0;
    slot.duration = opts.duration ?? 0.55;
    slot.startScale = opts.startScale ?? 1.0;
    slot.endScale = opts.endScale ?? 3.6;
    slot.spinSpeed = opts.spinSpeed ?? (opts.kind === 'baguaRune' ? 1.4 : 0.6);
    slot.isGround = opts.isGround ?? (opts.kind === 'blastwave' || opts.kind === 'baguaRune' || opts.kind === 'stunRing');

    slot.mat.uniforms.uMap!.value = tex;
    slot.mat.uniforms.uHasMap!.value = 1.0;
    slot.mat.uniforms.uProgress!.value = 0.0;
    slot.mat.uniforms.uHdrBoost!.value = opts.hdrBoost ?? 1.9;
    (slot.mat.uniforms.uOuterColor!.value as Color).set(opts.outerHex);
    (slot.mat.uniforms.uHotColor!.value as Color).set(opts.hotHex);

    slot.mesh.position.set(opts.x, opts.y, opts.z);
    if (slot.isGround) {
      slot.mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
    } else {
      slot.mesh.rotation.set(0, 0, Math.random() * Math.PI * 2);
    }
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
  }

  public update(dt: number, cameraQuat?: { x: number; y: number; z: number; w: number }): void {
    if (this.disposed) return;
    for (const slot of this.pool) {
      if (!slot.mesh.visible) continue;
      slot.age += dt;
      if (slot.age >= slot.duration) {
        slot.mesh.visible = false;
        continue;
      }
      const p = Math.min(1, slot.age / slot.duration);
      const easeOut = 1 - (1 - p) * (1 - p);
      const s = slot.startScale + (slot.endScale - slot.startScale) * easeOut;
      slot.mesh.scale.setScalar(s);
      if (slot.isGround) {
        slot.mesh.rotation.z += dt * slot.spinSpeed;
      } else if (cameraQuat) {
        slot.mesh.quaternion.set(cameraQuat.x, cameraQuat.y, cameraQuat.z, cameraQuat.w);
      }
      slot.mat.uniforms.uProgress!.value = p;
    }
  }

  /** 清空当前所有活跃脉冲实例（切换新战报/再战时调用），保持对象池可复用。 */
  public clearActive(): void {
    for (const slot of this.pool) {
      slot.mesh.visible = false;
      slot.age = slot.duration;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const slot of this.pool) {
      slot.mat.dispose();
    }
    this.geo.dispose();
  }
}
