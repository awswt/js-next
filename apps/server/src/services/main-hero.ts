/**
 * Phase 9 WP7 (P0 + P1): 主角流派 / 形态与唯一主动战技切换 + 养成进度自动解锁服务。
 *
 * - 新号与旧存档默认仅拥有 1001 乱世英雄 + 2189 横扫千军；
 * - 六大流派来自原版 create_armys 创角池，由创角流程或 GM 调试显式赋权，3 个初始战技 limited_army=0 可跨形态使用；
 * - 1002/1003/1004 只展示原版星灵解锁条件；权威 star_techs / require_practice 系统接入前不自动发放；
 * - 切换免费、无冷却、不写任何货币扣减；严格校验拥有权与归一化星域兼容性。
 */
import {
  calcMainHeroFormUnlockProgress,
  DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID,
  DEFAULT_MAIN_HERO_FORM_ID,
  MAIN_HERO_FORM_BY_ID,
  MAIN_HERO_FORM_DEFS,
  MAIN_HERO_SKILL_BY_ID,
  MAIN_HERO_SKILL_DEFS,
  MAIN_HERO_STARTER_DEFS,
  evaluateMainHeroProgressionUnlocks,
  findNextMainHeroStarTechRow,
  getMainHeroCompatibleSkills,
  isMainHeroFormBattleReady,
  isMainHeroSkillBattleReady,
  isMainHeroSkillCompatible,
  type MainHeroFormsResponse,
  type MainHeroProgressionOverview,
  type MainHeroStarTechUpgradeResponse,
  type MainHeroSwitchRequest,
  type MainHeroSwitchResponse,
} from '@js/shared';
import { loadTables, type LoadedTables } from '../config/table-loader.js';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import {
  getMainHeroPracticeSnapshot,
  type MainHeroPracticeSnapshot,
} from './main-hero-star-progression.js';

export interface MainHeroSyncResult {
  currentFormId: string;
  currentActiveSkillId: string;
  ownedFormIds: Set<string>;
  ownedSkillIds: Set<string>;
  playerLevel: number;
  practice: number;
  starTechLevel: number;
  starTech: MainHeroPracticeSnapshot['starTech'];
  newlyUnlockedFormIds: string[];
  newlyUnlockedSkillIds: string[];
}

