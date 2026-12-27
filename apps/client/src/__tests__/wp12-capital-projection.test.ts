import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Wp12CityStateResponse, Wp12PlacedBuilding } from '@js/shared';
import {
  BUILDING_LAYOUT,
  BUILDING_ORDER,
  CAPITAL_WP12_SLOTS,
  STREAM_PATH,
  WATERFALL_MOUTH,
  islandRadius,
} from '../scenes/capital/layout';
import {
  CAPITAL_LANDMARKS,
} from '../scenes/capital/CapitalLandmarksLayer';
import {
  WP12_CAPITAL_MODELS,
  resolveWp12CapitalBuildings,
  wp12ModelKey,
} from '../scenes/capital/wp12-projection';
import { wp12Api } from '../net/wp12-content-api';
import { useWp12CityStore } from '../stores/wp12-city-store';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');

function placedBuilding(
  id: number,
  overrides: Partial<Wp12PlacedBuilding> = {},
): Wp12PlacedBuilding {
  return {
    id,
    buildingId: id,
    name: `建筑${id}`,
    type: 5,
    modelName: 'capital0/zc_fudi',
    areaId: 1,
    level: 1,
    nextLevel: 2,
    nextUpgradeCost: 1000,
    productIds: [],
    lastProducedAt: 0,
    lastHarvestAt: 0,
    createdAt: id * 1000,
    updatedAt: id * 1000,
    ...overrides,
  };
}

function fakeCity(placed: Wp12PlacedBuilding[]): Wp12CityStateResponse {
  return {
    playerLevel: 30,
    wallet: { copper: 0, gold: 0, spirit: 0, stamina: 0, friendship: 0, exp: 0, level: 30 },
    materials: { buildingDrawing: 0, buildingMaterial: 0 },
    areas: [],
    buildings: [],
    placed,
    activeEvent: null,
    completedEventCount: 0,
    harvestCooldownSec: 0,
    buildingTypeNames: {},
  };
}

function readGlb(relPath: string) {
  const file = path.join(ASSETS_DIR, relPath);
  const buf = fs.readFileSync(file);
  expect(buf.readUInt32LE(0), `${relPath} 不是 GLB`).toBe(0x46546c67);
  const jsonLen = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
  return {
    json: JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Record<string, unknown>,
    bytes: buf.length,
  };
}

