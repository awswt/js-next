#!/usr/bin/env node
/**
 * P1-6 GLB 现代压缩正式脚本（封装 @gltf-transform/cli 4.5.1）
 *
 * 输入：AssetRipper 从原版 APK 3D 包导出的 `.glb`（默认 raw_assets/glb_src/，可用 --in 覆盖）
 * 处理：对每个 `.glb` 调用 `gltf-transform optimize <in> <out> --texture-compress webp --compress meshopt`
 *       （等价于 REVERSE_ENGINEERING.md Step 4 的官方命令；额外 `--simplify false` 以保留原版骨骼权重与轮廓，
 *         需要减面时可加 `--simplify true`）。保持目录层级，写入 apps/client/public/assets/models/，
 *       并在输出根目录写入 `models-manifest.json`（字段与 convert_assets.py 的 manifest.json 条目同构）。
 *
 * 零输入时：不报错退出，打印 NOTICE 并写出空清单（models-manifest.json，count=0），
 *          让后续 AssetRipper 导出产物落地后直接重跑即可，不阻塞 Phase 2 启动。
 *
 * 用法：
 *   node tools/extractor/optimize_glb.mjs
 *   node tools/extractor/optimize_glb.mjs --in raw_assets/glb_src --out apps/client/public/assets/models --simplify true
 *   node tools/extractor/optimize_glb.mjs --dry-run            # 只打印将执行的命令
 *   node tools/extractor/optimize_glb.mjs --check              # 检查 CLI 是否可用
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../..'); // js-next
const PROJECT_ROOT = resolve(REPO_ROOT, '..'); // E:\google\workspace\js

function parseArgs(argv) {
  const opts = {
    inDir: join(PROJECT_ROOT, 'raw_assets', 'glb_src'),
    outDir: join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'models'),
    textureCompress: 'webp',
    compress: 'meshopt',
    simplify: 'false',
    dryRun: false,
    check: false,
    recursive: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[i + 1];
      if (v === undefined) throw new Error(`参数 ${a} 缺少取值`);
      i += 1;
      return v;
    };
    if (a === '--in') opts.inDir = resolve(next());
    else if (a === '--out') opts.outDir = resolve(next());
    else if (a === '--texture-compress') opts.textureCompress = next();
    else if (a === '--compress') opts.compress = next();
    else if (a === '--simplify') opts.simplify = next();
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--no-recursive') opts.recursive = false;
    else if (a === '--help' || a === '-h') {
      console.log('用法: node tools/extractor/optimize_glb.mjs [--in DIR] [--out DIR] [--texture-compress webp] [--compress meshopt] [--simplify false|true] [--dry-run] [--check]');
      process.exit(0);
    } else {
      throw new Error(`未知参数: ${a}`);
    }
  }
  return opts;
}

/** 解析当前仓库可用的 gltf-transform CLI（优先本地 node_modules/.bin，其次 PATH）。 */
function resolveCli() {
  const binDir = join(REPO_ROOT, 'node_modules', '.bin');
  const candidates =
    process.platform === 'win32'
      ? [join(binDir, 'gltf-transform.cmd'), join(binDir, 'gltf-transform.exe')]
      : [join(binDir, 'gltf-transform')];
  for (const c of candidates) if (existsSync(c)) return c;
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['gltf-transform'], { encoding: 'utf8' });
  if (which.status === 0) {
    const first = which.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first) return first;
  }
  return null;
}

function walkGlb(dir, recursive) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = join(cur, ent.name);
      if (ent.isDirectory()) {
        if (recursive) stack.push(full);
      } else if (ent.isFile() && extname(ent.name).toLowerCase() === '.glb') {
        out.push(full);
      }
    }
  }
  return out.sort();
}

