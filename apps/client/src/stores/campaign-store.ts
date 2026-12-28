import { create } from 'zustand';
import type {
  BattleReport,
  CampaignConditionResult,
  CampaignStage,
  CampaignStagesResponse,
  CityEventInteractResponse,
  CityEventState,
  PlayerStateResponse,
  Reward,
} from '@js/shared';
import { CITY_EVENT_TYPE_LABELS } from '@js/shared';
import { campaignApi } from '../net/http';
import { HERO_VISUAL_CATALOG } from '../assets/hero-visuals';
import { useBattleStore } from './battle-store';
import { usePlayerStore } from './player-store';
import { useUiStore } from './ui-store';

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

/** 一次进行中的战斗回放会话（数据全部来自服务端权威挑战响应） */
export interface BattleSession {
  /** campaign = 征战关卡；beast = 主城「灵兽来袭」快捷战斗；grave = 地宫皇陵战役（同一套 3D 战场播放器） */
  source: 'campaign' | 'beast' | 'grave';
  stageId: string;
  stageName: string;
  chapterName: string;
  difficulty: CampaignStage['difficulty'];
  /** 征战关卡通关后可挑战的下一关（无则 null） */
  nextStageId: string | null;
  report: BattleReport;
  replayId: string | null;
  rewards: Reward[];
  won: boolean;
  /** 计入特殊通关条件后的最终评星（0..3）。 */
  stars: number;
  /** 本次挑战相比历史最高星数新增的星数（0..3）。 */
  starsDelta?: number;
  conditionResults?: CampaignConditionResult[];
  allConditionsMet?: boolean;
  conditionalRewards?: Reward[];
  /** unitId → 英雄模板 ID（heroes 表主键），驱动头像与阵营配色 */
  templateByUnitId: Record<string, string>;
}

interface CampaignState {
  catalog: CampaignStagesResponse | null;
  catalogStatus: CatalogStatus;
  catalogError: string | null;
  selectedStageId: string | null;
  pendingStageId: string | null;
  sweepingStageId: string | null;
  /** 每个关卡最近一次权威挑战生成的战报 ID（用于「录像回放」从服务端重新拉取战报） */
  replayByStage: Record<string, string>;
  session: BattleSession | null;
  loadCatalog: (force?: boolean) => Promise<boolean>;
  selectStage: (stageId: string) => void;
  challenge: (stageId: string) => Promise<boolean>;
  sweep: (stageId: string, count?: number) => Promise<boolean>;
  /** 把主城「灵兽来袭」返回的权威 battleReport 接入同一套 3D 战场播放器 */
  startBeastBattle: (event: CityEventState, response: CityEventInteractResponse) => boolean;
  /** 把地宫皇陵战役（0x342）返回的权威 battleReport 接入同一套 3D 战场播放器 */
  startGraveBattle: (input: GraveBattleReplayInput) => boolean;
  /** 结算面板「再战一次」：重新向权威服务端发起当前关卡挑战 */
  retryCurrent: () => Promise<boolean>;
  /** 结算面板「下一关」：挑战当前关卡在目录中的下一关 */
  challengeNext: () => Promise<boolean>;
  /** 从服务端拉取最近一次挑战的战报录像并在 3D 战场中回放（不消耗粮草、不结算奖励） */
  watchReplay: (stageId: string) => Promise<boolean>;
  /** 结束回放并回到主城；reopenCampaign=true 时自动重新打开征战面板 */
  endBattle: (reopenCampaign?: boolean) => void;
  reset: () => void;
}

/** 地宫皇陵战役 3D 回放入参（全部来自服务端权威 0x342 响应） */
export interface GraveBattleReplayInput {
  graveId: string;
  graveName: string;
  idtroop: number;
  isBoss: boolean;
  battleReport: BattleReport;
  rewards: Reward[];
  won: boolean;
  playerState: PlayerStateResponse;
}

/** 根据权威战报 + 关卡敌方配置 + 玩家武将列表，推导每个战斗单位对应的英雄模板 ID。 */
export function buildTemplateMap(
  report: BattleReport,
  stage: CampaignStage | undefined,
  snapshot: PlayerStateResponse | null,
): Record<string, string> {
  const map: Record<string, string> = {};
  const heroById = new Map((snapshot?.heroes ?? []).map((hero) => [hero.id, hero.templateId]));
  for (const unit of report.finalUnits) {
    if (unit.side === 'PLAYER') {
      const templateId = heroById.get(unit.id);
      if (templateId) map[unit.id] = templateId;
    } else {
      const enemy = stage?.enemies.find((item) => item.slot === unit.slot);
      if (enemy) map[unit.id] = enemy.heroId;
    }
  }
  return map;
}

function findStage(catalog: CampaignStagesResponse | null, stageId: string): CampaignStage | undefined {
  return catalog?.stages.find((stage) => stage.stageId === stageId);
}

