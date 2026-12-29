import { getActiveSchemaDialect } from './schema.js';
import { getWave7CooldownTables } from './wave7-cooldown.schema.js';
import { getWave7WoodWarTables } from './wave7-wood-war.schema.js';
import { getWave7IdleMeditationTables } from './wave7-idle-meditation.schema.js';
import {
  getWave7FormationCoreBackupTables,
  getWave7FormationCoreTables,
} from './wave7-formation-core.schema.js';
import { getWave7BattleReportCardTables } from './wave7-report-card.schema.js';
import { getWave7CompeteTables } from './wave7-compete-points-shop.schema.js';
import { getWave7DraftDuelTables } from './wave7-draft-duel.schema.js';
import { getWave7CraftBetTables } from './wave7-craft-bet.schema.js';
import { getWave7ClubGrouponTables } from './wave7-club-groupon.schema.js';
import { getWave7AntiAddictionTables } from './wave7-anti-addiction.schema.js';

/**
 * 阶段 7 统一底座 · 全部 22 张 wave7 表的双方言 Drizzle 聚合入口。
 * 各模块表对象仍在各自 wave7-*.schema.ts 就近定义；这里只按当前激活方言汇总。
 */
export function getWave7Tables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  return {
    ...getWave7CooldownTables(dialect),
    ...getWave7WoodWarTables(dialect),
    ...getWave7IdleMeditationTables(dialect),
    ...getWave7FormationCoreTables(dialect),
    ...getWave7BattleReportCardTables(dialect),
    ...getWave7CompeteTables(dialect),
    ...getWave7DraftDuelTables(dialect),
    ...getWave7CraftBetTables(dialect),
    ...getWave7ClubGrouponTables(dialect),
    ...getWave7AntiAddictionTables(dialect),
  };
}

/**
 * 阶段 7 存档备份白名单：仅 return 洛书阵核的两张个人养成表（§1.2 / T7-CLOSE §5）。
 * 其余 20 张表全部排除备份（见 backup-repository.ts 的 BACKUP_TABLE_EXCLUSIONS）。
 */
export function getWave7BackupTables(
  dialect: ReturnType<typeof getActiveSchemaDialect> = getActiveSchemaDialect(),
) {
  return getWave7FormationCoreBackupTables(dialect);
}
