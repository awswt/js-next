/**
 * 存档专用 Repository：动态枚举「玩家私有表」作为备份/恢复的唯一事实来源。
 *
 * 为什么要动态枚举：项目新增玩法系统时会不断加表（WP7~P97、WP9/WP10/P7/Onboarding…），
 * 手工维护白名单迟早漏表，导致存档导入后新系统进度全部丢失、或旧行与残留行主键冲突。
 * 这里直接读取 ./schema.js 以及所有独立方言 schema 模块（WP10、P7 装备/宝石/符石/塔、Onboarding）
 * 的实时表绑定：任何带 `playerId` 列的表都自动纳入存档，新增表无需登记。
 *
 * 明确排除的表集中在 BACKUP_TABLE_EXCLUSIONS（按数据库表名）并注明理由：
 * 公共数据、跨玩家关系/团体状态、真实资金与一次性兑换审计。
 */
import { asc, eq, getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable, getTableConfig as getPgTableConfig } from 'drizzle-orm/pg-core';
import {
  SQLiteTable,
  getTableConfig as getSqliteTableConfig,
  type SQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import type { BackupTableCount } from '@js/shared';
import type { DbExecutor } from './client.js';
import { getP7Tables } from './p7-artifact-gem.schema.js';
import { getP7PveTowersTables } from './p7-pve-towers.schema.js';
import { getP7DongtianGraveTables } from './p7-dongtian-grave.schema.js';
import { getOnboardingTables } from './p96-onboarding.schema.js';
import { lockPlayerRowForUpdate } from './repositories.js';
import * as schema from './schema.js';
import { getWave7FormationCoreBackupTables } from './wave7-formation-core.schema.js';
import { getWp10Tables } from './wp10-equipment-tech.schema.js';

export type BackupTableName = string;

interface BackupTableSpec {
  key: BackupTableName;
  table: SQLiteTable;
  owner: SQLiteColumn;
  /** 该表需要由数据库生成的自增列（恢复时剔除备份值，由数据库重新分配）。 */
  autoColumns: readonly string[];
}

/**
 * 旧版存档键名兼容映射（数据库表名 → 原 counts/tables 键名）。
 * 未列出的表直接用 ./schema.js 的导出名作为键（如 `p9Wp11Progress`、`wp10Equipment`）。
 */
const LEGACY_TABLE_KEYS: Readonly<Record<string, string>> = {
  player_buildings: 'buildings',
  player_heroes: 'heroes',
  player_formations: 'formations',
  player_inventory: 'inventory',
  player_campaign: 'campaign',
  player_campaign_star_claims: 'campaignStarClaims',
  player_campaign_chest_claims: 'campaignChestClaims',
  player_campaign_bounty_claims: 'campaignBountyClaims',
  player_campaign_condition_results: 'campaignConditionResults',
  player_city_events: 'events',
  player_tech_spirit: 'techSpirit',
  player_fragments: 'fragments',
  player_equipment: 'equipment',
  player_amulets: 'amulets',
  player_welfare: 'welfare',
  player_maze: 'maze',
  player_yabiao: 'yabiao',
  arena_claims: 'arenaClaims',
  player_main_hero_forms: 'mainHeroForms',
  player_main_hero_skills: 'mainHeroSkills',
  player_main_hero_talents: 'mainHeroTalents',
  player_main_hero_currencies: 'mainHeroCurrencies',
  vip_claims: 'vipClaims',
};

/** 不随单玩家存档回滚的表（按数据库表名）。 */
const BACKUP_TABLE_EXCLUSIONS: Readonly<Record<string, string>> = {
  battle_replays: '战斗回放归档：全服可读且体量大，并被战报分享/举报引用',
  arena_rankings: '竞技场公共排行榜：他人可见，回滚会篡改榜单',
  cdk_redemptions: '兑换码核销记录：一次性凭证，回滚可重复兑换',
  payment_order_intents: '支付订单：真实资金凭证',
  player_recharge_ledger: '充值流水：真实资金审计记录',
  player_consume_ledger: '消费流水：真实资金审计记录',
  p9_quiz_session: '科举答题结算会话与领奖状态：防止回档重复领取档位宝箱',
  p9_wp13_guild_members: '公会成员关系：跨玩家，回滚会造成成员/职位与公会现状不一致',
  p9_wp13_guild_applications: '入会申请：由公会管理层审核的跨玩家待办',
  p9_wp13_guild_donations: '公会捐赠记录：计入公会共享经验/贡献，跨玩家共享',
  p9_wp14b_friend_links: '好友关系：双向关系，回滚会单方面恢复已解除的好友关系',
  p9_wp15_report_links: '战报分享链接：引用全局回放表并含对外分享令牌',
  p7_sealdevil_members: '封魔组队成员：跨玩家共享队伍状态，单玩家回滚会篡改或破坏他人的队伍',
  p7_sealdevil_messages: '封魔组队邀请：跨玩家消息，由 sender 与队伍状态共同拥有',
  p9_wp13_nation_profiles: '国战赛季档案：绑定全服赛季城池与阵营态势，单玩家回滚会导致城池驻地不一致',
  p9_wp13_nation_cards: '国战赛季锦囊卡：绑定当前国战赛季状态',
  p9_wp13_nation_card_actions: '国战锦囊行动审计：跨玩家城池影响流水',
  p9_wp13_nation_event_scores: '国战每日事件榜：全服共享排行榜数据',
  p9_wp13_assault_runtime: '突袭赛季进度：按赛季自动轮换重置',
  p9_wp13_teamfight_profiles: '阵营团战赛季档案：绑定跨玩家阵营与城池态势',
  p9_wp13_teamfight_cities: '阵营团战城池状态：全服跨玩家共享地图',
  p9_wp13_teamfight_side_stats: '阵营团战阵营资源：全服阵营共享状态',
  p9_wp13_teamfight_actions: '阵营团战行动日志：跨玩家阵营行动审计',
  p9_wp13_craft_contexts: '跨服争霸赛赛程上下文：全服公共赛程状态',
  p9_wp13_craft_supports: '跨服争霸赛助威记录：关联跨玩家选手与赛程结算',
  p9_wp13_craft_signups: '跨服争霸赛报名快照：全服公共匹配与排名池',
  // 阶段 7 新增表存档备份排除项（防回档刷冷却/重复领奖/篡改竞技与公共赛季状态）
  'wave7_player_cooldowns': '战斗冷却计时状态，回档抹除冷却可绕过挑战间隔',
  'wave7_cooldown_clear_orders': '元宝清除冷却订单凭证，资金核销不可随存档回滚',
  'wave7_wood_war_profiles': '木人桩日榜成绩与领奖状态，回档可篡改排行或重复领奖',
  'wave7_wood_war_daily_best': '木人桩跨玩家每日排行榜公共数据，不回滚',
  'wave7_wood_war_settlements': '木人桩日结发奖防重凭证，回滚会导致重复发奖',
  'wave7_idle_meditation': '打坐冥想挂机计时器，排除回档重置挂机时长重刷经验',
  'wave7_formation_core_orders': '洛书阵核扣费/分解/凝练幂等订单凭证，防回档重刷',
  'wave7_battle_report_chat_cards': '聊天战报卡片关联表，聊天消息与战报本身不回滚',
  'wave7_draft_sessions': '双人 Draft 实时对局公共状态，单方回档破坏对手对局',
  'wave7_teamfight_member_points': '团队争霸赛季积分公共竞技数据，不随个人存档回滚',
  'wave7_teamfight_point_logs': '团队争霸积分事件流水审计，不可回滚重刷',
  'wave7_teamfight_point_settlements': '团队争霸赛季奖励发放防重凭证',
  'wave7_shop_purchase_orders': '旧商店购买幂等订单凭证，防回档重买重领',
  'wave7_craft_bet_seasons': '武道会押注赛季赛程与锦标赛公共数据，全服共享不回滚',
  'wave7_craft_bet_entries': '押注竞猜答题记录，绑定公共赛季答案不可回滚篡改',
  'wave7_craft_bet_matches': '押注竞猜锦标赛战报与结果公共数据，不回滚',
  'wave7_craft_bet_season_settlements': '押注竞猜赛季结算与礼包领取防重凭证',
  'wave7_craft_support_reward_claims': '争霸助威获胜奖励核销凭证，防回档重复领奖',
  'wave7_club_groupon_claims': '俱乐部团购福利会领奖凭证，回滚可重复领取团购奖励',
  'wave7_anti_addiction_daily': '防沉迷每日在线累计与锁定状态，合规要求不可回档绕过',
};

const PLAYER_TABLE_NAME = 'players';

function isDrizzleTable(value: unknown): value is SQLiteTable {
  return is(value as never, SQLiteTable) || is(value as never, PgTable);
}

/** 识别数据库生成的自增主键（SQLite autoIncrement / PostgreSQL Serial·Identity）。 */
function isAutoGeneratedColumn(column: unknown): boolean {
  const col = column as { autoIncrement?: boolean; columnType?: string; generated?: unknown };
  if (col.autoIncrement === true) return true;
  if (typeof col.columnType === 'string' && /Serial|Identity/i.test(col.columnType)) return true;
  return col.generated !== undefined && col.generated !== null && col.generated !== 'never';
}

/** 读取表定义上声明的主外键父表名（SQLite / PostgreSQL 双方言元数据，含列级 .references()）。 */
function readForeignTableNames(table: SQLiteTable | PgTable): string[] {
  const names = new Set<string>();
  const collect = (foreignKeys: readonly { reference: () => { foreignTable: unknown } }[]): void => {
    for (const fk of foreignKeys) {
      try {
        const parent = fk.reference().foreignTable;
        if (isDrizzleTable(parent)) names.add(getTableName(parent));
      } catch {
        // 惰性外键引用无法解析时忽略该条（不阻断备份/恢复）
      }
    }
  };
  if (is(table, SQLiteTable)) collect(getSqliteTableConfig(table).foreignKeys);
  else if (is(table, PgTable)) collect(getPgTableConfig(table).foreignKeys);
  return [...names];
}

/**
 * 稳定拓扑排序：外键父表必须排在子表之前（正序插入时父行先落库；逆序删除时子行先删）。
 * 入参为已按「旧版固定顺序 + 键名」排好的确定性序列，每次取就绪队列中最靠前的一项，
 * 因此除外键强制约束外，顺序与排序前完全一致。若存在环依赖则按原序追加剩余项，绝不丢表。
 */
function sortByForeignKeyParents<T extends { table: SQLiteTable; key: string }>(specs: T[]): T[] {
  const indexByTableName = new Map<string, number>();
  specs.forEach((spec, index) => indexByTableName.set(getTableName(spec.table), index));
  const dependencies = specs.map((spec) => {
    const deps = new Set<number>();
    for (const parentName of readForeignTableNames(spec.table)) {
      const parentIndex = indexByTableName.get(parentName);
      if (parentIndex !== undefined && parentIndex !== indexByTableName.get(getTableName(spec.table))) {
        deps.add(parentIndex);
      }
    }
    return deps;
  });

  const resolved: T[] = [];
  const emitted = new Set<number>();
  const pending = new Set<number>(specs.map((_, index) => index));
  while (pending.size > 0) {
    let picked = -1;
    for (const candidate of pending) {
      const deps = dependencies[candidate] as Set<number>;
      let ready = true;
      for (const dep of deps) {
        if (!emitted.has(dep)) {
          ready = false;
          break;
        }
      }
      if (ready) {
        picked = candidate;
        break;
      }
    }
    if (picked === -1) {
      // 环依赖：剩余项按既有确定性顺序追加（保持原顺序，不丢表）
      for (const index of pending) resolved.push(specs[index] as T);
      break;
    }
    pending.delete(picked);
    emitted.add(picked);
    resolved.push(specs[picked] as T);
  }
  return resolved;
}

/**
 * 按调用时动态读取 ./schema.js 的实时绑定（避免模块加载期静态捕获旧方言表对象）。
 * 顺序即插入顺序：players 永远第一位；其余表以「旧版固定表原顺序 → 新增表按键名排序」为初序，
 * 再按真实外键父子关系做稳定拓扑排序（父表先插、子表后插；删除时逆序）。
 * players 永远原位 UPDATE，严禁 DELETE players，以免 ON DELETE CASCADE 误删
 * arena_rankings / battle_replays / chat_messages 等不随存档回滚的数据。
 */
function listBackupTables(): BackupTableSpec[] {
  const ordered: BackupTableSpec[] = [];
  const seenTables = new Set<unknown>();
  const seenKeys = new Set<string>();

  const consider = (exportName: string, raw: unknown): void => {
    if (!isDrizzleTable(raw) || seenTables.has(raw)) return;
    seenTables.add(raw);
    const tableName = getTableName(raw);
    const columns = getTableColumns(raw) as Record<string, SQLiteColumn>;
    const isRoot = tableName === PLAYER_TABLE_NAME;
    if (!isRoot) {
      if (Object.hasOwn(BACKUP_TABLE_EXCLUSIONS, tableName)) return;
      if (!columns.playerId) return;
    }
    const key = isRoot ? 'players' : (LEGACY_TABLE_KEYS[tableName] ?? exportName);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    ordered.push({
      key,
      table: raw,
      owner: (isRoot ? columns.id : columns.playerId) as SQLiteColumn,
      autoColumns: Object.entries(columns)
        .filter(([, column]) => isAutoGeneratedColumn(column))
        .map(([prop]) => prop),
    });
  };

  for (const [exportName, value] of Object.entries(schema)) consider(exportName, value);
  for (const [key, value] of Object.entries(getWp10Tables())) consider(key, value);
  for (const [key, value] of Object.entries(getP7Tables())) consider(key, value);
  for (const [key, value] of Object.entries(getP7PveTowersTables())) consider(key, value);
  for (const [key, value] of Object.entries(getP7DongtianGraveTables())) consider(key, value);
  for (const [key, value] of Object.entries(getOnboardingTables())) consider(key, value);
  for (const [key, value] of Object.entries(getWave7FormationCoreBackupTables())) {
    consider(key, value);
  }

  const root = ordered.find((spec) => spec.key === 'players');
  const rest = ordered.filter((spec) => spec.key !== 'players');
  const legacyOrder = new Map(Object.values(LEGACY_TABLE_KEYS).map((key, index) => [key, index]));
  const sortedRest = rest.sort((a, b) => {
    const rankA = legacyOrder.has(a.key) ? (legacyOrder.get(a.key) as number) : Number.MAX_SAFE_INTEGER;
    const rankB = legacyOrder.has(b.key) ? (legacyOrder.get(b.key) as number) : Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) return rankA - rankB;
    return String(a.key).localeCompare(String(b.key));
  });
  const fkOrderedRest = sortByForeignKeyParents(sortedRest);
  return root ? [root, ...fkOrderedRest] : fkOrderedRest;
}

