# 《将神》原版美术资源统一复用升级方案

| 字段 | 内容 |
| --- | --- |
| 文档版本 | v2.1.0（离线 16 批次 / 1,494 项已全部完工，并于 R4-Art 全量压缩内置入包） |
| 创建日期 | 2026-12-24（最后更新：2026-12-27） |
| 文档位置 | `E:\google\workspace\js\js-next\docs\art\UNIFIED_ART_UPGRADE_PLAN.md` |
| 适用范围 | 原版解包全量美术资源（武将 3D 模型与动作、2D 头像立绘、灵兽与技能动画、战斗技能特效与粒子、UI 图标与界面风格）统一美化升级 |
| 执行原则 | 先跑通第一批小样闭环并在本地网页验收台看前后对比，确认满意或按反馈修订本文档后，再全量批量推进 |

---

## 1. 已拍板的 8 项核心决策（后续调整以此为准）

| 序号 | 决策项 | 已确认口径 |
| :---: | --- | --- |
| 1 | 实施节奏 | 先做小样验证闭环（1 位代表武将 + 1 只代表灵兽 + 1 组技能特效与粒子 + 1 组核心 UI），跑出原版 vs 升级版对比，满意后再全量批量推开 |
| 2 | 唯一画风锚点 | 清透国风二次元与三渲二（参考原神璃月 / 崩铁仙舟：昼光暖金青玉色调、厚涂质感立绘、战场三渲二、现代轻雾无框 UI），与 `art/art-bible.md` 保持一致 |
| 3 | 3D 武将复用方式 | 极致原模翻新：直接复用原版已烘焙带完整骨骼与全套招式动画的 GLB；Blender 自动平滑与规范化（100% 锁死原版骨骼、权重、动画曲线与 UV），ComfyUI 高清重绘 UV 贴图，Three.js 统一三渲二着色 |
| 4 | 原版无独立 3D 模型武将兜底 | 共享最贴近职业、性别、兵器的原版带动作骨架，由 ComfyUI 按该武将立绘单独重绘专属服装与配色 UV 贴图，全员动作丝滑、画风统一 |
| 5 | 2D 立绘头像与 UI 路线 | 2D 头像立绘以“原版 3D 棚拍图 + 原版头像”双锚定送 ComfyUI 重绘；主城、技能、物品图标以原版图为底批量重绘成现代清透鎏金玉石徽章；UI 界面外壳不再复用老式厚边框，承接 P8/P9 现代轻雾无框布局 |
| 6 | 灵兽与技能特效深度 | 全自动三层翻新：保留原版骨骼和动画轨道 + ComfyUI 批量将旧贴图和粒子高清重绘并统一色温 + Three.js 统一叠加 HDR 辉光、流光、轮廓光与柔边溶解着色器 |
| 7 | 零美术基础操作与验收方式 | 完全免碰 ComfyUI 和 Blender 图形界面。后台一键批处理自动调度显卡产出，结果汇总到本地网页对照验收台（左右对比原版与升级版，支持 3D 旋转与点播技能动画，点通过或重抽自动记录反馈） |
| 8 | 画质与体积优先级 | 电脑端高清画质优先：高分辨率贴图与立绘直接入包拉满清晰度，暂不受安卓 APK 体积严苛限制 |

---

## 2. 本机硬件、软件与原版底座清单

### 2.1 本机计算与软件环境（已实测就绪）
- GPU：NVIDIA GeForce RTX 3080 Ti（12 GB 显存），严格单进程排队跑 ComfyUI 防止 OOM
- Blender：Blender 5.3.1（`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`），全程 `--background` 无头脚本批处理
- ComfyUI：本机常驻 HTTP API `http://127.0.0.1:8188`（共享目录 `F:\Comfy-Desktop\ComfyUI-Shared`）
  - 已装模型：`krea2_turbo_fp8_scaled.safetensors`（12.24 GB）+ `qwen3vl_4b_fp8_scaled.safetensors`（4.88 GB）+ `qwen_image_vae.safetensors`（0.24 GB）
  - 核心工作流节点：`TextEncodeQwenImageEditPlus`（8 步快速图生图编辑，极适合原版参考重绘与 UV 贴图风格化）
- 审阅与运行环境：Python 3.13（Pillow / NumPy）+ 本地离线 Three.js 模块（复用 `js-next` 依赖，不依赖外网 CDN）

### 2.2 原版已解包资产底座（严禁直接改动原始目录）
- 原版 2D 头像与图鉴：`raw_assets/original_art/`（352 张头像、12 张图鉴半身像、3 张加载图）
- 原版全量解包贴图与元数据：`raw_assets/original_motion_fx/`（2,884 个 `.unity3d`、16,359 张 PNG 贴图、4,820 条动画元数据）
- 原版全量烘焙 3D 与动作库：`raw_assets/original_motion_fx_baked/`
  - 总计 3,533 个 GLB，其中 `battle` 含 219 个带骨骼动作角色/灵兽模型（190 个带贴图）、1,573 个带动画技能特效模型，`spirit` 含 10 条带骨骼动画龙魂及聚宝盆/仙桃盆，`capital0` 含 360 个带动画主城建筑奇观模型

---

## 3. 五大类原版资产统一自动升级管线

所有批处理脚本统一存放在 `tools_art/unified_upgrade/`，第一批小样及后续批次的产出统一写入 `art/unified_upgrade_runs/<batch_id>/`（验收通过后再按需一键同步到 `js-next/apps/client/public/`）。

