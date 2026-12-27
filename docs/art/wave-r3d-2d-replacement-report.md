# Wave R3-D · 36–47 武将 2D 立绘全量替换报告

- 日期：2026-12-26（UTC）
- 需求来源：`docs/FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` §36–47（武将素材补全）
- 产出脚本：`scripts/art/replace-wave-r3d-2d-hero-art.py`（Python + Pillow，多进程）
- 机器可读报告：`docs/art/wave-r3d-2d-replacement-report.json`（394 位武将 × 4 文件的 before/after 字节数）
- 离线素材：`art/unified_upgrade_runs/batch_02_female_heroes`（49）、`batch_03_male_heroes`（346），仓外不入 Git
- 落盘目录：`apps/client/public/anime-heroes/portraits/`、`apps/client/public/anime-heroes/avatars/`（Git LFS 覆盖）

## 1. 结论

| 项 | 数值 |
| --- | --- |
| public 三档立绘武将总数 | 396 |
| 升级素材含 `upgraded_portrait.png` 的武将 | 395 |
| 本次原地替换武将 | **394**（排除 `hero_main`） |
| 写入文件数 | **1576**（394×3 张立绘 + 394 张头像） |
| 替换前体积（git HEAD LFS 原始对象） | 65.84 MB |
| 替换后体积 | 148.56 MB |
| 净增 | **+82.72 MB** |
| 校验失败文件 | 0（1576/1576 可解码） |

## 2. 映射规则与规格（路径契约）

权威来源是 `apps/client/public/anime-heroes/portraits/*_t1.webp` 现存的武将 ID 集合，脚本只做「同 ID 原地替换」，不生成新 ID、不跨武将借图：

| 输入（升级素材目录） | 输出（public 路径） | 规格 |
| --- | --- | --- |
| `upgraded_portrait.png`（1024×1536 RGBA，395 张全部同规格） | `portraits/<heroId>_t1.webp`、`_t2.webp`、`_t3.webp` | WebP RGBA q80 method=6，1024×1536（一图三写复用同一编码） |
| `upgraded_avatar.png`（393 张 192×192 不透明 + 3 张 256×256，均为 RGB/全不透明 RGBA） | `avatars/<heroId>.webp` | WebP RGB q88 method=6，统一 LANCZOS 放大到 256×256 |

- 路径契约不变：`hero-visuals.test.ts`、`hero-visual-pipeline.test.ts` 断言的 `_t1/_t2/_t3.webp` 与 `avatars/<id>.webp` URL 全部保持可用。
- 立绘三档（t1/t2/t3）本次写入同一张新立绘：**升阶换装的外形差异暂收敛为同一图**（D-01 三档独立设计仍为后续美术项），不改变运行时 tier 选择逻辑与 URL。
- 头像旧文件均为 256×256；新素材正常规格为 192×192（3 张 256×256），统一放大到 256×256 以保持既有头像尺寸契约。

## 3. 保留 / 跳过 / 缺口（如实登记）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| `hero_main` | **跳过（保留旧图）** | 其旧 `hero_main_t1/t2/t3.webp` 实测已是 1024×1536 RGBA（129/220/241 KB）新产线三阶，保留不覆盖；`art/.../batch_02/hero_main` 的升级图因此未使用 |
| `hero_main_female` | **缺口（无升级素材）** | public 有 `hero_main_female_t1.webp`（680×1024，152 KB），素材库无对应升级目录，保留旧 t1 并在此登记缺口 |
| `protag_*` ×10 | 未接入 | `protag_female_bubai`、`protag_female_lingfa`、`protag_female_luanshi`、`protag_female_shenling`、`protag_male_bubai`、`protag_male_lingfa`、`protag_male_luanshi`、`protag_male_luanshi_black`、`protag_male_shenling`、`protag_male_shenling_black` —— 主角男女 4 职业与封神暗黑形态，不在 public 索引内，留给 R3-C 主角形态/后续接入 |
| `batch_01_pilot/*`（含 `zhaoyun_2d`） | 未接入 | pilot 产物，不在 public 索引内 |

## 4. 验证

```powershell
# 实测命令（worktree 内执行）
python scripts/art/replace-wave-r3d-2d-hero-art.py --art-root E:\google\workspace\js\art --workers=12
# → replaced=394 before=148.56MB after=148.56MB（首次统计受残留影响）→ 报告 bytesBefore 已用 git HEAD LFS 原始对象重算为 65.84MB

python scripts/art/replace-wave-r3d-2d-hero-art.py --dry-run --art-root E:\google\workspace\js\art
# → public heroes=396 sources=395 eligible=394 skip=['hero_main'] publicWithoutSource=['hero_main_female'] sourceNotInPublic=[]

pnpm --filter @js/client exec vitest run src/__tests__/hero-visuals.test.ts \
  src/__tests__/hero-visual-pipeline.test.ts src/__tests__/hero-showcase.test.tsx \
  src/__tests__/wave-r3d-hero-rig.test.ts src/__tests__/ui-modernization-guard.test.ts
# → 5 files / 44 tests passed

pnpm --filter @js/client typecheck   # → exit 0
```

- 逐文件校验：1576 个输出全部 `Image.verify/load` 成功、格式 WEBP；立绘 1182 张均为 (1024,1536) RGBA；头像 394 张均为 (256,256) RGB。
- 特殊文件未改动：`hero_main_t1/t2/t3.webp`、`hero_main_female_t1.webp`、`avatars/hero_main.webp`、`avatars/hero_main_female.webp` 的 mtime 保持原值。
- `git status`：`apps/client/public/anime-heroes` 恰好 1576 个已跟踪文件被修改（走既有 LFS 规则，提交后由 LFS 存储）。

## 5. 体积与风险

1. **体积净增 +82.72 MB**（65.84 → 148.56 MB，public 的 anime-heroes 立绘/头像库），主因：旧图多为低清小图，新图为 1024×1536 全量三档写入。若移动端包体预算吃紧，可选项（未执行，待决策）：三档保持同图但后两档降到 768×1152；或立绘 q78（单张约再省 10%）；或引入按需加载/CDN。
2. **三档同图**：升阶视觉差异暂未体现，属 D-01 独立三档设计的后续项。
3. **hero_main_female 缺口**：需要补产 1 套升级立绘后重跑脚本即可（脚本自动纳入 `publicWithoutSource` 消除缺口）。
4. **后台命令阻塞记录**：还原旧文件时 `git checkout -- apps/client/public/anime-heroes` 被 CC Safety Net 拦截，未重试该形式；改用 git LFS 原始对象读取基线体积完成统计，无需还原。

## 6. 脚本用法速查

```powershell
python scripts/art/replace-wave-r3d-2d-hero-art.py --art-root E:\google\workspace\js\art [--dry-run] [--workers=12]
        [--quality=80] [--avatar-quality=88] [--only=hero_gen_1201] [--report=docs/art/wave-r3d-2d-replacement-report.json]
```

- 幂等：可重复运行；只覆盖 `eligible` 集（public 现存且非 `SKIP_HERO_IDS`）。
- 原子写：每文件 `.tmp` → `os.replace`；并行安全（临时文件名带 pid）。
- 注意：`bytesBefore` 在非干跑重新计算时会读取已被覆盖的文件，历史基线以 git HEAD（LFS 对象）为准；正式报告已按该口径修正。
