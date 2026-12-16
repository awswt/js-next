import { Settings2 } from 'lucide-react';
import { QUALITY_META, useUiStore } from '../../stores/ui-store';
import type { QualityLevel } from '../../stores/ui-store';
import { ModalHeader } from '../components/ModalChrome';
import { QualityOptionList } from '../components/QualityOptionList';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

export function QualityModal() {
  const quality = useUiStore((state) => state.quality);
  const setQuality = useUiStore((state) => state.setQuality);
  const pushToast = useUiStore((state) => state.pushToast);
  const closeModal = useUiStore((state) => state.closeModal);

  const handleSelect = (level: QualityLevel) => {
    setQuality(level);
    pushToast({ tone: 'success', title: `画质已切换：${QUALITY_META[level].label}` });
    closeModal();
  };

  return (
    <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
      <ModalHeader
        eyebrow="浮空仙城 · 显示设置"
        title="画质设置"
        subtitle="根据设备性能选择画质档位，立即生效。"
        icon={<Settings2 size={20} strokeWidth={1.9} aria-hidden="true" />}
        onClose={closeModal}
      />
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <QualityOptionList quality={quality} onSelect={handleSelect} />
      </div>
      <div className="shrink-0 border-t border-gold-300/10 bg-ink-950/25 p-2.5 sm:p-3">
        <button
          type="button"
          onClick={() => closeModal()}
          className={`ghost-button inline-flex w-full items-center justify-center rounded-xl px-4 text-sm font-semibold ${TOUCH_TARGET} ${FOCUS_RING} transition-transform duration-150 active:scale-[0.98]`}
        >
          知道了
        </button>
      </div>
    </div>
  );
}
