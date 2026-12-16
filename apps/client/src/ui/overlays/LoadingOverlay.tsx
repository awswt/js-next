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
            className="absolute inset-0 flex flex-col items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_32%,#175457_0%,#0a3237_38%,#04171b_100%)] px-4"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-jade-500/10 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-gold-400/10 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-[linear-gradient(to_top,rgba(3,14,18,0.72),transparent)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-0 left-0 right-0 h-28 opacity-60"
            >
              <div className="absolute -bottom-10 left-[8%] h-28 w-[46%] rounded-full bg-[#1d6a68]/35 blur-2xl" />
              <div className="absolute -bottom-12 right-[4%] h-32 w-[52%] rounded-full bg-[#2a7a73]/30 blur-2xl" />
              <div className="absolute -bottom-16 left-[28%] h-32 w-[44%] rounded-full bg-[#0f474b]/60 blur-2xl" />
            </div>

            <div className="relative flex flex-col items-center">
              <div className="relative flex h-28 w-28 items-center justify-center sm:h-32 sm:w-32">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-full border border-dashed border-gold-300/50 [animation:spin-slow_18s_linear_infinite]"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-2 rounded-full border border-jade-300/25 [animation:spin-slow_12s_linear_infinite_reverse]"
                />
                <div
                  aria-hidden="true"
                  className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-gold-300 shadow-[0_0_10px_rgba(240,210,143,0.7)]"
                />
                <div
                  aria-hidden="true"
                  className="absolute bottom-0 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-jade-300/90"
                />
                <div className="relative flex h-[68px] w-[68px] items-center justify-center rounded-full border-2 border-gold-300/75 bg-[radial-gradient(circle_at_35%_28%,#2f8f83,#0c3d40_68%)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_8px_28px_rgba(0,0,0,0.45)] sm:h-20 sm:w-20">
                  <div
                    aria-hidden="true"
                    className="absolute inset-1 rounded-full border border-gold-300/30"
                  />
                  <span className="gold-text font-display text-2xl font-semibold leading-none sm:text-3xl">
                    将
                  </span>
                </div>
              </div>

              <h1 className="gold-text mt-5 font-display text-xl font-semibold tracking-[0.22em] sm:text-3xl">
                浮空主城显化中
              </h1>
              <p className="mt-2 text-center text-xs tracking-[0.16em] text-mist-300 sm:text-sm">
                {label}
              </p>

              <div
                aria-hidden="true"
                className="relative mt-4 h-[3px] w-56 overflow-hidden rounded-full border border-gold-300/20 bg-ink-950/70 sm:w-72"
              >
                <div className="absolute inset-y-0 left-0 w-2/3 rounded-full bg-[linear-gradient(90deg,transparent,rgba(156,230,207,0.85),rgba(240,210,143,0.95),transparent)] [background-size:200%_100%] [animation:shimmer-sweep_1.7s_linear_infinite]" />
              </div>
              <p className="mt-2 text-[10px] tracking-[0.2em] text-mist-500">
                云海灵脉正在汇聚
              </p>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
