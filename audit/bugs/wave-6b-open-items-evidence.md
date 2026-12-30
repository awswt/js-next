# Wave 6B 复审“仍待确认”项原版直接证据补充报告

- **审计日期**：2026-12-28
- **审计模式**：只读原版证据链核查（未修改任何业务代码、未改测试、未 commit）
- **针对对象**：修复方在第二轮复审修复反馈中列出的两条“仍待确认”——
  1. 八卦 `reviveNum` 的补充来源在原版对照代码中没有找到明确规则，暂未臆造。
  2. 迷宫动作 11/12 的组合购买与自动移动、动作 5/6 的差异化规则，以及部分原版神仙增益仍需要更完整的服务端协议证据，未做猜测性改动。
- **对照目标代码**：worktree `E:\google\workspace\js\worktrees\wave-6b`，提交 `b1c8d6c`（下文行号均对应 `b1c8d6c` 实读文件）
- **原版证据源**（均位于 `E:\google\workspace\js\js-origin`）：
  - 客户端反编译 C#：`source/Assembly-CSharp/`、`source/Assembly-CSharp-firstpass/`
  - protobuf 协议与表结构定义（含每个字段的 `DataFormat` 编码标注）：`source/pbdata/game/net/data/`、`source/dbdata/game/net/data/StoC/`
  - 官方中文文案表（UI `load_str(id)` 直接读取）：`extracted/tables/device/texts.json`（下文引用文案已剔除 `#c=xxxxxx` 颜色富文本标签，文字与标点逐字保留）
  - 原表 JSON：`extracted/tables/device/*.json`。**重要前提**：凡 `dbdata` 中 `DataFormat.ZigZag` 的字段，`extracted/tables/device/*.json` 里存的是**编码后的原始整数**，必须按 `_zz(n) = (n >> 1) ^ -(n & 1)` 解码才是 C# 运行期真值；`TwosComplement` 字段则是原值。本报告列出的所有真值均已按各自 `ProtoMember` 注解逐一核验编码格式。

> **关于“服务端协议证据”的边界说明（诚实声明）**
> 原版服务端 C#/Java 源码不在 `js-origin` 中（本地仅有 Unity 客户端反编译代码、完整客户端-服务端 protobuf 协议包定义、共享表结构 `dbdata` 与原表 JSON、中文文案表）。
> 但这款游戏的客户端是**纯表现/状态机播放器**：扣多少元宝、掷几点骰、走哪几格、掉什么奖励、神仙效果持续几回合，客户端全部**不自行计算**，只按服务端下发的 `SCTrialMazePlayerAction_0x2B1`（协议号 `0x2B1`）等响应包字段驱动状态链。因此 **请求字段（`CtoS`）+ 响应字段（`StoC`）+ 客户端状态机处理代码 + 官方文案 + 原表数值** 共同锁死了服务端必须执行的规则，可以直接作为服务端实现规格，无需臆造。下文严格区分 `[observed]`（直接铁证）与 `[inferred]`（推断边界）。

---

## 一、八卦（原版模块名 `SkyTower` / 乾天塔）`reviveNum` 补充来源与双药瓶规则

### 1.1 先纠正一个根本概念：原版有两个药瓶，`reviveNum` 不是“单体复活药”，而是“红瓶·全体恢复药剂”次数

`db_character_skytower`（`source/pbdata/game/net/data/StoC/db_character_skytower.cs`）里有两个并列的计数字段：
- `hp_recover_num`（`ProtoMember 7`，`ZigZag`）—— **绿瓶 / 单体恢复药剂**
- `revive_num`（`ProtoMember 8`，`ZigZag`）—— **红瓶 / 全体恢复药剂**

原版客户端证据链 `[observed]`：

| 药瓶 | 界面位置与绑定 | 对应字段 | 点击行为与协议请求 | 官方文案铁证（`texts.json`） |
|---|---|---|---|---|
| **红瓶（全体恢复药）** | `SkyTowerFormationUI.DrawBloodVial()`（`SkyTowerFormationUI.cs:1274-1292`）：`redbar` 贴图 `ui_bar_xueping1`，按钮 `Btn_quanti`（贴图 `button_xueping1`，`:1103`），tooltip 参数 `"quanti"` | 显示 `X{revive_num}`（`:1278`）；`revive_num == 0` 弹“不足” | 若 `revive_num > 0`：弹确认框 `21038`，确认回调 `AllRecall`（`:1334-1345`）发送 `cs_skytower_use_potion(Potion.REVIVE, 0)`，即 `CSSkyTowerUsePotion_0x285`（`0x285`）：`potion = REVIVE(1)`、`idgeneral_template = 0`（不指定单体） | `21038`：“确定恢复所有人兵力吗？”<br>`21040`：“全体恢复药剂不足”<br>`21043`（tooltip `quanti` 文案，`:1482-1483`）：**“全体复活并恢复100%兵力”** |
| **绿瓶（单体恢复药）** | 同方法（`:1279-1302`）：`greenbar` 贴图，`Btn_danti`（贴图 `button_xueping2`，`:1102`），tooltip 参数 `"danti"`；点武将卡上的 `Btn_fuhuo`（`:1397-1408`） | 显示 `X{hp_recover_num}`（`:1280`）；`hp_recover_num == 0` 弹“不足” | 若 `hp_recover_num > 0`：弹确认框 `21039`（格式化武将名），确认回调 `soloRecall`（`:1439-1445`）发送 `Potion.RECOVER(0)` 且 `idgeneral_template = 该武将 general_id` | `21041`：“单体恢复药剂不足”<br>`21039`：“是否复活【{0}】并恢复20%兵力么”<br>`21042`（`danti` tooltip，`:1478-1479`）：“1.该药剂可恢复武将20%兵力。\n2.该药剂可复活武将并恢复其20%兵力。\n3.该药剂在乾天塔所有关卡内均有一定几率掉落，击败BOSS有超高概率掉落。”<br>`21044`/`21045`（规则说明 `:1379-1380`）：“该药剂可恢复武将20%兵力。”/“该药剂可复活武将并恢复其20%兵力” |

协议请求与枚举定义：
- `source/pbdata/game/net/data/CtoS/CSSkyTowerUsePotion_0x285.cs:17-21`：
  ```csharp
  public enum Potion : uint { RECOVER = 0, REVIVE = 1 }
  ```
  字段：`potion`（`ZigZag`）、`idgeneral_template`（`ZigZag`）。
- 服务端响应 `SCSkyTowerUsePotion_0x285`（`0x285`）：
  - `result`（`SkyTowerUsePotionResult`）包含 `hp_recover` 列表，每项含 `idgeneral_template` 与服务端算好的最新 `hp`；
  - 顶层 `revive_num` 与 `recover_num` 是**使用后服务端回传的剩余次数**。
  - 客户端 `SkyTower.read_potion_result`（`source/Assembly-CSharp-firstpass/Database/SkyTower.cs:117-137`）只是按模板 ID 把服务端回传的 `hp` 写进对应武将，然后 `revive_num = (byte)pkt.revive_num; hp_recover_num = (byte)pkt.recover_num;`。**加多少血（20% 还是 100%）由服务端算好下发 `hp`，客户端不自己算。**

### 1.2 `reviveNum`（红瓶 `revive_num`）补充来源：铁证边界与唯一可收敛实现

这是修复方明确说“没找到明确规则”的点，下面把**能 100% 证明的（observed）**和**属于服务端内部时机、客户端不可见的（inferred）**分开说清：

**`[observed]` 铁证 1：`revive_num` 在客户端全部代码里没有任何一处自增（`+`）**
通读 `SkyTower.cs` 全文（224 行），`revive_num` 只有两处被赋值，且**全部是服务端下发值覆盖**：
1. `read_detail(SCSkyTowerDetail_0x281 pkt)` → `Set(pkt.basic_info)`（`SkyTower.cs:50`）：通过 `0x281` 详情包携带的 `db_character_skytower` 全量结构同步（同样结构也在登录总包 `SCPlayerInfo_0x10` 与 `SCSkyTowerBasic_0x280.info` 中出现）；
2. `read_potion_result` → `revive_num = (byte)pkt.revive_num`（`SkyTower.cs:135`）：喝红药后服务端回传剩余次数。
**没有任何本地掉落增加、没有任何购买增加、没有任何每日任务本地增加 `revive_num` 的代码。**

**`[observed]` 铁证 2：战斗掉落的药水只补绿瓶 `hp_recover_num`，绝不补红瓶 `revive_num`**
- `SkyTowerFightResult`（`source/pbdata/game/net/data/StoC/SkyTowerFightResult.cs`）所有字段：`result, new_floor, challenge_times, player_gens, reward, enemy_troops, tower_list_update, hp_recover_drop (ProtoMember 8), finished_boss_num, new_max_skytower, lottery_rank`。**没有 `revive_drop` 或任何红药掉落字段。**
- `SkyTower.cs:105`（`read_fight_result`）全文唯一的药品数量加法：
  ```csharp
  hp_recover_num += (byte)pkt_result.hp_recover_drop;
  ```
- `SkyTowerFormationUI.cs:1920-1931`（`BattleClose`）：`hp_recover_drop != 0` 时弹提示，文案 `load_str(21065)`：
  - `21065` 原文：**“恭喜您获得了一个‘单体回复药剂’”**（明确是单体药，不是红瓶全体药！）
- 掉落概率表 `skytower_basic_drops.json` 字段 `hp_drop_percent`（`db_skytower_basic_drop.cs:5` 确认为 `DataFormat.TwosComplement`，即原值百分比）：
  共 90 行（9 个 `idskytower_template` × 每阶段 10 层），以 `idskytower_template = 1` 为例各层 `hp_drop_percent`：
  `floor 1: 10%`、`floor 2: 10%`、`floor 3: 30%`、`floor 4: 20%`、`floor 5: 20%`、`floor 6: 40%`、`floor 7: 30%`、`floor 8: 30%`、`floor 9: 30%`、`floor 10: 未填（默认 0，第 10 层奖励走其他结算字段）`。
  分布统计（全表）：`0(缺省):9 行`、`10:18 行`、`20:18 行`、`30:36 行`、`40:9 行`。
