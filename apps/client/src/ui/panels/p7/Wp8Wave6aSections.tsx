import { useEffect, useState } from 'react';
import type { Wp8ProgressionState, Wp8ShengjieCardView } from '@js/shared';
import { QuantityStepper, SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const CARD =
  'rounded-xl border border-gold-300/20 bg-ink-950/58 p-3 shadow-[0_12px_30px_rgba(0,0,0,0.18)]';
const MINI_BTN =
  `inline-flex min-h-[44px] items-center justify-center rounded-full border border-gold-300/30 bg-ink-900/60 px-3 text-[12px] font-semibold text-gold-100 transition-colors hover:border-gold-200/70 hover:bg-ink-800/80 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`;
const NUMBER_INPUT =
  `min-h-[44px] w-full rounded-xl border border-gold-300/25 bg-ink-950/70 px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-400 focus:border-gold-200/70`;

/** general_shengjie_sets.disassemble_num：各 card_rank 分解单张可得将印。 */
export const SHENGJIE_DISASSEMBLE_SEAL: Readonly<Record<number, number>> = {
  1: 80,
  2: 40,
  3: 20,
  4: 100,
};

/** general_shengjie_sets.buy_num：各 card_rank 购买单张所需将印。 */
export const SHENGJIE_BUY_SEAL: Readonly<Record<number, number>> = {
  1: 400,
  2: 200,
  3: 100,
  4: 3000,
};

type GeneralStarSlice = Wp8ProgressionState['generalStar'];
type ShengjieSlice = Wp8ProgressionState['shengjie'];

export interface OrangeSoulTierItem {
  tierId: number;
  orangeCost: number;
  skillPoint: number;
  chance: number;
}

function OrangeSoulTierCard({
  tier,
  soul,
  busy,
  onExchange,
}: {
  tier: OrangeSoulTierItem;
  soul: number;
  busy: boolean;
  onExchange: (tierId: number, amount: number) => void;
}) {
  const [amountText, setAmountText] = useState('1');
  const amount = Math.max(1, Math.floor(Number(amountText) || 1));
  const totalCost = tier.orangeCost * amount;
  const insufficient = soul < totalCost;
  return (
    <article
      data-testid={`wp8-soul-tier-${tier.tierId}`}
      className="space-y-2 rounded-lg border border-gold-300/15 bg-ink-900/45 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-gold-100">档位 {tier.tierId}</span>
        <span className="rounded-full bg-gold-300/12 px-2 py-0.5 text-[12px] text-gold-200">
          {tier.chance >= 100 ? '必得' : `${tier.chance}% 概率`}
        </span>
      </div>
      <p className="text-[12px] text-mist-200">
        消耗 {tier.orangeCost} 橙魂 / 份，
        {tier.chance >= 100 ? '必得' : `${tier.chance}% 概率得`} {tier.skillPoint} 技能点
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 text-[12px] text-mist-300">
          <span>份数</span>
          <QuantityStepper
            value={amount}
            min={1}
            max={999}
            showSlider={false}
            showMaxButton={false}
            onChange={(next) => setAmountText(String(next))}
            ariaLabel={`档位 ${tier.tierId} 兑换份数`}
            tone="stage"
            testId={`wp8-soul-tier-amount-${tier.tierId}`}
          />
        </div>
        <button
          type="button"
          disabled={busy || soul < tier.orangeCost}
          className={MINI_BTN}
          onClick={() => onExchange(tier.tierId, 1)}
        >
          兑换1次
        </button>
        <button
          type="button"
          disabled={busy || soul < tier.orangeCost * 5}
          className={MINI_BTN}
          onClick={() => onExchange(tier.tierId, 5)}
        >
          兑换5次
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-[12px] ${insufficient ? 'text-cinnabar-400' : 'text-mist-300'}`}>
          {insufficient ? `橙魂不足（还差 ${totalCost - soul}）` : `本次消耗 ${totalCost} 橙魂`}
        </span>
        <SealButton
          variant="secondary"
          data-testid={`wp8-soul-tier-exchange-${tier.tierId}`}
          disabled={busy || insufficient}
          onClick={() => onExchange(tier.tierId, amount)}
        >
          兑换（{totalCost} 橙魂）
        </SealButton>
      </div>
    </article>
  );
}

export function DivineSoulTierSection({
  tiers,
  soul,
  skillPoints,
  busy = false,
  onExchange,
}: {
  tiers?: readonly OrangeSoulTierItem[];
  soul: number;
  skillPoints: number;
  busy?: boolean;
  onExchange: (tierId: number, amount: number) => void;
}) {
  const items = tiers ?? [];
  return (
    <div data-testid="wp8-soul-tiers" className="mt-4 space-y-2 border-t border-gold-300/15 pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="font-display text-[14px] font-semibold text-gold-100">橙魂档位兑换</h5>
        <p className="text-[12px] text-mist-300">
          当前橙魂 <span className="font-semibold text-gold-100">{soul}</span> · 技能点{' '}
          <span className="font-semibold text-gold-100">{skillPoints}</span>
        </p>
      </div>
      {items.length === 0 ? (
        <p className="text-[12px] text-mist-400">暂无可用的橙魂兑换档位。</p>
      ) : (
        <div className="grid gap-2 md:grid-cols-2">
          {items.map((tier) => (
            <OrangeSoulTierCard
              key={tier.tierId}
              tier={tier}
              soul={soul}
              busy={busy}
              onExchange={onExchange}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ShengjieBagProgressSection({
  shengjie,
  selectedBagId,
  onSelectBag,
  lastDraw,
  busy = false,
}: {
  shengjie: ShengjieSlice;
  selectedBagId: number;
  onSelectBag: (bagId: number) => void;
  lastDraw?: { isBaodi: boolean; rank: number } | null;
  busy?: boolean;
}) {
  const bags = shengjie.bags ?? [];
  const baodiTimes = shengjie.baodiTimes ?? 0;
  const threshold = shengjie.baodiThreshold ?? 50;
  const remaining = Math.max(0, threshold - baodiTimes);
  const ratio = threshold > 0 ? Math.min(100, Math.max(0, (baodiTimes / threshold) * 100)) : 0;
  return (
    <section data-testid="wp8-shengjie-bag-section" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-[15px] font-semibold text-gold-100">
            卡包选择与 50 次必得进度
          </h4>
          <p className="text-[12px] text-mist-300">
            当前卡包 #{selectedBagId} · 累计必得计数 {baodiTimes} / {threshold}
          </p>
        </div>
        {bags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="选择圣阶卡包">
            {bags.map((id) => {
              const active = id === selectedBagId;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  data-testid={`wp8-bag-btn-${id}`}
                  onClick={() => onSelectBag(id)}
                  className={`${MINI_BTN} ${
                    active ? 'border-gold-200/80 bg-gold-300/15 text-gold-100' : ''
                  }`}
                >
                  卡包 {id}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between text-[12px] text-mist-200">
          <span>高阶必得进度</span>
          <span data-testid="wp8-baodi-times" className="tabular-nums font-semibold text-gold-100">
            {baodiTimes} / {threshold}
          </span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={threshold}
          aria-valuenow={baodiTimes}
          className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
        >
          <div className="h-full rounded-full bg-gold-300" style={{ width: `${ratio}%` }} />
        </div>
        <p className="text-[12px] text-mist-300">
          再抽 {remaining} 次必出高阶（4 阶红卡）神将卡，保底次数跨日累计不清零。
        </p>
        {lastDraw?.isBaodi ? (
          <p data-testid="wp8-baodi-hit" className="text-[13px] font-semibold text-jade-300">
            触发必得奖励！获得高阶卡（{lastDraw.rank} 阶）
          </p>
        ) : null}
      </div>
    </section>
  );
}

export function ShengjieDisassembleSection({
  cards,
  generalSeal,
  busy = false,
  lastResult,
  onDisassemble,
}: {
  cards: readonly Wp8ShengjieCardView[];
  generalSeal?: number;
  busy?: boolean;
  lastResult?: { sealGained: number; disassembledCount: number } | null;
  onDisassemble: (input: { templateId: string; count: number }) => void;
}) {
  const [templateId, setTemplateId] = useState('');
  const [countText, setCountText] = useState('1');
  const sealBalance = generalSeal ?? 0;
  const count = Math.floor(Number(countText));
  const groups = new Map<string, { templateId: string; cardRank: number; owned: number }>();
  for (const card of cards) {
    const existing = groups.get(card.templateId);
    if (existing) existing.owned += 1;
    else groups.set(card.templateId, { templateId: card.templateId, cardRank: card.cardRank, owned: 1 });
  }
  const groupList = Array.from(groups.values()).slice(0, 12);
  const inputValid = templateId.trim().length > 0 && Number.isInteger(count) && count >= 1;

  return (
    <section data-testid="wp8-shengjie-disassemble" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-[15px] font-semibold text-gold-100">分解圣阶卡为将印</h4>
          <p className="text-[12px] text-mist-300">
            按同名卡分解：同名不足会分解失败；请留意同名卡数量，避免把升阶所需的同名副本分解掉。
          </p>
        </div>
        <span className="rounded-full bg-gold-300/12 px-3 py-1 text-[12px] font-semibold text-gold-100">
          将印余额：<span data-testid="wp8-seal-balance">{sealBalance}</span>
        </span>
      </div>
      <p className="mt-2 text-[12px] text-mist-400">
        单张分解可得将印（general_shengjie_sets.disassemble_num）：1 阶 {SHENGJIE_DISASSEMBLE_SEAL[1]} · 2 阶{' '}
        {SHENGJIE_DISASSEMBLE_SEAL[2]} · 3 阶 {SHENGJIE_DISASSEMBLE_SEAL[3]} · 4 阶 {SHENGJIE_DISASSEMBLE_SEAL[4]}
      </p>
      {lastResult ? (
        <p data-testid="wp8-disassemble-result" className="mt-2 text-[12px] font-semibold text-jade-300">
          本次分解 {lastResult.disassembledCount} 张，获得将印 +{lastResult.sealGained}，当前将印余额 {sealBalance}
        </p>
      ) : null}
      {groupList.length > 0 ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {groupList.map((group) => {
            const perCard = SHENGJIE_DISASSEMBLE_SEAL[group.cardRank] ?? 0;
            return (
              <article
                key={group.templateId}
                className="flex items-center justify-between gap-2 rounded-lg border border-gold-300/15 bg-ink-900/45 px-3 py-2"
              >
                <div className="min-w-0 text-[12px]">
                  <div className="truncate font-semibold text-mist-100">{group.templateId}</div>
                  <div className="text-mist-300">
                    {group.cardRank} 阶 · 持有 {group.owned} 张 · 单张 +{perCard} 将印
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || group.owned < 1}
                  className={MINI_BTN}
                  onClick={() => onDisassemble({ templateId: group.templateId, count: 1 })}
                >
                  分解为将印
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-[12px] text-mist-400">当前暂无可分解的圣阶卡。</p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto] sm:items-end">
        <label className="space-y-1 text-[12px] text-mist-300">
          <span className="block">指定模板 templateId</span>
          <input
            type="text"
            value={templateId}
            placeholder="输入或点击上方同名卡填入"
            onChange={(event) => setTemplateId(event.target.value)}
            className={NUMBER_INPUT}
          />
        </label>
        <div className="space-y-1 text-[12px] text-mist-300">
          <span className="block">分解张数</span>
          <QuantityStepper
            value={Number.isFinite(count) ? count : 1}
            min={1}
            max={999}
            showSlider={false}
            showMaxButton={false}
            onChange={(next) => setCountText(String(next))}
            ariaLabel="分解张数"
            tone="stage"
            testId="wp8-disassemble-count"
          />
        </div>
        <button
          type="button"
          data-testid="wp8-disassemble-submit"
          disabled={busy || !inputValid}
          className={MINI_BTN}
          onClick={() => onDisassemble({ templateId: templateId.trim(), count })}
        >
          分解为将印
        </button>
      </div>
      {groupList.length > 0 && !templateId ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {groupList.slice(0, 6).map((group) => (
            <button
              key={group.templateId}
              type="button"
              className={MINI_BTN}
              onClick={() => setTemplateId(group.templateId)}
            >
              填入 {group.templateId}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function ShengjieBuySection({
  cards,
  generalSeal,
  busy = false,
  lastBought,
  onBuy,
}: {
  cards: readonly Wp8ShengjieCardView[];
  generalSeal?: number;
  busy?: boolean;
  lastBought?: { templateId: string; sealCost: number } | null;
  onBuy: (input: { templateId: string }) => void;
}) {
  const [templateId, setTemplateId] = useState('');
  const [rank, setRank] = useState(1);
  const sealBalance = generalSeal ?? 0;
  const matchedCard = cards.find((card) => card.templateId === templateId.trim());
  const effectiveRank = matchedCard?.cardRank ?? rank;
  const buyCost = SHENGJIE_BUY_SEAL[effectiveRank] ?? 400;
  const insufficient = sealBalance < buyCost;
  const canBuy = !busy && templateId.trim().length > 0 && !insufficient;
  const knownTemplates = Array.from(new Set(cards.map((card) => card.templateId))).slice(0, 8);

  return (
    <section data-testid="wp8-shengjie-buy" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-[15px] font-semibold text-gold-100">将印碎片商店 · 购买指定卡</h4>
          <p className="text-[12px] text-mist-300">
            购买的新卡与同名卡共享模板，可直接用于升阶。价格参考（general_shengjie_sets.buy_num）：
          </p>
        </div>
        <span className="rounded-full bg-gold-300/12 px-3 py-1 text-[12px] font-semibold text-gold-100">
          当前将印 {sealBalance}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="选择目标卡阶位">
        {[1, 2, 3, 4].map((itemRank) => {
          const cost = SHENGJIE_BUY_SEAL[itemRank] ?? 0;
          const active = itemRank === rank;
          return (
            <button
              key={itemRank}
              type="button"
              aria-pressed={active}
              onClick={() => setRank(itemRank)}
              className={`min-h-[44px] rounded-xl border px-2 py-1.5 text-left text-[12px] transition-colors ${FOCUS_RING} ${
                active
                  ? 'border-gold-200/80 bg-gold-300/14 text-gold-100'
                  : 'border-gold-300/15 bg-ink-900/45 text-mist-200 hover:border-gold-300/45'
              }`}
            >
              <div className="font-semibold">{itemRank} 阶卡</div>
              <div className={sealBalance >= cost ? 'text-mist-300' : 'text-cinnabar-400'}>
                {cost} 将印
              </div>
            </button>
          );
        })}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="space-y-1 text-[12px] text-mist-300">
          <span className="block">购买目标 templateId（当前预估 {buyCost} 将印）</span>
          <input
            type="text"
            value={templateId}
            placeholder="输入 templateId，或选择下方快捷模板"
            onChange={(event) => setTemplateId(event.target.value)}
            className={NUMBER_INPUT}
          />
        </label>
        <SealButton
          variant="secondary"
          data-testid="wp8-buy-submit"
          disabled={!canBuy}
          onClick={() => onBuy({ templateId: templateId.trim() })}
        >
          购买指定卡（{buyCost} 将印）
        </SealButton>
      </div>
      {insufficient ? (
        <p data-testid="wp8-buy-shortage" className="mt-1.5 text-[12px] text-cinnabar-400">
          将印不足，还差 {buyCost - sealBalance} 将印（可通过分解圣阶卡获取）
        </p>
      ) : null}
      {lastBought ? (
        <p data-testid="wp8-buy-result" className="mt-2 text-[12px] text-jade-300">
          已获得新卡 {lastBought.templateId}（消耗 {lastBought.sealCost} 将印），可前往上方卡牌列表「单步升阶」
        </p>
      ) : null}
      {knownTemplates.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[12px] text-mist-400">兑换同名卡：</span>
          {knownTemplates.map((id) => (
            <button key={id} type="button" className={MINI_BTN} onClick={() => setTemplateId(id)}>
              {id}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function GeneralStarLineupSection({
  generalStar,
  busy = false,
  onConfirm,
}: {
  generalStar: GeneralStarSlice;
  busy?: boolean;
  onConfirm: (poolIds: string[]) => void;
}) {
  const initialLineup = generalStar.lineupPoolIds ?? [];
  const [selectedIds, setSelectedIds] = useState<string[]>(initialLineup);
  const pool = generalStar.pool ?? [];
  const poolKey = pool.map((entry) => entry.id).join(',');
  const lineupKey = initialLineup.join(',');
  useEffect(() => {
    const validIds = new Set(pool.map((entry) => entry.id));
    const nextLineup = (generalStar.lineupPoolIds ?? []).filter((id) => validIds.has(id));
    setSelectedIds((current) => {
      const kept = current.filter((id) => validIds.has(id));
      if (nextLineup.length > 0 && kept.length === 0) return nextLineup;
      if (kept.length !== current.length) return kept;
      return current;
    });
  }, [poolKey, lineupKey]);
  const full = selectedIds.length >= 5;
  const toggle = (id: string) => {
    setSelectedIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 5) return current;
      return [...current, id];
    });
  };

  return (
    <section data-testid="wp8-star-lineup-section" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-[15px] font-semibold text-gold-100">
            多将出战阵容（最多 5 将，当前已选 {selectedIds.length}/5）
          </h4>
          <p className="text-[12px] text-mist-300">
            {full
              ? '最多选择 5 名武将，取消已选武将后可更换。'
              : '点击候选将星可多选上阵，至少选择 1 名武将确认出战阵容；上方单将按钮仍可单选。'}
          </p>
        </div>
        <SealButton
          variant="secondary"
          data-testid="wp8-lineup-confirm"
          disabled={busy || selectedIds.length < 1 || selectedIds.length > 5}
          onClick={() => onConfirm(selectedIds)}
        >
          确认出战阵容
        </SealButton>
      </div>
      {pool.length === 0 ? (
        <p className="mt-2 text-[12px] text-mist-400">将星池为空，请先刷新将星池。</p>
      ) : (
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {pool.map((entry) => {
            const active = selectedIds.includes(entry.id);
            const disabled = busy || (!active && full);
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                data-testid={`wp8-lineup-candidate-${entry.id}`}
                onClick={() => toggle(entry.id)}
                className={`min-h-[52px] rounded-xl border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS_RING} ${
                  active
                    ? 'border-gold-200/80 bg-gold-300/14 text-gold-100'
                    : 'border-gold-300/15 bg-ink-900/45 text-mist-100 hover:border-gold-300/45'
                }`}
              >
                <div className="text-[13px] font-semibold">
                  {active ? '✓ ' : ''}
                  {entry.name}
                </div>
                <div className="text-[12px] text-mist-300">职阶 {entry.classId} · {entry.heroClass}</div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function GeneralStarReviveSection({
  generalStar,
  gold,
  busy = false,
  onReviveTarget,
}: {
  generalStar: GeneralStarSlice;
  gold: number;
  busy?: boolean;
  onReviveTarget: (poolId: string) => void;
}) {
  const currentRound = generalStar.currentRound ?? generalStar.activeChallenge?.round ?? 1;
  const deadIds =
    generalStar.activeChallenge?.deadPoolIds ?? generalStar.deadPoolIds ?? [];
  const active = generalStar.activeChallenge;
  const usedRevives = active?.usedRevives ?? generalStar.reviveFreeUsed ?? 0;
  const freeLimit = generalStar.reviveFreeLimit ?? 4;
  const goldCost = generalStar.reviveGoldCost ?? 40;
  const nameOf = (poolId: string) =>
    generalStar.pool.find((entry) => entry.id === poolId)?.name ?? '阵中武将';

  return (
    <section data-testid="wp8-star-revive-section" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-display text-[15px] font-semibold text-gold-100">轮次进度与指定将复活</h4>
        <span data-testid="wp8-star-round" className="text-[12px] font-semibold text-gold-100">
          当前第 {currentRound} / 10 轮
        </span>
      </div>
      <p className="mt-1.5 text-[12px] text-mist-300">
        复活规则：前 {freeLimit} 次免费（本次挑战已用 {usedRevives} 次），之后每次 {goldCost} 元宝；复活后最多再战 10 回合，胜利即可继续闯关。
      </p>
      {deadIds.length === 0 ? (
        <p className="mt-2 text-[12px] text-mist-400">当前没有阵亡武将。</p>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-mist-200">
            <span>阵亡武将：</span>
            {deadIds.map((id) => (
              <span
                key={id}
                className="rounded-full bg-cinnabar-400/15 px-2 py-0.5 text-[12px] text-cinnabar-200"
              >
                {nameOf(id)}
              </span>
            ))}
          </div>
          {active ? (
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {deadIds.map((id) => {
                const isFree = usedRevives < freeLimit;
                const lackGold = !isFree && gold < goldCost;
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-gold-300/15 bg-ink-900/45 px-3 py-2"
                  >
                    <div className="min-w-0 text-[12px]">
                      <div className="truncate font-semibold text-mist-100">{nameOf(id)}</div>
                      <div className={lackGold ? 'text-cinnabar-400' : 'text-mist-300'}>
                        {isFree
                          ? '本次复活免费'
                          : lackGold
                            ? `元宝不足，还差 ${goldCost - gold} 元宝`
                            : `消耗 ${goldCost} 元宝`}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || lackGold}
                      data-testid={`wp8-revive-target-${id}`}
                      className={MINI_BTN}
                      onClick={() => onReviveTarget(id)}
                    >
                      复活该将再战
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