export async function syncMainHeroProgression(
  repos: Repositories,
  playerId: string,
  now: number,
  options: { tablesDir?: string } = {},
): Promise<MainHeroSyncResult> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const [existingForms, existingSkills] = await Promise.all([
    repos.mainHero.listForms(playerId),
    repos.mainHero.listSkills(playerId),
  ]);
  const { practice, starTechLevel, starTech, config } = await getMainHeroPracticeSnapshot(
    repos,
    playerId,
    options.tablesDir,
  );

  const ownedFormIds = new Set(existingForms.map((f) => f.formId));
  const ownedSkillIds = new Set(existingSkills.map((s) => s.skillId));

  // 存量存档兼容：升级前已通过旧版累计修为解锁星灵形态（1002/1003/1004）但 star_tech_level 仍为默认 0 时，
  // 按已拥有最高星灵形态的门槛回填 star_tech_level，避免平战属性归零与战力回退。
  let effectiveStarTechLevel = starTechLevel;
  let effectiveStarTech = starTech;
  if (effectiveStarTechLevel === 0) {
    let minBackfillLevel = 0;
    for (const def of MAIN_HERO_FORM_DEFS) {
      if (
        def.unlock.kind === 'star-tech' &&
        existingForms.some((f) => f.formId === def.id && f.source === 'star-tech')
      ) {
        minBackfillLevel = Math.max(minBackfillLevel, def.unlock.level);
      }
    }
    if (minBackfillLevel > 0) {
      const currencies = await repos.mainHero.getCurrencies(playerId);
      await repos.mainHero.upsertCurrencies(
        playerId,
        currencies?.practice ?? practice,
        currencies?.divineSoul ?? 50,
        now,
        minBackfillLevel,
      );
      const refreshed = await getMainHeroPracticeSnapshot(repos, playerId, options.tablesDir);
      effectiveStarTechLevel = refreshed.starTechLevel;
      effectiveStarTech = refreshed.starTech;
    }
  }

  const evaluation = evaluateMainHeroProgressionUnlocks({
    starTechLevel: effectiveStarTechLevel,
    starTechRows: config.starTechs,
  });
  const newlyUnlockedFormIds: string[] = [];
  const newlyUnlockedSkillIds: string[] = [];

  for (const item of evaluation.unlockedForms) {
    if (!ownedFormIds.has(item.formId)) {
      await repos.mainHero.addForm(playerId, item.formId, item.source, now);
      ownedFormIds.add(item.formId);
      newlyUnlockedFormIds.push(item.formId);
    }
  }
  for (const item of evaluation.unlockedSkills) {
    if (!ownedSkillIds.has(item.skillId)) {
      await repos.mainHero.addSkill(playerId, item.skillId, item.source, now);
      ownedSkillIds.add(item.skillId);
      newlyUnlockedSkillIds.push(item.skillId);
    }
  }

  let currentFormId = player.mainHeroFormId || DEFAULT_MAIN_HERO_FORM_ID;
  let currentActiveSkillId = player.mainHeroActiveSkillId || DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID;
  let needsUpdate = false;

  if (
    !MAIN_HERO_FORM_BY_ID.has(currentFormId) ||
    !ownedFormIds.has(currentFormId) ||
    !isMainHeroFormBattleReady(currentFormId)
  ) {
    currentFormId = DEFAULT_MAIN_HERO_FORM_ID;
    needsUpdate = true;
  }
  // 未迁移的默认选择由显式兼容桥承接；不能因为 GM 发放了可用战技就擅自替玩家换招。
  const isLegacyDefaultSelection =
    currentFormId === DEFAULT_MAIN_HERO_FORM_ID &&
    currentActiveSkillId === DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID &&
    ownedSkillIds.has(currentActiveSkillId) &&
    MAIN_HERO_SKILL_BY_ID.get(currentActiveSkillId)?.kind === 'active';
  if (
    !ownedSkillIds.has(currentActiveSkillId) ||
    (!isMainHeroSkillCompatible(currentActiveSkillId, currentFormId) && !isLegacyDefaultSelection)
  ) {
    const form = MAIN_HERO_FORM_BY_ID.get(currentFormId);
    const compatible = getMainHeroCompatibleSkills(currentFormId, ownedSkillIds);
    currentActiveSkillId =
      (form &&
      ownedSkillIds.has(form.defaultGiftSkillId) &&
      isMainHeroSkillCompatible(form.defaultGiftSkillId, currentFormId)
        ? form.defaultGiftSkillId
        : compatible[0]?.id) ?? DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID;
    needsUpdate = true;
  }

  if (needsUpdate) {
    await repos.players.update(playerId, {
      mainHeroFormId: currentFormId,
      mainHeroActiveSkillId: currentActiveSkillId,
      updatedAt: now,
    });
  }

  return {
    currentFormId,
    currentActiveSkillId,
    ownedFormIds,
    ownedSkillIds,
    playerLevel: player.level,
    practice,
    starTechLevel: effectiveStarTechLevel,
    starTech: effectiveStarTech,
    newlyUnlockedFormIds,
    newlyUnlockedSkillIds,
  };
}

/** 兼容旧名：同步主角默认与养成解锁状态。 */
export const ensureMainHeroDefaults = syncMainHeroProgression;

