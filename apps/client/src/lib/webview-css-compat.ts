import type { Plugin } from 'vite';

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED_COLORS: Record<string, RgbaColor> = {
  white: { r: 255, g: 255, b: 255, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
};

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function linearToSrgbByte(linear: number): number {
  const clamped = clamp01(linear);
  const encoded =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(clamp01(encoded) * 255);
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0');
}

function formatAlpha(alpha: number): string {
  const rounded = Math.round(clamp01(alpha) * 1000) / 1000;
  return String(rounded);
}

function formatColor(color: RgbaColor): string {
  if (color.a >= 0.9995) {
    return `#${toHexByte(color.r)}${toHexByte(color.g)}${toHexByte(color.b)}`;
  }
  return `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${formatAlpha(color.a)})`;
}

export function oklabToRgba(l: number, a: number, b: number, alpha = 1): RgbaColor {
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;

  const l3 = l_ * l_ * l_;
  const m3 = m_ * m_ * m_;
  const s3 = s_ * s_ * s_;

  const rLin = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const gLin = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bLin = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3;

  return {
    r: linearToSrgbByte(rLin),
    g: linearToSrgbByte(gLin),
    b: linearToSrgbByte(bLin),
    a: clamp01(alpha),
  };
}

/**
 * 将 CSS Color 4 `oklch(L C H [/ A])` 精确转换为 sRGB。
 * 用于兼容 Android 12 系统 WebView (Chromium 110，尚未支持 oklch / oklab)。
 */
export function oklchToRgba(l: number, c: number, hDeg: number, alpha = 1): RgbaColor {
  const hRad = (hDeg * Math.PI) / 180;
  return oklabToRgba(l, c * Math.cos(hRad), c * Math.sin(hRad), alpha);
}

function parsePercentOrNumber(token: string, percentScale = 1): number | null {
  const trimmed = token.trim();
  if (trimmed.endsWith('%')) {
    const n = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(n) ? (n / 100) * percentScale : null;
  }
  const n = Number.parseFloat(trimmed);
  return Number.isFinite(n) ? n : null;
}

function parseOklchExpression(body: string): RgbaColor | null {
  const [coordsPart, alphaPart] = body.split('/');
  if (!coordsPart) return null;
  const tokens = coordsPart.trim().split(/\s+/);
  if (tokens.length < 3) return null;

  const l = parsePercentOrNumber(tokens[0]!, 1);
  const c = parsePercentOrNumber(tokens[1]!, 0.4);
  const hRaw = tokens[2]!.trim().toLowerCase();
  const h = hRaw === 'none' ? 0 : Number.parseFloat(hRaw.replace(/deg$/, ''));

  if (l === null || c === null || !Number.isFinite(h)) return null;

  let alpha = 1;
  if (alphaPart !== undefined) {
    const parsedAlpha = parsePercentOrNumber(alphaPart, 1);
    if (parsedAlpha === null) return null;
    alpha = parsedAlpha;
  }
  return oklchToRgba(l, c, h, alpha);
}

function parseOklabComponent(token: string, percentScale: number): number | null {
  const trimmed = token.trim();
  if (trimmed.toLowerCase() === 'none') return 0;
  return parsePercentOrNumber(trimmed, percentScale);
}

function parseOklabExpression(body: string): RgbaColor | null {
  const [coordsPart, alphaPart] = body.split('/');
  if (!coordsPart) return null;
  const tokens = coordsPart.trim().split(/\s+/);
  if (tokens.length < 3) return null;

  const l = parseOklabComponent(tokens[0]!, 1);
  const a = parseOklabComponent(tokens[1]!, 0.4);
  const b = parseOklabComponent(tokens[2]!, 0.4);
  if (l === null || a === null || b === null) return null;

  let alpha = 1;
  if (alphaPart !== undefined) {
    const parsedAlpha = parsePercentOrNumber(alphaPart, 1);
    if (parsedAlpha === null) return null;
    alpha = parsedAlpha;
  }
  return oklabToRgba(l, a, b, alpha);
}

function parseStaticColor(raw: string): RgbaColor | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed in NAMED_COLORS) {
    return NAMED_COLORS[trimmed]!;
  }
  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = Number.parseInt(hex[0]! + hex[0]!, 16);
      const g = Number.parseInt(hex[1]! + hex[1]!, 16);
      const b = Number.parseInt(hex[2]! + hex[2]!, 16);
      const a = hex.length === 4 ? Number.parseInt(hex[3]! + hex[3]!, 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = Number.parseInt(hex.slice(0, 2), 16);
      const g = Number.parseInt(hex.slice(2, 4), 16);
      const b = Number.parseInt(hex.slice(4, 6), 16);
      const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
      if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
    }
    return null;
  }
  const rgbaMatch = /^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+%?))?\s*\)$/.exec(
    trimmed,
  );
  if (rgbaMatch) {
    const r = Number.parseFloat(rgbaMatch[1]!);
    const g = Number.parseFloat(rgbaMatch[2]!);
    const b = Number.parseFloat(rgbaMatch[3]!);
    const a = rgbaMatch[4] !== undefined ? (parsePercentOrNumber(rgbaMatch[4], 1) ?? 1) : 1;
    if ([r, g, b, a].every(Number.isFinite)) return { r, g, b, a };
  }
  return null;
}

