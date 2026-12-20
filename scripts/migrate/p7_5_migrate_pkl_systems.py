#!/usr/bin/env python3
"""
Phase 7.5 Wave 4 — 从 raw_assets/_decoded_tables.pkl（只读）全量迁移并适配以下原版系统至 js-next：
  1. star_techs (196 条，二十八星宿 × 7 星) -> data/tables/seed/star-spirits.json (6 现代 + 196 原版 = 202)
  2. amulet_templates (32 条，灵龟/祥龙/瑞凤/圣麟) -> data/tables/seed/game-config.json (amulets.list 5 -> 37)
  3. quiz_questions (500) + quiz_answers (2000) + quiz_rightanswers (500) -> data/tables/seed/p7-quiz.json
  4. dongtians (14) + graves (23) -> data/tables/seed/p7-dongtian-grave.json
严格幂等：不覆盖已有手工条目，不修改 data/tables/extracted/ 与 raw_assets/_decoded_tables.pkl。
"""
import json
import os
import pickle
import re
from pathlib import Path

JS_ROOT = Path(r"E:\google\workspace\js\js-next")
SEED_DIR = JS_ROOT / "data" / "tables" / "seed"
PKL_PATH = Path(r"E:\google\workspace\js\raw_assets\_decoded_tables.pkl")


def save_json_if_changed(path: Path, data) -> bool:
    serialized = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    if path.exists() and path.read_text(encoding="utf-8") == serialized:
        return False
    path.write_text(serialized, encoding="utf-8")
    return True


def map_bonus_type(btype: str, param: int, fallback_val: int):
    bt = (btype or "").lower()
    if "attack" in bt or "spell" in bt or "dmg" in bt or "damage" in bt:
        return {"stat": "ATK", "value": max(1, int(param or fallback_val or 10))}
    if "def" in bt or "armor" in bt:
        return {"stat": "DEF", "value": max(1, int(param or fallback_val or 8))}
    if "hp" in bt or "soldier" in bt or "life" in bt:
        return {"stat": "HP", "value": max(10, int(param or fallback_val or 60))}
    if "speed" in bt or "agi" in bt:
        return {"stat": "SPEED", "value": max(1, int(param or fallback_val or 2))}
    if "crit" in bt:
        return {"stat": "CRIT_RATE", "value": round(min(0.15, max(0.01, (param or 10) / 1000.0)), 4)}
    return {"stat": "ATK", "value": max(1, int(fallback_val or 12))}


