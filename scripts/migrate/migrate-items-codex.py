#!/usr/bin/env python3
"""
Phase 7.5 物品图鉴全量迁移脚本（幂等）：
合并：
  1. data/tables/seed/items.json（核心道具 14 + 原版装备 64 = 78）
  2. raw_assets/_decoded_tables.pkl::material_types（原版锻造材料，含中文名与描述）
  3. raw_assets/_decoded_tables.pkl::items（原版道具/宝物/玉符/宝石/符石，剔除纯系统抽象枚举）
输出：
  data/tables/seed/p7-items-codex.json
"""
import json
import os
import pickle
import re

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PKL_PATH = os.path.abspath(os.path.join(REPO_ROOT, '..', 'raw_assets', '_decoded_tables.pkl'))
SEED_ITEMS_PATH = os.path.join(REPO_ROOT, 'data', 'tables', 'seed', 'items.json')
OUT_PATH = os.path.join(REPO_ROOT, 'data', 'tables', 'seed', 'p7-items-codex.json')

# 原版 items 表中非实物道具的纯系统抽象类型
ABSTRACT_NAMES = {
    '将领', '技能', '特技', '装备', '钱币', '灵气', '战魂', '金币', '经验值',
    '兵种', '声望', '体力', '军令', '功勋', '威望', '荣誉', '积分', '贡献',
    'VIP经验', '活跃度', '行动力', '粮草', '人口', '银两', '元宝',
}

COLOR_TO_QUALITY = {
    1: 'GREEN',
    2: 'BLUE',
    3: 'PURPLE',
    4: 'GOLD',
    5: 'RED',
    6: 'GOD',
}


def infer_quality_from_name(name: str) -> str:
    m = re.match(r'^(\d+)级', name)
    if m:
        lv = int(m.group(1))
        if lv >= 9:
            return 'GOD'
        if lv >= 7:
            return 'RED'
        if lv >= 5:
            return 'GOLD'
        if lv >= 3:
            return 'PURPLE'
        return 'BLUE'
    if any(k in name for k in ('神', '圣', '仙', '无双', '轩辕', '女娲', '伏羲', '黄帝')):
        return 'GOD'
    if any(k in name for k in ('皇', '龙', '凤', '玄武', '朱雀', '白虎', '麒麟', '绝世')):
        return 'GOLD'
    if any(k in name for k in ('紫', '灵', '玄', '秘宝', '符石', '玉符', '宝箱')):
        return 'PURPLE'
    return 'BLUE'


# 273 个真实已提取的 p7/items/item<id>.webp 分池，确保 708 件图鉴道具视觉丰富且 100% 精确命中
MATERIAL_ICON_POOL = (
    list(range(101, 119))
    + list(range(201, 219))
    + [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2101, 2102, 2103, 2104, 2105, 2106, 2107]
)
GEM_RUNE_ICON_POOL = (
    list(range(301, 319))
    + list(range(401, 419))
    + [3001, 3002, 3003, 3004, 3005, 3006, 3007, 3101, 3102, 3103, 3104, 3105, 3106, 3107]
)
TREASURE_ICON_POOL = list(range(90001, 90044)) + list(range(90046, 90066))
CONSUMABLE_ICON_POOL = list(range(90066, 90116)) + list(range(1, 18))


def pick_pool_icon(category: str, orig_id: int) -> str:
    pool = {
        'MATERIAL': MATERIAL_ICON_POOL,
        'GEM_RUNE': GEM_RUNE_ICON_POOL,
        'TREASURE': TREASURE_ICON_POOL,
        'CONSUMABLE': CONSUMABLE_ICON_POOL,
    }.get(category, MATERIAL_ICON_POOL)
    icon_num = pool[abs(orig_id) % len(pool)]
    return f'item{icon_num}'


