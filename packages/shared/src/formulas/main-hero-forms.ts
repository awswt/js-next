/**
 * Phase 9 WP7: 主角流派、四大英雄形态与唯一主动战技（单一数据源）。
 *
 * 规则严格对齐原版《将神》反查结果（docs/P9-UI-UX-REMEDIATION-PLAN.md §7）：
 * - 主角同时只带 1 个普攻 + 1 个唯一主动战技；
 * - 切换（CSCustomMainChar_0x152）免费、无冷却、不扣任何货币/材料；
 * - 6 个初始流派（1101/1201/1301/1401/1601/1701）来自原版创角池，各含 3 个初始可选战技；它们不是等级奖励，
 *   18 个初始战技的 limited_army 均为 0（跨形态通用），新号默认只有 1001 + 2189，其他流派由创角或 GM 调试赋权；
 * - 4 个英雄形态（1001/1002/1003/1004）绑定星域（2002/2004/2006/2008）；
 *   1001 初始解锁，1002/1003/1004 由星灵科技 Lv.70/84/98 解锁。
 */
import type { BattleSkill } from '../battle/types.js';
import type { HeroClass } from '../types/enums.js';
import type { MainHeroActiveSkillCombat, MainHeroStarTechRow } from '../schemas/main-hero-star-progression.schema.js';
import {
  collectStarTechGrantedSkillIds,
  mergeMainHeroSkillCombat,
  normalizeMainHeroStarTechLevel,
} from './main-hero-star-progression.js';

export const DEFAULT_MAIN_HERO_FORM_ID = '1001';
export const DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID = '2189';

export type MainHeroFormUnlock =
  | { readonly kind: 'initial' }
  | { readonly kind: 'star-tech'; readonly level: number; readonly requirePractice: number };

export interface MainHeroFormDef {
  readonly id: string;
  readonly name: string;
  readonly category: 'hero-form' | 'starter';
  readonly heroClass: HeroClass;
  readonly summary: string;
  readonly normalSkillId: string;
  readonly defaultGiftSkillId: string;
  /** limited_army 归一化星域：1001->2002, 1002->2004, 1003->2006, 1004->2008；初始流派为 0 */
  readonly starDomainId: number;
  readonly passiveTraitIds: readonly string[];
  readonly unlock: MainHeroFormUnlock;
}

export interface MainHeroSkillDef {
  readonly id: string;
  readonly name: string;
  readonly kind: 'normal' | 'active';
  /** 0 表示跨形态通用；2002/2004/2006/2008 分别限定乱世/不败/神翎/灵法星域 */
  readonly limitedArmyDomain: number;
  readonly description: string;
  readonly battleSkill: BattleSkill;
}

export interface MainHeroStarterDef {
  readonly templateId: string;
  readonly name: string;
  readonly heroClass: HeroClass;
  readonly normalSkillId: string;
  readonly initialOwnedSkillIds: readonly [string, string, string];
}

/** 原版 create_armys 六流派：每行是创角时可获得的流派及其 3 个初始可选战技。 */
export const MAIN_HERO_STARTER_DEFS: readonly MainHeroStarterDef[] = Object.freeze([
  Object.freeze({
    templateId: '1101',
    name: '不败铁卫',
    heroClass: 'GUARDIAN',
    normalSkillId: '1001',
    initialOwnedSkillIds: Object.freeze(['2027', '2006', '2025'] as const),
  }),
  Object.freeze({
    templateId: '1201',
    name: '疾风轻骑',
    heroClass: 'WARRIOR',
    normalSkillId: '1001',
    initialOwnedSkillIds: Object.freeze(['2005', '2004', '2008'] as const),
  }),
  Object.freeze({
    templateId: '1301',
    name: '银枪卫',
    heroClass: 'WARRIOR',
    normalSkillId: '1001',
    initialOwnedSkillIds: Object.freeze(['2001', '2010', '2106'] as const),
  }),
  Object.freeze({
    templateId: '1401',
    name: '狙击手',
    heroClass: 'ARCHER',
    normalSkillId: '1007',
    initialOwnedSkillIds: Object.freeze(['2012', '2014', '2055'] as const),
  }),
  Object.freeze({
    templateId: '1601',
    name: '灵火魔',
    heroClass: 'STRATEGIST',
    normalSkillId: '1016',
    initialOwnedSkillIds: Object.freeze(['2131', '2033', '2041'] as const),
  }),
  Object.freeze({
    templateId: '1701',
    name: '五行法师',
    heroClass: 'STRATEGIST',
    normalSkillId: '1020',
    initialOwnedSkillIds: Object.freeze(['2039', '2018', '2054'] as const),
  }),
]);