/**
 * players 与旧版校验直接解引用的核心表声明为必选；其余表（WP7~P97 / WP9 / WP10 动态表）
 * 按动态键名索引，缺失键由服务端 validateRowsShape 归一为空数组。
 */
export type BackupTableRows = {
  players: Record<string, unknown>[];
  heroes: Record<string, unknown>[];
  formations: Record<string, unknown>[];
  equipment: Record<string, unknown>[];
  amulets: Record<string, unknown>[];
  inventory: Record<string, unknown>[];
  buildings: Record<string, unknown>[];
  events: Record<string, unknown>[];
} & Record<string, Record<string, unknown>[]>;

/** 每张备份表允许出现的 Drizzle 属性键（用于严格拒绝未知字段）。 */
export function getBackupColumnKeys(): Record<BackupTableName, readonly string[]> {
  const result: Record<string, readonly string[]> = {};
  for (const spec of listBackupTables()) {
    result[spec.key as string] = Object.keys(getTableColumns(spec.table));
  }
  return result as Record<BackupTableName, readonly string[]>;
}

/** 各表需要由数据库重新分配的自增列（恢复时剔除备份中的值）。 */
export function getBackupAutoColumns(): Record<BackupTableName, readonly string[]> {
  const result: Record<string, readonly string[]> = {};
  for (const spec of listBackupTables()) {
    if (spec.autoColumns.length > 0) result[spec.key as string] = spec.autoColumns;
  }
  return result as Record<BackupTableName, readonly string[]>;
}

