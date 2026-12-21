import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  computeHeroCombatPower,
  computeHeroStats,
  type HeroTableRow,
} from '../index.js';
import {
  P7TablesDataSchema,
  computeArtifactAttribSummary,
  computeArtifactGemRuneBonuses,
  doesHeroSatisfyGemSuit,
  mergeP7PercentageModifiers,
  resolveActiveRuneSet,
  type P7ArtifactInstance,
  type P7GemInstance,
  type P7RuneInstance,
  type P7TablesData,
} from './p7-artifact-gem.schema.js';

const here = dirname(fileURLToPath(import.meta.url));
const SEED_DIR = resolve(here, '../../../../data/tables/seed');

function loadP7Tables(): P7TablesData {
  const raw: unknown = JSON.parse(readFileSync(resolve(SEED_DIR, 'p7-artifact-gem-rune.json'), 'utf8'));
  const parsed = P7TablesDataSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`p7-artifact-gem-rune.json 校验失败: ${JSON.stringify(parsed.error.issues.slice(0, 10))}`);
  }
  return parsed.data;
}

const p7Tables = loadP7Tables();
const seedHeroes = JSON.parse(readFileSync(resolve(SEED_DIR, 'heroes.json'), 'utf8')) as HeroTableRow[];

describe('p7-artifact-gem-rune 配置表提取与 Zod 契约', () => {
  it('完整包含原版 107 神器 / 5312 条词条 / 43 宝石 / 96 宝石属性 / 796 宝石套装 / 90 符文 / 6 符文套装', () => {
    expect(p7Tables.artifacts.templates).toHaveLength(107);
    expect(p7Tables.artifacts.rawAttribParamCount).toBe(5312);
    expect(p7Tables.gems.templates).toHaveLength(43);
    expect(p7Tables.gems.propertys).toHaveLength(96);
    expect(p7Tables.gems.suits).toHaveLength(796);
    expect(p7Tables.gems.sockets).toHaveLength(8);
    expect(p7Tables.runes.templates).toHaveLength(90);
    expect(p7Tables.runes.types).toHaveLength(9);
    expect(p7Tables.runes.sets).toHaveLength(6);
  });

  it('可进阶·极神器（如 artifact_28 霸王之证）保留基础与进阶双阶数据', () => {
    const baWang = p7Tables.artifacts.templates.find((t) => t.id === 'artifact_28');
    expect(baWang).toBeDefined();
    expect(baWang?.canForge).toBe(true);
    expect(baWang?.forgedTier?.name).toContain('·极');
    expect(baWang?.forgedTier?.attribParams.length).toBeGreaterThan(0);
  });
});

