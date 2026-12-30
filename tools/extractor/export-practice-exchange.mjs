// Wave 6A T6A-2：从原版 device 配置表导出「修为兑换」4 张表到 seed pack。
// 输出按 times/id 显式排序（已解码真值：golds times=1..；rates id=1..），消费端按 times/id 精确查找而非模糊下标。
// 用法：node tools/extractor/export-practice-exchange.mjs [源表目录]
// 默认源表目录：<repo>/../js-origin/extracted/tables/device（可用环境变量 JS_ORIGIN_TABLES_DIR 覆盖）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_SOURCE_DIR = path.resolve(ROOT, '../js-origin/extracted/tables/device');
const SOURCE_DIR = path.resolve(
  process.argv[2] ?? process.env.JS_ORIGIN_TABLES_DIR ?? DEFAULT_SOURCE_DIR,
);
const OUTPUT_PATH = path.join(ROOT, 'data/tables/seed/practice-exchange.json');

const manifestPath = path.join(SOURCE_DIR, '..', 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest?.zigzagDecoded !== true && manifest?.dataFormatDecoded !== true) {
  throw new Error(`源表目录未标记已 ZigZag 解码，拒绝导出: ${manifestPath}`);
}

const TABLES = [
  'practice_exchanges',
  'practice_exchange_golds',
  'practice_exchange_rates',
  'practice_money_exchanges',
];

const pack = {};
for (const table of TABLES) {
  const file = path.join(SOURCE_DIR, `${table}.json`);
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`源表非空数组校验失败: ${file}`);
  }
  const sortKey = table === 'practice_exchange_golds' ? 'times' : table === 'practice_exchange_rates' ? 'id' : null;
  pack[table] = sortKey ? [...rows].sort((a, b) => Number(a[sortKey]) - Number(b[sortKey])) : rows;
}

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
console.log(
  `exported ${OUTPUT_PATH}:`,
  Object.fromEntries(TABLES.map((t) => [t, pack[t].length])),
);
