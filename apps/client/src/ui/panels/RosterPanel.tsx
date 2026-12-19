import { useEffect, useMemo, useState } from 'react';
import { ArrowUpCircle, BookOpen, Box, ChevronUp } from 'lucide-react';
import { computeHeroCombatPower, type CodexResponse, type HeroState } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { formatNumber, formatRewards } from '../../lib/format';
import { HERO_CLASS_LABELS, getHeroPortraitUrlForTier, getUnlockedAscensionTier } from '../../assets/hero-visuals';
import {
  AffixChips,
  HeroAvatar,
  P5Button,
  P5Card,
  P5Chip,
  P5Empty,
  P5Loading,
  P5Shell,
  qualityLabel,
  qualityTone,
} from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';
import { HeroPreview3D } from '../phase5/HeroPreview3D';

const TABS: readonly P5Tab[] = [
  { key: 'roster', label: '武将养成' },
  { key: 'codex', label: '将谱图鉴' },
  { key: 'model', label: '3D 形象' },
];

const STAT_ROWS: ReadonlyArray<{ key: keyof HeroState['stats']; label: string }> = [
  { key: 'hp', label: '生命' },
  { key: 'atk', label: '攻击' },
  { key: 'def', label: '防御' },
  { key: 'speed', label: '速度' },
  { key: 'critRate', label: '暴击率' },
  { key: 'critDamage', label: '暴击伤害' },
];

const EMPTY_HEROES: readonly HeroState[] = [];
const EMPTY_FORMATION: readonly { slot: number; heroId: string }[] = [];

