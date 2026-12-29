import { Eye, Heart, UserPlus } from 'lucide-react';
import type { Wp14bFriendCard } from '@js/shared';
import { useUiStore } from '../../../stores/ui-store';
import { wp14bSocialEventsApi } from '../../../net/wp14b-social-events-api';
import { openCapitalFriendAssistModal } from '../capital/capital-monsters-bus';
import { useWave7cOverlayStore } from '../../wave7/wave7c-overlay-store';
import { ACTION_BUTTON, CHIP, refreshAfterPlayerState } from './social-shared';

export function FriendCardView({
  card,
  busyKey,
  onAction,
}: {
  card: Wp14bFriendCard;
  busyKey: string | null;
  onAction: (key: string, action: () => Promise<void>) => void;
}) {
  const actionId = (name: string) => `${name}:${card.playerId}`;
  const disabled = busyKey !== null;
  return (
    <article
      className="rounded-xl border border-gold-300/15 bg-ink-950/35 p-3"
      data-testid={`wp14b-friend-${card.playerId}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-[14px] font-semibold text-gold-100">{card.name}</h4>
          <p className="mt-0.5 text-[12px] text-mist-300">
            Lv.{card.level} · 声望 {card.reputation} · 战力 {card.combatPower}
          </p>
        </div>
        <span className={CHIP}>{card.friend ? '好友' : card.online ? '在线' : '离线'}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {/* ref: T7-C2 3264 行：好友/玩家卡上「查看详情」入口，打开只读详情弹窗 */}
        <button
          type="button"
          data-testid={`wp14b-friend-inspect-${card.playerId}`}
          onClick={() => useWave7cOverlayStore.getState().openInspect(card.playerId, card.name)}
          className={ACTION_BUTTON}
        >
          <Eye size={14} aria-hidden="true" />
          查看详情
        </button>
        {card.friend ? (
          <>
            {([1, 9, 99] as const).map((count) => (
              <button
                key={count}
                type="button"
                disabled={disabled}
                onClick={() =>
                  onAction(actionId(`flower${count}`), async () => {
                    const result = await wp14bSocialEventsApi.sendFlower({
                      targetPlayerId: card.playerId,
                      count,
                    });
                    refreshAfterPlayerState(result);
                    useUiStore.getState().pushToast({
                      tone: 'reward',
                      title: `送出 ${count} 朵玫瑰`,
                      message: result.broadcast.message,
                    });
                  })
                }
                className={ACTION_BUTTON}
              >
                <Heart size={14} aria-hidden="true" />
                送{count}朵
              </button>
            ))}
            {(
              [
                [
                  'visit',
                  '拜访',
                  async () => {
                    refreshAfterPlayerState(await wp14bSocialEventsApi.visit(card.playerId));
                  },
                ],
                [
                  'assist-monster',
                  '助战小妖',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'MONSTER',
                      }),
                    );
                  },
                ],
                [
                  'assist-elite',
                  '助战老妖',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'ELITE',
                      }),
                    );
                  },
                ],
                [
                  'assist-demon',
                  '助战魔头',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'DEMON',
                      }),
                    );
                  },
                ],
                [
                  'assist-mutant',
                  '助战魔王',
                  async () => {
                    refreshAfterPlayerState(
                      await wp14bSocialEventsApi.assist({
                        targetPlayerId: card.playerId,
                        kind: 'MUTANT',
                      }),
                    );
                  },
                ],
                [
                  'stamina',
                  '送体力',
                  async () => {
                    refreshAfterPlayerState(await wp14bSocialEventsApi.giftStamina(card.playerId));
                  },
                ],
              ] as Array<[string, string, () => Promise<void>]>
            ).map(([key, label, action]) => (
              <button
                key={key}
                type="button"
                disabled={disabled}
                onClick={() => onAction(actionId(key), action)}
                className={ACTION_BUTTON}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              data-testid={`wp14b-friend-capital-assist-${card.playerId}`}
              onClick={() => openCapitalFriendAssistModal(card.playerId, card.name)}
              className={ACTION_BUTTON}
            >
              助战主城
            </button>
          </>
        ) : null}
        {!card.following && !card.blocked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('follow'), async () => {
                await wp14bSocialEventsApi.follow(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            <UserPlus size={14} aria-hidden="true" />
            关注
          </button>
        ) : null}
        {card.following ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('unfollow'), async () => {
                await wp14bSocialEventsApi.unfollow(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            取消关注
          </button>
        ) : null}
        {card.blocked ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('unblock'), async () => {
                await wp14bSocialEventsApi.unblock(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            解除屏蔽
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onAction(actionId('block'), async () => {
                await wp14bSocialEventsApi.block(card.playerId);
              })
            }
            className={ACTION_BUTTON}
          >
            屏蔽
          </button>
        )}
        {busyKey?.includes(card.playerId) ? (
          <span className="inline-flex min-h-[44px] items-center text-[12px] text-gold-200">处理中…</span>
        ) : null}
      </div>
    </article>
  );
}