describe('WP12 主城 3D 投影（43/44：原版建筑扩展 + 2D/3D 状态同步）', () => {
  it('已发布的 39 个原版 capital0 建筑/地块 GLB 直接可被 GLTFLoader 解码（无 draco/meshopt）且总体积 <= 10MB', () => {
    const entries = Object.entries(WP12_CAPITAL_MODELS);
    expect(entries).toHaveLength(39);
    let totalBytes = 0;
    for (const [key, spec] of entries) {
      const { json, bytes } = readGlb(`models/capital/wp12/${spec.file}`);
      totalBytes += bytes;
      const extensions = (json['extensionsUsed'] as string[] | undefined) ?? [];
      expect(extensions, `${key} 不得依赖 draco`).not.toContain('KHR_draco_mesh_compression');
      expect(extensions, `${key} 不得依赖 meshopt`).not.toContain('EXT_meshopt_compression');
      expect(((json['meshes'] as unknown[]) ?? []).length, `${key} 缺网格`).toBeGreaterThan(0);
      expect(spec.targetSize).toBeGreaterThan(2);
    }
    expect(totalBytes).toBeLessThan(10 * 1024 * 1024);
  });

  it('外环 10 座原版主城景观建筑 GLB 全部可解（无 draco/meshopt）且总体积 <= 1.5MB', () => {
    expect(CAPITAL_LANDMARKS).toHaveLength(10);
    let totalBytes = 0;
    for (const lm of CAPITAL_LANDMARKS) {
      const { json, bytes } = readGlb(lm.modelPath);
      totalBytes += bytes;
      const extensions = (json['extensionsUsed'] as string[] | undefined) ?? [];
      expect(extensions, `${lm.id} 不得依赖 draco`).not.toContain('KHR_draco_mesh_compression');
      expect(extensions, `${lm.id} 不得依赖 meshopt`).not.toContain('EXT_meshopt_compression');
      expect(((json['meshes'] as unknown[]) ?? []).length, `${lm.id} 缺网格`).toBeGreaterThan(0);
    }
    expect(totalBytes).toBeLessThan(1.5 * 1024 * 1024);
  });

  it('投影只来自已建造建筑：按建造时间稳定入座、超过 9 席截断、全部 39 模型均命中真实 GLB', () => {
    const placed = [
      placedBuilding(3, { createdAt: 3000, modelName: 'capital0/zc_yaocaidian' }),
      placedBuilding(1, { createdAt: 1000, modelName: 'capital0/zc_fudi', level: 4 }),
      placedBuilding(2, { createdAt: 2000, modelName: 'capital0/zc_chushidikuai001' }),
      ...Array.from({ length: 8 }, (_, index) =>
        placedBuilding(10 + index, { createdAt: 4000 + index * 1000 }),
      ),
    ];
    const views = resolveWp12CapitalBuildings(fakeCity(placed));
    expect(views).toHaveLength(CAPITAL_WP12_SLOTS.length);
    expect(views.map((view) => view.placed.id)).toEqual([1, 2, 3, 10, 11, 12, 13, 14, 15]);
    expect(views[0]!.placed.level).toBe(4);
    expect(views[0]!.modelPath).toBe('models/capital/wp12/zc_fudi.glb');
    expect(views[1]!.modelPath).toBe('models/capital/wp12/zc_chushidikuai001.glb');
    expect(views[1]!.targetSize).toBe(2.8);
    views.forEach((view, index) => {
      expect(view.slot).toEqual(CAPITAL_WP12_SLOTS[index]);
      expect(Number.isFinite(view.rotationY)).toBe(true);
    });
    // 南侧外环席位面朝岛心（rotationY ≈ 0），北侧约 180°
    expect(Math.abs(views[2]!.rotationY)).toBeLessThan(Math.PI / 2);
    expect(resolveWp12CapitalBuildings(null)).toEqual([]);
    expect(wp12ModelKey('capital0/zc_fudi')).toBe('zc_fudi');
    expect(wp12ModelKey('capital0\\zc_fudi')).toBe('zc_fudi');
  });

  it('外环 9 席全部落在岛面内，并避开六座地标、灵泉溪流、瀑布口与广场', () => {
    const plaza = [0, 0.35] as const;
    const distanceToSegment = (
      px: number,
      pz: number,
      ax: number,
      az: number,
      bx: number,
      bz: number,
    ): number => {
      const abx = bx - ax;
      const abz = bz - az;
      const lengthSq = abx * abx + abz * abz;
      const t = lengthSq > 1e-6 ? Math.min(1, Math.max(0, ((px - ax) * abx + (pz - az) * abz) / lengthSq)) : 0;
      return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
    };
    const distanceToStream = (x: number, z: number): number => {
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < STREAM_PATH.length - 1; i += 1) {
        const a = STREAM_PATH[i]!;
        const b = STREAM_PATH[i + 1]!;
        best = Math.min(best, distanceToSegment(x, z, a[0], a[1], b[0], b[1]));
      }
      return best;
    };
    expect(CAPITAL_WP12_SLOTS).toHaveLength(9);
    for (let i = 0; i < CAPITAL_WP12_SLOTS.length; i += 1) {
      const [x, z] = CAPITAL_WP12_SLOTS[i]!;
      const radius = Math.hypot(x, z);
      expect(islandRadius(Math.atan2(z, x)) - radius, `席位 ${i} 离岛缘过近`).toBeGreaterThanOrEqual(1.2);
      expect(Math.hypot(x - plaza[0], z - plaza[1]), `席位 ${i} 压住广场`).toBeGreaterThanOrEqual(4.5);
      expect(Math.hypot(x - WATERFALL_MOUTH[0], z - WATERFALL_MOUTH[1])).toBeGreaterThanOrEqual(2.2);
      expect(distanceToStream(x, z)).toBeGreaterThanOrEqual(1.5);
      for (const type of BUILDING_ORDER) {
        const [bx, bz] = BUILDING_LAYOUT[type];
        expect(Math.hypot(x - bx, z - bz), `席位 ${i} 压住 ${type}`).toBeGreaterThanOrEqual(3.0);
      }
      for (let j = i + 1; j < CAPITAL_WP12_SLOTS.length; j += 1) {
        const other = CAPITAL_WP12_SLOTS[j]!;
        expect(Math.hypot(x - other[0], z - other[1]), `席位 ${i}/${j} 重叠`).toBeGreaterThanOrEqual(3.0);
      }
    }
  });

  describe('wp12-city-store：2D 面板与 3D 主城共享同一份权威状态', () => {
    beforeEach(() => {
      useWp12CityStore.getState().clear();
    });

    afterEach(() => {
      vi.restoreAllMocks();
      useWp12CityStore.getState().clear();
    });

    it('已加载时复用缓存，force 时才重新请求权威接口', async () => {
      const city = fakeCity([placedBuilding(1)]);
      const spy = vi.spyOn(wp12Api, 'city').mockResolvedValue(city);

      const first = useWp12CityStore.getState().fetchCity();
      const second = useWp12CityStore.getState().fetchCity();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(second).toBe(first);
      expect(useWp12CityStore.getState().status).toBe('loading');
      await expect(first).resolves.toBe(city);
      expect(useWp12CityStore.getState().city).toBe(city);
      expect(useWp12CityStore.getState().status).toBe('ready');

      await expect(useWp12CityStore.getState().fetchCity()).resolves.toBe(city);
      expect(spy).toHaveBeenCalledTimes(1);
      await expect(useWp12CityStore.getState().fetchCity({ force: true })).resolves.toBe(city);
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('请求失败后释放 loading 并保留已有状态，可再次重试', async () => {
      const spy = vi.spyOn(wp12Api, 'city').mockRejectedValueOnce(new Error('offline'));
      await expect(useWp12CityStore.getState().fetchCity()).resolves.toBeNull();
      expect(useWp12CityStore.getState().status).toBe('error');

      const city = fakeCity([placedBuilding(2)]);
      spy.mockResolvedValueOnce(city);
      await expect(useWp12CityStore.getState().fetchCity()).resolves.toBe(city);
      expect(useWp12CityStore.getState().status).toBe('ready');
    });

    it('登出时清空状态并让在途请求失效', async () => {
      let resolveRequest!: (value: Wp12CityStateResponse) => void;
      vi.spyOn(wp12Api, 'city').mockReturnValue(
        new Promise<Wp12CityStateResponse>((resolve) => {
          resolveRequest = resolve;
        }),
      );
      const pending = useWp12CityStore.getState().fetchCity();
      useWp12CityStore.getState().clear();
      resolveRequest(fakeCity([placedBuilding(9)]));
      await pending;
      expect(useWp12CityStore.getState().city).toBeNull();
      expect(useWp12CityStore.getState().status).toBe('idle');
    });
  });
});
