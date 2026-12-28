"""Stage-5 hero dedupe: rewrite curated art/catalog artifacts to canonical ids.

This script is the one-time deterministic transformation that follows
``apply_hero_dedupe.py`` (heroes.json / skills.json / full-hero-catalog). It:

- renames the 12 hand-written seed design cards / audio profiles / VFX profiles
  to their canonical original ``hero_gen_<gid>`` ids (keeping the hand-authored
  art metadata), and swaps 戴礼 249 -> 256;
- removes the 15 original dirty rows from every derived catalog;
- rewrites aliases, produced-art ids, visual index, rig index and model
  manifest, then leaves the 27 non-produced tail rows for
  ``backfill_r3c_hero_meta.mjs`` to regenerate deterministically.
"""

from __future__ import annotations

import copy
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "data/tables/seed"
CLIENT = ROOT / "apps/client/src"
PUBLIC = ROOT / "apps/client/public"

QUALITY_BUDGET = {"BLUE": 12, "PURPLE": 18, "GOLD": 28, "RED": 44, "GOD": 64}
VIEW_POOL = ["SIDE_PROFILE", "FRONT_3Q_LOW", "HIGH_3Q", "BACK_GLANCE", "LOW_WIDE_DYNAMIC"]
POSTURE_POOL = [
    "UPRIGHT_COMMAND",
    "LUNGE_READY",
    "TWIST_S_CURVE",
    "ARCHED_BOW",
    "FAN_HALF_COVER",
    "ARMS_CROSS_COOL",
    "ELEVATED_STEP",
    "THRONE_LEAN",
    "FLOATING_SPELL",
]
MOOD_POOL = ["FIERCE", "CONFIDENT_SMILE", "ALOOF", "SERENE", "WILD"]
PRODUCED_COUNT = 394


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def replace_strings(value, old: str, new: str):
    if isinstance(value, str):
        return value.replace(old, new)
    if isinstance(value, list):
        return [replace_strings(item, old, new) for item in value]
    if isinstance(value, dict):
        return {k: replace_strings(v, old, new) for k, v in value.items()}
    return value


