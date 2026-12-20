import { useMemo, useState } from 'react';
import { Box, Search, X } from 'lucide-react';
import type { HeroState } from '@js/shared';
import {
  ascensionTierFromStar,
  filterHeroGalleryItems,
  SHOWCASE_DEFAULT_ORDER,
  type HeroGalleryScope,
  type ShowcaseMode,
} from './hero-showcase';
import { buildHeroDisplayList, type MergedHeroDisplayItem } from '../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';
import { FOCUS_RING } from '../lib/styles';
import { HeroAvatar, P5Empty } from '../phase5/kit';
import { HeroShowcaseSlot, HeroVisualModeSwitch, useHeroShowcase } from './HeroVisualShowcase';

/** 全图鉴 395 名武将：头像按钮限制渲染数量，搜索/切范围缩小匹配集，保持首屏流畅。 */
const GALLERY_RENDER_LIMIT = 80;

const SCOPE_OPTIONS: readonly { key: HeroGalleryScope; label: string }[] = [
  { key: 'all', label: '全图鉴' },
  { key: 'owned', label: '已拥有' },
];

export interface HeroModelGalleryProps {
  heroes: readonly HeroState[];
  /** 初始选中的模板 ID（例如从外部直达 hero_gen_1208）；不在当前筛选结果时落到首个匹配项。 */
  initialSelectedId?: string;
  initialScope?: HeroGalleryScope;
  /** 初始请求的展示形态（测试/外部直达用）；不可用时按默认优先级回退。 */
  initialMode?: ShowcaseMode | null;
}

/**
 * 「形象品鉴」图鉴画廊（纯展示）：
 * - 默认列出全图鉴并标注「未拥有 · 图鉴」，可切回「已拥有」；
 * - 同一舞台槽用分段控件在 Live2D / 3D / 2D 间切换，缺失模式禁用；
 * - 只读视觉索引，不写 playerStore、不触发招募/领取/购买。
 */
