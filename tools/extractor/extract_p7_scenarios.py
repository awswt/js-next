"""Phase 7 WT-1 剧情提取脚本：原版已解码 device JSON (scenarios + scenario_sections) -> data/tables/seed/p7-scenarios.json。

只读读取 js-origin/extracted/tables/device，
清洗富文本颜色标签并映射至当前 75 章 450 关与 395 名武将，输出紧凑规范 JSON。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

_SCRIPT_DIR = Path(__file__).resolve().parent
if str(_SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPT_DIR))

from config import REPO_ROOT  # noqa: E402

_EXTRACT_DIR = REPO_ROOT / "scripts" / "extract"
if str(_EXTRACT_DIR) not in sys.path:
    sys.path.insert(0, str(_EXTRACT_DIR))

from lib.origin_tables import (  # noqa: E402
    load_table,
    resolve_origin_dir,
    table_exists,
)

SEED_DIR = REPO_ROOT / "data" / "tables" / "seed"
DEFAULT_OUT = SEED_DIR / "p7-scenarios.json"

# 战役映射表（未按 chapterName 直接命中的原版战役 -> 目标章节与分类）
SIDE_CAMPAIGN_CHAPTER_MAP: dict[int, tuple[int, str]] = {
    # Ch.1 封印之地（原版废城斩妖主线与初版存档）
    1: (1, "MAIN"),
    42: (1, "SIDE_STORY"),
    # Ch.71 镇妖塔（十绝阵、冰封岐山等旧版经典封神闯关）
    12: (71, "SIDE_STORY"),
    30: (71, "SIDE_STORY"),
    23: (71, "SIDE_STORY"),
    28: (71, "SIDE_STORY"),
    48: (71, "SIDE_STORY"),
    51: (71, "SIDE_STORY"),
    52: (71, "SIDE_STORY"),
    53: (71, "SIDE_STORY"),
    # Ch.72 地宫探宝（旧版封神前传与数值测试战役）
    2: (72, "SIDE_STORY"),
    3: (72, "SIDE_STORY"),
    80: (72, "TUTORIAL"),
    # Ch.73 英雄外传·赤壁（三国外传与经典三国遗珠）
    258: (73, "SIDE_STORY"),
    259: (73, "SIDE_STORY"),
    260: (73, "SIDE_STORY"),
    868: (73, "SIDE_STORY"),
    59: (73, "SIDE_STORY"),
    61: (73, "SIDE_STORY"),
    690: (73, "SIDE_STORY"),
    # Ch.74 英雄外传·封神（封神传记与旧版封神支线）
    5: (74, "SIDE_STORY"),
    7: (74, "SIDE_STORY"),
    8: (74, "SIDE_STORY"),
    11: (74, "SIDE_STORY"),
    13: (74, "SIDE_STORY"),
    29: (74, "SIDE_STORY"),
    50: (74, "SIDE_STORY"),
    343: (74, "SIDE_STORY"),
    344: (74, "SIDE_STORY"),
    345: (74, "SIDE_STORY"),
    363: (74, "SIDE_STORY"),
    364: (74, "SIDE_STORY"),
    365: (74, "SIDE_STORY"),
    366: (74, "SIDE_STORY"),
    367: (74, "SIDE_STORY"),
    664: (74, "SIDE_STORY"),
    665: (74, "SIDE_STORY"),
    666: (74, "SIDE_STORY"),
    667: (74, "SIDE_STORY"),
    692: (74, "SIDE_STORY"),
    693: (74, "SIDE_STORY"),
    694: (74, "SIDE_STORY"),
    695: (74, "SIDE_STORY"),
    696: (74, "SIDE_STORY"),
    723: (74, "SIDE_STORY"),
    725: (74, "SIDE_STORY"),
    726: (74, "SIDE_STORY"),
    774: (74, "SIDE_STORY"),
    775: (74, "SIDE_STORY"),
    776: (74, "SIDE_STORY"),
    777: (74, "SIDE_STORY"),
    778: (74, "SIDE_STORY"),
}

EARLY_LEVELUP_IDS = {12, 13, 14, 15, 16, 17, 242, 243, 244}
PROLOGUE_PRE_IDS = {1130, 466}
PROLOGUE_POST_IDS = {1132, 465, 818}

VALID_RAW_TRIGGERS = {
    "visible",
    "clickf",
    "attackf",
    "victoryf",
    "failure",
    "system",
    "prologue",
    "city",
    "levelup",
    "chest",
}


def clean_dialogue_text(raw: Any) -> str:
    """剥离原版富文本颜色标签与控制符，保留可读对白与 `{player}` 占位符。"""
    if raw is None:
        return "……"
    s = str(raw).replace("\r\n", "\n").replace("\r", "\n")
    # 修复原版策划手误多打一位的 #c=ccfffff
    s = re.sub(r"#c=ccfffff", "", s, flags=re.IGNORECASE)
    # 清除标准 6 位十六进制颜色标签（含可选分号）
    s = re.sub(r"#c=[0-9a-fA-F]{6};?", "", s)
    # 清除 4 位简写颜色标签（如 #c=ffff）
    s = re.sub(r"#c=[0-9a-fA-F]{4}(?![0-9a-fA-F])", "", s)
    # 统一主角名占位符
    s = s.replace("#me", "{player}")
    # 清洗原版表情符号标记 #偷笑 / #大笑
    s = s.replace("#偷笑", "（偷笑）").replace("#大笑", "（大笑）")
    # 折叠多余空格但保留段落换行
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in s.split("\n")]
    cleaned = "\n".join(line for line in lines if line).strip()
    return cleaned if cleaned else "……"


def _int(value: Any, default: int = 0) -> int:
    try:
        if isinstance(value, bool):
            return int(value)
        if isinstance(value, (int, float)):
            return int(round(value))
        return int(float(str(value).strip()))
    except (TypeError, ValueError):
        return default


def resolve_trigger(scen: dict[str, Any]) -> tuple[str, str]:
    """返回 (trigger: PRE_BATTLE|POST_BATTLE, rawTrigger)。"""
    raw_id = _int(scen.get("id"))
    stype = scen.get("idscenario_type")
    p0 = str(scen.get("param0") or "").strip().lower()

    if raw_id in PROLOGUE_PRE_IDS:
        return ("PRE_BATTLE", "prologue")
    if raw_id in PROLOGUE_POST_IDS:
        return ("POST_BATTLE", "city")
    if stype == 2:
        return ("POST_BATTLE", "levelup")
    if stype == 3:
        return ("POST_BATTLE", "chest")
    if stype == 4:
        return ("POST_BATTLE", "city")

    if p0 in ("visible", "clickf", "attackf"):
        return ("PRE_BATTLE", p0)
    if p0 in ("victoryf", "failure", "system"):
        return ("POST_BATTLE", p0)
    return ("PRE_BATTLE", "attackf")


def build_chapter_matcher(
    stages: list[dict[str, Any]],
    camps_by_id: dict[int, dict[str, Any]],
    troops_by_cid: dict[int, list[dict[str, Any]]],
    scen_by_p1: dict[int, list[dict[str, Any]]],
) -> tuple[dict[int, list[dict[str, Any]]], dict[int, int]]:
    """建立 75 章列表与原版战役 ID -> 目标章节号映射。"""
    chapters: dict[int, list[dict[str, Any]]] = {}
    for st in stages:
        chapters.setdefault(int(st["chapter"]), []).append(st)
    for ch in chapters:
        chapters[ch].sort(key=lambda x: int(x["index"]))

    cid_to_chapter: dict[int, int] = {}
    for ch in range(3, 71):
        cname = chapters[ch][0]["chapterName"]
        cands = [cid for cid, c in camps_by_id.items() if c.get("name") == cname]
        best_cid = None
        best_score = (-1, -1)
        for cid in cands:
            tmsgs = {str(tr.get("message") or "") for tr in troops_by_cid.get(cid, [])}
            overlap = sum(1 for st in chapters[ch] if st["name"] in tmsgs)
            score = (overlap, len(scen_by_p1.get(cid, [])))
            if score > best_score:
                best_score = score
                best_cid = cid
        if best_cid is not None:
            cid_to_chapter[best_cid] = ch

    return chapters, cid_to_chapter


def map_troop_to_stage(
    cid: int,
    troop_param: int,
    target_chapter: int,
    chapters: dict[int, list[dict[str, Any]]],
    troops_by_cid: dict[int, list[dict[str, Any]]],
) -> str:
    """将原版战役内据点编号 param2 保序映射到目标章节的 1..6 关。"""
    ch_stages = chapters[target_chapter]
    troops = troops_by_cid.get(cid, [])
    if not troops:
        idx = (max(0, troop_param - 1) % len(ch_stages))
        return ch_stages[idx]["id"]

    # 1) 优先尝试据点消息与关卡名直接匹配
    stage_by_name = {st["name"]: st for st in ch_stages}
    for pos, tr in enumerate(troops):
        tid = _int(tr.get("idtroop"), _int(tr.get("id")))
        if tid == troop_param or _int(tr.get("id")) == troop_param:
            msg = str(tr.get("message") or "")
            if msg in stage_by_name:
                return stage_by_name[msg]["id"]
            # 2) 未直接命中关卡名时，按据点在战役内的相对位置分桶到 6 关
            bucket = min(len(ch_stages) - 1, (pos * len(ch_stages)) // max(1, len(troops)))
            return ch_stages[bucket]["id"]

    # 3) param2 不在 troop 列表内时做兜底分桶
    bucket = min(len(ch_stages) - 1, max(0, troop_param - 1) * len(ch_stages) // max(1, len(troops)))
    return ch_stages[bucket]["id"]


def extract_scenarios(source_dir: Path | None, stages_path: Path, heroes_path: Path) -> list[dict[str, Any]]:
    origin = resolve_origin_dir(source_dir)
    needed = (
        "general_templates",
        "campaigns",
        "campaign_troops",
        "scenarios",
        "scenario_sections",
    )
    tables: dict[str, list[dict[str, Any]]] = {
        name: load_table(name, origin) for name in needed if table_exists(name, origin)
    }

    stages: list[dict[str, Any]] = json.loads(stages_path.read_text(encoding="utf-8"))
    heroes: list[dict[str, Any]] = json.loads(heroes_path.read_text(encoding="utf-8"))

    hero_by_id = {h["id"]: h for h in heroes}
    hero_by_name = {h["name"]: h for h in heroes}
    raw_gens = {g["id"]: g for g in tables.get("general_templates", []) if "id" in g}

    camps_by_id = {int(c["id"]): c for c in tables.get("campaigns", []) if isinstance(c.get("id"), int)}
    troops_by_cid: dict[int, list[dict[str, Any]]] = {}
    for tr in tables.get("campaign_troops", []):
        cid = _int(tr.get("idcampaign"), -1)
        if cid >= 0:
            troops_by_cid.setdefault(cid, []).append(tr)
    for cid in troops_by_cid:
        troops_by_cid[cid].sort(key=lambda x: (_int(x.get("idtroop"), _int(x.get("id"))), _int(x.get("id"))))

    raw_scens = sorted(tables.get("scenarios", []), key=lambda x: _int(x.get("id")))
    raw_secs = tables.get("scenario_sections", [])

    secs_by_scen: dict[int, list[dict[str, Any]]] = {}
    for sec in raw_secs:
        scid = _int(sec.get("idscenario"), -1)
        if scid >= 0:
            secs_by_scen.setdefault(scid, []).append(sec)
    for scid in secs_by_scen:
        secs_by_scen[scid].sort(key=lambda x: (_int(x.get("idsection"), 0), _int(x.get("id"))))

    scen_by_p1: dict[int, list[dict[str, Any]]] = {}
    for sc in raw_scens:
        if sc.get("idscenario_type") == 1 and str(sc.get("param1", "")).isdigit():
            scen_by_p1.setdefault(int(sc["param1"]), []).append(sc)

    chapters, cid_to_chapter = build_chapter_matcher(stages, camps_by_id, troops_by_cid, scen_by_p1)

    stage_order_counter: dict[tuple[str, str], int] = {}
    out_rows: list[dict[str, Any]] = []

    for sc in raw_scens:
        raw_id = _int(sc.get("id"))
        stype = sc.get("idscenario_type")
        trigger, raw_trigger = resolve_trigger(sc)
        if raw_trigger not in VALID_RAW_TRIGGERS:
            raise ValueError(f"非法 rawTrigger={raw_trigger} (scen={raw_id})")

        source_cid: int | None = None
        source_cname: str | None = None

        if raw_id in PROLOGUE_PRE_IDS or raw_id in PROLOGUE_POST_IDS:
            target_chapter = 1
            stage_id = "stage_1_1"
            category = "PROLOGUE"
            title = str(sc.get("name") or "序章 · 天命初醒").strip()
        elif stype == 2:
            if raw_id in EARLY_LEVELUP_IDS:
                target_chapter = 2
                idx = (raw_id % 6)
                stage_id = chapters[2][idx]["id"]
            else:
                target_chapter = 72
                idx = (raw_id % 6)
                stage_id = chapters[72][idx]["id"]
            category = "TUTORIAL"
            title = str(sc.get("name") or f"修行指引 · {raw_id}").strip()
        elif stype == 3:
            target_chapter = 72
            stage_id = "stage_72_1"
            category = "TUTORIAL"
            title = str(sc.get("name") or "地宫宝箱奇遇").strip()
        elif stype == 1 and str(sc.get("param1", "")).isdigit():
            source_cid = int(sc["param1"])
            camp = camps_by_id.get(source_cid)
            source_cname = str(camp.get("name") or "").strip() if camp else None
            if source_cname == "":
                source_cname = None

            troop_param = _int(sc.get("param2"), 1)
            if source_cid in cid_to_chapter:
                target_chapter = cid_to_chapter[source_cid]
                category = "MAIN"
            elif source_cid in SIDE_CAMPAIGN_CHAPTER_MAP:
                target_chapter, category = SIDE_CAMPAIGN_CHAPTER_MAP[source_cid]
            else:
                # 节日/活动幻境等统一归入第 75 章无尽幻境
                target_chapter = 75
                category = "EVENT"

            stage_id = map_troop_to_stage(source_cid, troop_param, target_chapter, chapters, troops_by_cid)
            ch_name = chapters[target_chapter][0]["chapterName"]
            title = source_cname or str(sc.get("name") or ch_name).strip()
        else:
            target_chapter = 75
            stage_id = "stage_75_1"
            category = "EVENT"
            title = str(sc.get("name") or "幻境残章").strip()

        raw_lines = secs_by_scen.get(raw_id, [])
        if not raw_lines:
            raise ValueError(f"剧情 {raw_id} 没有任何对白行")

        parsed_lines: list[dict[str, Any]] = []
        for idx, sec in enumerate(raw_lines):
            gid = sec.get("idgeneral_template")
            side = "RIGHT" if _int(sec.get("layout"), 2) == 4 else "LEFT"
            text = clean_dialogue_text(sec.get("content"))

            speaker_kind = "NARRATOR"
            speaker_name = "旁白"
            hero_id: str | None = None
            faction = "SHEN"

            if gid is not None:
                gid_int = _int(gid)
                cand_hero = hero_by_id.get(f"hero_gen_{gid_int}")
                if not cand_hero:
                    raw_gen = raw_gens.get(gid_int)
                    raw_gname = str(raw_gen.get("name") or "").strip() if raw_gen else ""
                    if raw_gname in hero_by_name:
                        cand_hero = hero_by_name[raw_gname]

                if cand_hero:
                    speaker_kind = "HERO"
                    speaker_name = cand_hero["name"]
                    hero_id = cand_hero["id"]
                    faction = cand_hero["faction"]
                else:
                    raw_gen = raw_gens.get(gid_int)
                    raw_gname = str(raw_gen.get("name") or "").strip() if raw_gen else ""
                    if gid_int == 1 or raw_gname == "系统":
                        speaker_kind = "SYSTEM"
                        speaker_name = "系统"
                        faction = "SHEN"
                    elif raw_gname in ("？？？", ""):
                        speaker_kind = "NARRATOR"
                        speaker_name = "神秘人"
                        faction = "QUN"
                    else:
                        speaker_kind = "NARRATOR"
                        speaker_name = raw_gname[:32]
                        faction = "QUN"
            else:
                # 无武将模板时区分主角对白 / 系统播报 / 旁白
                is_bracket_aside = text.startswith("（") and text.endswith("）")
                if raw_id in (465, 466, 1130, 1132) and not (is_bracket_aside and raw_id == 466):
                    speaker_kind = "PLAYER"
                    speaker_name = "{player}"
                    hero_id = "hero_main"
                    faction = "SHEN"
                elif raw_trigger == "system" or (is_bracket_aside and ("开放" in text or "开启" in text or "系统" in text)):
                    speaker_kind = "SYSTEM"
                    speaker_name = "仙城灵谕"
                    faction = "SHEN"

            line_obj: dict[str, Any] = {
                "index": idx,
                "speakerKind": speaker_kind,
                "speakerName": speaker_name,
                "faction": faction,
                "side": side,
                "text": text,
            }
            if hero_id:
                line_obj["heroId"] = hero_id
            parsed_lines.append(line_obj)

        key = (stage_id, trigger)
        order = stage_order_counter.get(key, 0)
        stage_order_counter[key] = order + 1

        entry: dict[str, Any] = {
            "id": f"scen_{raw_id}",
            "rawId": raw_id,
            "chapter": target_chapter,
            "stageId": stage_id,
            "trigger": trigger,
            "rawTrigger": raw_trigger,
            "category": category,
            "title": title[:64],
            "order": order,
            "lines": parsed_lines,
        }
        if source_cid is not None:
            entry["sourceCampaignId"] = source_cid
        if source_cname:
            entry["sourceCampaignName"] = source_cname[:64]

        out_rows.append(entry)

    # 按章节 -> 关卡 -> 触发时机 -> 剧情分类权重 -> 原版阶段权重 -> rawId 排序，并重排连续 order
    category_rank = {
        "PROLOGUE": 0,
        "MAIN": 1,
        "TUTORIAL": 2,
        "SIDE_STORY": 3,
        "EVENT": 4,
    }
    raw_trigger_rank = {
        "prologue": 0,
        "visible": 1,
        "clickf": 2,
        "attackf": 3,
        "city": 4,
        "victoryf": 5,
        "system": 6,
        "levelup": 7,
        "chest": 8,
        "failure": 9,
    }
    stage_index_map = {st["id"]: (int(st["chapter"]), int(st["index"])) for st in stages}
    out_rows.sort(
        key=lambda r: (
            stage_index_map[r["stageId"]][0],
            stage_index_map[r["stageId"]][1],
            0 if r["trigger"] == "PRE_BATTLE" else 1,
            category_rank.get(r["category"], 9),
            raw_trigger_rank.get(r["rawTrigger"], 9),
            r["rawId"],
        )
    )
    recount: dict[tuple[str, str], int] = {}
    for row in out_rows:
        k = (row["stageId"], row["trigger"])
        idx = recount.get(k, 0)
        row["order"] = idx
        recount[k] = idx + 1
    return out_rows


def main() -> int:
    parser = argparse.ArgumentParser(description="提取原版 919 段剧情与 4,245 条对白至 p7-scenarios.json")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="输出 JSON 路径")
    args = parser.parse_args()

    stages_path = SEED_DIR / "stages.json"
    heroes_path = SEED_DIR / "heroes.json"

    rows = extract_scenarios(None, stages_path, heroes_path)
    total_lines = sum(len(r["lines"]) for r in rows)
    covered_chapters = len({r["chapter"] for r in rows})
    covered_stages = len({r["stageId"] for r in rows})

    args.out.parent.mkdir(parents=True, exist_ok=True)
    # 紧凑单行 JSON 以大幅压缩仓储体积
    args.out.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    size_kb = args.out.stat().st_size / 1024.0

    print(
        f"[extract_p7_scenarios] scenarios={len(rows)} lines={total_lines} "
        f"chapters={covered_chapters}/75 stages={covered_stages}/450 size={size_kb:.1f}KB -> {args.out}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
