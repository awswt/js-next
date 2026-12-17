import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackupImportResponse, GmActionResponse, PlayerBackup, PlayerStateResponse } from '@js/shared';
import {
  MAX_BACKUP_FILE_BYTES,
  backupFileName,
  formatBackupTime,
  validateBackupText,
} from '../lib/backup-file';

const mocks = vi.hoisted(() => ({
  gmStatus: vi.fn(),
  gmGrant: vi.fn(),
  gmSetLevel: vi.fn(),
  gmRefillStamina: vi.fn(),
  exportBackup: vi.fn(),
  importBackup: vi.fn(),
}));

vi.mock('../net/phase6-api', () => ({ phase6Api: mocks }));

import { ApiClientError } from '../net/http';
import { usePhase6Store } from '../stores/phase6-store';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';

function emptyTables() {
  return {
    players: [{ id: 'p-test', name: '灵枢测试', level: 10, copper: 100 }],
    buildings: [],
    heroes: [],
    formations: [],
    inventory: [],
    campaign: [],
    events: [],
    techSpirit: [],
    fragments: [],
    equipment: [],
    amulets: [],
    welfare: [],
    maze: [],
    yabiao: [],
    arenaClaims: [],
  };
}

function validBackup(): PlayerBackup {
  return { schemaVersion: 1, exportedAt: Date.now(), playerId: 'p-test', tables: emptyTables() };
}

function fakeState(level: number, copper: number): PlayerStateResponse {
  return { player: { id: 'p-test', name: '灵枢测试', level, copper, gold: 88 } } as unknown as PlayerStateResponse;
}

beforeEach(() => {
  vi.clearAllMocks();
  usePlayerStore.getState().clear();
  useUiStore.setState({ toasts: [] });
  usePhase6Store.setState({
    gmStatus: 'idle',
    gmEnabled: null,
    gmStatusError: null,
    busy: null,
    lastGmMessage: null,
    lastExport: null,
    lastImport: null,
  });
});