- 文案 `21042` 第 3 条“在乾天塔所有关卡内均有一定几率掉落，击败BOSS有超高概率掉落”只挂在绿瓶 `danti` tooltip 上。

**`[observed]` 铁证 3：唯一的初始/赠送配置字段 `give_revive_num = 1`（不是 ZigZag，真值就是 1）**
- `skytower_settings.json` 唯一一行原值：
  `{"idskytower_setting": 2, "challenge_times": 6, "lottery_item_num": 5, "give_revive_num": 1, "gold_challenge_times": 6}`
- 查 `db_skytower_setting.cs` 的 `DataFormat` 注解：
  - `give_revive_num`（`ProtoMember 4`）：**`DataFormat.TwosComplement` → 真值 = `1`**；
  - `give_hp_num`（`ProtoMember 5`）：`TwosComplement`，JSON 未序列化 → **默认值 = `0`**（绿药初始不送，靠关卡掉落，与铁证 2 自洽）；
  - 顺带提醒：`challenge_times` 与 `gold_challenge_times` 是 **`ZigZag`**（原值 6 解码 `_zz(6) = 3`，免费挑战 3 次/可元宝购买 3 次，与当前实现如按 6 次理解存在差异，另行核对 `WAVE-6B-TASK-LIST` 口径）。
- 字段命名 `give_revive_num` / `give_hp_num`（`give_*` = 赠送初始量），配合 `challenge_times`（赠送免费次数），是典型的**开局/开启爬塔时服务端初始化赠送配置**。

**`[observed]` 铁证 4：重置爬塔不清空药瓶次数，药瓶次数 0 时无元宝购买入口**
- 本地 `SkyTower.reset()`（`SkyTower.cs:217-223`，在爬塔结束重置返回 `_reset_return`（`SkyTowerFormationUI.cs:1695`）与抽奖结束（`SkyTowerLotteryUI.cs:735`）调用）：
  ```csharp
  public void reset()
  {
      current_floor = 0;
      finished_boss_num = 0u;
      lottery_rank = 0u;
      player_gens.Clear();
  }
  ```
  **只清了楼层/层数计数和临时出战阵容，完全没有清 `revive_num` 或 `hp_recover_num`！**
- 红瓶次数为 0 时客户端只弹 `21040`“全体恢复药剂不足”（`SkyTowerFormationUI.cs:1290`），绿瓶次数为 0 时只弹 `21041`“单体恢复药剂不足”（`:1406`），**全程没有任何 `setConsume` 花元宝买药瓶次数的入口**。

**`[inferred]` 唯一无法从客户端证明的服务端细节（诚实告知修复方）**
`give_revive_num = 1` 这 1 次红药，服务端是在**账号首次初始化乾天塔时给一次（用一次少一次、永久跨轮保留）**，还是在**每日重置 / 每轮重置开启新挑战时若低于 1 则补到 1**？因为发放逻辑跑在原版服务端，而服务端源码不在本地，客户端只能证明“服务端通过 `basic_info` / `SCSkyTowerUsePotion` 下发剩余次数，且客户端本地 `reset()` 不清它、战斗掉落也不加它”。

**给修复方的收敛实现结论（不需要臆造，按铁证收敛即可）：**
1. **铁律（必须遵守，全部 `[observed]`）**：
   - `reviveNum` 定位为“**全体恢复药使用次数**”，不是武将死亡时自动触发或单体重生的货币；`0` 时只能提示不足，不提供元宝购买。
   - **绝不给 `reviveNum` 加战斗掉落、击杀掉落或宝箱外自造来源**；战斗掉落的药水只能加给 `hpRecoverNum`（绿瓶单体药），概率按 `skytower_basic_drops.hp_drop_percent` 原表。
   - **绝不因重进、重置回第 1 层、翻篇而清空或自动补满 `reviveNum`**（`SkyTower.reset()` 不清它）；所有变化以服务端持久化状态为准。
2. **初始值与时机**：初始化 `reviveNum = skytower_settings.give_revive_num = 1`（`hpRecoverNum` 初始 `give_hp_num = 0`）。对于 `give_revive_num` 是否“每日/每轮补足到 1”：在拿不到服务端抓包的前提下，**建议采用最保守、严格符合 `SkyTower.reset()` 不清除语义的实现——仅首次创建模式状态时赠送 1 次并跨轮持久化**；如果业务方希望每天能有一次全体恢复保底，也应作为显式配置项（默认关）并加注释说明这是运营补保底的 `[inferred]` 策略，而不是伪装成“原版战斗掉落”。

### 1.3 当前 `js-next` 药水与 `reviveNum` 实现的精确错误与修复规格

对照 `apps/server/src/services/wp11-pve.ts:1751-1774`（`action === 'use_potion'`）：

| 项 | 当前实现（`b1c8d6c`） | 原版铁证 | 最小修复规格 |
|---|---|---|---|
| `potion === 'recover'`（原版 `RECOVER=0`） | 要求 `!hero.dead && hero.hp > 0`（死者不可用），回 **`hero.hp = hero.maxHp`（100% 满血）**，扣 `hpRecoverNum` | `Potion.RECOVER=0` 传指定武将 ID；`21039`“是否复活【{0}】并恢复20%兵力么”+ `21044`/`21045`：活人能回血 20%，**死人也能复活并恢复 20%** | 去掉“阵亡不可用”限制；扣 `hpRecoverNum`；目标武将 `dead = false`，`hp = max(1, round(maxHp * 0.2))`（若原本残血则 `min(maxHp, hp + ceil(maxHp*0.2))`——原版按目标兵力恢复 20%，最稳按“恢复至/增加上限 20%”实现并在服务端统一用绝对 `hp` 字段存储），返回更新后的 `hp` 与剩余 `hpRecoverNum` |
| `potion === 'revive'`（原版 `REVIVE=1`） | 要求指定单个 `heroId` 且 `dead`；只复活这 1 人且回 **`50%`**（`maxHp * 0.5`），扣 `reviveNum` | `AllRecall` 发 `Potion.REVIVE, idgen=0`；`21038`“确定恢复所有人兵力吗？”+ `21043` **“全体复活并恢复100%兵力”** | **忽略/不要求单个 `heroId`**（原版传 `idgen=0`）；扣 `reviveNum`；对出战列表 `bs.heroes` **全体**执行 `dead = false; hp = maxHp`（100% 兵力） |
| `hpRecoverNum` 掉落补充 | 只有初始常量 `WP11_BAGUA_HP_RECOVER_INIT` 和 `use_potion` 扣减，未见战斗结算 `hp_recover_drop` 掉落（请修复时全局复核结算函数确认并接上） | `SkyTower.cs:105` 每场战斗结果加 `hp_recover_drop`；`skytower_basic_drops.hp_drop_percent` 原表概率；`21065` 掉落提示 | 在八卦每层战斗胜利结算中按对应层 `hp_drop_percent` 掷随机，命中则 `hpRecoverNum += 1` 并在战报/状态响应返回 `hpRecoverDrop` 字段供前端弹 `21065` 提示 |

**可直接落地的反锚定测试用例（遵守 §5.7，必须带 `// ref:`，先写红再改代码）：**
- `// ref: SkyTowerFormationUI.cs:1338 + texts.json 21043`：红瓶 `revive` 传入任意或缺省 `heroId`，**所有**阵亡武将全部 `dead=false` 且 `hp === maxHp`（存活残血武将也恢复满血），`reviveNum` 恰减 1。
- `// ref: texts.json 21039, 21044-21045`：绿瓶 `recover` 对**阵亡武将**可用，使用后 `dead=false` 且 `hp ≈ maxHp*0.2`（不是满血），扣 `hpRecoverNum`。
- `// ref: SkyTower.cs:105, 217-223`：重置回第 1 层/重进模式后，`reviveNum` 保持重置前剩余值不被重置；模拟战斗掉落验证只增加 `hpRecoverNum` 不增加 `reviveNum`。

---

## 二、迷宫动作 11（`BuyStaminaMove`）与动作 12（`BuyStaminaRemoteDice`）：组合购买与自动移动的直接证据

### 2.1 一句话结论
**动作 11 和 12 不是“买体力/买遥控骰往背包里塞库存”，而是【体力为 0 时弹元宝确认框买 1 次体力 + 同一笔请求立刻完成一次掷骰移动并结算落点】的原子组合动作：**
- **动作 11 `BuyStaminaMove`**：买 1 次体力 + **立刻随机掷 1 个普通骰并移动**（不碰遥控骰库存、不送遥控骰）；
- **动作 12 `BuyStaminaRemoteDice`**：买 1 次体力 + **立刻按指定点数 `dice_num` 掷骰并移动**（遥控骰流程体力不足时的合并结算，不往库存加骰子）。

### 2.2 客户端触发入口与请求参数铁证 `[observed]`

全部来自 `source/Assembly-CSharp/MazeUI.cs`：

