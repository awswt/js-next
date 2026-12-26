#!/usr/bin/env node
/**
 * 把 `batch-vfx-catalog.generated.json`（780 条索引）切分为 3 个 NDJSON 分档分片，
 * 输出到 `apps/client/public/assets/vfx/catalog/`，供运行时按需 HTTP 懒加载：
 *
 * - tier-core.ndjson   ：batch_01_pilot 2 条（映射到内置 zhaoyun_qiang / 9dragon_hit）
 * - tier-tiered.ndjson ：已内置 34 套 upgraded_pro GLB 对应的目录条目（含 2 个 light_di 近重复绑定）
 * - tier-cdn.ndjson    ：其余仅索引、本轮不进 APK 的 746 条（外部静态/CDN 分发）
 *
 * 绑定 key 与 `apps/client/src/scenes/battle/vfx/vfx-catalog.ts` 中 `VFX_TIERED_BINDINGS` 的 key 保持一致；
 * 本脚本故意不 import TypeScript 源码，改为显式列表，并由 `vfx-catalog-wave-a2.test.ts` 双向校验。
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');
const catalogPath = resolve(
  repoRoot,
  'apps/client/src/scenes/battle/vfx/batch-vfx-catalog.generated.json',
);
const outDir = resolve(repoRoot, 'apps/client/public/assets/vfx/catalog');

/** 与 vfx-catalog.ts 的 VFX_TIERED_BINDINGS key 完全一致（34 个）。 */
export const TIERED_KEYS = [
  'vfx_zhaoyun_qiang',
  'vfx_9dragon_hit',
  'xiahou_slash',
  '5secast_01',
  '5sehit_01',
  '5seshenguang',
  'allstart_cast',
  'fabaofengbao_2',
  'hit_arrow_point',
  'hit_impact_great',
  'hundun_act02cast',
  'huolongbiao',
  'judujianyu',
  'leiguangdianshan_hit',
  'luori_hit',
  'luyafeidao_hit',
  'mingyue_dazhao',
  'nezha2_bqhit',
  'qiankunquan_do',
  'qiongxiao_cast',
  'qiongxiao_hit02',
  'shenguanyu_hit2',
  'shenyangjian_acc2hit',
  'swordman_9zhuan',
  'taishanyading',
  'tianjueshu',
  'wuliehongding',
  'zhao_drbufflv3',
  'zhujiao_icelinehit',
  'zhujiao_lkp',
  'zhujiao_plz',
  'wuseshengshi_hong',
  'wuxingfengjin',
];

const CORE_KEYS = ['vfx_zhaoyun_qiang', 'vfx_9dragon_hit'];

function main() {
  if (!existsSync(catalogPath)) {
    console.error(`catalog not found: ${catalogPath}`);
    process.exit(1);
  }
  const raw = JSON.parse(readFileSync(catalogPath, 'utf-8'));
  const entries = raw.entries ?? [];
  if (entries.length !== 780) {
    console.warn(`expected 780 entries, got ${entries.length}`);
  }
  const coreSet = new Set(CORE_KEYS);
  const tieredSet = new Set(TIERED_KEYS.filter((k) => !coreSet.has(k)));
  const known = new Set(entries.map((e) => e.id));
  for (const key of [...coreSet, ...tieredSet]) {
    if (!known.has(key)) {
      console.error(`binding key missing from catalog: ${key}`);
      process.exit(1);
    }
  }
  const core = entries.filter((e) => coreSet.has(e.id));
  const tiered = entries.filter((e) => tieredSet.has(e.id));
  const cdn = entries.filter((e) => !coreSet.has(e.id) && !tieredSet.has(e.id));
  if (core.length + tiered.length + cdn.length !== entries.length) {
    console.error('tier split mismatch');
    process.exit(1);
  }
  mkdirSync(outDir, { recursive: true });
  const writeNdjson = (file, rows) => {
    const content = rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
    writeFileSync(resolve(outDir, file), content, 'utf-8');
    return Buffer.byteLength(content, 'utf-8');
  };
  const bytesCore = writeNdjson('tier-core.ndjson', core);
  const bytesTiered = writeNdjson('tier-tiered.ndjson', tiered);
  const bytesCdn = writeNdjson('tier-cdn.ndjson', cdn);
  const summary = [
    `core   : ${core.length} entries, ${bytesCore} bytes`,
    `tiered : ${tiered.length} entries, ${bytesTiered} bytes`,
    `cdn    : ${cdn.length} entries, ${bytesCdn} bytes`,
    `total  : ${core.length + tiered.length + cdn.length} entries (${bytesCore + bytesTiered + bytesCdn} bytes)`,
  ].join('\n');
  console.log(summary);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
