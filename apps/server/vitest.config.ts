import { defineConfig } from 'vitest/config';

/**
 * 服务端测试统一超时配置（审计 P2-4）：
 * - 用例在 Windows + 并发负载下（SQLite 文件锁、Fastify 实例构建）耗时抖动较大；
 * - afterEach 清理钩子要关闭 Fastify、等待文件句柄释放并带重试删除临时目录，Vitest 默认 10s 不够。
 */
export default defineConfig({
  test: {
    // 单测并发上限（docs/RULES.md §4.4）：本机 16 物理核 / 32 逻辑线程 → 上限 16。
    maxWorkers: 16,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
