/**
 * Ch.81 按章节懒加载 3D 战场场景目录（batch_05c 23 套通用战场 + batch_07b 63 套章节场景）。
 *
 * 所有 GLB 由 `scripts/art/sync-wave-r2-battle-assets.mjs` 离线压缩为 256px WebP 贴图并入库，
 * 仅在进入战斗时按章节懒加载对应单套场景，替代全关卡共用单石台。
 */

/** batch_05c 23 套通用战场（兜底与多模式地图轮换）。 */
export const GENERIC_BATTLE_SCENES = [
  'battle1',
  'battle2',
  'battle4',
  'battle5',
  'battle6',
  'battle9',
  'battle14',
  'battle15',
  'battle24',
  'battle27',
  'battle30',
  'battle33',
  'battle34',
  'battle40',
  'battle41',
  'battle42',
  'battle43',
  'battle44',
  'battle45',
  'battle48',
  'battle51',
  'battle53',
  'battle66',
] as const;

/** 章节号 → batch_07b 章节场景 slug（未列出的章节按确定性轮换取通用战场）。 */
export const CHAPTER_SCENE_SLUGS: Readonly<Record<number, string>> = Object.freeze({
  1: 'chapter_chuangdifu',
  2: 'chapter_dongzhuo',
  3: 'chapter_wuzhangyuan',
  4: 'chapter_xinye',
  5: 'chapter_xinye',
  6: 'chapter_chibi',
  7: 'chapter_xiaobawang',
  8: 'chapter_guofengxiao',
  9: 'chapter_xunhuojing',
  11: 'chapter_hulaoguan',
  12: 'chapter_dongzhuo',
  18: 'chapter_qunxiong',
  24: 'chapter_wuzhangyuan_old',
  25: 'chapter_shikong',
  26: 'chapter_liangongtiaozhan01',
  27: 'chapter_bingfachonghouhu',
  28: 'chapter_xiqicheng_xia',
  29: 'chapter_xiqicheng_xia01',
  30: 'chapter_xiqicheng_xia',
  31: 'chapter_bingfengqishan',
  33: 'chapter_shijue1',
  34: 'chapter_shijue2',
  35: 'chapter_jiuquhuanghe',
  41: 'chapter_jinjiling',
  42: 'chapter_wendoudazhen',
  46: 'chapter_zhaixinglou',
  47: 'chapter_biyougong',
  48: 'chapter_biyougong',
  49: 'chapter_biyougong2',
  50: 'chapter_biyougong2',
  51: 'chapter_zhuxianjianzhen',
  52: 'chapter_wanxianzhen02',
  53: 'chapter_wanxianzhen02',
  54: 'chapter_shikong',
  55: 'chapter_shikong',
  56: 'chapter_shikong',
  57: 'chapter_longgong1',
  58: 'chapter_longgong1',
  59: 'chapter_longgong2',
  60: 'chapter_pingyaowang1',
  61: 'chapter_pingyaowang2',
  62: 'chapter_shibacengdiyu',
  63: 'chapter_shibacengdiyu',
  64: 'chapter_tianbinglaifa',
  67: 'chapter_huaguoshan',
  68: 'chapter_huaguoshan2',
  69: 'chapter_huaguoshan2',
  72: 'chapter_digongtanbao',
  73: 'chapter_chibi',
  74: 'chapter_wanxianzhen02',
  75: 'chapter_liangongzhaohuanzhen',
});

