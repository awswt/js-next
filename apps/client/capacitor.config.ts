import type { CapacitorConfig } from '@capacitor/cli';

/**
 * 将神 · 重制版 — Capacitor 7 Android 壳配置
 *
 * 约束（D5 / P6-3）：
 * - 严禁在此硬编码局域网 IP 或任何服务器地址；也不设置 server.url（正式包必须加载本地打包的 Web 资源）。
 * - 运行时服务器地址完全沿用客户端登录页的 D5 配置（localStorage `jiangshen.server-url.v1`）。
 * - 为了让 WebView 内的运行时地址能够直连局域网/本机 HTTP 后端与 ws:// 网关：
 *   1. androidScheme 使用 http（本地资源源为 http://localhost，避免 https 源请求 http/ws 触发混合内容拦截）；
 *   2. 清单里通过 network_security_config 允许明文 HTTP（release 同样生效）；
 *   3. allowMixedContent 仅作兜底。
 */
const config: CapacitorConfig = {
  appId: 'com.jiangshen.game',
  appName: '将神',
  webDir: 'dist',
  server: {
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#082327',
  },
};

export default config;
