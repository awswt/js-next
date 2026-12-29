import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, UsersRound } from 'lucide-react';
import type { SocialFriendsResponse } from '@js/shared';
import { wp14bSocialEventsApi } from '../../../net/wp14b-social-events-api';
import { SealButton } from '../../kit';
import { useWave7cOverlayStore } from '../../wave7/wave7c-overlay-store';
import { ACTION_BUTTON } from './social-shared';
import { FriendCardView } from './FriendCardView';

export function FriendsSection() {
  const [data, setData] = useState<SocialFriendsResponse | null>(null);
  const [view, setView] = useState<'friends' | 'following' | 'followers' | 'blocked' | 'discover'>(
    'friends',
  );
  const [targetId, setTargetId] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await wp14bSocialEventsApi.friends());
    } catch {
      // http layer already notifies
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = (
    key: string,
    action: () => Promise<void>,
  ): void => {
    if (busyKey) return;
    setBusyKey(key);
    void action()
      .catch(() => undefined)
      .finally(() => {
        setBusyKey(null);
        void load();
      });
  };

  const cards =
    view === 'friends'
      ? data?.friends
      : view === 'following'
        ? data?.following
        : view === 'followers'
          ? data?.followers
          : view === 'blocked'
            ? data?.blocked
            : data?.directory;

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 md:grid-cols-[minmax(270px,0.78fr)_minmax(0,1.22fr)] md:overflow-hidden">
      <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex items-center gap-2">
          <UsersRound size={18} className="text-gold-200" aria-hidden="true" />
          <h3 className="text-[16px] font-semibold text-gold-100">好友与关系</h3>
        </div>
        {data ? (
          <p className="mt-1 text-[12px] text-mist-300">
            声望 {data.self.reputation} · 好友 {data.friends.length} · 今日拜访 {data.daily.visits} · 送花{' '}
            {data.daily.flowersSent} · 收到协助 {data.daily.assistsReceived}
          </p>
        ) : (
          <p className="mt-1 text-[12px] text-mist-300">正在读取社交关系…</p>
        )}
        <div className="mt-3 flex gap-2">
          <input
            value={targetId}
            onChange={(event) => setTargetId(event.target.value.trim())}
            placeholder="输入玩家 ID 关注"
            className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-gold-300/20 bg-white/[0.04] px-3 text-[13px] text-mist-100 outline-none placeholder:text-mist-500 focus:border-gold-200/70"
          />
          <button
            type="button"
            className={ACTION_BUTTON}
            disabled={targetId.length === 0 || busyKey !== null}
            onClick={() =>
              runAction('follow-manual', async () => {
                await wp14bSocialEventsApi.follow(targetId);
                setTargetId('');
              })
            }
          >
            关注
          </button>
          {/* ref: T7-C2 3264 行：输入玩家 ID 后「查看该玩家」入口 */}
          <button
            type="button"
            data-testid="wp14b-friend-inspect-target"
            className={ACTION_BUTTON}
            disabled={targetId.length === 0}
            onClick={() => useWave7cOverlayStore.getState().openInspect(targetId)}
          >
            查看该玩家
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {(
            [
              ['friends', `好友 ${data?.friends.length ?? 0}`],
              ['following', `关注 ${data?.following.length ?? 0}`],
              ['followers', `粉丝 ${data?.followers.length ?? 0}`],
              ['blocked', `黑名单 ${data?.blocked.length ?? 0}`],
              ['discover', '发现玩家'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`${ACTION_BUTTON} ${view === key ? 'border-gold-200 bg-gold-300/15 text-gold-100' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <h4 className="text-[13px] font-semibold text-gold-200">好友动态</h4>
          <div className="mt-1 space-y-1.5">
            {(data?.events ?? []).slice(0, 6).map((event, index) => (
              <p
                key={`${event.createdAt}-${index}`}
                className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[12px] text-mist-300"
              >
                {event.message}
              </p>
            ))}
            {(!data || data.events.length === 0) && (
              <p className="text-[12px] text-mist-400">暂无好友动态。</p>
            )}
          </div>
          <h4 className="mt-3 text-[13px] font-semibold text-gold-200">最近送花</h4>
          <div className="mt-1 space-y-1.5">
            {(data?.recentFlowers ?? []).slice(0, 5).map((gift) => (
              <p key={gift.id} className="text-[12px] text-mist-300">
                {gift.senderName} → {gift.targetName}：{gift.count} 朵（声望 +{gift.reputation}）
              </p>
            ))}
          </div>
        </div>
      </section>

      <section className="flex min-h-0 flex-col rounded-2xl border border-gold-300/15 bg-ink-950/35 p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[16px] font-semibold text-gold-100">
            {view === 'friends'
              ? '我的好友'
              : view === 'following'
                ? '我的关注'
                : view === 'followers'
                  ? '关注我的玩家'
                  : view === 'blocked'
                    ? '黑名单'
                    : '发现玩家'}
          </h3>
          <SealButton variant="secondary" onClick={() => void load()} className="px-3">
            <RefreshCw size={14} aria-hidden="true" />
            刷新
          </SealButton>
        </div>
        <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {(cards ?? []).map((card) => (
            <FriendCardView key={card.playerId} card={card} busyKey={busyKey} onAction={runAction} />
          ))}
          {data && (cards?.length ?? 0) === 0 ? (
            <p className="rounded-xl border border-dashed border-gold-300/20 p-5 text-center text-[13px] text-mist-300">
              当前列表为空。关注玩家 ID 或等待对方回关后成为好友。
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
