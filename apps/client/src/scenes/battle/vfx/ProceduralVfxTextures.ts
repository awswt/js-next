import * as THREE from 'three';
import { resolvePublicAssetUrl } from '../../../net/endpoints';

/**
 * 启动一次性烘焙的无缝程序化 VFX 贴图套件（零外网贴图请求，全场景共享）。
 * 移动端采用轻量化尺寸（192/128）以保证首帧瞬开与流畅帧率。
 */

function hash2(ix: number, iy: number, seed: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967295;
}

function periodicNoise(x: number, y: number, px: number, py: number, seed: number): number {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);

  const x0 = ((fx % px) + px) % px;
  const x1 = (x0 + 1) % px;
  const y0 = ((fy % py) + py) % py;
  const y1 = (y0 + 1) % py;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function periodicFbm(
  u: number,
  v: number,
  basePx: number,
  basePy: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePx;
  let py = basePy;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * periodicNoise(u * px, v * py, px, py, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

function periodicVoronoiEdge(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);

  let d1 = 10;
  let d2 = 10;
  for (let oy = -1; oy <= 1; oy += 1) {
    for (let ox = -1; ox <= 1; ox += 1) {
      const cx = (((ix + ox) % px) + px) % px;
      const cy = (((iy + oy) % py) + py) % py;
      const rx = hash2(cx, cy, seed);
      const ry = hash2(cx, cy, seed + 17);
      const dx = ix + ox + rx - x;
      const dy = iy + oy + ry - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  return Math.max(0, Math.min(1, 1.0 - (d2 - d1) * 2.5));
}

function finalizeDataTexture(
  data: Uint8Array,
  size: number,
  wrap: THREE.Wrapping,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createVfxNoiseAtlas(size = 192): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const wx = periodicFbm(u, v, 4, 4, 3, 11) - 0.5;
      const wy = periodicFbm(u, v, 4, 4, 3, 29) - 0.5;

      const rVal = periodicFbm(u + wx * 0.26, v + wy * 0.26, 5, 5, 3, 47);
      const gWarp = (periodicFbm(u, v, 3, 8, 2, 71) - 0.5) * 0.15;
      const gVal = periodicFbm(u + gWarp * 0.4, v + gWarp * 0.15, 3, 10, 3, 103);
      // 降低高频噪声采样频率（24→12），消除直出高光下亚像素雪花/颗粒噪点
      const bRaw = periodicFbm(u, v + wy * 0.08, 4, 12, 3, 157);
      const bVal = Math.max(0, Math.min(1, (bRaw - 0.25) * 1.95));
      const aVal = periodicVoronoiEdge(u + wx * 0.08, v + wy * 0.08, 6, 6, 211);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(rVal * 255);
      data[idx + 1] = Math.round(gVal * 255);
      data[idx + 2] = Math.round(bVal * 255);
      data[idx + 3] = Math.round(aVal * 255);
    }
  }
  return finalizeDataTexture(data, size, THREE.RepeatWrapping);
}

export function createFlowmapTexture(size = 128): THREE.DataTexture {
  const psi = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      psi[y * size + x] = periodicFbm(x / size, v, 4, 4, 3, 521);
    }
  }

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dPsiDx = (psi[y * size + xp]! - psi[y * size + xm]!) * size * 0.14;
      const dPsiDy = (psi[yp * size + x]! - psi[ym * size + x]!) * size * 0.14;

      const vx = Math.max(-1, Math.min(1, dPsiDy));
      const vy = Math.max(-1, Math.min(1, -dPsiDx));
      const mag = Math.min(1, Math.sqrt(vx * vx + vy * vy));

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((vx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((vy * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round(mag * 255);
      data[idx + 3] = Math.round((psi[y * size + x] ?? 0) * 255);
    }
  }
  return finalizeDataTexture(data, size, THREE.RepeatWrapping);
}

export function createStarGlintTexture(size = 96): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x += 1) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const r = Math.sqrt(nx * nx + ny * ny);
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);

      const core = Math.exp(-r * r * 26.0);
      const spikeX = Math.exp(-ay * 16.0) * Math.max(0, 1.0 - ax * 1.04);
      const spikeY = Math.exp(-ax * 16.0) * Math.max(0, 1.0 - ay * 1.04);
      const spikes = Math.pow(Math.max(0.0001, Math.max(spikeX, spikeY)), 1.35) * 0.94;
      const halo = Math.exp(-r * r * 6.0) * 0.34 * Math.max(0, 1.0 - r);
      const edgeFade = Math.max(0, Math.min(1, (1.0 - r) * 4.5));

      const intensity = Math.max(0, Math.min(1, (core + spikes + halo) * edgeFade));
      const val = Math.round(intensity * 255);

      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = val;
    }
  }
  return finalizeDataTexture(data, size, THREE.ClampToEdgeWrapping);
}

