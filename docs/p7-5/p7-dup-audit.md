# B0-2: Skills 重名审计与主键 ADR

- extracted/skills.json 重名组数：**122**（涉及 163 条多余行）
- seed/skills.json 当前重名组数：**271**（涉及 358 条多余行）

## Seed 侧全部 271 组重名明细

| 技能名 | 出现次数 | IDs | 分类 | 理由 |
|---|---:|---|---|---|
| 七进七出 | 2 | `skill_zhaoyun_ult, skill_2723` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 百步穿杨 | 3 | `skill_huangzhong_normal, skill_gen_ult_73, skill_2013` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 乾坤圈 | 3 | `skill_gen_ult_2, skill_2453, skill_11002` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金缚之术 | 4 | `skill_gen_ult_3, skill_gen_ult_88, skill_gen_ult_1111, skill_2103` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 吴钩双剑 | 3 | `skill_gen_ult_4, skill_2347, skill_10721` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 背水一战 | 2 | `skill_gen_ult_5, skill_2235` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 战栗怒吼 | 4 | `skill_gen_ult_6, skill_gen_ult_40, skill_gen_ult_80, skill_2032` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 振奋号令 | 3 | `skill_gen_ult_7, skill_gen_ult_26, skill_2031` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 爆裂弹 | 4 | `skill_gen_ult_8, skill_gen_ult_55, skill_gen_ult_92, skill_2017` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 暴烈疾风 | 4 | `skill_gen_ult_9, skill_gen_ult_98, skill_gen_ult_1104, skill_2018` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 雷霆万钧 | 2 | `skill_gen_ult_14, skill_2358` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 九转玄功 | 2 | `skill_gen_ult_15, skill_2242` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 乱舞连击 | 3 | `skill_gen_ult_16, skill_gen_ult_1107, skill_2010` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 地行奇袭 | 2 | `skill_gen_ult_17, skill_2434` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天神变·太岁 | 2 | `skill_gen_ult_18, skill_2440` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 阴阳镜 | 2 | `skill_gen_ult_19, skill_2435` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金刚守护 | 5 | `skill_gen_ult_20, skill_gen_ult_38, skill_gen_ult_70, skill_gen_ult_1201, skill_2027` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 长驱直入 | 3 | `skill_gen_ult_21, skill_gen_ult_1105, skill_2005` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 万物复苏 | 3 | `skill_gen_ult_22, skill_2024, skill_8022` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 毒蛊术 | 5 | `skill_gen_ult_23, skill_gen_ult_56, skill_gen_ult_116, skill_2021, skill_11124` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 釜底抽薪 | 3 | `skill_gen_ult_24, skill_gen_ult_155, skill_2007` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 疾风迅雷 | 2 | `skill_gen_ult_25, skill_2241` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 火龙标 | 2 | `skill_gen_ult_27, skill_2102` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 万箭齐发 | 3 | `skill_gen_ult_28, skill_gen_ult_1112, skill_2055` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 狂乱射击 | 2 | `skill_gen_ult_29, skill_2014` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 百战不殆 | 5 | `skill_gen_ult_30, skill_gen_ult_51, skill_gen_ult_104, skill_2106, skill_4005` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 泰山压顶 | 2 | `skill_gen_ult_31, skill_2237` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 破阵强袭 | 4 | `skill_gen_ult_32, skill_gen_ult_39, skill_gen_ult_1215, skill_2008` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 反客为主 | 4 | `skill_gen_ult_33, skill_gen_ult_74, skill_gen_ult_1216, skill_2112` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金光阵 | 2 | `skill_gen_ult_34, skill_2353` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 护法结界 | 3 | `skill_gen_ult_35, skill_gen_ult_97, skill_2026` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 重整旗鼓 | 2 | `skill_gen_ult_36, skill_2351` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五色神石 | 2 | `skill_gen_ult_37, skill_2457` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 横刀断江 | 4 | `skill_gen_ult_41, skill_gen_ult_59, skill_gen_ult_75, skill_2006` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 乾坤一掷 | 2 | `skill_gen_ult_42, skill_2004` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 吸血狂击 | 2 | `skill_gen_ult_43, skill_2046` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 灰飞烟灭 | 2 | `skill_gen_ult_44, skill_2033` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 起死回生 | 3 | `skill_gen_ult_45, skill_gen_ult_84, skill_2048` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金刚结界 | 5 | `skill_gen_ult_46, skill_gen_ult_103, skill_gen_ult_1109, skill_gen_ult_1113, skill_2025` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 三国无双 | 2 | `skill_gen_ult_47, skill_2022` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五色神光 | 2 | `skill_gen_ult_48, skill_2437` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天绝术 | 4 | `skill_gen_ult_49, skill_gen_ult_1108, skill_gen_ult_3014, skill_2019` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 狮吼威压 | 2 | `skill_gen_ult_50, skill_2037` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 毒血魔甲 | 2 | `skill_gen_ult_52, skill_2438` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 寒冰破 | 4 | `skill_gen_ult_53, skill_gen_ult_62, skill_gen_ult_1101, skill_2016` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 剧毒爆发 | 3 | `skill_gen_ult_54, skill_gen_ult_78, skill_2020` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 声东击西 | 2 | `skill_gen_ult_57, skill_2476` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 太阳神针 | 2 | `skill_gen_ult_58, skill_2481` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 夺魂灵珠 | 3 | `skill_gen_ult_60, skill_gen_ult_3004, skill_2547` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 王者征伐 | 2 | `skill_gen_ult_61, skill_2478` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 移花接木 | 2 | `skill_gen_ult_63, skill_2058` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 一骑当先 | 2 | `skill_gen_ult_71, skill_2009` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五雷轰顶 | 3 | `skill_gen_ult_72, skill_15, skill_2039` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 四海升平 | 2 | `skill_gen_ult_79, skill_2150` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 封印之术 | 2 | `skill_gen_ult_81, skill_2053` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 巨石压制 | 2 | `skill_gen_ult_82, skill_2205` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 祝融之怒 | 2 | `skill_gen_ult_85, skill_2052` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 净化之焰 | 2 | `skill_gen_ult_87, skill_2204` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 霸王连舞 | 2 | `skill_gen_ult_89, skill_2156` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 恐兽怒吼 | 2 | `skill_gen_ult_90, skill_2206` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 净化之雨 | 2 | `skill_gen_ult_91, skill_2151` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 夺命狙杀 | 3 | `skill_gen_ult_93, skill_gen_ult_1106, skill_2050` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天幻大法 | 2 | `skill_gen_ult_94, skill_2051` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 粉碎打击 | 2 | `skill_gen_ult_100, skill_2160` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 瞄准射击 | 3 | `skill_gen_ult_105, skill_gen_ult_1102, skill_2012` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 孤注一掷 | 2 | `skill_gen_ult_109, skill_2375` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 绝地反击 | 3 | `skill_gen_ult_112, skill_2162, skill_2382` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 剧毒箭雨 | 2 | `skill_gen_ult_113, skill_2040` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 仁义仁德 | 2 | `skill_gen_ult_115, skill_2796` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 稳如泰山 | 2 | `skill_gen_ult_153, skill_2202` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 蓄势待发 | 2 | `skill_gen_ult_154, skill_2003` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 猛虎下山 | 2 | `skill_gen_ult_157, skill_2210` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 黄泉鬼步 | 2 | `skill_gen_ult_158, skill_2169` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 削骨断筋 | 2 | `skill_gen_ult_197, skill_2373` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 星夜突袭 | 2 | `skill_gen_ult_198, skill_2383` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 散魔守护 | 2 | `skill_gen_ult_203, skill_2239` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 噬心咒符 | 2 | `skill_gen_ult_204, skill_2247` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 繁花铺道 | 2 | `skill_gen_ult_211, skill_2292` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 过关斩将 | 2 | `skill_gen_ult_212, skill_2325` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 狴犴狂啸 | 2 | `skill_gen_ult_214, skill_2285` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 万里雪飘 | 2 | `skill_gen_ult_217, skill_2283` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 青釭出鞘 | 2 | `skill_gen_ult_234, skill_2363` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 步步为营 | 2 | `skill_gen_ult_235, skill_2387` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 地动山摇 | 2 | `skill_gen_ult_236, skill_2377` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 兵粮寸断 | 2 | `skill_gen_ult_237, skill_2378` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 战神无双 | 3 | `skill_gen_ult_238, skill_2339, skill_2390` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 迅影突袭 | 2 | `skill_gen_ult_239, skill_2405` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天眼开 | 2 | `skill_gen_ult_247, skill_2470` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 砸扁你！ | 2 | `skill_gen_ult_248, skill_2483` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 含情脉脉 | 2 | `skill_gen_ult_250, skill_2485` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 浑水摸鱼 | 2 | `skill_gen_ult_273, skill_2527` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 乌甲护体 | 2 | `skill_gen_ult_274, skill_2530` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 九曲黄河阵 | 2 | `skill_gen_ult_275, skill_2531` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 混元金斗 | 3 | `skill_gen_ult_276, skill_2116, skill_2534` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 玉如意 | 2 | `skill_gen_ult_277, skill_2537` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 力拔千钧 | 4 | `skill_gen_ult_1103, skill_gen_ult_1118, skill_gen_ult_1218, skill_2001` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 番天印 | 2 | `skill_gen_ult_1110, skill_2119` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 九龙神火罩 | 2 | `skill_gen_ult_1114, skill_2120` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五行封禁 | 2 | `skill_gen_ult_1115, skill_2121` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 清净琉璃瓶 | 2 | `skill_gen_ult_1116, skill_2709` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 两乙净火 | 2 | `skill_gen_ult_1117, skill_2779` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 斩仙飞刃 | 2 | `skill_gen_ult_1119, skill_2711` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 灵锤轰击 | 2 | `skill_gen_ult_1204, skill_2815` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 狂血弑杀 | 2 | `skill_gen_ult_1205, skill_2816` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 朝天吼 | 2 | `skill_gen_ult_1206, skill_2613` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 定海珠 | 2 | `skill_gen_ult_1207, skill_2356` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 超·金蛟剪 | 2 | `skill_gen_ult_1208, skill_2657` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 仙音净化 | 2 | `skill_gen_ult_1209, skill_2614` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 化血神刀 | 2 | `skill_gen_ult_1210, skill_2124` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金盾甲 | 2 | `skill_gen_ult_1211, skill_2618` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 瘟疫扩散 | 2 | `skill_gen_ult_1214, skill_2474` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天道星惩 | 2 | `skill_gen_ult_1220, skill_2620` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 三境涅槃 | 2 | `skill_gen_ult_1228, skill_2831` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 究境涅槃 | 2 | `skill_gen_ult_1229, skill_2834` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 异风恶浪 | 2 | `skill_gen_ult_1230, skill_2838` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 魂飞魄散 | 2 | `skill_gen_ult_1231, skill_2841` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 处心积虑 | 2 | `skill_gen_ult_1232, skill_2850` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 寻踪觅迹 | 2 | `skill_gen_ult_1233, skill_2852` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 力挽狂澜 | 2 | `skill_gen_ult_1234, skill_2860` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 诛心小狱 | 2 | `skill_gen_ult_1235, skill_2866` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 诛心狱 | 2 | `skill_gen_ult_1236, skill_2874` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 回旋风暴 | 2 | `skill_gen_ult_1237, skill_2879` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 鬼神无双 | 2 | `skill_gen_ult_1239, skill_2889` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 三昧真火 | 2 | `skill_gen_ult_1241, skill_10620` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 御风界 | 2 | `skill_gen_ult_1243, skill_10711` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 皓月之辉 | 2 | `skill_gen_ult_1245, skill_10735` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 崩山落石 | 2 | `skill_gen_ult_1247, skill_10777` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 神射 | 4 | `skill_gen_ult_1248, skill_gen_ult_2035, skill_8003, skill_10785` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 倒马毒桩 | 2 | `skill_gen_ult_1249, skill_10801` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 超·青釭出鞘 | 2 | `skill_gen_ult_1250, skill_10810` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 四海生潮 | 2 | `skill_gen_ult_1251, skill_10838` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 莽荡冲击 | 2 | `skill_gen_ult_1252, skill_10851` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 冥狱冰寒 | 2 | `skill_gen_ult_1253, skill_10905` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 化险神机 | 2 | `skill_gen_ult_1254, skill_10932` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 瞬影断龙斩 | 2 | `skill_gen_ult_1255, skill_10946` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 妖灵噬体 | 2 | `skill_gen_ult_1256, skill_10968` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五光连射 | 2 | `skill_gen_ult_1257, skill_11010` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 破空封海 | 2 | `skill_gen_ult_1258, skill_11028` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 聚灵重击 | 2 | `skill_gen_ult_1259, skill_11061` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 紫电雷煌 | 2 | `skill_gen_ult_1260, skill_11073` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 贯通箭 | 2 | `skill_gen_ult_1261, skill_11099` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 莽牛突进 | 2 | `skill_gen_ult_1263, skill_11179` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 金刚伏魔铲 | 2 | `skill_gen_ult_1264, skill_11196` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 三昧神风 | 2 | `skill_gen_ult_1265, skill_11218` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 吃俺一棒 | 2 | `skill_gen_ult_1266, skill_11245` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 诛仙 | 2 | `skill_gen_ult_1267, skill_11258` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 黄金律 | 2 | `skill_gen_ult_1268, skill_11299` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 普渡涤尘 | 2 | `skill_gen_ult_1269, skill_11317` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 封神御世 | 2 | `skill_gen_ult_1270, skill_11332` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 天罡地灭 | 2 | `skill_gen_ult_1272, skill_11359` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 荡魔九天 | 2 | `skill_gen_ult_1273, skill_11378` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 征伐战鼓 | 2 | `skill_gen_ult_1274, skill_11387` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 焚天炽焱 | 2 | `skill_gen_ult_1275, skill_11405` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 十方救苦 | 2 | `skill_gen_ult_1276, skill_11419` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 吃俺一棒·伪 | 2 | `skill_gen_ult_1277, skill_11442` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 黑风咆哮 | 2 | `skill_gen_ult_1278, skill_11447` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 人种袋 | 2 | `skill_gen_ult_1279, skill_11462` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 噬魂斩 | 2 | `skill_gen_ult_1280, skill_11473` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 五谷丰登 | 2 | `skill_gen_ult_1281, skill_11483` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 时不我待 | 2 | `skill_gen_ult_1282, skill_11494` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 九鸣裂穹 | 2 | `skill_gen_ult_1283, skill_11502` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 干戚不屈 | 2 | `skill_gen_ult_1284, skill_11506` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 怒浪滔天 | 2 | `skill_gen_ult_1285, skill_11516` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 九霄雷诛 | 2 | `skill_gen_ult_1286, skill_11530` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 猛龙无双 | 3 | `skill_gen_ult_2033, skill_8001, skill_8002` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 圣·过关斩将 | 2 | `skill_gen_ult_2034, skill_2921` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 山崩 | 2 | `skill_gen_ult_3001, skill_2543` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 海啸 | 2 | `skill_gen_ult_3002, skill_2545` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 如意金箍棒 | 2 | `skill_gen_ult_3007, skill_2829` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 穿心刺 | 2 | `skill_gen_ult_3008, skill_2846` | 手写/武将项 + raw 变体共存 | 手写/武将主键只读保留，raw 同名技能以 skill_<rawId> 隔离共存 |
| 偷袭攻击 | 2 | `skill_2, skill_1003` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 二连射 | 3 | `skill_5, skill_1006, skill_10787` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 横扫千军 | 3 | `skill_12, skill_2189, skill_5003` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 穿刺射击 | 2 | `skill_1011, skill_2149` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 法术冲击 | 4 | `skill_1017, skill_8006, skill_11117, skill_11134` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 全军鼓舞 | 4 | `skill_1041, skill_3001, skill_3167, skill_10773` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 固定伤害 | 3 | `skill_1042, skill_10771, skill_10772` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 大鼓舞 | 2 | `skill_1061, skill_1154` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 净化鼓舞 | 5 | `skill_1097, skill_3422, skill_7137, skill_11112, skill_11234` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 赵云普攻 | 2 | `skill_1104, skill_1106` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神杨戬普攻 | 2 | `skill_1117, skill_9024` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 连续射击 | 2 | `skill_2011, skill_4001` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 自伤 | 2 | `skill_2030, skill_7035` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 毁天灭地 | 4 | `skill_2054, skill_2129, skill_2130, skill_3041` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破阵一击 | 2 | `skill_2147, skill_5001` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 封魂斩 | 2 | `skill_2148, skill_5005` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 铁壁守护 | 2 | `skill_2175, skill_5014` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 流星箭雨 | 2 | `skill_2176, skill_5019` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 流星2 | 2 | `skill_2177, skill_5020` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 流星3 | 2 | `skill_2178, skill_5021` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 直捣黄龙 | 2 | `skill_2188, skill_5004` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神盾护体 | 3 | `skill_2190, skill_5006, skill_10991` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 光神箭 | 2 | `skill_2192, skill_5016` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 夺魂闪 | 2 | `skill_2193, skill_5011` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 震天猛击 | 2 | `skill_2194, skill_5009` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 飞羽箭 | 2 | `skill_2195, skill_5017` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 赤炎爆 | 2 | `skill_2196, skill_5023` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 不败剑阵 | 2 | `skill_2197, skill_5013` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 追魂箭 | 2 | `skill_2198, skill_5018` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 冰凝咒 | 2 | `skill_2199, skill_5024` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 三神合一 | 2 | `skill_2200, skill_5025` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 青釭出鞘2 | 5 | `skill_2364, skill_8012, skill_10811, skill_10821, skill_10827` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 顺手牵羊 | 2 | `skill_2392, skill_2790` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 法宝风暴 | 2 | `skill_2454, skill_7139` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 法宝风暴2 | 2 | `skill_2455, skill_7140` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 法宝风暴3 | 2 | `skill_2456, skill_7141` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破浪斩 | 2 | `skill_2462, skill_5026` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破浪斩2 | 2 | `skill_2463, skill_5027` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 逆转乾坤 | 3 | `skill_2464, skill_5028, skill_10717` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 崩裂箭 | 2 | `skill_2466, skill_5030` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 崩裂箭爆炸 | 2 | `skill_2467, skill_5031` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 裂空破 | 2 | `skill_2468, skill_5032` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 裂空破DOT | 2 | `skill_2469, skill_5034` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 气吞天下 | 2 | `skill_2571, skill_11140` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 幻像 | 11 | `skill_2578, skill_2579, skill_2580, skill_2581, skill_2582, skill_2583, skill_2584, skill_2585, skill_2586, skill_2587, skill_2588` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·长驱直入 | 2 | `skill_2739, skill_10052` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·横刀断江 | 2 | `skill_2740, skill_10061` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·瞄准射击 | 2 | `skill_2741, skill_10023` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·百步穿杨 | 2 | `skill_2742, skill_10035` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·五雷轰顶 | 2 | `skill_2748, skill_10127` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 超·鬼神无双 | 2 | `skill_2916, skill_2917` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·处心积虑 | 2 | `skill_2924, skill_2925` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 毁灭波动 | 2 | `skill_3002, skill_3011` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 再生神术 | 2 | `skill_3003, skill_3091` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 战意高扬 | 2 | `skill_3004, skill_3164` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破坏波动 | 2 | `skill_3005, skill_3061` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 飞沙走石 | 2 | `skill_3031, skill_11176` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 超神龙缚·贰2 | 2 | `skill_3183, skill_3185` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·伍 | 2 | `skill_3372, skill_3373` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·陆 | 2 | `skill_3374, skill_3375` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·柒 | 2 | `skill_3376, skill_3377` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·捌 | 3 | `skill_3378, skill_3379, skill_3380` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·玖 | 3 | `skill_3381, skill_3382, skill_3383` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 破胆·拾 | 3 | `skill_3384, skill_3385, skill_3386` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·伍 | 2 | `skill_3391, skill_3392` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·陆 | 2 | `skill_3393, skill_3394` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·柒 | 2 | `skill_3395, skill_3396` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·捌 | 3 | `skill_3397, skill_3398, skill_3399` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·玖 | 3 | `skill_3400, skill_3401, skill_3402` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 禁锢·拾 | 3 | `skill_3403, skill_3404, skill_3405` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 自伤中毒 | 2 | `skill_7029, skill_7031` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 纪名免伤 | 2 | `skill_7123, skill_7124` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 六司 | 2 | `skill_7125, skill_7131` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 超·六司 | 2 | `skill_7126, skill_7132` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·六司 | 2 | `skill_7127, skill_7133` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 终·六司 | 2 | `skill_7128, skill_7134` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·六司 | 2 | `skill_7129, skill_7135` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·六司 | 2 | `skill_7130, skill_7136` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 横扫 | 2 | `skill_8005, skill_11242` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·青釭出鞘 | 2 | `skill_8011, skill_10826` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·双龙连舞2 | 2 | `skill_8014, skill_10829` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·双龙连舞3 | 2 | `skill_8015, skill_10830` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·双龙连舞 | 2 | `skill_8016, skill_10831` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 易伤 | 2 | `skill_9007, skill_11039` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·金缚之术 | 2 | `skill_9021, skill_10145` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·黑鹰强袭2 | 2 | `skill_10441, skill_10442` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·黑鹰强袭2 | 3 | `skill_10444, skill_10445, skill_10446` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 超·吴钩双剑 | 2 | `skill_10524, skill_10724` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 究·吴钩双剑 | 2 | `skill_10526, skill_10727` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·吴钩双剑 | 2 | `skill_10528, skill_10730` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 登场物法阻挡 | 2 | `skill_10779, skill_10780` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 子龙·凶普攻 | 2 | `skill_10816, skill_10818` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 极·南岳 | 2 | `skill_10900, skill_10901` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 全军驱散 | 2 | `skill_10990, skill_11316` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 真炎覆灭 | 2 | `skill_10999, skill_11000` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 御盾重击 | 2 | `skill_11143, skill_11144` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·房 | 2 | `skill_11354, skill_11355` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神·焚天炽焱 | 2 | `skill_11411, skill_11430` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 神木净水 | 2 | `skill_11426, skill_11427` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 雨露均沾-十字驱散 | 2 | `skill_11428, skill_11429` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |
| 黑风回复 | 2 | `skill_11455, skill_11456` | raw 同名不同 ID 变体 | 原版表多段/多阶同名技能，按 rawId 独立保留不互相覆盖 |

