/**
 * Phase 9.5 WP3 — 灵兽专精（spirit_spec_*）战斗属性口径。
 *
 * 数据源：data/tables/seed/spirits-parity.json（spirit_spec_types / spirit_specs / spirit_spec_exps）。
 * 原版 8 大特技对全军生效，按 `spirit_spec_types.spec` 落入与 WP10 词条完全相同的属性字段：
 *   - spec_hp                     → HP 固定值（体质）
 *   - spec_attack / spec_spell    → ATK 固定值（力量 / 智慧）
 *   - spec_defence                → DEF 固定值（灵巧）
 *   - spec_crit                   → critRateBonus（敏捷，param ÷ 100）
 *   - spec_crit_reduce            → dmgReduction（幸运，param ÷ 100，受 MAX_DAMAGE_REDUCTION 上限）
 *   - spec_heroic                 → critDamageBonus（魅力，param ÷ 100）
 *   - spec_resilience（精神）      → 本引擎无对应字段，显式忽略
 *
 * 与法宝词条 / 护符神铸特技共用 `resolveWp10PropertyAttributeBonuses`，保证同一口径。
 */
import {
  resolveWp10PropertyAttributeBonuses,
  type Wp10PropertyAttributeBonuses,
} from './wp10-equipment-tech.js';

export interface SpiritSpecBonusSource {
  /** spirit_spec_types.spec（如 spec_hp / spec_attack / spec_crit） */
  spec: string;
  /** 当前特技等级在 spirit_specs 中对应的 param 值 */
  param: number;
  /** 灵兽等级与前置特技双条件是否满足（与 /spirits/state 的 unlocked 谓词一致） */
  unlocked: boolean;
}

/**
 * 灵兽专精 → 全队战斗属性加成（纯函数、确定性）。
 * 未解锁或 param ≤ 0 的特技不参与；同名属性累加后统一换算。
 */
export function resolveSpiritSpecAttributeBonuses(
  specs: readonly SpiritSpecBonusSource[],
): Wp10PropertyAttributeBonuses {
  const totals: Record<string, number> = {};
  for (const item of specs) {
    if (!item.unlocked) continue;
    if (!Number.isFinite(item.param) || item.param <= 0) continue;
    totals[item.spec] = (totals[item.spec] ?? 0) + item.param;
  }
  return resolveWp10PropertyAttributeBonuses(totals);
}

/**
 * 灵兽技能购买价格（原版口径：售价即 spirit_skill.price 原价，扣减 spirit.skill_money，无任何倍率）。
 * ref: js-origin source/Assembly-CSharp/SpiritBuySkillUI.cs:233-241（skill_money >= next.price 才可购买）
 * ref: js-origin source/Assembly-CSharp/SpiritBuySkillUI.cs:292-307（列表展示 MineSkills[num].price）
 * ref: js-origin source/Assembly-CSharp/SpiritBuySkillUI.cs:424-444（SCSpiritBuySkill.cost 直接扣减 spirit.skill_money）
 * ref: js-origin source/Assembly-CSharp-firstpass/SpiritExchangeUI.cs:108-140（spirit_exchange.price=30 仅用于龙珠兑换 spirit_food，与技能购买无关）
 *
 * 当前 js-next 尚未建模 spirit.skill_money 钱包，按 1:1 原价以铜钱暂收（见 TECHNICAL-DEBT TD-SRV-055）；
 * parity 形参保留以对齐任务单签名，不参与计价，禁止再乘 spirit_exchanges.price 或前端旧 60 倍率。
 */
export function calcSpiritSkillBuyCost(
  skill: { readonly price?: number | null },
  _parity?: unknown,
): number {
  const price = skill.price;
  if (price == null) throw new RangeError('Spirit skill price is missing');
  if (!Number.isInteger(price) || price < 0) {
    throw new RangeError(`Invalid spirit skill price ${price}`);
  }
  return price;
}
