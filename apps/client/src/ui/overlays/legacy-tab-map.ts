import type { WanbaoMallTab } from '../panels/mall-v2/WanbaoMallPanel';

/**
 * 旧版商店入口 initialTab → 新·万宝坊市页签映射（Wave A1 修复）。
 *
 * 旧 ShopPanel 的 'workshop'（资源工坊：wealth / practice / god / depot）在新面板没有独立页签，
 * 此前落到 default → 'featured'，导致建筑弹窗里银库的「前往坊市」快捷按钮看起来无反应。
 * 现映射到含「简单资源包」的 'market'（坊市），保留旧入口的语义去向。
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
    case 'workshop':
      return 'market';
    case 'vault':
      return 'vault';
    case 'exchange':
    case 'mystery':
      return 'exchange';
    case 'back':
      return 'back';
    default:
      return 'featured';
  }
}