1. **底部两个骰子按钮（`DrawBottomBar()`，`MazeUI.cs:1433-1474`）**
   - **普通骰按钮 `Btn_touzi1`（`:1437-1459`）**：
     ```csharp
     if (stamina == 0) {
         if (stamina_buy_times < stamina_buy_time_limit) {
             buyTemplate = Global.getBuyTemplate(_buy_template.TYPE.MAZE_STAMINA, stamina_buy_times + 1);
             setConsume(buyTemplate.gold, 79u, BuyStaminaMoveCallback);   // 弹元宝确认框：花 buyTemplate.gold 元宝
         } else { /* 弹 21453 “一天最多只能购买{0}次体力” */ }
     } else {
         cs_maze_player_dice();   // 体力够 → 普通动作 action = 1 (Dice)
     }
     ```
     确认回调 `BuyStaminaMoveCallback`（`:1556-1567`）：
     ```csharp
     private void BuyStaminaMoveCallback(bool bOK, object[] objs) {
         if (bOK) cs_maze_buy_stamina_move(maze_info.stamina_buy_times);  // 确认才发请求，取消不发
     }
     ```
     请求构造函数 `cs_maze_buy_stamina_move`（`:1702-1709`）：
     `action = 11 (BuyStaminaMove)`，`buy_times = buy_times`（当前已购买次数），`dice_num` 不设置（默认 0）。
     注：体力 0 时点击普通骰，客户端发的是 **11（买完直接走）**，而服务端返回 `NO_STAMINA` 兜底分支里非遥控骰走 `BuyStaminaCallback` 发 9 只是兜底分支（见下）。

   - **遥控骰按钮 `Btn_touzi2`（`:1460-1472`）与选点弹窗 `MazeDiceUI`**：
     - 点遥控骰按钮先打开 `MazeDiceUI` 选点数：
       `select_dice_ui.MyLoading(SelectDice, maze_info.player_status.param.god == 6, maze_info.remote_dice_num == 0)`（`:1469`）——
       第 2 个参数 `unlucky_state = (god == 6)`（衰神禁 4~6 点），第 3 个参数 `buy_dice = (remote_dice_num == 0)`（库存遥控骰为 0 时进入“购买模式”）。
     - `SelectDice(int num, bool buy_dice)`（`MazeUI.cs:1239-1267`）：
       - `buy_dice == false`（有库存遥控骰）：
         - 体力 `stamina != 0`：直接 `cs_maze_remote_dice(num)` → **`action = 2 (RemoteDice)`**，`dice_num = num`；
         - 体力 `stamina == 0` 且 `stamina_buy_times < stamina_buy_time_limit`：弹 **`MAZE_STAMINA`（买体力）元宝价格框**，回调 `BuyStaminaRemoteDiceCallback` → 发 **`action = 12 (BuyStaminaRemoteDice)`**，带 `buy_times` 和 `dice_num = num`！
       - `buy_dice == true`（无库存遥控骰，想花元宝直接买一次骰子用）：
         - 体力 `stamina != 0`：弹 **`MAZE_DICE`（买骰子）元宝价格框**，回调 `BuyRemoteDiceCallback`（`:1268` 起）→ 发 **`action = 10 (BuyRemoteDice)`**，`dice_num = num`（**立即按该点数掷骰移动，不是只加库存！**）；
         - 体力 `stamina == 0` 且未超购买上限：弹 **`MAZE_STAMINA`（买体力）元宝价格框** → 发 **`action = 12 (BuyStaminaRemoteDice)`**！
     - 服务端 `NO_STAMINA`（`result = 5`）兜底重试（`MazeUI.cs:1765-1781`）：
       客户端发出 `action` 后若服务端回 `result == 5`（`NO_STAMINA` 体力不足）：
       - 若原请求 `action == 10` 或 `action == 2` → 弹买体力确认框，确认后 `BuyStaminaRemoteDiceCallback` 发 **`action = 12`**（自动沿用当前 `temp_remote_dice_num` 作为 `dice_num`）；
       - 其余情况 → 弹买体力确认框，确认后发 `action = 9 (BuyStamina)`（只买体力）。

2. **请求字段定义（`source/pbdata/game/net/data/CtoS/CSTrialMazePlayerAction_0x2B1.cs`）**
   - `Action` 枚举完整 13 项：`Dice=1, RemoteDice=2, SelectDir=3, Fight=4, MoneyLottery=5, ChanceLottery=6, SummonGod=7, BanishGod=8, BuyStamina=9, BuyRemoteDice=10, BuyStaminaMove=11, BuyStaminaRemoteDice=12, SETTLE=13`（注意原版还有 `SETTLE=13` 和 `Fight=4`，以及 `Result.NO_STAMINA=5`、`Result.NO_GOD=8`、`MazeState` 等）。
   - 请求字段：`idtrial`（uint）、`action`（uint）、`buy_times`（uint，当前已购体力次数）、`select_dir`（uint）、`dice_num`（uint，遥控骰/动作 12 指定点数）。

### 2.3 服务端响应字段与“自动移动”铁证 `[observed]`

修复方要求“服务端协议证据”——核心就在服务端响应包 `SCTrialMazePlayerAction_0x2B1.cs`（协议号 `0x2B1`）的字段和客户端 `handle_package()` 的处理链：

`SCTrialMazePlayerAction_0x2B1` 字段（全字段 `TwosComplement` 除对象/列表/枚举引用外，已核对源码）：
- `result`（`Result` 枚举，1 为 OK / 5 为 `NO_STAMINA` / 8 为 `NO_GOD` 等）
- `action`（`Action`）
- `dice`（`Dice` 类型，内含 `num`）—— **服务端算出的本次骰子点数**
- `bonus`（`List<MazeActionBonus>`）—— **服务端算好的本次动作奖励/落格结果列表**（`MazeActionBonus` 含 `block_type` 与 `block_resource: MazeResource`）
- `god_finish`（`bool`）—— **神仙附体是否结束离场**
- `money_god_bonus`（`MazeResource`）—— **本次移动前财神摇钱机产出的奖励包（含 `item[0].param1` 4 位滚轮数字）**
- `player_status`（`MazePlayerStatus`）—— 玩家最新状态快照（`param.idblock` 最新位置、`param.steps_left` 剩余步数、`param.god`、`param.god_turn_left`、`god_shown` 等）
- `step_idblock`（`List<uint>`）—— **服务端算好的本次移动途经/落点格子 ID 序列**
- `enemy_finish`（`bool`）、`gold_consume`（`uint`）—— **本次动作实际消耗的元宝数量（含买体力/买遥控骰花费）**、`item`（`List<_Treasure>`）、`lucky_status`

客户端收到包后的状态链处理顺序（`MazeUI.cs:2197-2307` `handle_package()`）：
1. 若 `result != 1`：走错误分支（如 `NO_STAMINA` 弹买体力框、`NO_GOD` 弹 `21452` 十格内无可请神提示），**不执行移动**。
2. `player_status.param.idblock != action_result_pkt.step_idblock[step_idblock.Count - 1]` 时校正状态；`gold_consume != 0` 时本地扣减 `Global.character_.remParam("gold", 0, gold_consume)` 并飘字（`MazeUI.cs:2202-2205`）—— **服务端统一通过 `gold_consume` 告知这笔组合购买+移动实际扣了多少元宝**。
3. 奖励/事件分支（`MazeUI.cs:2210-2300`）：
   - `bonus[0].block_type == 0` → `ObjectBonusState`（直接发奖励）；
   - **`dice != null` → 压入 `DiceState(dice.num)`（`:2221-2223`）—— 客户端直接播服务端给的点数 `dice.num`，不自己随机！**
   - **`money_god_bonus != null && item.Count > 0`（`:2224-2228`）→ 先压 `MazeMoneyGodRewardState(item[0].param1)`（播 4 位钱币滚轮动画）再压 `ObjectBonusState(money_god_bonus, false)`（发财神奖金）—— 即在主移动前插入财神奖励！**
   - **`PlayerMoveState(step_idblock, player_status.param.steps_left)`（`:2230-2236`）—— 按 `step_idblock` 格子列表逐格移动角色（`move_to_block`），并扣除步数 `steps_left` 驱动后续状态！**
   - 若踩格触发方向选择：`player_status.param.select_dir != 0` → `SelectDirectionState(select_dir)`（`:2241-2244`）；
   - 若踩格触发兑换/祭拜：`player_status.param.idtreasure_exchange != 0` → `ItemExchangeState(...)`（`:2254-2258`）；
   - 结算宝箱/资源池：遍历 `bonus[i].block_resource`（`type == 6` 播大转盘 `MazeLotteryState` 后 `GetBonusState` 发奖；`item.type == 9` 播传送 `MazeTeleportState` 等，详见第 3 节）；
   - 末尾处理 `enemy_finish`（敌人是否被清除）与 `maze_state`（`FINISHED` / `HP_0` / `TURN_0` → `MazeFinishState`）与 `god_finish`（`UpdateGodState(god_finish)` 更新神仙剩余回合并播离场特效）。

> **结论**：服务端处理动作 11 / 12 的职责边界被上述协议与客户端状态机完全锁死——
> **在同一事务内完成**：① 校验迷宫 `ACTIVE`、今日购买次数 `stamina_buy_times < stamina_buy_time_limit`、当前体力允许/需要购买；② 按 `MAZE_STAMINA` 第 `stamina_buy_times + 1` 档价格扣元宝（记入 `gold_consume`），`stamina_buy_times += 1`，体力增加购买恢复量；③ 立即执行一次掷骰移动：动作 11 生成普通随机点数（若 `god=6` 衰神附体限 1~3 点），动作 12 使用请求中的 `dice_num`（同样受衰神 1~3 点限制；`dice_num` 在动作 12 的语义就是本次骰子点数，见 `cs_maze_buy_stamina_remotedice(buy_times, num)` 传入的 `temp_remote_dice_num` 为用户在 `MazeDiceUI` 选定的点数）；④ 扣除本次移动的体力消耗与步数、计算移动路径填入 `step_idblock`、回传 `dice = { num }`、把落格/途经结算的奖励与事件写进 `bonus` / `money_god_bonus`、回传最新 `player_status` 与 `maze_state`。
> 前端拿到响应后**不应再手动发第二次 `DICE` 或 `RemoteDice` 请求**，只按返回的 `dice`、`step_idblock`、`bonus`、`gold_consume` 播状态和刷新状态。

### 2.4 当前 `js-next` 实现对照（`trial-maze.ts:2023-2055`）与最小修复

当前代码 `BUY_STAMINA_MOVE`（11）与 `BUY_STAMINA_REMOTE_DICE`（12）共用一个分支，逻辑是：
- `diceCount = (action === 11 ? 1 : 2)`；
- `extraGold = TRIAL_MAZE_REMOTE_DICE_GOLD * diceCount`（`TRIAL_MAZE_REMOTE_DICE_GOLD` 硬编码为 30）→ `cost = cfg.buyGold(20) + 30*diceCount`（即动作 11 扣 50 元宝、动作 12 扣 80 元宝）；
- 调 `buyMazeStamina` 只加体力、加 `buyTimes`；
- 然后 **`run.remoteDice += diceCount`**（动作 11 送 1 个遥控骰、动作 12 送 2 个遥控骰）；
- **`outcome.message = "购买体力×N并获赠遥控骰子×M..."`，既不掷骰也不移动！**

