#!/usr/bin/env node
/**
 * Wave R4-Art-3：从 raw_assets/original_motion_fx_baked/glb/capital0/ 压缩同步：
 * 1. 14 块 WP12 初始地块（zc_chushidikuai001..014）→ public/assets/models/capital/wp12/
 *    （至此 wp12-content.json 全部 39 个唯一建筑/地块模型 100% 命中真实 3D GLB）
 * 2. 10 座原版主城经典特色景观建筑 → public/assets/models/capital/landmarks/
 *    （聚魂台/召唤兽台/灵气池/兵甲铺/仓库/豪宅/民居/乐坊/鱼塘/铜器铺）
 *
 * 压缩参数统一遵循 docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md：
 * 禁 Draco/Meshopt、WebP 256、保留原始节点与动画。
 */
import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const workspaceRoot = path.resolve(repoRoot, '..');
const rawCapitalDir = path.resolve(workspaceRoot, 'raw_assets/original_motion_fx_baked/glb/capital0');
const wp12OutDir = path.resolve(repoRoot, 'apps/client/public/assets/models/capital/wp12');
const landmarksOutDir = path.resolve(repoRoot, 'apps/client/public/assets/models/capital/landmarks');
const cliPath = path.resolve(repoRoot, 'node_modules/@gltf-transform/cli/bin/cli.js');

const WP12_TERRAIN_KEYS = Array.from({ length: 14 }, (_, i) =>
  `zc_chushidikuai${String(i + 1).padStart(3, '0')}`,
);

const LANDMARK_KEYS = [
  'zc_juhuntai',
  'zc_zhaohuanshoutai',
  'zc_linqichi',
  'zc_bingjiapu',
  'zc_cangku',
  'zc_haozhai01',
  'zc_mingju01',
  'zc_yuefang',
  'zc_yutang',
  'zc_tongqipu',
];

function findSourceGlb(key) {
  const dir = path.join(rawCapitalDir, key);
  if (!existsSync(dir)) return null;
  const exact = path.join(dir, `${key}.glb`);
  if (existsSync(exact)) return exact;
  const glbs = readdirSync(dir)
    .filter((f) => f.endsWith('.glb'))
    .sort((a, b) => statSync(path.join(dir, b)).size - statSync(path.join(dir, a)).size);
  return glbs.length > 0 ? path.join(dir, glbs[0]) : null;
}

function optimize(src, dst) {
  return new Promise((resolvePromise, rejectPromise) => {
    const tmp = `${dst}.tmp.glb`;
    const child = spawn(
      process.execPath,
      [
        cliPath,
        'optimize',
        src,
        tmp,
        '--compress', 'false',
        '--texture-compress', 'webp',
        '--texture-size', '256',
        '--join', 'false',
        '--flatten', 'false',
        '--instance', 'false',
        '--palette', 'false',
        '--simplify', 'false',
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let err = '';
    child.stderr.on('data', (c) => { err += String(c); });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code !== 0) {
        if (existsSync(tmp)) unlinkSync(tmp);
        rejectPromise(new Error(`optimize failed (${code}) ${src}: ${err.slice(0, 240)}`));
        return;
      }
      renameSync(tmp, dst);
      resolvePromise(statSync(dst).size);
    });
  });
}

async function runBatch(keys, outDir, label) {
  mkdirSync(outDir, { recursive: true });
  const results = [];
  for (const key of keys) {
    const src = findSourceGlb(key);
    if (!src) {
      throw new Error(`[${label}] missing source GLB for ${key}`);
    }
    const dst = path.join(outDir, `${key}.glb`);
    const rawBytes = statSync(src).size;
    const outBytes = await optimize(src, dst);
    results.push({ key, file: `${key}.glb`, rawBytes, outBytes });
    console.log(`[${label}] ${key.padEnd(22)} ${(rawBytes / 1024).toFixed(0).padStart(5)}KB -> ${(outBytes / 1024).toFixed(0).padStart(4)}KB`);
  }
  return results;
}

async function main() {
  const wp12 = await runBatch(WP12_TERRAIN_KEYS, wp12OutDir, 'wp12-terrain');
  const landmarks = await runBatch(LANDMARK_KEYS, landmarksOutDir, 'capital-landmark');
  const totalOut = [...wp12, ...landmarks].reduce((s, x) => s + x.outBytes, 0);
  const manifest = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    wp12Terrain: wp12,
    landmarks,
    totalOutBytes: totalOut,
  };
  writeFileSync(path.join(landmarksOutDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf-8');
  console.log(`[done] wp12Terrain=${wp12.length}, landmarks=${landmarks.length}, totalOutMB=${(totalOut / 1048576).toFixed(2)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
