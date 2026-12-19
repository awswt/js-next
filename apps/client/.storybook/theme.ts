import { create } from 'storybook/theming';

/**
 * 文档与管理器外壳主题：曜石蓝底 + 鎏金强调色，与游戏 UI 同源。
 * 同时供 preview.tsx（Docs 页面）与 manager.ts（侧边栏/工具栏）使用。
 */
export const studioTheme = create({
  base: 'dark',
  brandTitle: '浮空仙城 · 组件工坊',
  brandTarget: '_self',
  colorPrimary: '#e6b45c',
  colorSecondary: '#3d9bd6',
  appBg: '#0b1220',
  appContentBg: '#0f172a',
  appPreviewBg: '#4b9ae0',
  appBorderColor: 'rgba(230, 180, 92, 0.28)',
  appBorderRadius: 10,
  fontBase: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  fontCode: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  textColor: '#e8eef8',
  textInverseColor: '#0b1220',
  barBg: '#0d1628',
  barTextColor: '#b9c6da',
  barSelectedColor: '#e6b45c',
  barHoverColor: '#f6d48a',
  inputBg: '#111c33',
  inputBorder: 'rgba(230, 180, 92, 0.3)',
  inputTextColor: '#f1f5fb',
});