def main() -> None:
    heroes = read_json(SEED / "heroes.json")
    if len(heroes) != 421:
        raise SystemExit(f"expected 421 cleaned heroes, got {len(heroes)}")
    hero_by_id = {h["id"]: h for h in heroes}
    prefix = heroes[:PRODUCED_COUNT]
    tail = heroes[PRODUCED_COUNT:]
    prefix_ids = {h["id"] for h in prefix}
    tail_ids = {h["id"] for h in tail}

    dedupe = read_json(SEED / "hero-dedupe-map.json")
    entries = dedupe["entries"]
    seed_entries = [e for e in entries if e.get("oldGid") is None]
    dirty_entries = [e for e in entries if e.get("oldGid") is not None]
    seed_by_old = {e["oldId"]: e for e in seed_entries}
    seed_by_canonical = {e["canonicalId"]: e for e in seed_entries}
    dirty_by_old = {e["oldId"]: e for e in dirty_entries}
    old_to_canonical = {e["oldId"]: e["canonicalId"] for e in entries}

    # ------------------------------------------------------------------
    # 1) design cards
    # ------------------------------------------------------------------
    cards_path = SEED / "hero-design-cards.json"
    raw_cards = read_json(cards_path)
    if len(raw_cards) == 421:
        final_cards = raw_cards
    else:
        old_cards_by_id = {c["heroId"]: c for c in raw_cards}
        renamed_seed_cards: dict[str, dict] = {}
        for old_id, entry in seed_by_old.items():
            canonical = entry["canonicalId"]
            hero = hero_by_id[canonical]
            card = copy.deepcopy(old_cards_by_id[old_id])
            card = replace_strings(card, old_id, canonical)
            card["heroId"] = canonical
            card["name"] = hero["name"]
            card["quality"] = hero["quality"]
            card["faction"] = hero["faction"]
            if canonical == "hero_gen_3003":
                card["cutinView"] = "神威凛然，弓开满月，赤金流火自弦上迸射，星芒环绕身后"
                card["audioProfile"]["cutinStingId"] = "cutin_sting_god_hero_gen_3003"
            renamed_seed_cards[canonical] = card

        # 戴礼 249 -> 256 (keep the produced card's art metadata)
        da_li_card = copy.deepcopy(old_cards_by_id["hero_gen_249"])
        da_li_card = replace_strings(da_li_card, "hero_gen_249", "hero_gen_256")
        da_li_card["heroId"] = "hero_gen_256"
        da_li_card["name"] = hero_by_id["hero_gen_256"]["name"]
        da_li_card["quality"] = hero_by_id["hero_gen_256"]["quality"]
        da_li_card["faction"] = hero_by_id["hero_gen_256"]["faction"]
        renamed_seed_cards["hero_gen_256"] = da_li_card

        final_cards = []
        for hero in heroes:
            hid = hero["id"]
            if hid in renamed_seed_cards:
                card = renamed_seed_cards[hid]
            elif hid in old_cards_by_id:
                card = copy.deepcopy(old_cards_by_id[hid])
            else:
                raise SystemExit(f"missing source design card for {hid}")
            final_cards.append(card)

    # Repair adjacent (quality, weaponFamily) triple differences if quality
    # changes caused a violation; deterministic and logged.
    last_triple: dict[str, tuple[str, str, str]] = {}
    repairs: list[str] = []
    for idx, card in enumerate(final_cards):
        group = f"{card['quality']}:{card['weaponFamily']}"
        triple = (card["viewTag"], card["postureTag"], card["moodTag"])
        prev = last_triple.get(group)
        if prev is not None:
            diff = sum(1 for a, b in zip(prev, triple) if a != b)
            if diff < 2:
                chosen = None
                for k in range(60):
                    cand = (
                        VIEW_POOL[(idx + k) % len(VIEW_POOL)],
                        POSTURE_POOL[(idx + k) % len(POSTURE_POOL)],
                        MOOD_POOL[(idx + k) % len(MOOD_POOL)],
                    )
                    if sum(1 for a, b in zip(prev, cand) if a != b) >= 2:
                        chosen = cand
                        break
                if chosen is None:
                    raise SystemExit(f"unable to repair design card triple for {card['heroId']}")
                card["viewTag"], card["postureTag"], card["moodTag"] = chosen
                repairs.append(f"{card['heroId']} ({group}): {prev} -> {chosen}")
                triple = chosen
        last_triple[group] = triple
    if repairs:
        print("design-card adjacency repairs:")
        for item in repairs:
            print("  -", item)

    # Basic invariants before writing
    if len(final_cards) != len(heroes):
        raise SystemExit("cards length mismatch")
    for card, hero in zip(final_cards, heroes):
        if (
            card["heroId"] != hero["id"]
            or card["name"] != hero["name"]
            or card["quality"] != hero["quality"]
            or card["faction"] != hero["faction"]
        ):
            raise SystemExit(f"card/hero mismatch at {hero['id']}")
    priorities = [c["productionPriority"] for c in final_cards]
    if len(set(priorities)) != len(priorities):
        raise SystemExit("duplicate productionPriority after dedupe")
    write_json(cards_path, final_cards)

    compact = {}
    for c in final_cards:
        compact[c["heroId"]] = {
            "genderProfile": c["genderProfile"],
            "weaponFamily": c["weaponFamily"],
            "quality": c["quality"],
            "faction": c["faction"],
            "silhouetteHook": c["silhouetteHook"],
        }
    write_json(CLIENT / "assets/hero-design-cards.generated.json", compact)
    write_json(CLIENT / "assets/hero-produced-art-ids.generated.json", [h["id"] for h in prefix])

    # ------------------------------------------------------------------
    # 2) art aliases (27 tail rows)
    # ------------------------------------------------------------------
    old_aliases = read_json(CLIENT / "assets/hero-art-aliases.generated.json")
    new_aliases: dict[str, str] = {}
    for tail_hero in tail:
        hid = tail_hero["id"]
        target = old_aliases.get(hid)
        if target is None:
            raise SystemExit(f"tail hero {hid} missing old alias")
        target = old_to_canonical.get(target, target)
        if target not in prefix_ids or hero_by_id[target]["name"] != tail_hero["name"]:
            raise SystemExit(
                f"bad alias target for {hid}: {target} "
                f"(prefix={target in prefix_ids}, name={hero_by_id.get(target, {}).get('name')})"
            )
        new_aliases[hid] = target
    if set(new_aliases) != tail_ids:
        raise SystemExit("alias keys != tail hero ids")
    write_json(CLIENT / "assets/hero-art-aliases.generated.json", new_aliases)

    # ------------------------------------------------------------------
    # 3) audio profiles (prefix rows rewritten; tail regenerated by backfill)
    # ------------------------------------------------------------------
    audio_path = CLIENT / "audio/hero-audio-profiles.ts"
    audio_src = audio_path.read_text(encoding="utf-8").replace("\r\n", "\n")
    profile_re = re.compile(
        r"^\s*'([a-z0-9_]+)': \{ cast: '([^']+)', burst: '([^']+)', "
        r"personaPalette: '([A-Z_]+)', motifId: '([^']+)', "
        r"ultimateBurstId: '([^']+)', pitchScale: ([0-9.]+) \},$",
        re.MULTILINE,
    )
    old_profiles = {m.group(1): m.groups() for m in profile_re.finditer(audio_src)}
    card_by_id = {c["heroId"]: c for c in final_cards}
    new_lines: list[str] = []
    for hero in prefix:
        hid = hero["id"]
        if hid in seed_by_canonical:
            source = seed_by_canonical[hid]["oldId"]
        elif hid == "hero_gen_256":
            source = "hero_gen_249"
        else:
            source = hid
        if source not in old_profiles:
            raise SystemExit(f"missing audio profile source {source} for {hid}")
        _, cast, burst, _old_palette, _old_motif, _old_ult, pitch = old_profiles[source]
        ap = card_by_id[hid]["audioProfile"]
        new_lines.append(
            f"  '{hid}': {{ cast: '{cast}', burst: '{burst}', "
            f"personaPalette: '{ap['personaPalette']}', motifId: '{ap['motifId']}', "
            f"ultimateBurstId: '{ap['ultimateBurstId']}', pitchScale: {pitch} }},"
        )
    lines = audio_src.split("\n")
    open_idx = next(i for i, l in enumerate(lines) if l.startswith("export const HERO_AUDIO_PROFILES"))
    close_idx = next(i for i in range(open_idx + 1, len(lines)) if lines[i] == "};")
    lines = lines[: open_idx + 1] + new_lines + lines[close_idx:]
    audio_src = "\n".join(lines)
    audio_src = audio_src.replace("(395 heroes)", "(421 heroes)")
    audio_src = re.sub(
        r"/\*\* \d+ 武将显式音频画像表", "/** 421 武将显式音频画像表", audio_src
    )
    audio_path.write_text(audio_src, encoding="utf-8")

    # ------------------------------------------------------------------
    # 4) VFX profiles (prefix only; tail regenerated by backfill)
    # ------------------------------------------------------------------
    vfx_path = CLIENT / "scenes/battle/vfx/hero-vfx-profiles.generated.json"
    old_vfx = read_json(vfx_path)
    new_vfx: dict[str, dict] = {}
    for hero in prefix:
        hid = hero["id"]
        if hid in seed_by_canonical:
            source = seed_by_canonical[hid]["oldId"]
        elif hid == "hero_gen_256":
            source = "hero_gen_249"
        else:
            source = hid
        if source not in old_vfx:
            raise SystemExit(f"missing vfx profile source {source} for {hid}")
        profile = copy.deepcopy(old_vfx[source])
        profile["templateId"] = hid
        profile["quality"] = hero["quality"]
        profile["weaponFamily"] = card_by_id[hid]["weaponFamily"]
        profile["particleBudget"] = QUALITY_BUDGET[hero["quality"]]
        new_vfx[hid] = profile
    write_json(vfx_path, new_vfx)

    # ------------------------------------------------------------------
    # 5) visual index
    # ------------------------------------------------------------------
    vi_path = CLIENT / "assets/hero-visual-index.generated.json"
    vi = read_json(vi_path)
    old_vi_heroes = vi["heroes"]
    new_vi_heroes: dict[str, dict] = {}
    for key, entry in old_vi_heroes.items():
        if key == "hero_main_female":
            new_vi_heroes[key] = entry
            continue
        if key == "hero_gen_278":
            continue
        if key in seed_by_old:
            new_key = seed_by_old[key]["canonicalId"]
            new_entry = replace_strings(copy.deepcopy(entry), key, new_key)
        elif key == "hero_gen_249":
            new_key = "hero_gen_256"
            new_entry = replace_strings(copy.deepcopy(entry), key, new_key)
        else:
            new_key = key
            new_entry = entry
        if new_key in new_vi_heroes:
            raise SystemExit(f"visual-index collision at {new_key}")
        new_vi_heroes[new_key] = new_entry
    vi["heroes"] = new_vi_heroes
    if len(new_vi_heroes) != PRODUCED_COUNT + 1:
        raise SystemExit(f"unexpected visual-index size {len(new_vi_heroes)}")
    write_json(vi_path, vi)

    # ------------------------------------------------------------------
    # 6) rig index
    # ------------------------------------------------------------------
    rig_path = CLIENT / "assets/hero-rig-index.generated.json"
    rig = read_json(rig_path)
    old_rig_heroes = rig["heroes"]
    rigs = rig["rigs"]
    new_rig_heroes: dict[str, dict] = {}
    removed_usable = 0
    for key, value in old_rig_heroes.items():
        if key == "hero_gen_278":
            stem = value["stem"] if isinstance(value, dict) else value
            rig_entry = rigs.get(stem)
            if rig_entry and rig_entry.get("usable"):
                removed_usable += 1
            continue
        if key in seed_by_old:
            new_key = seed_by_old[key]["canonicalId"]
        elif key == "hero_gen_249":
            new_key = "hero_gen_256"
        else:
            new_key = key
        if new_key in new_rig_heroes:
            raise SystemExit(f"rig-index collision at {new_key}")
        new_rig_heroes[new_key] = value
    removed_count = len(old_rig_heroes) - len(new_rig_heroes)
    rig["heroes"] = new_rig_heroes
    rig["stats"]["heroesMapped"] = len(new_rig_heroes)
    rig["stats"]["heroesUsable"] = int(rig["stats"]["heroesUsable"]) - removed_usable
    if removed_count != 1:
        raise SystemExit(f"expected 1 removed rig mapping, got {removed_count}")
    write_json(rig_path, rig)

    # ------------------------------------------------------------------
    # 7) models manifest
    # ------------------------------------------------------------------
    manifest_path = PUBLIC / "assets/models/models-manifest.json"
    manifest = read_json(manifest_path)
    new_models = []
    for model in manifest["models"]:
        old_name = model["name"]
        if old_name == "hero_gen_278":
            continue
        new_name = old_to_canonical.get(old_name, old_name)
        if new_name != old_name:
            model = copy.deepcopy(model)
            for field in ("id", "name", "path", "source"):
                if isinstance(model.get(field), str):
                    model[field] = model[field].replace(old_name, new_name)
            model["quality"] = hero_by_id[new_name]["quality"]
        new_models.append(model)
    manifest["models"] = new_models
    manifest["counts"]["processed"] = len(new_models)
    manifest["counts"]["bytes"] = sum(int(m.get("bytes", 0)) for m in new_models)
    if len(new_models) != PRODUCED_COUNT:
        raise SystemExit(f"unexpected manifest model count {len(new_models)}")
    write_json(manifest_path, manifest)

    print(
        "dedupe artifacts rewritten: cards=%d produced=%d aliases=%d "
        "visual=%d rig=%d models=%d"
        % (
            len(final_cards),
            PRODUCED_COUNT,
            len(new_aliases),
            len(new_vi_heroes),
            len(new_rig_heroes),
            len(new_models),
        )
    )


if __name__ == "__main__":
    main()
