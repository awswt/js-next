import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { Affix, AmuletInstanceState, CatalogResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { apiRequest } from '../../net/http';
import { formatNumber } from '../../lib/format';
import { AffixChips, HeroAvatar, P5Button, P5Card, P5Chip, P5Empty, P5Loading, P5Shell, qualityLabel, qualityTone } from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';

const TABS: readonly P5Tab[] = [
  { key: 'star', label: '星灵星座' },
  { key: 'amulet', label: '护符' },
  { key: 'fairy', label: '灵兽' },
  { key: 'tech', label: '科技树' },
  { key: 'progression', label: '兵书·升阶·星盘' },
];

const ProgressionResponseSchema = z.object({
  summary: z.object({
    books: z.number(),
    shengjieTemplates: z.number(),
    shengjieResonances: z.number(),
    shengjieUpgradeRows: z.number(),
    divineTrees: z.number(),
    divineStars: z.number(),
  }),
  books: z.array(z.object({ id: z.string(), origId: z.number(), bonusValue: z.number(), unlockLevel: z.number(), generalLimit: z.number() })),
  shengjie: z.object({
    resonances: z.array(z.object({ id: z.string(), shengjieLevel: z.number(), needCount: z.number(), statType: z.string(), bonusValue: z.number() })),
  }),
  divineStarBoard: z.object({
    trees: z.array(z.object({ id: z.string(), treeId: z.number(), startId: z.number(), maxId: z.number(), icon: z.string() })),
    stars: z.array(z.object({ id: z.string(), spec: z.string(), param: z.number(), skillPointCost: z.number(), powerValue: z.number() })),
  }),
});
type ProgressionData = z.infer<typeof ProgressionResponseSchema>;

interface SpiritDef {
  id: string;
  name: string;
  constellation: string;
  tier: number;
  maxLevel: number;
  levels: { level: number; spiritCost: number; bonuses: Affix[] }[];
}
interface TechDef {
  id: string;
  name: string;
  category: string;
  maxLevel: number;
  bonusKind: string;
  valuePerLevel: number;
  levels: { level: number; copperCost: number; requiredMainHallLevel: number; researchTimeSec: number }[];
}

export function GrowthPanel() {
  const onClose = useUiStore.getState().closeModal;
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const [tab, setTab] = useState('star');
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [amulets, setAmulets] = useState<AmuletInstanceState[] | null>(null);
  const [fairy, setFairy] = useState<{ fairyId: string | null; unlockedIds: string[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedAmuletHero, setSelectedAmuletHero] = useState<string | null>(snapshot?.heroes[0]?.id ?? null);
  const [techCategory, setTechCategory] = useState<string>('ALL');
  const [selectedConstellation, setSelectedConstellation] = useState<string>('ALL');
  const [progression, setProgression] = useState<ProgressionData | null>(null);
  const [progressionError, setProgressionError] = useState(false);
  const [progressionRetryTick, setProgressionRetryTick] = useState(0);

  useEffect(() => {
    void phase5Api.catalog().then(setCatalog).catch(() => undefined);
    void phase5Api.amulets().then((data) => setAmulets(data.owned)).catch(() => undefined);
    void phase5Api.fairies().then(setFairy).catch(() => undefined);
  }, []);

  useEffect(() => {
    setProgressionError(false);
    void apiRequest('/p7/progression', { auth: false, schema: ProgressionResponseSchema })
      .then(setProgression)
      .catch(() => setProgressionError(true));
  }, [progressionRetryTick]);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const heroes = snapshot?.heroes ?? [];
  const techSpirit = snapshot?.techSpirit;
  const starDefs = (catalog?.starSpirits ?? []) as unknown as SpiritDef[];
  const techDefs = (catalog?.techTree ?? []) as unknown as TechDef[];
  const constellations = Array.from(new Set(starDefs.map((def) => def.constellation)));
  const amuletDefs = catalog?.gameConfig.amulets.list ?? [];
  const fairyDefs = catalog?.gameConfig.fairies ?? [];
  const activeHero = heroes.find((hero) => hero.id === selectedAmuletHero) ?? heroes[0] ?? null;
  const amuletDefById = new Map(amuletDefs.map((def) => [def.id, def]));

  const activateStar = (def: SpiritDef) =>
    run(`ss:${def.id}`, async () => {
      const response = await phase5Api.activateStarSpirit(def.id);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${def.name} 点亮至 ${response.level} 阶`,
        message: `消耗 ${formatNumber(response.cost.reduce((sum, item) => sum + item.amount, 0))} 资源`,
      });
    });

  const research = (def: TechDef) =>
    run(`tech:${def.id}`, async () => {
      const response = await phase5Api.researchTech(def.id);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${def.name} 研习至 Lv.${response.level}`,
        message: `加成 ${response.bonusKind} +${response.bonusValuePct}%`,
      });
    });

  const equipAmulet = (heroId: string, instanceId: string | null) =>
    run(`am:${heroId}`, async () => {
      const response = await phase5Api.equipAmulet(heroId, instanceId);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({ tone: 'success', title: '护符已装备，属性已生效' });
    });

  const deployFairy = (fairyId: string | null) =>
    run(`fy:${fairyId ?? 'none'}`, async () => {
      const response = await phase5Api.deployFairy(fairyId);
      setFairy((prev) => ({ fairyId: response.fairyId, unlockedIds: prev?.unlockedIds ?? [] }));
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: response.fairyId ? '灵兽已上阵' : '已卸下灵兽',
        message: response.aura.length > 0 ? '助战光环已对全队生效' : undefined,
      });
    });

  return (
    <P5Shell title="星灵 · 科技 · 灵兽" subtitle="点亮星座、穿戴护符、研习科技、派遣灵兽助战" tabs={TABS} activeTab={tab} onTab={setTab} onClose={onClose}>
      {tab === 'star' ? (
        catalog === null ? (
          <P5Loading label="正在观星…" />
        ) : (
          <div className="space-y-4">
            {constellations.length > 4 ? (
              <div className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto rounded-2xl border border-white/10 bg-ink-900/50 p-2">
                <button
                  type="button"
                  onClick={() => setSelectedConstellation('ALL')}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    selectedConstellation === 'ALL'
                      ? 'border-gold-300/60 bg-gold-300/15 text-gold-100'
                      : 'border-white/10 bg-ink-950/60 text-mist-300 hover:border-white/25'
                  }`}
                >
                  全部星座 ({constellations.length})
                </button>
                {constellations.map((cName) => (
                  <button
                    key={cName}
                    type="button"
                    onClick={() => setSelectedConstellation(cName)}
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                      selectedConstellation === cName
                        ? 'border-gold-300/60 bg-gold-300/15 text-gold-100'
                        : 'border-white/10 bg-ink-950/60 text-mist-300 hover:border-white/25'
                    }`}
                  >
                    {cName}
                  </button>
                ))}
              </div>
            ) : null}
            {(selectedConstellation === 'ALL' ? constellations : constellations.filter((c) => c === selectedConstellation)).map((name) => {
              const nodes = starDefs.filter((def) => def.constellation === name).sort((a, b) => a.tier - b.tier);
              return (
                <P5Card key={name}>
                  <div className="mb-3 flex items-center justify-between">
                    <div className="text-sm font-bold text-gold-100">{name}</div>
                    <P5Chip>
                      已点亮 {nodes.filter((def) => (techSpirit?.starSpiritNodes?.[def.id] ?? 0) > 0).length} / {nodes.length}
                    </P5Chip>
                  </div>
                  <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {nodes.map((def) => {
                      const level = techSpirit?.starSpiritNodes?.[def.id] ?? 0;
                      const next = def.levels.find((item) => item.level === level + 1);
                      const lit = level > 0;
                      return (
                        <div
                          key={def.id}
                          className={`relative z-10 flex-1 rounded-2xl border p-3 text-center transition ${
                            lit ? 'border-gold-300/60 bg-gold-300/10 shadow-[0_0_24px_rgba(255,216,138,0.18)]' : 'border-white/10 bg-ink-950/70'
                          }`}
                        >
                          <div
                            className={`mx-auto mb-1.5 flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-bold ${
                              lit ? 'border-gold-200 bg-gold-300/30 text-gold-50' : 'border-white/20 bg-ink-900 text-mist-300'
                            }`}
                          >
                            {level > 0 ? level : '·'}
                          </div>
                          <div className="text-xs font-bold text-mist-100">{def.name}</div>
                          <div className="text-[10px] text-mist-300">
                            {level} / {def.maxLevel} 阶
                          </div>
                          <div className="mt-1.5">
                            <AffixChips affixes={def.levels[Math.max(0, (next?.level ?? def.maxLevel)) - 1]?.bonuses ?? []} />
                          </div>
                          <div className="mt-2">
                            <P5Button
                              tone="gold"
                              busy={busy === `ss:${def.id}`}
                              disabled={busy !== null || !next}
                              onClick={() => void activateStar(def)}
                              title={next ? `消耗灵晶 ${next.spiritCost}` : '已满阶'}
                            >
                              {next ? `点亮（${formatNumber(next.spiritCost)} 灵晶）` : '已满阶'}
                            </P5Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </P5Card>
              );
            })}
            {constellations.length === 0 ? <P5Empty>暂无星灵配置。</P5Empty> : null}
          </div>
        )
      ) : null}

      {tab === 'amulet' ? (
        amulets === null ? (
          <P5Loading label="正在打开护符匣…" />
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <P5Card>
              <div className="mb-2 text-xs font-semibold text-gold-200">选择武将</div>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {heroes.map((hero) => (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => setSelectedAmuletHero(hero.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] ${
                      activeHero?.id === hero.id ? 'border-gold-300/70 bg-gold-300/15 text-gold-100' : 'border-white/10 bg-ink-900/60 text-mist-200'
                    }`}
                  >
                    <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                    {hero.name}
                  </button>
                ))}
              </div>
              {activeHero ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-ink-950/50 p-3">
                  <div className="text-xs text-mist-200">
                    当前护符：{activeHero.amuletId ? amuletDefById.get(activeHero.amuletId)?.name ?? activeHero.amuletId : '未装备'}
                  </div>
                  {activeHero.amuletId ? <AffixChips affixes={amuletDefById.get(activeHero.amuletId)?.bonuses ?? []} /> : null}
                  <P5Button tone="ghost" disabled={busy !== null || !activeHero.amuletId} onClick={() => void equipAmulet(activeHero.id, null)}>
                    卸下护符
                  </P5Button>
                </div>
              ) : (
                <P5Empty>暂无武将。</P5Empty>
              )}
            </P5Card>
            <div className="space-y-2">
              {amulets.map((instance) => {
                const def = amuletDefById.get(instance.amuletId);
                const isEquippedByActive = activeHero && instance.equippedHeroId === activeHero.id;
                return (
                  <div key={instance.id} className={`rounded-2xl border p-3 ${qualityTone(def?.quality ?? 'BLUE')}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold">{def?.name ?? instance.amuletId}</div>
                        <div className="text-[11px] opacity-80">
                          {qualityLabel(def?.quality ?? 'BLUE')} · {instance.equippedHeroId ? `已由 ${heroes.find((h) => h.id === instance.equippedHeroId)?.name ?? '其他武将'} 佩戴` : '未佩戴'}
                        </div>
                      </div>
                      {activeHero ? (
                        <P5Button
                          tone="gold"
                          busy={busy === `am:${activeHero.id}`}
                          disabled={busy !== null || isEquippedByActive === true}
                          onClick={() => void equipAmulet(activeHero.id, String(instance.id))}
                        >
                          {isEquippedByActive ? '已装备' : `装备给 ${activeHero.name}`}
                        </P5Button>
                      ) : null}
                    </div>
                    <div className="mt-2">
                      <AffixChips affixes={def?.bonuses ?? []} />
                    </div>
                    {def?.description ? <div className="mt-1.5 text-[11px] opacity-80">{def.description}</div> : null}
                  </div>
                );
              })}
              {amulets.length === 0 ? <P5Empty>尚未拥有护符。</P5Empty> : null}
            </div>
          </div>
        )
      ) : null}

      {tab === 'fairy' ? (
        catalog === null || fairy === null ? (
          <P5Loading label="正在召唤灵兽…" />
        ) : (
          <div className="space-y-3">
            <P5Card className="flex flex-wrap items-center gap-2 text-xs text-mist-200">
              <P5Chip tone="ok">当前助战：{fairyDefs.find((def) => def.id === fairy.fairyId)?.name ?? '未派遣'}</P5Chip>
              <P5Button tone="ghost" disabled={busy !== null || !fairy.fairyId} onClick={() => void deployFairy(null)}>
                卸下灵兽
              </P5Button>
            </P5Card>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {fairyDefs.map((def) => {
                const unlocked = fairy.unlockedIds.includes(def.id);
                const deployed = fairy.fairyId === def.id;
                return (
                  <div key={def.id} className={`rounded-2xl border p-3 ${qualityTone(def.quality)}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-bold">{def.name}</div>
                      <span className="text-[10px] opacity-80">{qualityLabel(def.quality)}</span>
                    </div>
                    <div className="mt-1 text-[11px] opacity-80">{def.description}</div>
                    <div className="mt-2">
                      <AffixChips affixes={def.aura as Affix[]} />
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      {unlocked ? (
                        <P5Button
                          tone="gold"
                          busy={busy === `fy:${def.id}`}
                          disabled={busy !== null || deployed}
                          onClick={() => void deployFairy(def.id)}
                        >
                          {deployed ? '助战中' : '派遣助战'}
                        </P5Button>
                      ) : (
                        <P5Chip tone="warn">需主公 Lv.{def.requiredPlayerLevel} 解锁</P5Chip>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : null}

      {tab === 'tech' ? (
        catalog === null ? (
          <P5Loading label="正在翻阅科技典籍…" />
        ) : (
          <div className="space-y-3">
            {(() => {
              const categories = Array.from(new Set(techDefs.map((def) => def.category)));
              const filteredTechs = techCategory === 'ALL' ? techDefs : techDefs.filter((def) => def.category === techCategory);
              return (
                <>
                  {categories.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTechCategory('ALL')}
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${
                          techCategory === 'ALL'
                            ? 'border-gold-300/60 bg-gold-300/15 text-gold-100'
                            : 'border-white/10 bg-ink-900/60 text-mist-300 hover:border-white/25'
                        }`}
                      >
                        全部 ({techDefs.length})
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setTechCategory(cat)}
                          className={`rounded-full border px-2.5 py-1 text-xs transition ${
                            techCategory === cat
                              ? 'border-gold-300/60 bg-gold-300/15 text-gold-100'
                              : 'border-white/10 bg-ink-900/60 text-mist-300 hover:border-white/25'
                          }`}
                        >
                          {cat} ({techDefs.filter((d) => d.category === cat).length})
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredTechs.map((def) => {
                      const level = techSpirit?.techLevels?.[def.id] ?? 0;
                      const next = def.levels.find((item) => item.level === level + 1);
                      return (
                        <div key={def.id} className="rounded-2xl border border-white/10 bg-ink-900/60 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-bold text-mist-100">{def.name}</div>
                              <div className="text-[11px] text-mist-300">{def.category} · 每级 {def.bonusKind} +{def.valuePerLevel}%</div>
                            </div>
                            <P5Chip tone={level > 0 ? 'ok' : 'muted'}>
                              Lv.{level}/{def.maxLevel}
                            </P5Chip>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                            <div className="h-full rounded-full bg-gradient-to-r from-gold-300 to-gold-100" style={{ width: `${(level / def.maxLevel) * 100}%` }} />
                          </div>
                          {next ? (
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="text-[11px] text-mist-300">
                                下级：铜钱 {formatNumber(next.copperCost)} · 主城 {next.requiredMainHallLevel} 级 · 研习 {next.researchTimeSec}s
                              </div>
                              <P5Button tone="gold" busy={busy === `tech:${def.id}`} disabled={busy !== null} onClick={() => void research(def)}>
                                研习升级
                              </P5Button>
                            </div>
                          ) : (
                            <div className="mt-2 text-[11px] text-emerald-200">已研习至满级</div>
                          )}
                        </div>
                      );
                    })}
                    {filteredTechs.length === 0 ? <P5Empty>暂无科技配置。</P5Empty> : null}
                  </div>
                </>
              );
            })()}
          </div>
        )
      ) : null}

      {tab === 'progression' ? (
        progression === null ? (
          progressionError ? (
            <P5Card className="space-y-2 text-center">
              <div className="text-xs text-rose-300">兵书、升阶与星盘配置加载失败，请重试。</div>
              <P5Button tone="gold" onClick={() => setProgressionRetryTick((n) => n + 1)}>重新加载</P5Button>
            </P5Card>
          ) : (
            <P5Loading label="正在加载原版兵书、武将升阶与神将星盘…" />
          )
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <P5Chip tone="ok">兵书模板 {progression.summary.books} 卷</P5Chip>
              <P5Chip tone="ok">武将升阶卡 {progression.summary.shengjieTemplates} 阶 / {progression.summary.shengjieUpgradeRows} 节点</P5Chip>
              <P5Chip tone="ok">神将星盘 {progression.summary.divineTrees} 树 / {progression.summary.divineStars} 星点</P5Chip>
            </div>
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">原版兵书研读（展示前 12 卷，共 {progression.books.length} 卷）</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {progression.books.slice(0, 12).map((b) => (
                  <div key={b.id} className="rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div className="font-bold text-mist-100">兵书 #{b.origId}</div>
                    <div className="text-mist-300">解锁 Lv.{b.unlockLevel} · 加成 +{b.bonusValue} · 限 {b.generalLimit} 将</div>
                  </div>
                ))}
              </div>
            </P5Card>
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">武将升阶全员共鸣（共 {progression.shengjie.resonances.length} 档）</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {progression.shengjie.resonances.slice(0, 9).map((r) => (
                  <div key={r.id} className="rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div className="font-bold text-mist-100">{r.shengjieLevel} 阶共鸣（需 {r.needCount} 名）</div>
                    <div className="text-emerald-200">{r.statType} +{r.bonusValue}</div>
                  </div>
                ))}
              </div>
            </P5Card>
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">神将星盘（{progression.divineStarBoard.trees.length} 脉 · {progression.divineStarBoard.stars.length} 星点）</div>
              <div className="grid gap-2 sm:grid-cols-3">
                {progression.divineStarBoard.trees.map((t) => (
                  <div key={t.id} className="rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div className="font-bold text-gold-200">星脉 #{t.treeId}</div>
                    <div className="text-mist-300">星点区间 {t.startId} ~ {t.maxId}</div>
                  </div>
                ))}
              </div>
            </P5Card>
          </div>
        )
      ) : null}
    </P5Shell>
  );
}
