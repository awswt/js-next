import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';

export interface ProceduralTextureSet {
  /** 建筑综合微纹理（琉璃瓦垄 / 汉白玉细腻石纹） */
  palaceBump: CanvasTexture;
  /** 山岩峭壁层理凹凸与表面细节 */
  cliffBump: CanvasTexture;
  /** 青苔石坪微颗粒纹理 */
  terrainBump: CanvasTexture;
  dispose: () => void;
}

function createSeededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makePalaceBumpTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // 琉璃瓦垄 + 雕栏砖石微槽（用于 bumpMap 与 roughnessMap，赋予建筑写实微立体感）
  for (let x = 0; x < size; x += 16) {
    const grad = ctx.createLinearGradient(x, 0, x + 16, 0);
    grad.addColorStop(0, '#4a4a4a');
    grad.addColorStop(0.35, '#d6d6d6');
    grad.addColorStop(0.65, '#f2f2f2');
    grad.addColorStop(1, '#505050');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 16, size);
  }
  // 水平叠瓦接缝
  ctx.fillStyle = 'rgba(30,30,30,0.42)';
  for (let y = 0; y < size; y += 32) {
    ctx.fillRect(0, y, size, 3);
  }
  // 柔和石材大尺度微起伏（移除 2×2 随机像素方块，避免斜视角 dFdx/dFdy 法线导数闪烁成颗粒感）
  const rng = createSeededNoise(20261216);
  for (let i = 0; i < 42; i += 1) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = 14 + rng() * 26;
    const v = Math.floor(118 + rng() * 24);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.16)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeCliffBumpTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);

  const rng = createSeededNoise(881216);
  // 纵向岩柱裂隙 + 横向岩层节理（张家界/仙山峭壁肌理）
  for (let i = 0; i < 65; i += 1) {
    const x = rng() * size;
    const w = 3 + rng() * 14;
    const shade = Math.floor(55 + rng() * 155);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
    ctx.fillRect(x, 0, w, size);
  }
  for (let i = 0; i < 48; i += 1) {
    const y = rng() * size;
    const h = 2 + rng() * 8;
    const shade = Math.floor(35 + rng() * 145);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},0.42)`;
    ctx.fillRect(0, y, size, h);
  }
  // 柔和岩面风化起伏（替代 2×2 随机噪点方块，保留山岩层理同时杜绝颗粒闪烁）
  for (let i = 0; i < 64; i += 1) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = 10 + rng() * 22;
    const v = Math.floor(96 + rng() * 64);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${v},${v},${v},0.18)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(4, 3);
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function makeTerrainBumpTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#848484';
  ctx.fillRect(0, 0, size, size);
  const rng = createSeededNoise(991216);

  // 白玉石板与青苔草地微纹理
  for (let i = 0; i < 3200; i += 1) {
    const px = Math.floor(rng() * size);
    const py = Math.floor(rng() * size);
    const r = 1 + rng() * 3.5;
    const v = Math.floor(85 + rng() * 90);
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 细云纹裂理
  ctx.strokeStyle = 'rgba(220,220,220,0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 28; i += 1) {
    ctx.beginPath();
    const x0 = rng() * size;
    const y0 = rng() * size;
    ctx.moveTo(x0, y0);
    ctx.bezierCurveTo(
      x0 + rng() * 48 - 24,
      y0 + rng() * 32 - 16,
      x0 + rng() * 64 - 32,
      y0 + rng() * 48 - 24,
      x0 + rng() * 80 - 40,
      y0 + rng() * 52 - 26,
    );
    ctx.stroke();
  }

  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

let cachedTextures: ProceduralTextureSet | null = null;

/**
 * 获取共享程序化 PBR 写实微纹理集合（Node/Vitest 无 DOM 时安全返回 null）。
 */
export function getProceduralTextureSet(): ProceduralTextureSet | null {
  if (cachedTextures) return cachedTextures;
  const palaceBump = makePalaceBumpTexture();
  const cliffBump = makeCliffBumpTexture();
  const terrainBump = makeTerrainBumpTexture();
  if (!palaceBump || !cliffBump || !terrainBump) return null;

  cachedTextures = {
    palaceBump,
    cliffBump,
    terrainBump,
    dispose: () => {
      palaceBump.dispose();
      cliffBump.dispose();
      terrainBump.dispose();
      cachedTextures = null;
    },
  };
  return cachedTextures;
}

export function disposeProceduralTextures(): void {
  cachedTextures?.dispose();
}
