# PARITY-F09 · 区域化内容与手机绑定（ui_buttons 68/69/79 + `vietnam_pc_online_awards` 3 行）核对与处置任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-09（P2）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：视产品决策而定（`feat/parity-f09-mobile-bind` 或仅文档标注区域化下线）
- **原版查证真源**：`js-origin`（`origin_query.py table ui_buttons --id 68,69,79`、`table vietnam_pc_online_awards --rows`、`sem ui MobileBindUI`、`proto 0x717`、`Read MobileBindUI.cs`）
- **预估改动面**：若做手机绑定：双栈迁移（绑定状态/领奖记录）+ service/route + 前端入口；越南项如不做则仅文档登记
- **产品拍板（2026-12-31）**：选 **D-F09-1** —— 将 `ui_buttons` 68 `charge_first_time` / 69 `internet_cafe_bonus` / 79 `mobile_bind` 与 `vietnam_pc_online_awards`（3 行）标记为区域化/历史运营下线，不补实现、不进入开发排期；D-F09-2 与 D-F09-3 不再执行。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F09。

---

## 一、原版真源（observed）

### 1.1 `ui_buttons` 三行（`--id 68,69,79`）

| id | name | desc | main |
| ---: | --- | --- | --- |
| 68 | `charge_first_time` | 越南首充奖励 | true |
| 69 | `internet_cafe_bonus` | 越南网吧奖励 | true |
| 79 | `mobile_bind` | 手机绑定 | true |

### 1.2 手机绑定（`MobileBindUI.cs` + `MainUI.cs`）

- 入口显隐：`MainUI.cs:2084-2097` `_mobilebind_check(name)`：`Global.character_.mobile_bind != 2 && Global.mobile_url.Length > 0` 才显示入口（即未绑定完成且配置了绑定 URL）。
- 界面逻辑（`Assembly-CSharp/MobileBindUI.cs`，109 行）：
  - `mobile_bind == 0`（未绑定）：点击「立即绑定」按钮调 `Global.IEExplore(Global.mobile_url, "mobile_url")` 打开外部绑定页（`:54-59`，`Global.mobile_url` 来自服务端下发/全局配置）；
  - `mobile_bind == 1`（已绑定待领奖）：点击「领取奖励」发 `CSMobileBindBonus_0x717`（`:61-79`，端口 1815=0x717）；
  - 回包 `SCMobileBindBonus_0x717{ operate: Operate, bonus: List<Treasure>, mobile_bind: uint }`（`:82-95`，`proto 0x717` 已核对）；成功后 `operate == OK` 更新 `mobile_bind` 并展示奖励。
  - `mobile_bind == 2`（已完成）入口隐藏。
- 未证实：奖励 `bonus` 具体内容由服务端下发（客户端不配表）；`mobile_bind=1` 的触发来源（服务端绑定回调/活动后台）未知；`mobile_url` 的来源与是否仍有效需产品确认（原版为外部 H5 绑定活动，可能早已下线）。

### 1.3 越南区域化（`vietnam_pc_online_awards` + ui_buttons 68/69）

- `vietnam_pc_online_awards` 3 行（`--rows`）：
  - `{"id":1, "seconds":900, "award1_type":4, "award1_param":50000, "award2_type":10, "award2_param":20}`
  - `{"id":2, "seconds":3600, "award1_type":4, "award1_param":100000, "award2_type":10, "award2_param":80}`
  - `{"id":3, "seconds":7200, "award1_type":6, "award1_param":100}`
  （`treasure_types`：4=钱币、10=强化石、6=战魂；即在线 900s/3600s/7200s 分档奖励）
- 旧客户端源码 `origin_query.py code 'vietnam_pc_online'` / `code 'internet_cafe'` / `code 'charge_first_time'` 均 **0 命中**：`ui_buttons#68/#69` 与 `vietnam_pc_online_awards` 属越南版运营配置，当前反编译客户端（国服/通用包）无对应界面与协议实现；`js-next` 全仓 grep 也 0 命中。
- 判断：属于区域化历史运营内容（越南市场专用），是否保留由产品决定。

---

## 二、当前 js-next 现状（observed）

