import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiRequestMock } = vi.hoisted(() => ({ apiRequestMock: vi.fn() }));
vi.mock('../net/http', () => ({ apiRequest: apiRequestMock }));

import { buyHeroTreasure, heroTreasureApi } from '../net/hero-treasure-api';

describe('hero treasure api', () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
    apiRequestMock.mockResolvedValue({});
  });

  it('buy 透传 id 与 requestId 到 POST /wp13/hero-treasure/buy 请求体', async () => {
    await heroTreasureApi.buy(7, 'rid-ht-1');
    expect(apiRequestMock).toHaveBeenCalledWith('/wp13/hero-treasure/buy', expect.objectContaining({
      method: 'POST',
      body: { id: 7, requestId: 'rid-ht-1' },
    }));
  });

  it('未传 requestId 时请求体仅包含 id；buyHeroTreasure 包装函数同样透传 requestId', async () => {
    await heroTreasureApi.buy(3);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/hero-treasure/buy', expect.objectContaining({
      method: 'POST',
      body: { id: 3 },
    }));
    await buyHeroTreasure(5, 'rid-ht-2');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/hero-treasure/buy', expect.objectContaining({
      method: 'POST',
      body: { id: 5, requestId: 'rid-ht-2' },
    }));
  });
});