export function RosterPanel() {
  const onClose = useUiStore.getState().closeModal;
  const heroes = usePlayerStore((state) => state.snapshot?.heroes ?? EMPTY_HEROES);
  const formation = usePlayerStore((state) => state.snapshot?.formation ?? EMPTY_FORMATION);
  const player = usePlayerStore((state) => state.snapshot?.player ?? null);
  const [tab, setTab] = useState('roster');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [codex, setCodex] = useState<CodexResponse | null>(null);
  const [codexLoading, setCodexLoading] = useState(false);

  const deployedHeroIds = useMemo(() => new Set(formation.map((item) => item.heroId)), [formation]);
  const deployedSlotMap = useMemo(() => new Map(formation.map((item) => [item.heroId, item.slot])), [formation]);

  const sortedHeroes = useMemo(
    () =>
      [...heroes].sort((a, b) => {
        const aDeployed = deployedHeroIds.has(a.id);
        const bDeployed = deployedHeroIds.has(b.id);
        if (aDeployed !== bDeployed) return Number(bDeployed) - Number(aDeployed);
        if (aDeployed && bDeployed) {
          if (a.isMainHero !== b.isMainHero) return Number(b.isMainHero) - Number(a.isMainHero);
          return (deployedSlotMap.get(a.id) ?? 99) - (deployedSlotMap.get(b.id) ?? 99);
        }
        return Number(b.isMainHero) - Number(a.isMainHero) || b.star - a.star || b.level - a.level;
      }),
    [heroes, deployedHeroIds, deployedSlotMap],
  );
  const selected = sortedHeroes.find((hero) => hero.id === selectedId) ?? sortedHeroes[0] ?? null;

  useEffect(() => {
    if (tab !== 'codex' || codex) return;
    setCodexLoading(true);
    void phase5Api
      .codex()
      .then((data) => setCodex(data))
      .catch(() => undefined)
      .finally(() => setCodexLoading(false));
  }, [tab, codex]);

  const levelUp = async (hero: HeroState, steps: number) => {
    if (busy) return;
    setBusy(`lv:${hero.id}`);
    try {
      const response = await phase5Api.heroLevelUp(hero.id, steps);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: `${response.hero.name} 升至 Lv.${response.hero.level}`,
        message: `提升 ${response.levelsGained} 级 · 消耗 ${formatRewards(response.cost)}`,
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const ascend = async (hero: HeroState) => {
    if (busy) return;
    setBusy(`asc:${hero.id}`);
    try {
      const response = await phase5Api.heroAscend(hero.id);
      usePlayerStore.getState().applySnapshot(response.playerState);
      const refreshed = response.playerState.heroes.find((item) => item.id === hero.id);
      setSelectedId(refreshed?.id ?? response.hero.id);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${response.hero.name} 升星突破`,
        message: `${response.fromStar} 星 → ${response.toStar} 星 · 消耗 ${formatRewards(response.cost)}`,
      });
      setCodex(null);
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  return (
    <P5Shell
      title="武将 · 将谱"
      subtitle="升级、升星突破与图鉴收集加成一站式养成"
      tabs={TABS}
      activeTab={tab}
      onTab={setTab}
      onClose={onClose}
      headerRight={
        player ? (
          <P5Chip>
            铜钱 {formatNumber(player.copper)} · 灵晶 {formatNumber(player.spirit)} · 元宝 {formatNumber(player.gold)}
          </P5Chip>
        ) : null
      }
    >
      {tab === 'roster' ? (
        sortedHeroes.length === 0 ? (
          <P5Empty>尚未拥有武将，请先前往聚贤馆招贤。</P5Empty>
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
            <div className="space-y-2">
              {sortedHeroes.map((hero) => (
                <button
                  key={hero.id}
                  type="button"
                  onClick={() => setSelectedId(hero.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-2.5 text-left transition ${
                    selected?.id === hero.id
                      ? 'border-gold-300/60 bg-gold-300/10'
                      : 'border-white/10 bg-ink-900/50 hover:border-gold-300/30 hover:bg-white/5'
                  }`}
                >
                  <HeroAvatar templateId={hero.templateId} star={hero.star} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-mist-100">{hero.name}</span>
                      <span className={`shrink-0 rounded-full border px-1.5 text-[10px] ${qualityTone(hero.quality)}`}>
                        {qualityLabel(hero.quality)}
                      </span>
                      {deployedHeroIds.has(hero.id) ? <P5Chip tone="ok">上阵</P5Chip> : null}
                      {hero.isMainHero ? <P5Chip tone="ok">主角</P5Chip> : null}
                    </div>
                    <div className="mt-0.5 text-[11px] text-mist-300">
                      Lv.{hero.level} · {'★'.repeat(Math.min(hero.star, 6))} · {HERO_CLASS_LABELS[hero.heroClass as keyof typeof HERO_CLASS_LABELS] ?? hero.heroClass}
                    </div>
                  </div>
                  <span className="shrink-0 text-[10px] text-gold-200/80">战力 {formatNumber(computeHeroCombatPower(hero.stats))}</span>
                </button>
              ))}
            </div>

            {selected ? (
              <div className="space-y-3">
                <P5Card className="flex flex-col gap-4 sm:flex-row">
                  <div className="relative mx-auto h-56 w-44 shrink-0 overflow-hidden rounded-2xl border border-gold-300/30 bg-[radial-gradient(circle_at_50%_25%,rgba(92,110,220,0.45),rgba(10,16,32,0.95))] sm:mx-0">
                    {(() => {
                      const selectedPortrait = getHeroPortraitUrlForTier(
                        selected.templateId,
                        getUnlockedAscensionTier(selected.star),
                      );
                      return selectedPortrait ? (
                        <img
                          src={selectedPortrait}
                          alt={selected.name}
                          className="h-full w-full object-cover object-top"
                          onError={(event) => {
                            const img = event.currentTarget;
                            img.onerror = null;
                            const t1 = getHeroPortraitUrlForTier(selected.templateId, 1);
                            if (t1 && img.src !== t1) {
                              img.src = t1;
                            } else {
                              img.style.display = 'none';
                            }
                          }}
                        />
                      ) : (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 pb-8 text-center">
                          <div className="flex h-16 w-16 items-center justify-center rounded-full border border-gold-300/50 bg-ink-900/80 font-display text-2xl font-black text-gold-200">
                            {selected.name.slice(0, 1)}
                          </div>
                          <span className="text-xs font-bold text-mist-100">{selected.name}</span>
                          <span className="rounded-full border border-gold-300/35 bg-gold-300/12 px-2 py-0.5 text-[10px] font-bold text-gold-200">
                            立绘排产中
                          </span>
                        </div>
                      );
                    })()}
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink-900 to-transparent px-3 pb-2 pt-8 text-center text-xs text-gold-100">
                      {selected.title}
                    </div>
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="gold-text font-display text-xl font-bold">{selected.name}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] ${qualityTone(selected.quality)}`}>
                        {qualityLabel(selected.quality)}将
                      </span>
                      <P5Chip>Lv.{selected.level}</P5Chip>
                      <P5Chip tone="ok">{'★'.repeat(Math.min(selected.star, 8))}</P5Chip>
                    </div>
                    <p className="text-xs text-mist-300">
                      经验 {formatNumber(selected.exp)} · 技能 {selected.skillIds.join('、') || '—'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {STAT_ROWS.map((row) => (
                        <div key={row.key} className="rounded-lg bg-white/[0.04] px-2 py-1.5">
                          <div className="text-[10px] text-mist-300">{row.label}</div>
                          <div className="text-sm font-bold text-gold-100">
                            {typeof selected.stats[row.key] === 'number'
                              ? formatNumber(selected.stats[row.key] as number)
                              : '—'}
                          </div>
                        </div>
                      ))}
                      <div className="rounded-lg bg-gold-300/10 px-2 py-1.5">
                        <div className="text-[10px] text-gold-200/80">总战力</div>
                        <div className="text-sm font-bold text-gold-100">{formatNumber(computeHeroCombatPower(selected.stats))}</div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <P5Button busy={busy === `lv:${selected.id}`} disabled={busy !== null} onClick={() => void levelUp(selected, 1)}>
                        <ChevronUp size={14} aria-hidden="true" /> 升 1 级
                      </P5Button>
                      <P5Button busy={busy === `lv:${selected.id}`} disabled={busy !== null} onClick={() => void levelUp(selected, 10)}>
                        <ArrowUpCircle size={14} aria-hidden="true" /> 连升 10 级
                      </P5Button>
                      <P5Button tone="gold" busy={busy === `asc:${selected.id}`} disabled={busy !== null || selected.star >= 6} onClick={() => void ascend(selected)}>
                        升星突破（当前 {selected.star} 星）
                      </P5Button>
                    </div>
                  </div>
                </P5Card>
                <P5Card>
                  <div className="mb-1.5 text-xs font-semibold text-gold-200">升星突破说明</div>
                  <p className="text-xs leading-relaxed text-mist-300">
                    升星消耗同名将魂碎片、灵晶与铜钱，同时解锁更高阶立绘（基础 → 华服 → 封神）并提升全属性成长与技能倍率。碎片可通过聚贤馆重复招募获得，当前持有碎片详见「将谱图鉴」。
                  </p>
                  <div className="mt-2">
                    <AffixChips affixes={[]} />
                  </div>
                </P5Card>
              </div>
            ) : null}
          </div>
        )
      ) : null}

      {tab === 'codex' ? (
        codexLoading && !codex ? (
          <P5Loading label="正在翻阅将谱…" />
        ) : !codex ? (
          <P5Empty>
            图鉴读取失败。
            <button type="button" className="ml-2 text-gold-200 underline" onClick={() => setCodex(null)}>
              重试
            </button>
          </P5Empty>
        ) : (
          <div className="space-y-3">
            <P5Card className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <div>
                <div className="text-[11px] text-mist-300">已收录武将</div>
                <div className="text-xl font-bold text-gold-100">
                  {codex.ownedCount} / {codex.totalCount}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-mist-300">图鉴收集加成</div>
                {codex.activeTier ? (
                  <div className="text-xs text-emerald-200">
                    已激活 {codex.activeTier.ownedCount} 将档：攻击 +{(codex.activeTier.atkPct * 100).toFixed(1)}% · 生命 +{(codex.activeTier.hpPct * 100).toFixed(1)}% · 防御 +{(codex.activeTier.defPct * 100).toFixed(1)}%
                  </div>
                ) : (
                  <div className="text-xs text-mist-300">尚未激活收集加成</div>
                )}
                {codex.nextTier ? (
                  <div className="text-[11px] text-gold-200/80">
                    下一档 {codex.nextTier.ownedCount} 将：攻 +{(codex.nextTier.atkPct * 100).toFixed(1)}% · 血 +{(codex.nextTier.hpPct * 100).toFixed(1)}% · 防 +{(codex.nextTier.defPct * 100).toFixed(1)}%
                  </div>
                ) : (
                  <div className="text-[11px] text-emerald-200/80">图鉴加成已全部激活</div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {codex.fragments
                  .filter((fragment) => fragment.quantity > 0)
                  .map((fragment) => (
                    <P5Chip key={fragment.templateId}>
                      {fragment.templateId} 碎片 ×{fragment.quantity}
                    </P5Chip>
                  ))}
              </div>
            </P5Card>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {codex.entries.map((entry) => (
                <div
                  key={entry.templateId}
                  className={`relative overflow-hidden rounded-2xl border p-3 ${qualityTone(entry.quality)} ${
                    entry.owned ? '' : 'opacity-70 saturate-50'
                  }`}
                  data-testid="codex-entry"
                >
                  <div className="flex items-start gap-2">
                    <HeroAvatar templateId={entry.templateId} star={entry.star ?? 1} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold">{entry.name}</div>
                      <div className="truncate text-[11px] opacity-80">{entry.title}</div>
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold">{qualityLabel(entry.quality)}</span>
                  </div>
                  <div className="mt-2 text-[11px] leading-relaxed opacity-90">
                    {entry.owned ? (
                      <>Lv.{entry.level ?? 1} · {(entry.star ?? 1)} 星</>
                    ) : (
                      <>未招募 · 已集碎片 {entry.fragments}</>
                    )}
                  </div>
                  <div className="mt-1 flex items-center gap-1 text-[10px] text-mist-100/70">
                    <BookOpen size={11} aria-hidden="true" /> {HERO_CLASS_LABELS[entry.heroClass as keyof typeof HERO_CLASS_LABELS] ?? entry.heroClass} · {entry.skillIds.length} 技能
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : null}

      {tab === 'model' ? (
        sortedHeroes.length === 0 ? (
          <P5Empty>拥有武将后可在此 360° 品鉴三渲二 3D 形象。</P5Empty>
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="relative h-[52vh] min-h-[320px] overflow-hidden rounded-2xl border border-gold-300/25 bg-[radial-gradient(circle_at_50%_30%,rgba(60,80,160,0.6),rgba(8,12,24,0.98))]">
              <HeroPreview3D hero={selected} />
              <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 text-[11px] text-gold-100">
                <Box size={13} aria-hidden="true" /> 拖拽 360° 旋转 · 双指/滚轮缩放
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-xs font-semibold text-gold-200">首批三渲二骨骼角色：云策 / 赵云 / 貂蝉</div>
              <p className="text-[11px] leading-relaxed text-mist-300">
                角色模型为带骨骼与待机/挥击动画的 GLB（卡通渐变着色 + 轮廓光），自动播放骨架动画；切换武将即可预览其对应形象，未收录的武将回退展示默认造型。
              </p>
              <div className="grid grid-cols-2 gap-2">
                {sortedHeroes.map((hero) => (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => setSelectedId(hero.id)}
                    className={`flex items-center gap-2 rounded-xl border p-1.5 text-left text-xs ${
                      selected?.id === hero.id ? 'border-gold-300/60 bg-gold-300/10' : 'border-white/10 bg-ink-900/50'
                    }`}
                  >
                    <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                    <span className="truncate font-semibold">{hero.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )
      ) : null}
    </P5Shell>
  );
}
