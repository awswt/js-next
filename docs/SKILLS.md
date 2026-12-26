# SKILLS.md — 开发与设计 Skills 矩阵（含 Android 专项）

本文件汇总《将神》现代重制版在 **DSH（主力开发）+ AGY（DSH 子智能体，模型 Gemini 4 Hydrogen）+ Gemini（任务审计）** 混合开发模式下所需的设计与开发 Skills，重点覆盖 **Web 3D、权威服务端、以及 Android 端封装/触控/逆向提取**。

---

## 1. 本机已就绪的 MCP 与 Skills（可直接调用）

### 1.1 已有核心 MCP 与 DSH 预设包（已就绪）
- **REA（`rea-tool-gateway` / `dsh-rea-mcp-lite`）**：负责原版 APK（`com.gmarksoft.JiangShen`）Managed DLL 逆向校验与 `libsecsdk.so` 分析。
- **Context7 MCP（DSH 内置）**：实时拉取最新版 Three.js、React Three Fiber、Fastify 5、Drizzle ORM、Capacitor 7 文档，防止 API 幻觉。
- **`dsh-game-studio-presets`（已按本项目定制并挂载至 DSH）**：克隆于 `E:\DSH\workspace\dsh-game-studio-presets`（fork 自 `awswt/dsh-game-studio-presets`），37 个游戏工作室技能已部署至 `~/.dsh/game-studio-skills/`，11 套预设已针对 Three.js/WebGPU + Fastify + Capacitor 与 DSH+AGY/Gemini 审计流程完成定制，并自动挂载 `~/.dsh/skills` 中的 25 个 3D 技能。

### 1.2 原有通用 Skills（DSH / Gemini）
| Skill 名称 | 所在侧 | 在本项目中的用途 |
| --- | --- | --- |
| `codebase-design` | DSH | Monorepo 架构设计、模块边界划分与高可维护代码组织 |
| `improve-codebase-architecture` | DSH | 定期重构耦合代码、保持 `packages/shared` 纯净与前后端解耦 |
| `agent-browser` | DSH | 自动化启动并巡检前端页面、验证 Console 零报错与核心交互流程 |
| `ai-research-explore` | DSH | 复杂技术方案调研与疑难问题（如老版本 Unity 格式兼容）探索 |
| `find-skills` | DSH | 从技能市场检索并按需安装补充 Skill |
| `apk-license-gate-patch-and-selfsign` | DSH | 辅助理解原版 APK 结构、签名校验机制与本地测试包重打包流程 |
| `gemini-frontend-design` | Gemini / AGY | 指导全套原神/璃月式清透二次元 HUD、全屏角色舞台、九宫格布阵与 3D 主城界面的视觉排版与克制交互（细则见 `ART_DIRECTION.md`） |