/** R3-C 主角进阶总览：修为、星灵节点、四形态解锁进度（供面板与接口复用）。 */
export async function getMainHeroProgressionOverview(
  db: DatabaseHandle,
  playerId: string,
  now: number,
  tablesDir?: string,
): Promise<MainHeroProgressionOverview> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const { ownedFormIds } = await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const snapshot = await getMainHeroPracticeSnapshot(repos, playerId, tablesDir);
    return {
      playerLevel: player.level,
      practice: snapshot.practice,
      divineSoul: snapshot.divineSoul,
      starTech: snapshot.starTech,
      forms: MAIN_HERO_FORM_DEFS.map((def) =>
        calcMainHeroFormUnlockProgress(
          def.id,
          def.unlock,
          snapshot.starTechLevel,
          ownedFormIds.has(def.id),
          snapshot.config.talentPagePreviewThreshold,
        ),
      ),
    };
  });
}

export async function getMainHeroFormsState(
  db: DatabaseHandle,
  playerId: string,
  now: number,
  tablesDir?: string,
): Promise<MainHeroFormsResponse> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const {
      currentFormId,
      currentActiveSkillId,
      ownedFormIds,
      ownedSkillIds,
      playerLevel,
      practice,
      starTechLevel,
      starTech,
    } = await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    const { config } = await getMainHeroPracticeSnapshot(repos, playerId, tablesDir);

    const forms = MAIN_HERO_FORM_DEFS.map((def) => {
      const normalSkill = MAIN_HERO_SKILL_BY_ID.get(def.normalSkillId);
      const compatibleSkillIds = MAIN_HERO_SKILL_DEFS.filter(
        (s) =>
          s.kind === 'active' &&
          isMainHeroFormBattleReady(def.id) &&
          isMainHeroSkillCompatible(s.id, def.id) &&
          ownedSkillIds.has(s.id),
      ).map((s) => s.id);

      const unlock =
        def.unlock.kind === 'initial'
          ? { kind: 'initial' as const }
          : {
              kind: 'star-tech' as const,
              level: def.unlock.level,
              requirePractice: def.unlock.requirePractice,
            };

      const unlockProgress = calcMainHeroFormUnlockProgress(
        def.id,
        def.unlock,
        starTechLevel,
        ownedFormIds.has(def.id),
        config.talentPagePreviewThreshold,
      );

      return {
        id: def.id,
        name: def.name,
        category: def.category,
        heroClass: def.heroClass,
        summary: def.summary,
        normalSkillId: def.normalSkillId,
        normalSkillName: normalSkill?.name ?? def.normalSkillId,
        defaultGiftSkillId: def.defaultGiftSkillId,
        starDomainId: def.starDomainId,
        owned: ownedFormIds.has(def.id),
        unlock,
        compatibleSkillIds,
        unlockProgress: unlockProgress.progress,
        previewUnlocked: unlockProgress.previewUnlocked,
        requiredLevel: unlockProgress.requiredLevel,
        requiredPractice: unlockProgress.requiredPractice,
      };
    });

    const skills = MAIN_HERO_SKILL_DEFS.filter((s) => s.kind === 'active').map((skill) => ({
      id: skill.id,
      name: skill.name,
      limitedArmyDomain: skill.limitedArmyDomain,
      description: skill.description,
      range: skill.battleSkill.range,
      damageType: skill.battleSkill.damageType,
      multiplier: skill.battleSkill.multiplier,
      owned: ownedSkillIds.has(skill.id),
    }));

    return {
      currentFormId,
      currentActiveSkillId,
      progression: {
        playerLevel,
        practice,
        starTechLevel,
        starTechValue: starTech.value,
        starTechEligibleCount: starTech.eligibleCount,
        starTechNextName: starTech.nextName,
        starTechNextRequirePractice: starTech.nextRequirePractice,
        talentPagePreviewThreshold: config.talentPagePreviewThreshold,
      },
      forms,
      skills,
    };
  });
}