### 3.1 武将 3D 模型与战斗动画（极致原模翻新）
1. **输入**：原版烘焙带骨骼 GLB（如 `battle/zhaoyun01/zhaoyun01.glb`）。
2. **Blender 无头预处理（`blender_upgrade_glb.py`）**：
   - 导入原版 GLB，清除冗余默认相机与空灯光节点，保留 100% 原版 Armature、蒙皮权重、全部 AnimationClip 与原始 UV 映射。
   - 对皮肤/布料/甲胄网格执行平滑着色（Smooth Shading）与可选轻度保形平滑法线，消除 20 年前硬直多边形棱角，不破坏蒙皮顶点权重。
   - 自动提取并导出现有全部 UV 贴图 PNG，记录尺寸、透明通道与对应材质槽名。
   - 同时输出一张正面标准棚拍 PNG（供 2D 立绘双锚定使用）。
3. **ComfyUI UV 贴图锁结构高清重绘**：
   - 保护原图 Alpha 透明通道（如有），将旧 UV 贴图放大至目标高清基准（1024×1024），送入本机 ComfyUI Krea2 Turbo（`TextEncodeQwenImageEditPlus`）。
   - 提示词严格锁死：**保持完全相同的 UV 排布、区域边界、五官与甲片位置不变，绝不新增边框或文字，仅将低清老旧绘制纹理重绘为清透国风二次元厚涂手绘材质（干净赛璐璐色块、暖金高光、细腻布料与甲胄纹路）**。
   - 贴图后处理：恢复原始 Alpha 蒙版与透明边界，对关键 UV 孤岛区域做色彩一致性校验，确保绝不贴错位。
4. **Blender 自动回填导出 + Three.js 三渲二渲染**：
   - Blender 自动将高清翻新贴图替换回原材质槽，设置 sRGB 色彩空间、双面透明剪裁属性与标准平滑法线，导出翻新版 GLB。
   - 在本地网页对比验收台及游戏端统一应用三渲二材质增强（暖金边缘轮廓光 Rim、干净明暗色阶、柔和环境光），彻底摆脱老旧灰暗光照。

### 3.2 武将 2D 头像与高清全身立绘
1. **输入**：原版 3D 模型棚拍图（锁定身材、盔甲与兵器造型）+ 原版头像 PNG（锁定面容、发饰与辨识度）。
2. **ComfyUI 双锚定重绘**：
   - 将棚拍图与原版头像分别作为 `image1` 与 `image2` 传入 `TextEncodeQwenImageEditPlus`，统一生成清透国风二次元厚涂全身立绘（1024×1536，干净单色棚拍浅底便于一键抠净透明背景）。
   - 自动执行外边缘连通域柔边去背，输出透明底全身立绘 PNG/WebP，并自动检测面部区域裁切 512×512 高清方头像。

### 3.3 灵兽与灵兽技能动画
1. **输入**：原版带骨骼动画的灵兽/神兽 GLB（优先带完整战斗动作与贴图且经动画包围盒门禁检验正常的神兽模型，如白虎 `whitetiger (1).glb`、饕餮 `taotie.glb` 等）。
2. **原版骨骼动画自动质检拦截（v1.1 实测补丁）**：
   - 实测发现原版 `zhao_*long`（70 节长条龙脊柱）在历史 AssetStudioModCLI 导出 FBX 阶段，脊柱骨骼缩放/路径动画曲线已损坏（静止姿态龙身完整，但播放动画时会拉扯变形为细条）；而白虎、饕餮、九尾狐等四足/人形神兽的原版动画 100% 完好。
   - 批处理管线必须在导入后自动对比 `REST` 静止姿态与 `POSE` 动画姿态的包围盒长宽比突变：对动画完好的灵兽直接 100% 复用原版动画；对长条龙类损坏动画则自动丢弃损坏轨道、保留完整静态龙身网格，后续改用 Blender 程序化正弦波浪游动动画驱动，绝不让畸形动画进入游戏。
3. **升级流程**：
   - 与 3.1 共用 Blender 无头预处理脚本，保留完好骨骼与招式动作，强制修正原版缺省 `metallicFactor=1.0` 发黑问题与错误 `BLEND` 透明穿透问题。
   - ComfyUI 将原版旧兽皮/甲胄贴图翻新为清透琉璃青玉与鎏金发光质感；引擎侧自动叠加柔和灵气轮廓光。

### 3.4 战斗技能特效与粒子贴图（三层翻新）
1. **输入**：
   - 原版带动画特效 GLB（如 `5sehit_01.glb`、`shenguanyu_hit2`、`zhaoyun_qiang` 等，保留全部 3D 刀光、冲击波、法阵运动曲线与缩放淡出动画）；
   - 原版粒子/光效贴图（`ui_spirit_effect/`、`spirit/` 中的冲击波、光球、火焰、冰晶、星环等）。
2. **升级流程**：
   - **第一层（轨迹与结构）**：Blender 自动清理废相机灯光、规范尺度与朝向，100% 保留原版多图层动画节奏。
   - **第二层（贴图翻新）**：纯黑底加法贴图（Additive）与 Alpha 透明贴图分别按保黑底/保透明规则送本机 ComfyUI 高清重绘，将 20 年前锯齿模糊光斑升级为清透高对比仙侠能量纹路，并统一色调到清透青玉、鎏金与朱砂赤霞色系。
   - **第三层（现代光效材质）**：网页验收台与游戏端对翻新特效自动启用加法混合、HDR 发光增强、UV 流光与边缘柔化，实现从老页游贴片到现代二次元大招的质变。

