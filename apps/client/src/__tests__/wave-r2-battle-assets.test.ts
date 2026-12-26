import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  GENERIC_BATTLE_SCENES,
  parseChapterFromStageId,
  resolveBattleScene,
} from '../scenes/battle/battle-scene-catalog';
import {
  SPIRIT_BEAST_MODEL_NAMES,
  spiritBeastModelName,
  spiritMountWorldPosition,
} from '../scenes/battle/spirit-beast-assets';

const PUBLIC_ASSETS = path.resolve(__dirname, '../../public/assets');

describe('Wave R2 Ch.81：战场场景与灵兽 3D 资产目录', () => {
  it('manifest 覆盖 10 只灵兽、23 套通用战场与全量章节场景，且全部文件落盘', () => {
    const manifestPath = path.join(PUBLIC_ASSETS, 'models/battle_scenes/manifest.json');
    expect(existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      spirits: Array<{ id: string; url: string }>;
      battles: Array<{ id: string; url: string }>;
      campaigns: Array<{ id: string; url: string }>;
    };
    expect(manifest.spirits).toHaveLength(10);
    expect(manifest.battles).toHaveLength(GENERIC_BATTLE_SCENES.length);
    expect(manifest.campaigns.length).toBeGreaterThanOrEqual(63);
    for (const entry of [...manifest.spirits, ...manifest.battles, ...manifest.campaigns]) {
      expect(existsSync(path.join(PUBLIC_ASSETS, entry.url)), entry.url).toBe(true);
    }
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
    // 无章节上下文（PVP/切磋等）不抛错，回退通用战场
    expect(resolveBattleScene(null).url.startsWith('models/battle_scenes/battle/')).toBe(true);
  });

  it('十只灵兽模型命名与挂点坐标单一真相源', () => {
    expect(Object.keys(SPIRIT_BEAST_MODEL_NAMES)).toHaveLength(10);
    expect(spiritBeastModelName(1)).toBe('zhao_qiulong');
    expect(spiritBeastModelName(9)).toBe('zhao_qinglong');
    expect(spiritBeastModelName(99, 'custom_dragon')).toBe('custom_dragon');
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
