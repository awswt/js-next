import type { SVGProps } from 'react';

export interface YuanbaoIconProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
  size?: number;
}

/** 传统中式金元宝矢量图标（统一替换商城与活动中的西式切面钻石）。 */
export function YuanbaoIcon({ size = 16, className = '', ...props }: YuanbaoIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path
        d="M7.5 11.5C7.5 8.8 9.5 7 12 7C14.5 7 16.5 8.8 16.5 11.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        fill="currentColor"
        fillOpacity="0.24"
      />
      <path
        d="M3 11.2C4.8 12.6 8.2 13.4 12 13.4C15.8 13.4 19.2 12.6 21 11.2C20.4 15.6 17.5 18.5 12 18.5C6.5 18.5 3.6 15.6 3 11.2Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.18"
      />
      <path
        d="M8.5 15.6C9.6 16.1 10.8 16.3 12 16.3C13.2 16.3 14.4 16.1 15.5 15.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
