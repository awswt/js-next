import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import { getHeroAvatarUrl } from '../../assets/hero-visuals';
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
 * 绘制单位头顶名牌 + 血条 + 怒气条 + 状态灯（全本地 Canvas2D 绘制，零外部字体请求）。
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

  if (!unit.alive) {
    // 阵亡单位仅保留极淡半透明名称标记
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.font = `600 21px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#9aa6ba';
    ctx.fillText(`${unit.name} · 阵亡`, w * 0.5, h * 0.56);
    ctx.restore();
    return;
  }

  const cardX = 16;
  const cardY = 8;
  const cardW = w - 32;
  const cardH = h - 16;
  const radius = 14;

  // 轻雾墨蓝底托
  ctx.save();
  traceRoundedRect(ctx, cardX, cardY, cardW, cardH, radius);
  ctx.fillStyle = isActing
    ? 'rgba(26, 39, 64, 0.86)'
    : isTargeted
      ? 'rgba(56, 25, 32, 0.82)'
      : 'rgba(13, 21, 36, 0.72)';
  ctx.fill();

  ctx.lineWidth = isActing ? 3 : 1.5;
  ctx.strokeStyle = isActing
    ? '#f4d382'
    : isTargeted
      ? '#f27c68'
      : unit.side === 'PLAYER'
        ? 'rgba(99, 214, 184, 0.52)'
        : 'rgba(242, 124, 104, 0.52)';
  ctx.stroke();
  ctx.restore();

  // 武将名
  ctx.font = `700 22px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#09101d';
  ctx.fillText(unit.name, w * 0.5 + 1, 29);
  ctx.fillStyle = isActing ? '#ffe7a6' : '#f4efe2';
  ctx.fillText(unit.name, w * 0.5, 28);

  // 血条轨道
  const barX = 30;
  const barW = w - 60;
  const hpY = 47;
  const hpH = 14;

  traceRoundedRect(ctx, barX, hpY, barW, hpH, 6);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.9)';
  ctx.fill();

  const maxHp = Math.max(1, unit.maxHp);
  const actualRatio = Math.max(0, Math.min(1, unit.hp / maxHp));
  const trailRatio = Math.max(actualRatio, Math.min(1, displayHp / maxHp));

  // 缓动白金残影血条
  if (trailRatio > actualRatio + 0.005) {
    traceRoundedRect(ctx, barX + 1, hpY + 1, Math.max(4, (barW - 2) * trailRatio), hpH - 2, 5);
    ctx.fillStyle = 'rgba(255, 240, 205, 0.78)';
    ctx.fill();
  }

  // 主血条填充：我方青玉翠绿，敌方朱砂赤红
  if (actualRatio > 0) {
    const fillW = Math.max(6, (barW - 2) * actualRatio);
    const hpGrad = ctx.createLinearGradient(barX, hpY, barX + barW, hpY);
    if (unit.side === 'PLAYER') {
      hpGrad.addColorStop(0, '#3ab59c');
      hpGrad.addColorStop(1, '#7cf2ce');
    } else {
      hpGrad.addColorStop(0, '#c84237');
      hpGrad.addColorStop(1, '#ff8e72');
    }
    traceRoundedRect(ctx, barX + 1, hpY + 1, fillW, hpH - 2, 5);
    ctx.fillStyle = hpGrad;
    ctx.fill();
  }

  // 护盾覆层高光条
  if (unit.hasShield) {
    traceRoundedRect(ctx, barX, hpY, barW, hpH, 6);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#6ce8ff';
    ctx.stroke();
  }

  // 怒气条
  const rageY = 66;
  const rageH = 8;
  traceRoundedRect(ctx, barX, rageY, barW, rageH, 4);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.85)';
  ctx.fill();

  const rageRatio = Math.max(0, Math.min(1, unit.rage / Math.max(1, unit.maxRage)));
  const fullRage = unit.rage >= unit.maxRage;
  if (rageRatio > 0) {
    const rageW = Math.max(5, (barW - 2) * rageRatio);
    const rageGrad = ctx.createLinearGradient(barX, rageY, barX + barW, rageY);
    if (fullRage) {
      rageGrad.addColorStop(0, '#f0b84a');
      rageGrad.addColorStop(1, '#fff3b8');
    } else {
      rageGrad.addColorStop(0, '#3e84d6');
      rageGrad.addColorStop(1, '#79c8ff');
    }
    traceRoundedRect(ctx, barX + 1, rageY + 1, rageW, rageH - 2, 3);
    ctx.fillStyle = rageGrad;
    ctx.fill();
  }

  // 精简状态点（增益金/减益紫/眩晕黄星）
  let pipX = barX + 6;
  const pipY = 82;
  const drawPip = (color: string): void => {
    ctx.beginPath();
    ctx.arc(pipX, pipY, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    pipX += 13;
  };
  if (unit.hasShield) drawPip('#6ce8ff');
  if (unit.hasPositiveBuff) drawPip('#f4d382');
  if (unit.hasNegativeBuff) drawPip('#b97cff');
  if (unit.isStunned) drawPip('#ffe159');
}

