#!/usr/bin/env python3
"""
Phase 7.5 物品图鉴全量迁移脚本（幂等、100% 原版真实图标一对一映射）：
合并：
  1. data/tables/seed/items.json（核心道具 14 + 原版装备 64 = 78）
  2. raw_assets/_decoded_tables.pkl::material_types（36 件原版锻造材料 -> weapon_*/armor_* 真实贴图）
  3. raw_assets/_decoded_tables.pkl::items（按原版高 8 位 hi 精确分桶）：
     - hi=0: 基础道具/资源（按 treasure_types 精确映射至原版同名贴图）
     - hi=1: 31 件原版法宝（lo=1..31 -> artifact_forge_info.icon / 2 -> item900xx）
     - hi=2: 32 件原版护符（按 amulet_templates.quality 与阶位 -> hufu2_1..hufu5_4）
     - hi=3: 392 件原版宝石（按 level/gem_type -> baoshi2_1..baoshi5_7，全量归入 GEM_RUNE）
     - hi=4: 20 件原版主装备（已在 seed/items.json 中按 equipment_mains.icon 精确收录，自动去重）
     - hi=5: 90 件原版符石（lo=1..90 -> rune1..rune90 精确一对一）
输出：
  data/tables/seed/p7-items-codex.json
"""
import json
import os
import pickle
import re

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))


def resolve_raw_assets_dir() -> str:
    for rel in (('..', 'raw_assets'), ('..', '..', 'raw_assets')):
        cand = os.path.abspath(os.path.join(REPO_ROOT, *rel))
        if os.path.isdir(cand):
            return cand
    raise FileNotFoundError(f'Cannot locate raw_assets directory relative to {REPO_ROOT}')


PKL_PATH = os.path.join(resolve_raw_assets_dir(), '_decoded_tables.pkl')
SEED_ITEMS_PATH = os.path.join(REPO_ROOT, 'data', 'tables', 'seed', 'items.json')
ITEMS_ICON_DIR = os.path.join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'p7', 'items')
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

# material_types::idtreasure_type -> (贴图前缀, 是否存在 _1 贴图)
MATERIAL_TYPE_TEXTURE: dict[int, tuple[str, bool]] = {
    24: ('weapon_material', True),   # weapon_material_1, weapon_material2..6
    25: ('weapon_soul', True),       # weapon_soul_1, weapon_soul2..6
    26: ('weapon_gem', True),        # weapon_gem_1, weapon_gem2..6
    27: ('armor_material', False),   # armor_material2..7 (原版无 _1，按 lv+1 映射 6 档)
    28: ('armor_soul', True),        # armor_soul_1, armor_soul2..6
    29: ('armor_gem', False),        # armor_gem2..7 (原版无 _1，按 lv+1 映射 6 档)
}

