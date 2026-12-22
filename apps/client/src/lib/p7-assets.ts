import type { BuildingType } from '@js/shared';
import { resolveAssetUrl } from '../net/endpoints';

/**
 * Phase 7 WT-4 & WT-5 资产解析器：
 * 将游戏内章节编号、技能 ID、建筑 ID/类型、道具 ID 与经典怀旧 BGM
 * 类型安全地解析为 `public/assets/p7/` 下经过 D9 清透画风处理的 WebP / MP3 URL，
 * 并对缺失映射或异常输入提供确定性优雅降级，确保 UI 永不出现破图或异常中断。
 */

export const P7_ASSET_COUNTS = {
  chapters: 63,
  skills: 121,
  buildings: 61,
  items: 273,
  audio: 2,
  total: 520,
} as const;

export const P7_SKILL_ICON_COUNT = 121;

export type ClassicBgmKey = 'campaign' | 'capital';

export const P7_CLASSIC_BGM_TRACKS: Readonly<Record<ClassicBgmKey, string>> = {
  campaign: 'p7/audio/bgm_campaign.mp3',
  capital: 'p7/audio/bgm_capital.mp3',
};

export interface P7AssetResolution {
  /** 经 Vite BASE_URL 规范化后的最终可请求 URL */
  url: string;
  /** 相对 public/assets/ 的路径 */
  assetPath: string;
  /** 资产键名（不含扩展名） */
  assetKey: string;
  /** 是否命中优雅降级路径（false 表示精确/直查命中，true 表示专题或默认兜底） */
  isFallback: boolean;
}

/** 63 张实测提取的原版章节地图缩略图规范名（不含 .webp 后缀） */
export const P7_CHAPTER_SLUGS = [
  'chapter_baguazhen_s',
  'chapter_baimenlou_s',
  'chapter_bingfachonghouhu_s',
  'chapter_bingfengqishan_s',
  'chapter_biyougong2_s',
  'chapter_biyougong_s',
  'chapter_caolu_s',
  'chapter_chibi_s',
  'chapter_chuangdifu_s',
  'chapter_dongzhuo_s',
  'chapter_erlongshan_s',
  'chapter_guofengxiao_s',
  'chapter_huaguoshan_s',
  'chapter_hulaoguan_s',
  'chapter_jiangwei_s',
  'chapter_jinjiling_s',
  'chapter_jiuquhuanghe_s',
  'chapter_juelongling_s',
  'chapter_linjiangbilei_s',
  'chapter_lintongguan_s',
  'chapter_liuzhangyuan_s',
  'chapter_longgong1_s',
  'chapter_longgong2_s',
  'chapter_longgong3_s',
  'chapter_luofengpo_s',
  'chapter_mengjin_s',
  'chapter_muye_s',
  'chapter_pingyaowang1_s',
  'chapter_pingyaowang2_s',
  'chapter_qishanjiaoxia_s',
  'chapter_qunxiong_s',
  'chapter_shibacengdiyu_s',
  'chapter_shijiebenghuai_s',
  'chapter_shijue1_s',
  'chapter_shijue2_s',
  'chapter_shikong_s',
  'chapter_shikongyanmie_s',
  'chapter_shuzhongjitan_s',
  'chapter_tianbinglaifa_s',
  'chapter_tongquetai_s',
  'chapter_wancheng_s',
  'chapter_wanxianzhen01_s',
  'chapter_wanxianzhen02_s',
  'chapter_wanxianzhen03_s',
  'chapter_weishuihepan2_s',
  'chapter_weishuihepan_s',
  'chapter_wendoudazhen_s',
  'chapter_wuzhangyuan_s',
  'chapter_xiaobawang_s',
  'chapter_xinye_s',
  'chapter_xiqicheng_qiu01_s',
  'chapter_xiqicheng_qiu_s',
  'chapter_xiqicheng_xia01_s',
  'chapter_xiqicheng_xia_s',
  'chapter_xiqichengwai02_s',
  'chapter_xiqixiaowuchang_s',
  'chapter_xunhuojing_s',
  'chapter_yezhanhuoguanxia_s',
  'chapter_yiling_s',
  'chapter_zhaixinglou_s',
  'chapter_zhanguangzong_s',
  'chapter_zhanmachao_s',
  'chapter_zhuxianjianzhen_s',
] as const;

export type P7ChapterSlug = (typeof P7_CHAPTER_SLUGS)[number];

const CHAPTER_SLUG_SET = new Set<string>(P7_CHAPTER_SLUGS);

