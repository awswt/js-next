import type { ReactNode } from 'react';

/**
 * 模拟 ModalHost 的深色玻璃舞台：用于独立预览弹窗内部面板（QualityModal / SoonModal 等）。
 * 只还原外框与背景，不复制任何业务逻辑。
 */
export function ModalFrame({
  children,
  maxWidthClass = 'max-w-[360px]',
}: {
  children: ReactNode;
  maxWidthClass?: string;
}) {
  return (
    <div className="relative flex h-screen min-h-[440px] w-full items-center justify-center overflow-hidden p-3">
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(120% 90% at 50% 0%, rgba(28, 43, 74, 0.86) 0%, rgba(11, 18, 32, 0.94) 72%)',
        }}
      />
      <div aria-hidden className="pointer-events-none absolute -left-24 top-10 h-64 w-64 rounded-full bg-jade-400/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-16 bottom-0 h-72 w-72 rounded-full bg-gold-400/15 blur-3xl" />
      <div
        className={`glass-card-strong relative z-10 flex max-h-[calc(100dvh_-_20px)] w-[92vw] ${maxWidthClass} flex-col overflow-hidden rounded-xl border border-gold-300/42 shadow-2xl sm:rounded-2xl`}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-px bg-gradient-to-r from-transparent via-gold-300/80 to-transparent"
          aria-hidden
        />
        {children}
      </div>
    </div>
  );
}

/**
 * 主城 HUD 合成舞台：纯 CSS/SVG 的晴空云海 + 浮空岛剪影占位，
 * 让顶栏/底栏/音画设置/提示条在脱离 Three.js 场景时也有真实对比度可审视。
 */
export function SkyStage({ children }: { children: ReactNode }) {
  return (
    <div
      className="relative h-screen min-h-[320px] w-full overflow-hidden"
      style={{ background: 'linear-gradient(180deg, #4b9ae0 0%, #8bc9f2 52%, #f4e4c7 100%)' }}
    >
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(58% 42% at 72% 16%, rgba(255, 246, 220, 0.8) 0%, rgba(255, 246, 220, 0) 70%)',
        }}
      />
      {/* 云海：多层柔光椭圆 */}
      <div aria-hidden className="absolute left-[6%] top-[26%] h-14 w-64 rounded-full bg-white/50 blur-2xl" />
      <div aria-hidden className="absolute left-[18%] top-[31%] h-10 w-40 rounded-full bg-white/60 blur-xl" />
      <div aria-hidden className="absolute right-[8%] top-[40%] h-16 w-72 rounded-full bg-white/45 blur-2xl" />
      <div aria-hidden className="absolute bottom-[16%] left-[-4%] h-24 w-[55%] rounded-full bg-white/55 blur-2xl" />
      <div aria-hidden className="absolute bottom-[8%] right-[-6%] h-28 w-[52%] rounded-full bg-white/50 blur-2xl" />

      {/* 浮空仙城剪影（纯装饰占位，不代表真实 Three.js 场景） */}
      <svg
        aria-hidden
        viewBox="0 0 800 420"
        className="absolute bottom-[6%] left-1/2 h-[64%] w-[74%] max-w-[980px] -translate-x-1/2"
        preserveAspectRatio="xMidYMax meet"
      >
        <defs>
          <linearGradient id="story-island-rock" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6f8f6a" />
            <stop offset="38%" stopColor="#4d6b6a" />
            <stop offset="100%" stopColor="#2b3f55" />
          </linearGradient>
          <linearGradient id="story-island-jade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d8f3e6" />
            <stop offset="100%" stopColor="#6fb7a4" />
          </linearGradient>
          <radialGradient id="story-island-haze" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.55)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </radialGradient>
        </defs>
        <ellipse cx="400" cy="318" rx="290" ry="52" fill="url(#story-island-haze)" />
        <ellipse cx="400" cy="322" rx="240" ry="24" fill="rgba(24, 48, 82, 0.18)" />
        <path d="M150 268 L400 228 L650 268 L560 300 L400 288 L240 300 Z" fill="url(#story-island-rock)" />
        <path d="M150 268 L400 228 L650 268 L618 280 L400 244 L182 280 Z" fill="url(#story-island-jade)" opacity="0.9" />
        <path d="M250 286 L400 276 L540 286 L470 330 L400 318 L320 330 Z" fill="#3b5570" opacity="0.55" />
        {/* 亭台楼阁剪影 */}
        <g fill="#f6e7c4" opacity="0.92">
          <rect x="338" y="196" width="124" height="40" rx="3" />
          <path d="M320 200 L400 158 L480 200 Z" fill="#e6b45c" />
          <path d="M336 180 L400 146 L464 180 Z" fill="#f3d089" />
          <rect x="394" y="132" width="12" height="22" rx="3" fill="#e6b45c" />
        </g>
        <g fill="#1f3350" opacity="0.55">
          <rect x="360" y="206" width="12" height="30" rx="2" />
          <rect x="394" y="206" width="12" height="30" rx="2" />
          <rect x="428" y="206" width="12" height="30" rx="2" />
        </g>
        {/* 两侧灵树 */}
        <g opacity="0.9">
          <rect x="270" y="238" width="6" height="26" rx="3" fill="#6b5138" />
          <circle cx="273" cy="232" r="20" fill="#7fd0b0" />
          <circle cx="258" cy="240" r="12" fill="#9be0c4" />
          <rect x="524" y="238" width="6" height="26" rx="3" fill="#6b5138" />
          <circle cx="527" cy="230" r="22" fill="#7fd0b0" />
          <circle cx="545" cy="240" r="12" fill="#9be0c4" />
        </g>
        {/* 浮石 */}
        <g fill="#4d6b6a" opacity="0.7">
          <path d="M196 322 L214 312 L232 322 L214 334 Z" />
          <path d="M574 330 L596 318 L618 330 L596 344 Z" />
          <path d="M300 352 L314 344 L328 352 L314 362 Z" opacity="0.7" />
        </g>
      </svg>

      {children}
    </div>
  );
}
