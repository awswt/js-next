import { useEffect, useRef } from 'react';

export interface HeroBackdropCanvasProps {
  accentHex: string;
  secondaryHex: string;
  particleHex: string;
}

interface StarMote {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  phase: number;
  isDiamond: boolean;
  tintSecondary: boolean;
}

/**
 * 原神风角色舞台动态星轨与元素光尘画布（Canvas 2D 60fps）：
 * - 零额外 WebGL Context，与底层 3D 浮空主城零显存争抢
 * - 绘制缓慢旋转的细金星轨圆环、八卦/星芒刻度与柔和浮游元素光尘
 * - 自动适配 DPR 与窗口尺寸，尊重 prefers-reduced-motion
 */
export function HeroBackdropCanvas({
  accentHex,
  secondaryHex,
  particleHex,
}: HeroBackdropCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const colorsRef = useRef({ accentHex, secondaryHex, particleHex });
  colorsRef.current = { accentHex, secondaryHex, particleHex };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 1;
    let height = 1;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const motes: StarMote[] = Array.from({ length: 54 }, (_, i) => ({
      x: ((i * 73.13) % 100) / 100,
      y: ((i * 41.79 + 19) % 100) / 100,
      r: 1.1 + (i % 4) * 0.75,
      vx: ((i % 7) - 3) * 0.00008,
      vy: -0.00018 - (i % 5) * 0.00009,
      phase: i * 0.91,
      isDiamond: i % 4 === 0,
      tintSecondary: i % 3 === 0,
    }));

    let rafId = 0;
    const startTime = performance.now();

    const draw = (now: number) => {
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const { accentHex: accent, secondaryHex: secondary, particleHex: particle } = colorsRef.current;

      ctx.clearRect(0, 0, width, height);

      // 中央偏左的精致星轨圆阵（烘托角色轮廓）
      const cx = width * 0.5;
      const cy = height * 0.49;
      const baseRadius = Math.min(width, height) * 0.34;

      ctx.save();
      ctx.translate(cx, cy);

      // 外圈星轨细环
      ctx.rotate(t * 0.055);
      ctx.strokeStyle = `${accent}36`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
      ctx.stroke();

      // 8 枚星轨菱形刻度
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        const px = Math.cos(a) * baseRadius;
        const py = Math.sin(a) * baseRadius;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(a + Math.PI / 4);
        ctx.fillStyle = i % 2 === 0 ? `${accent}aa` : `${secondary}88`;
        const s = i % 2 === 0 ? 4.2 : 2.6;
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
        ctx.restore();
      }

      // 内圈虚线星盘（反向慢转）
      ctx.rotate(-t * 0.13);
      ctx.setLineDash([4, 10]);
      ctx.strokeStyle = `${secondary}38`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 精致内菱星芒
      ctx.strokeStyle = `${accent}22`;
      ctx.beginPath();
      const innerR = baseRadius * 0.62;
      ctx.moveTo(0, -innerR);
      ctx.lineTo(innerR, 0);
      ctx.lineTo(0, innerR);
      ctx.lineTo(-innerR, 0);
      ctx.closePath();
      ctx.stroke();

      ctx.restore();

      // 浮游元素光尘与四角星芒
      for (const m of motes) {
        if (!reducedMotion) {
          m.x = (m.x + m.vx + 1) % 1;
          m.y = m.y + m.vy;
          if (m.y < -0.04) m.y = 1.04;
        }
        const px = m.x * width;
        const py = m.y * height;
        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.1 + m.phase));

        ctx.save();
        ctx.globalAlpha = twinkle * 0.78;
        ctx.fillStyle = m.tintSecondary ? secondary : particle;

        if (m.isDiamond) {
          const s = m.r * 2.4;
          ctx.beginPath();
          ctx.moveTo(px, py - s);
          ctx.lineTo(px + s * 0.55, py);
          ctx.lineTo(px, py + s);
          ctx.lineTo(px - s * 0.55, py);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, m.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener('resize', resize);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
