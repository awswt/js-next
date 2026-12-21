#!/usr/bin/env python3
"""
提取原版 Unity 贴图中真实的分类道具/材料/宝石/护符/符石图标至 public/assets/p7/items/<key>.webp（幂等）。
来源：raw_assets/original_motion_fx/textures/
包含：
  - 90 张原版符石：rune1..rune90
  - 28 张原版宝石：baoshi2_1..baoshi5_7
  - 16 张原版护符：hufu2_1..hufu5_4
  - 36 张原版锻造材料：weapon_material/soul/gem + armor_material/soul/gem
  - 38 张原版基础道具与资源（对应 treasure_types）
再补齐 external_assets 中 28 个神器贴图包（item90116..item90168）。
"""
import json
import os
import sys
from PIL import Image
import UnityPy

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TOOLS_DIR = os.path.join(REPO_ROOT, 'tools', 'extractor')
if TOOLS_DIR not in sys.path:
    sys.path.insert(0, TOOLS_DIR)

from extract_and_stylize_p7_assets import D9Stylizer  # noqa: E402


def resolve_raw_assets_dir() -> str:
    for rel in (('..', 'raw_assets'), ('..', '..', 'raw_assets')):
        cand = os.path.abspath(os.path.join(REPO_ROOT, *rel))
        if os.path.isdir(cand):
            return cand
    raise FileNotFoundError(f'Cannot locate raw_assets directory relative to {REPO_ROOT}')


TEX_ROOT = os.path.join(resolve_raw_assets_dir(), 'original_motion_fx', 'textures')
OUT_DIR = os.path.join(REPO_ROOT, 'apps', 'client', 'public', 'assets', 'p7', 'items')


def build_source_map() -> dict[str, str]:
    sources: dict[str, str] = {}

    # 1. 90 张原版符石 (hi=5, lo=1..90)
    for i in range(1, 91):
        key = f'rune{i}'
        sources[key] = os.path.join(TEX_ROOT, 'rune', key, f'{key}.png')

    # 2. 28 张原版宝石 (hi=3)
    for tier in range(2, 6):
        for gem_type in range(1, 8):
            key = f'baoshi{tier}_{gem_type}'
            sources[key] = os.path.join(TEX_ROOT, 'amulet', key, f'{key}.png')

    # 3. 16 张原版护符 (hi=2)
    for quality in range(2, 6):
        for sub in range(1, 5):
            key = f'hufu{quality}_{sub}'
            sources[key] = os.path.join(TEX_ROOT, 'amulet', key, f'{key}.png')

    # 4. 36 张原版锻造材料 (material_types)
    mat_keys = [
        'weapon_material_1', 'weapon_material2', 'weapon_material3', 'weapon_material4', 'weapon_material5', 'weapon_material6',
        'weapon_soul_1', 'weapon_soul2', 'weapon_soul3', 'weapon_soul4', 'weapon_soul5', 'weapon_soul6',
        'weapon_gem_1', 'weapon_gem2', 'weapon_gem3', 'weapon_gem4', 'weapon_gem5', 'weapon_gem6',
        'armor_material2', 'armor_material3', 'armor_material4', 'armor_material5', 'armor_material6', 'armor_material7',
        'armor_soul_1', 'armor_soul2', 'armor_soul3', 'armor_soul4', 'armor_soul5', 'armor_soul6',
        'armor_gem2', 'armor_gem3', 'armor_gem4', 'armor_gem5', 'armor_gem6', 'armor_gem7',
    ]
    for key in mat_keys:
        sources[key] = os.path.join(TEX_ROOT, key, f'{key}.png')

    # 5. 38 张原版基础道具与资源 (treasure_types / hi=0)
    base_keys = [
        'amulet', 'building_material', 'dark_iron', 'diamond', 'enchant_pick', 'enchant_stone',
        'energy', 'formation_set', 'fruit1', 'fruit2', 'fruit3', 'fruit4', 'fruit5',
        'gem', 'gem_essence', 'gem_shard',
        'generalsoul_blue', 'generalsoul_orange', 'generalsoul_purple', 'generalsoul_red',
        'glass', 'guild_contribution', 'guild_exp', 'hero_token', 'high_stone', 'iron', 'jade',
        'ladder_gift', 'nation_contribution', 'nation_reputation', 'nation_resource',
        'reforge', 'relic', 'spirit_food', 'spirit_skill_money', 'stamina', 'stone', 'tech_book',
    ]
    for key in base_keys:
        sources[key] = os.path.join(TEX_ROOT, key, f'{key}.png')

    return sources


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    sources = build_source_map()
    missing = [k for k, p in sources.items() if not os.path.isfile(p)]
    if missing:
        raise FileNotFoundError(f'Missing {len(missing)} source PNGs: {missing[:10]}')

    converted = 0
    for key, src_path in sorted(sources.items()):
        dst_path = os.path.join(OUT_DIR, f'{key}.webp')
        with Image.open(src_path) as im:
            if im.mode not in ('RGBA', 'RGB'):
                im = im.convert('RGBA')
            im.save(dst_path, 'WEBP', quality=92, method=6)
            converted += 1

    artifact_path = os.path.join(REPO_ROOT, 'data', 'tables', 'seed', 'p7-artifact-gem-rune.json')
    with open(artifact_path, encoding='utf-8') as f:
        artifacts = json.load(f)['artifacts']['templates']
    artifact_keys = sorted({f"item{int(t['icon']) // 2}" for t in artifacts})

    raw_root = resolve_raw_assets_dir()
    bundle_roots = [
        os.path.join(raw_root, 'external_assets'),
        os.path.join(raw_root, 'original_motion_fx', 'bundles'),
    ]
    stylizer = D9Stylizer()
    extracted_artifacts = 0
    for key in artifact_keys:
        dst_path = os.path.join(OUT_DIR, f'{key}.webp')
        if os.path.isfile(dst_path):
            continue
        bundle_path = next(
            (os.path.join(root, f'{key}.unity3d') for root in bundle_roots if os.path.isfile(os.path.join(root, f'{key}.unity3d'))),
            None,
        )
        if bundle_path is None:
            raise FileNotFoundError(f'Missing artifact icon bundle for {key}')
        env = UnityPy.load(bundle_path)
        texture = next((obj.read() for obj in env.objects if obj.type.name == 'Texture2D'), None)
        if texture is None or texture.image is None:
            raise ValueError(f'No Texture2D in {bundle_path}')
        stylizer.stylize(texture.image, 'items').save(dst_path, 'WEBP', quality=92, method=6)
        extracted_artifacts += 1

    print(
        f'Extracted {converted} authentic named item icons and '
        f'{extracted_artifacts} artifact bundle icons to {OUT_DIR}'
    )


if __name__ == '__main__':
    main()
