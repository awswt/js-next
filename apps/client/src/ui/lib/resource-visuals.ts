import { createElement } from 'react';
import type { ComponentType } from 'react';
import { Coins, HeartHandshake, Sparkles, Wheat } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';

export interface ResourceIconProps {
  size?: number | string;
  strokeWidth?: number | string;
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}

export type ResourceIconComponent = ComponentType<ResourceIconProps>;

/** 金元宝图标：与铜钱（Coins）明显区分，贴合「金币」文案而非钻石。 */
export function GoldIngotIcon({
  size = 16,
  strokeWidth = 2,
  className,
  'aria-hidden': ariaHidden = true,
}: ResourceIconProps) {
  return createElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      className,
      'aria-hidden': ariaHidden,
    },
    createElement('path', {
      d: 'M7 10.5C7 8 9.2 6 12 6s5 2 5 4.5',
    }),
    createElement('path', {
      d: 'M3 11.5c1.5 5 4.5 7 9 7s7.5-2 9-7c-2.5 1.2-5.5 1.8-9 1.8s-6.5-.6-9-1.8Z',
    }),
  );
}

export const RESOURCE_ICONS: Record<ResourceKey, ResourceIconComponent> = {
  copper: Coins,
  gold: GoldIngotIcon,
  spirit: Sparkles,
  stamina: Wheat,
  friendship: HeartHandshake,
};

export const RESOURCE_TONES: Record<ResourceKey, string> = {
  copper: 'text-[#d9a05b]',
  gold: 'text-gold-200',
  spirit: 'text-jade-300',
  stamina: 'text-[#f2c66d]',
  friendship: 'text-[#f19b87]',
};

export function isResourceKey(value: string): value is ResourceKey {
  return (RESOURCE_KEYS as readonly string[]).includes(value);
}

export function getResourceIcon(key: string): ResourceIconComponent {
  return isResourceKey(key) ? RESOURCE_ICONS[key] : Sparkles;
}

export function getResourceTone(key: string): string {
  return isResourceKey(key) ? RESOURCE_TONES[key] : 'text-mist-300';
}

export function getResourceLabel(key: string): string {
  return isResourceKey(key) ? RESOURCE_LABELS[key] : key;
}
