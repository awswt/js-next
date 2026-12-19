import preview from '../../.storybook/preview';

const PALETTE = [
  {
    name: 'ink · 曜石夜幕（面板底色）',
    swatches: [
      { token: 'bg-ink-950', label: 'ink-950' },
      { token: 'bg-ink-900', label: 'ink-900' },
      { token: 'bg-ink-800', label: 'ink-800' },
      { token: 'bg-ink-700', label: 'ink-700' },
    ],
  },
  {
    name: 'jade · 璃月清翠玉石',
    swatches: [
      { token: 'bg-jade-300', label: 'jade-300' },
      { token: 'bg-jade-400', label: 'jade-400' },
      { token: 'bg-jade-500', label: 'jade-500' },
      { token: 'bg-jade-600', label: 'jade-600' },
      { token: 'bg-jade-700', label: 'jade-700' },
    ],
  },
  {
    name: 'gold · 琉璃暖金（高亮与细线）',
    swatches: [
      { token: 'bg-gold-200', label: 'gold-200' },
      { token: 'bg-gold-300', label: 'gold-300' },
      { token: 'bg-gold-400', label: 'gold-400' },
      { token: 'bg-gold-500', label: 'gold-500' },
      { token: 'bg-gold-600', label: 'gold-600' },
    ],
  },
  {
    name: 'cinnabar · 朱砂（警示与重点）',
    swatches: [
      { token: 'bg-cinnabar-400', label: 'cinnabar-400' },
      { token: 'bg-cinnabar-500', label: 'cinnabar-500' },
      { token: 'bg-cinnabar-600', label: 'cinnabar-600' },
    ],
  },
  {
    name: 'mist · 云海雾色（正文文字）',
    swatches: [
      { token: 'bg-mist-100', label: 'mist-100' },
      { token: 'bg-mist-300', label: 'mist-300' },
      { token: 'bg-mist-500', label: 'mist-500' },
    ],
  },
];

const meta = preview.meta({
  title: '设计规范/主题令牌与材质',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '`src/index.css` 中的 Tailwind v4 `@theme` 令牌与自定义材质类的可视化速查：曜石夜幕（ink）、璃月青玉（jade）、琉璃暖金（gold）、朱砂（cinnabar）、云海雾色（mist），以及 `game-glass` / `game-panel` / `glass-card-strong` / `gold-cta` / `ghost-button` / `liyue-diamond` 等既有类。',
      },
    },
  },
});