### 3.5 UI 图标与现代界面皮肤
1. **输入**：原版 `ui_main/icon_*.png`（主城入口图标）、`skill*/skill*.png`（技能图标）及后续物品装备图标。
2. **升级流程**：
   - 原版小图（57–74px）先高质量放大铺干净底色，送 ComfyUI Krea2 统一重绘为 **512×512 清透国风鎏金玉石游戏图标**（去除底部模糊旧文字、保留原版主体器物辨识度、现代精致描金与晶透高光）。
   - 自动柔边去背输出透明底图标，并在验收台里直接嵌套进现代轻雾无框 HUD 预览条，直观验证实装观感。

---

## 4. 零美术基础操作与本地网页对比验收台

为彻底省心，所有复杂参数全部封装在后台脚本与配置文件中，你只需交互两处：

1. **一键运行命令**：
   - 小样全套跑批：`python tools_art/unified_upgrade/run_pilot_batch.py`
   - 仅重跑被你点过“重抽”的单项：`python tools_art/unified_upgrade/run_pilot_batch.py --rerun-rejected`
2. **本地网页对比验收台**：
   - 启动脚本：`python tools_art/unified_upgrade/gallery_server.py`（默认端口 `http://127.0.0.1:8765`）
   - 核心能力：
     - 按「武将 3D」「武将 2D 立绘与头像」「灵兽与技能动画」「战斗特效与粒子」「核心 UI 图标」五大分区清晰展示；
     - 3D 卡片内置离线 Three.js 双视口（左边原版模型，右边翻新模型），支持鼠标拖拽 360° 旋转、滚轮缩放、下拉切换原版全部动作片段、一键开启/关闭三渲二和 HDR 发光对比；
     - 2D / 粒子 / UI 卡片支持左右并排对比与现代轻雾 HUD 实装预览；
     - 每项均带「通过」「重抽」「更清透」「更鲜艳」与简短备注按钮，点击即实时写入 `feedback.json`，后续脚本自动按你的反馈定向调整参数或重跑。

---

## 5. 第一批小样验证清单（Batch 01 · Pilot）

| 类别 | 小样名称 | 原版输入底座 | 产出物 | 验收关注点 |
| --- | --- | --- | --- | --- |
| 武将 3D | 赵云（原版 48 骨 6 动作） | `raw_assets/original_motion_fx_baked/glb/battle/zhaoyun01/zhaoyun01.glb`（4 张贴图） | 翻新版 `zhaoyun01_upgraded.glb`（保留全部 6 条原版动画） | 贴图是否贴准不偏移、轮廓是否去棱角、三渲二光照下是否像现代手游 |
| 武将 2D | 赵云全身立绘与头像 | 赵云原版 3D 棚拍图 + `raw_assets/original_art/avatars_96/face203.png` | 清透国风透明底全身立绘 + 512² 高清头像 | 是否与 3D 赵云长得像同一人、画风是否清透干净 |
| 灵兽动画 | 原版神兽 / 灵兽（带完整贴图与动作） | 优先选用原版带贴图与完整技能动作的灵兽 GLB（执行时由脚本锁实测路径并回写清单） | 翻新版灵兽 GLB（保留全部原版动作） | 动作是否丝滑无穿模、鳞甲/毛发贴图升级后是否立体清透 |
| 技能特效与粒子 | 原版多图层战斗爆发特效 + 4 枚核心粒子贴图 | `battle/5sehit_01/5sehit_01.glb` + 1 个经典斩击/龙吟 GLB + `ui_spirit_effect/` 4 张核心粒子贴图 | 翻新版特效 GLB + 4 张高清翻新粒子贴图 | 动画节奏是否完整保留、发光质感与清透色调是否告别老页游味 |
| 核心 UI 图标 | 4 枚主城入口 + 2 枚技能图标 | `ui_main/` 4 枚原版主城按钮 + `skill*` 2 枚原版技能图标 | 6 枚 512² 透明底现代清透鎏金玉石徽章 | 辨识度是否保留、去文字是否干净、放入现代轻雾底板是否高级 |

---

## 6. 变更与修订记录