/** 全量内置章节场景（63 套，含 batch_07b 全部场景；2026-12-27 起全量本地入包、运行期按章节懒加载）。 */
export const CORE_CAMPAIGN_SCENES: ReadonlySet<string> = new Set([
  'chapter_bingfachonghouhu',
  'chapter_bingfengqishan',
  'chapter_biyougong',
  'chapter_biyougong2',
  'chapter_caolu',
  'chapter_chibi',
  'chapter_chuangdifu',
  'chapter_digongtanbao',
  'chapter_digongtanbao01',
  'chapter_digongtanbao02',
  'chapter_donghailonggong',
  'chapter_donghailonggong2',
  'chapter_dongzhuo',
  'chapter_erlongshan',
  'chapter_guofengxiao',
  'chapter_huaguoshan',
  'chapter_huaguoshan2',
  'chapter_hulaoguan',
  'chapter_jinjiling',
  'chapter_jiuquhuanghe',
  'chapter_liangongtiaozhan01',
  'chapter_liangongzhaohuanzhen',
  'chapter_liuzhangyuan',
  'chapter_longgong1',
  'chapter_longgong2',
  'chapter_longgong3',
  'chapter_nezhanaohai',
  'chapter_pingyaowang1',
  'chapter_pingyaowang2',
  'chapter_qunxiong',
  'chapter_shibacengdiyu',
  'chapter_shijue1',
  'chapter_shijue2',
  'chapter_shikong',
  'chapter_shilian04',
  'chapter_shuiyanchentangguan',
  'chapter_tianbinglaifa',
  'chapter_tianfutupo_baihu',
  'chapter_tianfutupo_qinglong',
  'chapter_tianfutupo_xuanwu',
  'chapter_tianfutupo_zhuque',
  'chapter_tongquetai',
  'chapter_wanxianzhen02',
  'chapter_weishuizhibin',
  'chapter_wendoudazhen',
  'chapter_wuzhangyuan',
  'chapter_wuzhangyuan_old',
  'chapter_xiaobawang',
  'chapter_xinye',
  'chapter_xiqicheng_xia',
  'chapter_xiqicheng_xia01',
  'chapter_xunhuojing',
  'chapter_yangjian_jiushu',
  'chapter_zhaixinglou',
  'chapter_zhanguangzong',
  'chapter_zhuxianjianzhen',
  'tongquetai',
  'tongquetai2',
  'tongquetai3',
  'treasure01',
  'treasure02',
  'treasure03',
  'treasure04',
]);

/** CDN 档章节场景 slug（已于 2026-12-27 全量并入 CORE_CAMPAIGN_SCENES 本地入包，保留空数组兼容既有导出）。 */
export const CDN_CAMPAIGN_SCENES: readonly string[] = [];

function readCdnBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return (env?.VITE_BATTLE_SCENE_CDN_BASE ?? '').trim().replace(/\/+$/, '');
}

export interface ResolvedBattleScene {
  /** 场景 id（与 manifest 对齐） */
  id: string;
  /** 相对 public/assets 的 GLB 路径 */
  url: string;
  /** 是否命中章节专属场景（false = 通用战场轮换） */
  chapterSpecific: boolean;
  /** CDN 档场景 slug（仅当未配置 CDN base 回退通用战场时保留，用于日志/测试） */
  cdnSceneId?: string;
}

/** 解析章节战场场景；章节缺失时为确定性通用战场。 */
export function resolveBattleScene(chapter: number | null | undefined): ResolvedBattleScene {
  const hasChapter =
    chapter !== null &&
    chapter !== undefined &&
    Number.isFinite(chapter) &&
    chapter > 0;
  const safeChapter = hasChapter ? Math.max(1, Math.floor(chapter)) : 0;
  const slug = hasChapter ? CHAPTER_SCENE_SLUGS[safeChapter] : undefined;
  if (slug && CORE_CAMPAIGN_SCENES.has(slug)) {
    return {
      id: slug,
      url: `models/battle_scenes/campaign/${slug}.glb`,
      chapterSpecific: true,
    };
  }
  if (slug && !CORE_CAMPAIGN_SCENES.has(slug)) {
    const cdnBase = readCdnBase();
    if (cdnBase) {
      return {
        id: slug,
        url: `${cdnBase}/${slug}.glb`,
        chapterSpecific: true,
      };
    }
    // 未配置外部 CDN 时回退核心通用战场，确保 GLB 永不进包也不产生 404。
    const fallback =
      GENERIC_BATTLE_SCENES[(safeChapter - 1) % GENERIC_BATTLE_SCENES.length] ??
      GENERIC_BATTLE_SCENES[0];
    return {
      id: fallback,
      url: `models/battle_scenes/battle/${fallback}.glb`,
      chapterSpecific: false,
      cdnSceneId: slug,
    };
  }
  const generic =
    GENERIC_BATTLE_SCENES[hasChapter ? (safeChapter - 1) % GENERIC_BATTLE_SCENES.length : 0] ??
    GENERIC_BATTLE_SCENES[0];
  return {
    id: generic,
    url: `models/battle_scenes/battle/${generic}.glb`,
    chapterSpecific: false,
  };
}

/** 从战役 selectedStageId (`stage_<chapter>_<index>`) 解析章节号。 */
export function parseChapterFromStageId(stageId: string | null | undefined): number | null {
  if (!stageId) return null;
  const match = /^stage_(\d+)_/.exec(stageId);
  if (!match) return null;
  const chapter = Number(match[1]);
  return Number.isFinite(chapter) && chapter > 0 ? chapter : null;
}