export const Palette = meta.story({
  name: '色板 · @theme 颜色令牌',
  render: () => (
    <div className="min-h-screen w-full p-6" style={{ background: '#0b1220' }}>
      <div className="mx-auto max-w-[1080px] space-y-6">
        <header className="space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.28em] text-gold-300/80">DESIGN TOKENS</p>
          <h1 className="font-display text-2xl font-black gold-text">浮空仙城 · 主题色板</h1>
          <p className="text-xs text-mist-300">以下色块均由真实 Tailwind 令牌类渲染（如 bg-gold-400），可在任意故事中直接使用。</p>
        </header>
        {PALETTE.map((group) => (
          <section key={group.name} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <h2 className="mb-3 font-display text-sm font-bold text-gold-100">{group.name}</h2>
            <div className="flex flex-wrap gap-3">
              {group.swatches.map((swatch) => (
                <div key={swatch.token} className="w-[132px] overflow-hidden rounded-xl border border-white/12 bg-ink-950/70">
                  <div className={`h-16 w-full ${swatch.token}`} />
                  <div className="px-2.5 py-2">
                    <p className="font-mono text-[11px] text-mist-100">{swatch.label}</p>
                    <p className="truncate font-mono text-[10px] text-mist-500">{swatch.token}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  ),
});

export const Typography = meta.story({
  name: '字体与文字层级',
  render: () => (
    <div className="min-h-screen w-full p-6" style={{ background: '#0b1220' }}>
      <div className="mx-auto max-w-[960px] space-y-6 rounded-2xl border border-gold-300/25 bg-[#0f1a30]/94 p-6">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold tracking-[0.28em] text-gold-300/80">TYPOGRAPHY</p>
          <h1 className="font-display text-3xl font-black gold-text">云海之上 · 浮空仙城</h1>
          <p className="font-display text-lg font-bold text-gold-100">font-display · 标题 / 数字 / 品牌字</p>
          <p className="font-sans text-sm text-mist-300">
            font-sans · 正文使用思源黑体（Noto Sans SC）。璃月暖金点缀关键操作，云海雾色承载说明文字，保证昼景 HUD 的轻盈高对比。
          </p>
        </div>
        <div className="h-px bg-gradient-to-r from-transparent via-gold-300/40 to-transparent" />
        <div className="space-y-2">
          {[
            { cls: 'text-2xl font-black', label: 'text-2xl · 大标题' },
            { cls: 'text-xl font-bold', label: 'text-xl · 面板标题' },
            { cls: 'text-base font-bold', label: 'text-base · 卡片标题' },
            { cls: 'text-sm', label: 'text-sm · 正文' },
            { cls: 'text-xs text-mist-300', label: 'text-xs · 辅助说明（mist-300）' },
            { cls: 'text-[11px] text-mist-500', label: 'text-[11px] · 脚注（mist-500）' },
          ].map((row) => (
            <p key={row.cls} className={`${row.cls} text-mist-100`}>
              {row.label}
            </p>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-gold-200">text-gold-200</span>
          <span className="text-jade-300">text-jade-300</span>
          <span className="text-cinnabar-400">text-cinnabar-400</span>
          <span className="gold-text font-display text-xl font-black">gold-text · 鎏金渐变字</span>
        </div>
      </div>
    </div>
  ),
});

export const Materials = meta.story({
  name: '玻璃材质与按钮',
  render: () => (
    <div className="min-h-screen w-full p-6" style={{ background: 'linear-gradient(180deg,#4b9ae0 0%,#8bc9f2 52%,#f4e4c7 100%)' }}>
      <div className="mx-auto grid max-w-[1080px] gap-4 md:grid-cols-2">
        <div className="game-glass rounded-xl p-4">
          <p className="mb-1 font-display text-sm font-bold text-gold-100">.game-glass</p>
          <p className="text-xs text-mist-100">轻透玻璃拟态：HUD 顶栏、底栏、浮层与图标按钮的通用底材。</p>
        </div>
        <div className="game-panel rounded-xl p-4">
          <p className="mb-1 font-display text-sm font-bold text-gold-100">.game-panel</p>
          <p className="text-xs text-mist-300">信息面板：较深底色 + 细金边，适合承载资源、奖励与说明文本。</p>
        </div>
        <div className="glass-card-strong rounded-2xl border border-gold-300/42 p-4">
          <p className="mb-1 font-display text-sm font-bold text-gold-100">.glass-card-strong</p>
          <p className="text-xs text-mist-300">弹窗与结算卡底材：高不透明度曜石蓝渐变 + 内阴影，保证小屏可读性。</p>
        </div>
        <div className="rounded-2xl border border-white/12 bg-ink-900/80 p-4">
          <p className="mb-3 font-display text-sm font-bold text-gold-100">操作按钮</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="gold-cta inline-flex h-8 items-center justify-center rounded-lg px-3.5 text-xs font-black tracking-wide text-slate-950">
              .gold-cta · 主操作
            </button>
            <button type="button" className="ghost-button inline-flex h-8 items-center justify-center rounded-lg px-3.5 text-xs font-bold">
              .ghost-button · 次操作
            </button>
            <button type="button" className="gold-cta inline-flex h-8 items-center justify-center rounded-lg px-3.5 text-xs font-black tracking-wide text-slate-950 opacity-45" disabled>
              禁用态
            </button>
          </div>
        </div>
        <div className="rounded-2xl border border-white/12 bg-ink-900/80 p-4 md:col-span-2">
          <p className="mb-3 font-display text-sm font-bold text-gold-100">装饰元素</p>
          <div className="flex flex-wrap items-center gap-5">
            <span className="liyue-diamond" aria-hidden />
            <span className="text-xs text-mist-300">.liyue-diamond · 选中态菱形指示</span>
            <span className="h-px w-40 bg-gradient-to-r from-transparent via-gold-300/80 to-transparent" />
            <span className="text-xs text-mist-300">鎏金分隔细线</span>
            <span className="rounded-full border border-gold-300/40 bg-gold-400/15 px-2 py-0.5 text-[10px] font-bold text-gold-200">鎏金徽章</span>
            <span className="rounded-full bg-emerald-400/20 px-2.5 py-1 text-xs font-bold text-emerald-200">胜利</span>
            <span className="rounded-full bg-rose-400/20 px-2.5 py-1 text-xs font-bold text-rose-200">惜败</span>
          </div>
        </div>
      </div>
    </div>
  ),
});
