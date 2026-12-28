/**
 * Wave R5 主角四形态星阶天赋服务（原版 army_stars 760 行）。
 *
 * - 四形态（1001/1002/1003/1004）各自独立 190 星，逐星消耗原表行 practice + divine_soul，
 *   带 reqlevel 的行还要求主公等级达标（原版 GeniusUI 红点 / 升星门槛）；
 * - 服务端权威持久化修为 / 神魂 / 星灵节点，事务内原子校验形态拥有权、等级与余额并扣费升星；
 * - 汇总属性加成通过 loadMainHeroTalentBonuses 注入主角战斗与战力结算：
 *   当前形态自身星阶 + 四形态 isall 星阶 + 星灵科技平战属性（原版 apply_army_star / apply_star_tech 口径）。
 */
import {
  DEFAULT_MAIN_HERO_FORM_ID,
  INITIAL_MAIN_HERO_PRACTICE,
  MAIN_HERO_FORM_BY_ID,
  MAIN_HERO_TALENT_CONFIGS,
  MAIN_HERO_TALENT_MAX_STARS,
  addMainHeroTalentBonuses,
  buildMainHeroStarTechSummary,
  calcMainHeroFormTalentBonus,
  calcMainHeroFormUnlockProgress,
  calcMainHeroTalentActiveBonus,
  clampMainHeroTalentStars,
  getMainHeroTalentNextStep,
  isMainHeroTalentFormId,
  splitMainHeroTalentTierAndStar,
  type MainHeroProgressionConfig,
  type MainHeroTalentBonus,
  type MainHeroTalentFormPage,
  type MainHeroTalentUpgradeResponse,
  type MainHeroTalentsResponse,
} from '@js/shared';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { syncMainHeroProgression } from './main-hero.js';
import {
  ensureMainHeroCurrencies,
  loadMainHeroProgressionConfig,
  starTechFlatBonus,
  type MainHeroUnlockProgressMap,
} from './main-hero-star-progression.js';

function collectStarsByFormId(
  rows: ReadonlyArray<{ formId: string; stars: number }>,
): Record<string, number> {
  const starsByFormId: Record<string, number> = {};
  for (const row of rows) {
    starsByFormId[row.formId] = row.stars;
  }
  return starsByFormId;
}

export async function loadMainHeroTalentBonuses(
  repos: Repositories,
  playerId: string,
  tablesDir?: string,
): Promise<MainHeroTalentBonus> {
  const [rows, config, currencies, player] = await Promise.all([
    repos.mainHero.listTalents(playerId),
    loadMainHeroProgressionConfig(tablesDir),
    repos.mainHero.getCurrencies(playerId),
    repos.players.findById(playerId),
  ]);
  const starsByFormId = collectStarsByFormId(rows);
  const armyStarBonus = calcMainHeroTalentActiveBonus(
    config.armyStars,
    config.armyStarStarts,
    player?.mainHeroFormId || DEFAULT_MAIN_HERO_FORM_ID,
    starsByFormId,
  );
  const starTech = buildMainHeroStarTechSummary(config, {
    level: currencies?.starTechLevel ?? 0,
    practice: currencies?.practice ?? INITIAL_MAIN_HERO_PRACTICE,
  });
  return addMainHeroTalentBonuses(armyStarBonus, starTechFlatBonus(starTech));
}

function buildTalentPages(
  config: MainHeroProgressionConfig,
  ownedFormIds: ReadonlySet<string>,
  starsByFormId: Readonly<Record<string, number>>,
  currentFormId: string,
  progressMap?: MainHeroUnlockProgressMap,
): { pages: MainHeroTalentFormPage[]; totalBonuses: MainHeroTalentBonus } {
  const pages: MainHeroTalentFormPage[] = MAIN_HERO_TALENT_CONFIGS.map((cfg) => {
    const stars = clampMainHeroTalentStars(starsByFormId[cfg.formId] ?? 0);
    const { tier, starInTier } = splitMainHeroTalentTierAndStar(stars);
    const nextStep = getMainHeroTalentNextStep(
      config.armyStars,
      config.armyStarStarts,
      cfg.formId,
      stars,
    );
    const progress = progressMap?.get(cfg.formId);
    return {
      formId: cfg.formId,
      name: cfg.name,
      heroClass: cfg.heroClass,
      owned: ownedFormIds.has(cfg.formId),
      stars,
      maxStars: MAIN_HERO_TALENT_MAX_STARS,
      tier,
      starInTier,
      nextCost: nextStep ? { practice: nextStep.practice, divineSoul: nextStep.divineSoul } : null,
      nextReqLevel: nextStep ? nextStep.reqLevel : null,
      bonuses: calcMainHeroFormTalentBonus(
        config.armyStars,
        config.armyStarStarts,
        cfg.formId,
        stars,
      ),
      ...(progress
        ? {
            unlockProgress: progress.progress,
            previewUnlocked: progress.previewUnlocked,
            requiredLevel: progress.requiredLevel,
            requiredPractice: progress.requiredPractice,
          }
        : {}),
    };
  });
  return {
    pages,
    totalBonuses: calcMainHeroTalentActiveBonus(
      config.armyStars,
      config.armyStarStarts,
      currentFormId,
      starsByFormId,
    ),
  };
}

