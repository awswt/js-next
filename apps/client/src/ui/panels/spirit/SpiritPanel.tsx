import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { RefreshCw } from 'lucide-react';
import type { SpiritSkillState, SpiritStateResponse } from '@js/shared';
import { SealButton } from '../../kit';
import { spiritsApi } from '../../../net/spirits-api';

type SubTab = 'grow' | 'skills' | 'fruit' | 'specs' | 'ascend';

const SUB_TABS: ReadonlyArray<{ key: SubTab; label: string }> = [
  { key: 'grow', label: '灵兽培养' },
  { key: 'skills', label: '技能装配' },
  { key: 'fruit', label: '龙珠上供' },
  { key: 'specs', label: '灵兽特技' },
  { key: 'ascend', label: '龙仙界飞升' },
];

const DAMAGE_KIND_LABEL: Readonly<Record<string, string>> = {
  FIXED: '固定伤害',
  PHYSICAL: '物理伤害',
  MAGICAL: '法术伤害',
  HEAL: '治疗',
  NONE: '辅助',
};

const QUALITY_LABEL: Readonly<Record<number, string>> = {
  1: '凡品',
  2: '良品',
  3: '上品',
  4: '极品',
  5: '神品',
};

function errorText(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return '操作失败，请稍后再试';
}

function skillPowerText(skill: SpiritSkillState): string {
  if (skill.damageKind === 'HEAL') return `治疗 ${Math.round(skill.flat)} + ${skill.perLevel}/级`;
  if (skill.damageKind === 'NONE') {
    if (skill.rageDelta) return `怒气 ${skill.rageDelta > 0 ? '+' : ''}${skill.rageDelta}`;
    if (skill.buffType) return `${skill.buffType}${skill.buffValue != null ? ` ${Math.round(skill.buffValue * 100)}%` : ''}`;
    return '辅助效果';
  }
  return `${DAMAGE_KIND_LABEL[skill.damageKind] ?? skill.damageKind} ${Math.round(skill.flat)} + ${skill.perLevel}/级`;
}

