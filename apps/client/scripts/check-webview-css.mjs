// Chrome 110 WebView CSS 兼容门禁：扫描 vite build 产物，拦截未降级的 CSS Color 4 / 新语法。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const assetsDir = join(clientRoot, 'dist', 'assets');

const RULES = [
  { token: 'oklch(', label: 'oklch() 未降级（Chrome 111+）' },
  { token: 'oklab(', label: 'oklab() 未降级（Chrome 111+）' },
  { token: 'color-mix(', label: 'color-mix() 未处于 @supports 保护内（Chrome 111+）', allowInSupports: true },
  { token: '@starting-style', label: '@starting-style（Chrome 117+）' },
  { token: 'view-transition', label: 'view-transition（Chrome 111+）' },
  { token: 'text-wrap:balance', label: 'text-wrap: balance（Chrome 114+）' },
  { token: 'text-wrap: balance', label: 'text-wrap: balance（Chrome 114+）' },
];

/**
 * 扫描压缩后的 CSS 文本，只在 `@supports (color: color-mix(...))` 保护块之外报错。
 * 词法阶段正确跳过 CSS 注释与单双引号字符串，避免字符串内的 `{` / `}` / `;` 破坏保护栈，
 * 并在 `;` 与 `}` 处均扫描声明片段，防止分号结尾的违禁属性漏报。
 * @param {string} css
 */
export function analyzeWebviewCss(css) {
  const violations = [];
  const stack = [{ guarded: false }];
  let prelude = '';
  const pushViolation = (rule, index) => {
    violations.push({
      label: rule.label,
      line: lineAt(css, index),
      sample: css.slice(Math.max(0, index - 40), index + 60),
    });
  };
  const scanTokens = (chunk, offset, guarded) => {
    if (!chunk) return;
    for (const rule of RULES) {
      if (guarded && rule.allowInSupports) continue;
      let from = 0;
      for (;;) {
        const found = chunk.indexOf(rule.token, from);
        if (found === -1) break;
        pushViolation(rule, offset + found);
        from = found + rule.token.length;
      }
    }
  };
  let chunkStart = 0;
  let inComment = false;
  let quote = '';
  for (let i = 0; i < css.length; i += 1) {
    const ch = css[i];
    if (inComment) {
      if (ch === '*' && css[i + 1] === '/') {
        inComment = false;
        i += 1;
        chunkStart = i + 1;
      }
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = '';
        chunkStart = i + 1;
      }
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const top = stack[stack.length - 1];
      scanTokens(css.slice(chunkStart, i), chunkStart, Boolean(top.guarded));
      inComment = true;
      i += 1;
      continue;
    }
    if (ch === '\\') {
      prelude += ch;
      if (i + 1 < css.length) {
        prelude += css[i + 1];
        i += 1;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      const top = stack[stack.length - 1];
      scanTokens(css.slice(chunkStart, i), chunkStart, Boolean(top.guarded));
      quote = ch;
      prelude += ch;
      continue;
    }
    if (ch === '{') {
      const top = stack[stack.length - 1];
      const trimmed = prelude.trim();
      const isGuardedSupports =
        /^@supports\b/i.test(trimmed) &&
        !/\bnot\b/i.test(trimmed) &&
        !/\bor\b/i.test(trimmed) &&
        /color-mix\s*\(/i.test(trimmed);
      // 检查 @supports 等块头之外的序言（如 @starting-style）
      if (!isGuardedSupports) {
        scanTokens(css.slice(chunkStart, i), chunkStart, Boolean(top.guarded));
      }
      const guarded = Boolean(top.guarded || isGuardedSupports);
      stack.push({ guarded });
      prelude = '';
      chunkStart = i + 1;
    } else if (ch === '}') {
      const top = stack[stack.length - 1];
      scanTokens(css.slice(chunkStart, i), chunkStart, Boolean(top.guarded));
      if (stack.length > 1) stack.pop();
      prelude = '';
      chunkStart = i + 1;
    } else if (ch === ';') {
      const top = stack[stack.length - 1];
      scanTokens(css.slice(chunkStart, i), chunkStart, Boolean(top.guarded));
      prelude = '';
      chunkStart = i + 1;
    } else {
      prelude += ch;
    }
  }
  if (!inComment && !quote) {
    scanTokens(css.slice(chunkStart), chunkStart, Boolean(stack[stack.length - 1].guarded));
  }
  return violations;
}

function lineAt(text, index) {
  let count = 1;
  for (let i = 0; i < index; i += 1) if (text[i] === '\n') count += 1;
  return count;
}

function main() {
  if (!existsSync(assetsDir)) {
    console.error('[webview-css] 未找到 dist/assets，请先执行 pnpm --filter @js/client build');
    process.exit(2);
  }
  const files = readdirSync(assetsDir).filter((name) => name.endsWith('.css'));
  if (files.length === 0) {
    console.error('[webview-css] dist/assets 下没有 CSS 产物');
    process.exit(2);
  }
  let total = 0;
  for (const name of files) {
    const css = readFileSync(join(assetsDir, name), 'utf8');
    const guardedColorMix = (css.match(/color-mix\s*\(/gi) ?? []).length;
    const violations = analyzeWebviewCss(css);
    total += violations.length;
    for (const item of violations) {
      console.error(`[webview-css] ${name}:${item.line} ${item.label}\n  …${item.sample}…`);
    }
    if (violations.length === 0) {
      console.log(`[webview-css] ${name}: OK（${(css.length / 1024).toFixed(1)} KB，guard 内 color-mix ${guardedColorMix} 处）`);
    }
  }
  if (total > 0) {
    console.error(`[webview-css] 发现 ${total} 处 Chrome 110 WebView 不兼容 CSS`);
    process.exit(1);
  }
  console.log(`[webview-css] 通过：${files.length} 个 CSS 产物均兼容 Chrome 110 WebView`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