- 全仓 grep `mobile_bind` / `internet_cafe` / `charge_first_time` / `vietnam_pc_online_awards` 在 `apps/server/src`、`packages/shared/src`、`apps/client/src`、`scripts` 均 0 命中。
- `ui_buttons` 92 项映射中这三项未接入（见审计报告 §4.2）。

---

## 三、落地方案（按产品决策二选一）

### 决策 D-F09-1（推荐默认）：标记为「区域化下线」，不补实现

1. 在 `audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` 与 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md`（或新 backlog）登记：`ui_buttons 68 charge_first_time / 69 internet_cafe_bonus / 79 mobile_bind`、`vietnam_pc_online_awards` 为区域化/历史运营下线项，不进入开发排期；
2. 如 `wp11-pve.json` / 其他 seed 携带了 `vietnam_pc_online_awards` 等表（核对：本表不在已核对种子中，origin 仅原版有），无需新增 import；
3. 验收：文档登记完成，无代码改动。

### 决策 D-F09-2：如需上线国内「手机绑定」活动（有明确运营/合规需求）

1. 需产品提供：绑定 URL/渠道、绑定成功回调机制（原版 `mobile_bind` 由服务端设置 0→1→2）、奖励内容（原版由 `SCMobileBindBonus_0x717.bonus` 下发，客户端无表，不能自行编造）、`operate` 失败码集合（读 `MobileBindUI.cs:82-109` 的失败分支核对）。
2. 数据模型（双栈）：
   - 玩家表/新表 `p9_player_mobile_bind`：`player_id` PK、`status`（0=未绑定 / 1=已绑定待领 / 2=已领完）、`bound_at`、`claimed_at`、`channel`、`mobile_mask`（若需存脱敏手机号，按隐私合规只存后四位/哈希）；
   - 奖励配置：因旧版无表，需产品提供配置（如 1 档奖励 JSON 放 seed / 配置项），并在代码注释标明「产品提供，非原版静态表」。
3. 服务端：
   - `GET /mobile-bind/state`：返回 `{ status, url, rewardPreview, claimable }`；
   - `POST /mobile-bind/claim`：仅 `status===1` 可领，事务内改 `status=2` + 发奖 + 幂等（重复返回已领取）；
   - 绑定完成回调/管理接口：`POST /mobile-bind/callback`（验签，需产品给出渠道协议）或 GM 手动置状态（仅调试）。
4. 前端：在 `WelfarePanel` / 主界面入口增加「手机绑定」弹窗，按 status 显示「立即绑定（打开 url）」/「领取奖励」/「已完成」；入口显隐规则对齐 `MainUI.cs:2084-2097`（status≠2 且 url 非空才显示）。
5. 验收：状态机 0→1→2 单测（0 领奖被拒、1 可领、2 重复拒绝）；发奖字面按产品配置；不引入外部跳转失败即扣奖等异常。

### 决策 D-F09-3：如需越南版内容（针对越南发行包）

1. `vietnam_pc_online_awards`（3 行）可落地为「PC 版在线时长奖励」：按 `seconds` 累计在线时长分档发钱币/强化石/战魂；需产品明确在线时长统计口径（当日累计/一次性）与领取方式；
2. `charge_first_time` 越南首充、`internet_cafe_bonus` 越南网吧奖励在旧客户端源码中无实现证据（`code` 0 命中），仅 `ui_buttons` 有入口名；需越南业务方提供规则/协议/奖励配置后再评估，**禁止凭名字编造**；
3. 对应分支与配置标注 `region: vn`，默认构建不开启。

---

## 四、验收与门禁

- 若走 D-F09-1：更新文档/backlog 登记即可，无代码门禁。
- 若走 D-F09-2/3：三包串行 `typecheck` + `vitest run`（`--maxWorkers=10`）；任何奖励/URL/渠道参数均须有产品/业务方书面来源注释（`// ref:`），禁止用 `texts` 或猜测补全。

---

## 五、待拍板事项（2026-12-31 已拍板：选 D-F09-1，以下问题关闭）

1. 目标发行区域（国服 / 越南 / 通用）是否需要手机绑定与越南运营活动；
2. 手机绑定的奖励内容与绑定渠道协议（原版无表，服务端下发）；
3. 原 `Global.mobile_url` 是否仍可访问，若已失效则直接走 D-F09-1 下线。
