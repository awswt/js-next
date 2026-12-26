import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CORE_CAMPAIGN_SCENES,
  GENERIC_BATTLE_SCENES,
  parseChapterFromStageId,
  resolveBattleScene,
} from '../scenes/battle/battle-scene-catalog';
import {
  SPIRIT_BEAST_MODEL_NAMES,
  spiritBeastModelName,
  spiritBeastModelUrl,
  spiritBeastUiModelUrl,
  spiritMountWorldPosition,
} from '../scenes/battle/spirit-beast-assets';

const PUBLIC_ASSETS = path.resolve(__dirname, '../../public/assets');

describe('Wave R2 Ch.81：战场场景与灵兽 3D 资产目录', () => {
  it('核心内置 + CDN 分档：manifest/文件严格一致、单文件 ≤1MB、核心总预算 ≤15MB', () => {
    const manifestPath = path.join(PUBLIC_ASSETS, 'models/battle_scenes/manifest.json');
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      schemaVersion: number;
      spirits: Array<{ id: string; url: string }>;
      battles: Array<{ id: string; url: string }>;
      campaigns: Array<{ id: string; url: string }>;
      cdnCampaigns: Array<{ id: string; url: string; bytes: number }>;
      spiritUi: Array<{ id: string; url: string }>;
    };
    expect(manifest.schemaVersion).toBe(2);
    expect(manifest.spirits).toHaveLength(10);
    expect(manifest.battles).toHaveLength(GENERIC_BATTLE_SCENES.length);
    expect(manifest.campaigns).toHaveLength(CORE_CAMPAIGN_SCENES.size);
    expect(manifest.spiritUi).toHaveLength(5);
    expect(manifest.cdnCampaigns.length).toBeGreaterThanOrEqual(50);
    const coreEntries = [
      ...manifest.spirits,
      ...manifest.battles,
      ...manifest.campaigns,
      ...manifest.spiritUi,
    ];
    const coreFiles = new Set<string>();
    let totalBytes = 0;
    for (const entry of coreEntries) {
      expect(existsSync(path.join(PUBLIC_ASSETS, entry.url)), entry.url).toBe(true);
      const bytes = statSync(path.join(PUBLIC_ASSETS, entry.url)).size;
      expect(bytes, `${entry.url} 单文件预算`).toBeLessThanOrEqual(1024 * 1024);
      totalBytes += bytes;
      coreFiles.add(entry.url);
    }
    expect(totalBytes, '核心 3D 资产总预算').toBeLessThanOrEqual(15 * 1024 * 1024);
    // CDN 档不得落盘 public/assets，避免被打进 APK
    for (const entry of manifest.cdnCampaigns) {
      expect(entry.bytes).toBeGreaterThan(0);
      expect(existsSync(path.join(PUBLIC_ASSETS, entry.url)), entry.url).toBe(false);
    }
    // 无孤儿资产：public/assets/models 下新增的 3D 文件必须全部被 manifest 引用
    const shipped: string[] = [];
    for (const dir of ['spirit_beasts', 'battle_scenes/battle', 'battle_scenes/campaign']) {
      for (const file of readdirSync(path.join(PUBLIC_ASSETS, 'models', dir))) {
        if (file.endsWith('.glb')) shipped.push(`models/${dir}/${file}`);
      }
    }
    const uiDir = path.join(PUBLIC_ASSETS, 'models/spirit_beasts/ui');
    if (existsSync(uiDir)) {
      for (const file of readdirSync(uiDir)) {
        if (file.endsWith('.glb')) shipped.push(`models/spirit_beasts/ui/${file}`);
      }
    }
    expect(new Set(shipped)).toEqual(coreFiles);
  });

  it('按章节解析专属场景，缺省章节确定性轮换通用战场', () => {
    expect(parseChapterFromStageId('stage_33_2')).toBe(33);
    expect(parseChapterFromStageId('duel_1')).toBeNull();
    const shijue = resolveBattleScene(33);
    expect(shijue).toEqual({
      id: 'chapter_shijue1',
      url: 'models/battle_scenes/campaign/chapter_shijue1.glb',
      chapterSpecific: true,
    });
    const genericA = resolveBattleScene(10);
    const genericB = resolveBattleScene(10);
    expect(genericA.chapterSpecific).toBe(false);
    expect(genericA).toEqual(genericB);
    expect(existsSync(path.join(PUBLIC_ASSETS, genericA.url))).toBe(true);
    // 非核心章节场景仅进 CDN 索引；未配置 CDN base 时回退通用战场且无本地文件依赖
    const cdnScene = resolveBattleScene(3);
    expect(cdnScene.chapterSpecific).toBe(false);
    expect(cdnScene.cdnSceneId).toBe('chapter_wuzhangyuan');
    expect(cdnScene.url.startsWith('models/battle_scenes/battle/')).toBe(true);
    // 无章节上下文（PVP/切磋等）不抛错，回退通用战场
    expect(resolveBattleScene(null).url.startsWith('models/battle_scenes/battle/')).toBe(true);
  });

  it('十只灵兽模型命名与挂点坐标单一真相源', () => {
    expect(Object.keys(SPIRIT_BEAST_MODEL_NAMES)).toHaveLength(10);
    expect(spiritBeastModelName(1)).toBe('zhao_qiulong');
    expect(spiritBeastModelName(9)).toBe('zhao_qinglong');
    expect(spiritBeastModelName(99, 'custom_dragon')).toBe('custom_dragon');
    expect(spiritBeastModelUrl(1, 'zhao_qiulong', 'balanced')).toBe(
      'models/spirit_beasts/zhao_qiulong.glb',
    );
    expect(spiritBeastModelUrl(1, 'zhao_qiulong', 'saver')).toBe(
      'models/spirit_beasts/ui/spirit__zhao_qiulong_ui.glb',
    );
    expect(spiritBeastUiModelUrl(6)).toBeNull();
    for (const modelName of Object.values(SPIRIT_BEAST_MODEL_NAMES)) {
      expect(
        existsSync(path.join(PUBLIC_ASSETS, `models/spirit_beasts/${modelName}.glb`)),
        modelName,
      ).toBe(true);
    }
    const playerMount = spiritMountWorldPosition('PLAYER');
    const enemyMount = spiritMountWorldPosition('ENEMY');
    expect(playerMount[0]).toBeLessThan(-7);
    expect(enemyMount[0]).toBeGreaterThan(7);
  });
});