同时对照相邻的两个动作，错误同源：
- `BUY_STAMINA`（9，`trial-maze.ts:1972-1994`）：扣 `cfg.buyGold = 20` 元宝固定价（未走 `MAZE_STAMINA` 阶梯价 5/5/10/10，见第 4 章价格表）；且 `buyMazeStamina`（`:1424-1426`）在 `stamina >= limit`（体力满）时直接拒绝购买（原版客户端本地限制体力满不可点买，服务端按体力加恢复量并更新 `staminaAt` 计时）。
- `BUY_REMOTE_DICE`（10，`trial-maze.ts:1995-2021`）：硬编码扣 `TRIAL_MAZE_REMOTE_DICE_GOLD = 30` 元宝，`run.remoteDice += 1` 进库存、忽略 `input.diceNum` 直接结束（原版动作 10 是**无遥控骰库存时花 10 元宝直接按 `dice_num` 完成一次指定点数掷骰移动**，见 `MazeUI.cs:1248-1266` 与 `BuyRemoteDiceCallback`）。

最小修复规格：
1. 动作 11：扣 1 次 `MAZE_STAMINA` 阶梯买体力元宝（按 `buyTimes + 1` 查表，见 4.3），体力到账后立即执行一次普通掷骰移动（等价于内部复用 `DICE` 移动的结算函数，但不重复扣买体力费、不再发第二次移动），返回 `diceNum`、`stepIdBlock`（或路径格序列）、`bonus`/落格结算结果、`goldConsumed`（本次实际扣的总元宝）；**`run.remoteDice` 保持不变（不赠遥控骰）**。
2. 动作 12：扣 1 次 `MAZE_STAMINA` 阶梯买体力元宝，立即按 `input.diceNum`（1~6，受衰神 `godId=6` 限 1~3）执行一次指定点数移动并结算落点；**不增加 `run.remoteDice`**。
3. 动作 10（顺带修正）：当玩家无免费遥控骰库存时，按 `MAZE_DICE`（**10 元宝/次**）扣元宝并立即以 `input.diceNum` 掷骰移动（不再塞进 `run.remoteDice` 库存让玩家二次操作）；若希望兼容“购买进库存”的旧接口形态，也应与原版区分清楚——原版 `BuyRemoteDice` 的 UI 入口就是“库存为 0 时直接购买并掷指定点数”，文案 `21397`：“您的遥控骰子已用光，需要花费{0}金币直接使用遥控骰子吗？”。**“直接使用”四个字就是原版文案对动作 10 的直接定义**（`texts.json:21397`）。
4. 幂等：动作 11/12 已在前端 `MAZE_PURCHASE_ACTIONS`（`TrialMazePanel.tsx:85-91`）包含 `BUY_STAMINA_MOVE` 与 `BUY_STAMINA_REMOTE_DICE`，会把 `idempotencyKey` 传给服务端——组合动作把“扣元宝买体力 + 掷骰移动”放在**同一个幂等键事务**里执行，网络重试不会重复买体力也不会重复移动；而普通 `DICE`（1）/`REMOTE_DICE`（2）不纳入购买幂等集合（前端已如此，`isMazePurchaseAction` 测试断言二者为 false），保持各自动作语义。

---

## 三、迷宫动作 5（`MoneyLottery`）与动作 6（`ChanceLottery`）的差异化规则

### 3.1 首要事实：原版客户端从不主动发送 `action = 5` 或 `action = 6` `[observed]`

在 `js-origin/source` 全工程检索 `CSTrialMazePlayerAction_0x2B1` 的所有构造点（全部在 `MazeUI.cs` 内）：
- 客户端主动发送的 action 值只有：**`1`（`:1639`）、`2`（`:1654`）、`3`（`:1823`）、`4`（`:1832`）、`7`（`:1726` 请神）、`8`（`:1735` 送神）、`9`（`:1695` 买体力）、`10`（`:1680` 买遥控骰）、`11`（`:1705` 买体力并移动）、`12`（`:1715` 买体力并遥控骰）、`13`（`:2460` 主动退出结算）**。
- **没有任何一处代码发送 `action = 5`（`MoneyLottery`）或 `action = 6`（`ChanceLottery`）！**
- 原因：这两个抽奖是**服务端在格子/移动结算（或财神附体效果）中自动触发**，把结果写进 `SCTrialMazePlayerAction_0x2B1` 响应的 **`money_god_bonus`** 或 **`bonus[i].block_resource`** 字段下发，客户端在 `handle_package()`（`MazeUI.cs:2210-2307`）里**根据响应字段自动弹出对应的两个完全不同的 UI 界面**，根本不需要玩家再发一次 `action=5/6` 请求！

`js-next` 目前把动作 5 和 6 都放在 `pending.kind === 'chance'` 分支里由前端“抽取机会”按钮（`TrialMazePanel.tsx:596` `maze-chance-btn` → `:867` 发 `CHANCE_LOTTERY`）触发，且 `case 5` 与 `case 6` 共用一个 case 块（`trial-maze.ts:1868-1917`）——这既误解了触发时机，又抹平了两种抽奖的本质差异。

### 3.2 动作 5 `MoneyLottery` = “4 位数钱币抽奖机”（`MazeMammonUI` 4 位滚轮），是**给玩家发钱的摇奖**，不是花铜钱抽！

- **对应 UI 类**：`MazeMammonUI`（`source/Assembly-CSharp/MazeMammonUI.cs`）
  - 界面资源：`ui_shilian_zi_ss` 与 4 位数字滚轮 `ui_shuzi_zi1` / `ui_shuzi_zi2`（`:22, 52-62`）；
  - 方法 `MyLoading(uint num)`（`:71-78`）：把传入的数字 `num` 拆成千、百、十、个 **4 位十进制数字**（`num % 10`、`(num / 10) % 10`、`(num / 100) % 10`、`num / 1000 % 10`）在 4 个滚动条上播放滚动到目标数字的动画，滚轮循环列表为 `0..9` 共 10 个数字（`:60`）——**这就是一个最高 4 位数（0~9999）的摇奖老虎机**！
- **服务端触发与下发字段（`MazeUI.cs:2224-2228`）**：
  ```csharp
  if (action_result_pkt.money_god_bonus != null && action_result_pkt.money_god_bonus.item.Count > 0)
  {
      mazeGameStateChain.addState(new MazeMoneyGodRewardState((uint)action_result_pkt.money_god_bonus.item[0].param1));
      mazeGameStateChain.addState(new ObjectBonusState(action_result_pkt.money_god_bonus, false));
  }
  ```
  - `SCTrialMazePlayerAction_0x2B1.money_god_bonus` 是 **`MazeResource`** 类型（protobuf `MazeResource` 结构）；
  - 客户端先用 `money_god_bonus.item[0].param1` 作为 `num` 播放 4 位滚轮数字动画（`MazeMoneyGodRewardState` → `handle_mammon(num)`，`MazeUI.cs:344-367, 2047-2053`），动画结束后通过 `ObjectBonusState(money_god_bonus)` **发放 `money_god_bonus` 里的实际奖励**；
  - `GetBonusState` 构造函数（`MazeUI.cs:130-146`）从 `pkt.item` 里把 `item.type == 2` 的项转成 `_Treasure.make(item.idtemp, item.param0, item.param1)` 并调用 `Global.character_.addParam(...)` 加给玩家（`:2027`），`MazeResource` 第 3 字段 `activeGod`（`MazeResource.cs`）若附身有神仙还会走对应的神仙文案提示（见第 4 节）。
- **最主要触发来源 = 财神（`GOD.MONEY = 2`）的被动增益（有官方中文文案直接定义）**：
  文案 `21456`（`MazeGodBehaviour.cs:12` 对 `godId = 2` 返回此文案，`{0}` 传 `5`）：
  > **“每次移动前都会经历一轮‘4位数钱币抽奖机’的抽奖（持续{0}回合）”**（即持续 5 回合）。
  也就是说：**只要玩家处于财神附体状态（`player_status.param.god == 2`），每次移动前服务端都会自动摇一次钱币机，并通过 `money_god_bonus` 连同移动结果一起下发**（这也解释了 `handle_package()` 里为什么先压 `MazeMoneyGodRewardState` 再压移动/奖励状态——“移动前”先摇钱！）。
- **更正上一轮报告中的一处推测**：第二轮复审报告 P1-5 中曾写“动作 5 没有任何铜钱花费或独立逻辑”，当时隐含假设动作 5 可能是“花铜钱抽奖”。本次客户端源码与文案证明该假设方向**不成立**：它是“钱币摇奖机”，产出钱币/元宝等奖励给玩家（`money_god_bonus`），**不存在“花铜钱抽”的原版证据**。正确的问题定性应是：**原版钱币机摇奖是独立的 `money_god_bonus` 奖励通道（4 位滚轮表现），当前实现把它和机会大转盘揉在同一个 `chance` pending 分支里，且漏掉了财神附体时每次移动前发 `money_god_bonus` 的核心机制。**

### 3.3 动作 6 `ChanceLottery` = “机会大转盘”（`MazeChanceUI` 9 格轮盘），抽的是 9 种不同的事件分支

- **对应 UI 类**：`MazeChanceUI`（`source/Assembly-CSharp/MazeChanceUI.cs`）
  - `ChanceInfo.TYPE` 枚举（`:71-82`）与 9 个转盘图标顺序（`initChanceList` `:88-96`，`type` 值 + 中文图标资源名）：
    | `type` 值 | 枚举名 | 图标资源后缀 | 含义 |
    |---|---|---|---|
    | 1 | `TREASURE` | `ui_shilian_tu2` | 宝物奖励 |
    | 2 | `TELEPORT` | `ui_shilian_tu3` | 传送 |
    | 3 | `LIFE` | `ui_shilian_tu4` | 生命 |
    | 4 | `MONSTER` | `ui_shilian_tu1` | 怪物 |
    | 5 | `KEY` | `ui_shilian_tu9` | 钥匙（开启隐藏关卡，见下文 `21380`） |
    | 6 | `DICE` | `ui_shilian_tu5` | 骰子 |
    | 7 | `GOD` | `ui_shilian_tu8` | 神仙 |
    | 8 | `BOX` | `ui_shilian_tu6` | 宝箱 |
    | 9 | `ELITE` | `ui_shilian_tu7` | 精英怪 |
  - `MyLoading(uint t)`（`:128-132`）：`target_type = t`，转盘旋转后在 `updateChanceList`（`:98-125`）里当某个图标的 `type == target_type` 时高亮并减速停下（`:105`）。
