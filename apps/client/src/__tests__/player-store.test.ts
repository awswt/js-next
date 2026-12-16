import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayerStateResponse } from '@js/shared';
import { playerApi } from '../net/http';
import { usePlayerStore } from '../stores/player-store';

function fakeSnapshot(playerId: string): PlayerStateResponse {
  return { playerId } as unknown as PlayerStateResponse;
}

describe('player-store fetchState 并发去重', () => {
  beforeEach(() => {
    usePlayerStore.getState().clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    usePlayerStore.getState().clear();
  });

  it('并发调用只发起一次请求并共享同一结果', async () => {
    let resolveRequest!: (value: PlayerStateResponse) => void;
    const pending = new Promise<PlayerStateResponse>((resolve) => {
      resolveRequest = resolve;
    });
    const getStateSpy = vi.spyOn(playerApi, 'getState').mockReturnValue(pending);

    const first = usePlayerStore.getState().fetchState();
    const second = usePlayerStore.getState().fetchState();

    expect(getStateSpy).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
    expect(usePlayerStore.getState().status).toBe('loading');

    const snapshot = fakeSnapshot('p1');
    resolveRequest(snapshot);

    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(usePlayerStore.getState().snapshot).toBe(snapshot);
    expect(usePlayerStore.getState().status).toBe('ready');
  });

  it('请求结束后不缓存结果，后续调用会重新请求', async () => {
    const getStateSpy = vi.spyOn(playerApi, 'getState').mockResolvedValue(fakeSnapshot('p1'));
    await expect(usePlayerStore.getState().fetchState()).resolves.toBe(true);
    await expect(usePlayerStore.getState().fetchState({ silent: true })).resolves.toBe(true);
    expect(getStateSpy).toHaveBeenCalledTimes(2);
  });

  it('请求失败后释放在途状态，下一次调用可以重试', async () => {
    const getStateSpy = vi
      .spyOn(playerApi, 'getState')
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(fakeSnapshot('p1'));

    await expect(usePlayerStore.getState().fetchState()).resolves.toBe(false);
    expect(usePlayerStore.getState().status).toBe('error');
    await expect(usePlayerStore.getState().fetchState()).resolves.toBe(true);
    expect(getStateSpy).toHaveBeenCalledTimes(2);
    expect(usePlayerStore.getState().status).toBe('ready');
  });

  it('clear() 后旧请求不会回写快照，新会话会发起新请求', async () => {
    let resolveStale!: (value: PlayerStateResponse) => void;
    const stalePending = new Promise<PlayerStateResponse>((resolve) => {
      resolveStale = resolve;
    });
    const freshSnapshot = fakeSnapshot('p2');
    const getStateSpy = vi
      .spyOn(playerApi, 'getState')
      .mockReturnValueOnce(stalePending)
      .mockResolvedValueOnce(freshSnapshot);

    const staleRequest = usePlayerStore.getState().fetchState();
    usePlayerStore.getState().clear();
    const freshRequest = usePlayerStore.getState().fetchState();
    expect(getStateSpy).toHaveBeenCalledTimes(2);

    await expect(freshRequest).resolves.toBe(true);
    expect(usePlayerStore.getState().snapshot).toBe(freshSnapshot);

    resolveStale(fakeSnapshot('p1'));
    await expect(staleRequest).resolves.toBe(false);
    expect(usePlayerStore.getState().snapshot).toBe(freshSnapshot);
    expect(usePlayerStore.getState().status).toBe('ready');
  });
});
