# HANDOFF 2026-12-25 UI 双线重构收口

分支：feat/ui-redesign-dual-track（基于 main c67a6b4，本地提交，未推送）

## 范围
- Track A（apps/client）：象牙宣纸令牌与 7 个 ui/kit 组件；万宝天阁 mall-v2；盛典活动中心与鎏金砸蛋 events-v2；聚贤馆退场；八维战力罗盘；装备、养成、帮派国战面板空间化；静态门禁 ui-modernization-guard。
- Track B（apps/admin）：独立 Vite 6 + React 19 + Tailwind 4 运营后台，由 apps/server 在 /admin 托管，/admin/vip 302 到 /admin/，保留 vip-console.html 兜底。
- 服务端修复：auth.ts 的 SQLite requireAuth 走事务串行队列，campaign.ts 补唯一约束转 409，根治并发领宝箱 500。

## 已实测通过
- pnpm -r typecheck 4/4 通过。
- client 单测 57 文件 319 用例通过。
- client 与 admin build、android:sync、assembleDebug 成功。
- /admin 在 1280x720 与 640x360 下零报错、零横向溢出、输入框与按钮高 44px。
- MuMu 12 真机（com.jiangshen.game，640x360）R3 14 屏、R4 12 屏零横向溢出、零表格、零原生下拉、零控制台与页面错误。
- adb screencap 实锤主城 3D 浮空岛渲染正常（CDP 截图抓不到 WebGL 层，属假象）。
- R5 复拍：精选页、战力罗盘、演武页终审通过。

## 未验证或遗留
- 万宝天阁特权页周卡月卡的激活按钮：脚本测得可见，视觉终审判定首屏仍在滚动区下方，需人工真机确认。
- Wp9 养成中心与 Wp10 装备页未在本轮真机打开（单测与门禁已过）。
- 服务端全量测试未重跑，仅跑相关单测；Release APK 未重打。
- 28 张 /assets/ui/redesign/*.webp 尚未生成，当前 CSS/SVG 降级。
- 后端数据命名：原版资源 #108、类型 14、按钮金币、灵玉礼遇、珍宝坊市重复装备项。
- 美术：孔紫品护符未抠图，云策立绘白底，主城左上阵法卡片压灵泉气泡约 3 到 4px，精选页首个按钮底边距离 13px。
- 保留 player-mall-prototype/ 与 vip-console.html，待拍板清理。

## 注意
- 管理后台正式地址 http://127.0.0.1:3001/admin/。
- 调试账号仅记录在本地非 Git 的 AGENTS.md，不入仓。
