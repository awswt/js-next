/**
 * 内置 GM 测试账号：启动时按配置幂等拉满玩家养成数据，便于验证完整主流程。
 *
 * - 数值全部来自 `data/tables/seed/gm.json`，代码只负责读取与落库；
 * - 仅在显式传入 `gmAccount` 或设置环境变量 `GM_PASSWORD` 时启用，未配置时完全不影响普通账号；
 * - 口令由 scrypt 散列入库，只从环境变量或调用方读取，绝不写日志/配置文件。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  EQUIPMENT_SLOTS,
  PasswordSchema,
  PlayerNameSchema,
  QUALITIES,
  UsernameSchema,
  getVipGrowthFloorForLevel,
  type EquipmentSlot,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { createDatabase, type DatabaseHandle } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import type {
  NewPlayerBuildingRow,
  NewPlayerHeroRow,
  PlayerBuildingRow,
} from '../db/schema.js';
import { createNewPlayer } from '../db/seed.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { summarizeBuildingEffects } from '../domain/player-modifiers.js';
import { settlePlayerState } from './player-state.js';

const NonNegativeIntSchema = z.number().int().min(0).max(2_000_000_000);
const PositiveIntSchema = z.number().int().min(1).max(2_000_000_000);

/** gm.json 的强类型契约：只允许表中声明的字段，防止拼写错误静默失效。 */
export const GmProfileSchema = z
  .object({
    name: PlayerNameSchema,
    playerLevel: PositiveIntSchema.max(999),
    playerExp: NonNegativeIntSchema,
    vipLevel: NonNegativeIntSchema.max(999),
    copper: NonNegativeIntSchema,
    gold: NonNegativeIntSchema,
    spirit: NonNegativeIntSchema,
    maxStamina: PositiveIntSchema,
    stamina: PositiveIntSchema,
    friendship: NonNegativeIntSchema,
    checkinStreak: NonNegativeIntSchema.max(100_000),
    heroStar: PositiveIntSchema.max(5),
    heroExp: NonNegativeIntSchema,
    equipEnhanceLevel: NonNegativeIntSchema,
    inventoryQuantity: PositiveIntSchema,
  })
  .strict()
  .refine((profile) => profile.stamina <= profile.maxStamina, {
    message: 'stamina 不得大于 maxStamina',
    path: ['stamina'],
  });
export type GmProfile = z.infer<typeof GmProfileSchema>;

const GmAccountOptionsSchema = z
  .object({
    username: UsernameSchema,
    password: PasswordSchema,
    name: PlayerNameSchema.optional(),
    resetProgress: z.boolean().optional(),
  })
  .strict();
export type GmAccountOptions = z.infer<typeof GmAccountOptionsSchema>;

export interface EnsureGmPlayerResult {
  userId: string;
  playerId: string;
  username: string;
  createdUser: boolean;
  createdPlayer: boolean;
  resetProgress: boolean;
  combatPower: number;
}

function formatIssues(issues: readonly { path: PropertyKey[]; message: string }[]): string {
  return issues
    .slice(0, 8)
    .map((issue) => `${issue.path.map(String).join('.') || '<root>'}: ${issue.message}`)
    .join('; ');
}

/** 读取并校验 GM 数值配置；损坏时抛出明确错误，避免带病启动。 */
export async function loadGmProfile(tables: Pick<LoadedTables, 'dir'>): Promise<GmProfile> {
  const file = path.join(tables.dir, 'gm.json');
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    throw new Error(`无法读取 GM 配置 ${file}`, { cause: error });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new Error(`GM 配置 ${file} JSON 解析失败`, { cause: error });
  }
  const parsed = GmProfileSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error(`GM 配置 ${file} 校验失败：${formatIssues(parsed.error.issues)}`);
  }
  return parsed.data;
}

/**
 * 解析内置 GM 开关：
 * - `false` 强制关闭；
 * - 显式对象直接使用并校验；
 * - 否则读取 `GM_PASSWORD`（未设置即不启用）、`GM_USERNAME`（默认 gm_admin，需满足注册用户名规则）、`GM_NAME`、`GM_RESET_PROGRESS`。
 */
export function resolveGmAccountConfig(
  explicit?: GmAccountOptions | false,
  env: NodeJS.ProcessEnv = process.env,
): GmAccountOptions | null {
  if (explicit === false) return null;
  let candidate: unknown;
  if (explicit !== undefined) {
    candidate = explicit;
  } else {
    const password = env.GM_PASSWORD;
    if (typeof password !== 'string' || password.length === 0) return null;
    const resetRaw = (env.GM_RESET_PROGRESS ?? '').trim().toLowerCase();
    candidate = {
      username: env.GM_USERNAME?.trim() || 'gm_admin',
      password,
      ...(env.GM_NAME?.trim() ? { name: env.GM_NAME.trim() } : {}),
      resetProgress: resetRaw === '1' || resetRaw === 'true',
    };
  }
  const parsed = GmAccountOptionsSchema.safeParse(candidate);
  if (!parsed.success) {
    // 校验错误只包含字段路径/约束，不回显密码值。
    throw new Error(`内置 GM 账号配置非法：${formatIssues(parsed.error.issues)}`);
  }
  return parsed.data;
}

