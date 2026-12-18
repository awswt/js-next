import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import { getHeroAvatarUrl, getHeroPortraitUrl } from '../../assets/hero-visuals';
import type { BattleUnitFrameState } from './battle-timeline';

const FONT_STACK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';

export interface OverheadDisplayParams {
  unit: BattleUnitFrameState;
  displayHp: number;
  isActing: boolean;
  isTargeted: boolean;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 绘制当代手游极简高对比头顶血条/怒气条（去掉笨重黑箱卡片）。
 */
export function drawOverheadCanvas(
  canvas: HTMLCanvasElement,
  { unit, displayHp, isActing, isTargeted }: OverheadDisplayParams,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!unit.alive) return;

  // 武将名（放大字号与粗黑描边，保证远排 640×360 下清晰可读不发糊）
  ctx.save();
  ctx.font = `900 30px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(4, 8, 18, 0.96)';
  ctx.strokeText(unit.name, w * 0.5, 22);
  ctx.fillStyle = isActing ? '#ffe48a' : isTargeted ? '#ffb4a2' : '#ffffff';
  ctx.fillText(unit.name, w * 0.5, 22);
  ctx.restore();

  const barX = 22;
  const barW = w - 44;
  const hpY = 42;
  const hpH = 15;

  // 血条外框
  traceRoundedRect(ctx, barX - 2, hpY - 2, barW + 4, hpH + 4, 5);
  ctx.fillStyle = 'rgba(4, 8, 18, 0.88)';
  ctx.fill();
  ctx.lineWidth = isActing ? 2.4 : 1.4;
  ctx.strokeStyle = isActing
    ? '#f7d881'
    : isTargeted
      ? '#fb7185'
      : unit.side === 'PLAYER'
        ? 'rgba(99, 214, 184, 0.7)'
        : 'rgba(248, 113, 113, 0.7)';
  ctx.stroke();

  const maxHp = Math.max(1, unit.maxHp);
  const actualRatio = Math.max(0, Math.min(1, unit.hp / maxHp));
  const trailRatio = Math.max(actualRatio, Math.min(1, displayHp / maxHp));

  if (trailRatio > actualRatio + 0.005) {
    traceRoundedRect(ctx, barX, hpY, Math.max(4, barW * trailRatio), hpH, 3);
    ctx.fillStyle = 'rgba(255, 245, 210, 0.9)';
    ctx.fill();
  }

  if (actualRatio > 0) {
    const fillW = Math.max(6, barW * actualRatio);
    const hpGrad = ctx.createLinearGradient(barX, hpY, barX, hpY + hpH);
    if (unit.side === 'PLAYER') {
      hpGrad.addColorStop(0, '#7ef8d6');
      hpGrad.addColorStop(0.55, '#2ec4a6');
      hpGrad.addColorStop(1, '#1a8b78');
    } else {
      hpGrad.addColorStop(0, '#ff9d82');
      hpGrad.addColorStop(0.55, '#e8483c');
      hpGrad.addColorStop(1, '#9e2420');
    }
    traceRoundedRect(ctx, barX, hpY, fillW, hpH, 3);
    ctx.fillStyle = hpGrad;
    ctx.fill();

    // 血条分段刻度线（手游质感）
    ctx.strokeStyle = 'rgba(6, 12, 24, 0.35)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 4; i += 1) {
      const lx = barX + (barW * i) / 4;
      if (lx < barX + fillW) {
        ctx.beginPath();
        ctx.moveTo(lx, hpY);
        ctx.lineTo(lx, hpY + hpH);
        ctx.stroke();
      }
    }
  }

  if (unit.hasShield) {
    traceRoundedRect(ctx, barX - 1, hpY - 1, barW + 2, hpH + 2, 4);
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#67e8f9';
    ctx.stroke();
  }

  // 怒气条
  const rageY = 62;
  const rageH = 8;
  traceRoundedRect(ctx, barX - 1, rageY - 1, barW + 2, rageH + 2, 3);
  ctx.fillStyle = 'rgba(4, 8, 18, 0.85)';
  ctx.fill();

  const rageRatio = Math.max(0, Math.min(1, unit.rage / Math.max(1, unit.maxRage)));
  const fullRage = unit.rage >= unit.maxRage;
  if (rageRatio > 0) {
    const rageW = Math.max(5, barW * rageRatio);
    const rageGrad = ctx.createLinearGradient(barX, rageY, barX + barW, rageY);
    if (fullRage) {
      rageGrad.addColorStop(0, '#f59e0b');
      rageGrad.addColorStop(0.6, '#fde047');
      rageGrad.addColorStop(1, '#ffffff');
    } else {
      rageGrad.addColorStop(0, '#2563eb');
      rageGrad.addColorStop(1, '#60a5fa');
    }
    traceRoundedRect(ctx, barX, rageY, rageW, rageH, 2.5);
    ctx.fillStyle = rageGrad;
    ctx.fill();
  }

  // 状态微标点
  let pipX = barX + 6;
  const pipY = 81;
  const drawPip = (color: string): void => {
    ctx.beginPath();
    ctx.arc(pipX, pipY, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#050a14';
    ctx.stroke();
    pipX += 14;
  };
  if (unit.hasShield) drawPip('#67e8f9');
  if (unit.hasPositiveBuff) drawPip('#facc15');
  if (unit.hasNegativeBuff) drawPip('#c084fc');
  if (unit.isStunned) drawPip('#fde047');
}

/**
 * 绘制 3D 战场悬浮飘字（粗黑描边 + 渐变填充，暴击更大更醒目）。
 */
export function drawFloatingCalloutCanvas(
  canvas: HTMLCanvasElement,
  text: string,
  fillHex: string,
  strokeHex: string,
  emphasize: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.save();
  ctx.font = `900 ${emphasize ? 48 : 36}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = emphasize ? 11 : 8;
  ctx.strokeStyle = strokeHex;
  ctx.strokeText(text, w * 0.5, h * 0.5);

