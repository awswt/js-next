import { defineConfig } from 'vitest/config';

/**
 * 单测并发上限（docs/RULES.md §4.4 / docs/AGENTS.md §5.6）：
 * - 本机 16 物理核 / 32 逻辑线程，受测 Worker 上限取 16（物理核数，占逻辑线程一半）；
 * - 运行时若需更保守，可用命令行 `--maxWorkers=<更小数>` 临时调低（命令行优先于本配置）。
 */
export default defineConfig({
  test: {
    maxWorkers: 16,
  },
});
