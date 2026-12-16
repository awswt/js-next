import { describe, expect, it } from 'vitest';
import {
  API_PREFIX,
  buildApiUrl,
  buildWsUrl,
  normalizeServerUrl,
  resolveAssetUrl,
} from '../net/endpoints';

describe('endpoints', () => {
  it('规范化服务器地址：空串走同源代理，自动补协议并去掉尾部斜杠', () => {
    expect(normalizeServerUrl('   ')).toEqual({ ok: true, value: '' });
    expect(normalizeServerUrl('localhost:3001')).toEqual({
      ok: true,
      value: 'http://localhost:3001',
    });
    expect(normalizeServerUrl('https://game.example.com/')).toEqual({
      ok: true,
      value: 'https://game.example.com',
    });
    expect(normalizeServerUrl('http://localhost:3001/api/v1/')).toEqual({
      ok: true,
      value: 'http://localhost:3001',
    });
    expect(normalizeServerUrl('http://example.com/prefix/')).toEqual({
      ok: true,
      value: 'http://example.com/prefix',
    });
  });

  it('拒绝非 http(s)、带凭证或查询串的地址', () => {
    expect(normalizeServerUrl('ftp://example.com').ok).toBe(false);
    expect(normalizeServerUrl('http://user:pass@example.com').ok).toBe(false);
    expect(normalizeServerUrl('http://example.com?x=1').ok).toBe(false);
    expect(normalizeServerUrl('http://example.com#hash').ok).toBe(false);
  });

  it('拼接 REST 与 WebSocket 地址', () => {
    expect(API_PREFIX).toBe('/api/v1');
    expect(buildApiUrl('', '/auth/guest')).toBe('/api/v1/auth/guest');
    expect(buildApiUrl('http://localhost:3001/', 'player/state')).toBe(
      'http://localhost:3001/api/v1/player/state',
    );
    expect(buildWsUrl('', 'jwt-token', 'http://localhost:5173')).toBe(
      'ws://localhost:5173/ws?token=jwt-token',
    );
    expect(buildWsUrl('https://game.example.com', null)).toBe('wss://game.example.com/ws');
    expect(buildWsUrl('http://localhost:3001/', 'a b')).toBe(
      'ws://localhost:3001/ws?token=a+b',
    );
  });

  it('解析静态资产路径到 /assets/', () => {
    expect(resolveAssetUrl('manifest.json')).toBe('/assets/manifest.json');
    expect(resolveAssetUrl('/textures/faces/face1268.webp')).toBe(
      '/assets/textures/faces/face1268.webp',
    );
  });
});
