/**
 * Phase 9 WP7 (P1-b): 主角四形态独立天赋升星服务。
 *
 * - 四形态（1001/1002/1003/1004）各自独立 190 星（19 阶 × 10 星），互不覆盖；
 * - 服务端权威持久化修为（practice）与神魂（divine_soul），事务内原子校验形态拥有权、余额并扣费升星；
 * - 汇总属性加成通过 loadMainHeroTalentBonuses 注入主角战斗与战力结算。
 */
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  MAIN_HERO_TALENT_CONFIGS,
  MAIN_HERO_TALENT_MAX_STARS,
  calcMainHeroFormTalentBonus,
  calcMainHeroTalentUpgradeCost,
  calcTotalMainHeroTalentBonuses,
  isMainHeroTalentFormId,
  splitMainHeroTalentTierAndStar,
  type MainHeroTalentBonus,
  type MainHeroTalentFormPage,
  type MainHeroTalentUpgradeResponse,
  type MainHeroTalentsResponse,
} from '@js/shared';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { syncMainHeroProgression } from './main-hero.js';

export async function loadMainHeroTalentBonuses(
  repos: Repositories,
  playerId: string,
): Promise<MainHeroTalentBonus> {
  const rows = await repos.mainHero.listTalents(playerId);
  if (rows.length === 0) {
    return { hpPct: 0, atkPct: 0, defPct: 0, spdFlat: 0, critRateBonus: 0 };
  }
  const starsByFormId: Record<string, number> = {};
  for (const row of rows) {
    starsByFormId[row.formId] = row.stars;
  }
  return calcTotalMainHeroTalentBonuses(starsByFormId);
}

async function ensureCurrencies(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<{ practice: number; divineSoul: number }> {
  const existing = await repos.mainHero.getCurrencies(playerId);
  if (existing) {
    return { practice: existing.practice, divineSoul: existing.divineSoul };
  }
  const created = await repos.mainHero.upsertCurrencies(
    playerId,
    INITIAL_MAIN_HERO_PRACTICE,
    INITIAL_MAIN_HERO_DIVINE_SOUL,
    now,
  );
  return { practice: created.practice, divineSoul: created.divineSoul };
}

function buildTalentPages(
  ownedFormIds: ReadonlySet<string>,
  starsByFormId: Readonly<Record<string, number>>,
): { pages: MainHeroTalentFormPage[]; totalBonuses: MainHeroTalentBonus } {
  const pages: MainHeroTalentFormPage[] = MAIN_HERO_TALENT_CONFIGS.map((cfg) => {
    const stars = Math.max(0, Math.min(MAIN_HERO_TALENT_MAX_STARS, starsByFormId[cfg.formId] ?? 0));
    const { tier, starInTier } = splitMainHeroTalentTierAndStar(stars);
    return {
      formId: cfg.formId,
      name: cfg.name,
      heroClass: cfg.heroClass,
      owned: ownedFormIds.has(cfg.formId),
      stars,
      maxStars: MAIN_HERO_TALENT_MAX_STARS,
      tier,
      starInTier,
      nextCost: calcMainHeroTalentUpgradeCost(stars),
      bonuses: calcMainHeroFormTalentBonus(cfg.formId, stars),
    };
  });
  return {
    pages,
    totalBonuses: calcTotalMainHeroTalentBonuses(starsByFormId),
  };
}

export async function getMainHeroTalentsState(
  db: DatabaseHandle,
  playerId: string,
  now: number,
): Promise<MainHeroTalentsResponse> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 行级锁串行化同一玩家的货币初始化与升星扣费事务，防止 PG 并发撞主键或双扣/丢星
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { ownedFormIds } = await syncMainHeroProgression(repos, playerId, now);
    const [currencies, talentRows] = await Promise.all([
      ensureCurrencies(repos, playerId, now),
      repos.mainHero.listTalents(playerId),
    ]);
    const starsByFormId: Record<string, number> = {};
    for (const row of talentRows) {
      starsByFormId[row.formId] = row.stars;
    }
    const { pages, totalBonuses } = buildTalentPages(ownedFormIds, starsByFormId);
    return { currencies, pages, totalBonuses };
  });
}

export async function upgradeMainHeroTalent(
  db: DatabaseHandle,
  playerId: string,
  formId: string,
  now: number,
): Promise<MainHeroTalentUpgradeResponse> {
  if (!isMainHeroTalentFormId(formId)) {
    throw appError('VALIDATION_ERROR', `无效的英雄形态天赋页：${formId}`);
  }
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 行级锁串行化同一玩家的货币初始化与升星扣费事务，防止 PG 并发撞主键或双扣/丢星
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { ownedFormIds } = await syncMainHeroProgression(repos, playerId, now);
    if (!ownedFormIds.has(formId)) {
      throw appError('PREREQUISITE_NOT_MET', '尚未解锁该英雄形态，无法进行天赋升星');
    }
    const [currencies, talentRows] = await Promise.all([
      ensureCurrencies(repos, playerId, now),
      repos.mainHero.listTalents(playerId),
    ]);
    const starsByFormId: Record<string, number> = {};
    for (const row of talentRows) {
      starsByFormId[row.formId] = row.stars;
    }
    const currentStars = starsByFormId[formId] ?? 0;
    const cost = calcMainHeroTalentUpgradeCost(currentStars);
    if (!cost) {
      throw appError('CONFLICT', '该形态天赋已达满星（190/190）');
    }
    if (currencies.practice < cost.practice) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `修为不足：需要 ${cost.practice}，当前仅有 ${currencies.practice}`,
      );
    }
    if (currencies.divineSoul < cost.divineSoul) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `神魂不足：需要 ${cost.divineSoul}，当前仅有 ${currencies.divineSoul}`,
      );
    }

    const nextStars = currentStars + 1;
    const nextPractice = currencies.practice - cost.practice;
    const nextDivineSoul = currencies.divineSoul - cost.divineSoul;

    await Promise.all([
      repos.mainHero.upsertTalent(playerId, formId, nextStars, now),
      repos.mainHero.upsertCurrencies(playerId, nextPractice, nextDivineSoul, now),
    ]);

    starsByFormId[formId] = nextStars;
    const { pages, totalBonuses } = buildTalentPages(ownedFormIds, starsByFormId);
    const page = pages.find((p) => p.formId === formId)!;
    const { tier, starInTier } = splitMainHeroTalentTierAndStar(nextStars);

    return {
      formId,
      stars: nextStars,
      tier,
      starInTier,
      cost,
      currencies: { practice: nextPractice, divineSoul: nextDivineSoul },
      page,
      totalBonuses,
    };
  });
}
