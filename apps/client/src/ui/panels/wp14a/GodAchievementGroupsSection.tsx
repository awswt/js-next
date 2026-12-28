import type {
  Wp14aGodAchievementGroupView,
  Wp14aGodAchievementTierState,
} from '@js/shared';
import { SealButton } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

export const TIER_STATE_LABEL: Record<Wp14aGodAchievementTierState, string> = {
  ACTIVATED: '已激活',
  READY: '可激活',
  LOCKED_PREV: '前阶未激活',
  LOCKED_LEVEL: '等级未达标',
};

function groupTierClass(state: Wp14aGodAchievementTierState): string {
  if (state === 'ACTIVATED') return 'border-jade-300/40 bg-jade-300/10 text-jade-200';
  if (state === 'READY') return 'border-gold-300/50 bg-gold-300/15 text-gold-100';
  return 'border-white/10 bg-white/[0.03] text-mist-400';
}

/** 分组筛选：all=全部 216 条归属分组；ready=当前存在可激活下一阶的分组（红点列表）。 */
export function filterGodAchievementGroups(
  groups: readonly Wp14aGodAchievementGroupView[],
  filter: 'all' | 'ready',
): Wp14aGodAchievementGroupView[] {
  return filter === 'ready' ? groups.filter((g) => g.canActivate) : [...groups];
}

export interface GodAchievementGroupsSectionProps {
  groups: readonly Wp14aGodAchievementGroupView[];
  readyCount: number;
  groupFilter: 'all' | 'ready';
  busyKey: string | null;
  onGroupFilterChange: (filter: 'all' | 'ready') => void;
  onActivate: (group: Wp14aGodAchievementGroupView) => void;
}

/**
 * T6A-8 封神榜成就分组视图（原版 CSGodListChengJiuActive_0x81D(group) 逐阶激活，不可跳阶）。
 * 纯展示组件，便于无 DOM 单测直接 renderToStaticMarkup 断言四态与红点。
 */
export function GodAchievementGroupsSection({
  groups,
  readyCount,
  groupFilter,
  busyKey,
  onGroupFilterChange,
  onActivate,
}: GodAchievementGroupsSectionProps) {
  const visibleGroups = filterGodAchievementGroups(groups, groupFilter);
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[12px] text-mist-400">
          按原版分组逐阶激活，不可跳阶；组内神格槽最低等级达标即可一键激活
        </span>
        <div className="flex shrink-0 gap-1">
          <button
            type="button"
            onClick={() => onGroupFilterChange('all')}
            className={`min-h-[32px] rounded-full px-2.5 text-[12px] ${
              groupFilter === 'all' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
            } ${FOCUS_RING}`}
          >
            全部分组
          </button>
          <button
            type="button"
            data-testid="god-group-filter-ready"
            onClick={() => onGroupFilterChange('ready')}
            className={`min-h-[32px] rounded-full px-2.5 text-[12px] ${
              groupFilter === 'ready' ? 'bg-gold-300/20 text-gold-100' : 'text-mist-300'
            } ${FOCUS_RING}`}
          >
            可激活{readyCount > 0 ? `（${readyCount}）` : ''}
          </button>
        </div>
      </div>
      <div className="thin-scroll max-h-[560px] space-y-2 overflow-y-auto pr-1">
        {visibleGroups.length === 0 ? (
          <p className="rounded-[16px] border border-white/10 bg-white/[0.03] p-3 text-[12px] text-mist-400">
            {groupFilter === 'ready'
              ? '当前没有满足激活条件的分组，可提升组内神格槽等级后再来。'
              : '暂无神格成就分组数据。'}
          </p>
        ) : (
          visibleGroups.map((group) => {
            const nextTier = group.tiers.find((t) => t.state !== 'ACTIVATED');
            return (
              <article
                key={group.group}
                data-testid={`god-achievement-group-${group.group}`}
                className={`rounded-[14px] border p-3 ${
                  group.canActivate
                    ? 'border-gold-300/45 bg-gold-300/[0.07]'
                    : 'border-white/10 bg-white/[0.03]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
                      <span>第 {group.group} 组</span>
                      {group.canActivate ? (
                        <span
                          aria-label="可激活红点"
                          className="inline-block h-2 w-2 rounded-full bg-cinnabar-400"
                        />
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[12px] text-mist-300">
                      已激活 {group.level}/{group.maxLevel} 阶 · 组内槽位最低 Lv.
                      {group.minSlotLevel}
                      {group.nextNeedLevel !== null
                        ? ` / 下一阶需 Lv.${group.nextNeedLevel}`
                        : ' · 已满阶'}
                    </div>
                  </div>
                  <SealButton
                    variant={group.canActivate ? 'primary' : 'secondary'}
                    loading={busyKey === `group-ach:${group.group}`}
                    disabled={busyKey !== null || !group.canActivate}
                    onClick={() => onActivate(group)}
                    className="min-h-[40px] shrink-0 px-3 text-[12px]"
                  >
                    {group.canActivate && nextTier
                      ? `激活第 ${nextTier.index} 阶`
                      : nextTier
                        ? TIER_STATE_LABEL[nextTier.state]
                        : '已全部激活'}
                  </SealButton>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {group.tiers.map((tier) => (
                    <span
                      key={tier.index}
                      title={`第 ${tier.index} 阶：需组内槽位最低 Lv.${tier.needLevel}，含 ${tier.achievementIds.length} 条成就（${TIER_STATE_LABEL[tier.state]}）`}
                      className={`rounded-full border px-2 py-0.5 text-[12px] ${groupTierClass(tier.state)}`}
                    >
                      {tier.index}阶·Lv.{tier.needLevel}·{TIER_STATE_LABEL[tier.state]}
                    </span>
                  ))}
                </div>
              </article>
            );
          })
        )}
      </div>
    </>
  );
}
