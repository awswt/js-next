/**
 * Phase 9.5 WP10 REST 路由：装备/玄铁炼化、护符神铸、法宝降级/继承/制衡、
 * 宝石/符石、1,200 节点科技树按分支懒加载与研究。
 *
 * 所有写操作均在 `ctx.db.withTransaction` 内交由权威服务执行，失败整事务回滚。
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  Wp10AmuletEquipRequestSchema,
  Wp10AmuletExchangeRequestSchema,
  Wp10AmuletSwapRequestSchema,
  Wp10ArtifactEquipRequestSchema,
  Wp10ArtifactDowngradeRequestSchema,
  Wp10ArtifactExchangeRequestSchema,
  Wp10ArtifactForgeRequestSchema,
  Wp10ArtifactInheritRequestSchema,
  Wp10ArtifactMaterialExchangeRequestSchema,
  Wp10BatchForgeEquipmentRequestSchema,
  Wp10BuySilverPickRequestSchema,
  Wp10EnchantDigGoldManyRequestSchema,
  Wp10EnchantDigGoldRequestSchema,
  Wp10EnchantDigSliverRequestSchema,
  Wp10EnchantDragonProtectRequestSchema,
  Wp10EnchantEquipmentRequestSchema,
  Wp10EquipEquipmentRequestSchema,
  Wp10ForgeEquipmentRequestSchema,
  Wp10ForgeExchangeRequestSchema,
  Wp10GemPlaceRequestSchema,
  Wp10OrangeGemRemoveRequestSchema,
  Wp10GemSuitActivateRequestSchema,
  Wp10GemSynthesizeRequestSchema,
  Wp10GemTrainRequestSchema,
  Wp10RuneEquipRequestSchema,
  Wp10RuneExchangeRequestSchema,
  Wp10RuneFuseRequestSchema,
  Wp10RuneRapidUpRequestSchema,
  Wp10RuneSlotOpenRequestSchema,
  Wp10TechBranchQuerySchema,
  Wp10TechNodeUpRequestSchema,
  type Wp10EquipmentSetsResponse,
  type Wp10MutationResponse,
  type Wp10StateResponse,
  type Wp10TechBranchResponse,
} from '@js/shared';
import { ensureWp10Schema } from '../db/wp10-equipment-tech.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { resolveForgeEnhanceCap, summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { getAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activateGemSuit,
  batchForgeEquipment,
  buildEquipmentSetsResponse,
  buildWp10MutationResponse,
  buildWp10PlayerState,
  buyTechQueueSlot,
  clearTechQueueCd,
  disassembleAmulet,
  disassembleGem,
  buySilverPick,
  digEnchantGold,
  digEnchantGoldMany,
  digEnchantSliver,
  downgradeArtifact,
  enchantDragonProtect,
  enchantEquipment,
  equipAmulet,
  equipArtifact,
  equipRune,
  equipWp10Equipment,
  exchangeAmulet,
  exchangeArtifact,
  exchangeArtifactMaterial,
  exchangeForgeEquipment,
  exchangeRune,
  forgeArtifact,
  forgeAmulet,
  forgeEquipment,
  fuseRunes,
  getTechBranch,
  getTechBranches,
  getTechNode,
  inheritArtifact,
  loadWp10Catalog,
  loadWp10Tables,
  openAmuletSlot,
  openRuneSlot,
  placeGem,
  rapidUpRune,
  removeOrangeGem,
  researchTechNode,
  swapAmulet,
  synthesizeGem,
  trainGem,
  unequipRune,
  unloadGem,
  upgradeArtifact,
  zhihengArtifact,
  type Wp10ActionOutcome,
} from '../services/wp10-equipment-tech.js';
import { recordActivityQuestEvent, recordQuestEvent } from '../services/quests.js';
import type { DbExecutor } from '../db/client.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import {
  assertWave7CooldownReady,
  loadWave7CooldownConfig,
  recordWave7CooldownOutcome,
} from '../services/wave7-cooldowns.js';

type AuthRepoRunner = <T>(
  request: FastifyRequest,
  fn: (ctx: {
    repos: Repositories;
    tables: Awaited<ReturnType<typeof loadWp10Tables>>;
    playerId: string;
    now: number;
    nextRandom: () => number;
    tx: DbExecutor;
  }) => Promise<T>,
) => Promise<T>;

function parseIdParam(request: FastifyRequest, key = 'id'): string {
  const params = request.params as Record<string, unknown>;
  const value = params[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw appError('VALIDATION_ERROR', '缺少路径参数', { param: key });
  }
  return value;
}

function parseNodeId(request: FastifyRequest, key = 'id'): number {
  const raw = parseIdParam(request, key);
  const nodeId = Number(raw);
  if (!Number.isInteger(nodeId) || nodeId <= 0) {
    throw appError('VALIDATION_ERROR', '科技节点 ID 非法', { nodeId: raw });
  }
  return nodeId;
}

export const wp10EquipmentTechRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  // Ch.75：WP10 神铸/护符/法宝/宝石/符石/科技树 路由级等级硬锁（未达门槛统一 403 PREREQUISITE_NOT_MET）。
  const auth = requireAuthAndUnlock(ctx, 'wp10-equipment-tech');

  await ensureWp10Schema(ctx.db);

  const runAuth: AuthRepoRunner = (request, fn) => {
    const { playerId } = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const tables = await loadWp10Tables(ctx.tables.dir);
      return fn({
        repos,
        tables,
        playerId,
        now,
        nextRandom: () => ctx.nextSeed() / 0x1_0000_0000,
        tx,
      });
    });
  };

  const mutate = (
    request: FastifyRequest,
    fn: (params: {
      repos: Repositories;
      tables: Awaited<ReturnType<typeof loadWp10Tables>>;
      playerId: string;
      now: number;
      nextRandom: () => number;
      tx: DbExecutor;
    }) => Promise<Wp10ActionOutcome>,
  ): Promise<Wp10MutationResponse> =>
    runAuth(request, async (params) => {
      // Every WP10 mutation shares the per-player serialization lock before any
      // equipment/amulet/artifact/material read, so concurrent requests cannot
      // double-spend currency or mutate the same row from stale snapshots.
      await params.repos.players.findByIdForUpdate(params.playerId);
      const outcome = await fn(params);
      // ref: data/tables/seed/buildings.json bld_forge effects EQUIP_ENHANCE_PCT（铁匠铺强化收益）
      const equipEnhancePct = summarizeBuildingEffects(ctx.tables, await params.repos.buildings.listByPlayer(params.playerId)).equipEnhancePct;
      return buildWp10MutationResponse(params.repos, params.tables, params.playerId, outcome, params.now, { equipEnhancePct });
    });

  /* ------------------------------ 配置与状态 ------------------------------ */

  app.get('/wp10/catalog', { preHandler: auth }, async () => loadWp10Catalog(ctx.tables.dir));

  app.get('/wp10/state', { preHandler: auth }, async (request): Promise<Wp10StateResponse> => {
    const { state } = await runAuth(request, async ({ repos, tables, playerId, now }) => ({
      state: await buildWp10PlayerState(repos, tables, playerId, now, {
        equipEnhancePct: summarizeBuildingEffects(ctx.tables, await repos.buildings.listByPlayer(playerId)).equipEnhancePct,
      }),
    }));
    return { state };
  });

  /* ------------------------------ 装备 / 套装 ----------------------------- */

  app.get(
    '/equipment/sets',
    { preHandler: auth },
    async (request): Promise<Wp10EquipmentSetsResponse> =>
      runAuth(request, async ({ repos, tables, playerId, now }) => {
        const state = await buildWp10PlayerState(repos, tables, playerId, now, {
          equipEnhancePct: summarizeBuildingEffects(ctx.tables, await repos.buildings.listByPlayer(playerId)).equipEnhancePct,
        });
        return buildEquipmentSetsResponse(tables, state);
      }),
  );

  app.post('/equipment/forge', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ForgeEquipmentRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, tables, playerId, now, nextRandom }) => {
      const outcome = await forgeEquipment(repos, tables, playerId, body, now, nextRandom);
      await recordQuestEvent(repos, ctx.tables, playerId, { newbieType: 12, now });
      return outcome;
    });
  });

  app.post('/equipment/batch-forge', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10BatchForgeEquipmentRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now, nextRandom }) =>
      batchForgeEquipment(repos, tables, playerId, body, now, nextRandom),
    );
  });

  app.post('/equipment/forge/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ForgeExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeForgeEquipment(repos, tables, playerId, { equipmentId: body.equipmentId }, now),
    );
  });

  app.post('/equipment/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10EquipEquipmentRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, playerId, now }) => {
      const outcome = await equipWp10Equipment(repos, playerId, { equipmentId: id, heroId: body.heroId }, now);
      if (body.heroId) {
        await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 40, newbieType: 2, now });
      }
      return outcome;
    });
  });

  // R3-B · 08 装备附魔（对照原版 CSEquipmentEnchant_0x450 / EquipmentReinforceUI.cs L2177-2294）：
  // 仅武器/盔甲可附魔；铜钱取 enchant_prices[enhanceLevel+1].weapon|armor，强化石取 .enchant；
  // enchant_level < 玩家等级；up=1 档同时把装备主模板升到 equipment_mains.next_id。
  app.post('/equipment/:id/enchant', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    parseInput(Wp10EnchantEquipmentRequestSchema, request.body ?? {});
    await ensureWave7CooldownSchema(ctx.db);
    const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);
    return mutate(request, async ({ repos, tables, playerId, now, tx }) => {
      await assertWave7CooldownReady(tx, playerId, 2, cdCfg, now);
      // ref: data/tables/seed/game-config.json:198 maxEnhancePerForgeLevel=2 → 强化上限 = 铁匠铺等级 × maxEnhancePerForgeLevel
      const forgeRow = await repos.buildings.findByPlayerAndType(playerId, 'FORGE');
      const enhanceCap = resolveForgeEnhanceCap(ctx.tables, forgeRow?.level ?? 0);
      const outcome = await enchantEquipment(repos, tables, playerId, id, now, { enhanceCap });
      await recordWave7CooldownOutcome(tx, playerId, 2, { kind: 'SUCCESS_OP' }, cdCfg, now);
      await recordQuestEvent(repos, ctx.tables, playerId, {
        conditionType: 41,
        newbieType: 3,
        now,
      });
      // ref: quests.id=5003 condition_type=66 condition_param0=1 desc_detail=强化装备1次
      await recordQuestEvent(repos, ctx.tables, playerId, {
        conditionType: 66,
        questIds: [5003],
        now,
      });
      // ref: 原版 activity_quest_templates id=11 need_clear_times=2 tips='强化两件装备至40级'
      const enchantResult = outcome.result;
      if (
        enchantResult &&
        enchantResult.kind === 'equipment-enchant' &&
        enchantResult.enhanceLevel === 40
      ) {
        await recordActivityQuestEvent(repos, ctx.tables, playerId, { specialEvent: 'equip_to_40', now });
      }
      return outcome;
    });
  });

  /* --------------------- 08 采石（对照原版 EnchantUI.cs） ------------------- */

  // 银镐采集（CSEnchantDigSliver_0x339）：消耗 1 次 sliver_pick，仅在 enchant_times 时段窗口内；每日 05:00 重置
  app.post('/enchant/dig-sliver', { preHandler: auth }, async (request) => {
    parseInput(Wp10EnchantDigSliverRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, tables, playerId, now, nextRandom }) => {
      const outcome = await digEnchantSliver(repos, tables, playerId, now, nextRandom);
      await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 16, now });
      return outcome;
    });
  });

  // 金镐单抽（CSEnchantDigGoldNew_0x33C）：消耗 1 次 gold_pick_times（受 VIP goldenchantharvest_times 上限约束），
  // 元宝花费 = Σ enchant_harvest_golds[goldPickTimes+1]，命中龙脉且已有翻倍层数时进入保护待确认状态（CSEnchantDragonProtect_0x33B）
  app.post('/enchant/dig-gold', { preHandler: auth }, async (request) => {
    parseInput(Wp10EnchantDigGoldRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, tables, playerId, now, nextRandom }) => {
      const outcome = await digEnchantGold(repos, tables, playerId, now, nextRandom);
      await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 16, now });
      return outcome;
    });
  });

  // 金镐连抽（CSEnchantDigGoldMany_0x33A）：times ∈ [1,150]，一次性扣除 Σ enchant_harvest_golds 元宝，按顺序逐次结算
  app.post('/enchant/dig-gold-many', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10EnchantDigGoldManyRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, tables, playerId, now, nextRandom }) => {
      const outcome = await digEnchantGoldMany(repos, tables, playerId, body, now, nextRandom);
      await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 16, delta: body.times, now });
      return outcome;
    });
  });

  // 龙脉保护确认（CSEnchantDragonProtect_0x33B）：protect=true 保留翻倍层数并领取 id=2 行数量强化石；false 放弃翻倍领取 id=4 行数量
  app.post('/enchant/dragon-protect', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10EnchantDragonProtectRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      enchantDragonProtect(repos, tables, playerId, body, now),
    );
  });

  // 购买银镐（cs_buysilver → SCBuySilver_0x177）：元宝花费取 enchant_silver_purchase.gold_cost，每日购买次数受 VIP buy_silver 上限约束
  app.post('/enchant/buy-silver-pick', { preHandler: auth }, async (request) => {
    parseInput(Wp10BuySilverPickRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => buySilverPick(repos, tables, playerId, now));
  });

  /* ---------------------------------- 护符 --------------------------------- */

  app.post('/amulets/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10AmuletExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeAmulet(repos, tables, playerId, body, now),
    );
  });

  app.post('/amulets/:id/slot-open', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => openAmuletSlot(repos, tables, playerId, id, now));
  });

  app.post('/amulets/:id/forge', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => forgeAmulet(repos, tables, playerId, id, now));
  });

  // 原版护符互换（CSAmuletSwap）：把护符改配到目标武将（heroId）；若目标武将已佩戴其他护符则两者互换（对方护符移到本护符原佩戴武将），不消耗材料
  app.post('/amulets/:id/swap', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10AmuletSwapRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => swapAmulet(repos, playerId, id, body, now));
  });

  app.post('/amulets/:id/disassemble', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) =>
      disassembleAmulet(repos, tables, playerId, id, now),
    );
  });

  app.post('/amulets/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10AmuletEquipRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => equipAmulet(repos, playerId, id, body, now));
  });

  /* --------------------------------- 法宝 ---------------------------------- */

  app.post('/artifacts/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ArtifactExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeArtifact(repos, tables, playerId, body, now),
    );
  });

  app.post('/artifacts/:id/upgrade', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, async ({ repos, tables, playerId, now }) => {
      const outcome = await upgradeArtifact(repos, tables, playerId, id, now);
      await recordQuestEvent(repos, ctx.tables, playerId, { newbieType: 12, now });
      return outcome;
    });
  });

  app.post('/artifacts/:id/downgrade', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10ArtifactDowngradeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      downgradeArtifact(repos, tables, playerId, id, now, body.useGold === true),
    );
  });

  app.post('/artifacts/:id/inherit', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10ArtifactInheritRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      inheritArtifact(repos, tables, playerId, id, body, now),
    );
  });

  app.post('/artifacts/:id/zhiheng', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => zhihengArtifact(repos, tables, playerId, id, now));
  });

  app.post('/artifacts/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10ArtifactEquipRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, playerId, now }) => {
      const outcome = await equipArtifact(repos, playerId, id, body, now);
      if (body.heroId) {
        await recordQuestEvent(repos, ctx.tables, playerId, { newbieType: 4, now });
      }
      return outcome;
    });
  });

  // R3-B · 12 法宝材料兑换（铜钱 → 法宝精魄）
  app.post('/artifacts/material/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10ArtifactMaterialExchangeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeArtifactMaterial(repos, tables, playerId, body, now),
    );
  });

  // R3-B · 12 法宝锻造：消耗法宝精魄 + 铜钱提升 forgeLevel（放大法宝词条加成）
  app.post('/artifacts/:id/forge', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    parseInput(Wp10ArtifactForgeRequestSchema, request.body ?? {});
    return mutate(request, async ({ repos, tables, playerId, now }) => {
      const outcome = await forgeArtifact(repos, tables, playerId, id, now);
      await recordQuestEvent(repos, ctx.tables, playerId, { newbieType: 12, now });
      return outcome;
    });
  });

  /* --------------------------------- 宝石 ---------------------------------- */

  app.post('/gems/:id/train', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10GemTrainRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => trainGem(repos, tables, playerId, id, body, now));
  });

  app.post('/gems/:id/swap', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10GemPlaceRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, playerId, now }) => placeGem(repos, playerId, id, body, now));
  });

  app.post('/gems/:id/unload', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, playerId, now }) => unloadGem(repos, playerId, id, now));
  });

  app.post('/gems/:id/disassemble', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, tables, playerId, now }) => disassembleGem(repos, tables, playerId, id, now));
  });

  // 09 橙宝石（煌彩）摘除：原版需持有 ≥9 颗煌彩宝石、未镶嵌，免费得成长值×5 碎片，10 元宝得成长值×6.5 碎片
  app.post('/gems/:id/remove-orange', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10OrangeGemRemoveRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      removeOrangeGem(repos, tables, playerId, id, body.useGold === true, now),
    );
  });

  app.post('/gems/suits/activate', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10GemSuitActivateRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => activateGemSuit(repos, tables, playerId, body, now));
  });

  // R3-B · 09 宝石合成：消耗宝石精华 + 铜钱，按品质随机产出一枚 Lv.1 宝石
  app.post('/gems/synthesize', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10GemSynthesizeRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now, nextRandom }) =>
      synthesizeGem(repos, tables, playerId, body, now, nextRandom),
    );
  });

  /* --------------------------------- 符石 ---------------------------------- */

  app.post('/runes/:id/fuse', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneFuseRequestSchema, request.body ?? {});
    // ref: 原版 activitys.json id=7 收获铭石 属神格采矿 divinityHarvest；符石合成不触发 id=7
    return mutate(request, ({ repos, tables, playerId, now }) =>
      fuseRunes(repos, tables, playerId, id, body, now),
    );
  });

  app.post('/runes/:id/equip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneEquipRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => equipRune(repos, tables, playerId, id, body, now));
  });

  app.post('/runes/:id/unequip', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    return mutate(request, ({ repos, playerId, now }) => unequipRune(repos, playerId, id, now));
  });

  app.post('/runes/:id/rapid-up', { preHandler: auth }, async (request) => {
    const id = parseIdParam(request);
    const body = parseInput(Wp10RuneRapidUpRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => rapidUpRune(repos, tables, playerId, id, body, now));
  });

  // R3-B · 10 符石兑换：消耗符石碎片 + 铜钱，产出指定类型的 1 阶符石
  app.post('/runes/exchange', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10RuneExchangeRequestSchema, request.body ?? {});
    // ref: 原版 activitys.json id=7 收获铭石 属神格采矿 divinityHarvest；符石兑换不触发 id=7
    return mutate(request, ({ repos, tables, playerId, now }) =>
      exchangeRune(repos, tables, playerId, body, now),
    );
  });

  // R3-B · 10 符石开孔：按 rune_slot_rules 解锁基础槽位之外的扩展槽位
  app.post('/runes/slots/open', { preHandler: auth }, async (request) => {
    const body = parseInput(Wp10RuneSlotOpenRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) => openRuneSlot(repos, tables, playerId, body, now));
  });

  /* -------------------------------- 科技树 --------------------------------- */

  // Ch.76 P1-3：科技树只读分支接口同样受 WP10 登录 + 等级硬锁保护，不再允许匿名回退 0 级。
  app.get('/tech-tree/branches', { preHandler: auth }, async () => getTechBranches(ctx.tables.dir));

  const authedTechLevels = async (
    request: FastifyRequest,
  ): Promise<{ techLevels: Record<string, number> }> => {
    const { playerId } = getAuth(request);
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const tables = await loadWp10Tables(ctx.tables.dir);
      // 结算到期的排队研究后再读取当前分支等级
      const state = await buildWp10PlayerState(repos, tables, playerId, ctx.now());
      return { techLevels: state.techNodes };
    });
  };

  const branchHandler = async (request: FastifyRequest, branchOverride?: number): Promise<Wp10TechBranchResponse> => {
    const rawQuery = request.query as Record<string, unknown>;
    const parsed = parseInput(Wp10TechBranchQuerySchema, {
      ...rawQuery,
      ...(branchOverride !== undefined ? { branch: branchOverride } : {}),
    });
    const { techLevels } = await authedTechLevels(request);
    return getTechBranch(ctx.tables.dir, null, { ...parsed }).then((result) => ({
      ...result,
      nodes: result.nodes.map((node) => ({
        ...node,
        currentLevel: techLevels[String(node.id)] ?? 0,
      })),
    }));
  };

  app.get(
    '/tech-tree/branch',
    { preHandler: auth },
    async (request): Promise<Wp10TechBranchResponse> => branchHandler(request),
  );
  app.get(
    '/tech-tree/branch/:branch',
    { preHandler: auth },
    async (request): Promise<Wp10TechBranchResponse> => {
      const raw = parseIdParam(request, 'branch');
      const branch = Number(raw);
      if (!Number.isInteger(branch) || branch <= 0) throw appError('VALIDATION_ERROR', '科技分支非法', { branch: raw });
      return branchHandler(request, branch);
    },
  );

  app.get('/tech-tree/node/:id', { preHandler: auth }, async (request) => {
    const nodeId = parseNodeId(request);
    const { techLevels } = await authedTechLevels(request);
    return getTechNode(ctx.tables.dir, nodeId, techLevels[String(nodeId)] ?? 0);
  });

  app.get('/tech-tree/state', { preHandler: auth }, async (request): Promise<Wp10StateResponse> => {
    const { state } = await runAuth(request, async ({ repos, tables, playerId, now }) => ({
      state: await buildWp10PlayerState(repos, tables, playerId, now, {
        equipEnhancePct: summarizeBuildingEffects(ctx.tables, await repos.buildings.listByPlayer(playerId)).equipEnhancePct,
      }),
    }));
    return { state };
  });

  app.post('/tech-tree/node/:id/up', { preHandler: auth }, async (request) => {
    const nodeId = parseNodeId(request);
    const body = parseInput(Wp10TechNodeUpRequestSchema, request.body ?? {});
    return mutate(request, ({ repos, tables, playerId, now }) =>
      researchTechNode(repos, tables, playerId, nodeId, body, now),
    );
  });

  const queueBuyHandler = (request: FastifyRequest): Promise<Wp10MutationResponse> =>
    mutate(request, ({ repos, tables, playerId, now }) => buyTechQueueSlot(repos, tables, playerId, now));
  const cdClearHandler = (request: FastifyRequest): Promise<Wp10MutationResponse> =>
    mutate(request, ({ repos, tables, playerId, now }) => clearTechQueueCd(repos, tables, playerId, now));

  app.post('/tech-tree/queue-buy', { preHandler: auth }, async (request) => queueBuyHandler(request));
  app.post('/tech-tree/node/:id/queue-buy', { preHandler: auth }, async (request) => {
    parseNodeId(request);
    return queueBuyHandler(request);
  });
  app.post('/tech-tree/cd-clear', { preHandler: auth }, async (request) => cdClearHandler(request));
  app.post('/tech-tree/node/:id/cd-clear', { preHandler: auth }, async (request) => {
    parseNodeId(request);
    return cdClearHandler(request);
  });
};
