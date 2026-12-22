import { Layers, Save } from 'lucide-react';
import type { FormationSet } from '@js/shared';
import { FOCUS_RING, TOUCH_TARGET } from '../../lib/styles';

export interface FormationSetsPanelProps {
  sets: readonly FormationSet[];
  activeSetId: string | null;
  presetName: string;
  onPresetNameChange: (value: string) => void;
  onSavePreset: () => void;
  onActivateSet: (setId: string) => void;
  busy: boolean;
}

export function FormationSetsPanel({
  sets,
  activeSetId,
  presetName,
  onPresetNameChange,
  onSavePreset,
  onActivateSet,
  busy,
}: FormationSetsPanelProps) {
  return (
    <section
      data-testid="formation-sets-panel"
      aria-label="多套阵容预设"
      className="shrink-0 rounded-2xl border border-gold-300/25 bg-ink-950/70 p-2 sm:p-2.5"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-gold-200 sm:text-sm">
          <Layers size={14} aria-hidden="true" />
          阵容预设
        </h2>
        <input
          data-testid="formation-set-name-input"
          type="text"
          value={presetName}
          maxLength={40}
          placeholder="输入预设名称（如：推图阵）"
          onChange={(event) => onPresetNameChange(event.target.value)}
          className="h-8 min-w-0 flex-1 rounded-lg border border-ink-500/50 bg-ink-900/70 px-2.5 text-xs text-mist-100 placeholder:text-mist-400 focus:border-gold-300/60 focus:outline-none"
        />
        <button
          type="button"
          data-testid="formation-set-save-btn"
          onClick={onSavePreset}
          disabled={busy || presetName.trim().length === 0}
          className={`ghost-button inline-flex items-center gap-1 rounded-full border border-gold-300/40 px-3 text-xs text-gold-200 ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`}
        >
          <Save size={13} aria-hidden="true" />
          保存当前为预设
        </button>
      </div>

      {sets.length === 0 ? (
        <p data-testid="formation-sets-empty" className="mt-1.5 text-[11px] text-mist-400">
          暂无已保存的阵容预设。调整好阵位与阵型后，输入名称保存即可随时原子切换。
        </p>
      ) : (
        <ul data-testid="formation-sets-list" className="mt-1.5 flex flex-wrap gap-1.5">
          {sets.map((set) => {
            const active = set.id === activeSetId || set.active;
            return (
              <li key={set.id}>
                <button
                  type="button"
                  data-testid={`formation-set-activate-${set.id}`}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => onActivateSet(set.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${TOUCH_TARGET} ${FOCUS_RING} disabled:cursor-wait disabled:opacity-60 ${
                    active
                      ? 'border-jade-300/60 bg-jade-400/15 text-jade-200'
                      : 'border-ink-500/45 bg-ink-900/70 text-mist-200 hover:border-gold-300/45'
                  }`}
                >
                  <span className="font-semibold">{set.name}</span>
                  <span className="text-mist-400">
                    #{set.idset} · {set.heroes.length} 人 · 阵型 {set.formationTemplateId}
                  </span>
                  {active ? <span className="text-jade-300">使用中</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
