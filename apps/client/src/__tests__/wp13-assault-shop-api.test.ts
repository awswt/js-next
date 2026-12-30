import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiRequestMock } = vi.hoisted(() => ({ apiRequestMock: vi.fn() }));
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));

import { wp13Api } from '../net/wp13-api';

describe('wp13 assault shop api', () => {
  beforeEach(() => { apiRequestMock.mockReset(); apiRequestMock.mockResolvedValue({}); });
  it('assaultShopState 请求 GET /wp13/assault/shop', async () => {
    await wp13Api.assaultShopState();
    expect(apiRequestMock).toHaveBeenCalledWith('/wp13/assault/shop', expect.objectContaining({ schema: expect.anything() }));
  });
  it('assaultShopBuy 发送 itemId/count=1|10 与 requestId', async () => {
    await wp13Api.assaultShopBuy(1, 10, 'rid-10');
    expect(apiRequestMock).toHaveBeenCalledWith('/wp13/assault/shop/buy', expect.objectContaining({
      method: 'POST', body: { itemId: 1, count: 10, requestId: 'rid-10' },
    }));
    await wp13Api.assaultShopBuy(0, 1);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/assault/shop/buy', expect.objectContaining({
      method: 'POST', body: { itemId: 0, count: 1 },
    }));
  });
});