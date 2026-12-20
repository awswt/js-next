import { useEffect, useState } from 'react';
import { getFactionTheme, getHeroAvatarUrl, getHeroCatalogEntry } from '../../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../../stores/hero-gender-store';

export function HeroAvatar({ templateId, size = 56 }: { templateId: string; size?: number }) {
  const heroGender = useHeroGenderStore((state) => state.gender);
  const visualTemplateId = resolveHeroVisualId(templateId, heroGender);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [visualTemplateId]);

  const src = failed ? null : getHeroAvatarUrl(visualTemplateId);
  if (!src) {
    const entry = getHeroCatalogEntry(templateId);
    const theme = getFactionTheme(entry.faction);
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-xl border border-gold-300/35 font-display text-base font-black"
        style={{
          width: size,
          height: size,
          background: `radial-gradient(circle at 35% 30%, ${theme.accentHex}38, rgba(10,18,36,0.95))`,
          color: theme.badgeText,
        }}
        title={`${entry.name} · 立绘排产中`}
      >
        {entry.name.slice(0, 1)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-xl border border-gold-300/35 object-cover object-top"
      style={{ width: size, height: size }}
    />
  );
}