# items hi=0 (lo = treasure_types.id) -> (category, authentic_icon_key, desc_prefix)
HI0_EXACT_MAP: dict[int, tuple[str, str, str]] = {
    9:  ('CONSUMABLE', 'spirit_food', '原版灵兽培养消耗道具'),
    10: ('MATERIAL',   'enchant_stone', '原版装备强化石材料'),
    12: ('CONSUMABLE', 'energy', '原版活力恢复道具'),
    13: ('TREASURE',   'relic', '原版文物古籍珍宝'),
    14: ('TREASURE',   'gem', '原版珠宝珍藏'),
    15: ('MATERIAL',   'jade', '原版火玉锻造材料'),
    16: ('MATERIAL',   'iron', '原版玄铁锻造材料'),
    17: ('MATERIAL',   'glass', '原版琉璃锻造材料'),
    19: ('CONSUMABLE', 'nation_reputation', '原版军衔功勋道具'),
    21: ('CONSUMABLE', 'nation_contribution', '原版战功凭证'),
    22: ('MATERIAL',   'reforge', '原版灵石洗炼材料'),
    23: ('CONSUMABLE', 'guild_contribution', '原版同盟贡献凭证'),
    24: ('MATERIAL',   'weapon_material_1', '原版武器矿石锻造材料'),
    25: ('MATERIAL',   'weapon_soul_1', '原版武器木锻造材料'),
    26: ('MATERIAL',   'weapon_gem_1', '原版武器宝石锻造材料'),
    27: ('MATERIAL',   'armor_material2', '原版盔甲矿石锻造材料'),
    28: ('MATERIAL',   'armor_soul_1', '原版盔甲木锻造材料'),
    29: ('MATERIAL',   'armor_gem2', '原版盔甲宝石锻造材料'),
    30: ('MATERIAL',   'stone', '原版铭石强化材料'),
    31: ('CONSUMABLE', 'spirit_food', '原版食物民需补给'),
    32: ('CONSUMABLE', 'building_material', '原版日用品民需补给'),
    33: ('TREASURE',   'relic', '原版魔法物品民需珍品'),
    34: ('MATERIAL',   'stone', '原版铭石民需材料'),
    35: ('CONSUMABLE', 'guild_exp', '原版同盟经验道具'),
    36: ('TREASURE',   'item90001', '原版法宝珍藏'),
    37: ('MATERIAL',   'enchant_pick', '原版银采石镐工具'),
    38: ('MATERIAL',   'generalsoul_blue', '原版蓝魂将魂材料'),
    39: ('MATERIAL',   'generalsoul_purple', '原版紫魂将魂材料'),
    40: ('MATERIAL',   'generalsoul_orange', '原版橙魂将魂材料'),
    41: ('MATERIAL',   'generalsoul_red', '原版红魂将魂材料'),
    42: ('GEM_RUNE',   'gem', '原版镶嵌宝石'),
    43: ('GEM_RUNE',   'amulet', '原版护符玉符'),
    44: ('CONSUMABLE', 'formation_set', '原版阵位扩展道具'),
    45: ('MATERIAL',   'gem_shard', '原版宝石碎片材料'),
    46: ('MATERIAL',   'gem_essence', '原版宝石精华材料'),
    47: ('CONSUMABLE', 'tech_book', '原版技能研习道具'),
    48: ('TREASURE',   'fruit1', '原版灵兽龙珠珍宝'),
    49: ('TREASURE',   'fruit2', '原版灵兽龙珠珍宝'),
    50: ('TREASURE',   'fruit3', '原版灵兽龙珠珍宝'),
    51: ('TREASURE',   'fruit4', '原版灵兽龙珠珍宝'),
    52: ('TREASURE',   'fruit5', '原版灵兽龙珠珍宝'),
    53: ('CONSUMABLE', 'spirit_skill_money', '原版灵兽技能道具'),
    54: ('GEM_RUNE',   'baoshi4_7', '原版指定属性宝石'),
    55: ('MATERIAL',   'spirit_skill_money', '原版灵兽技能碎片'),
    56: ('TREASURE',   'hero_token', '原版英雄帖招募令'),
    57: ('MATERIAL',   'dark_iron', '原版玄铁锻造材料'),
    58: ('CONSUMABLE', 'energy', '原版八卦阵体力道具'),
    59: ('MATERIAL',   'nation_resource', '原版国家战略资源'),
    60: ('GEM_RUNE',   'rune1', '原版镶嵌符石'),
    61: ('TREASURE',   'diamond', '原版金钻珍宝'),
    62: ('CONSUMABLE', 'hero_token', '原版英雄挑战凭证'),
    63: ('MATERIAL',   'high_stone', '原版高阶铭石材料'),
}

GEM_LEVEL_TO_TIER = {1: 2, 2: 2, 3: 3, 4: 3, 5: 4, 6: 4, 7: 5}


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
    if '红' in name:
        return 'RED'
    if '橙' in name:
        return 'GOLD'
    if any(k in name for k in ('神', '圣', '仙', '无双', '轩辕', '女娲', '伏羲', '黄帝')):
        return 'GOD'
    if any(k in name for k in ('皇', '龙', '凤', '玄武', '朱雀', '白虎', '麒麟', '绝世')):
        return 'GOLD'
    if any(k in name for k in ('紫', '灵', '玄', '秘宝', '符石', '玉符', '宝箱')):
        return 'PURPLE'
    return 'BLUE'


