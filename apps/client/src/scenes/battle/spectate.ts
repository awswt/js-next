/**
 * Phase 5 观战回放适配层（纯展示转换，零战斗演算）：
 * - 实时 PK 的权威战报以房间创建方（A 方）为 PLAYER 视角生成，并原样下发给双方；
 *   当观战者为 B 方（result.won 与战报 PLAYER 胜负不一致）时，仅在展示副本里翻转阵营标签，
 *   让「我方」始终位于舞台左侧、胜负与 HUD 一致。数值、事件顺序、随机种子与原始战报均不改动。
 * - 神将榜挑战战报本身即玩家视角，校验一致时直接复用原对象。
 * - 武将模板映射：先用「我的武将实例 id → templateId」精确匹配，再按战报单位名回退到立绘目录，
 *   以此覆盖对手武将（服务端只回传对手 heroId 与名称，不含其模板 id）。
 */
import type {
  ArenaChallengeResponse,
  BattleReport,
  BattleSide,
  PvpMatchResult,
  Reward,
} from '@js/shared';
import { HERO_VISUAL_CATALOG } from '../../assets/hero-visuals';

export interface SpectateHeroRef {
  id: string;
  templateId: string;
}

export interface SpectateSession {
  source: 'pvp' | 'arena' | 'campaign' | 'world' | 'convoy' | 'wp8' | 'city' | 'wp13' | 'replay';
  /** 结果面板与 HUD 铭牌展示用标题 */
  title: string;
  chapterName: string;
  stageName: string;
  difficulty: 'NORMAL' | 'ELITE' | 'BOSS';
  won: boolean;
  rewards: Reward[];
  opponentName: string;
  /** 观战者视角的展示副本（可能是翻转后的新对象，绝不回写权威战报） */
  report: BattleReport;
  /** 服务端下发的原始权威战报（保持只读，用于校对/审计） */
  authoritativeReport: BattleReport;
  /** unitId → 英雄模板 id（驱动 BattleStage 的模型、头像与 Cut-in） */
  templateByUnitId: Record<string, string>;
  /** 战斗场景章节（用于 Ch.81 章节战场懒加载；空则回退通用战场） */
  sceneChapter?: number | null;
}

function flipSide(side: BattleSide): BattleSide {
  return side === 'PLAYER' ? 'ENEMY' : 'PLAYER';
}

function flipSpiritId(id: string): string {
  if (id.startsWith('spirit:PLAYER:')) return `spirit:ENEMY:${id.slice('spirit:PLAYER:'.length)}`;
  if (id.startsWith('spirit:ENEMY:')) return `spirit:PLAYER:${id.slice('spirit:ENEMY:'.length)}`;
  return id;
}

/**
 * 返回观战者视角的只读战报副本。
 * 若战报 PLAYER 方胜负已与 viewerWon 一致，直接返回原对象（零拷贝）。
 */
export function toViewerPerspective(report: BattleReport, viewerWon: boolean): BattleReport {
  const reportPlayerWon = report.summary.winnerSide === 'PLAYER';
  if (reportPlayerWon === viewerWon) return report;

  const { summary } = report;
  return {
    ...report,
    firstMover: flipSide(report.firstMover),
    rounds: report.rounds.map((frame) => ({
      ...frame,
      actions: frame.actions.map((action) => ({ ...action, actorSide: flipSide(action.actorSide) })),
      ...(frame.spiritActions
        ? {
            spiritActions: frame.spiritActions.map((spiritAction) => ({
              ...spiritAction,
              side: flipSide(spiritAction.side),
              spiritId: flipSpiritId(spiritAction.spiritId),
              events: spiritAction.events.map((event) => ({
                ...event,
                ...('sourceId' in event ? { sourceId: flipSpiritId(event.sourceId) } : {}),
              })),
            })),
          }
        : {}),
    })),
    finalUnits: report.finalUnits.map((unit) => ({ ...unit, side: flipSide(unit.side) })),
    summary: {
      ...summary,
      winnerSide: flipSide(summary.winnerSide),
      loserSide: flipSide(summary.loserSide),
      firstMover: flipSide(summary.firstMover),
      playerSurvivors: summary.enemySurvivors,
      enemySurvivors: summary.playerSurvivors,
      playerHpPct: summary.enemyHpPct,
      enemyHpPct: summary.playerHpPct,
      playerTotalDamage: summary.enemyTotalDamage,
      enemyTotalDamage: summary.playerTotalDamage,
      // stars 是权威战报对原始 PLAYER 方的评价，不随展示翻转重算，观战结果面板以 result.won 为准。
    },
  };
}

/** 依据战报单位与本人武将快照，解析每个战斗单位对应的英雄模板 id。 */
export function buildSpectateTemplateMap(
  report: BattleReport,
  heroes: readonly SpectateHeroRef[],
): Record<string, string> {
  const byHeroId = new Map(heroes.map((hero) => [hero.id, hero.templateId]));
  const byName = new Map<string, string>();
  for (const entry of HERO_VISUAL_CATALOG) {
    if (!byName.has(entry.name)) byName.set(entry.name, entry.templateId);
  }
  const map: Record<string, string> = {};
  for (const unit of report.finalUnits) {
    const normalizedId = unit.id.startsWith('enemy_') ? unit.id.slice('enemy_'.length) : unit.id;
    const templateId = byHeroId.get(unit.id) ?? byHeroId.get(normalizedId) ?? byName.get(unit.name);
    if (templateId) map[unit.id] = templateId;
  }
  return map;
}

/** 实时在线 PK 结算结果 → 3D 观战会话。 */
export function buildPvpSpectateSession(
  result: PvpMatchResult,
  heroes: readonly SpectateHeroRef[],
): SpectateSession {
  const report = toViewerPerspective(result.battleReport, result.won);
  return {
    source: 'pvp',
    title: `实时对战 · ${result.opponent.name}`,
    chapterName: '实时在线 PK',
    stageName: `对阵 ${result.opponent.name}（Lv.${result.opponent.level}）`,
    difficulty: 'ELITE',
    won: result.won,
    rewards: result.rewards,
    opponentName: result.opponent.name,
    report,
    authoritativeReport: result.battleReport,
    templateByUnitId: buildSpectateTemplateMap(report, heroes),
    sceneChapter: null,
  };
}

/** 神将榜挑战结果 → 3D 观战会话。 */
export function buildArenaSpectateSession(
  response: ArenaChallengeResponse,
  heroes: readonly SpectateHeroRef[],
): SpectateSession {
  const report = toViewerPerspective(response.battleReport, response.won);
  return {
    source: 'arena',
    title: `神将榜 · ${response.opponent.name}`,
    chapterName: '神将榜',
    stageName: `挑战 ${response.opponent.name} · 第 ${response.rankBefore} → ${response.rankAfter} 名`,
    difficulty: 'ELITE',
    won: response.won,
    rewards: response.rewards,
    opponentName: response.opponent.name,
    report,
    authoritativeReport: response.battleReport,
    templateByUnitId: buildSpectateTemplateMap(report, heroes),
    sceneChapter: null,
  };
}
