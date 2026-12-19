import { definePreview } from '@storybook/react-vite';
import addonA11y from '@storybook/addon-a11y';
import addonDocs from '@storybook/addon-docs';
import { INITIAL_VIEWPORTS } from 'storybook/viewport';
import { studioTheme } from './theme';

// 注入游戏真实样式（Tailwind v4 + 主题令牌 + 鎏金/玉石/玻璃拟态组件类 + 战斗动效关键帧）
import '../src/index.css';

/** 浮空仙城专属视口：桌面主城与 Android 横屏机型（与 Capacitor 壳的实际比例对齐） */
const gameViewports = {
  gameDesktop: {
    name: '主城桌面 · 1440×900',
    styles: { width: '1440px', height: '900px' },
    type: 'desktop' as const,
  },
  gameLaptop: {
    name: '笔记本 · 1280×720',
    styles: { width: '1280px', height: '720px' },
    type: 'desktop' as const,
  },
  gameTabletLandscape: {
    name: '平板横屏 · 1180×820',
    styles: { width: '1180px', height: '820px' },
    type: 'tablet' as const,
  },
  gamePhoneLandscape: {
    name: '手机横屏 · 844×390',
    styles: { width: '844px', height: '390px' },
    type: 'mobile' as const,
  },
  gamePhoneSmall: {
    name: '小屏横屏 · 667×375',
    styles: { width: '667px', height: '375px' },
    type: 'mobile' as const,
  },
};

export default definePreview({
  addons: [addonA11y(), addonDocs()],
  parameters: {
    layout: 'fullscreen',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
      expanded: true,
    },
    docs: {
      theme: studioTheme,
      toc: true,
    },
    backgrounds: {
      options: {
        sky: {
          name: '云海晴空（游戏默认）',
          value: 'linear-gradient(180deg, #4b9ae0 0%, #8bc9f2 52%, #f4e4c7 100%)',
        },
        ink: {
          name: '曜石夜幕',
          value: 'radial-gradient(120% 90% at 50% 0%, #1c2b4a 0%, #0b1220 70%)',
        },
        mist: {
          name: '璃月青玉',
          value: 'linear-gradient(160deg, #10231f 0%, #1f4d44 55%, #3c8a78 100%)',
        },
        paper: {
          name: '宣纸暖白',
          value: '#f4ead8',
        },
      },
    },
    viewport: {
      options: {
        ...gameViewports,
        ...INITIAL_VIEWPORTS,
      },
    },
    options: {
      storySort: {
        order: ['总览', '主城 HUD', '弹窗与面板', '战斗', '基础组件', '设计规范'],
      },
    },
  },
  initialGlobals: {
    viewport: { value: 'gameDesktop', isRotated: false },
    backgrounds: { value: 'sky' },
  },
});