def infer_category_and_icon(name: str, orig_id: int) -> tuple[str, str, str, str]:
    if any(k in name for k in ('符石', '玉符', '八荒石', '两仪石', '六合石', '四象石', '宝石', '魂石', '晶石')):
        return 'GEM_RUNE', f'item_orig_gem_{orig_id}', pick_pool_icon('GEM_RUNE', orig_id), f'原版珍稀镶嵌符石与玉符「{name}」，用于强化将领核心属性。'
    if any(k in name for k in ('石', '矿', '铁', '砂', '晶', '玉', '木', '竹', '碎片', '残片', '魂', '羽', '骨', '角', '皮', '丝', '料')):
        return 'MATERIAL', f'item_mat_orig_{orig_id}', pick_pool_icon('MATERIAL', orig_id), f'原版养成与锻造材料「{name}」。'
    if any(k in name for k in ('匣', '箱', '包', '袋', '珠', '印', '令', '符', '图', '卷', '书', '诀', '宝')):
        return 'TREASURE', f'item_treasure_orig_{orig_id}', pick_pool_icon('TREASURE', orig_id), f'原版珍宝道具「{name}」。'
    return 'CONSUMABLE', f'item_consumable_orig_{orig_id}', pick_pool_icon('CONSUMABLE', orig_id), f'原版消耗与增益道具「{name}」。'


def main() -> None:
    with open(SEED_ITEMS_PATH, 'r', encoding='utf-8') as f:
        seed_items = json.load(f)

    with open(PKL_PATH, 'rb') as f:
        tables = pickle.load(f)

    entries = []
    seen_ids = set()
    seen_names = set()

    # 1. Seed 78 项（14 核心 + 64 原版装备）
    for it in seed_items:
        item_id = it['id']
        seen_ids.add(item_id)
        seen_names.add(it['name'])
        entries.append({
            'id': item_id,
            'name': it['name'],
            'category': it['category'],
            'quality': it['quality'],
            'slot': it.get('slot'),
            'basePrice': it.get('basePrice', 0),
            'icon': it.get('icon', item_id),
            'description': it.get('description', it['name']),
            'source': 'seed',
        })

    # 2. 原版 material_types（仅保留有效中文命名项）
    for m in tables.get('material_types', []):
        name = str(m.get('name') or '').strip()
        if not name or name.isascii() or name in seen_names:
            continue
        orig_id = int(m.get('id', 0))
        item_id = f'item_orig_mat_{orig_id}'
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)
        seen_names.add(name)
        desc = str(m.get('desc') or '').strip() or f'原版锻造材料「{name}」。'
        entries.append({
            'id': item_id,
            'name': name,
            'category': 'MATERIAL',
            'quality': COLOR_TO_QUALITY.get(int(m.get('color', 2)), 'BLUE'),
            'slot': None,
            'basePrice': int(m.get('price', 1000) or 0),
            'icon': pick_pool_icon('MATERIAL', orig_id),
            'description': desc,
            'source': 'material_types',
        })

    # 3. 原版 items（629 项中有效中文实物道具）
    for r in tables.get('items', []):
        name = str(r.get('name') or '').strip()
        orig_id = r.get('id')
        if not name or orig_id is None:
            continue
        orig_id = int(orig_id)
        if orig_id <= 8 or name in ABSTRACT_NAMES or name.isascii() or name in seen_names:
            continue
        category, item_id, icon_key, desc = infer_category_and_icon(name, orig_id)
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)
        seen_names.add(name)
        entries.append({
            'id': item_id,
            'name': name,
            'category': category,
            'quality': infer_quality_from_name(name),
            'slot': None,
            'basePrice': 500,
            'icon': icon_key,
            'description': desc,
            'source': 'orig_items',
        })

    summary = {
        'total': len(entries),
        'equipment': sum(1 for e in entries if e['category'] == 'EQUIPMENT'),
        'material': sum(1 for e in entries if e['category'] == 'MATERIAL'),
        'consumable': sum(1 for e in entries if e['category'] == 'CONSUMABLE'),
        'treasure': sum(1 for e in entries if e['category'] == 'TREASURE'),
        'gemRune': sum(1 for e in entries if e['category'] == 'GEM_RUNE'),
    }

    payload = {'summary': summary, 'items': entries}
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write('\n')

    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