/** 第 3~65 章与 63 张原版章节缩略图的精确映射 */
const CHAPTER_NUMBER_EXACT: Readonly<Record<number, P7ChapterSlug>> = {
  3: 'chapter_wuzhangyuan_s',
  4: 'chapter_caolu_s',
  5: 'chapter_xinye_s',
  6: 'chapter_chibi_s',
  7: 'chapter_xiaobawang_s',
  8: 'chapter_guofengxiao_s',
  9: 'chapter_xunhuojing_s',
  10: 'chapter_luofengpo_s',
  11: 'chapter_hulaoguan_s',
  12: 'chapter_dongzhuo_s',
  13: 'chapter_wancheng_s',
  14: 'chapter_jiangwei_s',
  15: 'chapter_yiling_s',
  16: 'chapter_zhanmachao_s',
  17: 'chapter_baimenlou_s',
  18: 'chapter_qunxiong_s',
  19: 'chapter_baguazhen_s',
  20: 'chapter_zhanguangzong_s',
  21: 'chapter_tongquetai_s',
  22: 'chapter_linjiangbilei_s',
  23: 'chapter_shuzhongjitan_s',
  24: 'chapter_liuzhangyuan_s',
  25: 'chapter_shikong_s',
  26: 'chapter_xiqixiaowuchang_s',
  27: 'chapter_bingfachonghouhu_s',
  28: 'chapter_xiqicheng_xia_s',
  29: 'chapter_xiqicheng_qiu_s',
  30: 'chapter_qishanjiaoxia_s',
  31: 'chapter_bingfengqishan_s',
  32: 'chapter_xiqicheng_xia01_s',
  33: 'chapter_shijue1_s',
  34: 'chapter_shijue2_s',
  35: 'chapter_jiuquhuanghe_s',
  36: 'chapter_juelongling_s',
  37: 'chapter_xiqicheng_qiu01_s',
  38: 'chapter_erlongshan_s',
  39: 'chapter_xiqichengwai02_s',
  40: 'chapter_yezhanhuoguanxia_s',
  41: 'chapter_jinjiling_s',
  42: 'chapter_wendoudazhen_s',
  43: 'chapter_lintongguan_s',
  44: 'chapter_mengjin_s',
  45: 'chapter_muye_s',
  46: 'chapter_zhaixinglou_s',
  47: 'chapter_weishuihepan_s',
  48: 'chapter_weishuihepan2_s',
  49: 'chapter_biyougong_s',
  50: 'chapter_biyougong2_s',
  51: 'chapter_zhuxianjianzhen_s',
  52: 'chapter_wanxianzhen01_s',
  53: 'chapter_wanxianzhen02_s',
  54: 'chapter_wanxianzhen03_s',
  55: 'chapter_shijiebenghuai_s',
  56: 'chapter_shikongyanmie_s',
  57: 'chapter_huaguoshan_s',
  58: 'chapter_longgong1_s',
  59: 'chapter_longgong2_s',
  60: 'chapter_pingyaowang1_s',
  61: 'chapter_pingyaowang2_s',
  62: 'chapter_chuangdifu_s',
  63: 'chapter_shibacengdiyu_s',
  64: 'chapter_tianbinglaifa_s',
  65: 'chapter_longgong3_s',
};

/** 缺少原版 _s 缩略图的章节（1~2, 66~75）采用主题贴合的优雅降级地图 */
const CHAPTER_NUMBER_THEMATIC_FALLBACK: Readonly<Record<number, P7ChapterSlug>> = {
  1: 'chapter_shikong_s',
  2: 'chapter_dongzhuo_s',
  66: 'chapter_pingyaowang2_s',
  67: 'chapter_huaguoshan_s',
  68: 'chapter_tianbinglaifa_s',
  69: 'chapter_zhaixinglou_s',
  70: 'chapter_shikongyanmie_s',
  71: 'chapter_shibacengdiyu_s',
  72: 'chapter_longgong1_s',
  73: 'chapter_chibi_s',
  74: 'chapter_longgong3_s',
  75: 'chapter_zhuxianjianzhen_s',
};

export const DEFAULT_CHAPTER_SLUG: P7ChapterSlug = 'chapter_wuzhangyuan_s';

/** 61 个真实提取的建筑图标编号（对应 building<id>.webp，不含 building_drawing/building_material） */
export const P7_BUILDING_IDS = [
  0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
  26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
  47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63,
] as const;

const BUILDING_ID_SET = new Set<number>(P7_BUILDING_IDS);

const BUILDING_TYPE_EXACT: Readonly<Record<BuildingType, number>> = {
  MAIN_HALL: 1,
  BARRACKS: 3,
  BANK: 43,
  SPIRIT_SPRING: 22,
  FORGE: 17,
  RECRUIT_HALL: 4,
};