describe('computeArtifactGemRuneBonuses 纯函数聚合计算器', () => {
  it('空佩戴时返回全 0 增量与 null 套装', () => {
    const res = computeArtifactGemRuneBonuses({ tables: p7Tables });
    expect(res.flatBonuses).toEqual([]);
    expect(res.powerDelta).toBe(0);
    expect(res.activeGemSuit).toBeNull();
    expect(res.activeRuneSet).toBeNull();
    expect(res.percentageBonuses.dmgBonus).toBe(0);
    expect(res.percentageBonuses.dmgReduction).toBe(0);
  });

  it('神器等级提升与极品进阶会单调增加属性与战力', () => {
    const artLv1: P7ArtifactInstance = {
      id: 'a1',
      templateId: 'artifact_28',
      level: 1,
      forgeTier: 0,
      equippedHeroId: 'hero_1',
    };
    const artLv32: P7ArtifactInstance = { ...artLv1, level: 32 };
    const artForged: P7ArtifactInstance = { ...artLv1, level: 40, forgeTier: 1 };

    const b1 = computeArtifactGemRuneBonuses({ tables: p7Tables, artifact: artLv1 });
    const b32 = computeArtifactGemRuneBonuses({ tables: p7Tables, artifact: artLv32 });
    const bf = computeArtifactGemRuneBonuses({ tables: p7Tables, artifact: artForged });

    expect(b1.powerDelta).toBeGreaterThan(0);
    expect(b32.powerDelta).toBeGreaterThan(b1.powerDelta);
    expect(bf.powerDelta).toBeGreaterThan(b32.powerDelta);
    expect(bf.specialTags.length).toBeGreaterThan(0);
  });

  it('图鉴属性预览与服务端神器结算共用同一累计结果', () => {
    const tmpl = p7Tables.artifacts.templates.find((t) => t.id === 'artifact_28')!;
    const preview = computeArtifactAttribSummary(tmpl, tmpl.baseTier, 32);
    const settled = computeArtifactGemRuneBonuses({
      tables: p7Tables,
      artifact: {
        id: 'preview',
        templateId: tmpl.id,
        level: 32,
        forgeTier: 0,
        equippedHeroId: null,
      },
    });

    expect(preview.flatBonuses.map((bonus) => bonus.stat)).toEqual(
      settled.flatBonuses.map((bonus) => bonus.stat),
    );
    for (const bonus of preview.flatBonuses) {
      expect(bonus.value).toBeCloseTo(
        settled.flatBonuses.find((settledBonus) => settledBonus.stat === bonus.stat)?.value ?? NaN,
      );
    }
    expect(preview.dmgBonus).toBeCloseTo(settled.percentageBonuses.dmgBonus);
    expect(preview.dmgReduction).toBeCloseTo(settled.percentageBonuses.dmgReduction);
    expect(preview.specialTags).toEqual(settled.specialTags);
  });

  it('宝石镶嵌、满级全孔加成、套装条件判定与百搭彩石逻辑正确', () => {
    const blueGem = p7Tables.gems.templates.find((g) => g.colorId === 0)!;
    const yellowGem = p7Tables.gems.templates.find((g) => g.colorId === 1)!;
    const prismaticGem = p7Tables.gems.templates.find((g) => g.colorId === 3)!;
    const hitSuit = p7Tables.gems.suits.find((s) => s.blueCount === 1 && s.yellowCount === 1 && s.redCount === 0 && s.rank === 1)!;

    expect(
      doesHeroSatisfyGemSuit(
        [{ template: blueGem, level: 1 }],
        hitSuit,
      ),
    ).toBe(false);

    expect(
      doesHeroSatisfyGemSuit(
        [
          { template: blueGem, level: 1 },
          { template: yellowGem, level: 1 },
        ],
        hitSuit,
      ),
    ).toBe(true);

    // 彩石作为百搭可补足缺口
    expect(
      doesHeroSatisfyGemSuit(
        [
          { template: blueGem, level: 1 },
          { template: prismaticGem, level: 1 },
        ],
        hitSuit,
      ),
    ).toBe(true);

    const gems: P7GemInstance[] = [
      { id: 'g1', templateId: blueGem.id, level: 1, equippedHeroId: 'hero_1', socketIndex: 0 },
      { id: 'g2', templateId: yellowGem.id, level: 10, equippedHeroId: 'hero_1', socketIndex: 1 },
    ];
    const withSuit = computeArtifactGemRuneBonuses({
      tables: p7Tables,
      gems,
      activeSuitId: hitSuit.id,
    });
    expect(withSuit.activeGemSuit?.satisfied).toBe(true);
    expect(withSuit.flatBonuses.length).toBeGreaterThan(0);

    // 卸下一颗宝石后套装失效，不再累加套装加成
    const withoutYellow = computeArtifactGemRuneBonuses({
      tables: p7Tables,
      gems: [gems[0]!],
      activeSuitId: hitSuit.id,
    });
    expect(withoutYellow.activeGemSuit?.satisfied).toBe(false);
    expect(withoutYellow.powerDelta).toBeLessThan(withSuit.powerDelta);
  });

  it('符文 3/6/8 件共鸣套装按最高档位生效并安全封顶减伤', () => {
    const atkRuneRank5 = p7Tables.runes.templates.find((r) => r.runeType === 1 && r.rank === 5)!;
    const defRuneRank10 = p7Tables.runes.templates.find((r) => r.runeType === 2 && r.rank === 10)!;

    const threeRunes: P7RuneInstance[] = [0, 1, 2].map((slot) => ({
      id: `r_${slot}`,
      templateId: atkRuneRank5.id,
      runeType: atkRuneRank5.runeType,
      rank: 5,
      equippedHeroId: 'hero_1',
      slotIndex: slot,
    }));
    const set3 = resolveActiveRuneSet(threeRunes, p7Tables.runes.sets);
    expect(set3?.requiredCount).toBe(3);
    expect(set3?.minRank).toBe(5);

    const eightMaxRunes: P7RuneInstance[] = [0, 1, 2, 3, 4, 5, 6, 7].map((slot) => ({
      id: `rmax_${slot}`,
      templateId: defRuneRank10.id,
      runeType: defRuneRank10.runeType,
      rank: 10,
      equippedHeroId: 'hero_1',
      slotIndex: slot,
    }));
    const fullRes = computeArtifactGemRuneBonuses({ tables: p7Tables, runes: eightMaxRunes });
    expect(fullRes.activeRuneSet?.requiredCount).toBe(8);
    expect(fullRes.percentageBonuses.dmgReduction).toBeLessThanOrEqual(0.95);
  });

  it('与 computeHeroStats / computeHeroCombatPower 无缝集成且具备确定性', () => {
    const hero = seedHeroes[0]!;
    const art: P7ArtifactInstance = {
      id: 'a_main',
      templateId: 'artifact_2',
      level: 12,
      forgeTier: 0,
      equippedHeroId: 'hero_main',
    };
    const rune = p7Tables.runes.templates.find((r) => r.runeType === 5 && r.rank === 4)!;
    const runes: P7RuneInstance[] = [
      { id: 'r1', templateId: rune.id, runeType: rune.runeType, rank: 4, equippedHeroId: 'hero_main', slotIndex: 0 },
    ];
    const p7a = computeArtifactGemRuneBonuses({ tables: p7Tables, artifact: art, runes });
    const p7b = computeArtifactGemRuneBonuses({ tables: p7Tables, artifact: art, runes });
    expect(p7a).toEqual(p7b);

    const baseStats = computeHeroStats({ hero, level: 20, star: 3 });
    const boostedStats = computeHeroStats({
      hero,
      level: 20,
      star: 3,
      equipmentBonuses: p7a.flatBonuses,
      percentageBonuses: mergeP7PercentageModifiers({}, p7a.percentageBonuses),
    });
    expect(computeHeroCombatPower(boostedStats)).toBeGreaterThan(computeHeroCombatPower(baseStats));
  });
});
