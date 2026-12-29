import {
  simulateBattle,
  hashCraftBetSeed,
  mulberry32CraftBet,
  serializeCraftBetChoice,
  topKChoicesByCount,
  type BattleReport,
  type BattleUnitSnapshot,
  type SpiritsParityData,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { buildConfiguredEnemyUnits } from './arena.js';
import { buildPlayerSpiritBeastSnapshot } from './spirits-config.js';

export interface Bet4CandidateInput {
  readonly choice: number;
  readonly name: string;
}
export interface Bet5CandidateInput {
  readonly choice: number;
  readonly name: string;
  readonly heroTemplateId: string;
}
export interface Bet6CandidateInput {
  readonly choice: number;
  readonly name: string;
}

export interface CraftBetSeedForSim {
  readonly bet4: readonly Bet4CandidateInput[];
  readonly bet5: readonly Bet5CandidateInput[];
  readonly bet6: readonly Bet6CandidateInput[];
  readonly maxRoundsPerGame: number;
  /** 参赛选手数（由种子 rules.topFourContestantCount 驱动，当前 16 强标准签表）。 */
  readonly contestantCount?: number;
}

export interface TournamentContestant {
  readonly contestantId: number;
  readonly displayName: string;
  readonly isRealPlayer: boolean;
  readonly playerId: string | null;
  readonly baseHeroTemplateId: string;
  readonly level: number;
}

export type CraftBetMatchStage = 'R16' | 'Q8' | 'SEMI' | 'BRONZE' | 'FINAL';

export interface TournamentMatchRecord {
  readonly matchIndex: number;
  readonly stage: CraftBetMatchStage;
  readonly contestantAId: number;
  readonly contestantBId: number;
  readonly formationA: number;
  readonly formationB: number;
  readonly winnerContestantId: number;
  readonly winA: number;
  readonly winB: number;
  readonly reports: BattleReport[];
  readonly usedBet5ChoicesA: readonly number[];
  readonly usedBet5ChoicesB: readonly number[];
}

export interface CraftBetSimulationResult {
  readonly seasonKey: string;
  readonly contestants: TournamentContestant[];
  /** 冠军、亚军、季军、殿军（第 4 名）对应的 contestantId 顺序数组 */
  readonly topFourContestantIds: number[];
  readonly finalScorePair: [number, number];
  readonly matches: TournamentMatchRecord[];
  readonly answers: Record<string, string>;
  readonly stats: {
    readonly formationCounts: Record<number, number>;
    readonly heroCounts: Record<number, number>;
    readonly spiritFirstRoundCounts: Record<number, number>;
  };
}

/** 16 强标准蛇形种子签表（按 contestantId 顺序填充对阵槽位，1..16） */
const SNAKE_SEED_ORDER: readonly number[] = [1, 16, 8, 9, 5, 12, 4, 13, 3, 14, 6, 11, 7, 10, 2, 15];

/** 已核验存在于 heroes.json 的补位武将池（仅用于报名不足 16 人时的 NPC 选手代表武将） */
const FALLBACK_HERO_POOL: ReadonlyArray<{ readonly templateId: string; readonly name: string }> = [
  { templateId: 'hero_gen_67', name: '关羽' },
  { templateId: 'hero_gen_69', name: '赵云' },
  { templateId: 'hero_gen_101', name: '诸葛亮' },
  { templateId: 'hero_gen_102', name: '曹操' },
  { templateId: 'hero_gen_115', name: '刘备' },
  { templateId: 'hero_gen_68', name: '张飞' },
  { templateId: 'hero_gen_77', name: '周瑜' },
  { templateId: 'hero_gen_86', name: '吕布' },
  { templateId: 'hero_gen_99', name: '貂蝉' },
  { templateId: 'hero_gen_91', name: '华佗' },
  { templateId: 'hero_gen_98', name: '司马懿' },
];

function buildSimSpiritBeast(parity: SpiritsParityData, firstSkillChoice: number) {
  const equipped = [firstSkillChoice, 2, 3, 1, 1];
  const snapshot = buildPlayerSpiritBeastSnapshot(parity, {
    beastId: 1,
    tier: 10,
    level: 80,
    energyLevelsJson: '[10,10,10,10,10]',
    equippedSkillsJson: JSON.stringify(equipped),
    skillUpgradesJson: '{}',
  });
  if (!snapshot) {
    throw new Error(`模拟赛灵兽快照构造失败，技能池缺少基础技能（firstSkillChoice=${firstSkillChoice}）`);
  }
  // 替换 id 防止双方使用同 beastId 时出现相同灵兽标识（SpiritActionFrame.spiritId 带 side 前缀由引擎处理，此处保持唯一可读）
  return { ...snapshot, id: `${snapshot.id}:${firstSkillChoice}` };
}

/** 计算一个大场双方选定的候选灵兽 0 号槽技能（确定性函数，BO5 各小局按 subGame 轮换） */
export function resolveMatchSpiritSkillPair(
  bet6: readonly Bet6CandidateInput[],
  matchIndex: number,
  subGame: number,
  seasonSeed: number,
): [number, number] {
  if (bet6.length === 0) throw new Error('bet6 灵兽技能候选池不能为空');
  const base = (seasonSeed % bet6.length) + matchIndex * 3 + subGame * 2;
  const a = bet6[((base % bet6.length) + bet6.length) % bet6.length]!.choice;
  const b = bet6[(((base + Math.floor(bet6.length / 2)) % bet6.length) + bet6.length) % bet6.length]!.choice;
  return [a, b];
}

/** 计算某名参赛者某大场的候选武将槽（slot 1..3）分配 */
function resolveSlotHeroes(
  contestant: TournamentContestant,
  bet5: readonly Bet5CandidateInput[],
  stageSlot: number,
  formationChoice: number,
): Array<{ slot: number; templateId: string; displayName: string; bet5Choice: number | null }> {
  const result: Array<{ slot: number; templateId: string; displayName: string; bet5Choice: number | null }> = [
    {
      slot: 0,
      templateId: contestant.baseHeroTemplateId,
      displayName: contestant.displayName,
      bet5Choice: null,
    },
  ];
  for (let slot = 1; slot <= 3; slot += 1) {
    const idx = (contestant.contestantId * 3 + stageSlot * 2 + (slot - 1) * 5 + formationChoice) % bet5.length;
    const picked = bet5[idx]!;
    result.push({
      slot,
      templateId: picked.heroTemplateId,
      displayName: picked.name,
      bet5Choice: picked.choice,
    });
  }
  return result;
}

function buildContestantUnits(
  tables: LoadedTables,
  contestant: TournamentContestant,
  side: 'PLAYER' | 'ENEMY',
  idScope: string,
  slotEntries: ReadonlyArray<{ slot: number; templateId: string; displayName: string }>,
): BattleUnitSnapshot[] {
  const level = Math.max(30, Math.min(120, Math.floor(contestant.level) || 60));
  const snapshots = buildConfiguredEnemyUnits(
    tables,
    slotEntries.map((s) => ({
      templateId: s.templateId,
      level,
      star: 4,
      slot: s.slot,
    })),
    `cb_${idScope}_${contestant.contestantId}_${side}`,
    (_heroName, idx) => slotEntries[idx]?.displayName ?? _heroName,
  );
  // 选手实力微差（contestantId 尾数 0/1 略强、3/4 略弱，幅度 ±6%，保留战术翻盘空间）
  const powerMult = 1 + ((contestant.contestantId % 5) - 2) * 0.03;
  return snapshots.map((u) => {
    const maxHp = Math.max(1, Math.round(u.maxHp * powerMult));
    return {
      ...u,
      side,
      maxHp,
      initialHp: maxHp,
      atk: Math.max(1, Math.round(u.atk * powerMult)),
    };
  });
}

export function simulateCraftBetTournament(
  tables: LoadedTables,
  parity: SpiritsParityData,
  seasonKey: string,
  realPlayers: ReadonlyArray<{ playerId: string; name: string; level: number }>,
  cfg: CraftBetSeedForSim,
): CraftBetSimulationResult {
  if (cfg.bet4.length === 0 || cfg.bet5.length === 0 || cfg.bet6.length === 0) {
    throw new Error('竞猜候选池配置不完整（bet4/bet5/bet6 均须非空）');
  }
  const contestantCount = cfg.contestantCount ?? SNAKE_SEED_ORDER.length;
  if (contestantCount !== SNAKE_SEED_ORDER.length) {
    throw new Error(`当前赛制仅支持 ${SNAKE_SEED_ORDER.length} 名参赛选手，收到 contestantCount=${contestantCount}`);
  }
  // 1. 组装并洗牌 16 名参赛选手（真实报名玩家优先，不足由武将 NPC 补满）
  const rawContestants: Array<Omit<TournamentContestant, 'contestantId'>> = [];
  for (const rp of realPlayers.slice(0, contestantCount)) {
    rawContestants.push({
      displayName: rp.name || `主公${rp.playerId.slice(0, 4)}`,
      isRealPlayer: true,
      playerId: rp.playerId,
      baseHeroTemplateId: 'hero_gen_67',
      level: Math.max(41, rp.level || 60),
    });
  }
  let fallbackCursor = 0;
  while (rawContestants.length < contestantCount) {
    const fb = FALLBACK_HERO_POOL[fallbackCursor % FALLBACK_HERO_POOL.length]!;
    rawContestants.push({
      displayName: fb.name,
      isRealPlayer: false,
      playerId: null,
      baseHeroTemplateId: fb.templateId,
      level: 65,
    });
    fallbackCursor += 1;
  }
  // 避免 NPC 与真实玩家名字撞车：NPC 若与已占名重复则加「统领」后缀
  const usedNames = new Set<string>();
  const rand = mulberry32CraftBet(hashCraftBetSeed(`craft-bet-contestants:${seasonKey}`));
  for (let i = rawContestants.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = rawContestants[i]!;
    rawContestants[i] = rawContestants[j]!;
    rawContestants[j] = tmp;
  }
  const contestants: TournamentContestant[] = rawContestants.map((c, idx) => {
    let name = c.displayName.trim() || `选手${idx + 1}`;
    while (usedNames.has(name)) name = `${name}·将`;
    usedNames.add(name);
    return { ...c, displayName: name, contestantId: idx + 1 };
  });
  const byContestantId = new Map<number, TournamentContestant>(contestants.map((c) => [c.contestantId, c]));
  const seasonSeed = hashCraftBetSeed(`craft-bet-season-seed:${seasonKey}`);

  const matches: TournamentMatchRecord[] = [];

  const runSubGame = (
    matchIndex: number,
    A: TournamentContestant,
    B: TournamentContestant,
    formationA: number,
    formationB: number,
    subGame: number,
  ): { report: BattleReport; winnerIsA: boolean } => {
    // 奇偶小局交换 A/B 所在 side，模拟主客场与先后手轮换
    const aOnPlayer = subGame % 2 === 0;
    const playerContestant = aOnPlayer ? A : B;
    const enemyContestant = aOnPlayer ? B : A;
    const playerFormation = aOnPlayer ? formationA : formationB;
    const enemyFormation = aOnPlayer ? formationB : formationA;

    const playerSlots = resolveSlotHeroes(playerContestant, cfg.bet5, matchIndex, playerFormation);
    const enemySlots = resolveSlotHeroes(enemyContestant, cfg.bet5, matchIndex, enemyFormation);
    const playerUnits = buildContestantUnits(
      tables,
      playerContestant,
      'PLAYER',
      `m${matchIndex}g${subGame}`,
      playerSlots,
    );
    const enemyUnits = buildContestantUnits(
      tables,
      enemyContestant,
      'ENEMY',
      `m${matchIndex}g${subGame}`,
      enemySlots,
    );
    const [skillA, skillB] = resolveMatchSpiritSkillPair(cfg.bet6, matchIndex, subGame, seasonSeed);
    const playerSkillChoice = aOnPlayer ? skillA : skillB;
    const enemySkillChoice = aOnPlayer ? skillB : skillA;
    const beastP = buildSimSpiritBeast(parity, playerSkillChoice);
    const beastE = buildSimSpiritBeast(parity, enemySkillChoice);
    const seed = hashCraftBetSeed(`craft-bet-battle:${seasonKey}:${matchIndex}:${subGame}`);

    const report = simulateBattle({
      mode: 'PVP',
      seed,
      firstMover: subGame % 2 === 0 ? 'PLAYER' : 'ENEMY',
      maxRounds: cfg.maxRoundsPerGame,
      units: [...playerUnits, ...enemyUnits],
      spiritBeasts: { PLAYER: beastP, ENEMY: beastE },
    });
    const winnerIsPlayer = report.summary.winnerSide === 'PLAYER';
    const winnerIsA = aOnPlayer ? winnerIsPlayer : !winnerIsPlayer;
    return { report, winnerIsA };
  };

  const runBo1Match = (
    matchIndex: number,
    stage: Exclude<CraftBetMatchStage, 'FINAL'>,
    A: TournamentContestant,
    B: TournamentContestant,
  ): TournamentMatchRecord => {
    const formationA = ((matchIndex * 5 + (seasonSeed % 8)) % 8) + 1;
    const formationB = ((matchIndex * 5 + (seasonSeed % 8) + 3) % 8) + 1;
    const { report, winnerIsA } = runSubGame(matchIndex, A, B, formationA, formationB, 0);
    const winnerContestant = winnerIsA ? A : B;
    const toChoices = (c: TournamentContestant): number[] => {
      const slots = resolveSlotHeroes(c, cfg.bet5, matchIndex, c.contestantId === A.contestantId ? formationA : formationB);
      return [...new Set(slots.map((s) => s.bet5Choice).filter((x): x is number => x !== null))];
    };
    const usedA = toChoices(A);
    const usedB = toChoices(B);
    const rec: TournamentMatchRecord = {
      matchIndex,
      stage,
      contestantAId: A.contestantId,
      contestantBId: B.contestantId,
      formationA,
      formationB,
      winnerContestantId: winnerContestant.contestantId,
      winA: winnerIsA ? 1 : 0,
      winB: winnerIsA ? 0 : 1,
      reports: [report],
      usedBet5ChoicesA: usedA,
      usedBet5ChoicesB: usedB,
    };
    matches.push(rec);
    return rec;
  };

  // 2. 16 强赛 matchIndex 0..7（初始 16 人按 SNAKE_SEED_ORDER 排签）
  const initialBracket = SNAKE_SEED_ORDER.map((id) => byContestantId.get(id)!);
  const q8Contestants: TournamentContestant[] = [];
  for (let k = 0; k < 8; k += 1) {
    const A = initialBracket[2 * k]!;
    const B = initialBracket[2 * k + 1]!;
    const rec = runBo1Match(k, 'R16', A, B);
    q8Contestants.push(byContestantId.get(rec.winnerContestantId)!);
  }

  // 3. 8 强赛 matchIndex 8..11
  const semiContestants: TournamentContestant[] = [];
  for (let k = 0; k < 4; k += 1) {
    const A = q8Contestants[2 * k]!;
    const B = q8Contestants[2 * k + 1]!;
    const rec = runBo1Match(8 + k, 'Q8', A, B);
    semiContestants.push(byContestantId.get(rec.winnerContestantId)!);
  }

  // 4. 半决赛 matchIndex 12..13
  const finalists: TournamentContestant[] = [];
  const bronzeContestants: TournamentContestant[] = [];
  for (let k = 0; k < 2; k += 1) {
    const A = semiContestants[2 * k]!;
    const B = semiContestants[2 * k + 1]!;
    const rec = runBo1Match(12 + k, 'SEMI', A, B);
    if (rec.winnerContestantId === A.contestantId) {
      finalists.push(A);
      bronzeContestants.push(B);
    } else {
      finalists.push(B);
      bronzeContestants.push(A);
    }
  }

  // 5. 季军赛 matchIndex 14（胜者为季军，败者为殿军第 4 名）
  const bronzeRec = runBo1Match(14, 'BRONZE', bronzeContestants[0]!, bronzeContestants[1]!);
  const thirdPlace = byContestantId.get(bronzeRec.winnerContestantId)!;
  const fourthPlace = byContestantId.get(
    bronzeRec.winnerContestantId === bronzeContestants[0]!.contestantId
      ? bronzeContestants[1]!.contestantId
      : bronzeContestants[0]!.contestantId,
  )!;

  // 6. 总决赛 BO5 系列赛 matchIndex 15（双方 A/B 主客场轮换，先到 3 胜立即结束）
  const finalA = finalists[0]!;
  const finalB = finalists[1]!;
  const fFormationA = ((15 * 5 + (seasonSeed % 8)) % 8) + 1;
  const fFormationB = ((15 * 5 + (seasonSeed % 8) + 3) % 8) + 1;
  const finalReports: BattleReport[] = [];
  let winA = 0;
  let winB = 0;
  for (let subGame = 0; subGame < 5; subGame += 1) {
    if (winA >= 3 || winB >= 3) break;
    const { report, winnerIsA } = runSubGame(15, finalA, finalB, fFormationA, fFormationB, subGame);
    finalReports.push(report);
    if (winnerIsA) winA += 1;
    else winB += 1;
  }
  if (winA !== 3 && winB !== 3) {
    throw new Error(`总决赛 BO5 比分异常：winA=${winA}, winB=${winB}（双方均未达 3 胜）`);
  }
  const finalWinnerId = winA === 3 ? finalA.contestantId : finalB.contestantId;
  const finalLoserId = winA === 3 ? finalB.contestantId : finalA.contestantId;
  const toChoicesFinal = (c: TournamentContestant, form: number): number[] => {
    const slots = resolveSlotHeroes(c, cfg.bet5, 15, form);
    return [...new Set(slots.map((s) => s.bet5Choice).filter((x): x is number => x !== null))];
  };
  matches.push({
    matchIndex: 15,
    stage: 'FINAL',
    contestantAId: finalA.contestantId,
    contestantBId: finalB.contestantId,
    formationA: fFormationA,
    formationB: fFormationB,
    winnerContestantId: finalWinnerId,
    winA,
    winB,
    reports: finalReports,
    usedBet5ChoicesA: toChoicesFinal(finalA, fFormationA),
    usedBet5ChoicesB: toChoicesFinal(finalB, fFormationB),
  });

  const topFourContestantIds = [finalWinnerId, finalLoserId, thirdPlace.contestantId, fourthPlace.contestantId];

  // 7. 三项统计：阵型计全部 16 大场双方各 1 次；武将计 Q8 起 8 大场双方各计 1 次；灵兽计 SEMI/BRONZE/FINAL 全部小局第 1 回合帧
  const formationCounts: Record<number, number> = {};
  for (const c of cfg.bet4) formationCounts[c.choice] = 0;
  for (const m of matches) {
    formationCounts[m.formationA] = (formationCounts[m.formationA] ?? 0) + 1;
    formationCounts[m.formationB] = (formationCounts[m.formationB] ?? 0) + 1;
  }

  const heroCounts: Record<number, number> = {};
  for (const c of cfg.bet5) heroCounts[c.choice] = 0;
  const spiritFirstRoundCounts: Record<number, number> = {};
  for (const c of cfg.bet6) spiritFirstRoundCounts[c.choice] = 0;

  for (const m of matches) {
    if (m.stage !== 'R16') {
      for (const ch of m.usedBet5ChoicesA) {
        if (ch in heroCounts) heroCounts[ch] = (heroCounts[ch] ?? 0) + 1;
      }
      for (const ch of m.usedBet5ChoicesB) {
        if (ch in heroCounts) heroCounts[ch] = (heroCounts[ch] ?? 0) + 1;
      }
    }
    if (m.stage === 'SEMI' || m.stage === 'BRONZE' || m.stage === 'FINAL') {
      for (const report of m.reports) {
        const actions = report.rounds[0]?.spiritActions ?? [];
        for (const act of actions) {
          if (act.skillId in spiritFirstRoundCounts) {
            spiritFirstRoundCounts[act.skillId] = (spiritFirstRoundCounts[act.skillId] ?? 0) + 1;
          }
        }
      }
    }
  }

  const answers: Record<string, string> = {
    '1': serializeCraftBetChoice(topFourContestantIds),
    '4': topKChoicesByCount(formationCounts, 4).join(','),
    '5': topKChoicesByCount(heroCounts, 4).join(','),
    '6': topKChoicesByCount(spiritFirstRoundCounts, 4).join(','),
    '8': serializeCraftBetChoice([winA, winB]),
  };

  return {
    seasonKey,
    contestants,
    topFourContestantIds,
    finalScorePair: [winA, winB],
    matches,
    answers,
    stats: { formationCounts, heroCounts, spiritFirstRoundCounts },
  };
}