function collectColorVariables(css: string): Map<string, RgbaColor> {
  const vars = new Map<string, RgbaColor>();
  const re = /(--color-[a-z0-9-]+)\s*:\s*([^;{}]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css)) !== null) {
    const name = match[1]!.toLowerCase();
    const parsed = parseStaticColor(match[2]!);
    if (parsed) {
      vars.set(name, parsed);
    }
  }
  return vars;
}

/**
 * 面向 Android 10–12 系统 WebView (Chromium <= 110) 的 Tailwind v4 CSS 向下兼容转换：
 * 1. 将 `oklch(...)` 精确转为 sRGB hex / rgba，避免 `--color-*` 在旧 WebView 失效回退白色；
 * 2. 去掉 `--tw-gradient-position` 与渐变方向里的 `in oklab`，恢复全部 `bg-gradient-to-*` 渐变渲染；
 * 3. 对未包裹在 `@supports (color:color-mix...)` 中的静态 `color-mix(in oklab, <color|var> <pct>%, transparent)` 转为 `rgba(...)`。
 */
export function transformWebviewCss(css: string): string {
  // 1) oklab(...) / oklch(...) -> #rrggbb / rgba(...)
  let out = css.replace(/oklab\(([^()]+)\)/gi, (full, body: string) => {
    const parsed = parseOklabExpression(body);
    return parsed ? formatColor(parsed) : full;
  });
  out = out.replace(/oklch\(([^()]+)\)/gi, (full, body: string) => {
    const parsed = parseOklchExpression(body);
    return parsed ? formatColor(parsed) : full;
  });

  // 2) 移除渐变方向插值空间 `in oklab` / `in oklch`（Chrome 111+ 才支持）
  out = out.replace(
    /(--tw-gradient-position\s*:\s*[^;{}]*?)\s+in\s+okla(?:b|ch)\b/gi,
    '$1',
  );
  out = out.replace(
    /(linear-gradient\(\s*to\s+(?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?)\s+in\s+okla(?:b|ch)\b/gi,
    '$1',
  );

  // 3) 收集静态 --color-* 调色板变量，降级任意未受 @supports 保护的 color-mix(..., transparent)
  const colorVars = collectColorVariables(out);
  out = out.replace(
    /color-mix\(\s*in\s+oklab\s*,\s*(var\((--color-[a-z0-9-]+)\)|#[0-9a-f]{3,8}|white|black)\s+([0-9.]+)%\s*,\s*transparent\s*\)/gi,
    (full, rawColor: string, varName: string | undefined, pctStr: string) => {
      const pct = Number.parseFloat(pctStr);
      if (!Number.isFinite(pct)) return full;
      const base = varName
        ? colorVars.get(varName.toLowerCase()) ?? null
        : parseStaticColor(rawColor);
      if (!base) return full;
      return formatColor({
        r: base.r,
        g: base.g,
        b: base.b,
        a: base.a * (pct / 100),
      });
    },
  );

  return out;
}

export function webviewCssCompatPlugin(): Plugin {
  return {
    name: 'js-webview-css-compat',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && item.fileName.endsWith('.css') && typeof item.source === 'string') {
          item.source = transformWebviewCss(item.source);
        }
      }
    },
  };
}