describe('backup-file 纯函数', () => {
  it('接受合法的 schemaVersion 1 存档并拒绝非法文本', () => {
    const ok = validateBackupText(JSON.stringify(validBackup()));
    expect(ok.ok).toBe(true);
    expect(validateBackupText('')).toMatchObject({ ok: false });
    expect(validateBackupText('   ')).toMatchObject({ ok: false });
    expect(validateBackupText('{not json')).toMatchObject({ ok: false });
    expect(validateBackupText(JSON.stringify({ ...validBackup(), schemaVersion: 2 }))).toMatchObject({ ok: false });
    expect(validateBackupText(JSON.stringify({ ...validBackup(), extra: 1 }))).toMatchObject({ ok: false });
    const missingTable = validBackup() as unknown as { tables: Record<string, unknown> };
    delete missingTable.tables.maze;
    expect(validateBackupText(JSON.stringify(missingTable))).toMatchObject({ ok: false });
    const nested = validBackup() as unknown as { tables: { players: unknown[] } };
    nested.tables.players = [{ id: { polluted: true } }];
    expect(validateBackupText(JSON.stringify(nested))).toMatchObject({ ok: false });
    expect(validateBackupText('x'.repeat(MAX_BACKUP_FILE_BYTES + 1))).toMatchObject({ ok: false });
  });

  it('文件名只保留安全字符并带时间戳', () => {
    const name = backupFileName('player/恶意 name:*?', 1_700_000_000_000);
    expect(name).toMatch(/^jiangshen-backup-[a-zA-Z0-9_-]+-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/);
    expect(name.endsWith('.json')).toBe(true);
    expect(/[\\/:*?"<>|]/.test(name.replace(/\.json$/, '').replace(/^jiangshen-backup-/, ''))).toBe(false);
    expect(formatBackupTime(0)).toBe('未知时间');
    expect(formatBackupTime(1_700_000_000_000)).toMatch(/^2023-11-15 \d{2}:\d{2}:\d{2}$/);
  });
});

describe('phase6-store GM 与存档动作', () => {
  it('GM 状态可用/关闭/失败三种落点', async () => {
    mocks.gmStatus.mockResolvedValueOnce({ enabled: true });
    await usePhase6Store.getState().refreshGmStatus();
    expect(usePhase6Store.getState()).toMatchObject({ gmStatus: 'ready', gmEnabled: true, gmStatusError: null });

    mocks.gmStatus.mockResolvedValueOnce({ enabled: false });
    await usePhase6Store.getState().refreshGmStatus();
    expect(usePhase6Store.getState()).toMatchObject({ gmStatus: 'ready', gmEnabled: false });

    mocks.gmStatus.mockRejectedValueOnce(new Error('连接超时'));
    await usePhase6Store.getState().refreshGmStatus();
    expect(usePhase6Store.getState()).toMatchObject({ gmStatus: 'error', gmEnabled: null, gmStatusError: '连接超时' });
  });

  it('资源发放成功应用权威快照；403 关闭调试台且不改快照', async () => {
    const state = fakeState(10, 5100);
    const response: GmActionResponse = { playerState: state, message: '已发放元宝 5000' };
    mocks.gmGrant.mockResolvedValueOnce(response);
    const ok = await usePhase6Store.getState().grantResource('gold', 5000);
    expect(ok).toBe(true);
    expect(mocks.gmGrant).toHaveBeenCalledWith({ resource: 'gold', amount: 5000 });
    expect(usePlayerStore.getState().snapshot).toBe(state);
    expect(usePhase6Store.getState()).toMatchObject({ busy: null, lastGmMessage: '已发放元宝 5000' });
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'reward', title: 'GM 指令已执行' });

    usePhase6Store.setState({ gmEnabled: true });
    mocks.gmGrant.mockRejectedValueOnce(new ApiClientError('GM_DISABLED', 'GM 模式已关闭', 403));
    const failed = await usePhase6Store.getState().grantResource('gold', 1000);
    expect(failed).toBe(false);
    expect(usePlayerStore.getState().snapshot).toBe(state);
    expect(usePhase6Store.getState().gmEnabled).toBe(false);
    expect(usePhase6Store.getState().busy).toBeNull();
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: 'GM 指令未执行', message: 'GM 模式已关闭' });
  });

  it('设定等级与补满体力都走权威接口并回写快照', async () => {
    const levelState = fakeState(66, 100);
    mocks.gmSetLevel.mockResolvedValueOnce({ playerState: levelState, message: '等级已设为 66' });
    expect(await usePhase6Store.getState().setLevel(66)).toBe(true);
    expect(mocks.gmSetLevel).toHaveBeenCalledWith({ level: 66 });
    expect(usePlayerStore.getState().snapshot?.player.level).toBe(66);

    const staminaState = fakeState(66, 100);
    mocks.gmRefillStamina.mockResolvedValueOnce({ playerState: staminaState, message: '体力已补满' });
    expect(await usePhase6Store.getState().refillStamina()).toBe(true);
    expect(mocks.gmRefillStamina).toHaveBeenCalledWith();
    expect(usePhase6Store.getState().lastGmMessage).toBe('体力已补满');
  });

  it('导出成功记录摘要；导入成功回写快照与计数', async () => {
    const backup = validBackup();
    mocks.exportBackup.mockResolvedValueOnce(backup);
    const exported = await usePhase6Store.getState().exportBackup();
    expect(exported).toEqual(backup);
    expect(usePhase6Store.getState().lastExport?.fileName).toMatch(/^jiangshen-backup-p-test-.*\.json$/);
    expect(usePhase6Store.getState().lastExport).toMatchObject({ heroCount: 0, inventoryCount: 0, exportedAt: backup.exportedAt });
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'success', title: '存档已导出' });

    const importedState = fakeState(10, 100);
    const imported: BackupImportResponse = {
      playerState: importedState,
      importedAt: 1_700_000_000_000,
      counts: {
        players: 1, buildings: 0, heroes: 0, formations: 0, inventory: 0, campaign: 0, events: 0,
        techSpirit: 0, fragments: 0, equipment: 0, amulets: 0, welfare: 0, maze: 0, yabiao: 0, arenaClaims: 0,
      },
    };
    mocks.importBackup.mockResolvedValueOnce(imported);
    expect(await usePhase6Store.getState().importBackup(backup)).toBe(true);
    expect(mocks.importBackup).toHaveBeenCalledWith(backup);
    expect(usePlayerStore.getState().snapshot).toBe(importedState);
    expect(usePhase6Store.getState().lastImport).toEqual(imported);
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'success', title: '存档导入成功' });
  });

  it('导入失败不覆盖快照并提示错误', async () => {
    const before = fakeState(30, 9999);
    usePlayerStore.getState().applySnapshot(before);
    mocks.importBackup.mockRejectedValueOnce(new ApiClientError('INVALID_BACKUP', '存档不属于当前账号', 400));
    expect(await usePhase6Store.getState().importBackup(validBackup())).toBe(false);
    expect(usePlayerStore.getState().snapshot).toBe(before);
    expect(usePhase6Store.getState().lastImport).toBeNull();
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'error', title: '导入失败', message: '存档不属于当前账号' });
  });
});
