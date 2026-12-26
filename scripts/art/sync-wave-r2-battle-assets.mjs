/**
 * Wave R2 Ch.81 战斗 3D 资产同步脚本（核心内置 + CDN 分档）。
 *
 * 用法：
 *   node scripts/art/sync-wave-r2-battle-assets.mjs [upgradeRunsDir] [cdnOutDir]
 *
 * 默认源目录：`E:\google\workspace\js\art\unified_upgrade_runs`（本机离线生产产物，不入 Git）。
 * 分档策略（遵循 docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md）：
 * - 核心内置（进 public/assets，随 APK 打包，单文件均 < 1MB）：
 *     spirit_beasts/*.glb（10 只战斗灵兽真龙，WebP 512，约 2.9MB）
 *     spirit_beasts/ui/*.glb（5 只与 1..5 阶对应的无损真龙 UI 模型，约 0.3MB）
 *     battle_scenes/battle/*.glb（23 套通用战场，WebP 256，约 5.7MB）
 *     battle_scenes/campaign/*.glb（12 套核心章节战场，WebP 256，约 4.6MB）
 * - CDN 档（只进 manifest.cdnCampaigns 索引，产出到仓库外 cdnOutDir，永不打包）：
 *     其余 51 套章节战场 GLB（WebP 256）
 */
import { execFileSync } from 'node:child_process';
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

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const sourceRoot =
  process.argv[2] ?? 'E:\\google\\workspace\\js\\art\\unified_upgrade_runs';
const cdnOutRoot =
  process.argv[3] ?? 'E:\\google\\workspace\\js\\art\\asset_cdn\\models\\battle_scenes';
const clientAssets = path.join(repoRoot, 'apps/client/public/assets/models');
const gltfTransformCli = path.join(repoRoot, 'node_modules/@gltf-transform/cli/bin/cli.js');

const SPIRIT_MODELS = [
  'zhao_qiulong',
  'zhao_jiaolong',
  'zhao_jaolong',
  'zhao_panlong',
  'zhao_yinglong',
  'zhao_heilong',
  'zhao_bailong',
  'zhao_honglong',
  'zhao_qinglong',
  'zhao_jinlong',
];

/** 内置核心章节战场（12 套，单文件均 < 1MB、合计约 4.6MB）；其余章节场景仅进 CDN 分档索引。 */
const CORE_CAMPAIGN_SCENES = [
  'chapter_chibi',
  'chapter_shijue1',
  'chapter_shijue2',
  'chapter_wanxianzhen02',
  'chapter_zhuxianjianzhen',
  'chapter_qunxiong',
  'chapter_bingfengqishan',
  'chapter_digongtanbao',
  'chapter_liangongzhaohuanzhen',
  'chapter_hulaoguan',
  'chapter_guofengxiao',
  'chapter_chuangdifu',
];

/** batch_07c 无损真龙 UI 模型仅保留与战斗灵兽 1..5 阶对应的 5 只，避免孤儿资产。 */
const SPIRIT_UI_MODELS = [
  'spirit__zhao_qiulong_ui',
  'spirit__zhao_jiaolong_ui',
  'spirit__zhao_jaolong_ui',
  'spirit__zhao_panlong_ui',
  'spirit__zhao_yinglong_ui',
];

