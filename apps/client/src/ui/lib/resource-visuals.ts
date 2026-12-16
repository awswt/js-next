import { Coins, Gem, HeartHandshake, Sparkles, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { RESOURCE_KEYS, RESOURCE_LABELS } from '@js/shared';
import type { ResourceKey } from '@js/shared';

export const RESOURCE_ICONS: Record<ResourceKey, LucideIcon> = {
  copper: Coins,
  gold: Gem,
  spirit: Sparkles,
  stamina: Zap,
  friendship: HeartHandshake,
};

export const RESOURCE_TONES: Record<ResourceKey, string> = {
  copper: 'text-gold-300',
  gold: 'text-gold-200',
  spirit: 'text-jade-300',
  stamina: 'text-[#f2c66d]',
  friendship: 'text-[#f19b87]',
};

export function isResourceKey(value: string): value is ResourceKey {
  return (RESOURCE_KEYS as readonly string[]).includes(value);
}

export function getResourceIcon(key: string): LucideIcon {
  return isResourceKey(key) ? RESOURCE_ICONS[key] : Sparkles;
}

export function getResourceTone(key: string): string {
  return isResourceKey(key) ? RESOURCE_TONES[key] : 'text-mist-300';
}

export function getResourceLabel(key: string): string {
  return isResourceKey(key) ? RESOURCE_LABELS[key] : key;
}
