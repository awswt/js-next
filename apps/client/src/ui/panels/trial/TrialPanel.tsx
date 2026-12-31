/**
 * PARITY-F01 名将试炼面板 + 主界面泊位入口。
 * - TrialPanel：ModalHost type='trial' 标准弹窗内容，数据全部来自权威服务端 /trial/* 接口。
 * - TrialDockButton / TrialDockButtonView：主界面玩法泊位按钮，未达解锁等级禁用并给出中文提示。
 * - handleTrialDockClick：纯函数入口守卫（真实按钮 onClick 复用），便于无 DOM 单测真实入口链路。
 */
import { useCallback, useEffect, useState } from 'react';
import { Crown, Gift, Lock, Swords, X } from 'lucide-react';
import {
  TRIAL_CHEST_COUNT,
  TRIAL_MAX_LEVEL,
  TRIAL_RAPID_GOLD_COST,
  TRIAL_RAPID_VIP_FREE_LEVEL,
  TRIAL_RAPID_VIP_MIN_LEVEL,
  TRIAL_SLOT_COUNT,
  type TrialCampaignResponse,
  type TrialStateResponse,
} from '@js/shared';
import { trialApi } from '../../../net/trial-api';
import { makeRequestId } from '../../../net/wp7-shop-api';
import { formatRewards } from '../../../lib/format';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';

/**
 * 名将试炼入口解锁等级。
 * ref: activitys.json id=14 名将试炼 id_uibutton=44 cond_param=10；原版 ui_buttons 44 开启条件细节未在笔记中证实，按 cond_param=10 取主公等级 10。
 */
export const TRIAL_UNLOCK_LEVEL = 10;

export function isTrialUnlocked(playerLevel: number): boolean {
  return Number.isFinite(playerLevel) && playerLevel >= TRIAL_UNLOCK_LEVEL;
}

export function handleTrialDockClick(unlocked: boolean): boolean {
  if (!unlocked) return false;
  const ui = useUiStore.getState();
  ui.setGameplayMenuOpen(false);
  ui.openModal({ type: 'trial' });
  return true;
}

export interface TrialDockButtonViewProps {
  locked: boolean;
  requiredLevel: number;
  onOpen: () => void;
}

export function TrialDockButtonView({ locked, requiredLevel, onOpen }: TrialDockButtonViewProps) {
  return (
    <button
      type="button"
      data-testid="trial-dock-button"
      aria-label="名将试炼"
      disabled={locked}
      title={locked ? `主公达到 Lv.${requiredLevel} 解锁名将试炼` : '名将试炼'}
      onClick={onOpen}
      className={`flex items-center gap-1 rounded-lg border border-amber-400/40 bg-slate-900/70 px-2 py-1 text-[12px] text-amber-200 disabled:opacity-50 ${FOCUS_RING}`}
    >
      {locked ? <Lock className="h-4 w-4" aria-hidden /> : <Crown className="h-4 w-4" aria-hidden />}
      <span>名将试炼</span>
      {locked ? <span className="text-[11px] text-mist-400">Lv.{requiredLevel}</span> : null}
    </button>
  );
}

export function TrialDockButton({ playerLevel }: { playerLevel: number }) {
  const unlocked = isTrialUnlocked(playerLevel);
  return (
    <TrialDockButtonView
      locked={!unlocked}
      requiredLevel={TRIAL_UNLOCK_LEVEL}
      onOpen={() => {
        handleTrialDockClick(unlocked);
      }}
    />
  );
}

export interface TrialPanelViewProps {
  state: TrialStateResponse | null;
  campaign: TrialCampaignResponse | null;
  busy: boolean;
  message: string | null;
  onSelectSlot: (index: number) => void;
  onBattle: (campaignId: number, categoryId: number, idtroop: number) => void;
  onChest: () => void;
  onRapid: () => void;
  onBoss: () => void;
  onClaimServerOpen: () => void;
  vipLevel: number;
  onBack: () => void;
  onClose: () => void;
}