### 1.3 已安装的 3D 游戏与次世代引擎 Skills（共 25 个，已同步至 DSH 与 Antigravity）
安装路径：`C:\Users\Administrator\.gemini\config\skills\` 与 `C:\Users\Administrator\.dsh\skills\`。
- **游戏开发与 AAA 演出套件（`majidmanzarpour/threejs-game-skills`，10 个）**：
  - `threejs-game-director`、`threejs-gameplay-systems`、`threejs-aaa-graphics-builder`、`threejs-aaa-vfx-builder`、`threejs-game-ui-designer`、`threejs-debug-profiler`、`threejs-qa-release`
  - 辅助生成类（按需调用外部 API）：`threejs-3d-generator`、`threejs-image-generator`、`threejs-audio-generator`
- **Three.js + R3F 现代工程套件（`cloudai-x/threejs-skills`，13 个）**：
  - `threejs-fundamentals`、`threejs-react-three-fiber`、`threejs-asset-pipeline`（Draco/Meshopt/KTX2）、`threejs-performance`、`threejs-shaders`、`threejs-postprocessing`、`threejs-materials`、`threejs-lighting`、`threejs-animation`、`threejs-geometry`、`threejs-interaction`、`threejs-loaders`、`threejs-textures`
- **WebGPU & TSL 着色器（`dgreenheck/webgpu-claude-skill`，1 个）**：
  - `webgpu-threejs-tsl`（WebGPU 渲染器、节点材质、GPU 计算粒子与自定义后处理）
- **免费 CC0 3D 资产检索（`3dassets-dev/3dassets`，1 个）**：
  - `3dassets`（Web 优化版 `.glb` 模型与场景资产包）

- **音频引擎（[`goldfire/howler.js`](https://github.com/goldfire/howler.js)）**：全局音频统一基于 `howler` 实现（封装于 `apps/client/src/audio/AudioManager.ts`），BGM 强制 `html5: true` 流式播放与交叉淡入淡出，UI/战斗 SFX 走并发池与按武将/技能编排的多段音效计划；Android WebView 开启 `setMediaPlaybackRequiresUserGesture(false)` 确保开屏稳定发声。
- **战斗粒子与 3D 特效（[`Alchemist0823/three.quarks`](https://github.com/Alchemist0823/three.quarks)）**：与自定义风格化 Shader 配合，实现分品阶炫酷梯度、明确的目标锁定提示（单体/横排/纵列/全体）以及持续挂接在 3D 武将身上的 Buff/Debuff 视觉特效。

---

## 2. Android 设计 Skills（UI/UX、交互与移动端性能规范）

由于原版《将神》是横屏手游，重制版除了浏览器游玩外，还规划通过 **Capacitor / Android 壳工程** 打包为 APK 安装到 MuMu 模拟器与安卓真机中游玩。DSH 与 AGY 在开发前端与移动端时必须遵循以下设计规范（可通过 `find-skills` 检索对应社区 Skill 或直接按本规范执行）：

### 2.1 `android-landscape-hud-design`（横屏游戏安全区与多比例适配）
- **核心目标**：完美适配手机刘海屏/挖孔屏（`env(safe-area-inset-*)`）与 `16:9` ~ `21:9` 宽屏。
- **设计红线**：
  - 顶部资源栏、底部导航栏、左右快捷入口必须锚定在安全区内，背景云海/3D 画布全屏铺满；
  - 常规可点击按钮触控热区不小于 `44×44 px`（主行动 CTA 如「征战」「十连」「建筑升级」不小于 `52px` 高度）；
  - 禁止依赖桌面端 `hover` 才显示信息，所有关键提示均支持**点击/长按弹出**。

### 2.2 `android-touch-gesture-design`（移动端手势与九宫格拖拽交互）
- **核心目标**：让浮空岛浏览与九宫格布阵在触屏上与桌面鼠标同样丝滑。
- **设计规范**：
  - **主城 3D 镜头**：支持单指拖拽平移（Pan）、双指捏合缩放（Pinch-to-Zoom）、点击建筑精确射线拾取（Raycasting），拖拽与点击通过移动阈值（`> 8px` 判定为拖拽）严格区分，防止误触建筑；
  - **九宫格布阵**：支持 Pointer Events（统一兼容鼠标与触摸）拖拽武将头像/3D 模型换位，拖拽时高亮目标格并屏蔽外层滚动穿透（`touch-action: none`）。

### 2.3 `android-3d-mobile-performance`（现代引擎性能与渲染调优）
- **核心目标**：在拥有次世代光影与流畅动画的同时，保证桌面端稳定 60+ FPS、安卓 WebView 满帧低发热不闪退。
- **设计规范**：
  - **渲染与合批**：`useFrame` 零 React 重渲染（纯 `ref` 驱动动画）、同类物件强制 `InstancedMesh` 合批、单场景 DrawCall < 80、粒子与飘字对象池零 GC 抖动；
  - **画质分级与压缩**：限制 DPR 上限 `dpr={[1, 2]}`，提供「极致 / 流畅 / 省电」三档画质开关（控制阴影精度与 Bloom 后处理）；贴图采用 KTX2 或 WebP，模型采用 Meshopt 压缩；
  - **内存生命周期**：场景切换时主动清理未复用 Geometry/Material/Texture，避免安卓 WebView OOM。

### 2.4 `android-ancient-ui-typography`（原神 / 璃月式清透二次元 UI 与动效美学）
- **核心目标**：全面升级整套 UI 与角色画风，彻底告别老页游的暗沉厚重与堆砌套娃，建立与 `ART_DIRECTION.md` 一致的“清透明快、优雅克制、二次元东方幻想”视觉体系。
- **设计规范**：
  - **视觉语言**：以浅昼通透轻雾玻璃（HUD）、象牙暖白阅读层（表单/详情）、阵营星轨深空舞台（角色全屏展示与抽卡）为主基底，辅以 `1px` 琉璃暖金细线与菱形星芒装饰；严禁多层边框卡片套娃与装饰性胶囊标签泛滥；
  - **字体与排版**：全站最多 2 套字体族（无衬线正文 + 典雅衬线大标题），正文严格锁定 3 阶字号且核心信息 `>= 13px`，全部数值启用 `tabular-nums`；
  - **动效与着色协同**：按钮与角色切换采用 `140ms–240ms` `cubic-bezier(0.22, 1, 0.36, 1)` 丝滑过渡（禁止 `transition: all`），并配合 `threejs-shaders` / `threejs-materials` / `threejs-image-generator` / `threejs-3d-generator` 实现三渲二场景着色与统一二次元角色资产。

---

## 3. Android 开发 Skills（打包、调试、逆向提取与真机联调）

### 3.1 `android-capacitor-build`（Web 3D 客户端封装为 Android APK）
- **技术选型**：**Capacitor 7**（包裹 `apps/client` 静态产物为标准 Android Gradle 工程，位于 `apps/android/` 或 `apps/client/android/`）。
- **核心配置**：
  - `AndroidManifest.xml` 强制横屏：`android:screenOrientation="sensorLandscape"`；
  - 开启硬件加速与沉浸式全屏（隐藏系统状态栏与导航栏）；
  - 支持两种运行模式：
    1. **局域网联机模式**：连接 PC 上运行的 Fastify 权威服务端（`http://<PC_IP>:3001`）；
    2. **单机本地模式（进阶）**：通过 Capacitor SQLite 插件或内置轻量服务实现离线单机存档。

