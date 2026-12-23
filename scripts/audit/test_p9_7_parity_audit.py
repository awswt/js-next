from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path


SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import p9_7_parity_audit as audit  # noqa: E402


class ConstantContractTests(unittest.TestCase):
    def test_table_counts_match_p97_contract(self) -> None:
        self.assertEqual(len(audit.LIMITED_SHOP_TABLES), 2)
        self.assertEqual(sum(audit.LIMITED_SHOP_TABLES.values()), 18_870)
        self.assertEqual(len(audit.FESTIVAL_TABLES), 11)
        self.assertEqual(sum(audit.FESTIVAL_TABLES.values()), 1_654)
        self.assertEqual(len(audit.MONETIZATION_TABLES), 29)
        self.assertEqual(sum(audit.MONETIZATION_TABLES.values()), 885)
        self.assertEqual(len(audit.COMMERCIAL_TABLES), 42)
        self.assertEqual(sum(audit.COMMERCIAL_TABLES.values()), audit.EXPECTED_COMMERCIAL_ROWS)
        self.assertEqual(sum(audit.CREATION_TABLES.values()), audit.EXPECTED_CREATION_ROWS)


class SeedAuditTests(unittest.TestCase):
    def test_named_arrays_accept_snake_and_camel_case(self) -> None:
        document = {
            "sourceSummary": {"shop_limits": 1, "shopLimitItems": 2},
            "tables": {
                "shop_limits": [{"id": 1}],
                "shopLimitItems": [{"id": 1}, {"id": 2}],
            },
        }
        self.assertEqual(len(audit.find_named_lists(document, "shop_limits")), 1)
        self.assertEqual(len(audit.find_named_lists(document, "shop_limit_items")), 1)

    def test_seed_group_checks_actual_rows_and_source_summary(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            seed_path = root / "data/tables/seed/p97-test.json"
            seed_path.parent.mkdir(parents=True)
            seed_path.write_text(
                json.dumps(
                    {
                        "sourceSummary": {"first_recharge_awards": 2},
                        "firstRechargeAwards": [{"id": 1}, {"id": 2}],
                    }
                ),
                encoding="utf-8",
            )
            report = audit.AuditReport()
            rows, totals = audit.audit_seed_group(
                root,
                "wp18",
                "data/tables/seed/p97-test.json",
                {"first_recharge_awards": 2},
                report,
            )
            self.assertEqual(totals, {"expected": 2, "actual": 2})
            self.assertEqual(len(rows["first_recharge_awards"]), 2)
            self.assertEqual(report.errors, [])

            seed_path.write_text(
                json.dumps(
                    {
                        "sourceSummary": {"first_recharge_awards": 3},
                        "firstRechargeAwards": [{"id": 1}],
                    }
                ),
                encoding="utf-8",
            )
            broken = audit.AuditReport()
            audit.audit_seed_group(
                root,
                "wp18",
                "data/tables/seed/p97-test.json",
                {"first_recharge_awards": 2},
                broken,
            )
            self.assertTrue(any("行数不符" in error for error in broken.errors))
            self.assertTrue(any("sourceSummary" in error for error in broken.errors))


class SkillSoundMappingTests(unittest.TestCase):
    def _fixture(self, root: Path) -> tuple[Path, audit.ManifestInfo]:
        sfx_dir = root / "apps/client/public/assets/audio/sfx_v2"
        sfx_dir.mkdir(parents=True)
        (sfx_dir / "legacy_a.mp3").write_bytes(b"ID3legacy-a")
        (sfx_dir / "legacy_b.mp3").write_bytes(b"ID3legacy-b")
        manifest = {
            "events": [
                {"eventKey": "battle.legacy.a", "file": "legacy_a.mp3"},
                {"eventKey": "battle.legacy.b", "file": "legacy_b.mp3"},
            ],
            "aliases": {"legacy.a": "battle.legacy.a"},
            "legacyAliases": {"b": "battle.legacy.b"},
            "selfCheck": {"expectedCount": 2, "generatedCount": 2, "allPassed": True},
        }
        (sfx_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        report = audit.AuditReport()
        info = audit.parse_manifest_info(sfx_dir, report)
        self.assertIsNotNone(info)
        self.assertEqual(report.errors, [])
        return sfx_dir, info

    def test_skill_mapping_resolves_event_key_alias_and_direct_file(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir, manifest = self._fixture(root)
            evidence = audit.MappingEvidence()
            evidence.add_index(0, "legacy.a", "test")
            evidence.add_id(7, {"hit": "battle.legacy.b"}, "test")
            expected = [
                {"index": 0, "id": 0, "hasExplicitId": 0},
                {"index": 1, "id": 7, "hasExplicitId": 1},
            ]
            ok, details = audit.validate_skill_sound_mapping(
                evidence,
                expected,
                manifest,
                sfx_dir,
                {},
            )
            self.assertTrue(ok, details["errors"])
            self.assertEqual(details["mapped"], 2)
            self.assertEqual(details["expected"], 2)

    def test_skill_mapping_reports_unregistered_or_missing_mp3(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir, manifest = self._fixture(root)
            (sfx_dir / "legacy_b.mp3").unlink()
            evidence = audit.MappingEvidence()
            evidence.add_id(7, "battle.legacy.b", "test")
            expected = [{"index": 7, "id": 7, "hasExplicitId": 1}]
            ok, details = audit.validate_skill_sound_mapping(
                evidence,
                expected,
                manifest,
                sfx_dir,
                {},
            )
            self.assertFalse(ok)
            self.assertTrue(any("不存在" in error for error in details["errors"]))

    def test_json_sidecar_mapping_is_discovered(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir, manifest = self._fixture(root)
            sidecar = sfx_dir / "skill-sounds-map.json"
            sidecar.write_text(
                json.dumps(
                    {
                        "skillSounds": [
                            {"sourceIndex": 0, "file": "legacy_a.mp3"},
                            {"sourceIndex": 1, "sfx": "battle.legacy.b"},
                        ]
                    }
                ),
                encoding="utf-8",
            )
            evidence = audit.collect_json_mapping_evidence(root, sfx_dir, manifest)
            self.assertIn(0, evidence.by_index)
            self.assertIn(1, evidence.by_index)
            self.assertTrue(any("skill-sounds-map.json" in source for source in evidence.sources))

    def test_manifest_legacy_events_and_skill_sound_mappings_schema(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            sfx_dir = root / "apps/client/public/assets/audio/sfx_v2"
            sfx_dir.mkdir(parents=True)
            (sfx_dir / "legacy_a.mp3").write_bytes(b"ID3legacy-a")
            (sfx_dir / "legacy_b.mp3").write_bytes(b"ID3legacy-b")
            mapping_rows = [
                {
                    "index": 0,
                    "id": None,
                    "cues": [{"role": "default", "sourceName": "legacy_a", "file": "legacy_a.mp3"}],
                    "resolved": True,
                },
                {
                    "index": 1,
                    "id": 7,
                    "cues": [{"role": "hit", "sourceName": "legacy_b", "path": "audio/sfx_v2/legacy_b.mp3"}],
                    "resolved": True,
                },
            ]
            for index in range(2, 291):
                mapping_rows.append(
                    {
                        "index": index,
                        "id": 1000 + index,
                        "cues": [{"role": "hit", "sourceName": "legacy_b", "file": "legacy_b.mp3"}],
                        "resolved": True,
                    }
                )
            (sfx_dir / "manifest.json").write_text(
                json.dumps(
                    {
                        "legacyBattleEvents": [
                            {"eventKey": "legacy.a", "sourceName": "legacy_a", "file": "legacy_a.mp3"},
                            {"eventKey": "legacy.b", "sourceName": "legacy_b", "file": "legacy_b.mp3"},
                        ],
                        "skillSoundMappings": {
                            "rowCount": 291,
                            "mappedRowCount": 291,
                            "unresolvedRowCount": 0,
                            "aliases": {"legacy_a": "legacy_a"},
                            "rows": mapping_rows,
                        },
                    }
                ),
                encoding="utf-8",
            )
            report = audit.AuditReport()
            manifest = audit.parse_manifest_info(sfx_dir, report)
            self.assertIsNotNone(manifest)
            self.assertEqual(report.errors, [])
            assert manifest is not None
            self.assertEqual(manifest.main_event_count, 0)
            self.assertEqual(manifest.legacy_event_count, 2)
            self.assertEqual(manifest.mapping_row_count, 291)
            evidence = audit.collect_json_mapping_evidence(root, sfx_dir, manifest)
            expected = [{"index": 0, "id": 0, "hasExplicitId": 0}] + [
                {"index": index, "id": 1000 + index if index > 1 else 7, "hasExplicitId": 1}
                for index in range(1, 291)
            ]
            ok, details = audit.validate_skill_sound_mapping(evidence, expected, manifest, sfx_dir, {})
            self.assertTrue(ok, details["errors"])
            self.assertEqual(details["mapped"], 291)


class TreasureProbeTests(unittest.TestCase):
    def test_treasure_ids_cover_base_range_without_inventing_zero(self) -> None:
        raw = {
            "treasure_types": [
                {"name": "general", "table_name": "general_template"},
                {"id": 1, "name": "skill"},
                {"id": 99, "name": "ladder_gift"},
            ]
        }
        ids = audit.extract_treasure_ids(raw)
        self.assertEqual(ids, list(range(1, 101)))
        self.assertNotIn(0, ids)

    def test_seed_reference_scan_ignores_metadata_and_keeps_special_types(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            seed_dir = root / "data/tables/seed"
            seed_dir.mkdir(parents=True)
            (seed_dir / "wp21-creation.json").write_text(
                json.dumps(
                    {
                        "meta": {
                            "fieldCoverage": {
                                "cost_treasure_type1": 8926,
                            }
                        },
                        "tables": {
                            "premium_quests": [
                                {
                                    "treasure_type": 254,
                                    "second": {"treasure_type": 255},
                                    "need_treasure": 254,
                                    "award_treasure": 255,
                                }
                            ]
                        },
                    }
                ),
                encoding="utf-8",
            )
            references = audit.collect_seed_treasure_references(root)
            self.assertEqual(set(references), {254, 255})
            self.assertNotIn(8926, references)

    def test_grant_bundle_with_unmapped_is_not_a_supported_mapping(self) -> None:
        self.assertFalse(
            audit._treasure_result_supported(
                {
                    "rewards": [],
                    "unmapped": [{"treasureType": 255, "name": "special", "amount": 1}],
                }
            )
        )
        self.assertTrue(
            audit._treasure_result_supported(
                {"rewards": [{"type": "ITEM", "itemId": "item_x", "amount": 1}], "unmapped": []}
            )
        )

    def test_value_and_function_candidates_report_missing_ids(self) -> None:
        expected = [0, 1, 2]
        snapshots = [
            {
                "module": "map.ts",
                "exportName": "TREASURE_REWARD_MAP",
                "kind": "value",
                "value": {
                    "0": {"mode": "supported", "kind": "ITEM"},
                    "1": {"mode": "supported", "kind": "CURRENCY"},
                    "2": {"mode": "unsupported", "reason": "old"},
                },
            },
            {
                "module": "resolver.ts",
                "exportName": "resolveTreasureReward",
                "kind": "function",
                "results": {
                    "0": {"error": None, "value": {"ok": False, "reason": "old"}},
                    "1": {"error": None, "value": {"ok": False, "reason": "old"}},
                    "2": {"error": None, "value": {"ok": False, "reason": "old"}},
                },
            },
        ]
        ok, details = audit.evaluate_treasure_probe(snapshots, expected)
        self.assertFalse(ok)
        self.assertEqual(details["mapped"], 2)
        self.assertEqual(details["missingIds"], [2])
        self.assertEqual(details["candidate"], "map.ts:TREASURE_REWARD_MAP")

    def test_function_candidate_can_cover_all_ids(self) -> None:
        expected = [0, 1, 2]
        snapshots = [
            {
                "module": "resolver.ts",
                "exportName": "resolveTreasureReward",
                "kind": "function",
                "results": {
                    str(value): {
                        "error": None,
                        "value": {"ok": True, "grant": {"kind": "ITEM", "key": "legacy"}},
                    }
                    for value in expected
                },
            }
        ]
        ok, details = audit.evaluate_treasure_probe(snapshots, expected)
        self.assertTrue(ok)
        self.assertEqual(details["mapped"], 3)
        self.assertEqual(details["missingIds"], [])


class MigrationAuditTests(unittest.TestCase):
    def _write_fixture(self, root: Path, *, omit_unique: bool = False) -> None:
        drizzle = root / "apps/server/drizzle"
        drizzle_pg = root / "apps/server/drizzle-pg"
        schema_dir = root / "apps/server/src/db"
        for directory in (drizzle / "meta", drizzle_pg / "meta", schema_dir):
            directory.mkdir(parents=True, exist_ok=True)

        table_defs = "\n".join(
            f"export const {table} = sqliteTable('{table}', {{ id: text('id') }});"
            for table in audit.REQUIRED_DB_TABLES
        )
        pg_defs = "\n".join(
            f"export const {table} = pgTable('{table}', {{ id: text('id') }});"
            for table in audit.REQUIRED_DB_TABLES
        )
        (schema_dir / "schema.sqlite.ts").write_text(table_defs, encoding="utf-8")
        (schema_dir / "schema.pg.ts").write_text(pg_defs, encoding="utf-8")

        def create_tables(prefix: str, using_btree: bool = False) -> str:
            using_clause = " USING btree" if using_btree else ""
            chunks = []
            for table in audit.REQUIRED_DB_TABLES:
                if table == "payment_order_intents":
                    chunks.append(
                        f"CREATE TABLE {prefix}{table} (order_id text primary key, player_id text, "
                        "product_kind text, product_ref_id text, amount_cents integer, currency text, "
                        "status text, idempotency_key text, fulfilled_at integer);"
                    )
                else:
                    chunks.append(f"CREATE TABLE {prefix}{table} (id text primary key, player_id text);")
            if not omit_unique:
                chunks.append(
                    f"CREATE UNIQUE INDEX uq_limited ON {prefix}player_limited_shop_purchases{using_clause} "
                    "(player_id, shop_limit_id, item_id);"
                )
                chunks.append(
                    f"CREATE UNIQUE INDEX uq_tier ON {prefix}player_event_tier_claims{using_clause} "
                    "(player_id, event_key, tier_id, period_key);"
                )
                chunks.append(
                    f"CREATE UNIQUE INDEX uq_order ON {prefix}payment_order_intents{using_clause} "
                    "(idempotency_key);"
                )
            return "\n".join(chunks)

        sqlite_text = create_tables("")
        (drizzle / "0020_p9_7_test.sql").write_text(sqlite_text, encoding="utf-8")
        (drizzle / "meta/_journal.json").write_text(
            json.dumps({"entries": [{"idx": 20, "tag": "0020_p9_7_test"}]}),
            encoding="utf-8",
        )
        pg_text = create_tables("public.", using_btree=True)
        (drizzle_pg / "0018_p9_7_test.sql").write_text(pg_text, encoding="utf-8")
        (drizzle_pg / "meta/_journal.json").write_text(
            json.dumps({"entries": [{"idx": 18, "tag": "0018_p9_7_test"}]}),
            encoding="utf-8",
        )

    def test_dual_migrations_pass_required_tables_and_constraints(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._write_fixture(root)
            report = audit.AuditReport()
            audit.audit_dual_migrations(root, report)
            self.assertEqual(report.errors, [])
            self.assertTrue(report.sections["migrations"]["ok"])

    def test_dual_migrations_fail_when_unique_constraint_missing(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            self._write_fixture(root, omit_unique=True)
            report = audit.AuditReport()
            audit.audit_dual_migrations(root, report)
            self.assertTrue(any("UNIQUE(player_id, shop_limit_id, item_id)" in error for error in report.errors))
            self.assertTrue(any("idempotency_key" in error for error in report.errors))


if __name__ == "__main__":
    unittest.main()