| 日期 | 版本 | 修订摘要 |
| --- | --- | --- |
| 2026-12-24 | v1.0 | 基于 `/grill-me` 8 项核心共识落盘首版正式方案文档，确立极致原模翻新、三层特效升级、本地网页对比验收台与 Batch 01 小样验证范围 |
| 2026-12-24 | v1.1 | 首批实测修订：修复原版 glTF 缺省金属度 1.0 导致的预览发黑与角色材质错误 BLEND 穿透；登记 `zhao_*long` 70 节龙骨原版 FBX 动画导出损坏问题并增加动画质检拦截，小样灵兽切换为动画 100% 完好的原版白虎神兽 |
| 2026-12-24 | v1.2 | 深度核验修订（解决白虎破洞、特效失真与尺寸虚胖）：1. 发现原版白虎等灵兽贴图的 Alpha 通道（76.7% 低于 128）实为 Unity `AlphaTest-Diffuse` 的 `_Cutoff` 退场溶解噪声遮罩而非镂空透明，新增**溶解通道分离规范**（检测到 `_Cutoff` 曲线时主贴图强制取全 RGB 重绘并导出 `OPAQUE` 实心，原 Alpha 独立存为 `dissolve_mask.png`）；2. 发现原版烘焙 GLB 丢失了 `.unity3d` 中的 `_TintColor` 染色、31~41 条分时显隐曲线 `_TintColor.a`、UV 序列帧裁切与流光滚动曲线及粒子发射器，导致九龙大招堆叠成方块团、赵云枪芒 9% 透明背景气旋变成 100% 惨白大圆盘，新增 **Unity 特效伴随时间轴提取规范（`unity_meta.json`）** 与 **Additive 预乘防方边后处理**，在验收台与游戏引擎中按原版曲线逐节点克隆材质真实回放并叠现代清透调色；3. 新增**统一等比尺寸锁定规范**：禁止把 64²/128² 小贴图硬拉至 1024²，改为 ComfyUI 内部 512~1024 超采样精绘后严格按原图尺寸的统一倍率回缩定稿（默认统一 `2x` 等比高清，即 `64→128`、`128→256`、`128×256→256×512`、`256→512`，支持 `--scale 1` 完全 1:1 原尺寸），UI 图标统一 `256×256`，验收台左右图片统一等大框平齐对照 |
| 2026-12-24 | v1.3 | 建模精细度与 2D 头像防错位修订：1. 新增 **Blender 全自动保骨保动画几何升级**（对 20 年前低模角色与灵兽在焊接极近重复顶点后执行 1 级 Catmull-Clark 细分与权重自动插值，面数提升约 4 倍消除尖锐折纸棱角，同时 100% 保留原版骨骼、蒙皮与全部动作曲线）；2. 新增 **2D 头像原位翻新与立绘紧裁防画中画规范**：头像直接由原版 96×96 头像锁构图 2× 高清重绘至 192×192，绝不从全身立绘裁切防止错位；全身立绘先将原版 3D 棚拍图紧密裁切放大至占满画幅 82% 后单图锚定精绘，彻底根除顶部留白催生画中画方框的问题 |
| 2026-12-24 | v1.4 | 全库 3D UV 五官保真黄金规范：3D 展开贴图中人物与灵兽脸部仅占极小局部像素，较高重绘强度会刷糊眼睛、鼻子与獠牙。全库所有 3D 角色与灵兽统一改为**清透色阶去脏预处理 + 极低重绘强度 0.22 去马赛克笔触精修 + 原图高频五官线条与色彩回注**，彻底锁死人脸、兽眼与牙齿清晰度，同时保留保骨细分带来的现代圆润建模；高创意重绘则专用于具象 2D 立绘、原位头像与 UI 徽章 |
| 2026-12-24 | v1.5 | 全量角色批处理防遮挡规范：发现嫦娥等神将模型自带平时透明度为 0 的外围大招光柱子网格（如 `mingyue_g1`），若统一转实心会变成灰色圆柱桶遮挡角色本体。已在 `blender_upgrade_glb.py` 与 `gallery.html` 新增按 `unity_meta.json` 自动识别并隐藏待机大招光罩、保留常驻半透飘带的通用规则，并上线 `run_all_heroes_batch.py` 支持 49 女将优先 + 346 男将全量断点续跑与多批次分页验收台 |
| 2026-12-24 | v1.5.1 | 全量巡检热修：修正 `FALLBACK_FEMALE_RIGS` 与 `FALLBACK_MALE_RIGS` 中 7 条带 `b` 后缀或旧命名导致的缺失路径并增加启动期文件存在性预检；扩充 `GENERIC_CLASS_STEMS` 覆盖全部多人共用原版兵种骨架（避免男将立绘撞脸）；支持补跑成功后自动清理 `errors.json` 历史错误记录 |
| 2026-12-24 | v1.5.2 | 全量实测验收热修：新增全零 Alpha 伪透明 UV 贴图识别与实心保护（防止 Pillow RGBA 缩放预乘清零变黑与 Blender 隐身，修复牛魔王/邓婵玉头部与武器）；Blender 棚拍包围盒改为核心躯干主聚类聚焦并过滤离群飞远武器（修复诸葛亮/红孩儿/哪吒等 10 套空白棚拍）；增强 2D 立绘透明抠图增加内部封闭平坦白洞精准清除 |
| 2026-12-24 | v1.5.3 | 立绘抠图白衣高光防误伤加固：移除内部封闭洞检测中的宽泛高亮度阈值，改为严格匹配各图四边实测 `bg_color`（欧氏距离 `<12`、平坦标准差 `<3.5`、面积 `>=480px`），并基于 PNG 内留存的完整原始 RGB 对全量 395 张立绘无损重算透明通道 |
| 2026-12-25 | v1.6 | 质量根因系统级返工：补导 `external_assets/battle/` 下孔雀明王 `kqmw` 等 24 套漏网热更新顶级神将原生 3D 模型并修复 `huangyueyingxiong`/`houyi` 坏 GLB 与龟灵圣母碎石骨架改绑仙女骨架；修复 `blender_upgrade_glb.py` 提取阶段默认 `BLEND` 深度穿透导致 59/62 套原版棚拍变背影的缺陷；补全 `twin`/`halberd`/`dance`/`decree` 全部 8 种武器映射杜绝滥画长枪；新增非人形妖兽/精怪原画提示词（蝎子精忠实还原巨蝎绝不娘化）；接入原版官方表 `icon//2` 找回妖狐妲己 `face68` 等遗漏原版头像；2D 立绘改用高清正面 3D 棚拍 + 翻新正面头像双锚定（非人形单 3D 锚定）实现头像、立绘与 3D 高度一致 |
| 2026-12-25 | v1.6.1 | 样板实测精修：合成黄月英·凶完好几何+三张凶版贴图 GLB；实测确认向 Krea2 同时送入全身 3D 与方形头像会触发画中画与双头叠影，改为严格单图锚定（有专属正面 3D 时仅传高清正面 3D 棚拍，无专属 3D 时仅传翻新正面头像并移除阵营色板青绿偏色干扰，100% 锁住原版发色与瞳色） |
| 2026-12-25 | v1.6.2 | 骨骼自适应正面棚拍机位：实测发现邓婵玉、赵云等部分原版模型的 `stand` 姿势在世界坐标系中并非面向 `-Y` 而是转向 `-X/+Y`，导致固定相机拍到侧背；升级 `blender_upgrade_glb.py` 通过左右肩/胯骨骼 `(L-R)×+Z` 自动计算每个模型真实正面朝向并旋转相机与三点布光，新增 `shoot` 极速重拍子命令，全库 3D 棚拍 100% 对准正脸 |
| 2026-12-25 | v1.6.3 | 专属 3D 分支武器强约束 & 龟灵圣母/石矶娘娘还原原版石怪：修复 `has_3d_ref` 分支未声明 `weaponFamily` 导致邓婵玉·凶背后刀鞘被模型误连成长枪的问题，按武器大类显式注入对应武器词与禁长枪约束；按用户拍板将龟灵圣母与石矶娘娘 3D 骨架保持原版 `rock01b`，同时将 `rock01b` 移出 `NON_HUMANOID_RIGS` 确保其 2D 头像与立绘仍按原版仙女人像翻新 |
| 2026-12-25 | v1.6.4 | 修复实体/镂空材质误判 `isAdditive` 导致的深度穿模：排除 `AlphaTest`/`Diffuse`/`Cutout`/`Stencil`/`SoftEdge` 等写深度材质跳过修正的问题，同步补齐 Blender 5.3 `action_slot` 待机帧绑定，根治明月仙子、斗姆元君、嫦娥飘带、骑兵骨架、狮子妖兽等后背穿模盖脸异常；同时以 `sunshangxiang01b` 完好站立骨架与 4 套凶版原贴图合成站立完好版 `sunshangxiangxiong.glb`，修复孙尚香·凶原烘焙 GLB 躺倒拉丝缺陷 |
| 2026-12-25 | v1.7.0 | 全库原版 3D 映射重建、变体换皮合成、火灵自发光与轻骑兵偏移修复：新增 `rebuild_full_model_map.py` 补齐女娲/龙吉公主/黄月英/蛇精及十余名男将原版专属模型，自动将 22 套官方兵种换色皮肤 `.unity3d` 合成到完整基座骨架；移除具名女将兜底表；修复火灵 `fire01b` 加法火焰自发光与透明通道，根治祝融/火灵圣母变黑炭；修正 `recon` 轻骑兵骑士与长枪脱离马背的局部偏移 |
| 2026-12-25 | v1.7.1 | 新增男女主角独立专章：新增 `bake_protagonist_models.py` 清洗非法节点名补烤男神翎 `hero02`（54 骨 9 动作）及合成封神暗黑形态 `hero1_black`/`hero02_black`；新增 `run_protagonist_batch.py` 独立产出 `batch_02b_protagonist_forms`（10 套男女主角全形态 3D + 2D + 头像）与 `batch_02c_protagonist_vfx`（35 套 `zhujiao_*` 主角专属 3D 技能特效） |
| 2026-12-25 | v1.7.2 | 全站防缓存与主角白模/头像居中修复：`gallery.html` 为全部图片、GLB 与批次接口自动附加版本号与 `no-store` 彻底消除浏览器旧图缓存；`comfy_client.py` `crop_square_avatar()` 改为按头部顶部 4%~26% 区段非透明像素水平中位数定位人脸中心，根治手持横剑/宽翼导致的头像偏边；为 `hero03`（男不败）与 `heroine02`（女神翎）空材质槽身体网格补绑原包 512×512 身体贴图并支持 `run_protagonist_batch.py --only` 定向重跑 |
| 2026-12-25 | v1.7.3 | 主角特效白屏与女主角五官修复：`gallery.html` 对 3D 卡片改为 IntersectionObserver 按需挂载，WebGL 同时保活上限 4 个，离屏 `forceContextLoss()` 释放并处理 `webglcontextlost`，根治 35 个画布超出浏览器上限导致的白屏哭脸；`run_protagonist_batch.py` 新增 `_pick_best_vfx_glb` 优先选同名且带贴图的 GLB 并支持 `--only` 重跑特效，修复 8 套特效误选 `jiuzhuan/hero03/heroine03/light_di` 的问题（现 35 套均带贴图共 113 张 2×）；新增 `remaster_heroine_face.py`：原版 `nvzhujiao.png` 脸部 UV（u 0.012~0.127，y 0.08~0.228）本身无五官，按中轴镜像成对称正脸，经 Krea2 精绘琥珀赤金眸后回填 heroine01~04 并重导 GLB；后按确认将唇线微调为浅笑，4 套共用同一张脸 |
| 2026-12-25 | v1.7.4 | 主角特效粒子与拖尾重建（3 套样板打通）：排查确认原版 35 套 `zhujiao_*` 特效含 Shuriken `ParticleSystem` 99 个、旧版 `EllipsoidParticleEmitter` 56 个（其中 55 个预制体存盘 `m_Emit=False` 由运行时开启）及 `TrailRenderer` 17 个，此前烘焙链路未导出；扩展 `extract_unity_fx_meta.py` 全量提取上述三类参数并导出原版粒子贴图；新增 `upgrade_particle_textures.py` 复用 ComfyUI Krea2 做去重 2× 翻新；`gallery.html` 新增基于 `InstancedBufferGeometry` 确定性时间轴的粒子与拖尾丝带播放器（左右屏分别使用原版/2× 贴图，兼容祖先曲线兜底与零缩放节点防护）；已打通并实测 `zhujiao_ballhit`、`zhujiao_nzqkwomhit`、`zhujiao_zhjmancast` 3 套样板（去重 10 张粒子贴图 2×） |
| 2026-12-25 | v1.7.5 | 主角特效粒子与拖尾全量扩至 35 套并加密拖尾：`gallery.html` 将拖尾采样率从 30fps 提至 60fps、丝带段数从 28 提至 48（切线步长 0.015）；全量运行 `upgrade_particle_textures.py` 完成 35/35 套提取与贴图 2× 翻新，共计新版 ParticleSystem 90 个、旧版 EllipsoidParticleEmitter 56 个、TrailRenderer 17 条、粒子贴图 105 份（去重 25 张，全部严格 2× 零缺失）及网格贴图 113 份；浏览器实测抽检 `zhujiao_ballhit`（0.40s 顺滑拖尾与 0.67s 爆裂火花）、`zhujiao_cqzr`（纯旧版 8 粒子）、`zhujiao_lxjyhit`（5 粒子 5 拖尾）全部零 ConsoleErrors 正常渲染；待按需同步至游戏端 `OriginalFxProPlayer.ts` |

