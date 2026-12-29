/**
 * 阶段 7 · T7-A2 41 木人机关 多段连斩纯战斗模拟器（不依赖数据库）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §6（完整核心代码）
 * ref: js-origin 原版 texts 20544「连续不断上场的木人…战斗持续10回合…击败5波升层」
 */
import {
  simulateBattle,
  type BattleReport,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { appError } from '../lib/errors.js';
import { buildConfiguredEnemyUnits } from './arena.js';

export interface WoodWarKindModifier {
  hpMult: number;
  atkMult: number;
  defMult: number;
  speedMult: number;
}

export interface WoodWarArmyMeta {
  id: number;
  name: string;
  kind: string;
}

export interface WoodWarSeedConfig {
  settings: { max_turn: number; level_increase: number; start_level: number; user_open_level: number };
  enemyBaseTemplateId: string;
  armyCatalog: Record<string, WoodWarArmyMeta>;
  wavesByCampaign: Record<string, readonly (readonly number[])[]>;
  kindModifiers: Record<string, WoodWarKindModifier>;
}

export interface WoodWarSimResult {
  reports: BattleReport[];
  startTurnIndices: number[];
  waveCount: number;
  enemyCount: number;
  totalDamage: number;
  roundsUsed: number;
  usedAllTurns: boolean;
  loseNum: number;
  playerWipedOut: boolean;
}

export function deriveWoodWarSegmentSeed(baseSeed: number, segmentIndex: number): number {
  return (baseSeed ^ Math.imul(segmentIndex + 1, 0x9e3779b1)) >>> 0;
}

export function simulateWoodWarRun(input: {
  tables: LoadedTables;
  seed: number;
  maxTurn: number;
  challengeLevel: number;
  idcampaign: number;
  playerUnits: readonly BattleUnitSnapshot[];
  spiritBeast?: BattleSpiritBeastSnapshot;
  cfg: WoodWarSeedConfig;
  starForLevel: (level: number) => number;
}): WoodWarSimResult {
  if (input.playerUnits.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再挑战木人机关');
  }
  const wavePool = input.cfg.wavesByCampaign[String(input.idcampaign)];
  if (!wavePool || wavePool.length === 0) {
    throw appError('INTERNAL_ERROR', '木人关卡缺少副本编队配置', { idcampaign: input.idcampaign });
  }

  const playerBase = input.playerUnits.map((u) => ({ ...u }));
  const initialPlayerUnitCount = playerBase.length;
  let aliveSnapshots: BattleUnitSnapshot[] = playerBase.map((u) => ({ ...u }));
  let remainingTurns = input.maxTurn;
  let waveIndex = 0;
  let waveCount = 0;
  let enemyCount = 0;
  let totalDamage = 0;
  let cumStartTurn = 0;
  const reports: BattleReport[] = [];
  const startTurnIndices: number[] = [];
  const star = input.starForLevel(input.challengeLevel);

  while (remainingTurns > 0 && aliveSnapshots.length > 0) {
    if (waveIndex >= 500) break;
    const armyIds = wavePool[waveIndex % wavePool.length];
    if (!armyIds || armyIds.length === 0) break;
    const entries = armyIds.map((_aid, idx) => ({
      templateId: input.cfg.enemyBaseTemplateId,
      level: input.challengeLevel,
      star,
      slot: idx,
    }));
    const baseEnemies = buildConfiguredEnemyUnits(
      input.tables,
      entries,
      `woodw${waveIndex}`,
      (_name, i) => input.cfg.armyCatalog[String(armyIds[i])]?.name ?? '机关木人',
    );
    const waveEnemies: BattleUnitSnapshot[] = baseEnemies.map((u, i) => {
      const meta = input.cfg.armyCatalog[String(armyIds[i])];
      const mod = (meta ? input.cfg.kindModifiers[meta.kind] : undefined) ?? {
        hpMult: 1,
        atkMult: 1,
        defMult: 1,
        speedMult: 1,
      };
      const scaledMaxHp = Math.max(1, Math.round(u.maxHp * mod.hpMult));
      return {
        ...u,
        maxHp: scaledMaxHp,
        initialHp: scaledMaxHp,
        atk: Math.max(1, Math.round(u.atk * mod.atkMult)),
        speed: Math.max(1, Math.round(u.speed * mod.speedMult)),
        ...(u.def !== undefined ? { def: Math.max(0, Math.round(u.def * mod.defMult)) } : {}),
      };
    });

    startTurnIndices.push(cumStartTurn);
    const report = simulateBattle({
      mode: 'PVE',
      seed: deriveWoodWarSegmentSeed(input.seed, waveIndex),
      maxRounds: remainingTurns,
      units: [...aliveSnapshots, ...waveEnemies],
      ...(input.spiritBeast ? { spiritBeasts: { PLAYER: input.spiritBeast } } : {}),
    });
    reports.push(report);

    const segRounds = Math.max(1, report.summary.roundsPlayed);
    const enemiesLeft = report.summary.enemySurvivors;
    const killedInSeg = Math.max(0, armyIds.length - enemiesLeft);
    enemyCount += killedInSeg;
    totalDamage += report.summary.playerTotalDamage;

    const consumed = Math.min(remainingTurns, segRounds);
    remainingTurns -= consumed;
    cumStartTurn += consumed;

    // 跨段残血继承：按 id 找回原始快照，以本段终局 hp 作为下一段 initialHp
    const nextAlive: BattleUnitSnapshot[] = [];
    for (const base of playerBase) {
      const st = report.finalUnits.find((f) => f.id === base.id && f.side === 'PLAYER');
      if (st && st.hp > 0) {
        nextAlive.push({ ...base, initialHp: Math.max(1, Math.floor(st.hp)) });
      }
    }
    aliveSnapshots = nextAlive;

    if (enemiesLeft === 0) {
      waveCount += 1;
      waveIndex += 1;
    } else {
      break;
    }
  }

  const roundsUsed = input.maxTurn - remainingTurns;
  return {
    reports,
    startTurnIndices,
    waveCount,
    enemyCount,
    totalDamage,
    roundsUsed,
    usedAllTurns: roundsUsed >= input.maxTurn,
    loseNum: Math.max(0, initialPlayerUnitCount - aliveSnapshots.length),
    playerWipedOut: aliveSnapshots.length === 0,
  };
}
