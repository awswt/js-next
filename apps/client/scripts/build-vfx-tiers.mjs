#!/usr/bin/env node
/**
 * 把 `batch-vfx-catalog.generated.json`（780 条索引）动态切分为 3 个 NDJSON 分档分片，
 * 输出到 `apps/client/public/assets/vfx/catalog/`，供运行时按需 HTTP 懒加载：
 *
 * - tier-core.ndjson   ：batch_01_pilot 2 条（`vfx_zhaoyun_qiang` / `vfx_9dragon_hit`）
 * - tier-tiered.ndjson ：其余所有已内置进 APK 的目录条目（动态扫描 `upgraded_pro/*.glb` + `skill_fx/manifest.json`）
 * - tier-cdn.ndjson    ：其余仅索引、未打包进 APK 的条目（与 core / tiered 严格互斥，供外部静态/CDN 分发）
 *
 * 由 `apps/client/src/__tests__/wave-a2-vfx-sfx.test.ts` 校验三片行数、总和与零重叠。
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..', '..', '..');
const catalogPath = resolve(
  repoRoot,
  'apps/client/src/scenes/battle/vfx/batch-vfx-catalog.generated.json',
);
const vfxPublicDir = resolve(repoRoot, 'apps/client/public/assets/vfx');
const upgradedProDir = resolve(vfxPublicDir, 'upgraded_pro');
const skillFxManifestPath = resolve(vfxPublicDir, 'skill_fx/manifest.json');
const allFxManifestPath = resolve(vfxPublicDir, 'all_fx/manifest.json');
const outDir = resolve(vfxPublicDir, 'catalog');

const CORE_KEYS = ['vfx_zhaoyun_qiang', 'vfx_9dragon_hit'];

/** 动态收集当前已内置进 APK（upgraded_pro + skill_fx）的所有目录条目 ID。 */
export function collectBundledCatalogIds(entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const byStem = new Map();
  for (const e of entries) {
    if (!byStem.has(e.stem)) byStem.set(e.stem, e);
  }
  const bundledIds = new Set(CORE_KEYS);

  if (existsSync(upgradedProDir)) {
    for (const file of readdirSync(upgradedProDir).sort()) {
      if (!file.endsWith('.glb')) continue;
      const base = file.slice(0, -4);
      const [key, fileStem = key] = base.split('__');
      const hit = byId.get(key) ?? byId.get(fileStem) ?? byStem.get(fileStem) ?? byStem.get(key);
      if (hit) bundledIds.add(hit.id);
    }
  }

  if (existsSync(skillFxManifestPath)) {
    const manifest = JSON.parse(readFileSync(skillFxManifestPath, 'utf-8'));
    for (const item of manifest.entries ?? []) {
      const hit = byId.get(item.catalogId) ?? byId.get(item.stem) ?? byStem.get(item.stem);
      if (hit) bundledIds.add(hit.id);
    }
  }

  if (existsSync(allFxManifestPath)) {
    const manifest = JSON.parse(readFileSync(allFxManifestPath, 'utf-8'));
    for (const item of manifest.entries ?? []) {
      const hit = byId.get(item.catalogId) ?? byId.get(item.stem) ?? byStem.get(item.stem);
      if (hit) bundledIds.add(hit.id);
    }
  }

  return bundledIds;
}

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
  const bundledIds = collectBundledCatalogIds(entries);
  const tieredSet = new Set([...bundledIds].filter((id) => !coreSet.has(id)));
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
