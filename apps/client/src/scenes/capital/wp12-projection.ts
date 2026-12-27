import type { Wp12CityStateResponse, Wp12PlacedBuilding } from '@js/shared';
import { CAPITAL_WP12_SLOTS } from './layout';

export interface Wp12CapitalModelSpec {
  /** public/assets/models/capital/wp12/ 下的文件名 */
  file: string;
  /** 归一化后的目标占地尺寸（米） */
  targetSize: number;
}

/**
 * WP12 147 建筑引用的原版 capital0 模型清单。
 * 只登记已经随客户端发布的 GLB：未登记的模型（如 14 种初始地块）在 3D 中用程序化石台占位。
 */
export const WP12_CAPITAL_MODELS: Readonly<Record<string, Wp12CapitalModelSpec>> = {
  zc_fudi: { file: 'zc_fudi.glb', targetSize: 5.4 },
  zc_shichang: { file: 'zc_shichang.glb', targetSize: 4.4 },
  zc_xiaowuchang: { file: 'zc_xiaowuchang.glb', targetSize: 4.6 },
  zc_guanxingtai: { file: 'zc_guanxingtai.glb', targetSize: 4.0 },
  zc_yaocaidian: { file: 'zc_yaocaidian.glb', targetSize: 3.0 },
  zc_mucai: { file: 'zc_mucai.glb', targetSize: 3.0 },
  zc_yuqipu: { file: 'zc_yuqipu.glb', targetSize: 3.0 },
  zc_huadian: { file: 'zc_huadian.glb', targetSize: 3.0 },
  zc_niangjiuchang: { file: 'zc_niangjiuchang.glb', targetSize: 3.2 },
  zc_danyaodian: { file: 'zc_danyaodian.glb', targetSize: 3.2 },
  zc_xiaofandian: { file: 'zc_xiaofandian.glb', targetSize: 3.0 },
  zc_mucaig: { file: 'zc_mucaig.glb', targetSize: 3.4 },
  zc_haohuashangpu: { file: 'zc_haohuashangpu.glb', targetSize: 3.8 },
  zc_haohuaguoyuan: { file: 'zc_haohuaguoyuan.glb', targetSize: 4.0 },
  zc_haohuaqianghuashipu: { file: 'zc_haohuaqianghuashipu.glb', targetSize: 3.2 },
  zc_haohuamingshipu: { file: 'zc_haohuamingshipu.glb', targetSize: 3.2 },
  zc_kewajue_lingqi: { file: 'zc_kewajue_lingqi.glb', targetSize: 3.0 },
  zc_kewajue_qianbi: { file: 'zc_kewajue_qianbi.glb', targetSize: 3.0 },
  zc_kewajue_xianguo: { file: 'zc_kewajue_xianguo.glb', targetSize: 3.0 },
  zc_kewajue_qianghuashi: { file: 'zc_kewajue_qianghuashi.glb', targetSize: 3.0 },
  zc_kewajue_mingshi: { file: 'zc_kewajue_mingshi.glb', targetSize: 3.0 },
  zc_kewajue_jinbi: { file: 'zc_kewajue_jinbi.glb', targetSize: 3.0 },
  zc_kewajue_jiancai: { file: 'zc_kewajue_jiancai.glb', targetSize: 3.0 },
  zc_benzunjianzhu_nv: { file: 'zc_benzunjianzhu_nv.glb', targetSize: 3.0 },
  zc_benzunjianzhu_nan: { file: 'zc_benzunjianzhu_nan.glb', targetSize: 3.0 },
  zc_chushidikuai001: { file: 'zc_chushidikuai001.glb', targetSize: 2.8 },
  zc_chushidikuai002: { file: 'zc_chushidikuai002.glb', targetSize: 2.8 },
  zc_chushidikuai003: { file: 'zc_chushidikuai003.glb', targetSize: 2.8 },
  zc_chushidikuai004: { file: 'zc_chushidikuai004.glb', targetSize: 2.8 },
  zc_chushidikuai005: { file: 'zc_chushidikuai005.glb', targetSize: 2.8 },
  zc_chushidikuai006: { file: 'zc_chushidikuai006.glb', targetSize: 2.8 },
  zc_chushidikuai007: { file: 'zc_chushidikuai007.glb', targetSize: 2.8 },
  zc_chushidikuai008: { file: 'zc_chushidikuai008.glb', targetSize: 2.8 },
  zc_chushidikuai009: { file: 'zc_chushidikuai009.glb', targetSize: 2.8 },
  zc_chushidikuai010: { file: 'zc_chushidikuai010.glb', targetSize: 2.8 },
  zc_chushidikuai011: { file: 'zc_chushidikuai011.glb', targetSize: 2.8 },
  zc_chushidikuai012: { file: 'zc_chushidikuai012.glb', targetSize: 2.8 },
  zc_chushidikuai013: { file: 'zc_chushidikuai013.glb', targetSize: 2.8 },
  zc_chushidikuai014: { file: 'zc_chushidikuai014.glb', targetSize: 2.8 },
};

export const WP12_CAPITAL_MODEL_DIR = 'models/capital/wp12';

export interface Wp12CapitalBuildingView {
  placed: Wp12PlacedBuilding;
  /** 岛面 XZ 坐标 */
  slot: readonly [number, number];
  /** 朝向岛心广场的 Y 轴旋转 */
  rotationY: number;
  /** 无已发布模型时为 null，由 3D 节点退化到程序化石台 */
  modelPath: string | null;
  targetSize: number;
}

/** 把 WP12 的 modelName（如 capital0/zc_fudi）归一为模型键名。 */
export function wp12ModelKey(modelName: string): string {
  const raw = modelName.trim().split(/[\\/]/).pop() ?? '';
  return raw.toLowerCase();
}

/**
 * 把权威 WP12 主城状态投影为 3D 浮空岛可渲染的建造视图：
 * - 以「已建造」p9_wp12_city_buildings 为唯一依据，未建造的目录建筑不会出现在 3D；
 * - 按建造时间升序稳定分配外环席位，超过席位上限（9 座）的其余建筑只在 2D 面板列出；
 * - 建筑朝向岛心，升级后等级随响应刷新（建筑相同时保持不变）。
 */
export function resolveWp12CapitalBuildings(
  city: Wp12CityStateResponse | null | undefined,
): Wp12CapitalBuildingView[] {
  if (!city) return [];
  const placed = [...city.placed]
    .sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)
    .slice(0, CAPITAL_WP12_SLOTS.length);
  return placed.map((placedBuilding, index) => {
    const slot = CAPITAL_WP12_SLOTS[index]!;
    const spec = WP12_CAPITAL_MODELS[wp12ModelKey(placedBuilding.modelName)];
    return {
      placed: placedBuilding,
      slot,
      rotationY: Math.atan2(-slot[0], -slot[1]),
      modelPath: spec ? `${WP12_CAPITAL_MODEL_DIR}/${spec.file}` : null,
      targetSize: spec?.targetSize ?? 2.8,
    };
  });
}
