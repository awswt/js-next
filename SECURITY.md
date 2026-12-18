# 安全政策（Security Policy）

## 报告安全漏洞

如果你在本项目中发现安全漏洞（尤其是服务端权威校验绕过、WebSocket 房态越权、存档签名校验缺陷、依赖高危漏洞或误提交敏感凭据），**请不要直接提交公开 Issue**。

请通过 GitHub 仓库的 **Private Vulnerability Reporting（Security Advisories）** 功能提交详细复现步骤、影响范围与潜在修复建议，维护者会在确认后第一时间处理并致谢。

## 关键安全与部署基线

在公网或生产环境部署 `js-next` 时，请务必确认以下配置：

1. **强制配置强 `JWT_SECRET`**：生产环境（`NODE_ENV=production`）下必须提供不少于 16 字符（推荐 32 字节随机 hex）的 `JWT_SECRET`；缺失将拒绝启动。
2. **关闭 GM 调试台**：生产环境务必保持 `ENABLE_GM=false`（默认即关闭）。当且仅当 `ENABLE_GM === 'true'` 时才开放 GM 调试接口。
3. **存档导出与导入防篡改**：`ENABLE_GM=false` 生产模式下，`/api/v1/backup/import` 强制校验基于服务端密钥的 HMAC-SHA256 签名与数值上下界，防止伪造存档。
4. **数据库与通信安全**：公网部署建议通过反向代理（参考 `deploy/nginx.conf`）启用 HTTPS / WSS，并修改默认 `POSTGRES_PASSWORD` 与 `CORS_ORIGIN`。
