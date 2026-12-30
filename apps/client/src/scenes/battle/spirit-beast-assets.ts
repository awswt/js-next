/**
 * 战斗回放灵兽舞台挂点与模型映射（Ch.23 / Ch.81）。
 *
 * 模型来源：原版 APK `batch_04` 灵兽 10 条真龙（`zhao_*long`）经 gltf-transform 压缩后存于
 * `public/assets/models/spirit_beasts/<modelName>.glb`；缺失时回退主城既有原版灵兽（白虎）。
 */
import type { BattleSide } from '@js/shared';
import { ARENA_DECK_Y } from './battle-timeline';
import { loadRawCapitalGltf } from '../capital/creature-glb-cache';

/** 原版 spirits-parity.json spiritBeasts 1..10 → modelName（单一真相源镜像，供离线资产脚本与运行时共用）。 */
export const SPIRIT_BEAST_MODEL_NAMES: Readonly<Record<number, string>> = Object.freeze({
  1: 'zhao_qiulong',
  2: 'zhao_jiaolong',
  3: 'zhao_jaolong',
  4: 'zhao_panlong',
  5: 'zhao_yinglong',
  6: 'zhao_heilong',
  7: 'zhao_bailong',
  8: 'zhao_honglong',
  9: 'zhao_qinglong',
  10: 'zhao_jinlong',
});

export const SPIRIT_BEAST_FALLBACK_URL = 'models/beasts/whitetiger.glb';

/** batch_07c 无损真龙 UI 模型（与 1..5 阶灵兽一一对应，低画质档优先复用，避免静态资产闲置）。 */
export const SPIRIT_BEAST_UI_MODEL_BY_BEAST: Readonly<Record<number, string>> = Object.freeze({
  1: 'spirit__zhao_qiulong_ui',
  2: 'spirit__zhao_jiaolong_ui',
  3: 'spirit__zhao_jaolong_ui',
  4: 'spirit__zhao_panlong_ui',
  5: 'spirit__zhao_yinglong_ui',
});

export function spiritBeastUiModelUrl(beastId: number | undefined): string | null {
  if (beastId === undefined) return null;
  const name = SPIRIT_BEAST_UI_MODEL_BY_BEAST[beastId];
  return name ? `models/spirit_beasts/ui/${name}.glb` : null;
}

export function spiritBeastModelUrl(
  beastId: number | undefined,
  modelName?: string | null,
  quality: 'ultra' | 'balanced' | 'saver' = 'balanced',
): string {
  if (quality === 'saver') {
    const uiUrl = spiritBeastUiModelUrl(beastId);
    if (uiUrl) return uiUrl;
  }
  return `models/spirit_beasts/${spiritBeastModelName(beastId, modelName)}.glb`;
}

export function spiritBeastModelName(beastId: number | undefined, modelName?: string | null): string {
  if (modelName && /^[a-z0-9_]+$/i.test(modelName)) return modelName;
  if (beastId !== undefined) {
    const mapped = SPIRIT_BEAST_MODEL_NAMES[beastId];
    if (mapped) return mapped;
  }
  return 'zhao_qiulong';
}

/** 灵兽舞台待机挂点：位于己方阵型后上方安全区内（|x| > 7），默认视角可见且不遮挡 4×4 棋盘武将。 */
export function spiritMountWorldPosition(side: BattleSide): [number, number, number] {
  const mountX = side === 'PLAYER' ? -7.05 : 7.05;
  return [mountX, ARENA_DECK_Y, -2.2];
}

/** 灵兽施法降临前冲位：本方触发灵兽技能时向前上方飞跃，清晰展示真龙咆哮与攻击动作。 */
export function spiritCastWorldPosition(side: BattleSide): [number, number, number] {
  const castX = side === 'PLAYER' ? -3.35 : 3.35;
  return [castX, ARENA_DECK_Y, -0.55];
}

/** 提前预热灵兽 3D 模型（复用 creature-glb-cache 共享池），消除第 1 回合灵兽降临按需加载掉帧与动作错拍。 */
export function preloadSpiritBeastModel(
  beastId: number | undefined,
  modelName?: string | null,
  quality: 'ultra' | 'balanced' | 'saver' = 'balanced',
): void {
  if (typeof window === 'undefined') return;
  const url = spiritBeastModelUrl(beastId, modelName, quality);
  void loadRawCapitalGltf(url);
}
