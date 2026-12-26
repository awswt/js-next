import { Check, Lock, Shield, Sparkles } from 'lucide-react';
import type { FormationOption, FormationTemplateId } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { FOCUS_RING, TOUCH_TARGET } from '../../lib/styles';

export interface FormationPowerPreviewView {
  basePower: number;
  power: number;
  delta: number;
  effectText: string;
}

export interface FormationTemplatePickerProps {
  formations: readonly FormationOption[];
  selectedTemplateId: FormationTemplateId;
  onSelect: (templateId: FormationTemplateId) => void;
  preview: FormationPowerPreviewView;
  newbieFormationIds?: readonly number[];
}

export function FormationTemplatePicker({
  formations,
  selectedTemplateId,
  onSelect,
  preview,
  newbieFormationIds = [],
}: FormationTemplatePickerProps) {
  return (
    <section
      data-testid="formation-template-picker"
      aria-label="阵型选择"
      className="shrink-0 rounded-2xl border border-gold-300/25 bg-ink-950/70 p-2 sm:p-2.5"
    >
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
        <h2 className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-gold-200 sm:text-sm">
          <Shield size={14} aria-hidden="true" />
          原版八大阵型
        </h2>
        <span
          data-testid="formation-power-preview"
          className="inline-flex items-center gap-1 rounded-full border border-jade-300/25 bg-jade-400/10 px-2.5 py-0.5 text-[11px] text-jade-200 sm:text-xs"
        >
          <Sparkles size={12} aria-hidden="true" />
          战力预览 <b className="tabular font-semibold">{formatNumber(preview.power)}</b>
          {preview.delta !== 0 ? (
            <span className="tabular text-gold-200">
              ({preview.delta > 0 ? '+' : ''}
              {formatNumber(preview.delta)})
            </span>
          ) : null}
          <span className="text-mist-300">· {preview.effectText}</span>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-8">
        {formations.map((formation) => {
          const selected = formation.id === selectedTemplateId;
          const locked = !formation.unlocked;
          return (
            <button
              key={formation.id}
              type="button"
              data-testid={`formation-template-${formation.id}`}
              aria-pressed={selected}
              aria-disabled={locked}
              onClick={() => onSelect(formation.id)}
              className={`relative flex min-h-11 flex-col items-start gap-0.5 rounded-xl border px-2 py-1.5 text-left ${TOUCH_TARGET} ${FOCUS_RING} ${
                selected
                  ? 'border-gold-300/80 bg-gold-400/15 text-gold-100'
                  : locked
                    ? 'border-ink-600/40 bg-ink-900/50 text-mist-400'
                    : 'border-ink-500/40 bg-ink-900/70 text-mist-100 hover:border-gold-300/45'
              }`}
            >
              <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold sm:text-[13px]">
                <span className="flex min-w-0 items-center gap-1.5">
                  <img
                    src={`/assets/ui/formations/formation_${formation.id}.webp`}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    className={locked ? 'h-7 w-7 shrink-0 object-contain opacity-50 grayscale' : 'h-7 w-7 shrink-0 object-contain'}
                    data-testid={`formation-template-icon-${formation.id}`}
                  />
                  <span className="truncate">{formation.name}</span>
                </span>
                {selected ? (
                  <Check size={13} aria-hidden="true" className="text-gold-200" />
                ) : locked ? (
                  <Lock size={12} aria-hidden="true" className="text-mist-400" />
                ) : null}
              </span>
              <span className="flex w-full items-center justify-between gap-1 text-[11px] leading-tight text-mist-300">
                <span>{formation.effectText}</span>
                <span
                  aria-hidden="true"
                  className="grid shrink-0 grid-cols-4 gap-[2px] rounded bg-ink-950/60 p-[2px]"
                  title={`有效站位：${formation.locations.join(', ')}`}
                >
                  {Array.from({ length: 16 }, (_, idx) => {
                    const active = formation.locations.includes(idx + 1);
                    return (
                      <span
                        key={idx}
                        className={`h-[4px] w-[4px] rounded-[1px] ${
                          active
                            ? selected
                              ? 'bg-gold-300'
                              : locked
                                ? 'bg-mist-400/50'
                                : 'bg-gold-300/75'
                            : 'bg-white/[0.08]'
                        }`}
                      />
                    );
                  })}
                </span>
              </span>
              {locked ? (
                <span className="text-[10px] leading-tight text-amber-200/90">
                  {formation.techLevel !== undefined && formation.techLevel < 1
                    ? `研习「${formation.name}」科技解锁`
                    : `Lv.${formation.requiredLevel} 解锁`}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {newbieFormationIds.length > 0 ? (
        <p
          data-testid="newbie-formation-preview"
          className="mt-1.5 truncate text-[10px] text-mist-400 sm:text-[11px]"
          title={newbieFormationIds.map((id) => `#${id}`).join(' / ')}
        >
          新手固定阵（只读预览，{newbieFormationIds.length} 套，不覆盖玩家预设）：#{newbieFormationIds.slice(0, 8).join(' / #')}
          {newbieFormationIds.length > 8 ? ' …' : ''}
        </p>
      ) : null}
    </section>
  );
}