const BUILDING_ALIAS_EXACT: Readonly<Record<string, number>> = {
  bld_main_hall: 1,
  icon_bld_main_hall: 1,
  bld_barracks: 3,
  icon_bld_barracks: 3,
  bld_bank: 43,
  icon_bld_bank: 43,
  bld_spirit_spring: 22,
  icon_bld_spirit_spring: 22,
  bld_forge: 17,
  icon_bld_forge: 17,
  bld_recruit_hall: 4,
  icon_bld_recruit_hall: 4,
};

export const DEFAULT_BUILDING_ID = 1;

/** 273 个真实提取的道具图标编号（对应 item<id>.webp） */
export const P7_ITEM_IDS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 101, 102, 103, 104, 105,
  106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 201, 202, 203, 204, 205,
  206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 301, 302, 303, 304, 305,
  306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 401, 402, 403, 404, 405,
  406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 501, 502, 503, 504, 505,
  506, 507, 508, 509, 510, 511, 512, 513, 514, 515, 516, 517, 518, 519, 520, 521, 522, 523,
  524, 525, 526, 527, 528, 529, 530, 531, 532, 533, 534, 535, 536, 537, 538, 539, 540, 541,
  542, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2101, 2102, 2103, 2104, 2105, 2106, 2107,
  3001, 3002, 3003, 3004, 3005, 3006, 3007, 3101, 3102, 3103, 3104, 3105, 3106, 3107, 90001,
  90002, 90003, 90004, 90005, 90006, 90007, 90008, 90009, 90010, 90011, 90012, 90013, 90014,
  90015, 90016, 90017, 90018, 90019, 90020, 90021, 90022, 90023, 90024, 90025, 90026, 90027,
  90028, 90029, 90030, 90031, 90032, 90033, 90034, 90035, 90036, 90037, 90038, 90039, 90040,
  90041, 90042, 90043, 90046, 90047, 90048, 90049, 90050, 90051, 90052, 90053, 90054, 90055,
  90056, 90057, 90058, 90059, 90060, 90061, 90062, 90063, 90064, 90065, 90066, 90067, 90068,
  90069, 90070, 90071, 90072, 90073, 90074, 90075, 90076, 90077, 90078, 90079, 90080, 90081,
  90082, 90083, 90084, 90085, 90086, 90087, 90088, 90089, 90090, 90091, 90092, 90093, 90094,
  90095, 90096, 90097, 90098, 90099, 90100, 90101, 90102, 90103, 90104, 90105, 90106, 90107,
  90108, 90109, 90110, 90111, 90112, 90113, 90114, 90115,
] as const;

const ITEM_ID_SET = new Set<number>(P7_ITEM_IDS);

/**
 * 208 个从原版 Unity 贴图按分类真实提取的命名道具图标键（对应 public/assets/p7/items/<key>.webp）：
 * - 90 张原版符石：rune1..rune90
 * - 28 张原版宝石：baoshi2_1..baoshi5_7
 * - 16 张原版护符：hufu2_1..hufu5_4
 * - 36 张原版锻造材料：weapon_material/soul/gem + armor_material/soul/gem
 * - 38 张原版基础道具与资源（对应 treasure_types）
 */
const AUTHENTIC_NAMED_ITEM_KEYS: readonly string[] = [
  ...Array.from({ length: 90 }, (_, i) => `rune${i + 1}`),
  ...[2, 3, 4, 5].flatMap((tier) => [1, 2, 3, 4, 5, 6, 7].map((t) => `baoshi${tier}_${t}`)),
  ...[2, 3, 4, 5].flatMap((q) => [1, 2, 3, 4].map((s) => `hufu${q}_${s}`)),
  'weapon_material_1', 'weapon_material2', 'weapon_material3', 'weapon_material4', 'weapon_material5', 'weapon_material6',
  'weapon_soul_1', 'weapon_soul2', 'weapon_soul3', 'weapon_soul4', 'weapon_soul5', 'weapon_soul6',
  'weapon_gem_1', 'weapon_gem2', 'weapon_gem3', 'weapon_gem4', 'weapon_gem5', 'weapon_gem6',
  'armor_material2', 'armor_material3', 'armor_material4', 'armor_material5', 'armor_material6', 'armor_material7',
  'armor_soul_1', 'armor_soul2', 'armor_soul3', 'armor_soul4', 'armor_soul5', 'armor_soul6',
  'armor_gem2', 'armor_gem3', 'armor_gem4', 'armor_gem5', 'armor_gem6', 'armor_gem7',
  'amulet', 'building_material', 'dark_iron', 'diamond', 'enchant_pick', 'enchant_stone',
  'energy', 'formation_set', 'fruit1', 'fruit2', 'fruit3', 'fruit4', 'fruit5',
  'gem', 'gem_essence', 'gem_shard',
  'generalsoul_blue', 'generalsoul_orange', 'generalsoul_purple', 'generalsoul_red',
  'glass', 'guild_contribution', 'guild_exp', 'hero_token', 'high_stone', 'iron', 'jade',
  'ladder_gift', 'nation_contribution', 'nation_reputation', 'nation_resource',
  'reforge', 'relic', 'spirit_food', 'spirit_skill_money', 'stamina', 'stone', 'tech_book',
];

