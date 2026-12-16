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
        title={title}
        subtitle="云海之上，还有更多篇章等待开启。"
        icon={<Hourglass size={20} strokeWidth={1.9} aria-hidden="true" />}
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
        <p className="text-sm leading-relaxed text-mist-100 sm:text-[15px]">
          {body}
        </p>
        <p className="mt-3 border-t border-gold-300/14 pt-3 text-xs leading-relaxed text-mist-300/85">
          云城工坊仍在雕琢此间玩法，开放后即可从主城直接进入。
        </p>
      </div>

      <div className="shrink-0 border-t border-gold-300/16 bg-ink-950/20 p-3 sm:p-3.5">
        <button
          type="button"
          onClick={() => closeModal()}
          className={`gold-cta inline-flex w-full items-center justify-center rounded-full px-5 text-sm font-bold tracking-wide ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]`}
        >
          知道了
        </button>
      </div>
    </div>
  );
}