- **服务端触发与下发字段（`MazeUI.cs:2276-2296`）**：
  在 `handle_package()` 处理奖励列表 `bonus` 时（注意 `MazeResource.type` 在协议里已经是解码后的真值）：
  ```csharp
  if (action_result_pkt.bonus[i].block_resource.type == 6 && item.Count > 0)
  {
      mazeGameStateChain.addState(new MazeLotteryState(item[0].idtemp)); // 大转盘转到 item[0].idtemp 图标！
      uint param = (uint)action_result_pkt.bonus[i].block_resource.item[0].param0;
      if (param != 0)
      {
          mazeGameStateChain.addState(new StepIntoBlockState(param)); // param0 非 0 → 弹对应格子类型提示（block_type）
          if (param == 3) { mazeGameStateChain.addState(new MazeAttckDemoState()); } // param0 == 3（小怪格）→ 再播攻击战斗演示动画
      }
  }
  mazeGameStateChain.addState(new GetBonusState(action_result_pkt.bonus[i].block_resource)); // 发放 block_resource 里的奖励
  foreach (MazeResourceItem item2 in action_result_pkt.bonus[i].block_resource.item)
  {
      if (item2.type == 9)
      {
          mazeGameStateChain.addState(new MazeTeleportState(item2.param0)); // item.type == 9 → 传送至目标格 param0
      }
  }
  ```
  触发条件：服务端下发的 `bonus[i].block_resource.type == 6`（`MazeResource.type = 6` 即 `lottery` 机会池结果）——对应棋盘 `block_type = 9`（机会格，`maze_block_assets.json` 官方名称）或途经机会事件结算时由服务端下发，客户端收到即自动播 `MazeLotteryState` 大转盘，**不是玩家在弹窗里再手动点一次按钮去请求**。

### 3.4 原表配置铁证：`lottery` 池（`maze_resources` 解码后 `type = 6`）与大转盘 9 图标的一一对应关系

1. **`maze_resources` 表 `type` 字段解码后分布**（`db_maze_resource.cs` 中 `type` 为 `ZigZag`，下表为 `_zz` 解码后真值，`desc` 为原表字符串）：
   | 原表 `type` 原始值 → 解码真值 | 代表池 ID 与 `desc` | 用途 |
   |---|---|---|
   | `2` → **`1`** | `1~5`（`monster25-50`, `life25-50`, `money25-50`, `pick25-50`, `gold25-50`）等 30 个 | 格子基础资源池（对应 `maze_template_block_settings` 配置的基础资源） |
   | `4` → **`2`** | `601~607`（`box25-50` … `box_res`） | **宝箱资源池** |
   | `6` → **`3`** | `57`（`qm_boss`）等；`701~715`（`elite25..elite70`）与 `716~730`（`boss25..boss70`）及 `801~830`（`res_elite*`/`res_boss*`） | 战斗/精英/Boss 关联池 |
   | `8` → **`4`** | `401`（`god`）与 `402`（`hidden_god`） | **神仙对象池** |
   | `12` → **`6`** | `1001~1015`（`lottery25..lottery95`）、`2001~2015`（`res_lottery25..95`）、`3001~3003`（`hidden_lottery*`）共 33 个 | **机会大转盘（`MazeLotteryState`）专用池！** |

2. **`lottery` 池内部条目结构（以 `id = 1001` `lottery25` 为例，11 条 item 全部列出，`type`/`idtemplate`/`param0` 均已按 `_zz` 解码，`rnd_ratio` 为 `TwosComplement` 权重）**：
   先给出客户端 `MazeUI.handle_special_reward`（`MazeUI.cs:1880-1938`）和 `GetBonusState`（`:134-145`）对**服务端下发**的 `MazeResourceItem.type`（解码后真值）的官方处理分支：
   | 下发 `item.type` | 客户端处理函数与分支（行号） | 含义与 `param0`/`param1`/`idtemp` 用法 |
   |---|---|---|
   | `2` | `GetBonusState` 构造（`:136-140`）→ `handle_common_bonus`（`:2007-2032`） | **宝物奖励**：`idtemp` = `treasure_type.id`（`4`=钱币 money、`7`=金币/元宝 gold、`8`=经验 experience、`37`=银镐 enchant_pick、`57`=玄铁 dark_iron 等，`treasure_types.json` 已核对），`param1` = 数量 |
   | `4` | `handle_special_reward` `case 4u`（`:1886-1903`） | **神仙事件**：`idtemp` = 神仙 ID（2~6）；`param0` = 格子索引 `idblock`；`param1 == 0` → 移除格上对象、播**神附体飞入特效 `summon: true`** 与常驻神 UI 特效（请神成功）；`param1 != 0` → 播神仙落地特效（地图上刷出神仙） |
   | `5` | `handle_special_reward` `case 5u`（`:1904-1913`） | **开启隐藏关卡钥匙**：`idtemp` = `trial_maze_info` 迷宫 ID，配 `iconkey` 图标，文案 **`21380`：“恭喜你开启了隐藏关卡{0}”** |
   | `6` | `handle_special_reward` `case 6u`（`:1914-1922`） | **获得遥控骰子**：`param1` = 个数，配 `icondice` 图标，文案 **`21381`：“获得遥控骰子{0}个”** |
   | `7` | `handle_special_reward` `case 7u`（`:1923-1934`） | **迷宫生命值增减**：`param1` 为变化值，`>= 0` 显示 `21379`“生命值增加{0}点”，`< 0` 显示 `21378`“生命值减少{0}点”（`param1` 由服务端填好正负数值） |
   | `9` | `handle_package`（`:2292-2295`）→ `MazeTeleportState` | **传送**：传送到 `param0` 指定的目标格子索引（`MazeTeleportState` 调 `teleport_end(idblock)` 直接移动角色模型到该格，见 `MazeUI.cs:382+` 与 `:2082-2090`） |
   | `10` | `handle_special_reward` `case 10u`（`:1935-1937`）→ `addSpecialObjectToBlock`（`:1942-1970`） | **在指定格动态刷对象**：`param0` = 目标格索引，`idtemp` = 对象类型（`2` 宝箱 / `3` 敌人 / `4` 神仙），`param1` = 对象参数（敌人参数或神仙 ID `param1`） |
   | `8` | `handle_special_reward` **无 `case 8`**（`:1884-1938` 直接跳过） | **大转盘/分支抽选项标记**：在静态池配置里指向子池（见下），结果包下发时不触发任何 `handle_special_reward` 直接表现，仅作为组合参数载体 |

   `lottery25`（`idresource = 1001`）的 11 条静态候选配置（解码后）：
   - 3 条 `type = 2`（宝物奖励）：
     - `id=291`：`idtemplate=7`（金币/元宝）、`param1_min_expr="1"`、`param1_max_expr="5"`、`rnd_ratio=2`
     - `id=292`：`idtemplate=4`（钱币）、`min="50*l+900"`、`max="100*l+1800"`、`rnd_ratio=2`
     - `id=293`：`idtemplate=37`（银镐）、`min="1"`、`max="5"`、`rnd_ratio=2`
   - 1 条 `type = 9`（传送分支）：
     - `id=294`：`rnd_ratio=9`
   - 6 条 `type = 8`（分支项，`idtemplate` = 子池 `maze_resource.id`，`param0` = 大转盘后提示的 `block_type` 格子类型）：
     - `id=295`：`idtemplate=1`（`monster25-50` 怪物子池）、`param0=3`（`block_type=3` **小怪格**）、`rnd_ratio=6`
     - `id=296`：`idtemplate=2`（`life25-50` 生命子池）、`param0=4`（`block_type=4` **生命格**）、`rnd_ratio=6`
     - `id=297`：`idtemplate=101`（`dice1` 骰子子池）、`param0=8`（`block_type=8` **骰子格**）、`rnd_ratio=6`
     - `id=298`：`idtemplate=601`（`box25-50` 宝箱子池）、`param0=0`（未配）、`rnd_ratio=3`
     - `id=299`：`idtemplate=701`（`elite25` 精英子池）、`param0=0`、`rnd_ratio=6`
     - `id=300`：`idtemplate=401`（`god` 神仙子池）、`param0=0`、`rnd_ratio=6`
   - 1 条 `type = 5`（开启隐藏关卡）：
     - `id=301`：`idtemplate=16`（`trial_maze_info` 迷宫 ID）、`rnd_ratio=2`（`lottery30` 里对应 `idtemplate=17`，依此类推，与迷宫等级段一一对应）

   **对照大转盘 9 个图标，11 条候选严丝合缝凑齐 9 个格子（其中“宝物”图标下挂 3 种货币/材料奖励）：**
   1. **宝物（图标 `TREASURE=1`）**：3 条 `type=2` 直接奖励（金币/元宝、钱币、银镐）；
   2. **传送（图标 `TELEPORT=2`）**：1 条 `type=9`（`MazeTeleportState` 传送）；
   3. **生命（图标 `LIFE=3`）**：`type=8` → 子池 `idtemplate=2`（`life` 池，产出 `item.type=7` 生命增减），`param0=4`（生命格提示）；
   4. **怪物（图标 `MONSTER=4`）**：`type=8` → 子池 `idtemplate=1`（`monster` 池），`param0=3`（小怪格提示 + 攻击演示 `MazeAttckDemoState`）；
   5. **钥匙（图标 `KEY=5`）**：`type=5`（`idtemplate=16` 对应隐藏迷宫 ID，`21380` 开启隐藏关卡提示 + `iconkey`）；
   6. **骰子（图标 `DICE=6`）**：`type=8` → 子池 `idtemplate=101`（`dice1` 池，其下 item 为 `type=6`），服务端填 `param1` 数量后客户端显示 `21381`“获得遥控骰子{0}个”；
   7. **神仙（图标 `GOD=7`）**：`type=8` → 子池 `idtemplate=401`（`god` 神仙池，`item.type=4`）；
   8. **宝箱（图标 `BOX=8`）**：`type=8` → 子池 `idtemplate=601`（`box` 宝箱池，`item.type=2` 宝物奖励）；
   9. **精英（图标 `ELITE=9`）**：`type=8` → 子池 `idtemplate=701`（`elite` 精英池，`item.type=3` 敌人定义：`idtemplate` 为敌人模板 ID、`param0` 为敌人参数，客户端走战斗触发链）。

   > **这直接解释了 `applyChanceItem` 为什么绝不能对 `type=8` 用 `for` 循环全发：**
   > `type=8` 在 `lottery` 池里是**大转盘 9 个格子中某一个图标对应的“子池抽取分支”**。一次抽奖只能转停到 1 个图标，服务端只抽中 **1 条顶层候选**（按 `rnd_ratio` 权重加权抽 1 条，而不是全抽），若抽中 `type=8` 分支，则**只进入这一条 `type=8` 的 `idtemplate` 所指的那个子池去结算 1 次**（子池如 `dice1`/`box`/`elite` 内部再按其配置取奖励或敌人），把结果组装进 `bonus[0].block_resource` 下发，并用 `item[0]` 携带大转盘图标类型 `idtemp` 与后续 `block_type` 参数 `param0` 让客户端播 `MazeLotteryState`。当前实现对命中的 `type=8` 循环把子池所有条目/所有分支全部发出的做法，等于转盘转一次给玩家发半张转盘上的所有奖励。

