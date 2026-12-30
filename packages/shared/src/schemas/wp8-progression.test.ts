import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  Wp8ProgressionPackSchema,
  applyGeneralStarExp,
  attemptGeneralStarBreakthrough,
  bookCopyCooldownRemainingMs,
  bookParamBonus,
  calculateBookCopyOutcome,
  calcGeneralStarChallengeCost,
  computeDivineStarBonuses,
  computeGeneralUpgradeBonuses,
  computeShengjieCardBonuses,
  computeWp8ModifierSummary,
  currencyForTreasureType,
  findShengjieTemplateById,
  generalStarBreakthroughChancePct,
  getGeneralUpgradeNext,
  getShengjieUpgradeStep,
  resolveGeneralBookBonusLabel,
  resolveShengjieDraw,
  wp8BookId,
  wp8GeneralId,
} from '../index.js';

const here = dirname(fileURLToPath(import.meta.url));
const packPath = resolve(here, '../../../../data/tables/seed/wp8-progression.json');
const pack = Wp8ProgressionPackSchema.parse(JSON.parse(readFileSync(packPath, 'utf8')));

describe('WP8 配置包与纯函数', () => {
  it('整包 Zod 校验并精确覆盖 29 张可用原表行数与 3 张缺失表', () => {
    expect(pack.schemaVersion).toBe(1);
    // ref: data/tables/seed/wp8-progression.json meta（js-origin/extracted/tables/device 解码真值；
    // scripts/extract/build-wp8-progression.py 产出 EXPECTED_TABLES 25 张 device 表 + 4 张 LEGACY_SEED_CARRYOVER_TABLES，共 29 张）
    expect(pack.meta.tableCount).toBe(29);
    expect(pack.meta.totalRows).toBe(15798);
    expect(Object.keys(pack.tables)).toHaveLength(29);
    expect(
      Object.values(pack.meta.tableCounts).filter((count) => count > 0),
    ).toHaveLength(29);
    expect(pack.meta.tableCounts.general_shengjie_skill).toBe(0);
    expect(pack.meta.tableCounts.card_rank_up).toBe(0);
    expect(pack.meta.tableCounts.general_recruit).toBe(0);
    // ref: audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md P2-20；
    // js-origin/extracted/tables/device 缺这 4 张表，seed meta.carried_from_previous_seed 如实标注沿用自旧 seed（真源待确认）
    expect(pack.meta.carried_from_previous_seed).toEqual([
      'general_book_guards',
      'divine_trial_stages',
      'divine_general_settings',
      'divine_general_training',
    ]);
    // ref: data/tables/seed/wp8-progression.json tables（orange_soul_exchanges 取自 device 解码源=2 行；其余 4 张为旧 seed 迁移保留表）
    expect(pack.tables.orange_soul_exchanges).toHaveLength(2);
    expect(pack.tables.general_book_guards).toHaveLength(83);
    expect(pack.tables.divine_trial_stages).toHaveLength(9);
    expect(pack.tables.divine_general_settings).toHaveLength(1);
    expect(pack.tables.divine_general_training).toHaveLength(49);
    expect(pack.tables.general_book_templates).toHaveLength(83);
    expect(pack.tables.general_book_user_armys).toHaveLength(614);
    // ref: data/tables/seed/wp8-progression.json meta.tableCounts（js-origin/extracted/tables/device 解码真值）
    expect(pack.tables.general_star_categorys).toHaveLength(9);
    expect(pack.tables.general_star_classs).toHaveLength(109);
    expect(pack.tables.general_shengjie_templates).toHaveLength(165);
    expect(pack.tables.general_shengjies).toHaveLength(4940);
    expect(pack.tables.divine_general_star_starts).toHaveLength(9);
    expect(pack.tables.divine_general_stars).toHaveLength(450);
    expect(pack.tables.general_upgrades).toHaveLength(8800);
    expect(pack.meta.tableCounts.general_upgrades).toBe(8800);
    expect(pack.meta.missing.map((item) => item.table)).toEqual([
      'general_shengjie_skill',
      'card_rank_up',
      'general_recruit',
    ]);
    expect(pack.tables.general_shengjie_skill).toBeUndefined();
    expect(pack.tables.card_rank_up).toBeUndefined();
  });

  it('将星挑战花费与突破概率严格读取配置表且随阶位递减', () => {
    const tables = pack.tables;
    // ref: js-origin/extracted/tables/device/general_star_params.json id=1 challenge_free_times=1
    expect(calcGeneralStarChallengeCost(tables, 0)).toMatchObject({ free: true, amount: 0 });
    // ref: js-origin/extracted/tables/device/general_star_challenge_costs.json id=1
    // {idchallenge_time:1, treasure_type:4, param1:20000}（已解码真值，不再 /2 补偿）
    expect(calcGeneralStarChallengeCost(tables, 1)).toMatchObject({
      free: false,
      currency: 'copper',
      amount: 20000,
    });
    // ref: js-origin/extracted/tables/device/general_star_challenge_costs.json id=2
    // {idchallenge_time:2, treasure_type:4, param1:50000}
    expect(calcGeneralStarChallengeCost(tables, 2)).toMatchObject({
      free: false,
      currency: 'copper',
      amount: 50000,
    });
    expect(generalStarBreakthroughChancePct(tables, 0)).toBe(30);
    expect(generalStarBreakthroughChancePct(tables, 50)).toBeLessThan(30);
    const seed = 20261222;
    const a = attemptGeneralStarBreakthrough(tables, 0, seed);
    const b = attemptGeneralStarBreakthrough(tables, 0, seed);
    expect(a).toEqual(b);
    expect(a.nextLevel === 1 || a.nextLevel === 0).toBe(true);
    const applied = applyGeneralStarExp(tables, 0, 0, 5000, [seed, seed + 1, seed + 2]);
    expect(applied.attempts.length).toBeGreaterThan(0);
    expect(applied.level).toBeGreaterThanOrEqual(0);
  });

  it('升阶抽卡同 seed 完全一致，阶位/卡牌升级消耗按原表', () => {
    const first = resolveShengjieDraw(pack.tables, 123456);
    const second = resolveShengjieDraw(pack.tables, 123456);
    expect(first).toEqual(second);
    expect(first).not.toBeNull();
    expect(first!.templateId).toMatch(/^sj_tpl_/);
    const template = findShengjieTemplateById(pack.tables, first!.templateId);
    expect(template).not.toBeNull();
    const step = getShengjieUpgradeStep(
      pack.tables,
      first!.templateId,
      template!.upgrade_start_id,
    );
    expect(step.next).not.toBeNull();
    expect(step.copyCost).toBeGreaterThan(0);
    expect(computeShengjieCardBonuses(pack.tables, first!.templateId, step.next!.upgrade_id).length).toBeGreaterThan(0);
  });

  it('神将星树/将星录/神将录/残卷抄录加成与冷却可预测', () => {
    const tables = pack.tables;
    const nodeId = String(tables.divine_general_stars.find((row) => row.spec === 'spec_attack')!.id);
    const divine = computeDivineStarBonuses(tables, [nodeId]);
    expect(divine.some((bonus) => bonus.stat === 'ATK' && bonus.value > 0)).toBe(true);

    const next = getGeneralUpgradeNext(tables, wp8GeneralId(77), 1);
    expect(next?.gen_lv).toBe(2);
    const upgradeBonuses = computeGeneralUpgradeBonuses(tables, wp8GeneralId(77), 2);
    expect(upgradeBonuses.length).toBeGreaterThan(0);
    expect(upgradeBonuses.some((bonus) => bonus.scope === 'total')).toBe(true);

    const book = tables.general_book_templates[0]!;
    expect(resolveGeneralBookBonusLabel(book)).not.toContain('无属性');
    // ref: Equipment.cs:407-460 setParamType & device/general_book_templates.json 解码真值 4/5/6/7/14/15
    const bookDef = tables.general_book_templates.find((row) => row.id === 5)!; // param_type1=5, param1=180
    const bookAtk = tables.general_book_templates.find((row) => row.id === 14)!; // param_type1=4, param1=210
    const bookDmg = tables.general_book_templates.find((row) => row.id === 57)!; // param_type1=14, param1=90
    const bookRed = tables.general_book_templates.find((row) => row.id === 34)!; // param_type1=15, param1=90
    expect(bookParamBonus(bookDef)).toEqual({ stat: 'DEF', value: 180, unit: 'flat' });
    expect(bookParamBonus(bookAtk)).toEqual({ stat: 'ATK', value: 210, unit: 'flat' });
    expect(bookParamBonus(bookDmg)).toEqual({ stat: 'DAMAGE_BONUS', value: 0.09, unit: 'pct' });
    expect(bookParamBonus(bookRed)).toEqual({ stat: 'DAMAGE_REDUCTION', value: 0.09, unit: 'pct' });
    // ref: device/general_star_refresh_costs.json 解码后全表 treasure_type=39（旧 raw 78）→ 灵气 spirit
    expect(currencyForTreasureType(39)).toBe('spirit');
    expect(currencyForTreasureType(4)).toBe('copper');
    const summary = computeWp8ModifierSummary(tables, {
      ownedBookIds: [wp8BookId(book.id)],
      divineNodeIds: [nodeId],
      generalUpgrades: [{ generalId: wp8GeneralId(77), level: 2 }],
      generalStarLevel: 2,
    });
    expect(summary.views.length).toBeGreaterThan(0);
    expect(summary.flatBonuses.length + Object.keys(summary.percentage).length).toBeGreaterThan(0);

    const settings = tables.tech_book_copy_settings[0]!;
    expect(calculateBookCopyOutcome(settings, 'free', 99)).toEqual(
      calculateBookCopyOutcome(settings, 'free', 99),
    );
    expect(bookCopyCooldownRemainingMs(settings, 1_000, 1_000 + 60_000)).toBe(
      Math.max(0, settings.free_copy_time * 1000 - 60_000),
    );
  });
});
