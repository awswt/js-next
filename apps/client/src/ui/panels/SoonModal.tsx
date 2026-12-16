import { Hourglass } from 'lucide-react';
import { useUiStore } from '../../stores/ui-store';
import { ModalHeader } from '../components/ModalChrome';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

export interface SoonModalProps {
  title: string;
  detail?: string;
}

export function SoonModal({ title, detail }: SoonModalProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const body = detail ?? '该模块将在后续阶段开放，敬请期待';

  return (
    <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
      <ModalHeader
        eyebrow="云城预告 · 敬请期待"
        title={title}
        badge={
          <span className="inline-flex items-center gap-1 rounded-lg border border-gold-300/30 bg-gold-400/10 px-2 py-0.5 text-[10px] font-semibold leading-none text-gold-200">
            <Hourglass size={11} strokeWidth={2} aria-hidden="true" />
            即将开放
          </span>
        }
        subtitle="云海之上，还有更多篇章等待开启。"
        icon={<Hourglass size={20} strokeWidth={1.9} aria-hidden="true" />}
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="relative overflow-hidden rounded-2xl border border-gold-300/25 bg-[radial-gradient(circle_at_20%_0%,rgba(63,165,142,0.2),transparent_55%),linear-gradient(135deg,rgba(10,42,46,0.85),rgba(6,24,28,0.9))] px-3.5 py-3.5 sm:px-4 sm:py-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full border border-gold-300/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 -right-2 h-20 w-20 rounded-full border border-jade-300/10"
          />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-300/30 bg-ink-950/40 px-2 py-1 text-[10px] font-medium leading-none tracking-wider text-gold-200">
            <Hourglass size={11} strokeWidth={2} aria-hidden="true" />
            即将开放
          </span>
          <p className="relative mt-2.5 text-sm leading-relaxed text-mist-100 sm:text-[15px]">
            {body}
          </p>
          <p className="relative mt-2 text-[11px] leading-snug text-mist-500">
            云城工坊仍在雕琢此间玩法，开放后即可从主城直接进入。
          </p>
        </div>
      </div>

      <div className="shrink-0 border-t border-gold-300/10 bg-ink-950/25 p-2.5 sm:p-3">
        <button
          type="button"
          onClick={() => closeModal()}
          className={`jade-button inline-flex w-full items-center justify-center rounded-xl px-4 text-sm font-semibold tracking-wide ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-150 active:scale-[0.98]`}
        >
          知道了
        </button>
      </div>
    </div>
  );
}
