#!/usr/bin/env python3
"""剔除原版 equipment_accessorys 中 name=null、icon=16 的未实装占位行。"""
import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ITEMS_PATH = REPO_ROOT / "data" / "tables" / "seed" / "items.json"


def is_placeholder_accessory(item: dict) -> bool:
    item_id = str(item.get("id") or "")
    name = str(item.get("name") or "").strip()
    icon = str(item.get("icon") or "").strip().lower()
    return bool(re.match(r"^(?:equip|item_orig)_acc_\d+$", item_id)) and (
        icon == "icon_acc_16" or re.fullmatch(r"饰品\d+", name) is not None
    )


def main() -> None:
    items = json.loads(ITEMS_PATH.read_text(encoding="utf-8"))
    kept = [item for item in items if not is_placeholder_accessory(item)]
    ITEMS_PATH.write_text(
        json.dumps(kept, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(json.dumps({"before": len(items), "removed": len(items) - len(kept), "after": len(kept)}))


if __name__ == "__main__":
    main()