def main():
    with PKL_PATH.open("rb") as f:
        tables = pickle.load(f)

    # 1) 全量二十八星宿 (196 条) -> seed/star-spirits.json
    star_path = SEED_DIR / "star-spirits.json"
    existing_stars = json.loads(star_path.read_text(encoding="utf-8"))
    core_stars = [
        s for s in existing_stars
        if not str(s.get("id", "")).startswith("spirit_orig_")
        and not str(s.get("id", "")).startswith("spirit_star_")
        and not str(s.get("id", "")).startswith("star_tech_")
    ]
    core_ids = {s["id"] for s in core_stars}

    star_techs = sorted(tables.get("star_techs", []), key=lambda r: int(r.get("id", 0)))
    constellation_tier_counter = {}
    migrated_stars = []
    for row in star_techs:
        sid = f"spirit_orig_{row['id']}"
        if sid in core_ids:
            continue
        name = str(row.get("name", f"星宿{row['id']}")).strip()
        m = re.match(r"^(.+?宿)", name)
        constellation = m.group(1) if m else "原版星宿"
        tier = constellation_tier_counter.get(constellation, 0) + 1
        constellation_tier_counter[constellation] = tier

        base_cost = max(5, int(row.get("require_practice", 10) or 10))
        bonuses_l1 = []
        if row.get("bonus1_type"):
            bonuses_l1.append(map_bonus_type(str(row.get("bonus1_type")), int(row.get("bonus1_param", 0) or 0), int(row.get("value", 10) or 10)))
        if row.get("bonus2_type"):
            bonuses_l1.append(map_bonus_type(str(row.get("bonus2_type")), int(row.get("bonus2_param", 0) or 0), int(row.get("value", 10) or 10)))
        if not bonuses_l1:
            bonuses_l1 = [{"stat": "ATK", "value": max(5, int(row.get("value", 10) or 10) * 4)}]

        # Deduplicate stats in bonuses_l1
        merged_stats = {}
        for b in bonuses_l1:
            merged_stats[b["stat"]] = merged_stats.get(b["stat"], 0) + b["value"]
        bonuses_clean = [{"stat": k, "value": v} for k, v in merged_stats.items()]

        levels = []
        for lv in range(1, 4):
            lv_bonuses = [
                {
                    "stat": b["stat"],
                    "value": round(b["value"] * lv, 4) if isinstance(b["value"], float) else int(b["value"] * lv),
                }
                for b in bonuses_clean
            ]
            levels.append({
                "level": lv,
                "spiritCost": int(round(base_cost * (1 + 0.6 * (lv - 1)))),
                "bonuses": lv_bonuses,
            })

        migrated_stars.append({
            "id": sid,
            "name": name,
            "constellation": constellation,
            "tier": tier,
            "scope": "ALL_HEROES",
            "maxLevel": 3,
            "levels": levels,
            "icon": f"icon_spirit_orig_{row['id']}",
            "description": f"二十八星宿·{constellation}（第{tier}星），点亮后永久提升全队属性。",
        })

    final_stars = core_stars + migrated_stars
    stars_changed = save_json_if_changed(star_path, final_stars)

    # 2) 全量原版护符 (32 条) -> seed/game-config.json (amulets.list)
    gc_path = SEED_DIR / "game-config.json"
    gc_list = json.loads(gc_path.read_text(encoding="utf-8"))
    gc = gc_list[0]
    existing_amulets = gc["amulets"]["list"]
    core_amulets = [a for a in existing_amulets if not str(a.get("id", "")).startswith("amulet_orig_")]
    core_amulet_ids = {a["id"] for a in core_amulets}

    quality_map = {1: "GREEN", 2: "BLUE", 3: "PURPLE", 4: "GOLD", 5: "RED", 6: "GOD", 7: "GOD"}
    stat_by_socket = {
        1: [("HP", 120), ("DEF", 8)],
        2: [("ATK", 18), ("HP", 80)],
        3: [("DEF", 14), ("HP", 100)],
        4: [("ATK", 24), ("CRIT_RATE", 0.02)],
        5: [("SPEED", 4), ("ATK", 16)],
        6: [("HP", 180), ("ATK", 20)],
    }
    migrated_amulets = []
    for row in sorted(tables.get("amulet_templates", []), key=lambda r: int(r.get("id", 0))):
        aid = f"amulet_orig_{row['id']}"
        if aid in core_amulet_ids:
            continue
        q_num = int(row.get("quality", 2) or 2)
        q_str = quality_map.get(q_num, "BLUE")
        socket = int(row.get("socket", 1) or 1)
        scale = 0.7 + q_num * 0.45
        base_pairs = stat_by_socket.get(((socket - 1) % 6) + 1, [("ATK", 16), ("HP", 100)])
        bonuses = [
            {
                "stat": st,
                "value": round(val * scale, 4) if isinstance(val, float) else max(1, int(round(val * scale))),
            }
            for st, val in base_pairs
        ]
        migrated_amulets.append({
            "id": aid,
            "name": str(row.get("name", f"原版护符{row['id']}")).strip(),
            "quality": q_str,
            "bonuses": bonuses,
            "special": {
                "dmgBonus": round(0.02 * max(0, q_num - 2), 3),
                "dmgReduction": round(0.015 * max(0, q_num - 2), 3),
                "initRage": 10 if q_num >= 4 else 0,
            },
            "description": f"原版经典护符（孔位 {socket}），温养将魂、增幅全军战力。",
        })

    gc["amulets"]["list"] = core_amulets + migrated_amulets
    gc_changed = save_json_if_changed(gc_path, gc_list)

    # 3) 全量科举答题 (500 题 + 2000 选项) -> seed/p7-quiz.json
    ans_by_q = {}
    for a in tables.get("quiz_answers", []):
        ans_by_q.setdefault(int(a["idquestion"]), []).append(a)
    right_by_q = {int(r["id"]): int(r["correct"]) for r in tables.get("quiz_rightanswers", [])}

    quiz_rows = []
    for q in sorted(tables.get("quiz_questions", []), key=lambda r: int(r["id"])):
        qid = int(q["id"])
        opts = sorted(ans_by_q.get(qid, []), key=lambda a: int(a["aid"]))
        if len(opts) < 2:
            continue
        raw_correct = right_by_q.get(qid, 2)
        correct_aid = max(1, min(len(opts), raw_correct // 2))
        quiz_rows.append({
            "id": f"quiz_{qid}",
            "origId": qid,
            "difficulty": int(q.get("difficulty", 1) or 1),
            "question": str(q.get("question", "")).strip(),
            "options": [
                {"aid": int(o["aid"]), "text": str(o.get("answer", "")).strip()}
                for o in opts
            ],
            "correctAid": correct_aid,
            "rewardCopper": 800 * int(q.get("difficulty", 1) or 1),
            "rewardSpirit": 40 * int(q.get("difficulty", 1) or 1),
        })
    quiz_path = SEED_DIR / "p7-quiz.json"
    quiz_changed = save_json_if_changed(quiz_path, quiz_rows)

    # 4) 洞天福地 (14) + 皇陵探宝 (23) -> seed/p7-dongtian-grave.json
    dongtians = [
        {
            "id": f"dongtian_{int(r['id'])}",
            "origId": int(r["id"]),
            "name": str(r.get("name", f"洞天{r['id']}")).strip(),
            "difficulty": str(r.get("difficulty", "普通")).strip(),
            "visibleLevel": int(r.get("visible_level", 1) or 1),
            "unlockLevel": int(r.get("unlock_level", 10) or 10),
            "campaignId": int(r.get("idcampaign", 0) or 0),
            "dimension": int(r.get("dimension", 4) or 4),
            "drops": [int(r[k]) for k in ("drop1", "drop2", "drop3") if r.get(k)],
        }
        for r in sorted(tables.get("dongtians", []), key=lambda x: int(x["id"]))
    ]
    graves = [
        {
            "id": f"grave_{int(r['id'])}",
            "origId": int(r["id"]),
            "name": str(r.get("name", f"皇陵{r['id']}")).strip(),
            "campaignId": int(r.get("idcampaign", 0) or 0),
            "nextId": f"grave_{int(r['nextid'])}" if r.get("nextid") else None,
            "minLevel": int(r.get("min_level", 1) or 1),
            "maxLevel": int(r.get("max_level", 100) or 100),
            "soldierBase": int(r.get("soldier_base", 10000) or 10000),
            "icon": str(r.get("icon", "")),
        }
        for r in sorted(tables.get("graves", []), key=lambda x: int(x["id"]))
    ]
    dg_path = SEED_DIR / "p7-dongtian-grave.json"
    dg_changed = save_json_if_changed(dg_path, {"dongtians": dongtians, "graves": graves})

    print(json.dumps({
        "starSpirits": {"total": len(final_stars), "constellations": len(set(s["constellation"] for s in final_stars)), "changed": stars_changed},
        "amulets": {"total": len(gc["amulets"]["list"]), "migrated": len(migrated_amulets), "changed": gc_changed},
        "quiz": {"total": len(quiz_rows), "changed": quiz_changed},
        "dongtianGrave": {"dongtians": len(dongtians), "graves": len(graves), "changed": dg_changed},
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