const AUTHENTIC_NAMED_ITEM_SET = new Set<string>(AUTHENTIC_NAMED_ITEM_KEYS);

/** 原版 equipment_mains (id 1..24) 精确 icon 序列 */
const EQUIP_MAIN_EXACT_ICONS: readonly number[] = [
  519, 521, 523, 525, 527, 529, 531, 533, 535, 537,
  520, 522, 524, 526, 528, 530, 532, 534, 536, 538,
  539, 541, 540, 542,
];

/** 原版 equipment_accessorys：真实装备的 icon 序列，未实装占位行保持 null */
const EQUIP_ACC_EXACT_ICONS: readonly (number | null)[] = [
  3001, 3002, 3003, 3004, 3005, 3006, null, null, null, null,
  2001, 2002, 2003, 2004, 2005, 2006, null, null, null, null,
  3101, 3102, 3103, 3104, 3105, 3106, null, null, null, null,
  2101, 2102, 2103, 2104, 2105, 2106, null, null, null, null,
];

/**
 * seed/items.json 全量 14 件重制版核心道具与 48 件有效原版装备精确映射。
 * 核心装备不是原版 equipment_mains 条目，贴图统一选用未被物品图鉴占用的原版
 * 武器/铠甲/坐骑/神器贴图，避免与同图鉴内的原版条目撞图：
 *   青龙偃月刀 item16、丈八蛇矛 item17、龙胆亮银枪 item90036（同名神器龙胆银枪）、
 *   方天画戟 item90099、玄武宝甲 item103、藤甲 item101、玉佩 item90026、
 *   护心镜 item90030、赤兔马 item90035（原版战神驹即吕布赤兔）、的卢马 item90053。
 */
const ITEM_EXACT_MAP: Readonly<Record<string, number | string>> = {
  item_weapon_qinglong: 16,
  icon_item_weapon_qinglong: 16,
  item_weapon_zhangba: 17,
  icon_item_weapon_zhangba: 17,
  item_weapon_liangyin: 90036,
  icon_item_weapon_liangyin: 90036,
  item_weapon_fangtian: 90099,
  icon_item_weapon_fangtian: 90099,
  item_armor_xuanwu: 103,
  icon_item_armor_xuanwu: 103,
  item_armor_tengjia: 101,
  icon_item_armor_tengjia: 101,
  item_accessory_yupei: 90026,
  icon_item_accessory_yupei: 90026,
  item_accessory_hufu: 90030,
  icon_item_accessory_hufu: 90030,
  item_mount_chitu: 90035,
  icon_item_mount_chitu: 90035,
  item_mount_dilu: 90053,
  icon_item_mount_dilu: 90053,
  item_mat_xuantie: 'dark_iron',
  icon_item_mat_xuantie: 'dark_iron',
  item_mat_xingchen: 'high_stone',
  icon_item_mat_xingchen: 'high_stone',
  item_mat_enhance_stone: 'enchant_stone',
  icon_item_mat_enhance_stone: 'enchant_stone',
  item_consumable_stamina: 'spirit_food',
  icon_item_consumable_stamina: 'spirit_food',
  item_consumable_spirit_food: 'spirit_food',
  icon_item_consumable_spirit_food: 'spirit_food',
  item_treasure_mibao: 'ladder_gift',
  icon_item_treasure_mibao: 'ladder_gift',
  // Phase 7.5 迁移的 64 件原版装备（item_orig_* 命名空间精确映射）
  item_orig_main_1: 519,
  item_orig_main_2: 521,
  item_orig_main_3: 523,
  item_orig_main_4: 525,
  item_orig_main_5: 527,
  item_orig_main_6: 529,
  item_orig_main_7: 531,
  item_orig_main_8: 533,
  item_orig_main_9: 535,
  item_orig_main_10: 537,
  item_orig_main_11: 520,
  item_orig_main_12: 522,
  item_orig_main_13: 524,
  item_orig_main_14: 526,
  item_orig_main_15: 528,
  item_orig_main_16: 530,
  item_orig_main_17: 532,
  item_orig_main_18: 534,
  item_orig_main_19: 536,
  item_orig_main_20: 538,
  item_orig_main_21: 539,
  item_orig_main_22: 541,
  item_orig_main_23: 540,
  item_orig_main_24: 542,
  item_orig_acc_1: 3001,
  item_orig_acc_2: 3002,
  item_orig_acc_3: 3003,
  item_orig_acc_4: 3004,
  item_orig_acc_5: 3005,
  item_orig_acc_6: 3006,
  item_orig_acc_11: 2001,
  item_orig_acc_12: 2002,
  item_orig_acc_13: 2003,
  item_orig_acc_14: 2004,
  item_orig_acc_15: 2005,
  item_orig_acc_16: 2006,
  item_orig_acc_21: 3101,
  item_orig_acc_22: 3102,
  item_orig_acc_23: 3103,
  item_orig_acc_24: 3104,
  item_orig_acc_25: 3105,
  item_orig_acc_26: 3106,
  item_orig_acc_31: 2101,
  item_orig_acc_32: 2102,
  item_orig_acc_33: 2103,
  item_orig_acc_34: 2104,
  item_orig_acc_35: 2105,
  item_orig_acc_36: 2106,
};