/** 灵兽来袭：敌方单位按槽位映射事件模板 enemies[].heroId，我方按快照武将 id → templateId。 */
export function buildBeastTemplateMap(
  report: BattleReport,
  event: CityEventState,
  snapshot: PlayerStateResponse | null,
): Record<string, string> {
  const map: Record<string, string> = {};
  const heroById = new Map((snapshot?.heroes ?? []).map((hero) => [hero.id, hero.templateId]));
  const catalogByName = new Map(HERO_VISUAL_CATALOG.map((entry) => [entry.name, entry.templateId]));
  for (const unit of report.finalUnits) {
    if (unit.side === 'PLAYER') {
      const templateId = heroById.get(unit.id);
      if (templateId) map[unit.id] = templateId;
    } else {
      const enemy = event.enemies?.find((item) => item.slot === unit.slot);
      const templateId = enemy?.heroId ?? catalogByName.get(unit.name);
      if (templateId) map[unit.id] = templateId;
    }
  }
  return map;
}

/** 地宫皇陵战役：我方按快照武将 id → templateId，敌方优先解析 enemy_<slot>_<heroId>，再按单位名匹配目录（未命中回退 hero_main）。 */
export function buildGraveTemplateMap(
  report: BattleReport,
  snapshot: PlayerStateResponse | null,
): Record<string, string> {
  const map: Record<string, string> = {};
  const heroById = new Map((snapshot?.heroes ?? []).map((hero) => [hero.id, hero.templateId]));
  const catalogByName = new Map(HERO_VISUAL_CATALOG.map((entry) => [entry.name, entry.templateId]));
  for (const unit of report.finalUnits) {
    if (unit.side === 'PLAYER') {
      const templateId = heroById.get(unit.id);
      if (templateId) map[unit.id] = templateId;
    } else {
      const idMatch = /^enemy_\d+_(.+)$/.exec(unit.id);
      const templateId = idMatch?.[1] ?? catalogByName.get(unit.name) ?? 'hero_main';
      map[unit.id] = templateId;
    }
  }
  return map;
}

let catalogInFlight: Promise<boolean> | null = null;