/** 为每个装备槽挑选品质最高、同品质基础售价最高的装备。 */
export function buildGmEquipment(
  tables: LoadedTables,
  enhanceLevel: number,
): Record<EquipmentSlot, { itemId: string; enhanceLevel: number }> {
  const result = {} as Record<EquipmentSlot, { itemId: string; enhanceLevel: number }>;
  for (const slot of EQUIPMENT_SLOTS) {
    const slotItems = tables.items.filter((item) => item.category === 'EQUIPMENT' && item.slot === slot);
    const coreSlotItems = slotItems.filter((item) => !item.id.startsWith('item_orig_'));
    const pool = coreSlotItems.length > 0 ? coreSlotItems : slotItems;
    const candidates = pool
      .sort((a, b) => {
        const qualityDiff = QUALITIES.indexOf(b.quality) - QUALITIES.indexOf(a.quality);
        if (qualityDiff !== 0) return qualityDiff;
        if (b.basePrice !== a.basePrice) return b.basePrice - a.basePrice;
        return a.id.localeCompare(b.id);
      });
    const best = candidates[0];
    if (!best) throw new Error(`配置表 items 缺少可用的 ${slot} 装备，无法生成 GM 装备`);
    result[slot] = { itemId: best.id, enhanceLevel };
  }
  return result;
}

/**
 * 在当前数据库内创建或刷新内置 GM 测试账号（幂等）。
 * `resetProgress` 为 true 时清空征战进度与主线指针，便于反复执行全流程回归。
 */