## Extracted 侧重名抽样（Top 25）

| 技能名 | 出现次数 | IDs | 类型/倍率差异 | 分类 |
|---|---:|---|---|---|
| 偷袭攻击 | 2 | `skill_2, skill_1003` | type=NORMAL,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 二连射 | 3 | `skill_5, skill_1006, skill_10787` | type=NORMAL,dmg=- / type=NORMAL,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 横扫千军 | 3 | `skill_12, skill_2189, skill_5003` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 五雷轰顶 | 2 | `skill_15, skill_2039` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 鼓舞 | 2 | `skill_1010, skill_1074` | type=PASSIVE,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 穿刺射击 | 2 | `skill_1011, skill_2149` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 法术冲击 | 4 | `skill_1017, skill_8006, skill_11117, skill_11134` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 全军鼓舞 | 5 | `skill_1041, skill_2126, skill_3001, skill_3167, skill_10773` | type=NORMAL,dmg=- / type=PASSIVE,dmg=- / type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 固定伤害 | 3 | `skill_1042, skill_10771, skill_10772` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 大鼓舞 | 2 | `skill_1061, skill_1154` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 净化鼓舞 | 5 | `skill_1097, skill_3422, skill_7137, skill_11112, skill_11234` | type=NORMAL,dmg=- / type=ULTIMATE,dmg=- / type=NORMAL,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 赵云普攻 | 2 | `skill_1104, skill_1106` | type=NORMAL,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 神杨戬普攻 | 2 | `skill_1117, skill_9024` | type=NORMAL,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 连续射击 | 2 | `skill_2011, skill_4001` | type=ULTIMATE,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 毒蛊术 | 2 | `skill_2021, skill_11124` | type=ULTIMATE,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 万物复苏 | 2 | `skill_2024, skill_8022` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 自伤 | 2 | `skill_2030, skill_7035` | type=PASSIVE,dmg=- / type=PASSIVE,dmg=- | 同名不同 ID 变体 |
| 毁天灭地 | 4 | `skill_2054, skill_2129, skill_2130, skill_3041` | type=ULTIMATE,dmg=- / type=PASSIVE,dmg=- / type=PASSIVE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 百战不殆 | 2 | `skill_2106, skill_4005` | type=ULTIMATE,dmg=- / type=NORMAL,dmg=- | 同名不同 ID 变体 |
| 混元金斗 | 2 | `skill_2116, skill_2534` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 破阵一击 | 2 | `skill_2147, skill_5001` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 封魂斩 | 2 | `skill_2148, skill_5005` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 绝地反击 | 2 | `skill_2162, skill_2382` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 铁壁守护 | 2 | `skill_2175, skill_5014` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |
| 流星箭雨 | 2 | `skill_2176, skill_5019` | type=ULTIMATE,dmg=- / type=ULTIMATE,dmg=- | 同名不同 ID 变体 |

## ADR-001: Skills 扩量主键决策

- **决策**：扩量脚本严格使用 **`rawId`（即 `skill_<rawId>`）** 作为唯一 upsert 主键；既有手写条目（`skill_main_*`、`skill_<heroSlug>_*`、`skill_gen_ult_*`）保持原主键只读保护、永不覆盖。
- **否定方案**：禁用 `name`（122 组重名会覆盖变体）与 `(name, tier)`（raw 表无 `tier`/`level` 字段）。
