import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BUILDING_TYPE_LABELS, CITY_EVENT_TYPE_LABELS } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import type { ModalEntry } from '../../stores/ui-store';
import { AuthModal } from '../panels/AuthModal';
import { BuildingModal } from '../panels/BuildingModal';
import { CampaignPanel } from '../panels/CampaignPanel';
import { CheckinModal } from '../panels/CheckinModal';
import { EventResultModal } from '../panels/EventResultModal';
import { HeroStagePanel } from '../panels/HeroStagePanel';
import { QualityModal } from '../panels/QualityModal';
import { SoonModal } from '../panels/SoonModal';

const MODAL_SIZE: Record<ModalEntry['type'], string> = {
  auth: 'max-w-[540px]',
  building: 'max-w-[700px]',
  event: 'max-w-[680px]',
  checkin: 'max-w-[460px]',
  quality: 'max-w-[460px]',
  'hero-stage': 'max-w-none',
  campaign: 'max-w-none',
  soon: 'max-w-[460px]',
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
    case 'hero-stage':
      return '武将总览';
    case 'campaign':
      return '征战天下';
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
    case 'hero-stage':
      return <HeroStagePanel initialTemplateId={entry.initialTemplateId} />;
    case 'campaign':
      return <CampaignPanel />;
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

  const isFullscreen = active?.type === 'hero-stage' || active?.type === 'campaign';

  return (
    <AnimatePresence mode="wait">
      {active ? (
        <motion.div
          key={active.id}
          className={`fixed inset-0 z-40 flex items-center justify-center ${isFullscreen ? 'p-0' : 'p-2 sm:p-4'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        >
          {!isFullscreen ? (
            <motion.div
              aria-hidden="true"
              onClick={() => closeModal()}
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(28,46,78,0.42),rgba(11,18,34,0.74))] backdrop-blur-[6px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            />
          ) : null}

          {isFullscreen ? (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={getModalLabel(active)}
              className="pointer-events-auto relative z-10 h-full w-full overflow-hidden"
              initial={{ opacity: 0, scale: 1.015 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.99 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onWheel={(event) => event.stopPropagation()}
            >
              {renderModalContent(active)}
            </motion.div>
          ) : (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={getModalLabel(active)}
              className={`glass-card-strong pointer-events-auto relative z-10 flex w-full ${MODAL_SIZE[active.type]} max-h-[calc(100dvh_-_16px)] flex-col overflow-hidden rounded-2xl border border-gold-300/42 shadow-2xl sm:rounded-[26px]`}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.97 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
              onWheel={(event) => event.stopPropagation()}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 z-20 h-px bg-gradient-to-r from-transparent via-gold-200/85 to-transparent"
              />
              {renderModalContent(active)}
            </motion.div>
          )}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
