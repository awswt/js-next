import { create } from 'zustand';
import {
  BUILDING_TYPE_LABELS,
  RESOURCE_KEYS,
  RESOURCE_LABELS,
} from '@js/shared';
import type {
  BuildingCollectResponse,
  BuildingType,
  BuildingUpgradeResponse,
  CityEventInteractResponse,
  P97PlayerRenameResponse,
  PlayerCheckinResponse,
  PlayerStateResponse,
} from '@js/shared';
import { ApiClientError, capitalApi, playerApi } from '../net/http';
import { useOnboardingStore } from './onboarding-store';
import { useWp12CityStore } from './wp12-city-store';
import { setGameplayLevelProvider, useUiStore } from './ui-store';
import { formatNumber, formatRewards, formatDurationText } from '../lib/format';

export type PlayerLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface FetchStateOptions {
  silent?: boolean;
}

interface PlayerStoreState {
  snapshot: PlayerStateResponse | null;
  status: PlayerLoadStatus;
  error: string | null;
  lastSyncedAt: number | null;
  pendingActions: Record<string, boolean>;
  fetchState: (options?: FetchStateOptions) => Promise<boolean>;
  collectAll: () => Promise<BuildingCollectResponse | null>;
  collectBuilding: (buildingType: BuildingType) => Promise<BuildingCollectResponse | null>;
  upgradeBuilding: (
    buildingType: BuildingType,
    options?: { accelerate?: boolean },
  ) => Promise<BuildingUpgradeResponse | null>;
  interactEvent: (eventId: string) => Promise<CityEventInteractResponse | null>;
  checkin: () => Promise<PlayerCheckinResponse | null>;
  rename: (name: string) => Promise<P97PlayerRenameResponse | null>;
  /** 用权威接口返回的 playerState 覆盖本地快照（战斗/布阵/扫荡结算后调用） */
  applySnapshot: (snapshot: PlayerStateResponse) => void;
  clear: () => void;
  isPending: (key: string) => boolean;
}

function readyPatch(snapshot: PlayerStateResponse): Pick<
  PlayerStoreState,
  'snapshot' | 'status' | 'error' | 'lastSyncedAt'
> {
  if (snapshot.onboarding) {
    useOnboardingStore.getState().syncFromServer(snapshot.onboarding);
  }
  return { snapshot, status: 'ready', error: null, lastSyncedAt: Date.now() };
}

function describeResources(resources: Record<string, number>): string {
  const parts: string[] = [];
  for (const key of RESOURCE_KEYS) {
    const amount = resources[key] ?? 0;
    if (amount > 0) parts.push(`${RESOURCE_LABELS[key]} +${formatNumber(amount)}`);
  }
  return parts.join(' · ');
}

function summarizeCollected(response: BuildingCollectResponse): Record<string, number> {
  const direct = describeResources(response.resources);
  if (direct.length > 0) return response.resources;
  const merged: Record<string, number> = {};
  for (const item of response.collected) {
    for (const [key, value] of Object.entries(item.resources)) {
      merged[key] = (merged[key] ?? 0) + value;
    }
  }
  return merged;
}

function notifyUnexpected(error: unknown): void {
  if (error instanceof ApiClientError) return;
  const message = error instanceof Error ? error.message : '发生未知错误，请稍后重试';
  useUiStore.getState().pushToast({ tone: 'error', title: '操作未完成', message });
}