export const DEFAULT_ITEM_ID = 0;

/** 13 位核心名将及通用职业普攻精确技能图标映射（skill0..skill120） */
const SKILL_EXACT_MAP: Readonly<Record<string, number>> = {
  skill_main_normal: 2,
  skill_main_ult: 114,
  skill_main_passive: 30,
  skill_guanyu_normal: 1,
  skill_guanyu_ult: 42,
  skill_zhangfei_normal: 20,
  skill_zhangfei_ult: 59,
  skill_zhaoyun_normal: 13,
  skill_zhaoyun_ult: 115,
  skill_zhugeliang_normal: 32,
  skill_zhugeliang_ult: 57,
  skill_zhugeliang_passive: 97,
  skill_huangzhong_normal: 7,
  skill_huangzhong_ult: 53,
  skill_caocao_normal: 50,
  skill_caocao_ult: 105,
  skill_dianwei_normal: 22,
  skill_dianwei_ult: 87,
  skill_zhangliao_normal: 11,
  skill_zhangliao_ult: 72,
  skill_zhouyu_normal: 40,
  skill_zhouyu_ult: 110,
  skill_sunshangxiang_normal: 26,
  skill_sunshangxiang_ult: 28,
  skill_lvbu_normal: 101,
  skill_lvbu_ult: 44,
  skill_diaochan_normal: 37,
  skill_diaochan_ult: 109,
  skill_gen_normal_warrior: 2,
  skill_gen_normal_guardian: 10,
  skill_gen_normal_strategist: 23,
  skill_gen_normal_archer: 7,
  skill_gen_normal_support: 37,
};

/** 111 条由原版 general_templates -> skills.icon//2 精确回溯的 skill_gen_ult_<gid> 映射 */
const GEN_ULT_EXACT_SKILL_ICON: Readonly<Record<number, number>> = {
  3: 18, 6: 17, 7: 27, 8: 16, 9: 32, 16: 10, 20: 10, 21: 2, 22: 23, 23: 20,
  24: 7, 26: 27, 27: 43, 28: 28, 29: 14, 30: 3, 32: 8, 33: 12, 35: 30, 38: 10,
  39: 8, 40: 17, 41: 1, 42: 4, 43: 35, 44: 29, 45: 21, 46: 24, 47: 22, 49: 18,
  50: 12, 51: 3, 53: 19, 54: 16, 55: 16, 56: 20, 59: 1, 62: 19, 63: 20, 70: 10,
  71: 11, 72: 27, 73: 7, 74: 12, 75: 1, 78: 16, 79: 15, 80: 17, 81: 24, 84: 21,
  85: 25, 87: 16, 88: 18, 89: 26, 90: 17, 91: 37, 92: 16, 93: 38, 94: 31, 97: 30,
  98: 32, 100: 34, 103: 24, 104: 3, 105: 6, 113: 29, 116: 20, 153: 10, 154: 3,
  155: 7, 157: 8, 1101: 19, 1102: 6, 1103: 1, 1104: 32, 1105: 2, 1106: 38,
  1107: 10, 1108: 18, 1109: 24, 1110: 1, 1111: 18, 1112: 28, 1113: 24, 1114: 1,
  1115: 35, 1118: 1, 1201: 10, 1210: 5, 1215: 8, 1216: 12, 1218: 1, 1241: 6,
  1243: 21, 1248: 13, 1252: 1, 1253: 35, 1260: 29, 1263: 8, 1266: 2, 1267: 14,
  1269: 37, 1270: 18, 1273: 8, 1275: 13, 1277: 2, 1278: 2, 1281: 37, 1282: 2,
  2035: 28, 3014: 18,
};

export const DEFAULT_SKILL_ID = 2;

function fnv1aHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function buildResolution(
  category: 'chapters' | 'skills' | 'buildings' | 'items',
  assetKey: string,
  isFallback: boolean,
): P7AssetResolution {
  const assetPath = `p7/${category}/${assetKey}.webp`;
  return {
    url: resolveAssetUrl(assetPath),
    assetPath,
    assetKey,
    isFallback,
  };
}

