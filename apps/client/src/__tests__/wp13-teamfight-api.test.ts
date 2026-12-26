import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiRequestMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
}));

vi.mock('../net/http', () => ({
  apiRequest: apiRequestMock,
}));

import { wp13Api } from '../net/wp13-api';

describe('WP13 团战写接口契约', () => {
  beforeEach(() => {
    apiRequestMock.mockReset();
    apiRequestMock.mockResolvedValue({});
  });

  it('个人与同盟报名发送对应的 withGuild 标志', async () => {
    await wp13Api.teamfightSign();
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/teamfight/sign', {
      method: 'POST',
      body: { withGuild: false },
      schema: expect.anything(),
    });

    await wp13Api.teamfightSign(true);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/teamfight/sign', {
      method: 'POST',
      body: { withGuild: true },
      schema: expect.anything(),
    });
  });

  it('行军、攻城、采矿、锻造与占领指令携带原版 command 与目标城池', async () => {
    for (const command of [1, 2, 7, 8, 11] as const) {
      await wp13Api.teamfightCommand({ command, idCity: 30 });
      expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/teamfight/command', {
        method: 'POST',
        body: { command, idCity: 30 },
        schema: expect.anything(),
      });
    }
  });

  it('荣誉商店购买传递 itemId 与幂等 requestId', async () => {
    await wp13Api.teamfightShopBuy(2, 'teamfight-shop-1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/teamfight/shop/buy', {
      method: 'POST',
      body: { itemId: 2, requestId: 'teamfight-shop-1' },
      schema: expect.anything(),
    });

    await wp13Api.teamfightShopBuy(4);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/teamfight/shop/buy', {
      method: 'POST',
      body: { itemId: 4 },
      schema: expect.anything(),
    });
  });

  it('争霸赛助威写入携带目标玩家、赛事类型与幂等请求号', async () => {
    await wp13Api.craftSupport({
      targetPlayerId: 'player-target',
      matchType: 3,
      requestId: 'craft-support-1',
    });
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/craft/support', {
      method: 'POST',
      body: {
        targetPlayerId: 'player-target',
        matchType: 3,
        requestId: 'craft-support-1',
      },
      schema: expect.anything(),
    });
  });

  it('争霸赛报名携带赛事类型与幂等请求号，保存阵容提交赛事类型', async () => {
    await wp13Api.craftSign(1, 'craft-sign-1');
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/craft/sign', {
      method: 'POST',
      body: { matchType: 1, requestId: 'craft-sign-1' },
      schema: expect.anything(),
    });

    await wp13Api.craftSign(3);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/craft/sign', {
      method: 'POST',
      body: { matchType: 3 },
      schema: expect.anything(),
    });

    await wp13Api.craftSaveLegion(4);
    expect(apiRequestMock).toHaveBeenLastCalledWith('/wp13/craft/legion', {
      method: 'POST',
      body: { matchType: 4 },
      schema: expect.anything(),
    });
  });
});