function runCli(cli, args, opts) {
  const printable = [cli, ...args].map((s) => (/\s/.test(s) ? `"${s}"` : s)).join(' ');
  if (opts.dryRun) {
    console.log(`[dry-run] ${printable}`);
    return { status: 0, stdout: '', stderr: '' };
  }
  return spawnSync(cli, args, { encoding: 'utf8', shell: process.platform === 'win32' && /\.cmd$/i.test(cli), windowsHide: true });
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cli = resolveCli();
  if (opts.check) {
    if (!cli) {
      console.error('[optimize_glb] ❌ 未找到 gltf-transform CLI：请在 js-next/ 下执行 pnpm install（@gltf-transform/cli 已在 devDependencies）');
      process.exit(1);
    }
    const r = runCli(cli, ['--version'], { ...opts, dryRun: false });
    console.log(`[optimize_glb] CLI: ${cli}  version: ${(r.stdout || '').trim() || '(unknown)'}`);
    process.exit(r.status === 0 ? 0 : 1);
  }
  if (!cli && !opts.dryRun) {
    console.error('[optimize_glb] ❌ 未找到 gltf-transform CLI：请在 js-next/ 下执行 pnpm install');
    process.exit(1);
  }

  const inputs = existsSync(opts.inDir) ? walkGlb(opts.inDir, opts.recursive) : [];
  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    generator: 'tools/extractor/optimize_glb.mjs',
    note: 'AssetRipper 导出的 .glb 经 gltf-transform optimize 压缩后的模型清单；当前为零输入的空清单时，前端 AssetsRegistry 将回退到程序化 PBR 模型（决策 D8）。',
    pipeline: {
      tool: '@gltf-transform/cli',
      command: `gltf-transform optimize <in> <out> --texture-compress ${opts.textureCompress} --compress ${opts.compress} --simplify ${opts.simplify}`,
      textureCompress: opts.textureCompress,
      compress: opts.compress,
      simplify: opts.simplify,
    },
    inputDir: relative(PROJECT_ROOT, opts.inDir) || '.',
    outputDir: relative(REPO_ROOT, opts.outDir) || '.',
    counts: { processed: 0, failed: 0 },
    models: [],
    failures: [],
  };

  if (inputs.length === 0) {
    if (!opts.dryRun) {
      mkdirSync(opts.outDir, { recursive: true });
      writeFileSync(join(opts.outDir, 'models-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    }
    console.log(`[optimize_glb] NOTICE: 输入目录 ${opts.inDir} 下没有 .glb 文件（AssetRipper 尚未导出 3D 模型）。`);
    console.log(`[optimize_glb] 已写出空清单 ${join(opts.outDir, 'models-manifest.json')}；导出后直接重跑本脚本即可。`);
    return;
  }

  for (const src of inputs) {
    const rel = relative(opts.inDir, src);
    const dest = join(opts.outDir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    const args = [
      'optimize',
      src,
      dest,
      '--texture-compress',
      opts.textureCompress,
      '--compress',
      opts.compress,
      '--simplify',
      opts.simplify,
    ];
    const r = runCli(cli, args, opts);
    if (r.status === 0) {
      const bytes = opts.dryRun ? 0 : statSync(dest).size;
      manifest.models.push({
        id: `models/${rel.split('\\').join('/')}`,
        name: rel.replace(/\\/g, '/').replace(/\.glb$/i, ''),
        path: `models/${rel.split('\\').join('/')}`,
        format: 'glb',
        bytes,
        source: relative(PROJECT_ROOT, src).replace(/\\/g, '/'),
      });
      console.log(`[optimize_glb] ✓ ${rel} → ${dest} (${bytes} bytes)`);
    } else {
      manifest.failures.push({ source: rel, error: (r.stderr || r.stdout || `exit ${r.status}`).trim().slice(-500) });
      console.error(`[optimize_glb] ✗ ${rel}: exit ${r.status}`);
    }
  }
  manifest.counts.processed = manifest.models.length;
  manifest.counts.failed = manifest.failures.length;
  manifest.counts.bytes = manifest.models.reduce((s, m) => s + m.bytes, 0);
  if (!opts.dryRun) {
    writeFileSync(join(opts.outDir, 'models-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }
  console.log(`[optimize_glb] done: processed=${manifest.counts.processed} failed=${manifest.counts.failed} bytes=${manifest.counts.bytes ?? 0}`);
  if (manifest.failures.length) process.exit(1);
}

main();
