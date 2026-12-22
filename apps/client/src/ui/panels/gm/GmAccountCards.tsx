import { ShieldAlert, Wand2 } from 'lucide-react';
import type { PlayerProfile } from '@js/shared';
import { P5Card, P5Chip } from '../../phase5/kit';
import { RESOURCE_META, formatCount } from './gm-utils';

const PLAYER_SNAPSHOT_RESOURCES = ['copper', 'gold', 'spirit', 'stamina', 'friendship'] as const;

export function GmAccountCards({ player }: { player: PlayerProfile | null }) {
  return (
    <div className="grid gap-3 lg:grid-cols-[1.15fr_1fr]">
      <P5Card className="border-gold-300/25">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
            <Wand2 size={16} aria-hidden="true" />
            当前账号快照
          </div>
          <P5Chip tone="ok">GM 已开启</P5Chip>
        </div>
        {player ? (
          <>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-display text-xl font-bold text-mist-50">{player.name}</span>
              <span className="rounded-full border border-gold-300/35 bg-gold-400/10 px-2 py-0.5 text-[11px] font-semibold text-gold-200">
                Lv.{player.level}
              </span>
              <span className="text-[11px] text-mist-400">
                经验 {formatCount(player.exp)} · 最大体力 {formatCount(player.maxStamina)}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {PLAYER_SNAPSHOT_RESOURCES.map((key) => {
                const meta = RESOURCE_META[key];
                const Icon = meta.icon;
                return (
                  <div key={key} className="rounded-xl border border-white/10 bg-ink-950/45 px-2.5 py-2">
                    <div className="flex items-center gap-1 text-[10px] text-mist-400">
                      <Icon size={12} aria-hidden="true" />
                      {meta.label}
                    </div>
                    <div
                      className="tabular mt-1 truncate text-sm font-semibold text-mist-50"
                      title={String(player[key])}
                    >
                      {formatCount(player[key])}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-mist-500">
              以上为玩家快照投影；每次 GM 指令成功后用服务端返回的最新 playerState 覆盖本页数值。
            </p>
          </>
        ) : (
          <p className="mt-3 text-xs text-mist-400">尚未读取到玩家快照，请稍候或先在主城完成加载。</p>
        )}
      </P5Card>

      <P5Card>
        <div className="flex items-center gap-2 text-sm font-semibold text-gold-100">
          <ShieldAlert size={16} aria-hidden="true" />
          调试范围说明
        </div>
        <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-mist-300">
          <li>· 只作用于当前登录账号，不能指定其他玩家。</li>
          <li>· 发放数量为 1 ~ 1,000,000,000 的正整数，单次只发放一种资源。</li>
          <li>· 角色等级范围 1 ~ 999；设定等级由服务端同步校准经验值。</li>
          <li>· 资源上限、数值校验与写库均由服务端事务完成，所有失败都不会改动进度。</li>
        </ul>
      </P5Card>
    </div>
  );
}