export async function switchMainHero(
  db: DatabaseHandle,
  playerId: string,
  input: MainHeroSwitchRequest,
  now: number,
  tables?: LoadedTables,
): Promise<MainHeroSwitchResponse> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
    const { currentFormId, currentActiveSkillId, ownedFormIds, ownedSkillIds } =
      await syncMainHeroProgression(repos, playerId, now, { tablesDir: tables?.dir });

    const targetFormId = input.formId ?? currentFormId;
    const formDef = MAIN_HERO_FORM_BY_ID.get(targetFormId);
    if (!formDef) {
      throw appError('VALIDATION_ERROR', `未知的主角形态: ${targetFormId}`);
    }
    if (!ownedFormIds.has(targetFormId)) {
      const hint =
        formDef.unlock.kind === 'star-tech'
          ? `（需星灵科技达到 Lv.${formDef.unlock.level}）`
          : '（由创角流程或 GM 调试发放）';
      throw appError('MAIN_HERO_FORM_LOCKED', `尚未解锁形态「${formDef.name}」${hint}`);
    }
    if (!isMainHeroFormBattleReady(targetFormId)) {
      throw appError('PREREQUISITE_NOT_MET', `形态「${formDef.name}」的普攻战斗规则尚未接入`);
    }

    let targetSkillId: string;
    if (input.activeSkillId !== undefined) {
      const skillDef = MAIN_HERO_SKILL_BY_ID.get(input.activeSkillId);
      if (!skillDef || skillDef.kind !== 'active') {
        throw appError('VALIDATION_ERROR', `未知的主动战技: ${input.activeSkillId}`);
      }
      if (!ownedSkillIds.has(skillDef.id)) {
        throw appError('MAIN_HERO_SKILL_LOCKED', `尚未习得战技「${skillDef.name}」`);
      }
      if (!isMainHeroSkillBattleReady(skillDef.id)) {
        throw appError('PREREQUISITE_NOT_MET', `战技「${skillDef.name}」的战斗规则尚未接入`);
      }
      if (!isMainHeroSkillCompatible(skillDef.id, targetFormId)) {
        throw appError(
          'MAIN_HERO_SKILL_INCOMPATIBLE',
          `战技「${skillDef.name}」与形态「${formDef.name}」不兼容`,
        );
      }
      targetSkillId = skillDef.id;
    } else if (
      isMainHeroSkillCompatible(currentActiveSkillId, targetFormId) &&
      ownedSkillIds.has(currentActiveSkillId)
    ) {
      targetSkillId = currentActiveSkillId;
    } else if (
      ownedSkillIds.has(formDef.defaultGiftSkillId) &&
      isMainHeroSkillCompatible(formDef.defaultGiftSkillId, targetFormId)
    ) {
      targetSkillId = formDef.defaultGiftSkillId;
    } else {
      const compatible = getMainHeroCompatibleSkills(targetFormId, ownedSkillIds);
      if (compatible.length === 0) {
        throw appError('NO_COMPATIBLE_MAIN_HERO_SKILL', `形态「${formDef.name}」暂无可用的已拥有战技`);
      }
      targetSkillId = compatible[0]!.id;
    }

    const changed = targetFormId !== currentFormId || targetSkillId !== currentActiveSkillId;
    if (changed) {
      await repos.players.update(playerId, {
        mainHeroFormId: targetFormId,
        mainHeroActiveSkillId: targetSkillId,
        updatedAt: now,
      });
    }
    if (tables && targetFormId !== currentFormId) {
      await recordQuestEvent(repos, tables, playerId, { conditionType: 65, now });
    }

    const normalSkill = MAIN_HERO_SKILL_BY_ID.get(formDef.normalSkillId);
    const activeSkill = MAIN_HERO_SKILL_BY_ID.get(targetSkillId);

    return {
      formId: targetFormId,
      activeSkillId: targetSkillId,
      normalSkillId: formDef.normalSkillId,
      normalSkillName: normalSkill?.name ?? formDef.normalSkillId,
      activeSkillName: activeSkill?.name ?? targetSkillId,
      changed,
    };
  });
}

