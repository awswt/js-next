import { Star } from 'lucide-react';

export function StageStars({ count, size = 11 }: { count: number; size?: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${count} 星通关`}>
      {[0, 1, 2].map((index) => (
        <Star
          key={index}
          size={size}
          strokeWidth={1.8}
          aria-hidden="true"
          className={index < count ? 'fill-gold-300 text-gold-300' : 'text-mist-500/60'}
        />
      ))}
    </span>
  );
}
