import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crown, Sparkles } from 'lucide-react';
import type {
  Wp14aGodAchievementGroupView,
  Wp14aGodListStateResponse,
  Wp14aGodSlotView,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { formatStatLabel } from '../../../lib/zh-labels';
import { wp14aApi } from '../../../net/wp14a-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, StatLine } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { GodAchievementGroupsSection } from './GodAchievementGroupsSection';
import { DivinityMinePanel } from './DivinityMinePanel';

export type GodListPanelTab = 'god' | 'divinity';

export interface GodListPanelProps {
  initialTab?: GodListPanelTab;
}

export function GodListPanel({ initialTab = 'god' }: GodListPanelProps = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const pushToast = useUiStore((state) => state.pushToast);
  const [data, setData] = useState<Wp14aGodListStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [achievementFilter, setAchievementFilter] = useState<'all' | 'claimable'>('all');
  const [achievementMode, setAchievementMode] = useState<'groups' | 'single'>('groups');
  const [groupFilter, setGroupFilter] = useState<'all' | 'ready'>('all');
  const [viewTab, setViewTab] = useState<GodListPanelTab>(initialTab);

  useEffect(() => {
    setViewTab(initialTab);
  }, [initialTab]);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setData(await wp14aApi.godListState());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = useCallback(
    async (key: string, fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(key);
      try {
        await fn();
      } catch {
        // apiRequest 已弹统一错误提示
      } finally {
        setBusy(null);
      }
    },
    [busy],
  );

  const equipSlot = (slot: Wp14aGodSlotView, heroId: string) =>
    run(`equip:${slot.id}`, async () => {
      const res = await wp14aApi.godListEquip(slot.id, heroId);
      applySnapshot(res.playerState);
      pushToast({ tone: 'success', title: `已装备至${slot.name}` });
      await load();
    });

  const unequipSlot = (slot: Wp14aGodSlotView) =>
    run(`unequip:${slot.id}`, async () => {
      const res = await wp14aApi.godListUnequip(slot.id);
      applySnapshot(res.playerState);
      pushToast({ tone: 'info', title: `${slot.name}已卸下` });
      await load();
    });

  const upgradeSlot = (slot: Wp14aGodSlotView, useStone = false) =>
    run(useStone ? `upgrade-stone:${slot.id}` : `upgrade:${slot.id}`, async () => {
      const res = await wp14aApi.godListUpgrade(slot.id, useStone);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'success',
        title: `${slot.name}升至 Lv.${res.slot.level}`,
        message: res.stoneSpent
          ? `使用神格石 ×${formatNumber(res.stoneSpent)} 补足材料完成升级`
          : res.cost
            ? res.materials.length > 0
              ? `消耗神性元素 ${res.materials.length} 种 · 共 ${formatNumber(
                  res.materials.reduce((sum, need) => sum + need.amount, 0),
                )}`
              : undefined
            : undefined,
      });
      await load();
    });

  const activateGroup = (group: Wp14aGodAchievementGroupView) =>
    run(`group-ach:${group.group}`, async () => {
      const res = await wp14aApi.godListActivateAchievementGroup(group.group);
      applySnapshot(res.playerState);
      pushToast({
        tone: 'reward',
        title: `第 ${group.group} 组神格成就已激活至 ${res.group.level} 阶`,
        message: `本阶 ${res.tier.achievements.length} 条成就永久加成已生效`,
      });
      await load();
    });

  const claimAchievement = (id: number) =>
    run(`ach:${id}`, async () => {
      const res = await wp14aApi.godListClaimAchievement(id);
      applySnapshot(res.playerState);
      pushToast({ tone: 'reward', title: '神格成就已领取', message: `攻防血永久加成已生效` });
      await load();
    });

  const ownedHeroes = snapshot?.heroes ?? [];
  const visibleAchievements = useMemo(() => {
    if (!data) return [];
    return achievementFilter === 'claimable'
      ? data.achievements.filter((item) => item.claimable)
      : data.achievements;
  }, [achievementFilter, data]);
  const readyGroupCount = useMemo(
    () => (data ? data.achievementGroups.filter((g) => g.canActivate).length : 0),
    [data],
  );

  return (
    <div data-testid="wp14a-god-list-panel" className="h-full w-full">
      <StageShell
        title="封神榜 · 神格"
        subtitle="神格槽装备/升级消耗、星图框位、神性元素与成就永久加成"
        onClose={() => closeModal()}
      >
        {loading && !data ? (
          <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
            正在展开封神榜星图…
          </div>
        ) : failed && !data ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <p className="text-[14px] text-cinnabar-400">封神榜数据读取失败</p>
            <SealButton variant="secondary" onClick={() => void load()}>
              重新读取
            </SealButton>
          </div>
        ) : data ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3">
            <div className="mb-3 flex gap-1" data-testid="god-list-view-tabs">
              <button
                type="button"
                onClick={() => setViewTab('god')}
                className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                  viewTab === 'god' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
                } ${FOCUS_RING}`}
              >
                神格养成
              </button>
              <button
                type="button"
                data-testid="god-list-tab-divinity"
                onClick={() => setViewTab('divinity')}
                className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                  viewTab === 'divinity' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
                } ${FOCUS_RING}`}
              >
                神格秘境 · 采矿
              </button>
            </div>
            {viewTab === 'divinity' ? (
              <DivinityMinePanel embedded />
            ) : (
              <>
            <section className="mb-3 rounded-[20px] border border-gold-300/25 bg-ink-950/45 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[16px] font-semibold text-gold-100">
                  <Crown size={19} aria-hidden="true" />
                  神格总览
                </div>
                <div className="text-[12px] text-mist-300">
                  累计等级 {data.summary.totalSlotLevels}/{data.summary.maxTotalSlotLevels}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                <StatLine label="已装备槽位" value={`${data.summary.equippedCount}`} />
                <StatLine
                  label="已领成就"
                  value={`${data.summary.claimedAchievementCount}/${data.achievements.length}`}
                />
                <StatLine label="全队攻击" value={`+${formatNumber(data.summary.atk)}`} />
                <StatLine label="全队生命/防御" value={`+${formatNumber(data.summary.hp)}/+${formatNumber(data.summary.def)}`} />
                <StatLine label="增伤" value={`${(data.summary.dmgBonus * 100).toFixed(1)}%`} />
                <StatLine label="减伤" value={`${(data.summary.dmgReduction * 100).toFixed(1)}%`} />
                <StatLine label="暴击率" value={`+${(data.summary.critRateBonus * 100).toFixed(1)}%`} />
                <StatLine label="星图连线/框位" value={`${data.linePositions.length}/${data.framePositions.length}`} />
              </div>
            </section>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,0.85fr)]">
              <section className="min-w-0">
                <div className="mb-2 flex items-center gap-2 text-[14px] font-semibold text-gold-100">
                  <Sparkles size={16} aria-hidden="true" />
                  神格槽（{data.slots.length}）
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {data.slots.map((slot) => {
                    const matchedHero = ownedHeroes.find((hero) =>
                      slot.allowedTemplateIds.includes(hero.templateId),
                    );
                    const canEquip = !slot.equippedHero && matchedHero !== undefined;
                    return (
                      <article
                        key={slot.id}
                        data-testid={`god-slot-${slot.id}`}
                        className="rounded-[16px] border border-white/10 bg-white/[0.035] p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-[14px] font-semibold text-gold-100">
                              {slot.name}
                            </div>
                            <div className="text-[12px] text-mist-400">
                              Lv.{slot.level}/{slot.maxLevel} · 品质{slot.quality}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full border border-gold-300/25 px-2 py-0.5 text-[12px] text-gold-200">
                            #{slot.id}
                          </span>
                        </div>
                        <div className="mt-2 min-h-[40px] rounded-[12px] bg-ink-950/40 px-2.5 py-2 text-[12px] text-mist-200">
                          {slot.equippedHero ? (
                            <span>
                              已装备：{slot.equippedHero.name}
                            </span>
                          ) : canEquip && matchedHero ? (
                            <span>可装备：{matchedHero.name}</span>
                          ) : (
                            <span className="text-mist-400">需拥有该槽指定神将</span>
                          )}
                        </div>
                        {slot.nextUpgrade && slot.nextUpgrade.materials.length > 0 ? (
                          <div
                            data-testid={`god-slot-materials-${slot.id}`}
                            className="mt-2 space-y-1 rounded-[12px] bg-ink-950/40 px-2.5 py-2 text-[12px]"
                          >
                            {slot.nextUpgrade.materials.map((mat) => {
                              const owned =
                                data.materials.find((item) => item.elementId === mat.elementId)
                                  ?.amount ?? 0;
                              const enough = owned >= mat.amount;
                              return (
                                <div
                                  key={mat.elementId}
                                  className={`flex items-center justify-between gap-2 ${
                                    enough ? 'text-jade-300' : 'text-cinnabar-400'
                                  }`}
                                >
                                  <span className="truncate">{mat.label}</span>
                                  <span className="shrink-0 tabular-nums">
                                    {formatNumber(owned)}/{formatNumber(mat.amount)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ) : null}
                        <div className="mt-2 flex flex-wrap gap-2">
                          {slot.equippedHero ? (
                            <SealButton
                              variant="secondary"
                              loading={busy === `unequip:${slot.id}`}
                              disabled={busy !== null}
                              onClick={() => void unequipSlot(slot)}
                              className="min-h-[44px] px-3 text-[12px]"
                            >
                              卸下
                            </SealButton>
                          ) : (
                            <SealButton
                              variant="secondary"
                              loading={busy === `equip:${slot.id}`}
                              disabled={busy !== null || !canEquip || !matchedHero}
                              onClick={() => {
                                if (matchedHero) void equipSlot(slot, matchedHero.id);
                              }}
                              className="min-h-[44px] px-3 text-[12px]"
                            >
                              装备
                            </SealButton>
                          )}
                          <SealButton
                            variant="primary"
                            loading={busy === `upgrade:${slot.id}`}
                            disabled={busy !== null || slot.nextUpgrade === null}
                            onClick={() => void upgradeSlot(slot, false)}
                            className="min-h-[44px] px-3 text-[12px]"
                          >
                            {slot.nextUpgrade === null
                              ? '已满级'
                              : `升级（神性元素 ${slot.nextUpgrade.materials.length} 种）`}
                          </SealButton>
                          {slot.nextUpgrade &&
                          slot.nextUpgrade.materials.some(
                            (mat) =>
                              (data.materials.find((m) => m.elementId === mat.elementId)?.amount ??
                                0) < mat.amount,
                          ) ? (
                            <SealButton
                              variant="secondary"
                              data-testid={`god-slot-stone-upgrade-${slot.id}`}
                              loading={busy === `upgrade-stone:${slot.id}`}
                              disabled={busy !== null}
                              onClick={() => void upgradeSlot(slot, true)}
                              className="min-h-[44px] px-3 text-[12px]"
                              title="神格元素不足时，消耗采矿获得的神格石补足缺口完成升级"
                            >
                              神格石补足升级
                            </SealButton>
                          ) : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              <section className="min-w-0" data-testid="god-achievement-section">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
                    <span>神格成就（{data.achievements.length}）</span>
                    {readyGroupCount > 0 ? (
                      <span
                        data-testid="god-achievement-ready-badge"
                        className="rounded-full bg-cinnabar-500/80 px-2 py-0.5 text-[12px] text-white"
                      >
                        {readyGroupCount} 组可激活
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setAchievementMode('groups')}
                      className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                        achievementMode === 'groups' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
                      } ${FOCUS_RING}`}
                    >
                      分组
                    </button>
                    <button
                      type="button"
                      onClick={() => setAchievementMode('single')}
                      className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                        achievementMode === 'single' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
                      } ${FOCUS_RING}`}
                    >
                      单条
                    </button>
                  </div>
                </div>

                {achievementMode === 'groups' ? (
                  <GodAchievementGroupsSection
                    groups={data?.achievementGroups ?? []}
                    readyCount={readyGroupCount}
                    groupFilter={groupFilter}
                    busyKey={busy}
                    onGroupFilterChange={setGroupFilter}
                    onActivate={(group) => void activateGroup(group)}
                  />
                ) : (
                  <>
                    <div className="mb-2 flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setAchievementFilter('all')}
                        className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                          achievementFilter === 'all'
                            ? 'bg-gold-300/20 text-gold-100'
                            : 'text-mist-300'
                        } ${FOCUS_RING}`}
                      >
                        全部
                      </button>
                      <button
                        type="button"
                        onClick={() => setAchievementFilter('claimable')}
                        className={`min-h-[36px] rounded-full px-3 text-[12px] ${
                          achievementFilter === 'claimable'
                            ? 'bg-gold-300/20 text-gold-100'
                            : 'text-mist-300'
                        } ${FOCUS_RING}`}
                      >
                        可领取
                      </button>
                    </div>
                    <div className="thin-scroll max-h-[560px] space-y-2 overflow-y-auto pr-1">
                      {visibleAchievements.length === 0 ? (
                        <p className="rounded-[16px] border border-white/10 bg-white/[0.03] p-3 text-[12px] text-mist-400">
                          当前筛选下没有可领取的神格成就。
                        </p>
                      ) : (
                        visibleAchievements.map((item) => (
                          <article
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-[14px] border border-white/10 bg-white/[0.03] p-2.5"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold text-mist-100">
                                成就 #{item.id} · 组{item.group}-档{item.index}
                              </div>
                              <div className="text-[12px] text-mist-400">
                                组内槽位最低 Lv.{item.needLevel} · {formatStatLabel(item.type)} +{formatNumber(item.param)}
                              </div>
                            </div>
                            {item.claimed ? (
                              <span className="shrink-0 text-[12px] text-jade-300">已领取</span>
                            ) : (
                              <SealButton
                                variant={item.claimable ? 'primary' : 'ghost'}
                                loading={busy === `ach:${item.id}`}
                                disabled={busy !== null || !item.claimable}
                                onClick={() => void claimAchievement(item.id)}
                                className="min-h-[40px] shrink-0 px-3 text-[12px]"
                              >
                                {item.claimable ? '领取' : '未达成'}
                              </SealButton>
                            )}
                          </article>
                        ))
                      )}
                    </div>
                  </>
                )}
                <div className="mt-3 rounded-[14px] border border-gold-300/20 bg-gold-300/5 p-3 text-[12px] text-mist-300">
                  神性元素 {data.elements.length} 种 · 神格槽升级消耗神性元素材料；
                  {data.skillUpgradeRows.length > 0
                    ? `技能升级表 ${data.skillUpgradeRows.length} 行。`
                    : '技能升级表暂未开放。'}
                </div>
              </section>
            </div>
              </>
            )}
          </div>
        ) : null}
      </StageShell>
    </div>
  );
}
