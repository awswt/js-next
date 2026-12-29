import { useEffect, useMemo, useState } from 'react';
import { DraftDuelSection } from '../../wave7/DraftDuelSection';
import {
  Ban,
  Dices,
  PlayCircle,
  RefreshCw,
  Swords,
  Ticket,
  UsersRound,
} from 'lucide-react';
import type {
  PresetDuelListResponse,
  PresetDuelMutationResponse,
  PresetGeneralView,
} from '@js/shared';
import { formatDateTime, formatNumber, formatRewards } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, SelectMenu } from '../../kit';
import { errorMessage, openReportReplay, Wp15Card, Wp15StatusPill } from './Wp15Shared';
import { DEFAULT_FORMATION_LOCATIONS, formationLocationLabel } from '../formation/formation-utils';

const PRESET_STATUS_LABEL: Record<string, string> = {
  OPEN: '等待对手',
  SELECTING: '双方选将',
  POSITIONING: '骰子/布阵',
  FINISHED: '已结算',
  CANCELLED: '已取消',
  EXPIRED: '已超时',
};

const DEFAULT_SLOTS = [0, 1, 3] as const;

function statusTone(status: string): 'neutral' | 'good' | 'warn' | 'bad' {
  if (status === 'FINISHED' || status === 'POSITIONING') return 'good';
  if (status === 'OPEN' || status === 'SELECTING') return 'warn';
  return 'bad';
}

