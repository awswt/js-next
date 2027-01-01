import { describe, expect, it } from 'vitest';
import { calcSpiritSkillBuyCost } from '../index.js';

describe('calcSpiritSkillBuyCost — 原版灵兽技能购买价格（TD-SRV-055）', () => {
  it('按 spirit_skill.price 原价计费，不乘 spirit_exchanges.price（30/60 倍率均为误用）', () => {
    // ref: js-origin source/Assembly-CSharp/SpiritBuySkillUI.cs:233-241（skill_money >= next.price 才可买）
    // ref: js-origin source/Assembly-CSharp/SpiritBuySkillUI.cs:424-444（SCSpiritBuySkill.cost 直接扣 spirit.skill_money，无倍率）
    // ref: js-origin source/Assembly-CSharp-firstpass/SpiritExchangeUI.cs:108-140（spirit_exchange.price=30 仅用于龙珠兑换 spirit_food）
    // ref: js-origin extracted/tables/device/spirit_skills.json id=4 price=20 buyable=true comprehend_level=1
    const parity = { spiritExchanges: [{ id: 1, price: 30 }] };
    expect(calcSpiritSkillBuyCost({ price: 20 }, parity)).toBe(20);
    // ref: js-origin extracted/tables/device/spirit_skills.json id=7 price=50
    expect(calcSpiritSkillBuyCost({ price: 50 }, parity)).toBe(50);
    // ref: js-origin extracted/tables/device/spirit_skills.json id=15 price=3000
    expect(calcSpiritSkillBuyCost({ price: 3000 }, parity)).toBe(3000);
  });

  it('缺少价格或非法价格抛 RangeError', () => {
    // ref: 任务单 M0-02 确定性公式约束（不可购买技能不得被静默按 0 价放行）
    expect(() => calcSpiritSkillBuyCost({ price: null })).toThrow(RangeError);
    expect(() => calcSpiritSkillBuyCost({ price: -1 })).toThrow(RangeError);
  });
});
