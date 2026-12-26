import { describe, expect, it } from 'vitest';
import type { ArenaChallengeResponse, BattleReport, PvpMatchResult, TurnActionFrame } from '@js/shared';
import {
  buildArenaSpectateSession,
  buildPvpSpectateSession,
  buildSpectateTemplateMap,
  toViewerPerspective,
} from './spectate';

const ultAction: TurnActionFrame = {
  actorId: 'ph_1',
  actorSide: 'PLAYER',
  actorSlot: 0,
  actionType: 'ULTIMATE_SKILL',
  skillId: 'skill_zhaoyun_ult',
  skillName: '龙胆破阵',
  targetIds: ['enemy_unit'],
  events: [
    {
      kind: 'DAMAGE',
      sourceId: 'ph_1',
      targetId: 'enemy_unit',
      amount: 1200,
      hpDamage: 1200,
      shieldAbsorbed: 0,
      critical: true,
      blocked: false,
      killed: true,
      hpAfter: 0,
    },
  ],
  actorHpAfter: 860,
  actorRageAfter: 0,
};

const normalAction: TurnActionFrame = {
  actorId: 'enemy_unit',
  actorSide: 'ENEMY',
  actorSlot: 0,
  actionType: 'NORMAL_ATTACK',
  skillId: null,
  skillName: null,
  targetIds: ['ph_1'],
  events: [
    {
      kind: 'DAMAGE',
      sourceId: 'enemy_unit',
      targetId: 'ph_1',
      amount: 200,
      hpDamage: 200,
      shieldAbsorbed: 0,
      critical: false,
      blocked: false,
      killed: false,
      hpAfter: 860,
    },
  ],
  actorHpAfter: 100,
  actorRageAfter: 50,
};

/** 以 A 方（PLAYER 视角）生成、PLAYER 获胜的权威战报样例。 */
function makeReport(): BattleReport {
  return {
    engineVersion: '1.0.0',
    mode: 'PVP',
    seed: 20261217,
    firstMover: 'PLAYER',
    maxRounds: 30,
    maxRage: 100,
    setupEvents: [],
    rounds: [{ round: 1, actions: [ultAction, normalAction] }],
    finalUnits: [
      {
        id: 'ph_1',
        side: 'PLAYER',
        slot: 0,
        name: '云策',
        hp: 860,
        maxHp: 1000,
        rage: 0,
        alive: true,
        buffs: [],
      },
      {
        id: 'enemy_unit',
        side: 'ENEMY',
        slot: 0,
        name: '貂蝉',
        hp: 0,
        maxHp: 900,
        rage: 50,
        alive: false,
        buffs: [],
      },
    ],
    summary: {
      winnerSide: 'PLAYER',
      loserSide: 'ENEMY',
      outcomeReason: 'ANNIHILATION',
      roundsPlayed: 3,
      stars: 3,
      firstMover: 'PLAYER',
      playerSurvivors: 1,
      enemySurvivors: 0,
      playerHpPct: 86,
      enemyHpPct: 0,
      playerTotalDamage: 1200,
      enemyTotalDamage: 200,
    },
  };
}