def is_placeholder_accessory(item: dict) -> bool:
    item_id = str(item.get('id') or '')
    name = str(item.get('name') or '').strip()
    icon = str(item.get('icon') or '').strip().lower()
    return bool(re.match(r'^(?:equip|item_orig)_acc_\d+$', item_id)) and (
        icon == 'icon_acc_16' or re.fullmatch(r'饰品\d+', name) is not None
    )


def resolve_material_icon(idtreasure_type: int, level: int) -> str:
    prefix, has_lv1 = MATERIAL_TYPE_TEXTURE[idtreasure_type]
    lv = max(1, min(6, int(level)))
    if has_lv1:
        return f'{prefix}_1' if lv == 1 else f'{prefix}{lv}'
    return f'{prefix}{lv + 1}'


def resolve_orig_item(
    orig_id: int,
    name: str,
    amulet_quality_by_id: dict[int, int],
    artifact_info_by_template: dict[int, dict],
) -> tuple[str, str, str, str, str]:
    """返回 (category, item_id, icon_key, quality, description)"""
    hi = orig_id >> 24
    lo = orig_id & 0xFFFFFF

    if hi == 5:
        # 90 件原版符石：lo=1..90 -> rune1..rune90 精确 1:1
        rune_idx = max(1, min(90, lo))
        return (
            'GEM_RUNE',
            f'item_orig_gem_{orig_id}',
            f'rune{rune_idx}',
            infer_quality_from_name(name),
            f'原版镶嵌符石「{name}」，用于强化将领核心战斗属性。',
        )

    if hi == 3:
        # 392 件原版宝石：b2=等级(1..7), b1=宝石系别(1..7) -> baoshi{tier}_{b1}
        b2 = (lo >> 16) & 0xFF
        b1 = (lo >> 8) & 0xFF
        tier = GEM_LEVEL_TO_TIER.get(b2, 3)
        gtype = max(1, min(7, b1))
        return (
            'GEM_RUNE',
            f'item_orig_gem_{orig_id}',
            f'baoshi{tier}_{gtype}',
            infer_quality_from_name(name),
            f'原版护符镶嵌宝石「{name}」，可镶嵌至护符孔位提升属性。',
        )

    if hi == 2:
        # 32 件原版护符：quality(2..5) + sub(1..4) -> hufu{quality}_{sub}
        q = amulet_quality_by_id.get(lo, 2 + min(3, max(0, (lo - 1) // 8)))
        q = max(2, min(5, q))
        sub = ((max(1, lo) - 1) % 8) // 2 + 1
        qual_label = {2: 'BLUE', 3: 'PURPLE', 4: 'GOLD', 5: 'RED'}.get(q, 'PURPLE')
        return (
            'GEM_RUNE',
            f'item_orig_gem_{orig_id}',
            f'hufu{q}_{sub}',
            qual_label,
            f'原版将领护符「{name}」，可开启宝石孔位并提供套装加成。',
        )

    if hi == 1:
        # 原版 ArtifactForgeUI 使用 artifact_forge_info.icon 定位神器贴图；
        # 贴图资源编号为 icon / 2（如龙胆银枪 180072 -> item90036）。
        artifact_info = artifact_info_by_template.get(lo)
        if not artifact_info:
            raise ValueError(f'Missing artifact info for template {lo}')
        icon_id = int(artifact_info.get('icon') or 0)
        if icon_id is None or icon_id <= 0 or icon_id % 2 != 0:
            raise ValueError(f'Invalid artifact icon for template {lo}: {icon_id}')
        art_icon = f'item{icon_id // 2}'
        quality = COLOR_TO_QUALITY.get(int(artifact_info.get('color') or 2), 'BLUE')
        if quality == 'GREEN':
            quality = 'BLUE'
        desc = str(artifact_info.get('desc') or '').strip() or (
            f'原版稀世法宝「{name}」，承载名将专属神威与秘藏之力。'
        )
        return (
            'TREASURE',
            f'item_treasure_orig_{orig_id}',
            art_icon,
            quality,
            desc,
        )

    # hi == 0: 基础道具/资源
    spec = HI0_EXACT_MAP.get(lo)
    if spec is None:
        raise ValueError(f'Unmapped hi=0 item: id={orig_id} lo={lo} name={name}')
    category, icon_key, desc_prefix = spec
    prefix_by_cat = {
        'MATERIAL': 'item_mat_orig',
        'GEM_RUNE': 'item_orig_gem',
        'TREASURE': 'item_treasure_orig',
        'CONSUMABLE': 'item_consumable_orig',
    }
    return (
        category,
        f'{prefix_by_cat[category]}_{orig_id}',
        icon_key,
        infer_quality_from_name(name),
        f'{desc_prefix}「{name}」。',
    )


def main() -> None:
    with open(SEED_ITEMS_PATH, 'r', encoding='utf-8') as f:
        seed_items = json.load(f)

    with open(PKL_PATH, 'rb') as f:
        tables = pickle.load(f)

    amulet_quality_by_id = {
        int(r['id']): int(r.get('quality', 2))
        for r in tables.get('amulet_templates', [])
        if r.get('id') is not None
    }
    artifact_info_by_template = {
        int(r['idartifact_template']): r
        for r in tables.get('artifact_forge_infos', [])
        if r.get('idartifact_template') is not None and int(r.get('forge_level', 0)) == 0
    }

    entries = []
    seen_ids = set()
    seen_names = set()

    # 1. 有效 seed 条目（剔除未实装占位饰品）
    for it in seed_items:
        if is_placeholder_accessory(it):
            continue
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

    # 2. 原版 material_types（36 件有效中文锻造材料，按类型与等级精确映射原版材料贴图）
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
        icon_key = resolve_material_icon(int(m['idtreasure_type']), int(m.get('level', 1)))
        entries.append({
            'id': item_id,
            'name': name,
            'category': 'MATERIAL',
            'quality': COLOR_TO_QUALITY.get(int(m.get('color', 2)), 'BLUE'),
            'slot': None,
            'basePrice': int(m.get('price', 1000) or 0),
            'icon': icon_key,
            'description': desc,
            'source': 'material_types',
        })

    # 3. 原版 items（按 hi 分桶精确映射真实原版图标）
    for r in tables.get('items', []):
        name = str(r.get('name') or '').strip()
        orig_id = r.get('id')
        if not name or orig_id is None:
            continue
        orig_id = int(orig_id)
        if orig_id <= 8 or name in ABSTRACT_NAMES or name.isascii() or name in seen_names:
            continue
        display_name = name
        if (orig_id >> 24) == 1:
            artifact_info = artifact_info_by_template.get(orig_id & 0xFFFFFF)
            if artifact_info and str(artifact_info.get('name') or '').strip():
                display_name = str(artifact_info['name']).strip()
        category, item_id, icon_key, quality, desc = resolve_orig_item(
            orig_id, display_name, amulet_quality_by_id, artifact_info_by_template
        )
        if item_id in seen_ids:
            continue
        seen_ids.add(item_id)
        seen_names.add(display_name)
        entries.append({
            'id': item_id,
            'name': display_name,
            'category': category,
            'quality': quality,
            'slot': None,
            'basePrice': 500,
            'icon': icon_key,
            'description': desc,
            'source': 'orig_items',
        })

    # 强校验：每条非 seed 道具的图标文件必须在磁盘上真实存在
    missing_icons = []
    for e in entries:
        if e['source'] == 'seed':
            continue
        icon_path = os.path.join(ITEMS_ICON_DIR, f"{e['icon']}.webp")
        if not os.path.isfile(icon_path):
            missing_icons.append((e['id'], e['name'], e['icon']))
    if missing_icons:
        raise FileNotFoundError(f'Missing {len(missing_icons)} item icon files: {missing_icons[:10]}')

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
