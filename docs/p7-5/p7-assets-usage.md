# B0-3: `p7-assets.ts` 导出 × 非测试调用方矩阵

| 导出项 | 类型 | 非测试调用数 | 调用点 | 处置建议 |
|---|---|---:|---|---|
| `P7_ASSET_COUNTS` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7_SKILL_ICON_COUNT` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `ClassicBgmKey` | type | 2 | apps/client/src/audio/AudioManager.ts:12<br>apps/client/src/audio/AudioManager.ts:515 | 已接线 |
| `P7_CLASSIC_BGM_TRACKS` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7AssetResolution` | interface | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7_CHAPTER_SLUGS` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7ChapterSlug` | type | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `DEFAULT_CHAPTER_SLUG` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7_BUILDING_IDS` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `DEFAULT_BUILDING_ID` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `P7_ITEM_IDS` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `DEFAULT_ITEM_ID` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `DEFAULT_SKILL_ID` | const | 0 | — | 内部/导出类型常量（随函数接线保留） |
| `resolveChapterMap` | function | 0 | — | 已标注 @planned（对应 URL 函数已接线） |
| `getChapterMapUrl` | function | 2 | apps/client/src/ui/panels/campaign/StageDetailPane.tsx:4<br>apps/client/src/ui/panels/campaign/StageDetailPane.tsx:54 | 已接线 |
| `resolveSkillIcon` | function | 0 | — | 已标注 @planned（对应 URL 函数已接线） |
| `getSkillIconUrl` | function | 2 | apps/client/src/ui/panels/HeroStagePanel.tsx:33<br>apps/client/src/ui/panels/HeroStagePanel.tsx:581 | 已接线 |
| `resolveBuildingIcon` | function | 0 | — | 已标注 @planned（对应 URL 函数已接线） |
| `getBuildingIconUrl` | function | 2 | apps/client/src/ui/panels/BuildingModal.tsx:22<br>apps/client/src/ui/panels/BuildingModal.tsx:200 | 已接线 |
| `resolveItemIcon` | function | 0 | — | 已标注 @planned（对应 URL 函数已接线） |
| `getItemIconUrl` | function | 2 | apps/client/src/ui/panels/EquipmentPanel.tsx:7<br>apps/client/src/ui/panels/EquipmentPanel.tsx:42 | 已接线 |
| `getClassicBgmUrl` | function | 2 | apps/client/src/audio/AudioManager.ts:12<br>apps/client/src/audio/AudioManager.ts:516 | 已接线 |
