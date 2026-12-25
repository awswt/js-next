import { useState, type HTMLAttributes, type ReactNode } from 'react';
import { resolvePublicAssetUrl } from '../../net/endpoints';

export interface ScrollSheetProps extends HTMLAttributes<HTMLDivElement> {
  /** 卷轴标题（可选，直接用 h3 语义渲染，不加 eyebrow）。 */
  title?: string;
  /** 右侧附加操作区。 */
  headerActions?: ReactNode;
  /** 表面层次：primary 使用 #f6f1e4 宣纸底，recessed 使用 #ebe3cf 内嵌托盘。 */
  tone?: 'primary' | 'recessed';
  /** 是否叠加四角鎏金回云角饰。 */
  corners?: boolean;
  /** 内边距预设。 */
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: ReactNode;
}

const PADDING_CLASS = {
  none: '',
  sm: 'p-3',
  md: 'p-4',
  lg: 'p-5',
} as const;

/**
 * 温润象牙宣纸亮底卷轴容器。
 * - 自动叠加 `/assets/ui/redesign/textures/scroll_ivory_paper.webp` 与四角鎏金角饰；
 * - 图片尚未同步或加载失败时平滑退化为纯 CSS 宣纸纤维渐变与细鎏金角线，零裂图。
 */
export function ScrollSheet({
  title,
  headerActions,
  tone = 'primary',
  corners = true,
  padding = 'md',
  className = '',
  children,
  ...props
}: ScrollSheetProps) {
  const [cornerFailed, setCornerFailed] = useState(false);
  const paperUrl = resolvePublicAssetUrl('/assets/ui/redesign/textures/scroll_ivory_paper.webp');
  const cornerUrl = resolvePublicAssetUrl('/assets/ui/redesign/textures/scroll_gold_corner.webp');
  const baseClass = tone === 'recessed' ? 'scroll-tray' : 'scroll-sheet';

  return (
    <div
      {...props}
      className={`relative min-w-0 overflow-hidden rounded-[14px] text-[var(--color-ink-text)] ${baseClass} ${PADDING_CLASS[padding]} ${className}`}
      style={{
        backgroundImage: `url("${paperUrl}"), ${
          tone === 'recessed'
            ? 'linear-gradient(180deg, #efe8d7 0%, #e6dcc4 100%)'
            : 'linear-gradient(180deg, #faf6ec 0%, #f6f1e4 58%, #efe7d4 100%)'
        }`,
        backgroundRepeat: 'repeat, no-repeat',
        backgroundSize: '256px 256px, cover',
        ...(props.style ?? {}),
      }}
    >
      {corners ? (
        cornerFailed ? (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-1.5 top-1.5 h-3.5 w-3.5 border-l border-t border-[rgba(168,134,72,0.55)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1.5 top-1.5 h-3.5 w-3.5 border-r border-t border-[rgba(168,134,72,0.55)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1.5 left-1.5 h-3.5 w-3.5 border-b border-l border-[rgba(168,134,72,0.55)]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1.5 right-1.5 h-3.5 w-3.5 border-b border-r border-[rgba(168,134,72,0.55)]"
            />
          </>
        ) : (
          <>
            <img
              src={cornerUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              onError={() => setCornerFailed(true)}
              className="pointer-events-none absolute left-0 top-0 z-[1] h-8 w-8 select-none opacity-80"
            />
            <img
              src={cornerUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none absolute right-0 top-0 z-[1] h-8 w-8 -scale-x-100 select-none opacity-80"
            />
            <img
              src={cornerUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none absolute bottom-0 left-0 z-[1] h-8 w-8 -scale-y-100 select-none opacity-80"
            />
            <img
              src={cornerUrl}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pointer-events-none absolute bottom-0 right-0 z-[1] h-8 w-8 -scale-x-100 -scale-y-100 select-none opacity-80"
            />
          </>
        )
      ) : null}

      <div className="relative z-[2] min-w-0">
        {title || headerActions ? (
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-[var(--color-scroll-border)] pb-1 lg:mb-3 lg:pb-2">
            {title ? (
              <h3 className="truncate font-display text-[15px] font-semibold leading-snug text-[var(--color-ink-text)] lg:text-[18px]">
                {title}
              </h3>
            ) : (
              <div />
            )}
            {headerActions ? <div className="flex shrink-0 items-center gap-2">{headerActions}</div> : null}
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}