/**
 * 解析章节地图缩略图（63 张真实地图 + 第 1~2/66~75 章专题优雅降级）。
 * 支持章节数字（如 `6`）、关卡前缀（`'stage_6_1'`）或包名/slug（`'chapter_chibi_s'` / `'chibi'`）。
 * @planned P7.5 保留供需要 isFallback 元数据的地图调试/图鉴视图消费，常规 UI 已接入 getChapterMapUrl。
 */
export function resolveChapterMap(chapter: number | string | null | undefined): P7AssetResolution {
  if (typeof chapter === 'number') {
    if (Number.isInteger(chapter) && chapter > 0) {
      const exact = CHAPTER_NUMBER_EXACT[chapter];
      if (exact) return buildResolution('chapters', exact, false);
      const thematic = CHAPTER_NUMBER_THEMATIC_FALLBACK[chapter];
      if (thematic) return buildResolution('chapters', thematic, true);
    }
    return buildResolution('chapters', DEFAULT_CHAPTER_SLUG, true);
  }

  const raw = typeof chapter === 'string' ? chapter.trim() : '';
  if (!raw) return buildResolution('chapters', DEFAULT_CHAPTER_SLUG, true);

  const lower = raw.toLowerCase().replace(/\.webp$/i, '');
  if (CHAPTER_SLUG_SET.has(lower)) {
    return buildResolution('chapters', lower, false);
  }

  const withS = lower.startsWith('chapter_')
    ? lower.endsWith('_s')
      ? lower
      : `${lower}_s`
    : `chapter_${lower.replace(/_s$/, '')}_s`;
  if (CHAPTER_SLUG_SET.has(withS)) {
    return buildResolution('chapters', withS, false);
  }

  const stageMatch = /^(?:stage_|chapter_?)(\d+)(?:_\d+)?$/i.exec(lower);
  if (stageMatch && stageMatch[1]) {
    return resolveChapterMap(Number.parseInt(stageMatch[1], 10));
  }
  if (/^\d+$/.test(lower)) {
    return resolveChapterMap(Number.parseInt(lower, 10));
  }

  return buildResolution('chapters', DEFAULT_CHAPTER_SLUG, true);
}

/**
 * 获取章节地图缩略图 URL（始终返回有效 D9 风格化 WebP 路径）。
 */
export function getChapterMapUrl(chapter: number | string | null | undefined): string {
  return resolveChapterMap(chapter).url;
}

/**
 * 解析技能图标（121 个真实图标 + 核心名将/原表直查 + 语义确定性降级）。
 * 支持 `'skill_main_ult'`、`'skill_gen_ult_1266'`、`'skill42'`、`'icon_skill_42'` 或数字 `0..120`。
 * @planned P7.5 保留供需要 isFallback 元数据的技能图鉴视图消费，常规 UI 已接入 getSkillIconUrl。
 */
export function resolveSkillIcon(skillId: string | number | null | undefined): P7AssetResolution {
  if (typeof skillId === 'number') {
    if (Number.isInteger(skillId) && skillId >= 0 && skillId < P7_SKILL_ICON_COUNT) {
      return buildResolution('skills', `skill${skillId}`, false);
    }
    return buildResolution('skills', `skill${DEFAULT_SKILL_ID}`, true);
  }

  const raw = typeof skillId === 'string' ? skillId.trim() : '';
  if (!raw) return buildResolution('skills', `skill${DEFAULT_SKILL_ID}`, true);

  const lower = raw.toLowerCase().replace(/\.webp$/i, '');

  const exactCore = SKILL_EXACT_MAP[lower];
  if (exactCore !== undefined) {
    return buildResolution('skills', `skill${exactCore}`, false);
  }

  const directNumMatch = /^(?:icon_)?skill_?(\d+)$/.exec(lower);
  if (directNumMatch && directNumMatch[1]) {
    const idx = Number.parseInt(directNumMatch[1], 10);
    if (idx >= 0 && idx < P7_SKILL_ICON_COUNT) {
      return buildResolution('skills', `skill${idx}`, false);
    }
  }
  if (/^\d+$/.test(lower)) {
    const idx = Number.parseInt(lower, 10);
    if (idx >= 0 && idx < P7_SKILL_ICON_COUNT) {
      return buildResolution('skills', `skill${idx}`, false);
    }
  }

  const genUltMatch = /^skill_gen_ult_(\d+)$/.exec(lower);
  if (genUltMatch && genUltMatch[1]) {
    const gid = Number.parseInt(genUltMatch[1], 10);
    const mapped = GEN_ULT_EXACT_SKILL_ICON[gid];
    if (mapped !== undefined) {
      return buildResolution('skills', `skill${mapped}`, false);
    }
  }

  // 优雅降级：先按语义片段匹配常见流派，再用确定性哈希稳定落入 0..120
  let fallbackIdx: number;
  if (lower.includes('heal') || lower.includes('huichun') || lower.includes('support')) {
    fallbackIdx = 109;
  } else if (lower.includes('shield') || lower.includes('def') || lower.includes('guard')) {
    fallbackIdx = 10;
  } else if (lower.includes('arrow') || lower.includes('bow') || lower.includes('archer')) {
    fallbackIdx = 28;
  } else if (lower.includes('fire') || lower.includes('flame') || lower.includes('burn')) {
    fallbackIdx = 110;
  } else if (lower.includes('thunder') || lower.includes('lightning')) {
    fallbackIdx = 43;
  } else if (lower.includes('ice') || lower.includes('frost')) {
    fallbackIdx = 19;
  } else if (lower.includes('wind') || lower.includes('fan')) {
    fallbackIdx = 32;
  } else if (lower.includes('poison')) {
    fallbackIdx = 16;
  } else {
    fallbackIdx = fnv1aHash(lower) % P7_SKILL_ICON_COUNT;
  }
  return buildResolution('skills', `skill${fallbackIdx}`, true);
}

