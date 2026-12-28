import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BEAST_ROSTER, pickBeastForEvent } from '../scenes/capital/beast-roster';
import {
  BUILDING_AURA_PALETTE,
  BUILDING_FX_TEXTURES,
} from '../scenes/capital/CapitalOriginalFxLayer';
import { mapLegacyShopExchangeSubTab, mapLegacyShopTab } from '../ui/overlays/legacy-tab-map';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');

function readGlbJson(relPath: string): { json: Record<string, unknown>; bytes: number } {
  const buf = fs.readFileSync(path.join(ASSETS_DIR, relPath));
  expect(buf.readUInt32LE(0)).toBe(0x46546c67); // 'glTF'
  const jsonLen = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // 'JSON'
  return {
    json: JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as Record<string, unknown>,
    bytes: buf.length,
  };
}

describe('Wave A1 主城美术底座修复', () => {
  it('灵兽轮换表：4 只原版灵兽 GLB 均存在、可被 GLTFLoader 直接解码（无 draco/meshopt）且含 stand 骨骼动画', () => {
    expect(BEAST_ROSTER.length).toBeGreaterThanOrEqual(4);
    let totalBytes = 0;
    for (const beast of BEAST_ROSTER) {
      const file = path.join(ASSETS_DIR, beast.url);
      expect(fs.existsSync(file), `${beast.url} 缺失`).toBe(true);
      const { json, bytes } = readGlbJson(beast.url);
      totalBytes += bytes;
      const extensions = (json['extensionsUsed'] as string[] | undefined) ?? [];
      expect(extensions).not.toContain('KHR_draco_mesh_compression');
      expect(extensions).not.toContain('EXT_meshopt_compression');
      expect(extensions).toContain('EXT_texture_webp');
      expect(((json['skins'] as unknown[]) ?? []).length).toBeGreaterThan(0);
      const animations = ((json['animations'] as { name?: string }[]) ?? []).map((a) => a.name ?? '');
      expect(animations.some((name) => beast.idlePattern.test(name)), `${beast.id} 缺待机动画`).toBe(
        true,
      );
      expect((json['meshes'] as unknown[]).length).toBe(beast.meshes);
    }
    // APK 体积护栏：4 只灵兽合计控制在 2.6MB 以内
    expect(totalBytes).toBeLessThan(2.6 * 1024 * 1024);
  });

  it('灵兽外观按事件 id 确定性哈希轮换，覆盖全部候选且无随机源', () => {
    expect(pickBeastForEvent('evt-0001')).toBe(pickBeastForEvent('evt-0001'));
    const seen = new Set<string>();
    for (let i = 0; i < 48; i += 1) {
      seen.add(pickBeastForEvent(`city-event-${i}`).id);
    }
    expect(seen.size).toBe(BEAST_ROSTER.length);
    expect(pickBeastForEvent('')).toBeDefined();
  });

  it('建筑特效贴图只保留语义匹配的 3 项，错配贴图已下线', () => {
    expect(Object.keys(BUILDING_FX_TEXTURES).sort()).toEqual([
      'FORGE',
      'MAIN_HALL',
      'SPIRIT_SPRING',
    ]);
    for (const [building, relPath] of Object.entries(BUILDING_FX_TEXTURES)) {
      expect(relPath, `${building} 缺贴图路径`).toBeTruthy();
      const assetPath = path.join(PUBLIC_DIR, relPath!.replace(/^\//, ''));
      expect(fs.existsSync(assetPath), `${relPath} 不存在`).toBe(true);
    }
    for (const removed of ['dongtian', 'fengshentai', 'shangpu', 'techanjishi', 'tu']) {
      const file = path.join(PUBLIC_DIR, `assets/vfx/capital/ui_zhucheng_${removed}.webp`);
      expect(fs.existsSync(file), `错配贴图 ${removed} 仍残留在 public`).toBe(false);
    }
  });

  it('6 类建筑都有独立光环配色（无贴图建筑走程序化径向光环）', () => {
    const palette = Object.values(BUILDING_AURA_PALETTE);
    expect(palette.length).toBe(6);
    expect(new Set(palette.map((p) => p.outerHex)).size).toBe(6);
    for (const p of palette) {
      expect(p.outerHex).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.hotHex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('商店页签映射：银库「前往坊市」的 workshop 直达行商与兑换 → 资源工坊', () => {
    expect(mapLegacyShopTab('workshop')).toBe('exchange');
    expect(mapLegacyShopExchangeSubTab('workshop')).toBe('workshop');
    expect(mapLegacyShopExchangeSubTab('exchange')).toBe('exchange');
    expect(mapLegacyShopExchangeSubTab('mystery')).toBe('mystery');
    expect(mapLegacyShopTab('privilege')).toBe('privilege');
    expect(mapLegacyShopTab('vip')).toBe('privilege');
    expect(mapLegacyShopTab('limited')).toBe('limited');
    expect(mapLegacyShopTab('market')).toBe('market');
    expect(mapLegacyShopTab('diamond')).toBe('market');
    expect(mapLegacyShopTab('vault')).toBe('vault');
    expect(mapLegacyShopTab('exchange')).toBe('exchange');
    expect(mapLegacyShopTab('mystery')).toBe('exchange');
    expect(mapLegacyShopTab('back')).toBe('back');
    expect(mapLegacyShopTab(undefined)).toBe('featured');
    expect(mapLegacyShopTab('unknown-tab')).toBe('featured');
  });
});