export function HeroModelGallery({
  heroes,
  initialSelectedId,
  initialScope = 'all',
  initialMode = null,
}: HeroModelGalleryProps) {
  const allItems = useMemo(() => buildHeroDisplayList(heroes), [heroes]);
  const heroGender = useHeroGenderStore((state) => state.gender);
  const [scope, setScope] = useState<HeroGalleryScope>(initialScope);
  const [query, setQuery] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(initialSelectedId ?? null);
  const [requestedMode, setRequestedMode] = useState<ShowcaseMode | null>(initialMode);

  const filteredItems = useMemo(
    () => filterHeroGalleryItems(allItems, scope, query),
    [allItems, scope, query],
  );
  const selected: MergedHeroDisplayItem | null =
    filteredItems.find((item) => item.templateId === selectedTemplateId) ?? filteredItems[0] ?? null;
  const visibleItems = filteredItems.slice(0, GALLERY_RENDER_LIMIT);
  const selectedVisualId = selected ? resolveHeroVisualId(selected.templateId, heroGender) : '';
  const tier = ascensionTierFromStar(selected?.star ?? 1);
  const { plan, selection, resolvedKind, status, handleResolved } = useHeroShowcase(
    selectedVisualId,
    tier,
    requestedMode,
    SHOWCASE_DEFAULT_ORDER,
  );
  const activeMode = resolvedKind && resolvedKind !== 'none' ? resolvedKind : selection.mode;

  const unownedCount = useMemo(() => allItems.filter((item) => !item.owned).length, [allItems]);

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-2">
        <div
          data-testid="model-visual-stage"
          className="relative h-[52vh] min-h-[320px] overflow-hidden rounded-2xl border border-gold-300/25 bg-[radial-gradient(circle_at_50%_30%,rgba(60,80,160,0.6),rgba(8,12,24,0.98))]"
        >
          {selected ? (
            <HeroShowcaseSlot
              heroId={selectedVisualId}
              tier={tier}
              selection={selection}
              alt={selected.catalog.name}
              className="flex h-full w-full items-center justify-center pb-12 pt-10"
              portraitClassName="h-full w-full object-contain"
              onResolved={handleResolved}
            />
          ) : null}

          {selected ? (
            <div className="pointer-events-none absolute left-3 top-3 max-w-[58%] rounded-lg border border-white/12 bg-ink-950/74 px-2.5 py-1.5 backdrop-blur-md">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate font-display text-sm font-black text-gold-100">
                  {selected.catalog.name}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-1.5 py-px text-[10px] font-bold ${selected.qualityMeta.label === 'GOD' ? 'border-gold-300/60 text-gold-200' : 'border-white/20 text-mist-200'}`}
                >
                  {selected.qualityMeta.label}
                </span>
                {selected.owned ? (
                  <span
                    data-testid="model-owned-badge"
                    className="shrink-0 rounded-full border border-jade-300/45 bg-jade-400/15 px-1.5 py-px text-[10px] font-bold text-jade-200"
                  >
                    已拥有
                  </span>
                ) : (
                  <span
                    data-testid="model-unowned-badge"
                    className="shrink-0 rounded-full border border-mist-300/35 bg-ink-950/70 px-1.5 py-px text-[10px] font-bold text-mist-200"
                  >
                    未拥有 · 图鉴
                  </span>
                )}
              </div>
              <div className="truncate text-[11px] text-mist-300">{selected.catalog.title}</div>
            </div>
          ) : null}

          {selected ? (
            <div
              data-testid="model-visual-status"
              data-fell-back={status.fellBack ? 'true' : 'false'}
              className="pointer-events-none absolute right-3 top-3 flex max-w-[38%] items-center gap-1 rounded-lg border border-white/10 bg-ink-950/65 px-2 py-1 text-[10px] text-gold-100"
            >
              <Box size={12} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{status.text}</span>
            </div>
          ) : null}

          {selected ? (
            <div className="absolute inset-x-3 bottom-3 z-20 flex justify-center">
              <HeroVisualModeSwitch
                plan={plan}
                value={activeMode}
                onChange={(mode) => setRequestedMode(mode)}
              />
            </div>
          ) : null}
        </div>

        {selected && !selected.owned ? (
          <p
            data-testid="model-unowned-note"
            className="rounded-lg border border-white/10 bg-ink-900/50 px-2.5 py-1.5 text-[11px] leading-relaxed text-mist-300"
          >
            图鉴预览：仅展示该武将已落盘的视觉资产，不改变拥有状态，也不会触发招募或领取。
          </p>
        ) : null}
      </div>

      <div className="space-y-2 rounded-2xl border border-white/10 bg-ink-900/45 p-2.5">
        <div className="flex items-center gap-1" role="group" aria-label="浏览范围">
          {SCOPE_OPTIONS.map((option) => {
            const active = scope === option.key;
            return (
              <button
                key={option.key}
                type="button"
                data-testid={`gallery-scope-${option.key}`}
                data-scope={option.key}
                aria-pressed={active}
                onClick={() => setScope(option.key)}
                className={`min-h-9 flex-1 rounded-lg border px-2 text-xs font-bold transition-colors ${FOCUS_RING} ${
                  active
                    ? 'border-gold-300/60 bg-gold-300/15 text-gold-100'
                    : 'border-white/10 bg-ink-950/55 text-mist-300 hover:text-mist-100'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <label className="relative flex min-h-10 items-center rounded-lg border border-white/15 bg-ink-950/75 focus-within:border-gold-300/60">
          <Search size={13} className="pointer-events-none absolute left-2.5 text-mist-400" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜武将名 / 称号 / ID"
            aria-label="搜索图鉴武将"
            data-testid="gallery-search-input"
            className="h-full min-h-10 w-full rounded-lg bg-transparent pl-8 pr-8 text-xs text-mist-100 placeholder:text-mist-500 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
              className={`absolute right-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-mist-300 hover:bg-white/10 hover:text-mist-100 ${FOCUS_RING}`}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </label>

        <div className="flex flex-wrap items-center justify-between gap-x-2 text-[10px] leading-relaxed text-mist-400">
          <span data-testid="gallery-count">
            {scope === 'all'
              ? `全图鉴 ${allItems.length} 名（未拥有 ${unownedCount}）· 当前匹配 ${filteredItems.length}`
              : `已拥有 ${allItems.length - unownedCount} 名 · 当前匹配 ${filteredItems.length}`}
          </span>
          {filteredItems.length > GALLERY_RENDER_LIMIT ? (
            <span>仅显示前 {GALLERY_RENDER_LIMIT} 名，可搜索缩小范围</span>
          ) : null}
        </div>

        {filteredItems.length === 0 ? (
          <P5Empty>
            <span data-testid="model-gallery-empty">没有匹配的武将，试试其他关键词或切换「全图鉴」。</span>
          </P5Empty>
        ) : (
          <div
            data-testid="model-gallery-list"
            className="grid max-h-[46vh] min-h-[200px] grid-cols-2 gap-1.5 overflow-y-auto pr-1"
          >
            {visibleItems.map((item) => {
              const active = selected?.templateId === item.templateId;
              return (
                <button
                  key={item.templateId}
                  type="button"
                  data-testid={`gallery-hero-${item.templateId}`}
                  data-owned={item.owned ? 'true' : 'false'}
                  aria-pressed={active}
                  onClick={() => setSelectedTemplateId(item.templateId)}
                  className={`flex min-h-11 min-w-0 items-center gap-2 rounded-xl border p-1.5 text-left text-xs transition-colors ${FOCUS_RING} ${
                    active
                      ? 'border-gold-300/60 bg-gold-300/10'
                      : 'border-white/10 bg-ink-900/50 hover:border-white/20'
                  }`}
                >
                  <HeroAvatar templateId={item.templateId} star={item.star} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      <span className="truncate font-semibold text-mist-100">{item.catalog.name}</span>
                      {!item.owned ? (
                        <span className="shrink-0 rounded border border-mist-300/30 px-1 text-[9px] font-bold text-mist-300">
                          图鉴
                        </span>
                      ) : null}
                    </span>
                    <span className="block truncate text-[10px] text-mist-400">
                      {item.owned ? `Lv.${item.level} · ${item.star}★` : '未拥有'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