/**
 * 获取技能图标 URL（始终返回有效 D9 风格化 WebP 路径）。
 */
export function getSkillIconUrl(skillId: string | number | null | undefined): string {
  return resolveSkillIcon(skillId).url;
}

/**
 * 解析建筑图标（61 个真实图标 + 6 大现代建筑类型/ID 映射 + 优雅降级）。
 * 支持 `'MAIN_HALL'`、`'bld_main_hall'`、`'icon_bld_main_hall'`、`'bld_orig_1'`、`'building22'` 或数字 `0..63`。
 * @planned P7.5 保留供需要 isFallback 元数据的主城建筑图鉴视图消费，常规 UI 已接入 getBuildingIconUrl。
 */
export function resolveBuildingIcon(
  buildingId: BuildingType | string | number | null | undefined,
): P7AssetResolution {
  if (typeof buildingId === 'number') {
    if (Number.isInteger(buildingId) && BUILDING_ID_SET.has(buildingId)) {
      return buildResolution('buildings', `building${buildingId}`, false);
    }
    return buildResolution('buildings', `building${DEFAULT_BUILDING_ID}`, true);
  }

  const raw = typeof buildingId === 'string' ? buildingId.trim() : '';
  if (!raw) return buildResolution('buildings', `building${DEFAULT_BUILDING_ID}`, true);

  const upper = raw.toUpperCase();
  if (upper in BUILDING_TYPE_EXACT) {
    const id = BUILDING_TYPE_EXACT[upper as BuildingType];
    return buildResolution('buildings', `building${id}`, false);
  }

  const lower = raw.toLowerCase().replace(/\.webp$/i, '');
  const aliasId = BUILDING_ALIAS_EXACT[lower];
  if (aliasId !== undefined) {
    return buildResolution('buildings', `building${aliasId}`, false);
  }

  const numMatch = /^(?:building|bld_orig_|icon_bld_)?(\d+)$/.exec(lower);
  if (numMatch && numMatch[1]) {
    const id = Number.parseInt(numMatch[1], 10);
    if (BUILDING_ID_SET.has(id)) {
      return buildResolution('buildings', `building${id}`, false);
    }
  }

  return buildResolution('buildings', `building${DEFAULT_BUILDING_ID}`, true);
}

/**
 * 获取建筑图标 URL（始终返回有效 D9 风格化 WebP 路径）。
 */
export function getBuildingIconUrl(
  buildingId: BuildingType | string | number | null | undefined,
): string {
  return resolveBuildingIcon(buildingId).url;
}

/**
 * 解析道具图标（273 个真实图标 + 14 个核心 seed 道具映射 + 语义确定性降级）。
 * 支持 `'item_weapon_qinglong'`、`'icon_item_weapon_qinglong'`、`'item519'`、`'equip_main_1'` 或数字 ID。
 * @planned P7.5 保留供需要 isFallback 元数据的道具图鉴视图消费，常规 UI 已接入 getItemIconUrl。
 */
