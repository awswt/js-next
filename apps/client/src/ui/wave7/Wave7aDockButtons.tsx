/**
 * Wave 7A 玩法抽屉兜底入口区：保证每个阶段 7A 玩法都能从菜单按钮直达。
 */
import { Clock, Sparkles, Swords } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';
import { useWave7aUiStore } from './wave7a-ui-store';

export function Wave7aDockButtons() {
  const openCooldownPanel = useWave7aUiStore((state) => state.openCooldownPanel);
  const openMeditationManual = useWave7aUiStore((state) => state.openMeditationManual);
  const openWoodWar = useWave7aUiStore((state) => state.openWoodWar);

  return (
    <section
      data-testid="wave7a-dock-section"
      aria-labelledby="wave7a-dock-title"
      className="rounded-xl border border-gold-300/20 bg-ink-900/55 px-3 py-2.5"
    >
      <h3
        id="wave7a-dock-title"
        className="mb-2 font-display text-[13px] font-semibold tracking-wide text-gold-200"
      >
        阶段 7 · 特色玩法
      </h3>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          data-testid="wave7-dock-cooldowns"
          onClick={openCooldownPanel}
          className={`inline-flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          <span className="inline-flex items-center gap-2">
            <Clock size={16} aria-hidden="true" className="text-gold-200" />
            冷却状态
          </span>
          <span className="text-[11px] text-mist-400">查看与元宝清除</span>
        </button>
        <button
          type="button"
          data-testid="wave7-dock-meditation"
          onClick={openMeditationManual}
          className={`inline-flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          <span className="inline-flex items-center gap-2">
            <Sparkles size={16} aria-hidden="true" className="text-gold-200" />
            打坐冥想
          </span>
          <span className="text-[11px] text-mist-400">挂机修炼领经验</span>
        </button>
        <button
          type="button"
          data-testid="wave7-dock-wood-war"
          onClick={openWoodWar}
          className={`inline-flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          <span className="inline-flex items-center gap-2">
            <Swords size={16} aria-hidden="true" className="text-gold-200" />
            木人机关
          </span>
          <span className="text-[11px] text-mist-400">连斩木人 · 冲击层数</span>
        </button>
      </div>
    </section>
  );
}
