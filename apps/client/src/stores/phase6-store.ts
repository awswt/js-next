/**
 * Phase 6 调试与存档状态：所有变更以服务端返回的 playerState 覆盖本地快照。
 * 不在前端伪造资源/等级/体力结算，导出导入也一律走权威接口。
 */
import { create } from 'zustand';
import type { BackupImportResponse, GmResource, PlayerBackup } from '@js/shared';
import { ApiClientError } from '../net/http';
import { phase6Api } from '../net/phase6-api';
import { backupFileName } from '../lib/backup-file';
import { usePlayerStore } from './player-store';
import { useUiStore } from './ui-store';

export type GmStatusLoad = 'idle' | 'loading' | 'ready' | 'error';

interface Phase6State {
  gmStatus: GmStatusLoad;
  gmEnabled: boolean | null;
  gmStatusError: string | null;
  busy: string | null;
  lastGmMessage: string | null;
  lastExport: { fileName: string; exportedAt: number; heroCount: number; inventoryCount: number } | null;
  lastImport: BackupImportResponse | null;
  refreshGmStatus: () => Promise<void>;
  grantResource: (resource: GmResource, amount: number) => Promise<boolean>;
  setLevel: (level: number) => Promise<boolean>;
  refillStamina: () => Promise<boolean>;
  exportBackup: () => Promise<PlayerBackup | null>;
  importBackup: (backup: PlayerBackup) => Promise<boolean>;
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function toastError(title: string, error: unknown, fallback: string): void {
  useUiStore.getState().pushToast({ tone: 'error', title, message: errorText(error, fallback) });
}

export const usePhase6Store = create<Phase6State>()((set, get) => {
  return {
    gmStatus: 'idle',
    gmEnabled: null,
    gmStatusError: null,
    busy: null,
    lastGmMessage: null,
    lastExport: null,
    lastImport: null,

    refreshGmStatus: async () => {
      set({ gmStatus: 'loading', gmStatusError: null });
      try {
        const status = await phase6Api.gmStatus();
        set({ gmStatus: 'ready', gmEnabled: status.enabled, gmStatusError: null });
      } catch (error) {
        set({
          gmStatus: 'error',
          gmEnabled: null,
          gmStatusError: errorText(error, '无法读取 GM 开关状态'),
        });
      }
    },

    grantResource: async (resource, amount) => {
      if (get().busy) return false;
      set({ busy: 'grant' });
      try {
        const response = await phase6Api.gmGrant({ resource, amount });
        usePlayerStore.getState().applySnapshot(response.playerState);
        set({ lastGmMessage: response.message });
        useUiStore.getState().pushToast({ tone: 'reward', title: 'GM 指令已执行', message: response.message });
        return true;
      } catch (error) {
        if (error instanceof ApiClientError && (error.status === 403 || error.status === 404)) {
          set({ gmEnabled: false, gmStatus: 'ready' });
        }
        toastError('GM 指令未执行', error, '服务端拒绝了该指令');
        return false;
      } finally {
        set({ busy: null });
      }
    },

    setLevel: async (level) => {
      if (get().busy) return false;
      set({ busy: 'level' });
      try {
        const response = await phase6Api.gmSetLevel({ level });
        usePlayerStore.getState().applySnapshot(response.playerState);
        set({ lastGmMessage: response.message });
        useUiStore.getState().pushToast({ tone: 'success', title: 'GM 指令已执行', message: response.message });
        return true;
      } catch (error) {
        if (error instanceof ApiClientError && (error.status === 403 || error.status === 404)) {
          set({ gmEnabled: false, gmStatus: 'ready' });
        }
        toastError('GM 指令未执行', error, '服务端拒绝了该指令');
        return false;
      } finally {
        set({ busy: null });
      }
    },

    refillStamina: async () => {
      if (get().busy) return false;
      set({ busy: 'stamina' });
      try {
        const response = await phase6Api.gmRefillStamina();
        usePlayerStore.getState().applySnapshot(response.playerState);
        set({ lastGmMessage: response.message });
        useUiStore.getState().pushToast({ tone: 'success', title: 'GM 指令已执行', message: response.message });
        return true;
      } catch (error) {
        if (error instanceof ApiClientError && (error.status === 403 || error.status === 404)) {
          set({ gmEnabled: false, gmStatus: 'ready' });
        }
        toastError('GM 指令未执行', error, '服务端拒绝了该指令');
        return false;
      } finally {
        set({ busy: null });
      }
    },

    exportBackup: async () => {
      if (get().busy) return null;
      set({ busy: 'export' });
      try {
        const backup = await phase6Api.exportBackup();
        const stamp = Date.now();
        const fileName = backupFileName(backup.playerId, stamp);
        set({
          lastExport: {
            fileName,
            exportedAt: backup.exportedAt,
            heroCount: backup.tables.heroes.length,
            inventoryCount: backup.tables.inventory.length,
          },
        });
        useUiStore.getState().pushToast({
          tone: 'success',
          title: '存档已导出',
          message: `已生成 ${fileName}，请妥善保管，勿分享给他人。`,
        });
        return backup;
      } catch (error) {
        toastError('导出失败', error, '无法取得存档，请稍后重试');
        return null;
      } finally {
        set({ busy: null });
      }
    },

    importBackup: async (backup) => {
      if (get().busy) return false;
      set({ busy: 'import' });
      try {
        const response = await phase6Api.importBackup(backup);
        usePlayerStore.getState().applySnapshot(response.playerState);
        set({ lastImport: response });
        useUiStore.getState().pushToast({
          tone: 'success',
          title: '存档导入成功',
          message: `已恢复等级 ${response.playerState.player.level}、铜钱 ${response.playerState.player.copper}，其余养成数据以导入结果为准。`,
        });
        return true;
      } catch (error) {
        toastError('导入失败', error, '服务端拒绝了该存档，当前进度未被修改');
        return false;
      } finally {
        set({ busy: null });
      }
    },
  };
});
