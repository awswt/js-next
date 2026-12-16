import { AnimatePresence, motion } from 'framer-motion';

export interface LoadingOverlayProps {
  visible: boolean;
  label?: string;
}

export function LoadingOverlay({
  visible,
  label = '正在唤醒灵脉与云海…',
}: LoadingOverlayProps) {
  return (
    <div
      aria-hidden={visible ? undefined : true}
      className={`fixed inset-0 z-50 ${visible ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      <AnimatePresence>
        {visible ? (
          <motion.div
            key="loading-overlay"
            role="status"
            aria-live="polite"
            aria-busy="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden bg-[linear-gradient(180deg,#2d6fc4_0%,#6bb6ee_48%,#f6e7cb_100%)] px-4"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-white/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-[#ffe6b3]/40 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(255,250,240,0.72),transparent)]"
            />

            <div className="relative flex flex-col items-center">
              <div className="relative flex h-28 w-28 items-center justify-center sm:h-32 sm:w-32">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border border-dashed border-white/75 [animation:spin-slow_18s_linear_infinite]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-2.5 rounded-full border border-gold-200/75 [animation:spin-slow_12s_linear_infinite_reverse]"
                />
                <div
                  aria-hidden="true"
                  className="liyue-diamond absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2"
                />
                <div className="relative flex h-[68px] w-[68px] items-center justify-center rounded-full border-2 border-gold-200/90 bg-[radial-gradient(circle_at_32%_28%,#3b63a8,#1b2b4d_74%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_32px_rgba(22,42,84,0.34)] sm:h-20 sm:w-20">
                  <div
                    aria-hidden="true"
                    className="absolute inset-1 rounded-full border border-gold-300/45"
                  />
                  <span className="gold-text font-display text-2xl font-semibold leading-none sm:text-3xl">
                    将
                  </span>
                </div>
              </div>

              <h1 className="mt-5 font-display text-xl font-semibold tracking-[0.24em] text-[#1f2c48] drop-shadow-[0_1px_8px_rgba(255,255,255,0.6)] sm:text-3xl">
                浮空仙城显化中
              </h1>
              <p className="mt-2 text-center text-xs tracking-[0.14em] text-[#334668] sm:text-sm">
                {label}
              </p>

              <div
                aria-hidden="true"
                className="relative mt-4 h-[3px] w-56 overflow-hidden rounded-full bg-white/50 sm:w-72"
              >
                <div className="absolute inset-y-0 left-0 w-2/3 rounded-full bg-[linear-gradient(90deg,transparent,#ffffff,#e4b85e,transparent)] [background-size:200%_100%] [animation:shimmer-sweep_1.6s_linear_infinite]" />
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