/** 主角形态全集：4 英雄形态（1001 初始，1002–1004 星灵科技解锁）+ 6 初始流派。 */
export const MAIN_HERO_FORM_DEFS: readonly MainHeroFormDef[] = Object.freeze([
  Object.freeze({
    id: '1001',
    name: '乱世英雄',
    category: 'hero-form',
    heroClass: 'WARRIOR',
    summary: '均衡先锋，横扫敌阵前排',
    normalSkillId: '1115',
    defaultGiftSkillId: '2189',
    starDomainId: 2002,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1002',
    name: '不败英雄',
    category: 'hero-form',
    heroClass: 'GUARDIAN',
    summary: '铁壁守御，护盾反制',
    normalSkillId: '1116',
    defaultGiftSkillId: '2190',
    starDomainId: 2004,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'star-tech', level: 70, requirePractice: 310 }),
  }),
  Object.freeze({
    id: '1003',
    name: '神翎英雄',
    category: 'hero-form',
    heroClass: 'ARCHER',
    summary: '远程狙杀，穿透后排',
    normalSkillId: '1088',
    defaultGiftSkillId: '2192',
    starDomainId: 2006,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'star-tech', level: 84, requirePractice: 320 }),
  }),
  Object.freeze({
    id: '1004',
    name: '灵法英雄',
    category: 'hero-form',
    heroClass: 'STRATEGIST',
    summary: '法术爆发，摄魂夺魄',
    normalSkillId: '1073',
    defaultGiftSkillId: '2193',
    starDomainId: 2008,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'star-tech', level: 98, requirePractice: 330 }),
  }),
  // 六大流派（原版创角池；不是主公等级奖励，初始战技均为跨形态通用）
  Object.freeze({
    id: '1101',
    name: '不败铁卫',
    category: 'starter',
    heroClass: 'GUARDIAN',
    summary: '护甲格挡与前排牵制',
    normalSkillId: '1001',
    defaultGiftSkillId: '2027',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1201',
    name: '疾风轻骑',
    category: 'starter',
    heroClass: 'WARRIOR',
    summary: '直线突击与高速破阵',
    normalSkillId: '1001',
    defaultGiftSkillId: '2005',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1301',
    name: '银枪卫',
    category: 'starter',
    heroClass: 'WARRIOR',
    summary: '单体高爆与连击输出',
    normalSkillId: '1001',
    defaultGiftSkillId: '2001',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1401',
    name: '狙击手',
    category: 'starter',
    heroClass: 'ARCHER',
    summary: '远程点杀与箭雨覆盖',
    normalSkillId: '1007',
    defaultGiftSkillId: '2012',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1601',
    name: '灵火魔',
    category: 'starter',
    heroClass: 'STRATEGIST',
    summary: '法术单体与群体湮灭',
    normalSkillId: '1016',
    defaultGiftSkillId: '2131',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
  Object.freeze({
    id: '1701',
    name: '五行法师',
    category: 'starter',
    heroClass: 'STRATEGIST',
    summary: '五雷群攻与元素轰炸',
    normalSkillId: '1020',
    defaultGiftSkillId: '2039',
    starDomainId: 0,
    passiveTraitIds: Object.freeze([]),
    unlock: Object.freeze({ kind: 'initial' }),
  }),
]);

function makeSkill(
  id: string,
  name: string,
  kind: 'normal' | 'active',
  limitedArmyDomain: number,
  description: string,
  battle: Omit<BattleSkill, 'id' | 'name' | 'type' | 'description'>,
): MainHeroSkillDef {
  return Object.freeze({
    id,
    name,
    kind,
    limitedArmyDomain,
    description,
    battleSkill: Object.freeze({
      id: `mh_skill_${id}`,
      name,
      type: kind === 'normal' ? 'NORMAL' : 'ULTIMATE',
      description,
      ...battle,
    }),
  });
}