describe('观战回放适配层（P5-5 / P5-6）', () => {
  it('玩家即 PLAYER 视角且胜负一致时原样复用权威战报', () => {
    const report = makeReport();
    expect(toViewerPerspective(report, true)).toBe(report);
  });

  it('B 方观战（输了但战报 PLAYER 胜）只在展示副本翻转阵营，不改数值、事件与原始战报', () => {
    const report = makeReport();
    const before = structuredClone(report);
    const view = toViewerPerspective(report, false);

    // 原始权威战报不被修改
    expect(report).toEqual(before);

    // 视角翻转：我方位于 PLAYER / 左侧，胜负与观战者一致
    expect(view.firstMover).toBe('ENEMY');
    expect(view.summary.winnerSide).toBe('ENEMY');
    expect(view.summary.loserSide).toBe('PLAYER');
    expect(view.summary.firstMover).toBe('ENEMY');
    expect(view.rounds[0]?.actions.map((action) => action.actorSide)).toEqual(['ENEMY', 'PLAYER']);
    expect(view.rounds[0]?.actions.map((action) => action.actorId)).toEqual(['ph_1', 'enemy_unit']);
    expect(view.finalUnits.map((unit) => [unit.id, unit.side])).toEqual([
      ['ph_1', 'ENEMY'],
      ['enemy_unit', 'PLAYER'],
    ]);

    // 玩家侧与敌方侧汇总字段整体互换
    expect(view.summary.playerSurvivors).toBe(0);
    expect(view.summary.enemySurvivors).toBe(1);
    expect(view.summary.playerHpPct).toBe(0);
    expect(view.summary.enemyHpPct).toBe(86);
    expect(view.summary.playerTotalDamage).toBe(200);
    expect(view.summary.enemyTotalDamage).toBe(1200);

    // 非阵营字段保持权威原值
    expect(view.seed).toBe(report.seed);
    expect(view.engineVersion).toBe(report.engineVersion);
    expect(view.summary.roundsPlayed).toBe(report.summary.roundsPlayed);
    expect(view.summary.stars).toBe(report.summary.stars);
    expect(view.rounds[0]?.actions[0]?.events).toEqual(ultAction.events);
    expect(view.finalUnits[0]?.hp).toBe(860);
    expect(view.finalUnits[0]?.rage).toBe(0);
  });

  it('B 方观战同步翻转灵兽阵营、spiritId 与施法事件 sourceId，不修改权威战报', () => {
    const report = makeReport();
    report.rounds[0]!.spiritActions = [
      {
        spiritId: 'spirit:PLAYER:1',
        side: 'PLAYER',
        beastId: 1,
        beastName: '虬龙',
        slotIndex: 1,
        skillId: 2,
        skillName: '龙息',
        targetIds: ['enemy_unit'],
        events: [
          {
            kind: 'DAMAGE',
            sourceId: 'spirit:PLAYER:1',
            targetId: 'enemy_unit',
            amount: 120,
            hpDamage: 120,
            shieldAbsorbed: 0,
            critical: false,
            blocked: false,
            killed: false,
            hpAfter: 0,
          },
        ],
      },
    ];
    const before = structuredClone(report);
    const view = toViewerPerspective(report, false);
    expect(report).toEqual(before);
    const flipped = view.rounds[0]?.spiritActions?.[0];
    expect(flipped).toMatchObject({
      side: 'ENEMY',
      spiritId: 'spirit:ENEMY:1',
      targetIds: ['enemy_unit'],
    });
    expect(flipped?.events[0]).toMatchObject({
      kind: 'DAMAGE',
      sourceId: 'spirit:ENEMY:1',
      targetId: 'enemy_unit',
      hpAfter: 0,
    });
  });

  it('模板映射优先使用本人武将实例 id，对手按战报单位名回退到立绘目录', () => {
    const report = makeReport();
    const map = buildSpectateTemplateMap(report, [
      { id: 'ph_1', templateId: 'hero_zhaoyun' },
      { id: 'ph_other', templateId: 'hero_guanyu' },
    ]);
    expect(map).toEqual({ ph_1: 'hero_zhaoyun', enemy_unit: 'hero_diaochan' });
  });

  it('未知名称单位不写入映射（舞台侧回退默认模板），无实例快照时本人按名回退立绘目录', () => {
    const report = makeReport();
    report.finalUnits[1] = { ...report.finalUnits[1]!, name: '无名灵将' };
    const map = buildSpectateTemplateMap(report, []);
    expect(map).toEqual({ ph_1: 'hero_main' });
    expect(map.enemy_unit).toBeUndefined();
  });

  it('带 enemy_ 前缀的 B 方单位可剥离前缀后直接命中本人武将实例 id', () => {
    const report = makeReport();
    report.finalUnits[1] = { ...report.finalUnits[1]!, id: 'enemy_ph_b1', name: '自定义昵称' };
    const map = buildSpectateTemplateMap(report, [{ id: 'ph_b1', templateId: 'hero_diaochan' }]);
    expect(map.enemy_ph_b1).toBe('hero_diaochan');
  });

  it('实时 PK 结果构建观战会话：赢家副本与战报一致，附带标题/对手/奖励/模板映射', () => {
    const report = makeReport();
    const result: PvpMatchResult = {
      roomId: 'room_abc123',
      seed: report.seed,
      won: false,
      battleReport: report,
      rewards: [{ type: 'COPPER', amount: 320 }],
      myFormation: [{ slot: 0, heroId: 'ph_1' }],
      opponent: {
        playerId: 'p2',
        name: '江东小霸王',
        level: 22,
        combatPower: 52000,
        formation: [{ slot: 0, heroId: 'diaochan' }],
      },
    };
    const session = buildPvpSpectateSession(result, [{ id: 'ph_1', templateId: 'hero_zhaoyun' }]);
    expect(session.source).toBe('pvp');
    expect(session.won).toBe(false);
    expect(session.opponentName).toBe('江东小霸王');
    expect(session.title).toContain('江东小霸王');
    expect(session.rewards).toEqual([{ type: 'COPPER', amount: 320 }]);
    expect(session.report.summary.winnerSide).toBe('ENEMY');
    // 权威战报保持原始视角
    expect(session.authoritativeReport).toBe(report);
    expect(session.authoritativeReport.summary.winnerSide).toBe('PLAYER');
    expect(session.templateByUnitId).toEqual({ ph_1: 'hero_zhaoyun', enemy_unit: 'hero_diaochan' });
  });

  it('神将榜挑战结果构建观战会话：玩家视角原样复用，标题包含名次变化', () => {
    const report = makeReport();
    const response = {
      won: true,
      battleReport: report,
      replayId: 'replay_1',
      rewards: [{ type: 'GOLD', amount: 20 }],
      rankBefore: 12,
      rankAfter: 8,
      opponent: { kind: 'PLAYER', id: 'p3', name: '卧龙先生', level: 24, combatPower: 61000, rank: 8, updatedAt: 1765950000000 },
    } as unknown as ArenaChallengeResponse;
    const session = buildArenaSpectateSession(response, []);
    expect(session.source).toBe('arena');
    expect(session.won).toBe(true);
    expect(session.report).toBe(report);
    expect(session.opponentName).toBe('卧龙先生');
    expect(session.stageName).toContain('12 → 8');
    expect(session.rewards).toEqual([{ type: 'GOLD', amount: 20 }]);
  });
});
