/**
 * 战斗回放灵兽舞台挂点与模型映射（Ch.23 / Ch.81）。
 *
 * 模型来源：原版 APK `batch_04` 灵兽 10 条真龙（`zhao_*long`）经 gltf-transform 压缩后存于
 * `public/assets/models/spirit_beasts/<modelName>.glb`；缺失时回退主城既有原版灵兽（白虎）。
 */
import type { BattleSide } from '@js/shared';
import { ARENA_DECK_Y } from './battle-timeline';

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

/** 灵兽舞台挂点：在己方 4×4 棋盘最后排之后，面朝敌方中线。 */
export function spiritMountWorldPosition(side: BattleSide): [number, number, number] {
  const mountX = side === 'PLAYER' ? -7.6 : 7.6;
  return [mountX, ARENA_DECK_Y, 0];
}