export interface OriginalBattleParticleTextures {
  blastwave: THREE.Texture | null;
  energyOrb: THREE.Texture | null;
  colorFlare: THREE.Texture | null;
  iceShard: THREE.Texture | null;
  starLight: THREE.Texture | null;
  stunRing: THREE.Texture | null;
  skyBeam: THREE.Texture | null;
  rageSpark: THREE.Texture | null;
  healOrb: THREE.Texture | null;
  baguaRune: THREE.Texture | null;
}

export interface VfxTextureAtlas {
  noise: THREE.DataTexture;
  flowmap: THREE.DataTexture;
  starGlint: THREE.DataTexture;
  originalParticles: OriginalBattleParticleTextures;
  dispose: () => void;
}

const ORIGINAL_PARTICLE_URLS: Record<keyof OriginalBattleParticleTextures, string> = {
  blastwave: '/assets/vfx/original_particles/blastwave.webp',
  energyOrb: '/assets/vfx/original_particles/energy_orb.webp',
  colorFlare: '/assets/vfx/original_particles/color_flare.webp',
  iceShard: '/assets/vfx/original_particles/ice_shard.webp',
  starLight: '/assets/vfx/original_particles/star_light.webp',
  stunRing: '/assets/vfx/original_particles/stun_ring.webp',
  skyBeam: '/assets/vfx/original_particles/sky_beam.webp',
  rageSpark: '/assets/vfx/original_particles/rage_spark.webp',
  healOrb: '/assets/vfx/original_particles/heal_orb.webp',
  baguaRune: '/assets/vfx/original_particles/bagua_rune.webp',
};

export function createVfxTextureAtlas(
  onOriginalParticleReady?: (key: keyof OriginalBattleParticleTextures, tex: THREE.Texture) => void,
): VfxTextureAtlas {
  const noise = createVfxNoiseAtlas(192);
  const flowmap = createFlowmapTexture(128);
  const starGlint = createStarGlintTexture(96);

  const originalParticles: OriginalBattleParticleTextures = {
    blastwave: null,
    energyOrb: null,
    colorFlare: null,
    iceShard: null,
    starLight: null,
    stunRing: null,
    skyBeam: null,
    rageSpark: null,
    healOrb: null,
    baguaRune: null,
  };

  let disposed = false;
  const canLoadBrowserImages = typeof window !== 'undefined' && typeof Image !== 'undefined';
  if (canLoadBrowserImages) {
    const loader = new THREE.TextureLoader();
    (Object.keys(ORIGINAL_PARTICLE_URLS) as Array<keyof OriginalBattleParticleTextures>).forEach((key) => {
      const url = resolvePublicAssetUrl(ORIGINAL_PARTICLE_URLS[key]);
      loader.load(
        url,
        (tex) => {
          if (disposed) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.needsUpdate = true;
          originalParticles[key] = tex;
          onOriginalParticleReady?.(key, tex);
        },
        undefined,
        () => {
          // 离线/单测回退：保持 null，调用方继续使用程序化贴图兜底
        },
      );
    });
  }

  return {
    noise,
    flowmap,
    starGlint,
    originalParticles,
    dispose() {
      disposed = true;
      noise.dispose();
      flowmap.dispose();
      starGlint.dispose();
      for (const tex of Object.values(originalParticles)) {
        tex?.dispose();
      }
    },
  };
}
