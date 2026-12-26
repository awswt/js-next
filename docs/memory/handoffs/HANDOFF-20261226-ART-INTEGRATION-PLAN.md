# Handoff: 《将神重制版 (js-next)》已升级美术资源接入改造计划

- **Written At**: 2026-12-26 12:43:05 +08:00
- **Note to Next Agent**: Every claim, file path, git status, service state, and asset count below was verified directly on disk at the timestamp above, and may have moved on since. Always re-check git status, running services, and file timestamps before modifying anything.

## 1. Goal of the Next Session

Move from **asset production** (now largely complete in `E:\google\workspace\js\art\unified_upgrade_runs\`, 16 batches / 1,494 audited items) to **in-game integration** inside `E:\google\workspace\js\js-next\`, closing the art/audio/3D gaps identified in `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` (primarily Chapters **43, 78, 79, 80, 81**, plus 3D visual readiness for Chapter **23**).

Per the project decision recorded in the diff report, **art/resource base integration comes before Wave R1–R4 gameplay parity fixes**.

## 2. Authoritative References (Read Instead of Duplicating)

- Gameplay & asset parity diff report (81 chapters): `E:\google\workspace\js\js-next\docs\FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`
- Unified art upgrade plan (currently v2.1.0; tracks batch history & conventions): `E:\google\workspace\js\js-next\docs\art\UNIFIED_ART_UPGRADE_PLAN.md`
- Cross-session memory store (check before asking repeated questions): `C:\Users\Administrator\.gemini\config\plugins\agy-memory\memory\MEMORY.md`
- Full upgraded VFX catalog index (780 entries, currently 0 code references): `E:\google\workspace\js\js-next\apps\client\src\scenes\battle\vfx\batch-vfx-catalog.generated.json`
- Active core VFX manifest (34 GLBs / 45 slots): `E:\google\workspace\js\js-next\apps\client\src\scenes\battle\vfx\original-vfx-pro.generated.json`

## 3. Current Verified Baseline (What Was Done in This Session)

### Completed & Ready on Disk
1. **UI Redesign 28 Assets (`ui_redesign_v2`)**:
   - Fixed `E:\google\workspace\js\tools_art\ui_redesign\pipeline.py` (keep best QA candidate instead of overwriting with last retry) and `E:\google\workspace\js\art\ui_redesign_v2\prompts.json` (relaxed `minFg` on 9 small black-bg props; removed `refId` from `login_near`, `mall_hero_near`, `recruit_near_frame` which all passed first try with 0%–2.99% center occlusion).
   - Published **28/28** WebPs (`1,356.8 KB`, `qaPass=28/28`) to `E:\google\workspace\js\js-next\apps\client\public\assets\ui\redesign\`. All 28 filenames are already referenced in `apps/client/src`.
2. **Game Icon Gap Fill (296 Icons, 0 Failures)**:
   - Created `E:\google\workspace\js\tools_art\unified_upgrade\run_icon_upgrade_batch.py` (skips P9.5 SHA-locked 32 icons, P8.5 upgraded 394 items, and locked silhouette `building0`). Lowered poll sleep in `comfy_client.py` to `0.25s`.
   - Synced to `apps/client/public/assets/p7/` at original dimensions (original backups in `art/unified_upgrade_runs/_p7_icon_backup/`):
     - `batch_08a_skill_icons`: 121/121 (`128x128`, `+186.8 KB`)
     - `batch_08b_building_icons`: 60/60 (`128x128`, `+26.3 KB`; `building0` kept untouched)
     - `batch_08c_remaining_item_icons`: 115/115 (rounded card remaster, `-12.6 KB`)
     - Combined delta for all 296 icons: **`+200.5 KB`**.
3. **VFX White Proxy & Blender 5.3 Node-Teleport Root Fixes (All 780 VFX Sets Clean)**:
   - Created `E:\google\workspace\js\tools_art\unified_upgrade\repair_shifted_vfx_glbs.py`: losslessly replaced 2x textures onto `original.glb` for all **67** VFX/scene GLBs affected by Blender 5.3 node-teleport (`9.5m`–`1,796,757m`) or synthesized `DefaultMaterial*`. Re-scan confirmed `fixed=0 failed=0`. Confirmed **0 overlap** with `js-next` core 34 synced GLBs.
   - Updated both `E:\google\workspace\js\tools_art\unified_upgrade\gallery.html` and `E:\google\workspace\js\js-next\apps\client\src\scenes\battle\vfx\UnityVfxRuntime.ts`:
     - Hide untextured `!matName`, `DefaultMaterial*`, `*-Default`, proxy bones, and missing-texture `alphatest|cutout` meshes.
     - Only prefer `visibleSkinned` over `nonCamMeshes` for bounding boxes when `skinDim >= allDim * 0.15` (fixes `chapter_huaguoshan` where 3 `0.003m` `yanzi` birds scaled the whole 73m island off-screen).
4. **Gallery Pagination & GPU Protection**:
   - `gallery.html` now paginates **all 16 batches (1,494 items)** at top & bottom (`4/6/10/20/40`, default `6`, persisted in `localStorage`, jump-to-page input, global search across all batches, and configurable `3D 并发` `1/2/4`, default `2`).
5. **Verified Passing Checks**:
   - `pnpm --filter @js/client typecheck` -> PASS
   - `pnpm --filter @js/client test` -> 58/58 files, 327/327 passed (before the last +1 test; `vfx-resilience.test.ts` later ran **7/7 passed**)
   - `pnpm --filter @js/client build` -> PASS
   - Live Gallery `http://127.0.0.1:8765` -> 16 batches, 1,494 items, 0 console errors, 0 HTTP >= 400.

### Uncommitted / Pending State
- `js-next` working tree (`main`) has **uncommitted changes**:
  - 296 modified WebPs under `apps/client/public/assets/p7/{skills,buildings,items}/`
  - New untracked dir `apps/client/public/assets/ui/redesign/` (28 WebPs + `manifest.json`)
  - Modified `apps/client/src/scenes/battle/vfx/UnityVfxRuntime.ts`, `apps/client/src/__tests__/vfx-resilience.test.ts`, and prior VFX integration files (`OriginalFxProPlayer.ts`, `BattleVfxLayer.tsx`, `original-vfx-pro.generated.json`, `batch-vfx-catalog.generated.json`, `public/assets/vfx/upgraded_pro/`, `public/assets/vfx/upgraded_particles/`)
  - `docs/art/UNIFIED_ART_UPGRADE_PLAN.md` (v2.1.0 appended)
  - Note: There are also unrelated doc cleanup changes in the working tree from before this session — **do not blindly stage everything**.
- **Not yet done**: Android Debug APK rebuild (`apps/client/scripts/run-android-gradle.mjs assembleDebug`) and MuMu 12 real-device visual verification of the new 28 UI images, 296 icons, and `UnityVfxRuntime.ts`.
- **Services left online**: ComfyUI `http://127.0.0.1:8188`, Gallery `http://127.0.0.1:8765`.
- **Known minor gallery note**: `chapter_biyougong2` tall vertical column is authentic original geometry (339m `Layer7` / 300m `Layer10` / 696m `chentangguan_hai`); `capital_all` contains huge sky/UI planes so default camera sits close.

## 4. Verified Unintegrated Asset Gap (js-next vs. unified_upgrade_runs)

| Domain | Diff Report Ch. | Currently in `js-next` | Already Ready Outside `js-next` |
|---|---|---|---|
| Heroes 3D + 2D portraits/avatars | Ch. 81 | `models/heroes/` = **397 old 15-bone GLBs** (`172.41 MB`, from `tools_3d/raw_glb/`); `public/anime-heroes/` old 2D | `batch_02_female_heroes` (49), `batch_02b_protagonist_forms` (10), `batch_03_male_heroes` (346) = **405 upgraded 36–47 bone sets + 1024x1536 portraits + 2x avatars** |
| Battle / Skill VFX | Ch. 80 | `vfx/upgraded_pro/` = **34 GLBs** (`14.20 MB`), `hero-vfx-profiles.ts` = 78 lines (17 hero signatures, ignores `_skillName`, `batch-vfx-catalog.generated.json` has **0 refs**) | **780 audited VFX sets** across 10 batches (`batch_01/02c/04/05a/05b/05c/06/07a/07b/07c`), 67 Blender-corrupted GLBs losslessly repaired |
| Battle Arenas / Campaign Scenes | Ch. 81 | `BattleStage.tsx` uses **1 single stone platform** for all 420 stages (only swaps `arenaMood` fog/bg colors) | `batch_05c` (23 `battle*` scenes) + `batch_07b` (64 `chapter_*` scenes) — **heavy (some 10–17 MB each), must optimize/lazy-load** |
| Capital 3D, FX Textures & Island Beasts | Ch. 43 (and Ch. 23 prep) | `models/capital/` = 6 GLBs (`2.04 MB`); `CapitalOriginalFxLayer.tsx:30-37` **mis-maps** dongtian/fengshentai/shangpu textures to barracks/recruit/bank; `CityEventNode.tsx:187` **hardcodes** `wolf_hd.glb` | `batch_07a_capital0_fx` (35 sets), `batch_04_beasts_and_opening` (26 beasts), `batch_07c_misc_groups_fx` (`spirit` 7 sets incl. 5 lossless dragons) |
| Legacy Battle SFX & BGM | Ch. 78–79 | `audio/bgm_v2` (10) + `audio/sfx_v2` (127) Python-synthesized; `cues.ts` never calls `resolveSkillSoundPaths` | `raw_assets/_legacy_audio/battle_sound/` (88 files), `bgm_campaign` (1), `bgm_capital` (1), `ui_sound` (3) |

## 5. Recommended Wave Plan for the Next Agent

Execute in order; ask user approval before large multi-file architectural edits or destructive replacements. **Do NOT dump 324MB+ of raw GLBs into git/APK** — use compression (`gltf-transform` Draco/meshopt + KTX2/WebP) and/or CDN/lazy loading!

- **Wave A0 — Commit Cleanly & Real-Device Baseline**:
  1. Split-stage and review current VFX + UI redesign + 296 icon changes (keep separate from unrelated prior doc edits).
  2. Run `pnpm --filter @js/client test` (full 58 files), `pnpm --filter @js/client typecheck`, `pnpm --filter @js/client build`.
  3. Build Debug APK via `apps/client/scripts/run-android-gradle.mjs assembleDebug` (mandatory wrapper; picks Adoptium JDK 21) and verify on MuMu 12 (`WebView 110`): 28 UI redesign images, new skill/building/item icons, and `UnityVfxRuntime.ts` particle playback.
- **Wave A1 — Capital FX Fix & Island Beast Upgrade (Ch. 43)**:
  1. Fix mismatched `BUILDING_FX_TEXTURES` in `apps/client/src/scenes/capital/CapitalOriginalFxLayer.tsx:30-37` and swap/upgrade particles from `batch_07a_capital0_fx` (filter sky/UI mega-planes before mounting `capital_all`).
  2. Replace hardcoded `wolf_hd.glb` in `apps/client/src/scenes/capital/CityEventNode.tsx:187` with curated beasts from `batch_04_beasts_and_opening` (compressed to fit APK budget).
  3. Fix `BuildingModal.tsx:47` / `ModalHost.tsx` `initialTab: 'workshop'` legacy redirect if touching capital UI.
- **Wave A2 — Skill-Level VFX Catalog Wiring (Ch. 80)**:
  1. Wire `batch-vfx-catalog.generated.json` into `OriginalFxProPlayer.ts` & `hero-vfx-profiles.ts` so lookups honor `_skillName` / `skill_animations` instead of only 17 hero fallbacks.
  2. Integrate in tiers: Tier 1 `batch_02c` (35 protagonist forms), Tier 2 `batch_04` (40 beast/opening ults), Tier 3 key hero skills from `batch_05a`/`batch_06`.
  3. Use `tools_art/unified_upgrade/sync_vfx_to_js_next.py` (supports `--all` for external static/CDN hosting) with strict `dispose()` and DrawCall budgets.
- **Wave A3 — 3D Battle Arenas & Spirit Mount Points (Ch. 81 & Ch. 23 Prep)**:
  1. Replace single-platform fallback in `BattleStage.tsx` with chapter-grouped optimized arenas from `batch_05c` (`battle*`, 23) and `batch_07b` (`chapter_*`, 64). **Mandatory**: decimate/compress/lazy-load externally (raw upgraded campaign scenes hit 10–17 MB each; keep APK lean).
  2. Expose spirit mount slot in `BattleStage.tsx` wired to `batch_04` beasts & `batch_07c` lossless dragons (ready for Wave R2 `spiritActions` backend payload).
- **Wave A4 — 36–47 Bone Hero GLBs, New 2D Portraits & Original Audio SFX (Ch. 81, 78–79)**:
  1. Prototype bone/animation contract mapping on 3 pilot heroes (`zhaoyun`, `diaochan`, `caocao`) comparing old 15-bone `hero3d-animator.ts` clips vs. `batch_02/02b/03` 36–47 bone clips.
  2. Compress via `gltf-transform` (check size vs current `172.41 MB` baseline!) before replacing `models/heroes/` and regenerating `models-manifest.json`. Sync upgraded `1024x1536` portraits + 2x avatars into `public/anime-heroes/` (preserving `p9-ui-icons.test.ts` SHA locks!).
  3. Wire `resolveSkillSoundPaths` in `cues.ts` to activate the 88 original battle SFX in `raw_assets/_legacy_audio/battle_sound/`, and design VO channel stub for Ch. 78.
- **Wave A5 — Performance, Build & QA Gate**:
  1. Keep `CapitalScene` / `BattleStage` `DrawCall <= 80`, verify Chrome 110 WebView CSS/WebGL compatibility, verify APK size delta stays controlled, pass full `pnpm -r typecheck`, `pnpm --filter @js/client test`, `pnpm --filter @js/client build`, and `assembleDebug`.

## 6. Hard Guardrails (Must Not Break)

- **Never modify `raw_assets/`**.
- **Do NOT overwrite the 32 P9.5 UI icons** in `public/assets/ui/{gameplay,spirits,formations,icons}/` — `apps/client/src/__tests__/p9-ui-icons.test.ts` enforces exact SHA-256 and original pixel dimensions.
- **Do NOT use `transition-all`** and keep Chrome 110 WebView compatibility (`webview-css-compat.test.ts`).
- **Mandatory Android build command**: `node apps/client/scripts/run-android-gradle.mjs assembleDebug` (avoids GraalVM jlink failure).
- **No unredacted secrets / credentials / `.env` / `.db` committed**. Note: `js-next/.gitignore` permits `!apps/client/public/assets/**/*.glb`, so verify total asset size before staging GLBs.
- **Python env split**: `tools_3d\.venv3d\Scripts\python.exe` has `cv2/numpy/PIL/rembg`; `E:\google\workspace\js\.venv\Scripts\python.exe` has `UnityPy`; system `python` has `PIL` (no numpy).
- **Gallery server (`8765`) & ComfyUI (`8188`)**: leave running unless asked to stop; coordinate GPU runs via `tools_3d/.gpu_3d.lock`.

## 7. Suggested Skills for the Next Agent

Call the Skill tool for the relevant ones as each wave begins:
- `threejs-asset-pipeline` — for `gltf-transform` compression (Draco/meshopt/WebP/KTX2) and validating hero/scene GLBs before replacing `models/heroes/` or loading campaign scenes.
- `threejs-gltf-loading` — for loading 36–47 bone GLBs, `AnimationMixer` clip cross-fading, and `SkeletonUtils` cloning when upgrading `hero3d-animator.ts`.
- `threejs-performance` — for keeping `CapitalScene` and `BattleStage` `DrawCall <= 80`, instancing, and lazy disposal of 780 VFX sets.
- `threejs-debug-profiler` — if WebView 110 / MuMu 12 hits shader stalls, blackouts, context loss, or texture memory spikes.
- `threejs-qa-release` — for production build checks, APK bundle audit, and visual regression verification in Wave A0/A5.
- `audio-design` — when wiring the 88 original SFX and designing the VO bus in Wave A4 (Ch. 78–79).
- `threejs-aaa-vfx-builder` — if tuning HDR/soft-particle blending after expanding Wave A2 VFX coverage.