/**
 * GM 调试：为测试账号发放原版六个初始流派及其已接入可信战斗规则的初始战技。
 * 仅调用方（gm.ts）完成 GM 开关与权限校验后使用；不修改当前已装备的形态/战技，也不扣任何资源。
 */
export async function grantMainHeroStarterPool(
  repos: Repositories,
  playerId: string,
  now: number,
): Promise<{ addedFormIds: string[]; addedSkillIds: string[] }> {
  await syncMainHeroProgression(repos, playerId, now);
  const ownedFormIds = new Set((await repos.mainHero.listForms(playerId)).map((f) => f.formId));
  const ownedSkillIds = new Set((await repos.mainHero.listSkills(playerId)).map((s) => s.skillId));
  const addedFormIds: string[] = [];
  const addedSkillIds: string[] = [];
  for (const starter of MAIN_HERO_STARTER_DEFS) {
    if (!ownedFormIds.has(starter.templateId)) {
      await repos.mainHero.addForm(playerId, starter.templateId, 'gm', now);
      ownedFormIds.add(starter.templateId);
      addedFormIds.push(starter.templateId);
    }
    for (const skillId of starter.initialOwnedSkillIds) {
      // 未接入可信战斗语义的战技不伪装成已可用的初始战技发放。
      if (!isMainHeroSkillCompatible(skillId, starter.templateId) || !isMainHeroSkillBattleReady(skillId)) continue;
      if (!ownedSkillIds.has(skillId)) {
        await repos.mainHero.addSkill(playerId, skillId, 'gm', now);
        ownedSkillIds.add(skillId);
        addedSkillIds.push(skillId);
      }
    }
  }
  return { addedFormIds, addedSkillIds };
}

/**
 * Wave R5：参悟下一星灵节点（原版 CSStarTechUpgrade → SCStarTechUpgrade{level, practice}）。
 * 事务内校验余额、扣 require_practice 修为、持久化节点 id，并同步新解锁的形态与主动绝技。
 */
export async function upgradeMainHeroStarTech(
  db: DatabaseHandle,
  playerId: string,
  now: number,
  tablesDir?: string,
): Promise<MainHeroStarTechUpgradeResponse> {
  return db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    const snapshot = await getMainHeroPracticeSnapshot(repos, playerId, tablesDir);
    const nextRow = findNextMainHeroStarTechRow(snapshot.config.starTechs, snapshot.starTechLevel);
    if (!nextRow) {
      throw appError('CONFLICT', '星灵科技已全部点亮（196/196）');
    }
    const cost = Math.max(0, nextRow.require_practice);
    if (snapshot.practice < cost) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `修为不足：需要 ${cost}，当前仅有 ${snapshot.practice}`,
      );
    }
    const nextPractice = snapshot.practice - cost;
    await repos.mainHero.upsertCurrencies(
      playerId,
      nextPractice,
      snapshot.divineSoul,
      now,
      nextRow.id,
    );
    const sync = await syncMainHeroProgression(repos, playerId, now, { tablesDir });
    const after = await getMainHeroPracticeSnapshot(repos, playerId, tablesDir);
    // 青龙任务按逻辑节点进度（value=33 心宿五）判定；seed 行的 id 为编码值，不能作为阈值。
    if (nextRow.value >= 33) {
      const tables = await loadTables({ tablesDir });
      await recordActivityQuestEvent(repos, tables, playerId, {
        specialEvent: 'spirit_qinglong_5',
        now,
      });
    }
    return {
      level: after.starTechLevel,
      value: after.starTech.value,
      nodeId: nextRow.id,
      nodeName: nextRow.name,
      nodeValue: nextRow.value,
      cost,
      currencies: { practice: nextPractice, divineSoul: snapshot.divineSoul },
      starTech: after.starTech,
      newlyUnlockedFormIds: sync.newlyUnlockedFormIds,
      newlyUnlockedSkillIds: sync.newlyUnlockedSkillIds,
    };
  });
}