3. **附：迷宫格子 `block_type` 官方中文名称与两层结构（供修复 P1-3 池子映射时对照）**
   - `maze_block_assets.json`（对应 `Global.getTemplate("maze_block_asset", block_type)`）11 种格子地形：
     `1 入口格`、`2 出口格`、`3 小怪格`、`4 生命格`、`5 钱堆格`、`6 银镐格`、`7 元宝格`、`8 骰子格`、`9 机会格`、`10 兑换格`、`11 玄铁格`。
   - `maze_template_block_settings.json`（`idsetting` + 解码后 `block_type` + 权重 `rnd_ratio` + `idresource`）：配置各种地形格权重与地形自带基础资源池（如 `block_type=6` 银镐格配 `idresource=1` 等基础池）。
   - `maze_object_settings.json`（`idsetting` + `idresource` + `ratio_1/ratio_2/ratio_3`）：配置刷在地图格子上的**对象**池（`object_type`：宝箱 `601~607`、精英敌人 `701~715` 或 `801~815`、神仙 `401`/`402`）。普通迷宫 `idsetting 1~15` 配的是 `401`（`god`），隐藏迷宫 `idsetting 101~103` 配的是 `402`（`hidden_god`），资源副本 `idsetting 201~215` 配 `607`/`801` 等。
   - 注：宝箱池 `601`（`box25-50`）内 3 条 item 均为 `type=2`（`idtemplate` 分别为 `7` 金币/元宝、`4` 钱币、`37` 银镐，`rnd_ratio` 均为 `1`）——具体是单抽还是全取可由原版宝箱奖励文案 `21454`（“有机会获得金币、银镐、钱币多资源的奖励”，`MazeBoxBehaviour.cs:51`，`rnd_ratio` 权重参数）及 `rnd_ratio` 语义决定，本报告不在此过度延伸，修复方可单独核对宝箱池多抽逻辑。

### 3.5 当前 `js-next` 动作 5/6 实现问题与最小修复规格

当前代码（`trial-maze.ts:1868-1917` + 格子落地 `:1079`）：
- 踩到机会格时不立即抽，而是挂 `run.pending = { kind: 'chance', cellId, poolId: cell.resourceId }`，让玩家点前端“机会”按钮 `maze-chance-btn` 发 `CHANCE_LOTTERY(6)`；
- 服务端 `case MONEY_LOTTERY` 与 `case CHANCE_LOTTERY` 共用同一分支，只校验 `pending.kind === 'chance'`，两者没有任何差异；
- 从 `pending.poolId` 过滤 `chanceItemCanApply` 后按 `item.weight` 抽 1 条顶层 `picked`，交给 `applyChanceItem` 处理（`applyChanceItem` 内部对 `type=8` 的子池循环全发）；
- 若 `picked` 为空且存在生命类奖励（满血不可抽），直接把当前格子 `cell.type = 1` 改成普通格、`run.pending = null`，发消息“生命已满，本次机会未产生奖励”。

最小修复规格：
1. **拆开动作 5 与动作 6 的两条独立语义**，不得共用 `case` 块：
   - **动作 5（`MoneyLottery`）**：对应 4 位数钱币抽奖机（`MazeMammonUI` / `money_god_bonus`）。核心实现为**在财神（`godId = 2`）附体期间，每次移动结算前自动生成一次钱币机奖励**（产出金额数字填入结果供前端 4 位滚轮展示，奖励写入 `money_god_bonus` 等价字段如 `moneyGodBonus`，**不扣玩家铜钱/元宝**）；不要把动作 5 当成消耗铜钱的付费抽奖，也不要拿它替代 9 格机会大转盘。若协议保留对 `action=5` 的直接请求支持，也应只在财神附身或存在对应钱币机事件时结算并返回 `moneyGodBonus` 奖励包，而不是走 `pending.kind === 'chance'`。
   - **动作 6（`ChanceLottery`）**：对应 `MazeChanceUI` 机会大转盘，结果结构必须包含 `targetType`（大转盘 9 图标类型 `1~9`，供前端播轮盘定位）和具体结算结果（宝物/生命变化/传送目标/遥控骰数量/开启的隐藏关卡 ID/触发怪物或精英或宝箱或神仙子池的结果）。抽取时**按 `rnd_ratio` 权重在对应等级段 `lottery` 池（`maze_resources` 解码后 `type=6`，如 `lottery25` 对应 25 级段）中只抽 1 个分支**；`type=8` 分支只进入其 `idtemplate` 指向的 1 个子池结算 1 次，`type=9` 走传送，`type=5` 走隐藏关卡解锁（`trial_maze_info` ID + `21380` 提示），`type=2` 走宝物奖励。
2. **触发方式与交互对齐**：原版大转盘是踩中机会事件后由服务端在移动/动作响应的 `bonus`（`type=6`）里直接返回结果，客户端自动播 `MazeLotteryState`，**不需要先把格子转成 `pending` 再让玩家点第二次按钮请求抽奖**。如果保留两阶段交互（先出弹窗再点抽取），按钮点击后返回的也必须是完整的 `targetType` + 单次分支结果，而不是只回一段文字奖励描述、无大转盘类型。满血不应成为“跳过抽奖并把格子抹成普通格”的理由（原版生命池本身含正/负变化或按服务端结果执行，`handle_special_reward case 7` 只在 `param1 != 0` 时显示，未规定满血吞掉整个大转盘）。

---

## 四、迷宫原版神仙增益、持续回合、请神/送神价格与范围（完整协议与配置铁证）

### 4.1 五种神仙枚举与官方效果文案 `[observed]`

- **协议枚举定义**：`source/pbdata/game/net/data/StoC/db_character_trial_maze_status.cs:26-43`
  ```csharp
  public enum GOD : int { NONE = 1, MONEY = 2, LUCKY = 3, BATTLE = 4, POOR = 5, UNLUCKY = 6 }
  ```
  注意：**`NONE = 1`（无神仙），不是 0**！原版协议里 `god` 字段为 `1` 表示无神仙（`MazeUI.cs:1300` `if (maze_info.player_status.param.god > 1)` 才显示“送神”，否则显示“请神”）。`js-next` 内部用 `run.godId = 0` 表示无神仙属于内部表示，但与协议/枚举对齐时必须清楚原版 `NONE=1`，且 `godId = 4` 是**战神**，不是当前代码 `:1956` 写的“隐世神仙”（当前代码 `const godName = godId === 4 ? '隐世神仙' : '财神';` 把神仙名称都张冠李戴了）。
- **地图模型资源与 tooltip 对应**：`MazeUI.getGodPathById`（`MazeUI.cs:2433-2455`）+ `MazeGodBehaviour.cs:9-29`：
  - `id = 2`：资源 `shen_cai`（**财神**），tooltip `load_str(21456, 5)`
  - `id = 3`：资源 `shen_fu`（**福神**），tooltip `load_str(21457, 5)`
  - `id = 4`：资源 `shen_zhan`（**战神**），tooltip `load_str(21458)`（注意不传 `5` 参数，因为它的文案没有 `{0}`）
  - `id = 5`：资源 `shen_qiong`（**穷神**），tooltip `load_str(21459, 5)`
  - `id = 6`：资源 `shen_shuai`（**衰神**），tooltip `load_str(21460, 5)`

| `god` ID | 名称（资源名） | 官方 tooltip 文案（`texts.json`，`{0}` 代入 `god_turn_num = 5`） | 客户端协议/表现层直接证据 |
|---|---|---|---|
| `2` | **财神**（`shen_cai`） | `21456`：“每次移动前都会经历一轮‘4位数钱币抽奖机’的抽奖（持续{0}回合）” → **持续 5 回合** | `SCTrialMazePlayerAction.money_god_bonus` 下发摇奖结果，`MazeMoneyGodRewardState` 播 4 位滚轮后发 `money_god_bonus` 奖励（见 3.2）。**不是“全局收益翻倍”！** |
| `3` | **福神**（`shen_fu`） | `21457`：“每回合拿到的奖励增加20%（持续{0}回合）” → **持续 5 回合，奖励 +20%（不是翻倍 100%）** | 服务端结果中 `MazeResource.activeGod`（`MazeResource.cs` `ProtoMember 3`）字段标记本次生效神仙；客户端 `GetBonusState` 构造（`MazeUI.cs:133`）读取 `active_god = pkt.activeGod` 传给 `handle_common_bonus(bonus, active_god)`（`:156`），`handle_common_bonus` 在 `case 3u`（`:2016-2017`）显示 `21376`：**“获得{0}x{1}（福神加成20%）”**。奖励数量 `bonu.param[1]` 由服务端算好下发（`MazeUI.cs:2027` 直接 `addParam`），客户端只显示文案不改数值。 |
| `4` | **战神**（`shen_zhan`） | `21458`：“触碰精英怪及遭遇战不损生命值（不包括boss）” | 战斗扣血由服务端结算后通过 `player_status.param.hp`（`MazePlayerStatus` 玩家生命字段）与结果下发，服务端需对**非 Boss 的精英/遭遇战**在 `god == 4` 时不扣迷宫生命 `hp`；Boss 不免疫。 |
| `5` | **穷神**（`shen_qiong`） | `21459`：“每回合拿到的奖励减少20%（持续{0}回合）” → **持续 5 回合，奖励 -20%** | 同福神：`MazeResource.activeGod == 5` 时客户端 `case 5u`（`MazeUI.cs:2019-2020`）显示 `21377`：**“获得{0}x{1}（穷神减少20%）”**，数值由服务端乘算后下发 `param1`。 |
| `6` | **衰神**（`shen_shuai`） | `21460`：“每回合掷骰只会掷出1-3的，不会掷出4-6的情况（持续{0}回合）” → **持续 5 回合，普通骰点数锁在 1~3** | `MazeUI.cs:1469` 把 `god == 6` 作为 `unlucky_state` 传给 `MazeDiceUI.MyLoading`；`MazeDiceUI.cs:41-43` 中 `if (unlucky_state && mPoint > 2) mPoint = 2;`（强制点数上限为 3 对应的索引），`:76-78` 给索引 `i > 2`（即 4、5、6 点）绘制衰神专属贴图 `ui_shuzi_shuai` 禁选；服务端普通掷骰（含动作 11 随机骰）亦须将点数限制在 `1..3`。 |

