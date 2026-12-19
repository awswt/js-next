import { useState } from 'react';
import type { CampaignStageEnemy } from '@js/shared';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroQualityMeta,
} from '../../../assets/hero-visuals';

function EnemyAvatar({ heroId, name }: { heroId: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : getHeroAvatarUrl(heroId);
  if (!src) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gold-300/35 bg-ink-900 font-display text-sm font-black text-gold-200">
        {name.slice(0, 1)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={name}
      width={36}
      height={36}
      draggable={false}
      onError={() => setFailed(true)}
      className="h-9 w-9 shrink-0 rounded-lg border border-gold-300/35 object-cover object-top"
    />
  );
}

export function EnemyCard({ enemy }: { enemy: CampaignStageEnemy }) {
  const theme = getFactionTheme(enemy.faction);
  const quality = getHeroQualityMeta(enemy.quality);
  return (
    <div
      data-testid={`enemy-${enemy.heroId}`}
      className="relative flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-ink-900/65 px-2 py-1"
      style={{ backgroundImage: `linear-gradient(110deg, ${theme.accentHex}1f 0%, transparent 65%)` }}
    >
      <EnemyAvatar heroId={enemy.heroId} name={enemy.name} />
      <div className="min-w-0">
        <div className="truncate text-xs font-bold leading-tight" style={{ color: quality.textHex }}>
          {enemy.name}
        </div>
        <div className="truncate text-[10px] text-mist-300">
          Lv.{enemy.level} · {enemy.star}★
        </div>
      </div>
    </div>
  );
}
