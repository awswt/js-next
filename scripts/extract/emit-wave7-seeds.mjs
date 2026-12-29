#!/usr/bin/env node
// scripts/extract/emit-wave7-seeds.mjs
// 阶段 7 原版配置种子一键生成脚本（零外部依赖：仅使用 Node 内置 node:zlib / node:fs / node:path / node:url）。
// 内嵌数据由 clean_device（按 C# ProtoMember tag 与 DataFormat 从原始 .bytes 重新解码并交叉核验后的真值）打包压缩而成。
//
// 用法（在仓库根目录执行）：
//   node scripts/extract/emit-wave7-seeds.mjs                            # 生成全部 11 个种子到 data/tables/seed
//   node scripts/extract/emit-wave7-seeds.mjs --only=wave7-cooldowns.json # 只生成指定种子（文件名必须在白名单内）
//   node scripts/extract/emit-wave7-seeds.mjs --out-dir=<目录>             # 输出到自定义目录（用于测试或隔离验证）
import { inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAYLOAD_B64 = [
  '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'
].join('');

const EXPECTED_FILES = [
  'wave7-anti-addiction.json',
  'wave7-club-groupon.json',
  'wave7-cooldowns.json',
  'wave7-craft-bet.json',
  'wave7-draft-duel.json',
  'wave7-formation-core.json',
  'wave7-inspect-lookup.json',
  'wave7-meditation.json',
  'wave7-simple-shops.json',
  'wave7-teamfight-points.json',
  'wave7-wood-war.json',
];

function parseArgs(argv) {
  const opts = { only: null, outDir: null };
  for (const arg of argv) {
    if (arg.startsWith('--only=')) opts.only = arg.slice('--only='.length).trim();
    else if (arg.startsWith('--out-dir=')) opts.outDir = arg.slice('--out-dir='.length).trim();
    else throw new Error(`未知参数：${arg}（支持 --only=<文件名> 与 --out-dir=<目录>）`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const bundle = JSON.parse(inflateSync(Buffer.from(PAYLOAD_B64, 'base64')).toString('utf8'));
  // T7-E71（任务书 L7219）：全服统计事务内实时计算、不加缓存；种子不再携带未消费的 statsCacheTtlMs。
  delete bundle['wave7-club-groupon.json'].rules.statsCacheTtlMs;
  const keys = Object.keys(bundle).sort();

  if (JSON.stringify(keys) !== JSON.stringify(EXPECTED_FILES)) {
    throw new Error(`内嵌种子清单与期望 11 个文件不一致：${JSON.stringify(keys)}`);
  }
  if (opts.only !== null && !EXPECTED_FILES.includes(opts.only)) {
    throw new Error(`--only 指定的文件名不在白名单内：${opts.only}（合法值：${EXPECTED_FILES.join(', ')}）`);
  }

  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const outDir = opts.outDir
    ? path.resolve(process.cwd(), opts.outDir)
    : path.resolve(scriptDir, '..', '..', 'data', 'tables', 'seed');

  mkdirSync(outDir, { recursive: true });
  const targets = opts.only !== null ? [opts.only] : EXPECTED_FILES;
  for (const filename of targets) {
    const content = JSON.stringify(bundle[filename], null, 2) + '\n';
    const dest = path.join(outDir, filename);
    writeFileSync(dest, content, 'utf8');
    process.stdout.write(`[emit-wave7-seeds] wrote ${dest} (${Buffer.byteLength(content, 'utf8')} bytes)\n`);
  }
  process.stdout.write(`[emit-wave7-seeds] 完成：共写出 ${targets.length} 个种子文件。\n`);
}

main();
