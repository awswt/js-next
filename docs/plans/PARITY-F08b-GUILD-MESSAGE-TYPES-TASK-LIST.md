# PARITY-F08b：同盟动态消息模板（`guild_message_types`）

> 状态：待排期（由 F-08 分诊产出，不在 P2 内实现）
> 优先级：低（社交体验增强，不影响核心数值）
> 关联总单：[F08-WP13-UNUSED-TABLES-TRIAGE.md](./F08-WP13-UNUSED-TABLES-TRIAGE.md)

## 一、证据与现状

- 原版表：`guild_message_types`（`device=apk=8`，主键 `id`），覆盖 8 类同盟事件消息模板（含 `#c=...` 旧色值与 `:str1:`/`:str2:`/`:str3:` 占位符）：
  1. `guild_create`：`#c=3399ff:str1:#c=33ff33同盟创建`（`guild_name`）
  2. `member_join`：`#c=ffff33[:str1:]#c=33ff33加入了同盟。`（`member_name`）
  3. `member_leave`：`#c=33ff33:str1:#c=ffff33[:str2:]#c=33ff33离开了同盟。`（`guild_class`, `member_name`）
  4. `guild_class_change`：盟主 `:str1:` 将 `:str2:` 职位变更为 `[:str3:]`
  5. `guild_levelup`：`:str1:` 同盟升至 `:str2:` 级
  6. `guild_master_resign`：盟主 `:str1:` 将盟主之位禅让给 `:str2:`
  7. `guild_donate`：`:str1:` 捐献了 `:str2::str3:`
  8. `guild_lottery`：`:str1:` 在福利抽奖时获得了 `:str2:` 个 `:str3:`
- 原版调用点（`origin_query.py` 核实）：
  - `source/Assembly-CSharp-firstpass/Database/Character.cs:2067`（`addGuildMessage` 取表）；
  - 上游调用：`Character.cs:2092,2131`、`GuildUI_3.cs:1243,1545,2085`。
- 新版现状：`apps/server/src/services/wp13-guild-nation.ts` 中 0 命中 `guildMessage`/`guild_messages`/`guild_message_types`。

## 二、落地范围（建议）

1. 在共享层新增轻量消息格式化纯函数：输入 `type_desc`（或 `id`）+ 参数对象，输出结构化文本片段（将 `#c=xxxxxx` 转换为主题 Token 或纯文本，避免直透旧版十六进制色值硬编码，并防 XSS）。
2. 在同盟创建、入盟、退盟/踢出、升/降职、升级、禅让、捐献、抽奖（含 `wave6c-guild-lottery.ts`）事件处写入同盟动态表（限制最近 N 条滚动保留）。
3. 同盟详情接口返回最近消息列表，客户端同盟面板展示动态流水。

## 三、验收标准

- 8 类事件至少覆盖已上线的全部同盟操作并可正确插值渲染；
- 旧版 `#c=...` 标记不外泄到页面原始文本；
- `@js/shared`、`@js/server`、`@js/client` 相关 `typecheck` + `vitest` 全绿。