| 2026-12-25 | v1.7.6 | 灵兽与战斗开场大招专章 `batch_04_beasts_and_opening` 全量完工（66/66 成功、0 失败、5 套纯粒子归档）及全库动画/混合根因修复：（1）查明 12 条长条真龙“骨损拉丝”实为历史导出缺陷，新建 `rebuild_dragon_glb.py` 直接从原包无损重建 12 条标准 glTF 2.0 真龙（保留完整骨架与 `attack01`/`attack04`/`stand`），并新建 `patch_dragon_and_anim_glb.py` 跳过 Blender 畸变重导（此前 Blender 曾扭歪 `jinlong01b` 静止姿态并将 5 条龙从 43 骨改为 62 骨），改为原骨无损替换 2× 高清贴图；（2）为 `dragonking_bai/hei/hong` 无损注入同骨架 `dragonking` 的 5 条完整骨骼动作（`skipped_ch=0`）；（3）新建 `backfill_vfx_transform_clips.py` 并合入 `extract_unity_fx_meta.py`，全量回填 `batch_02c` 35 套与 `batch_04` 66 套缺失的原包 `Animation` 根路径/副 Clip 曲线与 `restScale`（如 `zhujiao_nzqkwomhit` 两面刀盾、`taotie_hit02/03` 共 24/21 条曲线，累计 `batch_04` 补轨 2,841 条）；（4）修复 `extract_unity_fx_meta.py` 与 `gallery.html` 将实体 shader 及 `Particle Alpha Blend` 误判为加法混合的 bug（修复 `batch_02c` 10 套 27 处、`batch_04` 31 套 87 处）；（5）`gallery.html` 增加 `wouldHideAll` 灵体显影保护（修复 `whitetiger_xian`）、`recenterDragonByBones` 骨骼实时居中、短 `stand`（<0.35s）默认改播 `attack01`、`normalizeObject` 跳过隐藏光罩并优先按蒙皮本体缩放（修复 `dragonking_bai` 右屏偏小 1/3）、自动隐藏无材质 `Bip001 Spine` 代理白模、`#batchSelect` 宽度防溢出。全量审计：网格贴图 163/163 严格 2×、粒子贴图 122/122 严格 2×（零缺失）、纯粒子归档 5 套（13/13 张严格 2×）、新版粒子 105 个、旧版粒子 108 个、拖尾 2 条。浏览器终检：`dragonking_bai`、`zhao_erlongxizhu`、`zhao_jinlong`、`zhao_yinglong`、`9dragon_hit`、`whitetiger_attack03`、`zhao_huitian` 及主角 `zhujiao_nzqkwomhit`（刀盾与粒子同框）均零 ConsoleErrors / 零 HTTP>=400。遗留备忘：`dragonking_s` 原包蒙皮网格与动作指向外部主包（`m_FileID: 1`），本包仅含 2 片青色刀光平面；`taotie_hit02/03` 内含全屏过场摄像机节点 `MCamera_16_9`（1.75s 飞移至 200m 外），待按需在 `gallery.html` 固定机位忽略过场摄像机位移预览 |
| 2026-12-25 | v1.7.7 | 兽骑兵 `beastrider01b` 原骨无损重建：查明历史导出丢失骑士 `Layer2`（20 根 Bip001 骨）与长枪 `Layer4`（`Bip001 Prop1` 武器骨）蒙皮导致长枪脱手悬空与骑士僵硬（`wild_beastrider01b` 三网格均有蒙皮无异常）；新建 `rebuild_beastrider_glb.py` 从原包无损重导出全部 3 个蒙皮与 7 条骨骼动画（853 面、51 骨），嵌入 3 张 2× 高清贴图并同步更新清单。浏览器亲眼核对 `final_step_362.png`：`stand` 与 `attack01` 下长枪稳握右手随挥劈与凶兽联动，左右屏 1:1 同步，控制台 0 报错 / HTTP 错误 0 |
| 2026-12-25 | v1.8.0 | 男武将专章 `batch_03_male_heroes` 全量 346/346 收官与解锁加速闭环：（1）**RTX 3080 Ti `gpu-unlock` 实测与 ComfyUI 调优**：`8192×8192` GEMM 达 FP16 75.6 / BF16 80.0 TFLOPS（功耗墙 400W），启用 `--vram-headroom 0.8 --fast autotune cublas_ops` 后模型初始化从 17s 压至 1~2s，512 头像热态提速 3.18×、1024×1536 立绘提速 2.58~2.92×，并加固 `comfy_client.py` 低显存回收与超时强制中断清理；（2）**去重 Bug 修复（立省近 2 小时）**：修复 `run_all_heroes_batch.py` 空 `stem_key` 导致兜底 `zhaoyun01` 重复跑 Blender 重建的缺陷，使 166 位极速续跑稳定在 21.6~31.7s/人；（3）**武器与猛将提示词加固**：全单武器分支新增单手单武器及禁双头戟/禁背后多余兵器约束，区分重甲猛将与儒雅文士，扩充非人形妖神保护（`huangfengguai`/`zhubajie`/`hxj`/`hwk`/`lemh`）并特化 `wushuangzhaoyun01` 枪剑双持、`hwk`/`lemh` 禁兔耳与 `zhubajie` 单把九齿钉耙；（4）**3D 模型映射与丢材质全库体检（100 套唯一骨架）**：修正 `hero_gen_1263` 辟尘大王误指元始天尊 → `xiniujing`（45 骨 6 动作）；用 `lemh_tou` 精确镜像定位（`u=0.989` 鼻中线，`v=0.92..0.99` 双翎羽）调色补齐 `hwk.unity3d` 原包缺失头部贴图导出 `hwk_fixed.glb`（4 贴图 6 动作）；合并导出 `sunquan.unity3d` + `sunquanb.unity3d` 生成完整人马剑 8 动作 `sunquanb_anim.glb`（替换原空贴图白马）；移除 `huluwa7` 原包空材质白色十字片 `Layer2` 导出 `huluwa_fixed.glb`（惠及大娃~七娃）；（5）**局部精修**：无损擦除 `hero_gen_1250` 子龙·凶肩后多余枪尾并将 `hero_gen_1264` 卷帘大将黑胡须发髻无损调色为 `swj01` 火红大胡子。**全量审计**：346/346 本轮刷新、100 套唯一骨架、258 张 3D 贴图严格 2×、346 张立绘 `1024×1536`、346 张头像严格 2×、零缺失、`errors.json` 为 `[]`。**遗留备忘**：`hero_zhangfei`/`hero_zhugeliang`/`hero_huangzhong`/`hero_caocao`/`hero_dianwei`/`hero_zhangliao` 6 名基础名将未写入映射表；`hwk` 2D 立绘双翎羽与肩甲间有极淡灰三角；下一批待推进其他武将技能 3D 特效与全库剩余 486 个带粒子/拖尾包（含补齐 `batch_01_pilot` 的 `vfx_zhaoyun_qiang`） |
| 2026-12-26 | v1.9.0 | 全库特效 551 套完工与 APK `battle` 带粒子/拖尾 523/523 全量闭环（`run_all_vfx_batch.py` + `audit_all_vfx.py`）：（1）**补齐 `batch_01_pilot`**：重提并补齐 `vfx_zhaoyun_qiang`（`ps=1, nt=9, ptex=1`）与 `vfx_9dragon_hit`（`leg=2, nt=15, ptex=2`）并回填 `batch_manifest.json` 的 `particleTextures` 字段；（2）**四批全量跑批完工**：对账扣除已消化 109 包后，将 APK `battle` 剩余 414 个带粒子/拖尾包连同 41 个纯网格特效及 `external_assets/battle` 96 个热更新新神将特效分为 4 批完工——`batch_05a_hero_skill_vfx`（368/368，含无损修补双骨架 224 骨 `allstart_acc01back`：14 张 2× 贴图字节级断言替换，`tris=8042->8042`，`1406.9KB->5021.1KB`，`ps=112, tr=72, nt=603`）、`batch_05b_particle_only_vfx`（54/54 纯粒子无 GLB）、`batch_05c_scenes_and_misc_fx`（33/33：10 带粒子角色/元素 + 23 战场场景，`keepSolid` 保留实体材质与独立 `_scene_tex_cache`）、`batch_06_ext_hero_vfx`（96/96 热更新新神将特效，仅提取 `unity_meta.json` 并 2× 翻新粒子贴图，尚未烘焙 GLB）；全局 SHA1 去重缓存：`_vfx_tex_cache` 308 文件（40.1 MB）、`_particle_tex_cache` 350 文件（51.5 MB）、`_scene_tex_cache` 145 文件（90.1 MB）；（3）**全量严格审计全绿（`AUDIT_RC=0`）**：7 个特效批次全部 `[PASS]`、`errors.json` 全为 `[]`、`issues=0`（累计校验 2× 网格贴图 1,559 张、2× 粒子贴图 2,150 张、Shuriken 粒子 3,349 个、旧版粒子 695 个、拖尾 319 条；APK `bundles/battle` 带粒子/拖尾包覆盖率 **523/523 缺失 0**；验收台 `/api/batches` 已识别全部 10 批次共 1,072 项）；（4）**验收台修复与实测抽检**：`gallery.html` 新增纯粒子无 GLB 渲染、`keepSolid` 参数及 `normalizeObject` 过滤 `MCamera_16_9` 过场摄像机子树与 `|coord|>1e4` 异常离群节点（根治 `qiongxiao_hit02` 因 `(-200,200,200)` 摄像机节点导致主体缩成蚂蚁飘出边缘的缺陷）；浏览器抽检 13 套代表性特效并复测 `qiongxiao_hit02`、`vfx_zhaoyun_qiang`、`battle1` 全部 PASS，全程 Console 错误 0、HTTP>=400 为 0。**未覆盖范围**：`capital0`（35）、`campaign`（64）、`spirit`（7）、`_root`（12）、`teamfight`（5）、`nation_war`（1）、`yabiao`（1）等非 `battle` 组暂未纳入；`batch_06` 96 套热更新特效暂未烘焙 GLB；未逐套肉眼查看全部 551 套 |
| 2026-12-26 | v2.0.0 | 三线全量收官（游戏端接入 + 非 `battle` 125 套 + `batch_06` 86 套 GLB 补烤 + 6 名将补绑与 `hwk` 立绘修复）：（1）**接入 `js-next` 游戏端**：新建 `UnityVfxRuntime.ts` 移植 `computeSafeUnityFxBounds`（跳过 `MCamera_16_9` 与 `>=1e4` 离群坐标）、`keepSolid` 实体保护、节点级材质曲线回放、`InstancedBufferGeometry` 新旧粒子层与 60fps 48 段拖尾丝带播放器；改造 `OriginalFxProPlayer.ts` 与 `BattleVfxLayer.tsx` 支持 `unityMetaUrl` 并保留无元数据降级容错；新建幂等脚本 `sync_vfx_to_js_next.py`，同步 34 个核心特效 `45/45` 绑定槽（`upgraded.glb` 12.98 MB + 紧凑 `meta.json` 1.22 MB + 去重 2× 粒子贴图 36 张约 1.88 MB）并生成全量 780 条目录索引 `batch-vfx-catalog.generated.json`；`tsc --noEmit` 零错、客户端 `vitest` 58/58 文件 327/327 项通过（含 `vfx-resilience.test.ts` 6 项）、`vite build` 12.38s 成功；（2）**补烤 `batch_06` GLB 与补齐 `huolongbiao`**：新建 `bake_batch06_glb.py` 在 22.4s 内零失败烘焙 86/96 套含网格热更新特效 GLB（另 10 套确认纯粒子无网格），完成 2× 网格贴图翻新（47 张）并回填 `batch_06_ext_hero_vfx`；同时补齐遗漏的 `huolongbiao` 至 `batch_05a_hero_skill_vfx`（369/369）；（3）**非 `battle` 七组 125 套完工**：新建 `run_nonbattle_and_b6_glb.py` 走 `keepSolid` 与独立 `_scene_tex_cache`，产出 `batch_07a_capital0_fx`（35/35，含主城合集 `capital_all`）、`batch_07b_campaign_fx`（64/64，含 1 纯粒子 `treasure_fly`）、`batch_07c_misc_groups_fx`（26/26：spirit 7 / _root 12 / teamfight 5 / nation_war 1 / yabiao 1），全部 0 失败；（4）**6 位基础名将补绑与 `hwk` 立绘精修**：更新 `rebuild_full_model_map.py` 与 `hero_original_model_map.json` 补绑张飞（`shield-soldier01b`）、诸葛亮（`swordmaster03`）、黄忠（`archer03`）、曹操（`cavalry01b`）、典韦（`pikeman01b`）、张辽（`archer01b`）并重跑 `batch_03_male_heroes` 346/346 零失败；精准清除齐天大圣（`hero_gen_1266`）立绘左肩甲与双翎羽间 65,642px + 194px 封闭浅灰背景块并柔边 571px（最大残留簇仅 55px 散点）。**全量审计与浏览器终检**：`audit_v2.py`（`AUDIT_V2_FAILS=0`）与 `audit_all_vfx.py` 均全绿（10 个 VFX 批次合计 780 套、710 个 upgraded GLB、2,752 张 2× 网格贴图、5,890 粒子发射器、467 拖尾，APK `battle` 523/523 零缺失，验收台识别 13 批次 1,198 项）；浏览器抽检全部零 Console 错误与零 HTTP>=400。遗留小观察：`capital_all` 因内含超大平面/天球导致默认镜头偏近及外围大平面显杂色，后续可在验收台过滤超大 UI 平面并优化机位；另 `js-next` 仅同步了核心 34 套实装资产，未全量塞入 780 套以避免膨胀仓库与 APK 体积（可按需跑 `--all` 分发至 CDN） |
| 2026-12-26 | v2.1.0 | UI 重构 28 组资产与全量技能/建筑/剩余物品 296 枚图标补齐并同步游戏端：（1）**补齐 `ui_redesign_v2` 全部 28 组视觉资产并修复管线两大缺陷**：诊断出 `prompts.json` 中 9 组纯黑底小器物因 `minFg` 门槛僵硬触发无效 3 次重试，且 `login_near`/`mall_hero_near`/`recruit_near_frame` 因 `refId` 强参考保留原图天空导致中心净空区 100% 遮挡；已修复 `pipeline.py`（重试保留最优候选）并更新 `prompts.json`（放宽 `minFg`、移除 3 张近景层 `refId`），定向重跑 3 张近景层均首轮一次达标，同步 28/28 张 WebP 至 `js-next/apps/client/public/assets/ui/redesign/`（合计 `1,356.8 KB`，`qaPass=28/28`）；（2）**新增 `run_icon_upgrade_batch.py` 补齐 296 枚图标缺口（严格保护 P9.5 锁哈希 32 枚图标与 P8.5 已升级 394 枚物品）**：`batch_08a_skill_icons`（121/121 技能图标，原图 `128×128` 同步增量 `+186.8 KB`）、`batch_08b_building_icons`（60/60 建筑图标，保留未解锁纯黑剪影 `building0` 原图，增量 `+26.3 KB`）、`batch_08c_remaining_item_icons`（115/115 剩余物品，统一精品圆角卡面去旧像素框，增量 `-12.6 KB`）；原图已备份至 `art/unified_upgrade_runs/_p7_icon_backup/`，合计 296/296 零失败同步，游戏端净增量仅 `+200.5 KB`；（3）**验证与验收**：验收台 `/api/batches` 识别全部 16 个批次共 1,494 项；客户端 `tsc --noEmit` 零错、`vitest` 58/58 文件 327/327 项通过（含 `p9-ui-icons.test.ts` SHA-256 锁定校验与 `p7-assets.test.ts`）、`vite build` 20.68s 成功；目检 3 张修复后近景层及 12 组代表图标前后对比图全部通过 |
