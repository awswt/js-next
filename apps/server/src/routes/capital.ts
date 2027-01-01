/**
 * /api/v1/capital/* — 建筑升级、产量领取、岛屿事件交互。
 * 所有资源扣减/产出与事件结算均在 withTransaction 内完成。
 */
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import {
  BUILDING_TYPE_LABELS,
  BuildingCollectRequestSchema,
  BuildingUpgradeParamsSchema,
  BuildingUpgradeRequestSchema,
  CityEventInteractParamsSchema,
  CityEventInteractRequestSchema,
  calcBuildingAccelerateGoldCost,
  calcBuildingUpgradeCost,
  getBuildingUnlockLevel,
  isBuildingUnlocked,
  simulateBattle,
  type BuildingCollectItem,
  type BuildingCollectResponse,
  type BuildingType,
  type BuildingUpgradeResponse,
  type CityEventInteractResponse,
  type Reward,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { parseEventPayload } from '../domain/city-events.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import {
  getBuildingLevelDefinition,
  parseTechSpiritRow,
  summarizeBuildingEffects,
} from '../domain/player-modifiers.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { AppError, appError, parseInput } from '../lib/errors.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import {
  pendingProductionForBuilding,
  settlePlayerState,
} from '../services/player-state.js';
import { applyRewards } from '../services/rewards.js';
import { recordQuestEvent } from '../services/quests.js';

const RESOURCE_REWARD_TYPES: Readonly<Record<string, Reward['type']>> = {
  copper: 'COPPER',
  gold: 'GOLD',
  spirit: 'SPIRIT',
  stamina: 'STAMINA',
  friendship: 'FRIENDSHIP',
};

/** 把建筑产量映射为可入账的奖励列表（只包含正数产量）。 */
function productionRewards(resources: Readonly<Record<string, number>>): Reward[] {
  const rewards: Reward[] = [];
  for (const [resource, amount] of Object.entries(resources)) {
    const rewardType = RESOURCE_REWARD_TYPES[resource];
    if (rewardType && amount > 0) rewards.push({ type: rewardType, amount });
  }
  return rewards;
}

