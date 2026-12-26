import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
}));

vi.mock('../net/http', () => ({
  apiRequest: apiRequestMock,
}));

import { wp13Api } from '../net/wp13-api';

describe('WP13 要塞 API 契约', () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
    apiRequestMock.mockResolvedValue({});
  });

  it('战斗请求发送可选阵容与 requestId，且不再发送 boss 覆盖', async () => {
    const formation = [
      { slot: 0, heroId: 'hero-1' },
      { slot: 7, heroId: 'hero-2' },
    ];
    await wp13Api.assaultBattle(2, { requestId: 'battle-request-1', formation });
    expect(apiRequestMock).toHaveBeenCalledWith('/wp13/assault/battle', {
      method: 'POST',
      body: { level: 2, requestId: 'battle-request-1', formation },
      schema: expect.anything(),
    });

    apiRequestMock.mockClear();
    await wp13Api.assaultBattle(3);
    expect(apiRequestMock).toHaveBeenCalledWith('/wp13/assault/battle', {
      method: 'POST',
      body: { level: 3 },
      schema: expect.anything(),
    });
  });

  it('购买、复活、刷新与完成本层使用对应端点及请求体', async () => {
    await wp13Api.assaultBuyStamina('stamina-request-1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/buy-stamina', {
      method: 'POST',
      body: { requestId: 'stamina-request-1' },
      schema: expect.anything(),
    });

    await wp13Api.assaultBuyDouble('double-request-1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/buy-double', {
      method: 'POST',
      body: { requestId: 'double-request-1' },
      schema: expect.anything(),
    });

    await wp13Api.assaultBuyStamina();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/buy-stamina', {
      method: 'POST',
      body: {},
      schema: expect.anything(),
    });

    await wp13Api.assaultBuyDouble();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/buy-double', {
      method: 'POST',
      body: {},
      schema: expect.anything(),
    });

    await wp13Api.assaultRevive('hero-1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/revive', {
      method: 'POST',
      body: { heroId: 'hero-1' },
      schema: expect.anything(),
    });

    await wp13Api.assaultRefresh();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/refresh', {
      method: 'POST',
      body: {},
      schema: expect.anything(),
    });

    await wp13Api.assaultFinish();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/finish', {
      method: 'POST',
      body: {},
      schema: expect.anything(),
    });
  });
});
