import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiClientError, apiRequest, setAuthTokenProvider, setUnauthorizedHandler } from '../net/http';
import { useUiStore } from '../stores/ui-store';

const payloadSchema = z.object({ ok: z.boolean() });

describe('统一 HTTP 客户端', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setAuthTokenProvider(() => null);
    setUnauthorizedHandler(null);
    useUiStore.setState({ toasts: [] });
  });

  it('自动注入 JWT 并返回 Zod 校验后的数据', async () => {
    setAuthTokenProvider(() => 'jwt-123');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, extra: 'ignored' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiRequest('/ping', { schema: payloadSchema });
    expect(result).toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/ping');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-123');
    expect(init.method).toBe('GET');
  });

  it('响应不符合 Zod 约定时抛 RESPONSE_VALIDATION_FAILED 并 toast', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: 'yes' }), { status: 200 })));
    await expect(apiRequest('/bad', { schema: payloadSchema })).rejects.toMatchObject({
      code: 'RESPONSE_VALIDATION_FAILED',
    });
    expect(useUiStore.getState().toasts.at(-1)?.title).toBe('数据校验失败');
  });

  it('401 触发未授权处理器且不重复报错 toast', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ code: 'UNAUTHORIZED', message: '登录已过期' }), { status: 401 }),
      ),
    );
    await expect(apiRequest('/player/state', { schema: payloadSchema })).rejects.toBeInstanceOf(ApiClientError);
    expect(handler).toHaveBeenCalledOnce();
    expect(useUiStore.getState().toasts).toHaveLength(0);
  });

  it('网络异常映射为 NETWORK_ERROR 并支持 silentError 静默', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))));
    await expect(
      apiRequest('/player/state', { schema: payloadSchema, silentError: true }),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(useUiStore.getState().toasts).toHaveLength(0);
  });
});