function slotLabel(state: TrialStateResponse, index: number): string {
  const slot = state.slots[index];
  if (!slot) return '未开放';
  if (slot.cleared) return '已通关';
  if (slot.unlocked) return '可挑战';
  return '未解锁';
}

export function TrialPanelView({
  state,
  campaign,
  busy,
  message,
  onSelectSlot,
  onBattle,
  onChest,
  onRapid,
  onBoss,
  onClaimServerOpen,
  vipLevel,
  onBack,
  onClose,
}: TrialPanelViewProps) {
  const closeButton = (
    <button
      type="button"
      aria-label="关闭名将试炼"
      title="关闭名将试炼"
      onClick={onClose}
      className={`ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-slate-900/70 text-mist-200 ${FOCUS_RING}`}
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
  if (!state) {
    return (
      <div data-testid="trial-panel" className="flex h-full flex-col gap-3 p-4 text-[13px] text-mist-300">
        <header className="flex items-center gap-3">
          <h2 className="text-[16px] font-semibold text-amber-200">名将试炼</h2>
          {closeButton}
        </header>
        <div>{message ?? '正在读取名将试炼…'}</div>
      </div>
    );
  }
  const chestFull = state.chestGot >= TRIAL_CHEST_COUNT;
  // ref: TrialUI.cs:396 仅 chest_got < cur_level - 1 时可领取当前层宝箱。
  const chestAvailable = !chestFull && state.chestGot < state.curLevel - 1;
  // ref: TrialUI.cs:140-165 快速通关只在当前层未通关且 VIPLEVEL >= 4 时可见；VIP < 5 扣 40 元宝。
  const rapidAvailable =
    !chestFull &&
    state.curLevel <= TRIAL_CHEST_COUNT &&
    state.chestGot === state.curLevel - 1 &&
    vipLevel >= TRIAL_RAPID_VIP_MIN_LEVEL;
  const firstPendingTroop = campaign?.troops.findIndex((troop) => !troop.finished) ?? -1;
  return (
    <div data-testid="trial-panel" className="flex h-full flex-col gap-3 p-4 text-mist-100">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-[16px] font-semibold text-amber-200">名将试炼</h2>
        <span data-testid="trial-level" className="text-[13px]">第 {state.curLevel} 层</span>
        <span data-testid="trial-stamina" className="text-[13px]">试炼体力 {state.stamina}/{state.staminaMax}</span>
        <span data-testid="trial-chest-count" className="text-[13px]">经验宝箱 {state.chestGot}/{TRIAL_CHEST_COUNT}</span>
        {state.serverOpen ? (
          <span className="flex items-center gap-2 text-[12px] text-mist-300">
            <span data-testid="trial-server-open">
              开服嘉奖 第{state.serverOpen.day}天 {state.serverOpen.exp} 经验
            </span>
            {state.serverOpen.claimable ? (
              <button
                type="button"
                data-testid="trial-server-open-claim"
                disabled={busy}
                onClick={onClaimServerOpen}
                className={`rounded border border-sky-400/40 bg-sky-500/10 px-2 py-0.5 text-[11px] disabled:opacity-50 ${FOCUS_RING}`}
              >
                领取开服嘉奖
              </button>
            ) : (
              <span>{state.serverOpen.claimed || state.serverOpen.qualified === undefined ? '已领取' : state.serverOpen.qualified ? '待领取' : '未达成'}</span>
            )}
          </span>
        ) : null}
        {closeButton}
      </header>

      <div className="flex flex-wrap gap-2">
        {Array.from({ length: TRIAL_SLOT_COUNT }, (_, i) => {
          const slot = state.slots[i];
          const locked = !slot || !slot.unlocked;
          return (
            <button
              key={i}
              type="button"
              data-testid={`trial-slot-${i}`}
              disabled={locked || busy}
              onClick={() => onSelectSlot(i)}
              className={`rounded-lg border px-3 py-2 text-left text-[12px] ${slot?.unlocked ? 'border-amber-400/50 bg-amber-500/10' : 'border-slate-600/50 bg-slate-900/50 opacity-60'} ${FOCUS_RING}`}
            >
              <div className="flex items-center gap-1">
                {locked ? <Lock className="h-3 w-3" aria-hidden /> : null}
                <span>{slot ? slot.name : '未开放'}</span>
              </div>
              <div className="text-[11px] text-mist-400">{slotLabel(state, i)}</div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="trial-chest-button"
          disabled={busy || !chestAvailable}
          onClick={onChest}
          className={`flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/10 px-3 py-1 text-[12px] disabled:opacity-50 ${FOCUS_RING}`}
        >
          <Gift className="h-4 w-4" aria-hidden />
          <span>领取经验宝箱（{state.chestGot}/{TRIAL_CHEST_COUNT}）</span>
        </button>
        <button
          type="button"
          data-testid="trial-rapid-button"
          disabled={busy || !rapidAvailable}
          onClick={onRapid}
          className={`flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-1 text-[12px] disabled:opacity-50 ${FOCUS_RING}`}
        >
          <Swords className="h-4 w-4" aria-hidden />
          <span>
            快速通关（{vipLevel >= TRIAL_RAPID_VIP_FREE_LEVEL ? '免费' : `${TRIAL_RAPID_GOLD_COST} 元宝`}）
          </span>
        </button>
      </div>

      {state.boss && state.curLevel >= TRIAL_MAX_LEVEL ? (
        <section data-testid="trial-boss-panel" className="flex flex-wrap items-center gap-2 rounded-lg border border-purple-400/40 bg-purple-500/10 p-2 text-[12px]">
          <span>
            BOSS 试炼 · 第 {TRIAL_CHEST_COUNT} 层后开启 · {state.boss.killed ? '今日已击杀' : state.boss.cd > 0 ? `冷却 ${state.boss.cd} 秒` : '可挑战'}
          </span>
          <button
            type="button"
            data-testid="trial-boss-button"
            disabled={busy || state.boss.killed || state.boss.cd > 0}
            onClick={onBoss}
            className={`rounded-lg border border-purple-400/40 bg-purple-500/15 px-3 py-1 text-[12px] disabled:opacity-50 ${FOCUS_RING}`}
          >
            挑战 BOSS
          </button>
        </section>
      ) : null}

      {state.bonus ? (
        <div data-testid="trial-bonus-preview" className="text-[12px] text-mist-300">
          当前层奖励预览：经验 {state.bonus.exp} · 银采石镐 {state.bonus.enchantpick} · 钱币 {state.bonus.money} · 金币 {state.bonus.gold} · 铭石 {state.bonus.stone}
        </div>
      ) : null}

      {message ? (
        <div data-testid="trial-message" className="text-[12px] text-amber-300">
          {message}
        </div>
      ) : null}

      {campaign ? (
        <section data-testid="trial-campaign" className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
          <div className="flex items-center gap-2">
            <button type="button" data-testid="trial-back-button" onClick={onBack} className={`rounded-lg border border-slate-600/50 px-2 py-1 text-[12px] ${FOCUS_RING}`}>
              返回关卡
            </button>
            <span className="text-[13px]">
              {campaign.name} {campaign.finish ? '（已全部击杀）' : ''}
            </span>
          </div>
          {campaign.troops.map((troop, index) => (
            <div key={troop.idtroop} data-testid={`trial-troop-${troop.idtroop}`} className="rounded-lg border border-slate-700/60 bg-slate-900/50 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px]">
                  {troop.name} · 难度 {troop.difficulty} {troop.finished ? '· 已击败' : ''}
                </span>
                <button
                  type="button"
                  data-testid={`trial-battle-${troop.idtroop}`}
                  disabled={busy || troop.finished || index !== firstPendingTroop}
                  onClick={() => onBattle(campaign.campaignId, campaign.categoryId, troop.idtroop)}
                  className={`rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-1 text-[12px] disabled:opacity-50 ${FOCUS_RING}`}
                >
                  挑战
                </button>
              </div>
              <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-mist-400">
                {troop.armys.map((army) => (
                  <span key={army.location}>
                    {army.captain ? '主将 ' : '护卫 '}
                    {army.armyName} · 剩余 {army.currentSoldiers}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

export function TrialPanel() {
  const [state, setState] = useState<TrialStateResponse | null>(null);
  const [campaign, setCampaign] = useState<TrialCampaignResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const vipLevel = usePlayerStore((store) => store.snapshot?.player.vipLevel ?? 0);

  const refreshState = useCallback(async () => {
    const next = await trialApi.getState();
    setState(next);
    void usePlayerStore.getState().fetchState({ silent: true });
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    trialApi
      .getState()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch((err: unknown) => {
        if (!cancelled) setMessage(err instanceof Error ? err.message : '读取名将试炼失败');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (err: unknown) {
      setMessage(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const onSelectSlot = useCallback((index: number) => {
    const slot = state?.slots[index];
    if (!slot || !slot.unlocked) return;
    void run(async () => {
      const view = await trialApi.getCampaign(slot.campaignId, slot.categoryId);
      setCampaign(view);
    });
  }, [run, state]);

  const onBattle = useCallback((campaignId: number, categoryId: number, idtroop: number) => {
    void run(async () => {
      const result = await trialApi.battle({ campaignId, categoryId, idtroop, requestId: makeRequestId('trial_battle') });
      setMessage(result.iswin ? `挑战胜利，获得经验 ${result.exp}` : '挑战失败，敌军剩余兵力已保留');
      await refreshState();
      setCampaign(await trialApi.getCampaign(campaignId, categoryId));
    });
  }, [refreshState, run]);

  const onChest = useCallback(() => {
    void run(async () => {
      const result = await trialApi.chest(makeRequestId('trial_chest'));
      setMessage(`领取经验宝箱 ${result.chestGot}/${TRIAL_CHEST_COUNT}，经验 +${result.exp}`);
      await refreshState();
    });
  }, [refreshState, run]);

  const onRapid = useCallback(() => {
    void run(async () => {
      const result = await trialApi.rapid(makeRequestId('trial_rapid'));
      setMessage(`快速通关完成，当前第 ${Math.min(TRIAL_MAX_LEVEL, (state?.curLevel ?? 1) + 1)} 层，经验 +${result.exp}`);
      setCampaign(null);
      await refreshState();
    });
  }, [refreshState, run, state]);

  const onBoss = useCallback(() => {
    void run(async () => {
      const result = await trialApi.bossBattle(makeRequestId('trial_boss'));
      setMessage(
        result.iswin
          ? `BOSS 试炼胜利，试炼段位提升至 ${result.trialRank}，获得 ${formatRewards(result.rewards)}`
          : 'BOSS 试炼失败，请等待冷却结束再挑战',
      );
      setCampaign(null);
      await refreshState();
    });
  }, [refreshState, run]);

  const onClaimServerOpen = useCallback(() => {
    void run(async () => {
      const result = await trialApi.claimServerOpen(makeRequestId('trial_server_open'));
      setMessage(`领取开服试炼嘉奖第 ${result.day} 天，经验 +${result.exp}`);
      await refreshState();
    });
  }, [refreshState, run]);

  return (
    <TrialPanelView
      state={state}
      campaign={campaign}
      busy={busy}
      message={message}
      onSelectSlot={onSelectSlot}
      onBattle={onBattle}
      onChest={onChest}
      onRapid={onRapid}
      onBoss={onBoss}
      onClaimServerOpen={onClaimServerOpen}
      vipLevel={vipLevel}
      onBack={() => setCampaign(null)}
      onClose={() => useUiStore.getState().closeModal()}
    />
  );
}