export async function exportPlayerRows(exec: DbExecutor, playerId: string): Promise<BackupTableRows> {
  const result: Record<string, Record<string, unknown>[]> = {};
  for (const spec of listBackupTables()) {
    const rows = await exec.select().from(spec.table).where(eq(spec.owner, playerId)).orderBy(asc(spec.owner));
    result[spec.key as string] = rows as Record<string, unknown>[];
  }
  return result as unknown as BackupTableRows;
}

/**
 * 单事务内安全覆盖恢复玩家私有存档：
 * 1) 逆序清空全部玩家私有子表（绝不删除 players，保护被排除表的既有数据与级联关系）；
 * 2) 原位 UPDATE players 行（保持 id / userId 不可变）；
 * 3) 正序分批插回全部子表（自增列已剔除，由数据库重新分配）。
 */
export async function replacePlayerBackupRows(
  exec: DbExecutor,
  playerId: string,
  rows: BackupTableRows,
  options?: { oldDongtianDispatchIds?: readonly number[] },
): Promise<void> {
  // 调用方 importPlayerBackup 已完成英雄 ID 与表行规范化；此处先独占玩家行再删改子表。
  await lockPlayerRowForUpdate(exec, playerId);
  const allSpecs = listBackupTables();
  const childSpecs = allSpecs.filter((spec) => spec.key !== 'players');

  for (const spec of [...childSpecs].reverse()) {
    await exec.delete(spec.table).where(eq(spec.owner, playerId));
  }

  const playerRow = rows.players[0];
  if (playerRow) {
    const patch = { ...playerRow };
    delete patch.id;
    delete patch.userId;
    await exec.update(schema.players).set(patch as never).where(eq(schema.players.id, playerId));
  }

  const dongtianDispatchIdMap = new Map<number, number>();
  const oldDispatchIds = options?.oldDongtianDispatchIds;
  for (const spec of childSpecs) {
    const tableRows = rows[spec.key] ?? [];
    if (spec.key === 'dongtianDispatches' && tableRows.length > 0 && oldDispatchIds && oldDispatchIds.length > 0) {
      const dispatchTable = getP7DongtianGraveTables().dongtianDispatches;
      for (let i = 0; i < tableRows.length; i += 1) {
        const inserted = (await exec
          .insert(dispatchTable)
          .values(tableRows[i] as never)
          .returning({ id: dispatchTable.id })) as Array<{ id: number }>;
        const oldId = oldDispatchIds[i];
        const newId = inserted[0]?.id;
        if (oldId !== undefined && Number.isFinite(oldId) && newId !== undefined) {
          dongtianDispatchIdMap.set(oldId, Number(newId));
        }
      }
      continue;
    }
    if (spec.key === 'dispatchEvents' && tableRows.length > 0) {
      if (!oldDispatchIds) continue;
      const remapped: Record<string, unknown>[] = [];
      const seenDispatchIds = new Set<number>();
      for (const row of tableRows) {
        const mapped = dongtianDispatchIdMap.get(Number(row.dispatchId));
        if (mapped === undefined || seenDispatchIds.has(mapped)) continue;
        seenDispatchIds.add(mapped);
        remapped.push({ ...row, dispatchId: mapped });
      }
      for (let i = 0; i < remapped.length; i += 25) {
        const chunk = remapped.slice(i, i + 25);
        await exec.insert(spec.table).values(chunk as never);
      }
      continue;
    }
    // 单条 SQLite 语句绑定变量上限 999：宽行小批分片写入。
    for (let i = 0; i < tableRows.length; i += 25) {
      const chunk = tableRows.slice(i, i + 25);
      await exec.insert(spec.table).values(chunk as never);
    }
  }
}