export const usePlayerStore = create<PlayerStoreState>()((set, get) => {
  let fetchInFlight: Promise<boolean> | null = null;
  let fetchEpoch = 0;

  const setPending = (key: string, active: boolean): void => {
    set((state) => {
      const next = { ...state.pendingActions };
      if (active) next[key] = true;
      else delete next[key];
      return { pendingActions: next };
    });
  };

  const loadState = async (options?: FetchStateOptions): Promise<boolean> => {
    const epoch = fetchEpoch;
    const silent = options?.silent === true;
    const hasSnapshot = get().snapshot !== null;
    if (!silent || !hasSnapshot) {
      set({ status: hasSnapshot ? 'ready' : 'loading', error: null });
    }
    try {
      const snapshot = await playerApi.getState(silent);
      if (epoch !== fetchEpoch) return false;
      set(readyPatch(snapshot));
      return true;
    } catch (error) {
      if (epoch !== fetchEpoch) return false;
      notifyUnexpected(error);
      set((state) => ({
        status: state.snapshot ? 'ready' : 'error',
        error: error instanceof Error ? error.message : '加载主城数据失败',
      }));
      return false;
    }
  };

  return {
    snapshot: null,
    status: 'idle',
    error: null,
    lastSyncedAt: null,
    pendingActions: {},

    fetchState: (options) => {
      // 同一时刻只有一个 /player/state 在途：登录流程与 App 恢复会话的 effect 并发触发时共享同一请求。
      if (fetchInFlight) return fetchInFlight;
      const request = loadState(options).finally(() => {
        if (fetchInFlight === request) fetchInFlight = null;
      });
      fetchInFlight = request;
      return request;
    },

    applySnapshot: (snapshot) => {
      // 权威响应到达即覆盖本地投影；清空进行中的旧请求结果以免回退。
      fetchEpoch += 1;
      set(readyPatch(snapshot));
    },

    collectAll: async () => {
      const key = 'collect:all';
      if (get().pendingActions[key]) return null;
      setPending(key, true);
      try {
        const response = await capitalApi.collect();
        set(readyPatch(response.playerState));
        const summary = describeResources(response.resources);
        if (response.collected.length === 0 || summary.length === 0) {
          useUiStore.getState().pushToast({
            tone: 'info',
            title: '暂无产出',
            message: '灵田与钱庄还在积累，稍等片刻再来一键收菜',
          });
        } else {
          useUiStore.getState().pushToast({
            tone: 'reward',
            title: '一键收菜成功',
            message: summary,
          });
        }
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      } finally {
        setPending(key, false);
      }
    },

    collectBuilding: async (buildingType) => {
      const key = `collect:${buildingType}`;
      if (get().pendingActions[key]) return null;
      setPending(key, true);
      try {
        const response = await capitalApi.collect(buildingType);
        set(readyPatch(response.playerState));
        const summary = describeResources(summarizeCollected(response));
        if (response.collected.length === 0 || summary.length === 0) {
          useUiStore.getState().pushToast({
            tone: 'info',
            title: `${BUILDING_TYPE_LABELS[buildingType]}暂无可领取产出`,
            message: '建筑正在积累产出，稍后再来看看',
          });
        } else {
          useUiStore.getState().pushToast({
            tone: 'reward',
            title: `${BUILDING_TYPE_LABELS[buildingType]}收菜成功`,
            message: summary,
          });
        }
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      } finally {
        setPending(key, false);
      }
    },

    upgradeBuilding: async (buildingType, options) => {
      const key = `upgrade:${buildingType}`;
      if (get().pendingActions[key]) return null;
      setPending(key, true);
      try {
        const input = options?.accelerate ? { accelerate: true } : {};
        const response = await capitalApi.upgrade(buildingType, input);
        set(readyPatch(response.playerState));
        const label = BUILDING_TYPE_LABELS[buildingType];
        if (response.building.isUpgrading) {
          useUiStore.getState().pushToast({
            tone: 'success',
            title: `${label}开始升级`,
            message: `消耗铜钱 ${formatNumber(response.cost.copper)}，预计 ${formatDurationText(response.cost.timeSec)} 完成`,
          });
        } else {
          useUiStore.getState().pushToast({
            tone: 'success',
            title: `${label}升级完成`,
            message: `当前等级 Lv.${response.building.level}`,
          });
        }
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      } finally {
        setPending(key, false);
      }
    },

    interactEvent: async (eventId) => {
      const key = `event:${eventId}`;
      if (get().pendingActions[key]) return null;
      setPending(key, true);
      try {
        const response = await capitalApi.interactEvent(eventId);
        set(readyPatch(response.playerState));
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      } finally {
        setPending(key, false);
      }
    },

    checkin: async () => {
      const key = 'checkin';
      if (get().pendingActions[key]) return null;
      setPending(key, true);
      try {
        const response = await playerApi.checkin();
        set(readyPatch(response.playerState));
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `签到成功 · 连续 ${response.streak} 天`,
          message: `第 ${response.day} 天奖励：${formatRewards(response.rewards)}`,
        });
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      } finally {
        setPending(key, false);
      }
    },

    rename: async (name) => {
      try {
        const response = await playerApi.rename(name);
        await get().fetchState({ silent: true });
        return response;
      } catch (error) {
        notifyUnexpected(error);
        return null;
      }
    },

    clear: () => {
      // 使在途请求失效，避免登出/切换服务器后旧快照回写，也避免新会话复用旧请求。
      fetchEpoch += 1;
      fetchInFlight = null;
      useOnboardingStore.getState().clear();
      useWp12CityStore.getState().clear();
      set({
        snapshot: null,
        status: 'idle',
        error: null,
        lastSyncedAt: null,
        pendingActions: {},
      });
    },

    isPending: (key) => Boolean(get().pendingActions[key]),
  };
});

setGameplayLevelProvider(() => usePlayerStore.getState().snapshot?.player.level ?? null);