export const capitalRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  app.post(
    '/capital/buildings/:type/upgrade',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(BuildingUpgradeParamsSchema, request.params);
      const body = parseInput(BuildingUpgradeRequestSchema, request.body ?? {});
      const now = ctx.now();

      const response: BuildingUpgradeResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        let player = await repos.players.findByIdForUpdate(auth.playerId);
        if (!player) throw appError('NOT_FOUND', '玩家不存在');

        if (!isBuildingUnlocked(params.type, player.level)) {
          const requiredLevel = getBuildingUnlockLevel(params.type);
          const label = BUILDING_TYPE_LABELS[params.type] ?? params.type;
          throw new AppError(
            'PREREQUISITE_NOT_MET',
            `需要主公达到 Lv.${requiredLevel} 解锁「${label}」（当前 Lv.${player.level}）`,
            403,
            { buildingType: params.type, requiredLevel, currentLevel: player.level },
          );
        }

        const buildingRow = await repos.buildings.findByPlayerAndType(auth.playerId, params.type);
        if (!buildingRow) throw appError('BUILDING_NOT_FOUND', `未找到建筑: ${params.type}`);
        const buildingDef = ctx.tables.buildingsByType.get(params.type);
        if (!buildingDef) throw appError('BUILDING_NOT_FOUND', `未找到建筑配置: ${params.type}`);

        if (buildingRow.upgradeFinishAt !== null) {
          throw appError('BUILDING_UPGRADING', '该建筑正在升级中，请等待完工');
        }
        if (buildingRow.level >= buildingDef.maxLevel) {
          throw appError('BUILDING_MAX_LEVEL', '该建筑已达到最高等级');
        }

        if (params.type !== 'MAIN_HALL') {
          const mainHallRow = await repos.buildings.findByPlayerAndType(auth.playerId, 'MAIN_HALL');
          if (!mainHallRow) throw appError('BUILDING_NOT_FOUND', '主殿不存在');
          const mainHallEffects = summarizeBuildingEffects(ctx.tables, [mainHallRow]);
          const allowedMax = mainHallEffects.maxBuildingLevel ?? 1;
          if (buildingRow.level + 1 > allowedMax) {
            throw appError('BUILDING_MAX_LEVEL', `其他建筑等级不能超过主殿解锁上限（当前上限 ${allowedMax} 级）`, {
              buildingType: params.type,
              currentLevel: buildingRow.level,
              allowedMax,
            });
          }
        }

        // 产量分段：升级开始前按【旧等级】把 [lastCollectedAt, now) 的产出立即入账，
        // 随后把 lastCollectedAt 锚定到完工时刻；施工期间不产出，完工后按新等级从 finishAt 起算。
        // 这样挂机后再升级也不会把升级前的时间按新等级回溯计产。
        const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(auth.playerId));
        const currentLevelDef = getBuildingLevelDefinition(ctx.tables, buildingRow.buildingType, buildingRow.level);
        if (currentLevelDef) {
          const accrued = pendingProductionForBuilding(
            ctx.tables,
            techSpirit.techLevels,
            currentLevelDef.productionPerHour,
            buildingRow.lastCollectedAt,
            now,
          );
          const accruedRewards = productionRewards(accrued);
          if (accruedRewards.length > 0) {
            await applyRewards(repos, ctx.tables, auth.playerId, accruedRewards, now);
            const refreshed = await repos.players.findById(auth.playerId);
            if (refreshed) player = refreshed;
          }
        }

        const cost = calcBuildingUpgradeCost(buildingDef, buildingRow.level + 1);
        if (player.copper < cost.copperCost) {
          throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法升级建筑', {
            resource: 'copper',
            required: cost.copperCost,
            current: player.copper,
          });
        }
        // 原版建筑升级加速须支付元宝：goldConsume(ts) = ceil(ts / 1800)（TD-SRV-054）。
        // ref: js-origin source/Assembly-CSharp-firstpass/Database/Building.cs:122-141
        const accelerateGoldCost =
          body.accelerate === true ? calcBuildingAccelerateGoldCost(cost.timeSec) : 0;
        if (accelerateGoldCost > 0 && player.gold < accelerateGoldCost) {
          throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法加速建筑升级', {
            resource: 'gold',
            required: accelerateGoldCost,
            current: player.gold,
          });
        }

        const finishAt =
          body.accelerate === true || cost.timeSec === 0 ? now : now + cost.timeSec * 1000;

        await repos.players.update(auth.playerId, {
          copper: player.copper - cost.copperCost,
          gold: player.gold - accelerateGoldCost,
          updatedAt: now,
        });
        await repos.buildings.update(buildingRow.id, {
          upgradeFinishAt: finishAt,
          lastCollectedAt: finishAt,
          updatedAt: now,
        });
        await recordQuestEvent(repos, ctx.tables, auth.playerId, {
          conditionType: 47,
          newbieType: 10,
          now,
        });

        // 加速/零耗时升级通过立即再次惰性结算完成；普通升级保留升级中状态。
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const building = playerState.buildings.find((item) => item.buildingType === params.type);
        if (!building) throw appError('BUILDING_NOT_FOUND', `未找到建筑: ${params.type}`);
        return {
          building,
          cost: { copper: cost.copperCost, timeSec: cost.timeSec, finishAt },
          playerState,
        };
      });
      return response;
    },
  );

  app.post(
    '/capital/buildings/collect',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(BuildingCollectRequestSchema, request.body ?? {});
      const now = ctx.now();

      const response: BuildingCollectResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const player = await repos.players.findById(auth.playerId);
        if (!player) throw appError('NOT_FOUND', '玩家不存在');

        if (body.buildingType && !isBuildingUnlocked(body.buildingType, player.level)) {
          const requiredLevel = getBuildingUnlockLevel(body.buildingType);
          const label = BUILDING_TYPE_LABELS[body.buildingType] ?? body.buildingType;
          throw new AppError(
            'PREREQUISITE_NOT_MET',
            `需要主公达到 Lv.${requiredLevel} 解锁「${label}」（当前 Lv.${player.level}）`,
            403,
            { buildingType: body.buildingType, requiredLevel, currentLevel: player.level },
          );
        }

        const buildingRows = await repos.buildings.listByPlayer(auth.playerId);
        const selected = body.buildingType
          ? buildingRows.filter((row) => row.buildingType === body.buildingType)
          : buildingRows.filter((row) =>
              isBuildingUnlocked(row.buildingType as BuildingType, player.level),
            );
        if (body.buildingType && selected.length === 0) {
          throw appError('BUILDING_NOT_FOUND', `未找到建筑: ${body.buildingType}`);
        }
        if (body.buildingType && selected.some((row) => row.upgradeFinishAt !== null)) {
          throw appError('BUILDING_UPGRADING', '该建筑正在升级中，完工后才可领取产出');
        }
        // 全量领取时跳过升级中的建筑；其 lastCollectedAt 已锚定到完工时刻。
        const targets = selected.filter((row) => row.upgradeFinishAt === null);

        const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(auth.playerId));
        const collected: BuildingCollectItem[] = [];
        const totals: Record<string, number> = {};
        const rewardList: Reward[] = [];

        for (const row of targets) {
          const def = getBuildingLevelDefinition(ctx.tables, row.buildingType, row.level);
          if (!def) continue;
          const periodStart = row.lastCollectedAt;
          const resources = pendingProductionForBuilding(
            ctx.tables,
            techSpirit.techLevels,
            def.productionPerHour,
            periodStart,
            now,
          );
          let hasYield = false;
          for (const [resource, amount] of Object.entries(resources)) {
            if (amount <= 0) continue;
            hasYield = true;
            totals[resource] = (totals[resource] ?? 0) + amount;
            const rewardType = RESOURCE_REWARD_TYPES[resource];
            if (rewardType) rewardList.push({ type: rewardType, amount });
          }
          // 仅当有实际整数产出时才推进 lastCollectedAt：避免无产出建筑无效写库，
          // 且避免累计不足 1 单位时频繁点击收菜把余数进度清零。
          if (!hasYield) continue;
          await repos.buildings.update(row.id, { lastCollectedAt: now, updatedAt: now });
          collected.push({
            buildingType: row.buildingType as BuildingCollectItem['buildingType'],
            resources,
            periodStart,
            periodEnd: now,
          });
        }

        if (rewardList.length > 0) {
          await applyRewards(repos, ctx.tables, auth.playerId, rewardList, now);
        }
        if (collected.length > 0) {
          await recordQuestEvent(repos, ctx.tables, auth.playerId, {
            activityId: 1,
            uiButtonId: 1,
            conditionType: 50,
            newbieType: 13,
            now,
          });
        }
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        return { collected, resources: totals, playerState };
      });
      return response;
    },
  );

  app.post(
    '/capital/events/:eventId/interact',
    { preHandler: requireAuth(ctx) },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(CityEventInteractParamsSchema, request.params);
      parseInput(CityEventInteractRequestSchema, request.body ?? {});
      const now = ctx.now();

      const response: CityEventInteractResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);

        const eventRow = await repos.events.findByIdForPlayer(params.eventId, auth.playerId);
        if (!eventRow) throw appError('EVENT_NOT_FOUND', '事件不存在');
        if (eventRow.status === 'COMPLETED') {
          throw appError('EVENT_ALREADY_CLAIMED', '该事件已完成，不能重复领取');
        }
        if (eventRow.status === 'EXPIRED') {
          throw appError('EVENT_EXPIRED', '该事件已过期');
        }

        const payload = parseEventPayload(eventRow);
        const eventRewards: Reward[] = payload.rewards.map((reward) => ({ ...reward }));

        if (eventRow.eventType === 'BEAST') {
          const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(auth.playerId));
          const battleContext = await loadPlayerBattleContext(repos, ctx.tables, auth.playerId, techSpirit);
          if (battleContext.units.length === 0) {
            throw appError('FORMATION_INVALID', '请先布阵再挑战妖兽');
          }
          const enemyUnits = buildEnemyUnits(payload.enemies ?? [], ctx.tables);
          if (enemyUnits.length === 0) {
            throw appError('INTERNAL_ERROR', '妖兽事件未配置有效敌人');
          }
          const seed = ctx.nextSeed();
          const battleReport = simulateBattle({
            mode: 'PVE',
            seed,
            units: [...battleContext.units, ...enemyUnits],
            ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
          });
          const won = battleReport.summary.winnerSide === 'PLAYER';
          const rewards = won
            ? await applyRewards(repos, ctx.tables, auth.playerId, eventRewards, now)
            : [];
          if (won) {
            await repos.events.update(eventRow.id, { status: 'COMPLETED', finishedAt: now });
            await recordQuestEvent(repos, ctx.tables, auth.playerId, {
              activityId: 15,
              uiButtonId: 1,
              conditionType: 34,
              now,
            });
          }
          const replayId = randomUUID();
          await repos.replays.create({
            id: replayId,
            playerId: auth.playerId,
            opponentId: eventRow.id,
            mode: 'PVE',
            stageId: null,
            seed,
            won,
            reportJson: JSON.stringify(battleReport),
            rewardsJson: JSON.stringify(rewards),
            createdAt: now,
          });
          const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
          const event = playerState.events.find((item) => item.id === eventRow.id);
          if (!event) throw appError('EVENT_NOT_FOUND', '事件状态刷新失败');
          return { event, rewards, battleReport, replayId, playerState };
        }

        // TREASURE / ORE：直接领取并完成
        const rewards = await applyRewards(repos, ctx.tables, auth.playerId, eventRewards, now);
        await repos.events.update(eventRow.id, { status: 'COMPLETED', finishedAt: now });
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const event = playerState.events.find((item) => item.id === eventRow.id);
        if (!event) throw appError('EVENT_NOT_FOUND', '事件状态刷新失败');
        return { event, rewards, battleReport: null, replayId: null, playerState };
      });
      return response;
    },
  );
};