function buildProgressMap(
  config: MainHeroProgressionConfig,
  ownedFormIds: ReadonlySet<string>,
  starTechLevel: number,
): MainHeroUnlockProgressMap {
  const progressMap: MainHeroUnlockProgressMap = new Map();
  for (const cfg of MAIN_HERO_TALENT_CONFIGS) {
    const def = MAIN_HERO_FORM_BY_ID.get(cfg.formId);
    if (!def) continue;
    progressMap.set(
      cfg.formId,
      calcMainHeroFormUnlockProgress(
        cfg.formId,
        def.unlock,
        starTechLevel,
        ownedFormIds.has(cfg.formId),
        config.talentPagePreviewThreshold,
      ),
    );
  }
  return progressMap;
}

export async function getMainHeroTalentsState(
  db: DatabaseHandle,
  playerId: string,
  now: number,
  tablesDir?: string,
): Promise<MainHeroTalentsResponse> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 行级锁串行化同一玩家的货币初始化与升星扣费事务，防止 PG 并发撞主键或双扣/丢星
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { ownedFormIds } = await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    const [currencies, talentRows, config] = await Promise.all([
      ensureMainHeroCurrencies(repos, playerId, now),
      repos.mainHero.listTalents(playerId),
      loadMainHeroProgressionConfig(tablesDir),
    ]);
    const starsByFormId = collectStarsByFormId(talentRows);
    const progressMap = buildProgressMap(config, ownedFormIds, currencies.starTechLevel);
    const { pages, totalBonuses } = buildTalentPages(
      config,
      ownedFormIds,
      starsByFormId,
      player.mainHeroFormId || DEFAULT_MAIN_HERO_FORM_ID,
      progressMap,
    );
    return {
      currencies: { practice: currencies.practice, divineSoul: currencies.divineSoul },
      pages,
      totalBonuses,
    };
  });
}

export async function upgradeMainHeroTalent(
  db: DatabaseHandle,
  playerId: string,
  formId: string,
  now: number,
  tablesDir?: string,
): Promise<MainHeroTalentUpgradeResponse> {
  if (!isMainHeroTalentFormId(formId)) {
    throw appError('VALIDATION_ERROR', `无效的英雄形态天赋页：${formId}`);
  }
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    // 行级锁串行化同一玩家的货币初始化与升星扣费事务，防止 PG 并发撞主键或双扣/丢星
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const { ownedFormIds } = await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    if (!ownedFormIds.has(formId)) {
      throw appError('PREREQUISITE_NOT_MET', '尚未解锁该英雄形态，无法进行天赋升星');
    }
    const [currencies, talentRows, config] = await Promise.all([
      ensureMainHeroCurrencies(repos, playerId, now),
      repos.mainHero.listTalents(playerId),
      loadMainHeroProgressionConfig(tablesDir),
    ]);
    const starsByFormId = collectStarsByFormId(talentRows);
    const currentStars = starsByFormId[formId] ?? 0;
    const step = getMainHeroTalentNextStep(
      config.armyStars,
      config.armyStarStarts,
      formId,
      currentStars,
    );
    if (!step) {
      throw appError('CONFLICT', '该形态天赋已达满星（190/190）');
    }
    if (step.reqLevel !== null && player.level < step.reqLevel) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `主公等级不足：需要 Lv.${step.reqLevel}，当前 Lv.${player.level}，无法继续星阶突破`,
      );
    }
    const cost = { practice: step.practice, divineSoul: step.divineSoul };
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

    await repos.mainHero.upsertTalent(playerId, formId, nextStars, now);
    await repos.mainHero.upsertCurrencies(playerId, nextPractice, nextDivineSoul, now);

    starsByFormId[formId] = nextStars;
    const currentFormId = player.mainHeroFormId || DEFAULT_MAIN_HERO_FORM_ID;
    const progressMap = buildProgressMap(config, ownedFormIds, currencies.starTechLevel);
    const { pages, totalBonuses } = buildTalentPages(
      config,
      ownedFormIds,
      starsByFormId,
      currentFormId,
      progressMap,
    );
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
