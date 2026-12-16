import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BUILDING_TYPE_LABELS, CITY_EVENT_TYPE_LABELS } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import type { ModalEntry } from '../../stores/ui-store';
import { AuthModal } from '../panels/AuthModal';
import { BuildingModal } from '../panels/BuildingModal';
import { CheckinModal } from '../panels/CheckinModal';
import { EventResultModal } from '../panels/EventResultModal';
import { QualityModal } from '../panels/QualityModal';
import { SoonModal } from '../panels/SoonModal';

const MODAL_SIZE: Record<ModalEntry['type'], string> = {
  auth: 'max-w-[560px]',
  building: 'max-w-[720px]',
  event: 'max-w-[700px]',
  checkin: 'max-w-[480px]',
  quality: 'max-w-[480px]',
  soon: 'max-w-[480px]',
};

function getModalLabel(entry: ModalEntry): string {
  switch (entry.type) {
    case 'auth':
      return '入籍浮空城';
    case 'building':
      return BUILDING_TYPE_LABELS[entry.buildingType];
    case 'event':
      return CITY_EVENT_TYPE_LABELS[entry.result.event.eventType] ?? '事件结算';
    case 'checkin':
      return '每日签到';
    case 'quality':
      return '画质设置';
    case 'soon':
      return entry.title || '即将开放';
  }
}

function renderModalContent(entry: ModalEntry) {
  switch (entry.type) {
    case 'auth':
      return <AuthModal />;
    case 'building':
      return <BuildingModal buildingType={entry.buildingType} />;
    case 'event':
      return <EventResultModal result={entry.result} />;
    case 'checkin':
      return <CheckinModal result={entry.result} />;
    case 'quality':
      return <QualityModal />;
    case 'soon':
      return <SoonModal title={entry.title} detail={entry.detail} />;
  }
}

export function ModalHost() {
  const modalStack = useUiStore((state) => state.modalStack);
  const closeModal = useUiStore((state) => state.closeModal);
  const active = modalStack[modalStack.length - 1];

  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      closeModal();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [active, closeModal]);

  return (
    <AnimatePresence mode="wait">
      {active ? (
        <motion.div
          key={active.id}
          className="fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          <motion.div
            aria-hidden="true"
            onClick={() => closeModal()}
            className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(19,69,70,0.55),rgba(3,15,19,0.86))] backdrop-blur-[6px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={getModalLabel(active)}
            className={`glass-card-strong pointer-events-auto relative z-10 flex w-full ${MODAL_SIZE[active.type]} max-h-[calc(100dvh_-_16px)] flex-col overflow-hidden rounded-2xl border border-gold-300/40 shadow-2xl sm:rounded-[26px]`}
            initial={{ opacity: 0, y: 22, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28, mass: 0.8 }}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 z-20 h-px bg-gradient-to-r from-transparent via-gold-300/75 to-transparent"
            />
            {renderModalContent(active)}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