export const useCampaignStore = create<CampaignState>()((set, get) => ({
  catalog: null,
  catalogStatus: 'idle',
  catalogError: null,
  selectedStageId: null,
  pendingStageId: null,
  sweepingStageId: null,
  replayByStage: {},
  session: null,

  loadCatalog: (force = false) => {
    if (!force && get().catalogStatus === 'ready' && get().catalog) return Promise.resolve(true);
    if (catalogInFlight) return catalogInFlight;
    set({ catalogStatus: 'loading', catalogError: null });
    const request = campaignApi
      .listStages(true)
      .then((catalog) => {
        const current = get().selectedStageId;
        const stillExists = current !== null && catalog.stages.some((stage) => stage.stageId === current);
        set({
          catalog,
          catalogStatus: 'ready',
          catalogError: null,
          selectedStageId: stillExists ? current : (catalog.stages[0]?.stageId ?? null),
        });
        return true;
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : '关卡目录加载失败';
        set({ catalogStatus: 'error', catalogError: message });
        return false;
      })
      .finally(() => {
        if (catalogInFlight === request) catalogInFlight = null;
      });
    catalogInFlight = request;
    return request;
  },

  selectStage: (stageId) => set({ selectedStageId: stageId }),

  challenge: async (stageId) => {
    if (get().pendingStageId) return false;
    const stage = findStage(get().catalog, stageId);
    if (!stage) {
      useUiStore.getState().pushToast({ tone: 'error', title: '关卡不存在', message: '请刷新征战目录后重试' });
      return false;
    }
    set({ pendingStageId: stageId });
    try {
      const previousStars =
        usePlayerStore
          .getState()
          .snapshot?.campaign.find((item) => item.stageId === stageId)?.stars ?? 0;
      const result = await campaignApi.challenge(stageId);
      usePlayerStore.getState().applySnapshot(result.playerState);
      const report = result.battleReport;
      if (!report) {
        useUiStore.getState().pushToast({ tone: 'info', title: '战斗未开始', message: '请稍后重试' });
        return false;
      }
      const won = report.summary.winnerSide === 'PLAYER';
      const templateByUnitId = buildTemplateMap(report, stage, result.playerState);
      const ordered = get().catalog?.stages ?? [];
      const currentIndex = ordered.findIndex((item) => item.stageId === stage.stageId);
      const nextStage = currentIndex >= 0 ? ordered[currentIndex + 1] : undefined;
      set({
        replayByStage:
          result.replayId !== null
            ? { ...get().replayByStage, [stage.stageId]: result.replayId }
            : get().replayByStage,
        session: {
          source: 'campaign',
          stageId: stage.stageId,
          stageName: stage.name,
          chapterName: stage.chapterName,
          difficulty: stage.difficulty,
          nextStageId: nextStage?.stageId ?? null,
          report,
          replayId: result.replayId,
          rewards: result.rewards,
          won,
          stars: result.awardedStars,
          starsDelta: Math.max(0, result.awardedStars - previousStars),
          conditionResults: result.conditionResults,
          allConditionsMet: result.allConditionsMet,
          conditionalRewards: result.conditionalRewards,
          templateByUnitId,
        },
      });
      useBattleStore.getState().start(report, { templateByUnitId });
      // 进入战斗场景：先清空弹窗栈，避免回城时残留旧面板
      const ui = useUiStore.getState();
      ui.closeAllModals();
      ui.setScene('battle');
      return true;
    } catch {
      // apiRequest 已弹出错误 Toast（粮草不足 / 关卡未解锁 / 阵容非法等）
      return false;
    } finally {
      set({ pendingStageId: null });
    }
  },

  sweep: async (stageId, count = 1) => {
    if (get().sweepingStageId) return false;
    set({ sweepingStageId: stageId });
    try {
      const result = await campaignApi.sweep(stageId, count);
      usePlayerStore.getState().applySnapshot(result.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `扫荡完成 ×${result.count}`,
        message: result.rewards.length > 0 ? `获得 ${result.rewards.length} 项战利品` : '本次扫荡没有额外掉落',
      });
      return true;
    } catch {
      return false;
    } finally {
      set({ sweepingStageId: null });
    }
  },

  startBeastBattle: (event, response) => {
    const report = response.battleReport;
    if (!report) return false;
    const snapshot = usePlayerStore.getState().snapshot ?? response.playerState;
    const templateByUnitId = buildBeastTemplateMap(report, event, snapshot);
    set({
      session: {
        source: 'beast',
        stageId: `beast:${event.id}`,
        stageName: CITY_EVENT_TYPE_LABELS[event.eventType] ?? '灵兽来袭',
        chapterName: '浮空仙城',
        difficulty: 'ELITE',
        nextStageId: null,
        report,
        replayId: response.replayId,
        rewards: response.rewards,
        won: report.summary.winnerSide === 'PLAYER',
        stars: report.summary.stars,
        templateByUnitId,
      },
    });
    useBattleStore.getState().start(report);
    const ui = useUiStore.getState();
    ui.closeAllModals();
    ui.setScene('battle');
    return true;
  },

  startGraveBattle: (input) => {
    const report = input.battleReport;
    if (!report) return false;
    const snapshot = input.playerState ?? usePlayerStore.getState().snapshot;
    const templateByUnitId = buildGraveTemplateMap(report, snapshot);
    set({
      session: {
        source: 'grave',
        stageId: `grave:${input.graveId}:${input.idtroop}`,
        stageName: `${input.graveName} · 第${input.idtroop}阵${input.isBoss ? '（首领）' : ''}`,
        chapterName: '皇陵探宝',
        difficulty: input.isBoss ? 'BOSS' : 'NORMAL',
        nextStageId: null,
        report,
        replayId: null,
        rewards: input.rewards,
        won: input.won,
        stars: report.summary.stars,
        templateByUnitId,
      },
    });
    useBattleStore.getState().start(report, { templateByUnitId });
    const ui = useUiStore.getState();
    ui.closeAllModals();
    ui.setScene('battle');
    return true;
  },

  retryCurrent: async () => {
    const session = get().session;
    if (!session || session.source !== 'campaign') return false;
    return get().challenge(session.stageId);
  },

  challengeNext: async () => {
    const session = get().session;
    if (!session || session.source !== 'campaign' || !session.nextStageId) return false;
    return get().challenge(session.nextStageId);
  },

  watchReplay: async (stageId) => {
    const replayId = get().replayByStage[stageId];
    if (!replayId) {
      useUiStore.getState().pushToast({ tone: 'info', title: '暂无战报录像', message: '先挑战一次该关卡即可回放' });
      return false;
    }
    const stage = findStage(get().catalog, stageId);
    if (!stage) return false;
    try {
      const replay = await campaignApi.getReplay(replayId);
      const snapshot = usePlayerStore.getState().snapshot;
      const templateByUnitId = buildTemplateMap(replay.report, stage, snapshot);
      set({
        session: {
          source: 'campaign',
          stageId: stage.stageId,
          stageName: stage.name,
          chapterName: stage.chapterName,
          difficulty: stage.difficulty,
          nextStageId: null,
          report: replay.report,
          replayId: replay.id,
          rewards: replay.rewards,
          won: replay.won,
          stars: replay.report.summary.stars,
          templateByUnitId,
        },
      });
      useBattleStore.getState().start(replay.report, { templateByUnitId });
      const ui = useUiStore.getState();
      ui.closeAllModals();
      ui.setScene('battle');
      return true;
    } catch {
      return false;
    }
  },

  endBattle: (reopenCampaign = false) => {
    const session = get().session;
    set({ session: null });
    useBattleStore.getState().clear();
    const ui = useUiStore.getState();
    ui.setScene('capital');
    if (reopenCampaign && session?.source === 'grave') {
      ui.openModal({ type: 'adventure', initialTab: 'dongtian' });
    } else if (reopenCampaign && session?.source === 'campaign') {
      ui.openModal({ type: 'campaign' });
    }
  },

  reset: () => {
    catalogInFlight = null;
    useBattleStore.getState().clear();
    set({
      catalog: null,
      catalogStatus: 'idle',
      catalogError: null,
      selectedStageId: null,
      pendingStageId: null,
      sweepingStageId: null,
      replayByStage: {},
      session: null,
    });
  },
}));