### 3.2 `android-adb-mumu-workflow`（MuMu 模拟器 & ADB 自动化联调）
- **本机锚点**：`E:\Program Files\Netease\MuMu\nx_main\adb.exe`（或 `nx_device\12.0\shell\adb.exe`），目标设备 `127.0.0.1:16448`。
- **标准操作**：
  - 一键安装测试包：`adb -s 127.0.0.1:16448 install -r app-debug.apk`
  - 实时过滤报错日志：`adb -s 127.0.0.1:16448 logcat -s Chromium WebView Capacitor`
  - WebView 远程调试：通过 Chrome DevTools (`chrome://inspect`) 直接检查安卓端 3D 帧率、内存与网络请求。

### 3.3 `unity-apk-asset-pipeline`（原版 APK 与 Unity3D 资源提取）
- **核心工具**：Python 3.13 + `UnityPy` + `Pillow` + `adb`（原版目录锚点见 [`AGENTS.md`](./AGENTS.md) §5.4）。
- **职责**：只读拉取原版 `com.gmarksoft.JiangShen` 的 `base.apk` 与 `files/assets/`，探测加密状态，提取 `db_template1~3` 数值表、UI 贴图、音效与 3D 模型。

### 3.4 `android-gradle-signing-release`（Gradle 构建与自签名打包）
- **职责**：配置 JDK（本机已安装 Java）、Android SDK 编译环境，生成可安装在任意安卓手机与模拟器上的调试/发布版签名 APK。

---

## 4. 技能扩展建议（DSH 执行指令）

在 Phase 1 启动时，可由 DSH 运行 `find-skills` 检查是否有更新的以下专项 Skill 并按需引入：
- `capacitor` / `android-development`
- `threejs` / `react-three-fiber`
- `drizzle-orm` / `fastify`
