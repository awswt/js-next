# B0-1: Extracted ↔ Seed 差异盘点报告（只读）

- 生成时间：2026-12-20T07:50:34.205Z
- 名称归一化规则：`trim + fullwidth-to-halfwidth + toLowerCase()`
- 395 武将引用技能完整性：共引用 **415** 个唯一技能 ID，缺失 **0** 个。

| 系统 | extracted 行 | extracted 唯一名 | seed 行 | seed 唯一名 | 重合 | extracted-only | seed-only | 覆盖率 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| skills | 3165 | 3002 | 3307 | 2949 | 2747 | 255 | 202 | 91.5% |
| heroes (extracted 31 sample vs seed 395) | 31 | 31 | 395 | 395 | 25 | 6 | 370 | 80.6% |
| buildings | 6 | 6 | 6 | 6 | 0 | 6 | 6 | 0% |
| star_spirits | 24 | 24 | 202 | 202 | 24 | 0 | 178 | 100% |
| tech_tree | 34 | 34 | 41 | 41 | 34 | 0 | 7 | 100% |
| items | 64 | 64 | 78 | 78 | 64 | 0 | 14 | 100% |
