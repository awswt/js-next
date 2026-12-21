import { BookOpen, Search } from 'lucide-react';
import type { CodexResponse } from '@js/shared';
import type {
  FactionKey,
  MergedHeroDisplayItem,
} from '../../../assets/hero-visuals';
import { getHeroAvatarUrl } from '../../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../../stores/hero-gender-store';
import { FloatingDrawer } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

export type HeroOwnershipFilter = 'ALL' | 'OWNED' | 'UNOWNED';
export type HeroFactionFilter = 'ALL' | FactionKey;
export type HeroQualityFilter = 'ALL' | 'BLUE' | 'PURPLE' | 'GOLD' | 'RED' | 'GOD';

interface HeroCollectionDrawerProps {
  open: boolean;
  onClose: () => void;
  heroes: readonly MergedHeroDisplayItem[];
  currentTemplateId: string;
  onSelect: (templateId: string) => void;
  ownership: HeroOwnershipFilter;
  onOwnershipChange: (value: HeroOwnershipFilter) => void;
  faction: HeroFactionFilter;
  onFactionChange: (value: HeroFactionFilter) => void;
  quality: HeroQualityFilter;
  onQualityChange: (value: HeroQualityFilter) => void;
  searchText: string;
  onSearchTextChange: (value: string) => void;
  codex: CodexResponse | null;
  ownedCount: number;
  onInspectModel?: () => void;
}

const OWNERSHIP_OPTIONS: readonly { value: HeroOwnershipFilter; label: string }[] = [
  { value: 'ALL', label: '全部' },
  { value: 'OWNED', label: '已拥有' },
  { value: 'UNOWNED', label: '未拥有' },
];

const FACTION_OPTIONS: readonly { value: HeroFactionFilter; label: string }[] = [
  { value: 'ALL', label: '全阵营' },
  { value: 'SHEN', label: '神域' },
  { value: 'SHU', label: '蜀汉' },
  { value: 'WEI', label: '曹魏' },
  { value: 'WU', label: '东吴' },
  { value: 'QUN', label: '群雄' },
];

const QUALITY_OPTIONS: readonly { value: HeroQualityFilter; label: string }[] = [
  { value: 'ALL', label: '全品质' },
  { value: 'BLUE', label: '蓝' },
  { value: 'PURPLE', label: '紫' },
  { value: 'GOLD', label: '金' },
  { value: 'RED', label: '红' },
  { value: 'GOD', label: '神' },
];

const FILTER_BUTTON =
  `inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full px-3 text-[12px] font-semibold transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${FOCUS_RING}`;