function optimize(sourceFile, destFile, textureSize) {
  mkdirSync(path.dirname(destFile), { recursive: true });
  const tmpFile = `${destFile}.tmp.glb`;
  execFileSync(
    process.execPath,
    [
      gltfTransformCli,
      'optimize',
      sourceFile,
      tmpFile,
      '--compress',
      'false',
      '--texture-compress',
      'webp',
      '--texture-size',
      String(textureSize),
      '--join',
      'false',
      '--flatten',
      'false',
      '--instance',
      'false',
      '--palette',
      'false',
      '--simplify',
      'false',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (existsSync(destFile)) unlinkSync(destFile);
  renameSync(tmpFile, destFile);
}

function listDirs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function main() {
  let converted = 0;
  let skipped = 0;

  console.log('[wave-r2-assets] source =', sourceRoot);
  if (!existsSync(sourceRoot)) {
    throw new Error(`原版升级产物目录不存在: ${sourceRoot}`);
  }

  // 1) 十只灵兽真龙（batch_04）
  const spiritOutDir = path.join(clientAssets, 'spirit_beasts');
  for (const model of SPIRIT_MODELS) {
    const source = path.join(sourceRoot, 'batch_04_beasts_and_opening', model, 'upgraded.glb');
    if (!existsSync(source)) {
      console.warn(`[skip] 缺少灵兽模型: ${source}`);
      skipped += 1;
      continue;
    }
    const dest = path.join(spiritOutDir, `${model}.glb`);
    const sourceMtime = statSync(source).mtimeMs;
    if (existsSync(dest) && statSync(dest).mtimeMs >= sourceMtime) {
      skipped += 1;
      continue;
    }
    optimize(source, dest, 512);
    converted += 1;
    console.log(
      `[spirit] ${model} -> ${path.relative(repoRoot, dest)} (${Math.round(statSync(dest).size / 1024)} KB)`,
    );
  }

  // 2) 通用战场 23 套（batch_05c battle*）
  const battleOutDir = path.join(clientAssets, 'battle_scenes/battle');
  const battleDirs = listDirs(path.join(sourceRoot, 'batch_05c_scenes_and_misc_fx')).filter(
    (name) => /^battle\d+$/.test(name),
  );
  for (const name of battleDirs) {
    const source = path.join(sourceRoot, 'batch_05c_scenes_and_misc_fx', name, 'upgraded.glb');
    if (!existsSync(source)) continue;
    const dest = path.join(battleOutDir, `${name}.glb`);
    const sourceMtime = statSync(source).mtimeMs;
    if (existsSync(dest) && statSync(dest).mtimeMs >= sourceMtime) {
      skipped += 1;
      continue;
    }
    optimize(source, dest, 256);
    converted += 1;
    console.log(
      `[battle] ${name} -> ${path.relative(repoRoot, dest)} (${Math.round(statSync(dest).size / 1024)} KB)`,
    );
  }

  // 3) 章节战场（batch_07b）：12 套核心内置 + 其余 CDN 分档
  const campaignOutDir = path.join(clientAssets, 'battle_scenes/campaign');
  const campaignCdnDir = path.join(cdnOutRoot, 'campaign');
  const campaignDirs = listDirs(path.join(sourceRoot, 'batch_07b_campaign_fx')).filter((name) =>
    existsSync(path.join(sourceRoot, 'batch_07b_campaign_fx', name, 'upgraded.glb')),
  );
  for (const name of campaignDirs) {
    const source = path.join(sourceRoot, 'batch_07b_campaign_fx', name, 'upgraded.glb');
    const sourceMtime = statSync(source).mtimeMs;
    if (CORE_CAMPAIGN_SCENES.includes(name)) {
      const dest = path.join(campaignOutDir, `${name}.glb`);
      if (existsSync(dest) && statSync(dest).mtimeMs >= sourceMtime) {
        skipped += 1;
        continue;
      }
      optimize(source, dest, 256);
      converted += 1;
      console.log(
        `[campaign-core] ${name} -> ${path.relative(repoRoot, dest)} (${Math.round(statSync(dest).size / 1024)} KB)`,
      );
    } else {
      const dest = path.join(campaignCdnDir, `${name}.glb`);
      if (existsSync(dest) && statSync(dest).mtimeMs >= sourceMtime) {
        skipped += 1;
        continue;
      }
      optimize(source, dest, 256);
      converted += 1;
      console.log(
        `[campaign-cdn] ${name} -> ${dest} (${Math.round(statSync(dest).size / 1024)} KB)`,
      );
    }
  }
  if (existsSync(campaignOutDir)) {
    for (const file of readdirSync(campaignOutDir)) {
      if (!file.endsWith('.glb')) continue;
      if (!CORE_CAMPAIGN_SCENES.includes(file.replace(/\.glb$/, ''))) {
        unlinkSync(path.join(campaignOutDir, file));
      }
    }
  }

  // 4) batch_07c 无损真龙 UI 模型（仅 5 只与 1..5 阶对应）
  const spiritUiOutDir = path.join(clientAssets, 'spirit_beasts/ui');
  for (const name of SPIRIT_UI_MODELS) {
    const source = path.join(sourceRoot, 'batch_07c_misc_groups_fx', name, 'upgraded.glb');
    if (!existsSync(source)) continue;
    const dest = path.join(spiritUiOutDir, `${name}.glb`);
    const sourceMtime = statSync(source).mtimeMs;
    if (existsSync(dest) && statSync(dest).mtimeMs >= sourceMtime) {
      skipped += 1;
      continue;
    }
    optimize(source, dest, 512);
    converted += 1;
    console.log(
      `[spirit-ui] ${name} -> ${path.relative(repoRoot, dest)} (${Math.round(statSync(dest).size / 1024)} KB)`,
    );
  }
  if (existsSync(spiritUiOutDir)) {
    for (const file of readdirSync(spiritUiOutDir)) {
      if (!file.endsWith('.glb')) continue;
      if (!SPIRIT_UI_MODELS.includes(file.replace(/\.glb$/, ''))) {
        unlinkSync(path.join(spiritUiOutDir, file));
      }
    }
  }

  const manifest = {
    schemaVersion: 2,
    source: 'art/unified_upgrade_runs (batch_04/batch_05c/batch_07b/batch_07c)',
    textureEncoding: 'webp',
    textureSizes: { spirit: 512, battle: 256, campaign: 256 },
    tiering: {
      core: 'bundled in public/assets (spirit 10 + spiritUi 5 + battle 23 + campaign 12)',
      cdn: 'index-only cdnCampaigns (rest campaign scenes outside public/assets)',
      cdnBaseEnv: 'VITE_BATTLE_SCENE_CDN_BASE',
    },
    spirits: SPIRIT_MODELS.filter((name) => existsSync(path.join(spiritOutDir, `${name}.glb`))).map(
      (name) => ({ id: name, url: `models/spirit_beasts/${name}.glb` }),
    ),
    battles: battleDirs
      .filter((name) => existsSync(path.join(battleOutDir, `${name}.glb`)))
      .map((name) => ({ id: name, url: `models/battle_scenes/battle/${name}.glb` })),
    campaigns: campaignDirs
      .filter((name) => CORE_CAMPAIGN_SCENES.includes(name))
      .filter((name) => existsSync(path.join(campaignOutDir, `${name}.glb`)))
      .map((name) => ({ id: name, url: `models/battle_scenes/campaign/${name}.glb` })),
    cdnCampaigns: campaignDirs
      .filter((name) => !CORE_CAMPAIGN_SCENES.includes(name))
      .filter((name) => existsSync(path.join(campaignCdnDir, `${name}.glb`)))
      .map((name) => ({
        id: name,
        url: `models/battle_scenes/campaign/${name}.glb`,
        bytes: statSync(path.join(campaignCdnDir, `${name}.glb`)).size,
      })),
    spiritUi: SPIRIT_UI_MODELS.filter((name) =>
      existsSync(path.join(spiritUiOutDir, `${name}.glb`)),
    ).map((name) => ({ id: name, url: `models/spirit_beasts/ui/${name}.glb` })),
  };
  writeFileSync(
    path.join(clientAssets, 'battle_scenes/manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );
  console.log(
    `[wave-r2-assets] done: converted=${converted} skipped=${skipped} spirits=${manifest.spirits.length} battles=${manifest.battles.length} campaigns=${manifest.campaigns.length} cdnCampaigns=${manifest.cdnCampaigns.length} spiritUi=${manifest.spiritUi.length}`,
  );
}

main();