export async function ensureGmPlayer(
  handle: DatabaseHandle,
  tables: LoadedTables,
  options: GmAccountOptions,
  now: number = Date.now(),
): Promise<EnsureGmPlayerResult> {
  const config = GmAccountOptionsSchema.parse(options);
  const profile = await loadGmProfile(tables);
  const passwordHash = await hashPassword(config.password);
  const displayName = (config.name ?? profile.name).trim().slice(0, 24) || profile.name;
  const equipment = buildGmEquipment(tables, profile.equipEnhanceLevel);
  const equipmentJson = JSON.stringify(equipment);
  // 护符/法宝槽：在装备饰品之外额外佩戴当前品质最高的饰品，使基础加成同样拉满。
  const amuletId = equipment.ACCESSORY.itemId;
  // 受管标记落库在不可被注册流程指定的确定性主键上；普通注册用户使用随机 UUID。
  const managedUserId = `gm-managed:${config.username}`;

  return handle.withTransaction(async (tx) => {
    const repos = createRepositories(tx);

    // 1) 非游客账号（密码仅存散列）
    const existingUser = await repos.users.findByUsername(config.username);
    let userId: string;
    let createdUser = false;
    if (existingUser) {
      // 不允许把公开注册的同名普通账号升级成 GM：否则旧 JWT 会直接继承管理权限。
      // 只接受带受管主键标记且口令仍匹配的账号，重复启动保持幂等；口令轮换须走显式迁移。
      if (
        existingUser.id !== managedUserId ||
        existingUser.isGuest ||
        !existingUser.passwordHash ||
        !(await verifyPassword(config.password, existingUser.passwordHash))
      ) {
        throw new Error(
          `内置 GM 账号 "${config.username}" 已存在但不是由当前 GM 口令创建，拒绝接管既有账号`,
        );
      }
      userId = existingUser.id;
      await repos.users.update(existingUser.id, { lastLoginAt: now });
    } else {
      userId = managedUserId;
      await repos.users.create({
        id: userId,
        username: config.username,
        passwordHash,
        isGuest: false,
        createdAt: now,
        lastLoginAt: now,
      });
      createdUser = true;
    }

    // 2) 玩家实体：不存在则复用普通建号工厂，再统一灌满养成
    let player = await repos.players.findByUserId(userId);
    let createdPlayer = false;
    if (!player) {
      const created = await createNewPlayer(repos, tables, { userId, name: displayName, now });
      player = await repos.players.findById(created.playerId);
      if (!player) throw new Error('内置 GM 玩家创建后未能读取到角色记录');
      createdPlayer = true;
    }
    const playerId = player.id;

    // 3) 全建筑满级
    let buildingRows: PlayerBuildingRow[] = await repos.buildings.listByPlayer(playerId);
    const missingBuildings: NewPlayerBuildingRow[] = [];
    for (const def of tables.buildings) {
      const existing = buildingRows.find((row) => row.buildingType === def.type);
      if (existing) {
        await repos.buildings.update(existing.id, {
          level: def.maxLevel,
          lastCollectedAt: now,
          upgradeFinishAt: null,
          updatedAt: now,
        });
        buildingRows = buildingRows.map((row) =>
          row.id === existing.id
            ? { ...row, level: def.maxLevel, lastCollectedAt: now, upgradeFinishAt: null, updatedAt: now }
            : row,
        );
      } else {
        missingBuildings.push({
          playerId,
          buildingType: def.type,
          level: def.maxLevel,
          lastCollectedAt: now,
          upgradeFinishAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
    if (missingBuildings.length > 0) {
      await repos.buildings.createMany(missingBuildings);
      buildingRows = await repos.buildings.listByPlayer(playerId);
    }
    const buildingEffects = summarizeBuildingEffects(tables, buildingRows);
    if (buildingEffects.maxHeroLevel === null) {
      throw new Error('配置表 buildings 缺少 MAX_HERO_LEVEL 效果，无法确定 GM 武将等级上限');
    }
    const maxHeroLevel = buildingEffects.maxHeroLevel;

    // 4) 全武将满级满星 + 满强化四件套 + 满法宝槽
    const existingHeroes = await repos.heroes.listByPlayer(playerId);
    const missingHeroes: NewPlayerHeroRow[] = [];
    for (const def of tables.heroes) {
      const existing = existingHeroes.find((row) => row.templateId === def.id);
      const heroPatch = {
        level: maxHeroLevel,
        star: profile.heroStar,
        exp: profile.heroExp,
        isMainHero: def.isMainHero,
        equipmentJson,
        amuletId,
        updatedAt: now,
      };
      if (existing) {
        await repos.heroes.update(existing.id, heroPatch);
      } else {
        missingHeroes.push({
          id: randomUUID(),
          playerId,
          templateId: def.id,
          ...heroPatch,
          createdAt: now,
        });
      }
    }
    if (missingHeroes.length > 0) await repos.heroes.createMany(missingHeroes);

    // 5) 满员上阵：主角 + 表序靠前武将按九宫格槽位 0..deploySlots-1 依次上阵
    const heroRows = await repos.heroes.listByPlayer(playerId);
    const orderedTemplates = [
      ...tables.heroes.filter((hero) => hero.isMainHero),
      ...tables.heroes.filter((hero) => !hero.isMainHero),
    ];
    const slots: (string | null)[] = new Array<string | null>(9).fill(null);
    for (let index = 0; index < Math.min(buildingEffects.deploySlots, orderedTemplates.length); index += 1) {
      const template = orderedTemplates[index];
      if (!template) continue;
      const row = heroRows.find((item) => item.templateId === template.id);
      if (row) slots[index] = row.id;
    }
    await repos.formations.upsert(playerId, slots, now);

    // 6) 全科技/全星灵满级
    const techLevels: Record<string, number> = {};
    for (const tech of tables.techTree) techLevels[tech.id] = tech.maxLevel;
    const starSpiritNodes: Record<string, number> = {};
    for (const spirit of tables.starSpirits) starSpiritNodes[spirit.id] = spirit.maxLevel;
    await repos.techSpirit.upsert(
      playerId,
      JSON.stringify(techLevels),
      JSON.stringify(starSpiritNodes),
      now,
    );

    // 7) 库存补齐到配置数量（只补差额，重复启动不膨胀）
    const inventoryRows = await repos.inventory.listByPlayer(playerId);
    for (const item of tables.items) {
      const owned = inventoryRows.find((row) => row.itemId === item.id && row.enhanceLevel === 0)?.quantity ?? 0;
      const missing = profile.inventoryQuantity - owned;
      if (missing > 0) await repos.inventory.add(playerId, item.id, missing, now, 0);
    }

    // 8) 资源/VIP/等级等玩家字段拉满；可选清空征战进度
    const resetProgress = config.resetProgress === true;
    if (resetProgress) await repos.campaign.clearByPlayer(playerId);
    await repos.players.update(playerId, {
      name: displayName,
      level: profile.playerLevel,
      exp: profile.playerExp,
      vipLevel: profile.vipLevel,
      vipGrowth: getVipGrowthFloorForLevel(profile.vipLevel),
      copper: profile.copper,
      gold: profile.gold,
      spirit: profile.spirit,
      stamina: profile.stamina,
      maxStamina: profile.maxStamina,
      friendship: profile.friendship,
      checkinStreak: profile.checkinStreak,
      lastStaminaAt: now,
      ...(resetProgress ? { mainStageId: null } : {}),
      updatedAt: now,
    });

    // 9) 走正常结算重算战力并返回结果
    const snapshot = await settlePlayerState(repos, tables, playerId, now);
    return {
      userId,
      playerId,
      username: config.username,
      createdUser,
      createdPlayer,
      resetProgress,
      combatPower: snapshot.player.combatPower,
    };
  });
}

/** 独立入口（测试/脚本直接用文件库时）：负责建库连接并确保关闭。 */
export async function ensureGmDatabase(
  tables: LoadedTables,
  databaseUrl: string,
  options: GmAccountOptions,
  now: number = Date.now(),
): Promise<EnsureGmPlayerResult> {
  const handle = await createDatabase({ dialect: 'sqlite', url: databaseUrl });
  try {
    return await ensureGmPlayer(handle, tables, options, now);
  } finally {
    handle.close();
  }
}