### 4.2 持续回合、衰减与结束通知的协议字段 `[observed]`

- **配置来源**：`trial_maze_settings.json` 每条迷宫设置都有 **`god_turn_num: 5`**（`db_trial_maze_setting` 中 `god_turn_num` 字段，当前 `js-next` 代码已读出 `maze.godTurnNum`，值是对的，问题在效果和结束字段没接全）。
- **状态字段**（`db_character_trial_maze_status.cs`）：
  - `god`（`ProtoMember 9`，`GOD` 枚举）—— 当前附身神仙（无神仙为 `NONE = 1`）
  - `god_turn_left`（`ProtoMember 15`，`TwosComplement`）—— 剩余持续回合数
  - `god_turn_max`（`ProtoMember 16`，`TwosComplement`）—— 持续总回合数（配置 `god_turn_num = 5`）
  - `god_shown`（`ProtoMember 14`）—— 地图上当前显示/存在的神仙对象标记（配合地图对象 `god`）
- **服务端推进与结束通知**：
  - 服务端每次有效行动/回合推进时维护 `god_turn_left`（初始 `god_turn_max = 5`），递减到 0 时把 `god` 复位为 `NONE(1)`，并在 `SCTrialMazePlayerAction` 中置 **`god_finish = true`**；
  - 客户端 `handle_package()` 末尾（`MazeUI.cs:2296` 附近）压入 `UpdateGodState(action_result_pkt.god_finish)`，`UpdateGodState.enter`（`MazeUI.cs:219-235`）调用 `ui.updateGodTurnLeft()` 刷新回合显示，并在 `clean_up == true` 时调用 `ui.removeGodUIEffect()` 移除神仙常驻特效。

### 4.3 请神（动作 7）与送神（动作 8）的价格、范围及当前代码价格表错位的铁证

**原版客户端调用链 `[observed]`（`MazeUI.cs:1298-1320`）**：
- 当前无神仙（`god <= 1`）显示**请神**按钮：
  点击后查 `Global.getBuyTemplate(_buy_template.TYPE.SUM_GOD, 1)` → `setConsume(buyTemplate.gold, 78, SummonGod)`（弹元宝确认框，消费说明字符串 ID `78`）→ 确认回调发 **`action = 7`（`SummonGod`）**，请求只带 `idtrial` 和 `action=7`，**不带目标神仙 ID**！
- 当前有神仙（`god > 1`）显示**送神**按钮：
  点击后查 `Global.getBuyTemplate(_buy_template.TYPE.BAN_GOD, 1)` → `setConsume(buyTemplate.gold, 83, BanishGod)` → 确认回调发 **`action = 8`（`BanishGod`）**。

**`buy_templates` 价格表精确真值（必须先对 `buy_templates.json` 做 ZigZag 解码！）**

先核对三份源码，把编码规则锁死：
1. `source/dbdata/game/net/data/StoC/db_buy_template.cs`：`type, count_min, count_max, gold` **四个字段全部是 `DataFormat.ZigZag`**（只有 `id` 是 `TwosComplement`）！
2. `source/dbdata/Database/_buy_template.cs:25-45`：`TYPE` 枚举定义：
   `STAMINA=1, ENERGY=2, CAMPAIGN=3, GUILD_CREATE=4, ARENA=5, SPIRIT=6, STONE=7, TOKEN=8, NATIONWAR_BROADCAST=9, FN_LOTTERY_DRAW=10, ANNI_LOTTERY_DRAW=11, POINTRACE=12, SUM_GOD=13, BAN_GOD=14, MAZE_STAMINA=15, MAZE_DICE=16`。
3. `source/Assembly-CSharp-firstpass/Global.cs:361-377` `getBuyTemplate(uint type, uint count)` 源码：
   遍历模板，条件为 `buy_template.type == (byte)type && count >= buy_template.count_min && count <= buy_template.count_max`（`buy_template` 对象在 `db_loader` protobuf 反序列化时已完成 ZigZag 解码，所以 `type` 和 `count_min/max` 与上面枚举和解码值一致）。

按 `_zz` 解码后的 `buy_templates.json` 真实行（`id` 为 JSON 原 `id` 字段）：

| 用途 | `TYPE` 枚举真值 | `buy_templates` 真实行 `id`（解码后 `type`） | 匹配条件 `count` | 真实元宝价格 `zz(gold)` | 客户端传参 `count` 来源（`MazeUI.cs` 行号） | `js-next` 当前实现与价格错误 |
|---|---|---|---|---|---|---|
| **请神** `SUM_GOD` | `13` | **`id = 57`**（原 JSON `type:26` → `_zz=13`） | `1 ~ 99999`（固定价） | **20 元宝** | `getBuyTemplate(SUM_GOD, 1)`（`:1315`） | **扣 50 元宝**（`TRIAL_MAZE_SUMMON_GOD_GOLD = 50`，`:67`）——注释写 `ref: buy_templates.json id=16 (type=SUM_GOD=12, gold=50)`，**错拿了未解码的 `id=16`**！实际 `id=16` 解码后 `type = zz(12) = 6`（`SPIRIT` 灵宠，根本不是请神）、`gold = zz(50) = 25` 元宝。50 是把 ZigZag 原值直接当真值抄下来的错误结果。 |
| **送神** `BAN_GOD` | `14` | **`id = 58`**（原 JSON `type:28` → `_zz=14`） | `1 ~ 99999`（固定价） | **20 元宝** | `getBuyTemplate(BAN_GOD, 1)`（`:1305`） | **0 元宝免费**（`trial-maze.ts:1961-1970` `BANISH_GOD` 直接清空 `godId=0`，完全没调 `chargeGold`！）——玩家可以免费送神（比如免费驱走穷神/衰神/衰神负面效果）！ |
| **买迷宫体力** `MAZE_STAMINA` | `15` | `id = 52, 53, 54, 55` | 第 `1–5` 次 / 第 `6–10` 次 / 第 `11–15` 次 / 第 `15–20` 次（区间第 15 重叠但价格同为 10） | **5 / 5 / 10 / 10 元宝**（阶梯价） | `getBuyTemplate(MAZE_STAMINA, stamina_buy_times + 1)`（`:1398, 1444, 1662, 1769`）按**今日第几次购买** `已购次数+1` 查档 | 固定 `cfg.buyGold = 20` 元宝（测试 `:312` 也锚定了 `buyGold: 20`）；且 `buyLimit` 测试锚定为 `5` 次，而 `buy_templates` 阶梯覆盖到 20 次，每日上限 `stamina_buy_time_limit` 在 `db_character_trial_maze_global_status` 由服务端下发（`21453` “一天最多只能购买{0}次体力”），需核对原版每日上限值。 |
| **买/用遥控骰** `MAZE_DICE` | `16` | **`id = 56`**（原 JSON `type:32` → `_zz=16`） | `1 ~ 999999`（固定价） | **10 元宝** | `getBuyTemplate(MAZE_DICE, 1)`（`:1258`） | **扣 30 元宝**（`TRIAL_MAZE_REMOTE_DICE_GOLD = 30`，`:65`）且只加库存不移动，是原版价格的 3 倍。 |

**请神的神仙种类、范围与结果下发 `[observed]`：**
- 可请到的神范围：`21452` 文案原文 **“附近十格内没有可请到的神（财神、福神、战神）”**，对应服务端响应 `Result.NO_GOD = 8`（`MazeUI.cs:1789-1791` 收到 `NO_GOD` 弹 `21452`）：
  1. **请神只能从财神(2)、福神(3)、战神(4) 三种善神中请**，穷神(5) 和衰神(6) 是负面神，**不能通过请神主动请来**（要摆脱负面神只能花 20 元宝“送神”）；
  2. **必须附近十格内存在可请的神**（结合 `db_character_trial_maze_status.god_shown` 与地图上对象 `type=4` 神仙对象 `addSpecialObjectToBlock` / `maze_object_settings` 刷出的神），十格内没有善神则返回 `NO_GOD(8)` 不扣元宝（原版确认框只是预校验，服务端仍需校验距离，不通过时应退款/不扣费——服务端在事务内先校验条件再 `chargeGold` 即可保证）。