export function resolveItemIcon(itemId: string | number | null | undefined): P7AssetResolution {
  if (typeof itemId === 'number') {
    if (Number.isInteger(itemId) && ITEM_ID_SET.has(itemId)) {
      return buildResolution('items', `item${itemId}`, false);
    }
    return buildResolution('items', `item${DEFAULT_ITEM_ID}`, true);
  }

  const raw = typeof itemId === 'string' ? itemId.trim() : '';
  if (!raw) return buildResolution('items', `item${DEFAULT_ITEM_ID}`, true);

  const lower = raw.toLowerCase().replace(/\.webp$/i, '');
  const exact = ITEM_EXACT_MAP[lower];
  if (exact !== undefined) {
    const assetKey = typeof exact === 'number' ? `item${exact}` : exact;
    return buildResolution('items', assetKey, false);
  }

  if (AUTHENTIC_NAMED_ITEM_SET.has(lower)) {
    return buildResolution('items', lower, false);
  }

  const numMatch = /^(?:icon_)?(?:(?:item|acc)_?)?(\d+)$/.exec(lower);
  if (numMatch && numMatch[1]) {
    const id = Number.parseInt(numMatch[1], 10);
    if (ITEM_ID_SET.has(id)) {
      return buildResolution('items', `item${id}`, false);
    }
  }

  // 原版提取装备 ID（equip_main_<n> / equip_acc_<n>）按原表精确 icon 序列查表
  const equipMainMatch = /^equip_main_(\d+)$/.exec(lower);
  if (equipMainMatch && equipMainMatch[1]) {
    const eid = Number.parseInt(equipMainMatch[1], 10);
    const idx = (Math.max(1, eid) - 1) % EQUIP_MAIN_EXACT_ICONS.length;
    const candidate = EQUIP_MAIN_EXACT_ICONS[idx] ?? 519;
    if (ITEM_ID_SET.has(candidate)) {
      return buildResolution('items', `item${candidate}`, true);
    }
  }
  const equipAccMatch = /^equip_acc_(\d+)$/.exec(lower);
  if (equipAccMatch && equipAccMatch[1]) {
    const aid = Number.parseInt(equipAccMatch[1], 10);
    const idx = (Math.max(1, aid) - 1) % EQUIP_ACC_EXACT_ICONS.length;
    const picked = EQUIP_ACC_EXACT_ICONS[idx];
    if (picked !== null && picked !== undefined) {
      return buildResolution('items', `item${picked}`, true);
    }
    return buildResolution('items', 'item3001', true);
  }

  if (lower.includes('weapon') || lower.includes('sword') || lower.includes('blade')) {
    return buildResolution('items', 'item523', true);
  }
  if (lower.includes('armor') || lower.includes('robe')) {
    return buildResolution('items', 'item524', true);
  }
  if (lower.includes('mount') || lower.includes('horse')) {
    return buildResolution('items', 'item90035', true);
  }
  if (lower.includes('accessory') || lower.includes('ring') || lower.includes('jade')) {
    return buildResolution('items', 'item90026', true);
  }
  if (lower.includes('gem') || lower.includes('stone') || lower.includes('mat')) {
    return buildResolution('items', 'item2102', true);
  }
  if (lower.includes('treasure') || lower.includes('chest') || lower.includes('box')) {
    return buildResolution('items', 'item90029', true);
  }
  if (lower.includes('stamina') || lower.includes('food') || lower.includes('potion')) {
    return buildResolution('items', 'item90068', true);
  }

  const hashed = P7_ITEM_IDS[fnv1aHash(lower) % P7_ITEM_IDS.length] ?? DEFAULT_ITEM_ID;
  return buildResolution('items', `item${hashed}`, true);
}

/**
 * 获取道具图标 URL（始终返回有效 D9 风格化 WebP 路径）。
 */
export function getItemIconUrl(itemId: string | number | null | undefined): string {
  return resolveItemIcon(itemId).url;
}

/**
 * 原版神器图标解析：artifact_forge_info.icon 与道具贴图包编号严格满足 item = icon / 2。
 * 例：龙胆银枪 icon=180072 -> item90036（长枪），焦尾七弦琴 180024 -> item90012。
 */
export function resolveArtifactIcon(
  artifactIcon: string | number | null | undefined,
): P7AssetResolution {
  const numeric =
    typeof artifactIcon === 'number'
      ? artifactIcon
      : Number.parseInt(String(artifactIcon ?? '').trim(), 10);
  if (Number.isInteger(numeric) && numeric > 0 && numeric % 2 === 0) {
    return buildResolution('items', `item${numeric / 2}`, false);
  }
  return resolveItemIcon(artifactIcon);
}

export function getArtifactIconUrl(artifactIcon: string | number | null | undefined): string {
  return resolveArtifactIcon(artifactIcon).url;
}

/**
 * 获取原版经典怀旧 BGM URL（支持 'campaign' | 'capital'，未知键降级至 'campaign'）。
 */
export function getClassicBgmUrl(track: ClassicBgmKey | (string & {}) | null | undefined): string {
  const key = typeof track === 'string' && track.trim().toLowerCase() === 'capital' ? 'capital' : 'campaign';
  return resolveAssetUrl(P7_CLASSIC_BGM_TRACKS[key]);
}