export function SpiritPanel(): ReactElement {
  const [data, setData] = useState<SpiritStateResponse | null>(null);
  const [error, setError] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('grow');
  const [slots, setSlots] = useState<Array<number | null>>([null, null, null, null, null]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [selectedBeast, setSelectedBeast] = useState(1);

  const applyData = useCallback((next: SpiritStateResponse) => {
    setData(next);
    setSlots(next.equippedSkillIds);
    setSelectedBeast(next.activeBeastId);
  }, []);

  const load = useCallback(() => {
    setError(false);
    spiritsApi
      .state()
      .then((state) => {
        applyData(state);
      })
      .catch(() => setError(true));
  }, [applyData]);

  useEffect(load, [load]);

  const run = async (key: string, action: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setNotice(errorText(caught));
    } finally {
      setBusyKey(null);
    }
  };

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center" data-testid="spirit-panel">
        <p className="text-[14px] text-cinnabar-400">灵兽数据加载失败</p>
        <SealButton variant="secondary" onClick={load} className="px-4">
          <RefreshCw size={15} aria-hidden="true" />
          重新加载
        </SealButton>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex h-full items-center justify-center text-[14px] text-mist-300" data-testid="spirit-panel">
        正在召唤灵兽…
      </div>
    );
  }

  const ownedSkills = data.skillCatalog.filter((skill) => skill.owned);
  const buyableSkills = data.skillCatalog
    .filter((skill) => !skill.owned && skill.buyable && skill.price != null && Math.min(10, skill.comprehendLevel) <= data.tier)
    .sort((a, b) => a.comprehendLevel - b.comprehendLevel || a.id - b.id)
    .slice(0, 12);
  const expPct = data.expToNext > 0 ? Math.min(100, Math.round((data.exp / data.expToNext) * 100)) : 100;

  const assignSkillToSlot = (slot: number, skillId: number | null) => {
    setActiveSlot(slot);
    setSlots((previous) => {
      const next = previous.map((value) => (skillId != null && value === skillId ? null : value));
      next[slot] = skillId;
      return next;
    });
  };

  const quickAssign = (skillId: number) => {
    assignSkillToSlot(activeSlot, skillId);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="spirit-panel">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <img
            src={`/assets/ui/spirits/spirit_${data.activeBeastId}.webp`}
            alt=""
            aria-hidden="true"
            className="h-10 w-8 shrink-0 object-contain"
            data-testid="spirit-active-icon"
          />
          <span className="font-display text-[18px] font-semibold text-gold-100">{data.tierName}</span>
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-bold text-gold-200">
            {data.tier} 阶 · Lv.{data.level}
          </span>
          <span className="text-[11px] text-mist-300">战力 {data.totalPower}</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-mist-200">
          <span>仙果 {data.spiritFruit}</span>
          <span>金果 {data.goldFruit}</span>
          <span>龙灵 {data.dragonSoul}</span>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5" data-testid="spirit-subtabs">
        {SUB_TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setSubTab(item.key)}
            className={
              subTab === item.key
                ? 'rounded-md border border-gold-300/60 bg-gold-400/15 px-2.5 py-1 text-[12px] font-semibold text-gold-100'
                : 'rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[12px] text-mist-200'
            }
            data-testid={`spirit-subtab-${item.key}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {notice ? (
        <div
          className="shrink-0 rounded-md border border-gold-300/25 bg-[#0c1830]/85 px-2.5 py-1.5 text-[11px] leading-4 text-gold-100"
          data-testid="spirit-notice"
        >
          {notice}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto pr-1">
        {subTab === 'grow' ? (
          <div className="flex flex-col gap-2.5" data-testid="spirit-grow-tab">
            <div className="rounded-lg border border-white/10 bg-[#0b1730]/70 p-2.5">
              <div className="flex items-center justify-between text-[12px] text-mist-200">
                <span>修为经验</span>
                <span className="tabular-nums">
                  {data.exp} / {data.expToNext > 0 ? data.expToNext : '已满级'}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#081124]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-jade-400 to-gold-300"
                  style={{ width: `${expPct}%` }}
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <SealButton
                  loading={busyKey === 'train:normal'}
                  disabled={busyKey !== null || data.spiritFruit < 1}
                  onClick={() =>
                    void run('train:normal', async () => {
                      const result = await spiritsApi.train('NORMAL', 1);
                      applyData(result.state);
                      setNotice(
                        `${result.message}${result.doubleTriggered ? '（双倍）' : ''}${result.criticalTriggered ? '（暴击）' : ''}`,
                      );
                    })
                  }
                >
                  仙果培养 ×1
                </SealButton>
                <SealButton
                  variant="secondary"
                  loading={busyKey === 'train:gold'}
                  disabled={busyKey !== null}
                  onClick={() =>
                    void run('train:gold', async () => {
                      const result = await spiritsApi.train('GOLD', 1);
                      applyData(result.state);
                      setNotice(`${result.message}（消耗 10 金币）`);
                    })
                  }
                >
                  金币培养 ×1
                </SealButton>
                <span className="text-[11px] text-mist-300">满 100 级后继续培养可自动升阶进化</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {data.beasts.map((beast) => {
                const selected = selectedBeast === beast.id;
                return (
                  <button
                    key={beast.id}
                    type="button"
                    onClick={() => setSelectedBeast(beast.id)}
                    data-testid={`spirit-beast-${beast.id}`}
                    className={
                      selected
                        ? 'rounded-lg border border-gold-300/60 bg-gold-400/10 p-2 text-left'
                        : 'rounded-lg border border-white/10 bg-[#0b1730]/60 p-2 text-left'
                    }
                  >
                    <div className="flex items-center gap-2">
                      <img
                        src={`/assets/ui/spirits/spirit_${beast.id}.webp`}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        className={
                          beast.unlocked
                            ? 'h-12 w-10 shrink-0 object-contain'
                            : 'h-12 w-10 shrink-0 object-contain opacity-45 grayscale'
                        }
                        data-testid={`spirit-beast-icon-${beast.id}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[13px] font-semibold text-gold-100">
                            {beast.id} 阶 · {beast.name}
                          </span>
                          {beast.active ? (
                            <span className="rounded bg-jade-400/20 px-1 text-[10px] text-jade-200">出战中</span>
                          ) : beast.unlocked ? (
                            <span className="text-[10px] text-mist-300">已解锁</span>
                          ) : (
                            <span className="text-[10px] text-mist-400">未解锁</span>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-mist-300">
                          全队加成 +{beast.bonusValue}%{beast.grantedSkillName ? ` · ${beast.grantedSkillName}` : ''}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <SealButton
                loading={busyKey === 'deploy'}
                disabled={
                  busyKey !== null ||
                  selectedBeast === data.activeBeastId ||
                  !(data.beasts.find((beast) => beast.id === selectedBeast)?.unlocked ?? false)
                }
                onClick={() =>
                  void run('deploy', async () => {
                    const result = await spiritsApi.deploy(selectedBeast);
                    applyData(result.state);
                    setNotice(result.message);
                  })
                }
              >
                切换出战灵兽
              </SealButton>
              <span className="text-[11px] text-mist-300">仅切换形态，等级 / 技能 / 灵格 / 龙珠进度完整保留</span>
            </div>
          </div>
        ) : null}

        {subTab === 'skills' ? (
          <div className="flex flex-col gap-2.5" data-testid="spirit-skills-tab">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[0, 1, 2, 3, 4].map((slot) => {
                const skillId = slots[slot] ?? null;
                const skill = skillId != null ? data.skillCatalog.find((item) => item.id === skillId) : null;
                const energyLevel = data.energyLevels[slot] ?? 1;
                const energyCap = data.energyCaps[slot] ?? 11;
                const nextTemplate = data.energyTemplates.find((item) => item.level === energyLevel + 1);
                return (
                  <div
                    key={slot}
                    className={
                      activeSlot === slot
                        ? 'rounded-lg border border-gold-300/55 bg-gold-400/10 p-2'
                        : 'rounded-lg border border-white/10 bg-[#0b1730]/60 p-2'
                    }
                    onClick={() => setActiveSlot(slot)}
                    data-testid={`spirit-slot-${slot + 1}`}
                  >
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-gold-100">
                        第 {slot + 1} 槽 · 第 {slot + 1} 回合开场
                      </span>
                      <span className="text-[11px] text-mist-300">
                        灵格 Lv.{energyLevel} · 上限 {energyCap}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <select
                        aria-label={`第 ${slot + 1} 槽技能`}
                        className="min-w-0 flex-1 rounded border border-white/15 bg-[#081124] px-1.5 py-1 text-[12px] text-amber-50"
                        value={skillId ?? ''}
                        onChange={(event) => {
                          const raw = event.target.value;
                          assignSkillToSlot(slot, raw === '' ? null : Number(raw));
                        }}
                      >
                        <option value="">— 空槽 —</option>
                        {ownedSkills.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}（耗 {item.cost}/上限 {energyCap}）
                          </option>
                        ))}
                      </select>
                      {nextTemplate ? (
                        <button
                          type="button"
                          disabled={busyKey !== null || data.dragonSoul < nextTemplate.needDragonSoul}
                          onClick={(event) => {
                            event.stopPropagation();
                            void run(`energy:${slot + 1}`, async () => {
                              const result = await spiritsApi.upgradeEnergy(slot + 1);
                              applyData(result.state);
                              setNotice(result.message);
                            });
                          }}
                          className="shrink-0 rounded border border-gold-300/35 px-1.5 py-1 text-[11px] text-gold-100 disabled:opacity-35"
                          data-testid={`spirit-energy-upgrade-${slot + 1}`}
                        >
                          升灵格({nextTemplate.needDragonSoul})
                        </button>
                      ) : (
                        <span className="shrink-0 text-[10px] text-jade-200">已满级</span>
                      )}
                    </div>
                    <div className="mt-1 truncate text-[11px] text-mist-300">
                      {skill
                        ? `${skill.skillTypeName} · ${skillPowerText(skill)} · 消耗 ${skill.cost}`
                        : '本槽为空，该回合不会释放灵兽技能'}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SealButton
                loading={busyKey === 'equip'}
                disabled={busyKey !== null}
                onClick={() =>
                  void run('equip', async () => {
                    const result = await spiritsApi.equipSkills(slots);
                    applyData(result.state);
                    setNotice(result.message);
                  })
                }
              >
                保存 5 槽装配
              </SealButton>
              <span className="text-[11px] text-mist-300">
                当前编辑第 {activeSlot + 1} 槽；点击下方技能即可装入该槽
              </span>
            </div>

            <div className="rounded-lg border border-white/10 bg-[#0b1730]/60 p-2">
              <div className="text-[12px] font-semibold text-gold-100">已拥有技能（{ownedSkills.length}）</div>
              <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {ownedSkills.map((skill) => {
                  const equippedSlot = slots.indexOf(skill.id);
                  return (
                    <div
                      key={skill.id}
                      className="flex items-center justify-between gap-1.5 rounded border border-white/10 bg-[#081124]/70 px-2 py-1.5"
                      data-testid={`spirit-owned-skill-${skill.id}`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[12px] text-amber-50">
                          {skill.name}
                          {skill.upgradeLevel > 0 ? ` +${skill.upgradeLevel}` : ''}
                        </div>
                        <div className="truncate text-[10px] text-mist-300">
                          {QUALITY_LABEL[skill.quality] ?? skill.quality} · 耗 {skill.cost} · {skillPowerText(skill)}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {equippedSlot >= 0 ? (
                          <span className="text-[10px] text-jade-200">{equippedSlot + 1}槽</span>
                        ) : (
                          <button
                            type="button"
                            className="rounded border border-jade-300/35 px-1.5 py-0.5 text-[10px] text-jade-200"
                            onClick={() => quickAssign(skill.id)}
                          >
                            装入{activeSlot + 1}槽
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyKey !== null || skill.upgradeLevel >= 3}
                          className="rounded border border-gold-300/35 px-1.5 py-0.5 text-[10px] text-gold-100 disabled:opacity-35"
                          onClick={() =>
                            void run(`skill-up:${skill.id}`, async () => {
                              const result = await spiritsApi.upgradeSkill(skill.id);
                              applyData(result.state);
                              setNotice(result.message);
                            })
                          }
                        >
                          精魄升级
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {buyableSkills.length > 0 ? (
              <div className="rounded-lg border border-white/10 bg-[#0b1730]/60 p-2">
                <div className="text-[12px] font-semibold text-gold-100">可购买技能</div>
                <div className="mt-1.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {buyableSkills.map((skill) => (
                    <div
                      key={skill.id}
                      className="flex items-center justify-between gap-1.5 rounded border border-white/10 bg-[#081124]/70 px-2 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[12px] text-amber-50">{skill.name}</div>
                        <div className="truncate text-[10px] text-mist-300">
                          {skill.skillTypeName} · 耗 {skill.cost} · 领悟 Lv.{skill.comprehendLevel}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        className="shrink-0 rounded border border-gold-300/35 px-1.5 py-0.5 text-[10px] text-gold-100 disabled:opacity-35"
                        onClick={() =>
                          void run(`buy:${skill.id}`, async () => {
                            const result = await spiritsApi.buySkill(skill.id);
                            applyData(result.state);
                            setNotice(result.message);
                          })
                        }
                      >
                        {(skill.price ?? 0) * 60} 铜钱
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {subTab === 'fruit' ? (
          <div className="flex flex-col gap-2.5" data-testid="spirit-fruit-tab">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {data.fruitTypes.map((fruit) => (
                <div key={fruit.id} className="rounded-lg border border-white/10 bg-[#0b1730]/60 p-2">
                  <div className="text-[13px] font-semibold text-gold-100">{fruit.name}</div>
                  <div className="mt-0.5 text-[11px] text-mist-300">库存 {fruit.count}</div>
                  <SealButton
                    className="mt-1.5 w-full"
                    loading={busyKey === `offer:${fruit.id}`}
                    disabled={busyKey !== null || fruit.count < 1}
                    onClick={() =>
                      void run(`offer:${fruit.id}`, async () => {
                        const result = await spiritsApi.offerFruit(fruit.id, 1);
                        applyData(result.state);
                        setNotice(result.message);
                      })
                    }
                  >
                    上供 ×1
                  </SealButton>
                </div>
              ))}
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0b1730]/60 p-2">
              <div className="text-[12px] font-semibold text-gold-100">龙珠合成转化（5 档）</div>
              <div className="mt-1.5 flex flex-col gap-1.5">
                {data.fruitTransforms.map((transform) => (
                  <div
                    key={transform.id}
                    className="flex items-center justify-between gap-2 rounded border border-white/10 bg-[#081124]/70 px-2 py-1.5 text-[12px]"
                  >
                    <span className="text-mist-100">
                      {transform.sourceCost}×{transform.sourceName} → 1×{transform.targetName}
                    </span>
                    <button
                      type="button"
                      disabled={busyKey !== null || (data.fruitInventory[transform.source - 1] ?? 0) < transform.sourceCost}
                      className="rounded border border-gold-300/35 px-2 py-0.5 text-[11px] text-gold-100 disabled:opacity-35"
                      onClick={() =>
                        void run(`transform:${transform.id}`, async () => {
                          const result = await spiritsApi.transformFruit(transform.source, 1);
                          applyData(result.state);
                          setNotice(result.message);
                        })
                      }
                    >
                      转化 ×1
                    </button>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0b1730]/60 p-2 text-[11px] leading-5 text-mist-300">
              五色龙珠上供可提升对应灵兽特技经验，并有概率领悟同系灵兽技能；灵兽越高阶可领悟的技能越多。
            </div>
          </div>
        ) : null}

        {subTab === 'specs' ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="spirit-specs-tab">
            {data.specs.map((spec) => {
              const pct = spec.expToNext > 0 ? Math.min(100, Math.round((spec.exp / (spec.exp + spec.expToNext)) * 100)) : 100;
              return (
                <div
                  key={spec.specTypeId}
                  className={
                    spec.unlocked
                      ? 'rounded-lg border border-white/10 bg-[#0b1730]/60 p-2'
                      : 'rounded-lg border border-white/5 bg-[#0b1730]/35 p-2 opacity-70'
                  }
                >
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-gold-100">{spec.type}</span>
                    <span className="text-[11px] text-mist-300">
                      {spec.unlocked ? `Lv.${spec.level}/${spec.levelCap}` : `灵兽 Lv.${spec.unlockSpiritLevel} 解锁`}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-mist-200">
                    {spec.desc.replace('{0}', String(spec.param))}
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#081124]">
                    <div className="h-full rounded-full bg-jade-400" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 text-[10px] text-mist-400">
                    {spec.expToNext > 0 ? `距下一级还需 ${spec.expToNext} 特技经验` : '已达当前上限'}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {subTab === 'ascend' ? (
          <div className="flex flex-col gap-2.5" data-testid="spirit-ascend-tab">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0b1730]/70 p-2.5">
              <div className="text-[12px] text-mist-200">
                龙仙界进度 <span className="font-semibold text-gold-100">{data.ascendStage} / 25</span>
              </div>
              <SealButton
                loading={busyKey === 'salary'}
                disabled={busyKey !== null || data.ascendSalaryClaimedToday || data.ascendStage <= 0}
                onClick={() =>
                  void run('salary', async () => {
                    const result = await spiritsApi.ascendSalary();
                    applyData(result.state);
                    setNotice(result.message);
                  })
                }
              >
                {data.ascendSalaryClaimedToday ? '今日俸禄已领' : '领取龙仙界俸禄'}
              </SealButton>
            </div>
            <div className="flex flex-col gap-1.5">
              {data.ascendStages.map((stage) => (
                <div
                  key={stage.stage}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#0b1730]/60 px-2.5 py-2"
                  data-testid={`spirit-ascend-stage-${stage.stage}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[12px]">
                      <span className="font-semibold text-gold-100">第 {stage.stage} 层</span>
                      {stage.cleared ? (
                        <span className="rounded bg-jade-400/20 px-1 text-[10px] text-jade-200">已通关</span>
                      ) : stage.unlocked ? (
                        <span className="rounded bg-gold-400/20 px-1 text-[10px] text-gold-200">可挑战</span>
                      ) : (
                        <span className="rounded bg-white/10 px-1 text-[10px] text-mist-400">未解锁</span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-mist-300">
                      守关灵兽：{stage.enemyBeastName} Lv.{stage.enemyBeastLevel} · 俸禄 {stage.salaryText}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null || !stage.unlocked}
                    className="shrink-0 rounded border border-gold-300/35 px-2 py-1 text-[11px] text-gold-100 disabled:opacity-35"
                    onClick={() =>
                      void run(`ascend:${stage.stage}`, async () => {
                        const result = await spiritsApi.ascendChallenge(stage.stage);
                        applyData(result.state);
                        setNotice(
                          `${result.message}（战报回放 ${result.replayId.slice(0, 8)}…${result.won ? ' · 胜利' : ' · 失败'}）`,
                        );
                      })
                    }
                  >
                    挑战
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