/**
 * 42 个主角战技直接由原版抽取表 data/tables/extracted/skills.json 生成；
 * 原表 effects 为空，因此不虚构护盾/回血/增益效果；数值、范围与伤害类型以原表为权威。
 */
export const MAIN_HERO_SKILL_DEFS: readonly MainHeroSkillDef[] = Object.freeze([
  makeSkill('1001', "普通攻击", 'normal', 0, "物理攻击，对单一目标造成100%物理攻击伤害。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1007', "射击", 'normal', 0, "远程物理攻击，造成100%物理攻击伤害。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1016', "法术近战", 'normal', 0, "近战法术攻击，造成法术攻击伤害。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1020', "雷击", 'normal', 0, "法术攻击，有概率使目标陷入混乱状态。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1115', "乱世普攻", 'normal', 0, "乱世普攻", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1116', "不败普攻", 'normal', 0, "不败普攻", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1088', "主角弓", 'normal', 0, "远程物理攻击", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('1073', "三球攻击", 'normal', 0, "远程法术攻击", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 0,
    rageGainOnHit: 50,
  }),
  makeSkill('2189', "横扫千军", 'active', 2002, "【物攻】对横向一排所有单位造成大量物理伤害。伤害效果受攻击和法力加成。", {
    range: "RANK",
    damageType: "PHYSICAL",
    multiplier: 1.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2190', "神盾护体", 'active', 2004, "【物攻】物理攻击，并且使自身获得物理护盾效果，大幅吸收物理伤害。伤害效果受攻击和法力加成。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2192', "光神箭", 'active', 2006, "【物攻】远程物理攻击，对目标造成大量伤害，高命中，高暴率。伤害效果受攻击和法力加成。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 2,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2193', "夺魂闪", 'active', 2008, "【法攻】攻击敌人怒气最高单位，造成大量法术伤害，附带封技状态1回合，使其无法使用战技。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2027', "金刚守护", 'active', 0, "【物攻】物理攻击后使自身获得物理护盾效果，大幅吸收物理伤害。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 2,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2006', "横刀断江", 'active', 0, "【物攻】对横向一排所有单位造成大量物理伤害。", {
    range: "RANK",
    damageType: "PHYSICAL",
    multiplier: 2.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2025', "金刚结界", 'active', 0, "【辅助】在全体友军上筑起物理护盾效果，大幅吸收物理伤害，并增加1点怒气。", {
    range: "BUFF_ALLY",
    damageType: "NONE",
    multiplier: 0,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2005', "长驱直入", 'active', 0, "【物攻】对纵向一直线上所有单位造成大量物理伤害。", {
    range: "LANE",
    damageType: "PHYSICAL",
    multiplier: 2.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2004', "乾坤一掷", 'active', 0, "【物攻】对目标造成极大物理伤害，但命中率下降。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2008', "破阵强袭", 'active', 0, "【物攻】对十字范围内单位造成物理伤害，附带碎甲状态3回合，使其物理免伤降低75%。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2001', "力拔千钧", 'active', 0, "【物攻】物理攻击，附加大量物理伤害。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2010', "乱舞连击", 'active', 0, "【物攻】物理攻击，有几率连续攻击3次。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1.7,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2106', "百战不殆", 'active', 0, "【物攻】攻击造成一定物理伤害，并回复自身兵力。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 2,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2012', "瞄准射击", 'active', 0, "【物攻】远程物理攻击，对目标造成大量伤害，高命中，高暴率。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 3.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2014', "狂乱射击", 'active', 0, "【物攻】远程物理攻击，对3个目标造成物理伤害，命中率较低。", {
    range: "ALL",
    damageType: "PHYSICAL",
    multiplier: 1.7,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2055', "万箭齐发", 'active', 0, "【物攻】释放雨点般箭矢攻击3x3范围内敌人，造成大量物理伤害。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 2.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2131', "黑炎弹", 'active', 0, "【法攻】对十字范围单位造成大量法术伤害。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2033', "灰飞烟灭", 'active', 0, "【法攻】对十字范围内敌人造成法术伤害，附带碎甲状态3回合，使其物理免伤降低75%。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2041', "法术湮灭", 'active', 0, "【特殊】对敌方所有单位造成固定伤害，并解除其附带的有益状态。伤害效果受法力加成。", {
    range: "ALL",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2039', "五雷轰顶", 'active', 0, "【法攻】对目标造成大量法术伤害，附带混乱状态1回合。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2018', "暴烈疾风", 'active', 0, "【法攻】对目标及其周围敌人造成大量法术伤害。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1.25,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2054', "毁天灭地", 'active', 0, "【法攻】召唤1颗陨石，随机攻击敌军，造成范围伤害。", {
    range: "ALL",
    damageType: "MAGICAL",
    multiplier: 4,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2188', "直捣黄龙", 'active', 2002, "【物攻】对纵向一直线上所有单位造成大量物理伤害。伤害效果受攻击和法力加成。", {
    range: "LANE",
    damageType: "PHYSICAL",
    multiplier: 1.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2147', "破阵一击", 'active', 2002, "【物攻】对目标造成大量物理伤害，附带碎甲状态3回合，降低其物理免伤75%。伤害效果受攻击和法力加成。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2148', "封魂斩", 'active', 2002, "【物攻】物理攻击附带封技状态2回合，使其无法使用战技。2点怒气即可发动。伤害效果受攻击和法力加成。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2194', "震天猛击", 'active', 2004, "【物攻】攻击敌人造成大量物理伤害，使目标陷入混乱状态2回合。伤害效果受攻击和法力加成。", {
    range: "SINGLE_FRONT",
    damageType: "PHYSICAL",
    multiplier: 1.5,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2197', "不败剑阵", 'active', 2004, "【治疗】使自身3x3范围内友军回复，并使其先制几率激增，持续3回合。治疗效果受法力加成。", {
    range: "HEAL_ALLY",
    damageType: "HEAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2175', "铁壁守护", 'active', 2004, "【辅助】为横向范围内友军施加物理护盾，持续1回合。仅消耗1点怒气。", {
    range: "BUFF_ALLY",
    damageType: "NONE",
    multiplier: 0,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2195', "飞羽箭", 'active', 2006, "【物攻】远程物理攻击敌后方目标，造成大量伤害，高命中，高暴率。伤害效果受攻击和法力加成。", {
    range: "SINGLE_BACK",
    damageType: "PHYSICAL",
    multiplier: 2,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2198', "追魂箭", 'active', 2006, "【物攻】攻击敌方最虚弱单位，造成大量远程物理伤害，高命中，高暴率。伤害效果受攻击和法力加成。", {
    range: "SINGLE_BACK",
    damageType: "PHYSICAL",
    multiplier: 2,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2176', "流星箭雨", 'active', 2006, "【物攻】向随机敌人发射3箭，小概率使其陷入混乱状态，持续1回合。伤害效果受攻击和法力加成。", {
    range: "ALL",
    damageType: "PHYSICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2196', "赤炎爆", 'active', 2008, "【法攻】对十字范围内所有单位造成大量法术伤害。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2199', "冰凝咒", 'active', 2008, "【法攻】对横排范围内所有单位造成大量法术伤害。", {
    range: "RANK",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
  makeSkill('2200', "三神合一", 'active', 2008, "【法攻】法术攻击，对目标及其周围敌人造成大量法术伤害。", {
    range: "SINGLE_FRONT",
    damageType: "MAGICAL",
    multiplier: 1,
    rageCost: 100,
    rageGainOnHit: 0,
  }),
]);

export const MAIN_HERO_FORM_BY_ID: ReadonlyMap<string, MainHeroFormDef> = new Map(
  MAIN_HERO_FORM_DEFS.map((def) => [def.id, def]),
);

export const MAIN_HERO_SKILL_BY_ID: ReadonlyMap<string, MainHeroSkillDef> = new Map(
  MAIN_HERO_SKILL_DEFS.map((def) => [def.id, def]),
);

/** 新号/旧存档默认拥有形态：1001 乱世英雄；其他形态由创角、GM 调试或星灵科技发放。 */
export const P0_INITIAL_OWNED_FORM_IDS: readonly string[] = Object.freeze([DEFAULT_MAIN_HERO_FORM_ID]);

/** 新号/旧存档默认拥有主动战技：2189 横扫千军；其余由创角、GM 调试或后续权威系统发放。 */
export const P0_INITIAL_OWNED_SKILL_IDS: readonly string[] = Object.freeze([DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID]);

/**
 * P0 只自动发放原版初始默认 1001 + 2189。
 * 六初始流派来自创角池，必须由创角流程或 GM 调试显式赋权；星灵科技进阶与 12 个星域战技
 * 在权威 star_techs / require_practice 数据与校验接入前不得按伪造节点或总等级自动发放。
 */
export type MainHeroUnlockSource = 'initial' | 'star-tech';

/**
 * 养成解锁判定（Wave R5：星灵科技扣费参悟 + 持久化节点）：
 * - 传入已点亮星灵节点 id（starTechLevel）与 star_techs 行时，按配置解锁 1002/1003/1004
 *   （已点亮节点 id 达到 unlock.level = 70/84/98，即对应 army_type 节点）；
 * - 形态解锁时同时发放该形态的 defaultGiftSkillId，及已点亮节点的 `skill` 奖励
 *   （仅限已在战斗白名单内的主动技）；
 * - 不传上下文时保持旧语义（仅初始形态 1001 + 初始主动技 2189）。
 */
export function evaluateMainHeroProgressionUnlocks(ctx?: {
  starTechLevel: number;
  starTechRows: readonly MainHeroStarTechRow[];
}): {
  unlockedForms: Array<{ formId: string; source: MainHeroUnlockSource }>;
  unlockedSkills: Array<{ skillId: string; source: MainHeroUnlockSource }>;
} {
  const unlockedForms: Array<{ formId: string; source: MainHeroUnlockSource }> = [
    { formId: DEFAULT_MAIN_HERO_FORM_ID, source: 'initial' },
  ];
  const unlockedSkills: Array<{ skillId: string; source: MainHeroUnlockSource }> = [
    { skillId: DEFAULT_MAIN_HERO_ACTIVE_SKILL_ID, source: 'initial' },
  ];
  if (!ctx) return { unlockedForms, unlockedSkills };

  const seenSkills = new Set(unlockedSkills.map((item) => item.skillId));
  const pushSkill = (skillId: string, source: MainHeroUnlockSource): void => {
    if (seenSkills.has(skillId)) return;
    seenSkills.add(skillId);
    unlockedSkills.push({ skillId, source });
  };
  const starTechLevel = normalizeMainHeroStarTechLevel(ctx.starTechRows, ctx.starTechLevel);

  for (const form of MAIN_HERO_FORM_DEFS) {
    if (form.unlock.kind !== 'star-tech') continue;
    if (starTechLevel < form.unlock.level) continue;
    unlockedForms.push({ formId: form.id, source: 'star-tech' });
    if (isMainHeroSkillBattleReady(form.defaultGiftSkillId)) {
      pushSkill(form.defaultGiftSkillId, 'star-tech');
    }
  }

  const unlockedFormIds = unlockedForms.map((item) => item.formId);
  for (const skillId of collectStarTechGrantedSkillIds(ctx.starTechRows, starTechLevel)) {
    const def = MAIN_HERO_SKILL_BY_ID.get(skillId);
    if (!def || def.kind !== 'active' || !isMainHeroSkillBattleReady(skillId)) continue;
    if (!unlockedFormIds.some((formId) => isMainHeroSkillDomainCompatible(skillId, formId))) continue;
    pushSkill(skillId, 'star-tech');
  }

  return { unlockedForms, unlockedSkills };
}

/**
 * 已逐项核对原版技能表、且当前战斗引擎可以完整结算的 P0 主动战技白名单。
 *
 * 仅 2005 长驱直入（LANE/物理/2.5 倍）与 2006 横刀断江（RANK/物理/2.5 倍）没有
 * 额外命中、暴击、固定伤害、混合法力缩放、附加状态或子技能。其余主动战技（包括
 * 新号默认拥有的 2189 横扫千军，其原表 spell_modify=0.1）在补齐原版结算前只能
 * 作为已拥有数据保留，不得发放为可用、装备、自动替换或注入战斗。
 */
export const MAIN_HERO_BATTLE_READY_SKILL_IDS: ReadonlySet<string> = new Set([
  '2005', '2006',
  // R3-C：四形态默认绝技 + 星灵节点发放绝技（效果来自 main-hero-progression.json）
  '2189', '2190', '2192', '2193',
  '2188', '2147', '2148', '2194', '2197', '2175',
  '2195', '2198', '2176', '2196', '2199', '2200',
]);

/** 主动战技是否已进入可信白名单；普通攻击不走此判定。 */
export function isMainHeroSkillBattleReady(skillId: string): boolean {
  const skill = MAIN_HERO_SKILL_BY_ID.get(skillId);
  return Boolean(skill && skill.kind === 'active' && MAIN_HERO_BATTLE_READY_SKILL_IDS.has(skill.id));
}

/**
 * P0 可注入战斗的普攻白名单。
 * 1020 雷击的原表 buff_id=4 / buffer_hitrate≈0.3 / buffer_duration=4 要求混乱状态，
 * 当前战斗引擎没有该控制结算，因此 1701 在普攻补齐前不可装备出战。
 */
export const MAIN_HERO_BATTLE_READY_NORMAL_SKILL_IDS: ReadonlySet<string> = new Set([
  '1001', '1007', '1016', '1088', '1073', '1115', '1116',
]);

/** 形态的普攻及其战斗语义是否均已接入；未接入的形态仅可保有数据，不可装备。 */
export function isMainHeroFormBattleReady(formId: string): boolean {
  const form = MAIN_HERO_FORM_BY_ID.get(formId);
  return Boolean(form && MAIN_HERO_BATTLE_READY_NORMAL_SKILL_IDS.has(form.normalSkillId));
}

/** 原版归属兼容：limited_army == 0（通用）或等于归一化星域。此函数不表示已可装备。 */
export function isMainHeroSkillDomainCompatible(skillId: string, formId: string): boolean {
  const form = MAIN_HERO_FORM_BY_ID.get(formId);
  const skill = MAIN_HERO_SKILL_BY_ID.get(skillId);
  if (!form || !skill || skill.kind !== 'active') return false;
  return skill.limitedArmyDomain === 0 || skill.limitedArmyDomain === form.starDomainId;
}

/** 可装备判定：原版归属兼容，且战斗规则已在正向白名单内。 */
export function isMainHeroSkillCompatible(skillId: string, formId: string): boolean {
  return isMainHeroSkillBattleReady(skillId) && isMainHeroSkillDomainCompatible(skillId, formId);
}

export function getMainHeroCompatibleSkills(
  formId: string,
  ownedSkillIds: ReadonlySet<string>,
): MainHeroSkillDef[] {
  if (!isMainHeroFormBattleReady(formId)) return [];
  return MAIN_HERO_SKILL_DEFS.filter(
    (skill) => skill.kind === 'active' && ownedSkillIds.has(skill.id) && isMainHeroSkillCompatible(skill.id, formId),
  );
}

/** 根据数据库中的 formId / activeSkillId 生成战斗引擎用的普攻与唯一主动战技。 */
export function resolveMainHeroBattleSkills(
  formId: string | null | undefined,
  activeSkillId: string | null | undefined,
  combatConfig?: Readonly<Record<string, MainHeroActiveSkillCombat>>,
): { normalSkill?: BattleSkill; ultimateSkill?: BattleSkill } {
  const form = MAIN_HERO_FORM_BY_ID.get(formId ?? '') ?? MAIN_HERO_FORM_BY_ID.get(DEFAULT_MAIN_HERO_FORM_ID)!;
  if (!isMainHeroFormBattleReady(form.id)) return {};
  const normalDef = MAIN_HERO_SKILL_BY_ID.get(form.normalSkillId);
  if (!normalDef) return {};

  let activeDef = activeSkillId ? MAIN_HERO_SKILL_BY_ID.get(activeSkillId) : undefined;
  if (!activeDef || activeDef.kind !== 'active' || !isMainHeroSkillCompatible(activeDef.id, form.id)) {
    const gift = MAIN_HERO_SKILL_BY_ID.get(form.defaultGiftSkillId);
    activeDef = gift && isMainHeroSkillCompatible(gift.id, form.id) ? gift : undefined;
  }

  const ultimateBase = activeDef
    ? combatConfig
      ? mergeMainHeroSkillCombat(activeDef.battleSkill, combatConfig[activeDef.id])
      : { ...activeDef.battleSkill }
    : undefined;
  return {
    normalSkill: { ...normalDef.battleSkill },
    ...(ultimateBase ? { ultimateSkill: ultimateBase } : {}),
  };
}
