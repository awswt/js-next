"""Apply the Stage-5 hero dedupe map to seed tables and regenerate the client catalog.

Canonical hero ids are original ``general_templates`` ids (``hero_gen_<gid>``).
The 12 hand-written seed heroes are removed and their canonical original rows are
promoted into the already-produced prefix (rows 0..393) so produced art indices stay
stable. The 15 original placeholder / same-quality stub rows are removed and mapped
to their canonical original rows in saves and seed data.

The script is idempotent: once the map has been applied, it only validates and
regenerates the derived client catalog.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
SEED_DIR = ROOT / "data" / "tables" / "seed"
CLIENT_GEN_PATH = ROOT / "apps" / "client" / "src" / "assets" / "full-hero-catalog.generated.json"
MAP_PATH = SEED_DIR / "hero-dedupe-map.json"

BASE_SEED_HERO_COUNT = 13
PRODUCED_PREFIX_COUNT = 395
EXPECTED_HERO_COUNT = 421
EXPECTED_PRODUCED_COUNT = 394


def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value: Any, *, compact: bool = False) -> None:
    if compact:
        text = json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"
    else:
        text = json.dumps(value, ensure_ascii=False, indent=2) + "\n"
    path.write_text(text, encoding="utf-8")


def build_client_catalog(heroes: list[dict[str, Any]], skills: list[dict[str, Any]]) -> list[dict[str, Any]]:
    skills_by_id = {s["id"]: s for s in skills}
    catalog: list[dict[str, Any]] = []
    for hero in heroes:
        sk_list = []
        for sid in hero["skillIds"]:
            sk = skills_by_id.get(sid)
            if not sk:
                raise ValueError(f"hero {hero['id']} references missing skill {sid}")
            sk_list.append(
                {
                    "id": sk["id"],
                    "name": sk["name"],
                    "kind": "普攻" if sk["type"] == "NORMAL" else ("绝技" if sk["type"] == "ULTIMATE" else "天赋"),
                    "summary": sk["description"],
                }
            )
        catalog.append(
            {
                "templateId": hero["id"],
                "name": hero["name"],
                "title": hero["title"],
                "faction": hero["faction"],
                "heroClass": hero["heroClass"],
                "quality": hero["quality"],
                "bio": hero["description"],
                "baseStats": hero["base"],
                "skills": sk_list,
            }
        )
    return catalog


def validate(heroes: list[dict[str, Any]], skills: list[dict[str, Any]], dedupe: dict[str, Any]) -> None:
    entries = dedupe["entries"]
    removed_hero_ids = {e["oldId"] for e in entries}
    canonical_ids = {e["canonicalId"] for e in entries}
    hero_ids = [h["id"] for h in heroes]
    if len(hero_ids) != len(set(hero_ids)):
        raise ValueError("duplicate hero ids after dedupe")
    if len(heroes) != EXPECTED_HERO_COUNT:
        raise ValueError(f"expected {EXPECTED_HERO_COUNT} heroes, got {len(heroes)}")
    if heroes[0]["id"] != "hero_main":
        raise ValueError("hero_main must remain the first hero")
    leaked = removed_hero_ids & set(hero_ids)
    if leaked:
        raise ValueError(f"removed hero ids still present: {sorted(leaked)}")
    missing = canonical_ids - set(hero_ids)
    if missing:
        raise ValueError(f"canonical hero ids missing: {sorted(missing)}")
    name_quality: dict[tuple[str, str], str] = {}
    for hero in heroes:
        if hero["name"].strip() == "？？？":
            raise ValueError(f"placeholder hero name remains: {hero['id']} {hero['name']}")
        key = (hero["name"], hero["quality"])
        if key in name_quality:
            raise ValueError(
                f"same name+quality collision after dedupe: {key} ({name_quality[key]} vs {hero['id']})"
            )
        name_quality[key] = hero["id"]
    skill_ids = {s["id"] for s in skills}
    removed_skills = set(dedupe.get("removedSkills", []))
    leaked_skills = removed_skills & skill_ids
    if leaked_skills:
        raise ValueError(f"removed skills still present: {sorted(leaked_skills)}")
    for hero in heroes:
        for sid in hero["skillIds"]:
            if sid not in skill_ids:
                raise ValueError(f"hero {hero['id']} references missing skill {sid}")


def main() -> None:
    dedupe = load_json(MAP_PATH)
    entries = dedupe["entries"]
    heroes: list[dict[str, Any]] = load_json(SEED_DIR / "heroes.json")
    skills: list[dict[str, Any]] = load_json(SEED_DIR / "skills.json")

    legacy_ids = {e["oldId"] for e in entries}
    current_ids = {h["id"] for h in heroes}
    if legacy_ids & current_ids:
        if len(heroes) != 448:
            raise ValueError(f"unexpected pre-dedupe hero count: {len(heroes)}")
        seed_heroes = heroes[:BASE_SEED_HERO_COUNT]
        if seed_heroes[0]["id"] != "hero_main":
            raise ValueError("expected hero_main at index 0")
        produced_prefix_old = heroes[BASE_SEED_HERO_COUNT:PRODUCED_PREFIX_COUNT]
        tail_old = heroes[PRODUCED_PREFIX_COUNT:]
        by_id = {h["id"]: h for h in heroes}

        seed_collisions = [e for e in entries if e["oldId"].startswith("hero_") and not e["oldId"].startswith("hero_gen_")]
        # Preserve original seed slot order: hero_main, guanyu, zhangfei, zhaoyun, ...
        seed_order = [h["id"] for h in seed_heroes[1:]]
        collision_by_old = {e["oldId"]: e for e in seed_collisions}
        if set(seed_order) != set(collision_by_old):
            raise ValueError(f"seed collisions do not match hero seed order: {seed_order}")
        canonical_seed_rows = [by_id[collision_by_old[old_id]["canonicalId"]] for old_id in seed_order]

        new_produced: list[dict[str, Any]] = []
        replaced_249 = False
        for row in produced_prefix_old:
            rid = row["id"]
            if rid == "hero_gen_278":
                continue
            if rid == "hero_gen_249":
                new_produced.append(by_id["hero_gen_256"])
                replaced_249 = True
                continue
            new_produced.append(row)
        if not replaced_249:
            raise ValueError("expected produced row hero_gen_249 to replace with hero_gen_256")

        excluded_tail = legacy_ids | {e["canonicalId"] for e in seed_collisions} | {"hero_gen_256"}
        new_tail = [row for row in tail_old if row["id"] not in excluded_tail]
        heroes = [seed_heroes[0], *canonical_seed_rows, *new_produced, *new_tail]
        if len(heroes) != EXPECTED_HERO_COUNT:
            raise ValueError(f"dedupe produced {len(heroes)} heroes, expected {EXPECTED_HERO_COUNT}")

        removed_skills = set(dedupe.get("removedSkills", []))
        skills = [s for s in skills if s["id"] not in removed_skills]

        write_json(SEED_DIR / "heroes.json", heroes)
        write_json(SEED_DIR / "skills.json", skills)

    validate(heroes, skills, dedupe)
    write_json(CLIENT_GEN_PATH, build_client_catalog(heroes, skills), compact=True)

    produced_count = PRODUCED_PREFIX_COUNT - 1
    print(
        f"hero dedupe ok: heroes={len(heroes)} produced_prefix={produced_count} "
        f"non_produced={len(heroes) - produced_count} skills={len(skills)}"
    )


if __name__ == "__main__":
    main()
