#!/usr/bin/env python3
"""PARITY-F01 试炼(名将试炼 campaign type=3)配置提取。

真源: js-origin/extracted/tables/device (已 ZigZag 解码，经 origin_tables 只读加载，禁止二次解码)。
产出: data/tables/seed/trial.json。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent / 'lib'))
import origin_tables as ot  # noqa: E402

REPO_ROOT = Path(__file__).resolve().parents[2]
HEROES_SEED = REPO_ROOT / 'data' / 'tables' / 'seed' / 'heroes.json'
DEFAULT_OUT = REPO_ROOT / 'data' / 'tables' / 'seed' / 'trial.json'
SOURCE_LABEL = ot.SOURCE_LABEL
TRIAL_TYPE = 3
CHOSEN_IDTROOPS = (0, 1, 8)  # 原版 SCTrialLoadCampaign 下发 3 个 troop；0/1 为护卫(difficulty 0)，8 为主将(difficulty 5)
QUALITY_PRIORITY = {'GOD': 0, 'RED': 1, 'GOLD': 2, 'PURPLE': 3, 'BLUE': 4, 'GREEN': 5, 'WHITE': 6}
GENERAL_POOL_FALLBACK = ['守卫天神', '众仙', '魔礼青', '魔礼红', '哪吒', '雷震子']
ARMY_ROLE_HERO_NAMES = [('弓', '黄忠'), ('骑', '赵云'), ('枪', '张飞'), ('法', '诸葛亮'), ('军师', '诸葛亮'), ('舞', '貂蝉')]
FORMULA_TOKEN = re.compile(r'^[0-9l+\-*/().\s]+$')


def find_origin_dir() -> Path:
    for parent in Path(__file__).resolve().parents:
        cand = parent / 'js-origin' / 'extracted' / 'tables' / 'device'
        if cand.is_dir():
            return cand
    return Path('..').resolve() / 'js-origin' / 'extracted' / 'tables' / 'device'


def _int(v: Any, default: int = 0) -> int:
    if v is None or v == '':
        return default
    return int(v)


def eval_formula(expr: str, l: int) -> float:
    """提取期安全校验表达式（只允许数字 l +-*/()），不生成产物中的运行值。"""
    s = str(expr)
    if not s.strip() or not FORMULA_TOKEN.match(s):
        raise ValueError(f'illegal formula: {expr!r}')
    py = s.replace('l', str(l))
    try:
        val = eval(py, {'__builtins__': {}}, {})  # noqa: S307 - 仅限白名单字符
    except Exception as exc:
        raise ValueError(f'invalid formula: {expr!r}: {exc}') from exc
    return float(val)


def load_hero_lookup() -> tuple[dict[str, dict[str, Any]], dict[str, str]]:
    heroes = json.loads(HEROES_SEED.read_text(encoding='utf-8'))
    by_id = {str(h['id']): h for h in heroes if h.get('id') and h.get('id') != 'hero_main'}
    by_name: dict[str, str] = {}
    for h in sorted(by_id.values(), key=lambda x: (QUALITY_PRIORITY.get(str(x.get('quality', '')), 99), str(x['id']))):
        name = str(h.get('name', '')).strip()
        if name and name not in by_name:
            by_name[name] = str(h['id'])
    return by_id, by_name


def resolve_hero(army_name: str, army_row: dict[str, Any] | None, hero_by_name: dict[str, str], heroes_by_id: dict[str, dict[str, Any]], general_tpl_to_hero: dict[int, str]) -> str:
    if army_name in hero_by_name:
        return hero_by_name[army_name]
    tpl = _int(army_row.get('idarmy_template')) if army_row else 0
    if tpl and tpl in general_tpl_to_hero:
        return general_tpl_to_hero[tpl]
    for keyword, hero_name in ARMY_ROLE_HERO_NAMES:
        if keyword in army_name and hero_name in hero_by_name:
            return hero_by_name[hero_name]
    for fallback in GENERAL_POOL_FALLBACK:
        if fallback in hero_by_name:
            return hero_by_name[fallback]
    return sorted(heroes_by_id)[0]


def build(origin_dir: Path) -> dict[str, Any]:
    ot.validate_origin_dir(origin_dir)
    campaigns_raw = ot.load_table('campaigns', origin_dir)
    cats_raw = ot.load_table('campaign_copy_categorys', origin_dir)
    troops_raw = ot.load_table('campaign_copy_troops', origin_dir)
    armys_raw = ot.load_table('campaign_copy_troop_armys', origin_dir)
    bonus_raw = ot.load_table('trial_battle_bonuss', origin_dir)
    awards_raw = ot.load_table('server_open_trial_awards', origin_dir)
    armys_def = {int(r['id']): r for r in ot.load_table('armys', origin_dir) if r.get('id') is not None}
    general_tpls = ot.load_table('general_templates', origin_dir)
    heroes_by_id, hero_by_name = load_hero_lookup()

    campaigns = [
        {'id': _int(r.get('id')), 'name': str(r.get('name', '')), 'troopCount': _int(r.get('troop_count'))}
        for r in campaigns_raw if _int(r.get('idcampaign_type')) == TRIAL_TYPE
    ]
    campaigns.sort(key=lambda c: c['id'])
    if len(campaigns) != 7:
        raise ValueError(f'campaigns type3 expected 7, got {len(campaigns)}')
    campaign_ids = {c['id'] for c in campaigns}

    general_tpl_to_hero: dict[int, str] = {}
    for row in general_tpls:
        tpl = _int(row.get('idarmy_template'))
        nm = str(row.get('name', '')).strip()
        if tpl and nm in hero_by_name and tpl not in general_tpl_to_hero:
            general_tpl_to_hero[tpl] = hero_by_name[nm]

    categories: list[dict[str, Any]] = []
    for r in cats_raw:
        cid = _int(r.get('idcampaign'))
        if cid not in campaign_ids:
            continue
        cat_id = _int(r.get('idcategory'), 0)
        categories.append({'campaignId': cid, 'categoryId': cat_id, 'name': str(r.get('name', ''))})
    categories.sort(key=lambda c: (c['campaignId'], c['categoryId']))
    if len(categories) != 60:
        raise ValueError(f'categories expected 60, got {len(categories)}')

    troop_index: dict[tuple[int, int, int], dict[str, Any]] = {}
    for r in troops_raw:
        cid = _int(r.get('idcampaign'))
        if cid not in campaign_ids:
            continue
        key = (cid, _int(r.get('idcategory'), 0), _int(r.get('idtroop'), 0))
        troop_index[key] = r
    if len(troop_index) != 600:
        raise ValueError(f'campaign_copy_troops type3 expected 600, got {len(troop_index)}')

    army_index: dict[tuple[int, int, int], list[dict[str, Any]]] = {}
    used_armys = 0
    for r in armys_raw:
        cid = _int(r.get('idcampaign'))
        if cid not in campaign_ids:
            continue
        key = (cid, _int(r.get('idcategory'), 0), _int(r.get('idtroop'), 0))
        army_index.setdefault(key, []).append(r)

    stages: list[dict[str, Any]] = []
    for cat in categories:
        cid, cat_id = cat['campaignId'], cat['categoryId']
        troops: list[dict[str, Any]] = []
        for idtroop in CHOSEN_IDTROOPS:
            trow = troop_index.get((cid, cat_id, idtroop))
            if trow is None:
                raise ValueError(f'missing troop campaign={cid} category={cat_id} idtroop={idtroop}')
            armys_out: list[dict[str, Any]] = []
            for a in sorted(army_index.get((cid, cat_id, idtroop), []), key=lambda x: _int(x.get('location'))):
                idarmy = _int(a.get('idarmy'))
                army_def = armys_def.get(idarmy)
                army_name = str(a.get('army_name', '') or (army_def or {}).get('name', ''))
                hero_id = resolve_hero(army_name, army_def, hero_by_name, heroes_by_id, general_tpl_to_hero)
                if hero_id not in heroes_by_id or hero_id == 'hero_main':
                    raise ValueError(f'unresolved hero for army {idarmy} ({army_name})')
                if army_def is None:
                    raise ValueError(f'idarmy {idarmy} missing in armys table')
                armys_out.append({
                    'location': _int(a.get('location'), 0),
                    'captain': bool(a.get('captain', False)),
                    'idarmy': idarmy,
                    'armyName': army_name,
                    'idname': _int(a.get('idname'), 0),
                    'heroId': hero_id,
                    'soldiers': _int(army_def.get('soldier'), 100),
                })
                used_armys += 1
            if not armys_out:
                raise ValueError(f'empty armys campaign={cid} category={cat_id} idtroop={idtroop}')
            troops.append({
                'id': _int(trow.get('id')),
                'idtroop': idtroop,
                'name': str(trow.get('name', '')),
                'difficulty': _int(trow.get('difficulty'), 0),
                'ratio': _int(trow.get('ratio'), 1),
                'armys': armys_out,
            })
        stages.append({'campaignId': cid, 'categoryId': cat_id, 'troops': troops})

    bonus_levels: list[dict[str, Any]] = []
    for r in bonus_raw:
        row = {
            'level': _int(r.get('level')),
            'exp': str(r.get('exp', '')),
            'stone_amount': str(r.get('stone_amount', '')),
            'stone_amount_max': str(r.get('stone_amount_max', '')),
            'enchant': _int(r.get('enchant')),
            'enchant_amount': str(r.get('enchant_amount', '')),
            'enchant_amount_max': str(r.get('enchant_amount_max', '')),
            'money': _int(r.get('money')),
            'money_amount': str(r.get('money_amount', '')),
            'money_amount_max': str(r.get('money_amount_max', '')),
            'fruit': _int(r.get('fruit')),
            'fruit_amount': str(r.get('fruit_amount', '')),
            'fruit_amount_max': str(r.get('fruit_amount_max', '')),
        }
        for field in ('exp', 'stone_amount', 'stone_amount_max', 'enchant_amount', 'enchant_amount_max', 'money_amount', 'money_amount_max', 'fruit_amount', 'fruit_amount_max'):
            eval_formula(row[field], row['level'])
        bonus_levels.append(row)
    bonus_levels.sort(key=lambda r: r['level'])
    if len(bonus_levels) != 5:
        raise ValueError(f'bonus levels expected 5, got {len(bonus_levels)}')

    server_open = [{'day': _int(r.get('day'), 0), 'exp': _int(r.get('exp'))} for r in awards_raw]
    server_open.sort(key=lambda r: r['day'])
    if len(server_open) != 14:
        raise ValueError(f'server_open_trial_awards expected 14, got {len(server_open)}')

    return {
        'meta': {
            'source': SOURCE_LABEL,
            'sourceSha256': ot.source_sha256(origin_dir),
            'tableCounts': {
                'campaigns': len(campaigns),
                'campaign_copy_categorys': len(categories),
                'campaign_copy_troops': len(troop_index),
                'campaign_copy_troop_armys': used_armys,
                'trial_battle_bonuss': len(bonus_levels),
                'server_open_trial_awards': len(server_open),
            },
        },
        'campaigns': campaigns,
        'categories': categories,
        'stages': stages,
        'bonusLevels': bonus_levels,
        'serverOpenAwards': server_open,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Build trial seed from decoded origin tables')
    parser.add_argument('--origin', type=Path, default=None)
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)
    origin_dir = (args.origin or find_origin_dir()).resolve()
    seed = build(origin_dir)
    out = args.out.resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(seed, ensure_ascii=False, indent=2) + '\n'
    out.write_text(payload, encoding='utf-8')
    print(f"[build-trial] campaigns={len(seed['campaigns'])} categories={len(seed['categories'])} stages={len(seed['stages'])} bytes={len(payload.encode('utf-8'))} -> {out}")
    return 0


if __name__ == '__main__':
    sys.exit(main())