function ClassicPresetTab() {
  const [list, setList] = useState<PresetDuelListResponse | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [slotByPreset, setSlotByPreset] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const next = await wp15SocialApi.presetDuels();
      setList(next);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const active = list?.activeMatch ?? null;
  const pool = list?.pool ?? [];
  const poolById = useMemo(() => new Map(pool.map((entry) => [entry.id, entry])), [pool]);

  const ownSelectionsKey =
    active === null
      ? ''
      : (active.myRole === 'HOST' ? active.hostPresetIds : active.guestPresetIds).join(',');

  useEffect(() => {
    if (!active) {
      setSelectedIds([]);
      setSlotByPreset({});
      return;
    }
    const mine = active.myRole === 'HOST' ? active.hostPresetIds : active.guestPresetIds;
    const myFormation = active.myRole === 'HOST' ? active.hostFormation : active.guestFormation;
    setSelectedIds(mine);
    const nextSlots: Record<number, number> = {};
    if (myFormation.length > 0) {
      for (const slot of myFormation) nextSlots[slot.presetId] = slot.slot;
    } else {
      mine.forEach((id, index) => {
        nextSlots[id] = DEFAULT_SLOTS[index] ?? index;
      });
    }
    setSlotByPreset(nextSlots);
  }, [active?.id, active?.status, ownSelectionsKey]);

  const pushToast = (
    title: string,
    message?: string,
    tone: 'success' | 'reward' | 'info' | 'error' = 'success',
  ) => {
    useUiStore.getState().pushToast({ tone, title, ...(message ? { message } : {}) });
  };

  const applyMutation = (response: PresetDuelMutationResponse, title: string) => {
    pushToast(title, response.rewards.length > 0 ? formatRewards(response.rewards) : undefined, response.rewards.length > 0 ? 'reward' : 'success');
  };

  const run = async (key: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await task();
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const registerQuick = () => {
    void run('register-quick', async () => {
      const response = await wp15SocialApi.registerPreset({ requestId: `ui_match_${Date.now()}` });
      applyMutation(response, response.match.status === 'OPEN' ? '已报名，等待对手' : '匹配成功');
    });
  };

  const joinByCode = () => {
    const code = inviteCode.trim().toUpperCase();
    if (!code) {
      pushToast('请输入邀请码', undefined, 'info');
      return;
    }
    void run('register-code', async () => {
      const response = await wp15SocialApi.registerPreset({
        inviteCode: code,
        requestId: `ui_join_${Date.now()}`,
      });
      setInviteCode('');
      applyMutation(response, '已加入预设对决');
    });
  };

  const togglePreset = (entry: PresetGeneralView) => {
    if (!active || active.status !== 'SELECTING' || busy) return;
    if (selectedIds.includes(entry.id)) {
      setSelectedIds((previous) => previous.filter((id) => id !== entry.id));
      return;
    }
    if (selectedIds.length >= 3) return;
    const next = [...selectedIds, entry.id];
    setSelectedIds(next);
    if (slotByPreset[entry.id] === undefined) {
      const used = new Set(
        next
          .map((id) => slotByPreset[id])
          .filter((value): value is number => value !== undefined),
      );
      const free = [0, 1, 2, 3, 4, 5, 6, 7].find((slot) => !used.has(slot)) ?? 0;
      setSlotByPreset((previous) => ({ ...previous, [entry.id]: free }));
    }
  };

  const submitSelection = () => {
    if (!active || selectedIds.length !== 3) {
      pushToast('请先选满 3 名预设武将', undefined, 'info');
      return;
    }
    void run('select', async () => {
      const response = await wp15SocialApi.selectPreset(active.id, {
        presetIds: selectedIds,
        requestId: `ui_select_${Date.now()}`,
      });
      applyMutation(response, response.match.status === 'POSITIONING' ? '双方选将完成，骰子已掷出' : '已锁定选将');
    });
  };

  const submitFormation = () => {
    if (!active || selectedIds.length !== 3) {
      pushToast('缺少选将结果', undefined, 'info');
      return;
    }
    const formation = selectedIds
      .map((presetId, index) => ({
        slot: slotByPreset[presetId] ?? DEFAULT_SLOTS[index] ?? index,
        presetId,
      }))
      .sort((a, b) => a.slot - b.slot);
    if (new Set(formation.map((item) => item.slot)).size !== formation.length) {
      pushToast('阵位不得重复', '请为三名预设武将选择不同阵位', 'info');
      return;
    }
    void run('formation', async () => {
      const response = await wp15SocialApi.placePresetFormation(active.id, formation);
      applyMutation(
        response,
        response.match.status === 'FINISHED' ? '预设对决已结算' : '阵位已提交，等待对手',
      );
    });
  };

  const activeWon = active?.wonForMe ?? false;
  const activeOpponent = active
    ? active.myRole === 'HOST'
      ? active.guest?.name ?? '等待对手'
      : active.host.name
    : '—';

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-preset-tab">
      <div className="grid min-h-0 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="space-y-3">
          <Wp15Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[17px] font-semibold text-gold-100">
                  预设对决 · 81 预设池
                </h3>
                <p className="mt-1 text-[12px] text-mist-300">
                  固定 Lv.60 / 6★ · 不使用玩家自身数值碾压 · 双方从同一 81 将池选将
                </p>
              </div>
              <SealButton
                variant="ghost"
                onClick={() => void refresh()}
                disabled={busy !== null}
                className="px-3"
              >
                <RefreshCw size={15} aria-hidden="true" />
                刷新
              </SealButton>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              <SealButton
                onClick={registerQuick}
                loading={busy === 'register-quick'}
                disabled={busy !== null || active !== null}
                className="min-w-[132px] px-4"
              >
                <UsersRound size={16} aria-hidden="true" />
                快速匹配报名
              </SealButton>
              <label className="sr-only" htmlFor="wp15-preset-code">
                邀请码
              </label>
              <input
                id="wp15-preset-code"
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value.toUpperCase().slice(0, 12))}
                placeholder="输入 6 位邀请码加入好友预设局"
                className="min-h-[44px] min-w-0 rounded-xl border border-gold-300/25 bg-ink-950/65 px-3 text-center font-mono text-[13px] tracking-[0.18em] text-mist-100 outline-none placeholder:tracking-normal placeholder:text-mist-500 focus:border-gold-300/65"
              />
              <SealButton
                variant="secondary"
                onClick={joinByCode}
                loading={busy === 'register-code'}
                disabled={busy !== null || active !== null || inviteCode.trim().length < 4}
                className="px-4"
              >
                <Ticket size={15} aria-hidden="true" />
                邀请码加入
              </SealButton>
            </div>

            {error ? (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100"
              >
                {error}
              </p>
            ) : null}

            {active ? (
              <div
                className="mt-3 rounded-xl border border-gold-300/26 bg-ink-900/55 p-3"
                data-testid="wp15-preset-active"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Wp15StatusPill tone={statusTone(active.status)}>
                    {PRESET_STATUS_LABEL[active.status] ?? active.status}
                  </Wp15StatusPill>
                  <span className="text-[13px] font-semibold text-mist-100">
                    对阵 {activeOpponent}
                  </span>
                  <span className="ml-auto font-mono text-[12px] tracking-[0.16em] text-gold-200">
                    邀请码 {active.inviteCode}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                  <span>截止 {formatDateTime(active.expiresAt)}</span>
                  <span>我方选将 {active.myRole === 'HOST' ? active.hostPresetIds.length : active.guestPresetIds.length}/3</span>
                  <span>对手已选 {active.myRole === 'HOST' ? active.guestPresetIds.length : active.hostPresetIds.length}/3</span>
                  <span>骰子/先手：{active.firstMover === 'PLAYER' ? '房主先手' : active.firstMover === 'ENEMY' ? '客方先手' : '待掷骰'}</span>
                  {active.hostDice !== null && active.guestDice !== null ? (
                    <span className="font-semibold text-gold-100">
                      房主 {active.hostDice} : {active.guestDice} 客方
                    </span>
                  ) : null}
                </div>

                {active.status === 'SELECTING' ? (
                  <div className="mt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12px] font-semibold text-gold-100">双方选将</span>
                      <span className="text-[12px] text-mist-300">已选 {selectedIds.length}/3</span>
                      <SealButton
                        variant="secondary"
                        onClick={submitSelection}
                        loading={busy === 'select'}
                        disabled={busy !== null || selectedIds.length !== 3}
                        className="ml-auto px-3"
                      >
                        <Swords size={15} aria-hidden="true" />
                        确认选将
                      </SealButton>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedIds.map((id) => (
                        <span
                          key={id}
                          className="rounded-full border border-gold-300/40 bg-gold-300/12 px-2.5 py-1 text-[12px] text-gold-100"
                        >
                          {poolById.get(id)?.name ?? `预设 #${id}`}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {active.status === 'POSITIONING' ? (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Dices size={16} className="text-gold-200" aria-hidden="true" />
                      <span className="text-[12px] font-semibold text-gold-100">
                        骰子先手已定：{active.firstMover === 'PLAYER' ? '房主先手' : '客方先手'}
                      </span>
                      <span className="text-[12px] text-mist-300">
                        房主 {active.hostDice} : {active.guestDice} 客方
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {selectedIds.map((presetId) => {
                        const usedByOthers = Object.entries(slotByPreset)
                          .filter(([id]) => Number(id) !== presetId)
                          .map(([, slot]) => slot);
                        return (
                          <label key={presetId} className="block rounded-xl border border-white/10 bg-white/[0.03] p-2">
                            <span className="block truncate text-[12px] font-semibold text-mist-100">
                              {poolById.get(presetId)?.name ?? `预设 #${presetId}`}
                            </span>
                            <SelectMenu
                              ariaLabel={`设置 ${poolById.get(presetId)?.name ?? presetId} 的阵位`}
                              value={String(slotByPreset[presetId] ?? 0)}
                              onChange={(val) =>
                                setSlotByPreset((previous) => ({
                                  ...previous,
                                  [presetId]: Number(val),
                                }))
                              }
                              className="mt-1"
                              options={Array.from({ length: 8 }, (_, slot) => ({
                                value: String(slot),
                                label: `${slot + 1}号位 · ${formationLocationLabel(
                                  DEFAULT_FORMATION_LOCATIONS[slot] ?? slot + 1,
                                )}`,
                                disabled: usedByOthers.includes(slot),
                              }))}
                            />
                          </label>
                        );
                      })}
                    </div>
                    <SealButton
                      onClick={submitFormation}
                      loading={busy === 'formation'}
                      disabled={busy !== null || selectedIds.length !== 3}
                      className="w-full px-4"
                    >
                      <Swords size={16} aria-hidden="true" />
                      提交阵位并结算
                    </SealButton>
                  </div>
                ) : null}

                {active.status === 'FINISHED' && active.battleReport ? (
                  <div className="mt-3 rounded-xl border border-jade-300/24 bg-jade-400/8 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[15px] font-semibold ${activeWon ? 'text-jade-200' : 'text-cinnabar-200'}`}>
                        {activeWon ? '预设对决胜利' : '预设对决惜败'}
                      </span>
                      <span className="text-[12px] text-mist-300">
                        种子 {active.seed ?? '—'} · {active.battleReport.summary.roundsPlayed} 回合
                      </span>
                      <span className="text-[12px] text-gold-100">{formatRewards(active.rewards)}</span>
                      <SealButton
                        variant="secondary"
                        onClick={() =>
                          openReportReplay(active.battleReport!, {
                            won: activeWon,
                            title: `预设对决 · ${activeOpponent}`,
                            opponentName: activeOpponent,
                            rewards: active.rewards,
                          })
                        }
                        className="ml-auto px-3"
                      >
                        <PlayCircle size={15} aria-hidden="true" />
                        3D 回放
                      </SealButton>
                    </div>
                  </div>
                ) : null}

                {['OPEN', 'SELECTING', 'POSITIONING'].includes(active.status) ? (
                  <SealButton
                    variant="ghost"
                    onClick={() =>
                      void run('cancel', async () => {
                        const response = await wp15SocialApi.cancelPreset(active.id);
                        applyMutation(response, '已取消预设对决');
                      })
                    }
                    loading={busy === 'cancel'}
                    disabled={busy !== null}
                    className="mt-2 px-3"
                  >
                    <Ban size={15} aria-hidden="true" />
                    取消本局
                  </SealButton>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 rounded-xl border border-dashed border-gold-300/22 px-3 py-4 text-center text-[12px] text-mist-300">
                当前没有进行中的预设对决，报名或输入好友邀请码即可开局。
              </p>
            )}
          </Wp15Card>

          <Wp15Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-[15px] font-semibold text-gold-100">81 将公平预设池</h3>
                <p className="text-[12px] text-mist-300">
                  固定等级星级，服务端生成无装备/无科技/无灵兽加成的公平单位
                </p>
              </div>
              {active?.status === 'SELECTING' ? (
                <Wp15StatusPill tone="warn">请选择 3 名</Wp15StatusPill>
              ) : null}
            </div>
            <div className="thin-scroll mt-2 grid max-h-[250px] grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3 lg:grid-cols-4">
              {pool.length === 0 ? (
                <p className="col-span-full py-6 text-center text-[12px] text-mist-400">
                  正在读取 81 将预设池…
                </p>
              ) : (
                pool.map((entry) => {
                  const picked = selectedIds.includes(entry.id);
                  const disabled = active?.status !== 'SELECTING' || (!picked && selectedIds.length >= 3);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => togglePreset(entry)}
                      disabled={disabled}
                      aria-pressed={picked}
                      data-testid={`wp15-preset-${entry.id}`}
                      className={`min-h-[52px] rounded-xl border px-2 py-1.5 text-left transition-[border-color,background-color,opacity] duration-150 disabled:opacity-55 ${
                        picked
                          ? 'border-gold-300/70 bg-gold-300/16 text-gold-100'
                          : 'border-white/10 bg-white/[0.03] text-mist-100 hover:border-gold-300/35'
                      }`}
                    >
                      <span className="block truncate text-[12px] font-semibold">
                        #{entry.id} {entry.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-mist-400">
                        Lv.{entry.level} / {entry.star}★ · 战力 {formatNumber(entry.power)}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </Wp15Card>
        </div>

        <Wp15Card className="min-h-[260px]">
          <h3 className="font-display text-[15px] font-semibold text-gold-100">预设对决记录</h3>
          <p className="mt-1 text-[12px] text-mist-300">
            报名/邀请 → 倒计时 → 双方选将 → 骰子定先手 → 阵位 → 实时裁定结算；断线或超时自动过期。
          </p>
          <div className="mt-3 space-y-2">
            {list === null ? (
              <p className="py-8 text-center text-[13px] text-mist-300">正在读取预设对决记录…</p>
            ) : list.matches.length === 0 ? (
              <p className="rounded-xl border border-dashed border-gold-300/22 py-8 text-center text-[12px] text-mist-400">
                暂无预设对决记录
              </p>
            ) : (
              list.matches.map((match) => {
                const opponent = match.myRole === 'HOST' ? match.guest : match.host;
                return (
                  <div
                    key={match.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                  >
                    <Wp15StatusPill tone={statusTone(match.status)}>
                      {PRESET_STATUS_LABEL[match.status] ?? match.status}
                    </Wp15StatusPill>
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-mist-100">
                      对阵 {opponent?.name ?? '等待对手'}
                    </span>
                    <span className="text-[12px] tabular-nums text-mist-400">
                      {formatDateTime(match.finishedAt ?? match.createdAt)}
                    </span>
                    {match.status === 'FINISHED' && match.battleReport ? (
                      <button
                        type="button"
                        onClick={() =>
                          openReportReplay(match.battleReport!, {
                            won: match.wonForMe ?? false,
                            title: `预设对决 · ${opponent?.name ?? '对手'}`,
                            opponentName: opponent?.name ?? '对手',
                            rewards: match.rewards,
                          })
                        }
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-gold-300/30 px-3 text-[12px] font-semibold text-gold-100"
                      >
                        <PlayCircle size={14} aria-hidden="true" />
                        回放
                      </button>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </Wp15Card>
      </div>
    </div>
  );
}

/**
 * 预设对决页签包装：顶部「经典预设对决 / 校场夺帅（公平夺将）」双页签。
 * ref: PHASE-7-TASK-LIST.md §六 T7-D1 §8.2（行 6044-6066）
 */
export function PresetTab({ initialSubTab = 'classic' }: { initialSubTab?: 'classic' | 'draft' } = {}) {
  const [subTab, setSubTab] = useState<'classic' | 'draft'>(initialSubTab);
  return (
    <div data-testid="preset-tab-wrapper" className="space-y-3">
      <div className="flex gap-2" role="tablist" aria-label="预设对决模式">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'classic'}
          data-testid="preset-subtab-classic"
          onClick={() => setSubTab('classic')}
          className={`min-h-[44px] flex-1 rounded-xl border px-3 text-[13px] font-semibold ${subTab === 'classic' ? 'border-gold-300 bg-gold-500/20 text-gold-100' : 'border-mist-500/30 bg-ink-900 text-mist-300'}`}
        >
          经典预设对决
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'draft'}
          data-testid="preset-subtab-draft"
          onClick={() => setSubTab('draft')}
          className={`min-h-[44px] flex-1 rounded-xl border px-3 text-[13px] font-semibold ${subTab === 'draft' ? 'border-gold-300 bg-gold-500/20 text-gold-100' : 'border-mist-500/30 bg-ink-900 text-mist-300'}`}
        >
          校场夺帅（公平夺将）
        </button>
      </div>
      {subTab === 'classic' ? <ClassicPresetTab /> : <DraftDuelSection />}
    </div>
  );
}
