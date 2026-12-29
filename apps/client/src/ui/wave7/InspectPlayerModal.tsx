/**
 * T7-C2 63 好友详情/装备/成就只读查看弹窗（5 页签懒加载 + 缓存 + 中文错误重试）。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 6. 弹窗组件 3200-3237 行
 * 字段全部来自服务端只读接口，绝不展示 playerId / userId / 裸 ID。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  InspectGeneralsResponse,
  InspectHonorResponse,
  InspectOverviewResponse,
  InspectSpiritTechResponse,
} from '@js/shared';
import { wave7InspectApi } from '../../net/wave7-inspect-api';
import { formatDateTime } from '../../lib/format';
import { FOCUS_RING } from '../lib/styles';
import { Wave7Dialog } from './Wave7Dialog';

type TabKey = 'overview' | 'generals' | 'star-tech' | 'spirit' | 'honor';

// ref: 任务卡 3202-3209 行：5 个页签按钮（固定 testid + 中文文案 + 44px 触控目标）
const TABS: ReadonlyArray<{ key: TabKey; label: string }> = [
  { key: 'overview', label: '总览' },
  { key: 'generals', label: '武将装备' },
  { key: 'star-tech', label: '星灵科技' },
  { key: 'spirit', label: '灵兽' },
  { key: 'honor', label: '称号' },
];

interface InspectPlayerModalProps {
  readonly playerId: string;
  readonly initialName: string;
  readonly onClose: () => void;
}

interface LazyResource<T> {
  data: T | null;
  loading: boolean;
  error: boolean;
  retry: () => void;
}

/** 首次激活时拉取一次并缓存；失败后由「重试」按 nonce 重新触发。 */
function useLazyResource<T>(enabled: boolean, loader: () => Promise<T>): LazyResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [nonce, setNonce] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (!enabled || data !== null) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    loaderRef.current().then(
      (result) => {
        if (cancelled) return;
        setData(result);
        setLoading(false);
      },
      () => {
        if (cancelled) return;
        setError(true);
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, data, nonce]);

  const retry = useCallback(() => {
    setError(false);
    setNonce((value) => value + 1);
  }, []);

  return { data, loading, error, retry };
}

function qualityBadgeClass(quality?: string): string {
  switch (quality) {
    case 'BLUE':
      return 'border-sky-300/40 bg-sky-400/15 text-sky-100';
    case 'PURPLE':
      return 'border-violet-300/40 bg-violet-400/15 text-violet-100';
    case 'GOLD':
      return 'border-amber-300/50 bg-amber-400/15 text-amber-100';
    case 'GOD':
    case 'RED':
      return 'border-rose-300/50 bg-rose-400/15 text-rose-100';
    default:
      return 'border-white/15 bg-white/5 text-mist-200';
  }
}

function ResourceState({
  loading,
  error,
  retry,
  children,
}: {
  readonly loading: boolean;
  readonly error: boolean;
  readonly retry: () => void;
  readonly children: ReactNode;
}) {
  if (loading) {
    return (
      <p data-testid="wave7-inspect-loading" className="py-6 text-center text-[13px] text-mist-300">
        加载中…
      </p>
    );
  }
  if (error) {
    return (
      <div data-testid="wave7-inspect-error" className="flex flex-col items-center gap-3 py-6 text-center">
        <p className="text-[13px] text-rose-200">暂时无法查看该玩家详情，请稍后再试</p>
        <button
          type="button"
          data-testid="wave7-inspect-retry"
          onClick={retry}
          className={`min-h-[44px] rounded-xl border border-gold-300/40 bg-gold-300/10 px-4 text-[13px] text-gold-100 hover:bg-gold-300/20 ${FOCUS_RING}`}
        >
          重试
        </button>
      </div>
    );
  }
  return <>{children}</>;
}

