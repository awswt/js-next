import { describe, expect, it } from 'vitest';
import { oklabToRgba, oklchToRgba, transformWebviewCss } from '../lib/webview-css-compat';
// @ts-expect-error 构建门禁脚本为纯 ESM (.mjs)，无独立类型声明
import { analyzeWebviewCss } from '../../scripts/check-webview-css.mjs';

describe('webview-css-compat (Android WebView 110 / Tailwind v4 兼容)', () => {
  it('将 oklch() 准确转换为 sRGB 十六进制或 rgba', () => {
    const emerald500 = oklchToRgba(0.696, 0.17, 162.48);
    expect(emerald500.r).toBeLessThan(15);
    expect(emerald500.g).toBeGreaterThan(180);
    expect(emerald500.b).toBeGreaterThan(115);

    const css = `:root{--color-emerald-500:oklch(69.6% .17 162.48);--color-amber-200:oklch(92.4% .12 95.746);--color-fade:oklch(75% .1 180 / 50%)}`;
    const out = transformWebviewCss(css);
    expect(out).not.toContain('oklch(');
    expect(out).toMatch(/--color-emerald-500:#[0-9a-f]{6}/);
    expect(out).toMatch(/--color-amber-200:#[0-9a-f]{6}/);
    expect(out).toMatch(/--color-fade:rgba\(\d+,\d+,\d+,0\.5\)/);
  });

  it('将 Tailwind 任意透明度色生成的 oklab() 转换为 sRGB', () => {
    const red = oklabToRgba(0.627955, 0.224863, 0.125846);
    expect(red.r).toBeGreaterThanOrEqual(254);
    expect(red.g).toBeLessThanOrEqual(1);
    expect(red.b).toBeLessThanOrEqual(1);

    const css =
      '.from-red{--tw-gradient-from:oklab(62.7955% .224863 .125846/.88)}' +
      '.ring-ink{--tw-ring-color:oklab(33.8492% .0879156 .0267507 / 24%)}';
    const out = transformWebviewCss(css);
    expect(out).not.toMatch(/oklab\(/i);
    expect(out).toContain('--tw-gradient-from:rgba(255,0,0,0.88)');
    expect(out).toMatch(/--tw-ring-color:rgba\(\d+,\d+,\d+,0\.24\)/);
  });

  it('移除 --tw-gradient-position 与 linear-gradient 中的 in oklab 后缀', () => {
    const css =
      '.bg-gradient-to-b{--tw-gradient-position:to bottom in oklab;background-image:linear-gradient(var(--tw-gradient-stops))}' +
      '.bg-gradient-to-br{--tw-gradient-position:to bottom right in oklab;background-image:linear-gradient(var(--tw-gradient-stops))}' +
      '.custom{background-image:linear-gradient(to right in oklab, #111, #222)}';
    const out = transformWebviewCss(css);
    expect(out).not.toContain('in oklab');
    expect(out).toContain('--tw-gradient-position:to bottom;');
    expect(out).toContain('--tw-gradient-position:to bottom right;');
    expect(out).toContain('linear-gradient(to right, #111, #222)');
  });

  it('将静态主题色的 color-mix(in oklab, var(--color-*) N%, transparent) 降级为 rgba', () => {
    const css =
      ':root{--color-emerald-500:oklch(69.6% .17 162.48);--color-white:#fff}' +
      '.bg-emerald-500\\/20{background-color:color-mix(in oklab,var(--color-emerald-500) 20%,transparent)}' +
      '.bg-white\\/\\[0\\.08\\]{background-color:color-mix(in oklab,var(--color-white) 8%,transparent)}' +
      '::placeholder{color:color-mix(in oklab,currentcolor 50%,transparent)}';
    const out = transformWebviewCss(css);
    expect(out).toMatch(/\.bg-emerald-500\\\/20\{background-color:rgba\(\d+,\d+,\d+,0\.2\)\}/);
    expect(out).toContain('.bg-white\\/\\[0\\.08\\]{background-color:rgba(255,255,255,0.08)}');
    // 动态 currentcolor 保持不变
    expect(out).toContain('color-mix(in oklab,currentcolor 50%,transparent)');
  });

  it('转换具有幂等性，不会破坏普通 CSS 规则', () => {
    const css =
      ':root{--color-gold-300:#f2d58f}.gold-cta{background:linear-gradient(#faf0d2,#ebd08c 54%,#d5ac56)}';
    expect(transformWebviewCss(css)).toBe(css);
    const complex =
      ':root{--color-amber-200:oklch(92.4% .12 95.746)}.bg-gradient-to-r{--tw-gradient-position:to right in oklab}';
    const once = transformWebviewCss(complex);
    expect(transformWebviewCss(once)).toBe(once);
  });

  it('门禁解析器拦截分号结尾/块中段的未降级声明，同时忽略注释与字符串并防 or 旁路', () => {
    expect(analyzeWebviewCss('.a{color:oklch(0.7 0.1 200);background:red}')).toHaveLength(1);
    expect(analyzeWebviewCss('.a{color:oklch(0.7 0.1 200);}')).toHaveLength(1);
    expect(analyzeWebviewCss('.a{color:oklab(0.7 0.1 0.1);border:0}')).toHaveLength(1);
    expect(analyzeWebviewCss('.a{color:color-mix(in srgb, red 50%, blue);background:red}')).toHaveLength(1);
    expect(analyzeWebviewCss('.a{text-wrap:balance;color:red}')).toHaveLength(1);

    const guarded =
      '@supports (color: color-mix(in lab, red, red)) { .a { content: "}"; color: color-mix(in srgb, red, blue); } }';
    expect(analyzeWebviewCss(guarded)).toHaveLength(0);

    const orBypass =
      '@supports (display: block) or (color: color-mix(in lab, red, red)) { .a { color: color-mix(in srgb, red, blue); } }';
    expect(analyzeWebviewCss(orBypass).length).toBeGreaterThanOrEqual(1);

    const parenNotBypass =
      '@supports (not (color: color-mix(in lab, red, red))) { .a { color: color-mix(in srgb, red, blue); } }';
    expect(analyzeWebviewCss(parenNotBypass).length).toBeGreaterThanOrEqual(1);

    const escapedQuoteSelector =
      ".\\[content\\:\\'x\\'\\]{color:oklch(0.7 0.1 200);}";
    expect(analyzeWebviewCss(escapedQuoteSelector)).toHaveLength(1);

    const inCommentAndString =
      '/* color: oklch(0.5 0.1 100); */ .ok { content: "oklab(0.5 0.1 0.1)"; color: #fff; }';
    expect(analyzeWebviewCss(inCommentAndString)).toHaveLength(0);
  });
});