export function HeroCollectionDrawer({
  open,
  onClose,
  heroes,
  currentTemplateId,
  onSelect,
  ownership,
  onOwnershipChange,
  faction,
  onFactionChange,
  quality,
  onQualityChange,
  searchText,
  onSearchTextChange,
  codex,
  ownedCount,
  onInspectModel,
}: HeroCollectionDrawerProps) {
  const heroGender = useHeroGenderStore((state) => state.gender);
  const fragmentNameByTemplateId = new Map(
    (codex?.entries ?? []).map((entry) => [entry.templateId, entry.name]),
  );
  const visibleFragments = (codex?.fragments ?? [])
    .filter((fragment) => fragment.quantity > 0)
    .slice(0, 6);

  return (
    <FloatingDrawer
      open={open}
      side="left"
      title="全量图鉴"
      width={360}
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 rounded-full bg-white/[0.05] px-3">
          <Search size={16} className="shrink-0 text-gold-200" aria-hidden="true" />
          <label htmlFor="hero-collection-search" className="sr-only">
            搜索武将名称或称号
          </label>
          <input
            id="hero-collection-search"
            type="text"
            value={searchText}
            onChange={(event) => onSearchTextChange(event.target.value)}
            placeholder="搜索武将名称或称号"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[14px] text-mist-100 outline-none placeholder:text-mist-500"
          />
        </div>

        <div className="scrollbar-none flex gap-1 overflow-x-auto">
          {OWNERSHIP_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={ownership === option.value}
              onClick={() => onOwnershipChange(option.value)}
              className={`${FILTER_BUTTON} ${
                ownership === option.value
                  ? 'bg-gold-300/22 text-gold-100'
                  : 'text-mist-300 hover:bg-white/[0.06]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="scrollbar-none flex gap-1 overflow-x-auto">
          {FACTION_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={faction === option.value}
              onClick={() => onFactionChange(option.value)}
              className={`${FILTER_BUTTON} ${
                faction === option.value
                  ? 'bg-jade-400/18 text-jade-200'
                  : 'text-mist-300 hover:bg-white/[0.06]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="scrollbar-none flex gap-1 overflow-x-auto">
          {QUALITY_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={quality === option.value}
              onClick={() => onQualityChange(option.value)}
              className={`${FILTER_BUTTON} ${
                quality === option.value
                  ? 'bg-gold-300/22 text-gold-100'
                  : 'text-mist-300 hover:bg-white/[0.06]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-white/[0.035] px-3 py-2">
          <div>
            <div className="text-[12px] text-mist-300">已收录武将</div>
            <div className="text-[20px] font-semibold tabular-nums text-gold-100">
              {codex?.ownedCount ?? ownedCount}
              <span className="text-[14px] text-mist-300">
                {' '}
                / {codex?.totalCount ?? heroes.length}
              </span>
            </div>
            <div className="text-[12px] tabular-nums text-jade-300">
              收集度{' '}
              {Math.round(
                ((codex?.ownedCount ?? ownedCount) / Math.max(1, codex?.totalCount ?? heroes.length)) *
                  100,
              )}
              %
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[12px] text-mist-300">图鉴收集加成</div>
            {codex?.activeTier ? (
              <div className="mt-0.5 text-[12px] leading-4 text-jade-200">
                攻 +{(codex.activeTier.atkPct * 100).toFixed(1)}% · 血 +
                {(codex.activeTier.hpPct * 100).toFixed(1)}% · 防 +
                {(codex.activeTier.defPct * 100).toFixed(1)}%
              </div>
            ) : (
              <div className="mt-0.5 text-[12px] leading-4 text-mist-400">
                尚未激活收集加成
              </div>
            )}
            {codex?.nextTier ? (
              <div className="mt-0.5 text-[12px] leading-4 text-gold-200/85">
                下一档 {codex.nextTier.ownedCount} 将（还差{' '}
                {Math.max(0, codex.nextTier.ownedCount - (codex.ownedCount ?? ownedCount))} 将）
              </div>
            ) : codex ? (
              <div className="mt-0.5 text-[12px] leading-4 text-jade-300/80">
                收集加成已全部激活
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-mist-300">
            <BookOpen size={14} className="text-gold-200" aria-hidden="true" />
            当前 {heroes.length} 位
          </span>
          {onInspectModel ? (
            <button
              type="button"
              onClick={onInspectModel}
              className={`min-h-[44px] rounded-full bg-white/[0.06] px-3 text-[12px] font-semibold text-gold-100 hover:bg-white/[0.12] ${FOCUS_RING}`}
            >
              3D 形象品鉴
            </button>
          ) : null}
        </div>

        {visibleFragments.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 px-1">
            {visibleFragments.map((fragment) => (
              <span
                key={fragment.templateId}
                className="text-[12px] text-gold-200/90"
              >
                {fragmentNameByTemplateId.get(fragment.templateId) ?? fragment.templateId} 碎片 ×
                {fragment.quantity}
              </span>
            ))}
          </div>
        ) : null}

        {heroes.length === 0 ? (
          <div className="py-10 text-center text-[14px] text-mist-300">
            没有符合筛选条件的武将
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-x-2 gap-y-3">
            {heroes.map((hero) => {
              const selected = hero.templateId === currentTemplateId;
              const avatarUrl =
                getHeroAvatarUrl(resolveHeroVisualId(hero.templateId, heroGender)) ??
                hero.avatarUrl;
              return (
                <button
                  key={hero.templateId}
                  type="button"
                  data-testid="codex-entry"
                  aria-pressed={selected}
                  onClick={() => onSelect(hero.templateId)}
                  title={`${hero.catalog.name} · ${hero.catalog.title}`}
                  className={`pointer-events-auto flex min-h-[74px] min-w-0 flex-col items-center gap-1 rounded-xl px-1 py-1 text-center active:opacity-75 motion-reduce:active:opacity-100 ${
                    selected ? 'bg-gold-300/16' : 'hover:bg-white/[0.05]'
                  } ${hero.owned ? '' : 'opacity-70'} ${FOCUS_RING}`}
                >
                  <span
                    className="relative flex h-[48px] w-[48px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] text-[14px] font-bold"
                    style={{
                      color: hero.theme.badgeText,
                      background: `radial-gradient(circle at 50% 32%, ${hero.theme.accentHex}45, rgba(10,18,36,0.95))`,
                      boxShadow: selected
                        ? '0 0 0 2px rgba(252,240,207,0.9), 0 0 16px rgba(242,213,143,0.38)'
                        : `inset 0 -3px 0 ${hero.theme.accentHex}88`,
                    }}
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      hero.catalog.name.slice(0, 1)
                    )}
                    {hero.ownedState && hero.owned ? (
                      <span className="absolute right-0 top-0 h-[10px] w-[10px] rounded-bl bg-jade-300" />
                    ) : null}
                  </span>
                  <span className="w-full truncate text-[12px] font-semibold text-mist-100">
                    {hero.catalog.name}
                  </span>
                  <span className="w-full truncate text-[12px] text-mist-400">
                    {hero.owned ? `Lv.${hero.level}` : hero.qualityMeta.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </FloatingDrawer>
  );
}