/**
 * 绘制 3D 战场悬浮飘字（普攻、暴击、格挡、闪避、治疗、持续伤害、眩晕）。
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
  ctx.font = `${emphasize ? 900 : 800} ${emphasize ? 44 : 34}px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = emphasize ? 9 : 7;
  ctx.strokeStyle = strokeHex;
  ctx.strokeText(text, w * 0.5, h * 0.5);

  ctx.fillStyle = fillHex;
  ctx.fillText(text, w * 0.5, h * 0.5);
  ctx.restore();
}

/**
 * 绘制加载失败或加载过程中的英雄纯色/纹章回退头像纹理（禁止崩溃）。
 */
export function createFallbackAvatarTexture(
  label: string,
  accentHex: string,
  secondaryHex: string,
): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(size * 0.5, size * 0.36, 12, size * 0.5, size * 0.5, size * 0.62);
  grad.addColorStop(0, accentHex);
  grad.addColorStop(0.6, secondaryHex);
  grad.addColorStop(1, '#162034');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // 内部鎏金菱纹边框
  ctx.strokeStyle = 'rgba(244, 211, 130, 0.72)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.43, 0, Math.PI * 2);
  ctx.stroke();

  const glyph = Array.from(label.trim())[0] ?? '将';
  ctx.font = `700 108px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10, 16, 28, 0.6)';
  ctx.fillText(glyph, size * 0.5 + 3, size * 0.54 + 3);
  ctx.fillStyle = '#fff3d2';
  ctx.fillText(glyph, size * 0.5, size * 0.54);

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
  dispose: () => void;
}

/**
 * 战场纹理生命周期管理器：
 * - 按模板缓存并安全加载头像（TextureLoader 加载失败时自动回退纯色纹章，绝不抛异常）；
 * - 场景真正卸载时统一 dispose 全部纹理。
 */
export function createBattleTextureManager(): BattleTextureManager {
  const loader = new TextureLoader();
  const fallbacks = new Map<string, Texture>();
  const loaded = new Map<string, Texture>();
  const pendingCallbacks = new Map<string, Array<(texture: Texture) => void>>();
  let disposed = false;

  return {
    acquireAvatar(templateId, label, accentHex, secondaryHex, onLoaded) {
      if (disposed) return null;

      const existing = loaded.get(templateId);
      if (existing) {
        return existing;
      }

      const url = getHeroAvatarUrl(templateId);
      const fallbackKey = `${templateId}:${label}:${accentHex}`;
      let fallbackTex = fallbacks.get(fallbackKey);
      if (!fallbackTex) {
        const created = createFallbackAvatarTexture(label, accentHex, secondaryHex);
        if (created) {
          fallbacks.set(fallbackKey, created);
          fallbackTex = created;
        }
      }

      if (!pendingCallbacks.has(templateId)) {
        pendingCallbacks.set(templateId, [onLoaded]);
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
            tex.wrapS = ClampToEdgeWrapping;
            tex.wrapT = ClampToEdgeWrapping;
            tex.needsUpdate = true;
            loaded.set(templateId, tex);
            const cbs = pendingCallbacks.get(templateId) ?? [];
            pendingCallbacks.delete(templateId);
            for (const cb of cbs) cb(tex);
          },
          undefined,
          () => {
            // 加载失败静默回退到纯色纹章纹理，绝不崩溃
            pendingCallbacks.delete(templateId);
          },
        );
      } else {
        pendingCallbacks.get(templateId)?.push(onLoaded);
      }

      return fallbackTex ?? null;
    },

    dispose() {
      disposed = true;
      pendingCallbacks.clear();
      for (const tex of loaded.values()) tex.dispose();
      for (const tex of fallbacks.values()) tex.dispose();
      loaded.clear();
      fallbacks.clear();
    },
  };
}
