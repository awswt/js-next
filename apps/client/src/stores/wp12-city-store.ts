import { create } from 'zustand';
import type { Wp12CityStateResponse } from '@js/shared';
import { wp12Api } from '../net/wp12-content-api';

export type Wp12CityLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface Wp12CityStoreState {
  /** 权威 /wp12/city 响应；2D 主城面板与 3D 浮空岛共用同一份状态 */
  city: Wp12CityStateResponse | null;
  status: Wp12CityLoadStatus;
  fetchCity: (options?: { force?: boolean }) => Promise<Wp12CityStateResponse | null>;
  clear: () => void;
}

let inFlight: Promise<Wp12CityStateResponse | null> | null = null;
let epoch = 0;

export const useWp12CityStore = create<Wp12CityStoreState>((set, get) => ({
  city: null,
  status: 'idle',

  fetchCity: (options) => {
    const force = options?.force === true;
    if (!force) {
      if (get().city) return Promise.resolve(get().city);
      if (inFlight) return inFlight;
    }
    const requestEpoch = ++epoch;
    if (!get().city) set({ status: 'loading' });
    const request = wp12Api
      .city()
      .then((data) => {
        if (requestEpoch !== epoch) return get().city;
        set({ city: data, status: 'ready' });
        return data;
      })
      .catch(() => {
        if (requestEpoch === epoch) set({ status: get().city ? 'ready' : 'error' });
        return get().city;
      })
      .finally(() => {
        if (inFlight === request) inFlight = null;
      });
    inFlight = request;
    return request;
  },

  clear: () => {
    // 登出/切换服务器后让在途请求失效，避免旧账号的主城状态回写 3D 场景。
    epoch += 1;
    inFlight = null;
    set({ city: null, status: 'idle' });
  },
}));
