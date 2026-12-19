import { addons } from 'storybook/manager-api';
import { studioTheme } from './theme';

// 让 Storybook 管理界面（侧边栏、工具栏、面板）与游戏 UI 的曜石蓝 + 鎏金视觉保持一致
addons.setConfig({
  theme: studioTheme,
});