  const grad = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.8);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.35, fillHex);
  grad.addColorStop(1, fillHex);
  ctx.fillStyle = grad;
  ctx.fillText(text, w * 0.5, h * 0.5);
  ctx.restore();
}

/**
 * 把全身二次元立绘加工成带柔边羽化与阵营底部辉光融合的 2.5D 战场卡牌立像贴图。
 */
function buildStylizedStandeeTexture(
  image: HTMLImageElement,
  accentHex: string,
  secondaryHex: string,
): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 320;
  const h = 440;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 裁剪成斜切国风战旗立像轮廓（上部饱满圆弧、两侧微收、底部柔化融入符文台）
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(28, 18);
  ctx.lineTo(w - 28, 18);
  ctx.lineTo(w - 10, 42);
  ctx.lineTo(w - 10, h - 42);
  ctx.lineTo(w - 34, h - 10);
  ctx.lineTo(34, h - 10);
  ctx.lineTo(10, h - 42);
  ctx.lineTo(10, 42);
  ctx.closePath();
  ctx.clip();

  // 背景氛围光渐变
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(0.65, '#172542');
  bg.addColorStop(1, '#090e1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 等比居中裁切绘制立绘（完整保头与上半身战姿）
  const imgRatio = image.width / Math.max(1, image.height);
  const targetRatio = w / h;
  let drawW = w;
  let drawH = h;
  let drawX = 0;
  let drawY = 0;
  if (imgRatio > targetRatio) {
    drawH = h;
    drawW = h * imgRatio;
    drawX = (w - drawW) * 0.5;
  } else {
    drawW = w;
    drawH = w / imgRatio;
    drawY = 0;
  }
  ctx.drawImage(image, drawX, drawY, drawW, drawH);

  // 底部阵营能量辉光与柔和暗角
  const bottomGlow = ctx.createLinearGradient(0, h * 0.68, 0, h);
  bottomGlow.addColorStop(0, 'rgba(0,0,0,0)');
  bottomGlow.addColorStop(0.7, `${accentHex}55`);
  bottomGlow.addColorStop(1, `${secondaryHex}cc`);
  ctx.fillStyle = bottomGlow;
  ctx.fillRect(0, h * 0.68, w, h * 0.32);
  ctx.restore();

  // 外圈精细鎏金切角框线
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(28, 18);
  ctx.lineTo(w - 28, 18);
  ctx.lineTo(w - 10, 42);
  ctx.lineTo(w - 10, h - 42);
  ctx.lineTo(w - 34, h - 10);
  ctx.lineTo(34, h - 10);
  ctx.lineTo(10, h - 42);
  ctx.lineTo(10, 42);
  ctx.closePath();
  ctx.lineWidth = 5;
  const borderGrad = ctx.createLinearGradient(0, 18, 0, h - 10);
  borderGrad.addColorStop(0, '#fff4cf');
  borderGrad.addColorStop(0.5, accentHex);
  borderGrad.addColorStop(1, '#f4d382');
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  // 顶部菱形冠饰
  ctx.fillStyle = '#fff5d6';
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 6);
  ctx.lineTo(w * 0.5 + 14, 18);
  ctx.lineTo(w * 0.5, 30);
  ctx.lineTo(w * 0.5 - 14, 18);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function createFallbackStandeeTexture(
  label: string,
  accentHex: string,
  secondaryHex: string,
): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const w = 256;
  const h = 352;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.35, 16, w * 0.5, h * 0.5, w * 0.8);
  grad.addColorStop(0, accentHex);
  grad.addColorStop(0.55, secondaryHex);
  grad.addColorStop(1, '#10182b');
  ctx.fillStyle = grad;
  traceRoundedRect(ctx, 12, 12, w - 24, h - 24, 22);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#f4d382';
  ctx.stroke();

  const glyph = Array.from(label.trim())[0] ?? '将';
  ctx.font = `800 112px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff4d4';
  ctx.fillText(glyph, w * 0.5, h * 0.52);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export interface BattleTextureManager {
  acquireAvatar: (
    templateId: string,
    label: string,
    accentHex: string,
    secondaryHex: string,
    onLoaded: (texture: Texture) => void,
  ) => Texture | null;
  acquireStandee: (
    templateId: string,
    label: string,
    accentHex: string,
    secondaryHex: string,
    onLoaded: (texture: Texture) => void,
  ) => Texture | null;
  dispose: () => void;
}

export function createBattleTextureManager(): BattleTextureManager {
  const loader = new TextureLoader();
  const fallbacks = new Map<string, Texture>();
  const loadedAvatars = new Map<string, Texture>();
  const loadedStandees = new Map<string, Texture>();
  const pendingAvatars = new Map<string, Array<(texture: Texture) => void>>();
  const pendingStandees = new Map<string, Array<(texture: Texture) => void>>();
  let disposed = false;

  return {
    acquireAvatar(templateId, label, accentHex, secondaryHex, onLoaded) {
      if (disposed) return null;
      const existing = loadedAvatars.get(templateId);
      if (existing) return existing;

      const url = getHeroAvatarUrl(templateId);
      const fallbackKey = `av:${templateId}:${label}:${accentHex}`;
      let fallbackTex = fallbacks.get(fallbackKey);
      if (!fallbackTex) {
        const created = createFallbackStandeeTexture(label, accentHex, secondaryHex);
        if (created) {
          fallbacks.set(fallbackKey, created);
          fallbackTex = created;
        }
      }

      if (!url) return fallbackTex ?? null;

      if (!pendingAvatars.has(templateId)) {
        pendingAvatars.set(templateId, [onLoaded]);
        loader.load(
          url,
          (tex) => {
            if (disposed) {
              tex.dispose();
              return;
            }
            tex.colorSpace = SRGBColorSpace;
            tex.minFilter = LinearFilter;
            tex.magFilter = LinearFilter;
            loadedAvatars.set(templateId, tex);
            const cbs = pendingAvatars.get(templateId) ?? [];
            pendingAvatars.delete(templateId);
            for (const cb of cbs) cb(tex);
          },
          undefined,
          () => {
            pendingAvatars.delete(templateId);
          },
        );
      } else {
        pendingAvatars.get(templateId)?.push(onLoaded);
      }
      return fallbackTex ?? null;
    },

    acquireStandee(templateId, label, accentHex, secondaryHex, onLoaded) {
      if (disposed) return null;
      const cacheKey = `${templateId}:${accentHex}`;
      const existing = loadedStandees.get(cacheKey);
      if (existing) return existing;

      const fallbackKey = `st:${cacheKey}:${label}`;
      let fallbackTex = fallbacks.get(fallbackKey);
      if (!fallbackTex) {
        const created = createFallbackStandeeTexture(label, accentHex, secondaryHex);
        if (created) {
          fallbacks.set(fallbackKey, created);
          fallbackTex = created;
        }
      }

      const portraitUrl = getHeroPortraitUrl(templateId);
      if (typeof Image === 'undefined' || !portraitUrl) return fallbackTex ?? null;

      if (!pendingStandees.has(cacheKey)) {
        pendingStandees.set(cacheKey, [onLoaded]);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (disposed) return;
          const standeeTex = buildStylizedStandeeTexture(img, accentHex, secondaryHex);
          const cbs = pendingStandees.get(cacheKey) ?? [];
          pendingStandees.delete(cacheKey);
          if (standeeTex) {
            loadedStandees.set(cacheKey, standeeTex);
            for (const cb of cbs) cb(standeeTex);
          }
        };
        img.onerror = () => {
          pendingStandees.delete(cacheKey);
        };
        img.src = portraitUrl;
      } else {
        pendingStandees.get(cacheKey)?.push(onLoaded);
      }

      return fallbackTex ?? null;
    },

    dispose() {
      disposed = true;
      pendingAvatars.clear();
      pendingStandees.clear();
      for (const tex of loadedAvatars.values()) tex.dispose();
      for (const tex of loadedStandees.values()) tex.dispose();
      for (const tex of fallbacks.values()) tex.dispose();
      loadedAvatars.clear();
      loadedStandees.clear();
      fallbacks.clear();
    },
  };
}