function OverviewPane({ data }: { readonly data: InspectOverviewResponse }) {
  return (
    <div data-testid="wave7-inspect-overview" className="space-y-3">
      <section className="rounded-xl border border-gold-300/20 bg-ink-950/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-bold text-gold-100">{data.name}</h3>
            <p className="mt-0.5 text-[12px] text-mist-300">
              Lv.{data.level} · 战力 {data.combatPower}
            </p>
          </div>
          {data.activeTitle ? (
            <span
              data-testid="wave7-inspect-active-title"
              className="inline-flex min-h-[28px] items-center rounded-full border border-amber-300/60 bg-amber-400/15 px-3 text-[12px] font-semibold text-amber-100"
            >
              {data.activeTitle.name}
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-[12px] text-mist-200">
          竞技排名：{data.arenaRank > 0 ? `第 ${data.arenaRank} 名` : '未入榜'} · 乱斗排名：
          {data.brawlRank > 0 ? `第 ${data.brawlRank} 名` : '未上榜'}
        </p>
        <p className="mt-1 text-[12px] text-mist-200">
          蓝品武将 {data.heroCounts.blue} · 紫品武将 {data.heroCounts.purple} · 金/神武将 {data.heroCounts.orange} ·
          总计 {data.heroCounts.total}
        </p>
        <p className="mt-1 text-[12px] text-mist-200">出战阵型：{data.formationName}</p>
        <p className="mt-1 text-[12px] text-mist-200">
          灵兽：
          {data.spiritSummary.unlocked
            ? `${data.spiritSummary.name}（${data.spiritSummary.tier} 阶 · Lv.${data.spiritSummary.level}）`
            : '未契约灵兽'}{' '}
          · 星灵科技总等级 {data.startech}
        </p>
      </section>

      <section>
        <h4 className="text-[13px] font-semibold text-gold-200">上阵武将</h4>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {data.formationHeroes.map((hero) => (
            <div
              key={hero.heroRowId}
              data-testid={`wave7-inspect-formation-${hero.heroRowId}`}
              className="rounded-xl border border-gold-300/15 bg-white/[0.03] p-2.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[13px] font-semibold text-mist-100">{hero.name}</span>
                <span
                  className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[11px] ${qualityBadgeClass(
                    hero.qualityLabel === '神品'
                      ? 'GOD'
                      : hero.qualityLabel === '金品'
                        ? 'GOLD'
                        : hero.qualityLabel === '紫品'
                          ? 'PURPLE'
                          : hero.qualityLabel === '蓝品'
                            ? 'BLUE'
                            : 'UNKNOWN',
                  )}`}
                >
                  {hero.qualityLabel}
                </span>
              </div>
              <p className="mt-1 text-[12px] text-mist-300">
                Lv.{hero.level} · {hero.star} 星
              </p>
              <p className="mt-1 text-[11px] text-mist-300">
                生命 {Math.round(hero.maxHp)} · 攻击 {Math.round(hero.atk)} · 防御 {Math.round(hero.def)} · 速度{' '}
                {Math.round(hero.speed)}
              </p>
            </div>
          ))}
          {data.formationHeroes.length === 0 ? (
            <p className="text-[12px] text-mist-400">暂未上阵武将</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function GeneralsPane({ data }: { readonly data: InspectGeneralsResponse }) {
  return (
    <div data-testid="wave7-inspect-generals" className="space-y-3">
      <p className="text-[12px] text-mist-300">
        出战阵型：{data.formationName} · 仅展示该玩家当前养成与穿戴情况
      </p>
      {data.heroes.map((hero) => (
        <article
          key={hero.heroRowId}
          data-testid={`wave7-inspect-hero-${hero.heroRowId}`}
          className="rounded-xl border border-gold-300/15 bg-white/[0.03] p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gold-300/30 bg-gold-300/10 text-[14px] font-bold text-gold-100">
                {hero.name.slice(0, 1)}
              </span>
              <div className="min-w-0">
                <h4 className="flex flex-wrap items-center gap-1.5 text-[13px] font-semibold text-mist-100">
                  <span className="truncate">{hero.name}</span>
                  <span
                    className={`rounded-full border px-1.5 py-0.5 text-[11px] ${qualityBadgeClass(hero.quality)}`}
                  >
                    {hero.qualityLabel}
                  </span>
                </h4>
                <p className="mt-0.5 text-[12px] text-mist-300">
                  Lv.{hero.level} · {hero.star} 星
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2 py-0.5 text-[11px] ${
                hero.deployed
                  ? 'border-emerald-300/40 bg-emerald-400/15 text-emerald-100'
                  : 'border-white/15 bg-white/5 text-mist-300'
              }`}
            >
              {hero.deployed ? '已上阵' : '未上阵'}
            </span>
          </div>

          {hero.deployed ? (
            <p className="mt-2 text-[12px] text-mist-200">
              生命 {Math.round(hero.maxHp)} · 攻击 {Math.round(hero.atk)} · 防御 {Math.round(hero.def)} · 速度{' '}
              {Math.round(hero.speed)}
            </p>
          ) : null}

          {hero.equipment.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {hero.equipment.map((item) => (
                <li key={item.id} className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[12px] text-mist-200">
                  装备：{item.name}（{item.slotText}）· {item.qualityText} · {item.enhanceText}
                </li>
              ))}
            </ul>
          ) : null}

          {hero.amulets.length > 0 ? (
            <div className="mt-2 space-y-1.5">
              {hero.amulets.map((amulet) => (
                <div key={amulet.id} className="rounded-lg bg-white/[0.04] px-2 py-1.5">
                  <p className="text-[12px] text-mist-200">
                    护符：{amulet.name} · {amulet.qualityText} · {amulet.rankText}
                  </p>
                  {amulet.gems.length > 0 ? (
                    <ul className="mt-1 space-y-1 pl-3">
                      {amulet.gems.map((gem) => (
                        <li key={gem.id} className="text-[12px] text-mist-300">
                          宝石：{gem.name}（{gem.levelText}）· {gem.qualityText}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {hero.runes.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {hero.runes.map((rune) => (
                <li key={rune.id} className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[12px] text-mist-200">
                  符文：{rune.name} · {rune.levelText}
                </li>
              ))}
            </ul>
          ) : null}

          {!hero.deployed && hero.equipment.length === 0 && hero.amulets.length === 0 && hero.runes.length === 0 ? (
            <p className="mt-2 text-[12px] text-mist-400">暂无穿戴装备</p>
          ) : null}
        </article>
      ))}
      {data.heroes.length === 0 ? <p className="text-[12px] text-mist-400">该玩家暂无武将</p> : null}
    </div>
  );
}

function StarTechPane({ data }: { readonly data: InspectSpiritTechResponse }) {
  return (
    <div data-testid="wave7-inspect-star-tech" className="space-y-4">
      <section>
        <h4 className="text-[13px] font-semibold text-gold-200">科技研习</h4>
        {data.techTree.length === 0 ? (
          <p className="mt-2 text-[12px] text-mist-400">该玩家尚未研习科技</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {data.techTree.map((node, index) => (
              <li
                key={node.techId}
                data-testid={`wave7-inspect-tech-${index}`}
                className="rounded-lg border border-gold-300/15 bg-white/[0.03] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] text-mist-100">{node.name}</span>
                  <span className="text-[12px] text-gold-200">{node.level} 级</span>
                </div>
                <div className="mt-1.5 h-1.5 rounded-full bg-white/10">
                  <div
                    className="h-1.5 rounded-full bg-gold-300"
                    style={{ width: `${Math.min(100, Math.max(0, node.level * 5))}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4 className="text-[13px] font-semibold text-gold-200">星灵星座</h4>
        {data.starSpiritNodes.length === 0 ? (
          <p className="mt-2 text-[12px] text-mist-400">该玩家尚未激活星灵</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {data.starSpiritNodes.map((node, index) => (
              <li
                key={node.nodeId}
                data-testid={`wave7-inspect-star-${index}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-gold-300/15 bg-white/[0.03] px-2.5 py-2"
              >
                <span className="text-[12px] text-mist-100">{node.name}</span>
                <span className="text-[12px] text-gold-200">{node.level} 级</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SpiritPane({ data }: { readonly data: InspectSpiritTechResponse }) {
  if (!data.spirit.unlocked) {
    return (
      <div data-testid="wave7-inspect-spirit" className="py-3">
        <p className="text-[13px] text-mist-300">该玩家尚未契约出战灵兽</p>
      </div>
    );
  }
  return (
    <div data-testid="wave7-inspect-spirit" className="space-y-3">
      <section className="rounded-xl border border-gold-300/20 bg-ink-950/40 p-3">
        <h4 className="text-[15px] font-bold text-gold-100">{data.spirit.name}</h4>
        <p className="mt-1 text-[12px] text-mist-300">
          {data.spirit.tier} 阶 · Lv.{data.spirit.level} · 经验 {data.spirit.exp}
        </p>
      </section>
      <section>
        <h4 className="text-[13px] font-semibold text-gold-200">已装配技能</h4>
        {data.spirit.skills.length === 0 ? (
          <p className="mt-2 text-[12px] text-mist-400">暂无已装配技能</p>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {data.spirit.skills.map((skill) => (
              <div
                key={skill.slotIndex}
                data-testid={`wave7-inspect-skill-${skill.slotIndex}`}
                className="rounded-lg border border-gold-300/15 bg-white/[0.03] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-mist-100">{skill.name}</span>
                  <span className="rounded-full border border-violet-300/40 bg-violet-400/15 px-1.5 py-0.5 text-[11px] text-violet-100">
                    {skill.qualityText}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-mist-300">{skill.typeLabel}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function HonorPane({ data }: { readonly data: InspectHonorResponse }) {
  return (
    <div data-testid="wave7-inspect-honor" className="space-y-3">
      <p className="text-[13px] text-mist-100">
        当前佩戴称号：{data.activeTitle ? data.activeTitle.name : '未佩戴'}
      </p>
      {data.titles.length === 0 ? (
        <p className="text-[12px] text-mist-400">该玩家暂无称号</p>
      ) : (
        data.titles.map((title) => (
          <article
            key={title.titleId}
            data-testid={`wave7-inspect-title-${title.titleId}`}
            className={`rounded-xl border p-3 ${
              title.equipped
                ? 'border-amber-300/60 bg-amber-400/10'
                : 'border-violet-300/30 bg-violet-400/5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[13px] font-semibold text-amber-100">{title.name}</h4>
              {title.equipped ? (
                <span className="rounded-full border border-amber-300/60 bg-amber-400/20 px-2 py-0.5 text-[11px] text-amber-100">
                  佩戴中
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[12px] text-mist-200">{title.desc}</p>
            <p className="mt-1 text-[12px] text-mist-400">
              获得时间：{formatDateTime(title.claimedAt)}
              {title.timeLimitSec > 0 ? ` · 有效期 ${Math.round(title.timeLimitSec / 86400)} 天` : ''}
            </p>
          </article>
        ))
      )}
    </div>
  );
}

export function InspectPlayerModal({ playerId, initialName, onClose }: InspectPlayerModalProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  // ref: 任务卡 3210-3214 行：按页签懒加载，spirit 与 star-tech 共享一次 spirit-tech 拉取
  const overview = useLazyResource(activeTab === 'overview', () => wave7InspectApi.overview(playerId));
  const generals = useLazyResource(activeTab === 'generals', () => wave7InspectApi.generals(playerId));
  const spiritTech = useLazyResource(
    activeTab === 'star-tech' || activeTab === 'spirit',
    () => wave7InspectApi.spiritTech(playerId),
  );
  const honor = useLazyResource(activeTab === 'honor', () => wave7InspectApi.honor(playerId));

  // ref: 任务卡 3201 行：初始标题用传入昵称，拉到 overview 后改用「{name} 的名帖」
  const title = useMemo(() => {
    if (overview.data) return `${overview.data.name} 的名帖`;
    if (initialName) return `${initialName} 的详情`;
    return '玩家详情';
  }, [overview.data, initialName]);

  return (
    <Wave7Dialog title={title} testId="wave7-inspect-modal" onClose={onClose} wide>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="玩家详情页签">
        {TABS.map((tab) => {
          const selected = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`wave7-inspect-tab-${tab.key}`}
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[44px] rounded-xl border px-3 text-[13px] font-medium ${
                selected
                  ? 'border-gold-200 bg-gold-300/15 text-gold-100'
                  : 'border-white/15 bg-white/5 text-mist-200 hover:bg-white/10'
              } ${FOCUS_RING}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="mt-3">
        {activeTab === 'overview' ? (
          <ResourceState loading={overview.loading} error={overview.error} retry={overview.retry}>
            {overview.data ? <OverviewPane data={overview.data} /> : null}
          </ResourceState>
        ) : null}
        {activeTab === 'generals' ? (
          <ResourceState loading={generals.loading} error={generals.error} retry={generals.retry}>
            {generals.data ? <GeneralsPane data={generals.data} /> : null}
          </ResourceState>
        ) : null}
        {activeTab === 'star-tech' ? (
          <ResourceState loading={spiritTech.loading} error={spiritTech.error} retry={spiritTech.retry}>
            {spiritTech.data ? <StarTechPane data={spiritTech.data} /> : null}
          </ResourceState>
        ) : null}
        {activeTab === 'spirit' ? (
          <ResourceState loading={spiritTech.loading} error={spiritTech.error} retry={spiritTech.retry}>
            {spiritTech.data ? <SpiritPane data={spiritTech.data} /> : null}
          </ResourceState>
        ) : null}
        {activeTab === 'honor' ? (
          <ResourceState loading={honor.loading} error={honor.error} retry={honor.retry}>
            {honor.data ? <HonorPane data={honor.data} /> : null}
          </ResourceState>
        ) : null}
      </div>
    </Wave7Dialog>
  );
}
