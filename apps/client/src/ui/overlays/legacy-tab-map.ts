import type { WanbaoExchangeSubTab, WanbaoMallTab } from '../panels/mall-v2/WanbaoMallPanel';

/**
 * 商店弹窗 initialTab → 万宝天阁页签映射。
 *
 * 资源工坊（workshop：礼令兑换、招财进宝、神格采矿与修为兑换）已完整迁入万宝天阁
 * 「行商与兑换 → 资源工坊」子页签，银库「前往坊市」快捷入口直达该工坊。
 */
export function mapLegacyShopTab(tab?: string): WanbaoMallTab | 'back' {
  switch (tab) {
    case 'privilege':
    case 'vip':
      return 'privilege';
    case 'limited':
      return 'limited';
    case 'market':
    case 'diamond':
      return 'market';
    case 'vault':
      return 'vault';
    case 'exchange':
    case 'mystery':
    case 'workshop':
      return 'exchange';
    case 'back':
      return 'back';
    default:
      return 'featured';
  }
}

export function mapLegacyShopExchangeSubTab(tab?: string): WanbaoExchangeSubTab {
  if (tab === 'workshop') return 'workshop';
  if (tab === 'exchange') return 'exchange';
  return 'mystery';
}