- **请神成功时下发的结果条目**（协议铁证 `handle_special_reward case 4u`，`MazeUI.cs:1886-1896`）：
  - 服务端在 `bonus` 或对应奖励包中下发 `item.type = 4`，`item.idtemp` = 请到的神仙 ID（`2/3/4`），`item.param0` = 目标格子 `idblock`，`item.param1 = 0` → 客户端走 `param1 == 0` 分支执行 **`createGodFlyEffect(idtemp, param, summon: true)`（神飞入附体）+ `createGodUIEffect(idtemp)`（附体特效）+ `finishe_block_obj(param)`（消耗地图上该格的神仙对象）**；
  - 同时 `player_status.param.god` 更新为该神仙 ID、`god_turn_max = 5`、`god_turn_left = 5`。
  - 注意池 `401`（`god`）在 `maze_resource_items.json` 里**只有 1 条 item**：`{ id: 28, idresource: 401, type: 4(解码后), param0: 缺省0, rnd_ratio: 1 }`；池 `402`（`hidden_god`）也只有 1 条：`{ id: 29, idresource: 402, type: 4(解码后), param0: 4(解码后 zz(8)=4), rnd_ratio: 1 }`。
  当前 `js-next`（`trial-maze.ts:1949-1958`）从池 401 里找 `item.type === 4` 取 `param0` 当 `godId`（`param0` 为 0 → fallback 到 3，且把 `godId === 4` 叫成“隐世神仙”、其它一律叫“财神”，还错误地引用了 `worshipInfos` 祭拜文案当神仙附身说明）——完全偏离了 `type=4` 条目“`idtemp` 才是神仙 ID、`param0` 是格子位置”的真实语义！`item.idtemp` 才是放神仙 ID 的地方，`param0` 是格子索引！

### 4.4 神仙相关最小修复清单（直接可执行）

1. 统一神仙常量映射（建议与服务端内部 ID 对齐原版 `GOD` 枚举，若保留 `run.godId = 0` 表无神仙的内部存储，则对外协议转换时 `0 ↔ NONE(1)` 要显式注释，避免与原版 `1` 混淆；最省事是直接改存原版枚举 `1~6` 并迁移）：
   - `2` 财神：每次有效移动前生成一次 4 位数钱币摇奖奖励，写入响应 `moneyGodBonus`（含 4 位滚轮显示数与宝物奖励列表），**不翻倍全局奖励**。
   - `3` 福神：本次奖励结算的宝物数量 **× 1.2**（+20%，向下/四舍五入规则需统一并写测试锚定），不是 ×2；服务端在奖励项上标记 `activeGod = 3`。
   - `4` 战神：遇到非 Boss 的精英/遭遇战/普通怪战斗时不扣迷宫 `hp`（Boss 照常扣），**不是奖励效果**。
   - `5` 穷神：本次奖励结算的宝物数量 **× 0.8**（-20%，至少不为负或按取整规则下限 0），标记 `activeGod = 5`。
   - `6` 衰神：所有随机普通骰（动作 1、动作 11）点数限制在 `1..3`；前端遥控骰选点面板在 `godId=6` 时禁用 4~6 点（`MazeDiceUI` 已证）。
   - 每次移动结算后按规则扣减 `godTurns`（`god_turn_left`），归零清空附身并置 `godFinish = true` 通知前端移除神特效（不是只在 `FIGHT` 或某几个动作里零散去扣）。
2. 价格与扣费修正（全部走 `buy_templates` 解码后的真值表，禁止硬编码裸抄 JSON 数字）：
   - `SUMMON_GOD (7)`：**20 元宝**；条件校验（当前无神仙或按原版是否允许覆盖——原版按钮只在 `god <= 1` 时显示请神，故已有神仙时需先送神或禁止直接请神；地图附近十格内有财神/福神/战神候选）在扣费前完成；只从 `2/3/4` 中请，名称映射 `{2:'财神', 3:'福神', 4:'战神', 5:'穷神', 6:'衰神'}`，移除 `worshipInfos` 祭拜文案乱入。
   - `BANISH_GOD (8)`：要求当前有神仙，**扣 20 元宝**（`buy_templates id=58`），再清除神仙状态与剩余回合，标记 `godFinish`；元宝不足返回 `NO_GOLD` 不送神。
   - `BUY_STAMINA (9)` 及组合购买 11/12 中的体力费：改走 `MAZE_STAMINA` 阶梯价（第 1–5 次 5 元宝、6–10 次 5 元宝、11–15 次 10 元宝、15–20 次 10 元宝，按 `stamina_buy_times + 1` 匹配），并把测试里写死的 `buyGold: 20` 改成按档位验证（或验证首购 5 元宝、第 11 次 10 元宝，附 `// ref: buy_templates.json id=52..55 解码后 type=15`）。
   - `BUY_REMOTE_DICE (10)`：价格改为 `MAZE_DICE` 的 **10 元宝**（`buy_templates id=56`），并按 2.4 节实现“直接购买本次指定点数使用”（`21397` “直接使用”）。

---

## 五、证据索引速查与诚实更正汇总

### 5.1 对前两轮报告/注释中错误假设的更正（避免修复方继续被误导）
1. **更正二轮复审报告 P1-5 中对动作 5 的“铜钱花费”暗示**：原版动作 5 `MoneyLottery` 对应的是 `money_god_bonus` + `MazeMammonUI` 4 位数字滚轮的“钱币抽奖机”（给钱，不是花铜钱抽），主要机制是财神 `GOD.MONEY=2` 附体时每次移动前自动触发（文案 `21456`）。
2. **更正二轮复审报告中“宝箱/神仙池仅靠 `type` 数值即可”的简化表述**：`maze_resources` 的池 `type` 与 `maze_resource_items` 的条目 `item.type` 是**两层不同枚举**（均 `ZigZag` 需先解码）。池 `type` 中 `6` 才是大转盘 `lottery` 池；条目 `item.type` 则按客户端 `GetBonusState`（`item.type==2` 宝物）与 `handle_special_reward`（4 神、5 隐藏关钥匙、6 遥控骰、7 生命、9 传送、10 刷对象）分流；条目 `type=8` 是大转盘配置里的子池分支引用，不能循环全发。
3. **更正二轮复审报告里迷宫行号引用偏移**：`b1c8d6c` 下动作 5/6 共用 case 实际位于 `trial-maze.ts:1868-1917`、请神 `1918-1960`、送神 `1961-1971`、购买体力/遥控骰 `1972-2056`；八卦 `use_potion` 位于 `wp11-pve.ts:1751-1775`。（本报告已按 `b1c8d6c` 实读行号标注。）
4. **指出当前代码注释的 ZigZag 误读**：`trial-maze.ts:66` 注释 `// ref: buy_templates.json id=16 (type=SUM_GOD=12, gold=50)` 直接照抄了 JSON 里未做 ZigZag 解码的 `type:12` 和 `gold:50`，由此产生请神 50 元宝、买遥控骰 30 元宝的连锁错误。所有引用 `buy_templates`、`maze_resources`、`maze_resource_items`、`trial_maze_settings`、`skytower_settings` 等含 `ZigZag` 字段的原表 JSON 时，必须先查 `dbdata` 注解并解码后再写断言。

### 5.2 核心证据文件清单（修复方可直接打开复核）
- `js-origin/source/pbdata/game/net/data/CtoS/CSTrialMazePlayerAction_0x2B1.cs`（动作 1~13 枚举、`buy_times`、`dice_num`）
- `js-origin/source/pbdata/game/net/data/StoC/SCTrialMazePlayerAction_0x2B1.cs`（`dice`、`bonus`、`money_god_bonus`、`step_idblock`、`gold_consume`、`god_finish`、`player_status`、`maze_state`）
- `js-origin/source/pbdata/game/net/data/StoC/db_character_trial_maze_status.cs`（`GOD` 枚举 1~6、`god`、`god_shown`、`god_turn_left`、`god_turn_max`）
- `js-origin/source/pbdata/game/net/data/StoC/MazeResource.cs`（`item`、`type`、`activeGod`）
- `js-origin/source/pbdata/game/net/data/StoC/MazeResourceItem.cs`（`type`、`idtemp`、`param0`、`param1`）
- `js-origin/source/pbdata/game/net/data/StoC/db_maze_resource*.cs`、`db_buy_template.cs`、`db_skytower_setting.cs`、`db_skytower_basic_drop.cs`（`DataFormat.ZigZag` vs `TwosComplement` 注解铁证）
- `js-origin/source/pbdata/game/net/data/CtoS/CSSkyTowerUsePotion_0x285.cs` 与 `StoC/SCSkyTowerUsePotion_0x285.cs`、`SkyTowerFightResult.cs`、`db_character_skytower.cs`
- `js-origin/source/Assembly-CSharp/MazeUI.cs`（`:1239-1320` 选骰与请送神、`:1433-1578` 底部按钮与购买回调、`:1637-1736` 各 `cs_` 发包函数、`:1765-1792` `NO_STAMINA`/`NO_GOD` 分支、`:1880-1938` `handle_special_reward`、`:2007-2032` `handle_common_bonus`、`:2197-2307` `handle_package` 状态链、`:2433-2455` `getGodPathById`、`:324-367` 大转盘与钱币机状态类）
- `js-origin/source/Assembly-CSharp/MazeChanceUI.cs`（9 图标枚举 `ChanceInfo.TYPE` 与转盘停格逻辑）
- `js-origin/source/Assembly-CSharp/MazeMammonUI.cs`（4 位十进制滚轮金额机）
- `js-origin/source/Assembly-CSharp/MazeDiceUI.cs`（衰神 `unlucky_state` 禁 4~6 点、无库存购买模式 `m_buy_dice`）
- `js-origin/source/Assembly-CSharp/MazeGodBehaviour.cs`（5 神资源名与 tooltip 文案 ID）
- `js-origin/source/Assembly-CSharp/SkyTowerFormationUI.cs`（`:1274-1315` 红绿瓶显示与点击、`:1334-1356` `AllRecall` 发 `REVIVE` 与 `cs_skytower_use_potion`、`:1397-1448` 绿瓶单体 `soloRecall` 发 `RECOVER`、`:1474-1484` tooltip `21042/21043`、`:1915-1935` 掉落 `hp_recover_drop` 与 `21065`）
- `js-origin/source/Assembly-CSharp-firstpass/Database/SkyTower.cs`（`:46-137` 全量/战斗/药水回包处理、`:217-223` `reset()` 不清药瓶次数）
- `js-origin/extracted/tables/device/` 下：`texts.json`、`actions.json`（id 163~171 迷宫动作官方中文名与 id 145~147 乾天塔动作名）、`buy_templates.json`、`skytower_settings.json`、`skytower_basic_drops.json`、`trial_maze_settings.json`、`maze_resources.json`、`maze_resource_items.json`、`maze_template_block_settings.json`、`maze_object_settings.json`、`maze_block_assets.json`、`treasure_types.json`。
