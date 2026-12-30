#!/usr/bin/env node
/**
 * Wave 6A · T6A-4 神格采矿配置导出器。
 *
 * 从原版逆向提取表 `js-origin/extracted/tables/device/` 导出：
 * - `god_yields.json`     → `godYields`（产量档位 level -> stone）
 * - `god_bonuss.json`     → `godBonuss`（守军 stone/levelDown/idtroop）
 * - `vip_templates.json`  → `vipTemplates`（level -> godHarvestTimes）
 * - `campaign_troops.json` 中 `idcampaign === 83` 的 5 行 → `campaignTroops`（位置/名称参考）
 *
 * 用法：node tools/extractor/export-divinity-mine.mjs [--origin DIR] [--out FILE]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');
const DEFAULT_ORIGIN = path.resolve(REPO_ROOT, '../js-origin/extracted/tables/device');
const DEFAULT_OUT = path.join(REPO_ROOT, 'data/tables/seed/divinity-mine.json');

function argValue(flag) {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 && idx + 1 < process.argv.length ? process.argv[idx + 1] : undefined;
}

const originDir = path.resolve(argValue('--origin') ?? process.env.DIVINITY_ORIGIN_DIR ?? DEFAULT_ORIGIN);
const outFile = path.resolve(argValue('--out') ?? DEFAULT_OUT);

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(originDir, `${name}.json`), 'utf8'));

// js-origin/extracted/tables/device 为已解码逻辑值（manifest.json 标记 zigzagDecoded: true）。
// 旧版未解码源按 protobuf ZigZag 线格式还原，仅作向后兼容。
const zigzagDecoded = (() => {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(originDir, '..', 'manifest.json'), 'utf8'));
    return manifest?.zigzagDecoded === true || manifest?.dataFormatDecoded === true;
  } catch {
    return false;
  }
})();
const decodeInt = (value) => {
  const n = Number(value);
  return zigzagDecoded ? n : (n >> 1) ^ -(n & 1);
};

const godYields = readJson('god_yields')
  .map((row) => ({ level: Number(row.level), stone: Number(row.stone) }))
  .sort((a, b) => a.level - b.level);

// 解码后 god_bonuss 的 idtroop 本身就是 0/1/2/3/4；proto3 默认值 0 缺省按 0 处理。
const godBonuss = readJson('god_bonuss').map((row) => ({
  idtroop: decodeInt(row.idtroop ?? 0),
  stone: Number(row.stone),
  stoneRank: Number(row.stone_rank ?? 0),
  levelDown: decodeInt(row.level_down ?? 0),
}));

const vipTemplates = readJson('vip_templates')
  .map((row, index) => ({
    level: Number(row.level ?? index),
    godHarvestTimes: Number(row.godharvest_times ?? 1),
  }))
  .sort((a, b) => a.level - b.level);

const campaignTroops = readJson('campaign_troops')
  .filter((row) => Number(row.idcampaign) === 83)
  .sort((a, b) => Number(a.idtroop) - Number(b.idtroop))
  .map((row) => ({
    campaignTroopId: Number(row.idtroop),
    name: String(row.name ?? ''),
    position: { x: Number(row.posx), y: Number(row.posy), z: Number(row.posz) },
    nextTroops: String(row.next_troops ?? ''),
    idmodel: Number(row.idmodel ?? 0),
    boss: Boolean(row.boss ?? false),
  }));

if (godBonuss.length !== 5 || campaignTroops.length !== 5 || godYields.length === 0) {
  throw new Error(
    `神格采矿导出数据异常：godBonuss=${godBonuss.length}, campaignTroops=${campaignTroops.length}, godYields=${godYields.length}`,
  );
}

const pack = {
  version: 1,
  currencyId: 'stone',
  currencyLabel: '铭石',
  /** 挑战失败后的冷却时长（ms）。 */
  cooldownMs: 60_000,
  /** 神格挑战最大回合数。 */
  battleMaxRounds: 10,
  /** 全清矿区后的产量查询等级加成（对应原版 god_challenge_level += 5）。 */
  killallMineLevelBonus: 5,
  /** god_yields 最低档位等级（15）。 */
  minYieldLevel: Math.min(...godYields.map((row) => row.level)),
  /** 收获档位 1..3 对应的元宝消耗（第 1 档恒 0 元宝免费）。 */
  harvestGoldCosts: [0, 10, 20],
  /** 每个守军上阵的敌方武将数（3~5）。 */
  guardHeroCount: 5,
  /** 守军 5 名敌方武将的九宫格槽位。 */
  guardFormationSlots: [0, 1, 2, 3, 4],
  vipTemplates,
  godYields,
  godBonuss,
  campaignTroops,
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(pack, null, 2)}\n`, 'utf8');
console.log(
  `[export-divinity-mine] 已导出 ${outFile}: godYields=${godYields.length}, godBonuss=${godBonuss.map((g) => g.idtroop).join('/')}, vipTemplates=${vipTemplates.length}, campaignTroops=${campaignTroops.map((c) => c.name).join('/')}`,
);
