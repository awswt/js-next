import { defineMain } from '@storybook/react-vite/node';
import { dirname } from 'path';
import { fileURLToPath } from 'url';

/**
* This function is used to resolve the absolute path of a package.
* It is needed in projects that are set up within a monorepo.
*/
function getAbsolutePath(value: string) {
  return dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));
}

export default defineMain({
  stories: ['../src/**/*.stories.@(js|jsx|mjs|ts|tsx)'],
  addons: [
    getAbsolutePath('@storybook/addon-a11y'),
    getAbsolutePath('@storybook/addon-docs'),
  ],
  framework: getAbsolutePath('@storybook/react-vite'),
  docs: { defaultName: '说明文档' },
  async viteFinal(config) {
    // 避免监听构建产物、Android 工程与编辑器原子保存产生的临时目录：
    // 既减少无意义的整页刷新，也规避 Windows 上临时文件被占用导致的 EBUSY watcher 崩溃。
    const ignoredByUs = [
      '**/storybook-static/**',
      '**/android/**',
      '**/dist/**',
      '**/*.tmp',
      '**/*.tmpdir/**',
      '**/.~*',
    ];
    const existing = config.server?.watch?.ignored;
    const existingList = existing == null ? [] : Array.isArray(existing) ? existing : [existing];
    return {
      ...config,
      server: {
        ...config.server,
        watch: {
          ...config.server?.watch,
          ignored: [...existingList, ...ignoredByUs],
        },
      },
    };
  },
});
