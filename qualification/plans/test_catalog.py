"""Offline by default. SHERLOQ_ASSETS enables differential checks on local sources."""
import json
import os
import shutil
import subprocess
import unittest
from itertools import product
from pathlib import Path

if __package__:
    from . import catalog
else:
    import catalog


class TestCatalog(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = catalog.cases()
        cls.data = catalog.inventory()
        cls.by_id = {r["id"]: r for r in cls.rows}

    def test_batch_resources_follow_the_presets(self):
        row = dict(kind="batch", operation="batch.resume", params={"tools": ["file.digest", "file.hex"]})
        tasks = list(catalog.resource_tasks([row, row]))
        self.assertEqual([r["config"] for r in tasks], ["file.digest", "file.hex"])
        for task in tasks:
            recipe = next(r for r in self.data["batch"] if r["id"] == task["config"])
            self.assertEqual(task["params"], recipe["params"])
        with self.assertRaises(ValueError):
            list(catalog.resource_tasks([dict(row, params={"tools": ["unknown"]})]))

    def test_archive_resources_follow_actual_tools(self):
        row=dict(kind="archive",operation="batch.archive",params={"gradient":"farid"})
        tasks=list(catalog.resource_tasks([row]))
        self.assertEqual([r["config"] for r in tasks],
                         ["colors.pca","inspection.histogram","ela.classic","detail.gradient","ela.bitrate"])
        self.assertEqual(tasks[-1]["params"],{"removed":1})
        self.assertEqual(tasks[3]["params"]["method"],"farid")

    def test_denominators(self):
        info = self.data["counts"]
        presets = self.data["batch"]
        self.assertEqual(len(presets), 101)
        self.assertEqual(len(self.data["tools"]), 67)
        self.assertEqual(len(self.data["tools"]), info["tree"])
        for local in (True, False):
            rows = [r for r in presets if not (local and r["external"])]
            for key, name in (("operation", "operations"), ("effectiveOperation", "dispatches")):
                count = info["local" + name.capitalize() if local else name]
                self.assertEqual(len({r[key] for r in rows}), count)
        self.assertEqual(info["localBatch"], 100)
        self.assertEqual((info["operations"], info["localOperations"]), (67, 66))
        self.assertEqual((info["dispatches"], info["localDispatches"]), (68, 67))

    def test_coverage_by_size_and_tier(self):
        expected = set(product((r["id"] for r in self.data["batch"]), catalog.SIZES))
        actual = {(r["config"], r["sizeMP"]) for r in self.rows
                  if r["kind"] == "analysis" and r["tier"] == "core"}
        self.assertEqual(expected, actual)
        self.assertEqual(catalog.summary(self.rows), {
            "configurations": 101, "cases": 957, "tier": {"core": 651, "extended": 306},
            "kind": {"analysis": 939, "proxy": 18},
            "source": {"synthetic": 765, "provided": 189, "none": 3},
            "external": 3, "providedOrModel": 192,
        })
        self.assertEqual(set(catalog.SYNTHETIC | catalog.PROVIDED | {"none"}),
                         {r["fixture"] for r in self.rows})

    def test_unique_and_independent(self):
        self.assertEqual(len(self.rows), len(self.by_id))
        keys = set()
        for row in self.rows:
            self.assertRegex(row["id"], r"^[A-Za-z0-9._-]+$")
            self.assertFalse({"success", "passed", "elapsed", "status"} & row.keys())
            self.assertIsInstance(row["gpu"], bool)
            self.assertIsInstance(row["gpuOnly"], bool)
            keys.add(json.dumps([row[k] for k in (
                "kind", "operation", "sizeMP", "fixture", "params", "backend"
            )], sort_keys=True))
        self.assertEqual(len(keys), len(self.rows))
        second = catalog.cases()
        self.assertEqual(self.rows, json.loads(json.dumps(second, allow_nan=False)))
        next(r for r in second if r["params"].get("equalization"))["params"]["equalization"]["values"][0] = 0
        self.assertEqual(sum(r != s for r, s in zip(self.rows, second)), 1)
        self.assertEqual(self.rows, catalog.cases())

    def test_no_external_or_fake_input(self):
        for row in self.rows:
            self.assertEqual(not row["runnable"], row["config"] == "file.similarity")
            if not row["runnable"]:
                self.assertEqual(row["skipReason"], "external-only")
                self.assertEqual(row["fixtureSource"], "none")
                self.assertIsNone(row["backend"])
            if row["fixture"] in catalog.PROVIDED:
                self.assertEqual(row["fixtureSource"], "provided")
        needs = {
            "noise.prnu": "database", "comparison.image": "reference",
            "various.median": "median", "clone-20": "paired-regions",
            "m2.trufor-mini": "deprecated", "ai.generation.dda": "experimental",
        }
        for r in self.rows:
            if r["config"] in needs:
                self.assertIn(needs[r["config"]], r["requires"])
        with self.assertRaises(ValueError):
            catalog._provider("unknown")
        with self.assertRaises(ValueError):
            catalog._fixture("unknown.operation")

    def test_ela_and_gradients(self):
        for size in catalog.SIZES:
            p = [r for r in self.rows if r["sizeMP"] == size and r["kind"] == "analysis"]
            core = [r["params"] for r in p if r["tier"] == "core" and r["operation"] == "ela.classic"]
            self.assertEqual(len(core), 8)
            self.assertEqual({(q["scale"], q["linear"], q.get("equalization", {}).get("method"))
                              for q in core}, set(product((20, 100), (False, True), (None, "histogram"))))
            gradients = [r for r in p if r["operation"] == "detail.gradient"]
            self.assertEqual(len({r["params"]["method"] for r in gradients}), 9)
            self.assertEqual([r["variant"] for r in gradients if not r["gpu"]], ["default"])
        self.assertEqual(self.by_id["ela.classic-eq-sherloq7c-1mp"]["params"]["equalization"]["sherloq7c"]["backend"], "auto")

    def test_clone_dispatches_and_pair(self):
        for size, (w, h) in catalog.SHAPES.items():
            p = [r for r in self.rows if r["sizeMP"] == size and r["tier"] == "core"]
            for op, count in (("tampering.copyMove.sparse", 16), ("tampering.copyMove.dense", 6),
                              ("ai.clones.segmentation", 11)):
                for fixture in ("copy-move", "repeated-pattern", "photo"):
                    self.assertEqual(len({r["config"] for r in p if r["operation"] == op and
                                          r["fixture"] == fixture}), count)
            self.assertEqual({r["params"]["inputSide"] for r in p if r["config"] == "ai.clones.d2prl"},
                             {448, 896, 1344, 1792})
            self.assertEqual(self.by_id[f"clone-16-default-{size}mp"]["params"]["regions"],
                             [[[0,0],[w-1,0],[w-1,h-1],[0,h-1]]])
            self.assertEqual(len(self.by_id[f"clone-20-default-{size}mp"]["params"]["regions"]), 2)
            for profile in ("microscopy", "duplicate", "overlap", "lanes"):
                q = self.by_id[f"m2.forgeryscope-{profile}-{size}mp"]["params"]
                self.assertEqual([tuple(box[2:]) for box in q["panels"]], list(catalog.PAIR))

    @unittest.skipUnless(shutil.which("node"), "Node is optional for static plans")
    def test_browser_fixture_registry(self):
        script = """
          import {fixtureCodes, fixtureShapes} from './browser/fixtures.mjs';
          console.log(JSON.stringify({fixtureCodes,fixtureShapes}));
        """
        process = subprocess.run(["node", "--input-type=module", "-e", script],
                                 cwd=catalog.HERE.parent, capture_output=True, check=True, timeout=15)
        result = json.loads(process.stdout)
        self.assertEqual(set(result["fixtureCodes"]), catalog.SYNTHETIC)
        self.assertEqual(result["fixtureShapes"], {str(k): list(v) for k,v in catalog.SHAPES.items()})

    def test_gestures_are_requests(self):
        gestures = [r for r in self.rows if r["kind"] == "proxy"]
        expected = set(product(set(catalog.PROXIES) | set(catalog.EXTRA_GESTURES), catalog.SIZES))
        self.assertEqual({(r["config"], r["sizeMP"]) for r in gestures}, expected)
        for row in gestures:
            g = row["gesture"]
            self.assertIn(g["field"], row["params"])
            self.assertGreater(len(set(g["values"])), 1)
        self.assertEqual(self.by_id["proxy-detail.gradient-intensity-1mp"]["gesture"]["policy"], "pixel-proxy")
        self.assertEqual(self.by_id["proxy-inspection.magnifier-percent-1mp"]["gesture"]["policy"], "local")

    def test_gaps_have_explicit_tasks(self):
        tasks = catalog.gaps()
        self.assertEqual(len(tasks), len({r["id"] for r in tasks}))
        self.assertTrue(all(r["source"] and r["symbol"] and r["reason"] for r in tasks))
        self.assertEqual(self.data["gaps"]["noBatch"], ["original"])
        self.assertEqual(self.data["gaps"]["external"], ["file.similarity"])
        self.assertEqual({r["operation"] for r in self.data["standalone"]}, {"m2.trufor-v3","m2.trufor-mini2p"})
        self.assertEqual(self.data["gaps"]["noFeature"],[])

    def test_no_private_path_in_catalogue(self):
        for path in (catalog.CATALOG, catalog.HERE / "scenarios.json"):
            self.assertNotRegex(path.read_text(encoding="utf-8"), r"(/Users/|/home/|https?://|[A-Za-z]:\\\\)")
        for source, value in self.data["sources"].items():
            self.assertNotIn("..", Path(source).parts)
            self.assertFalse(Path(source).is_absolute())
            self.assertRegex(value["sha256"], r"^[0-9a-f]{64}$")


@unittest.skipUnless(os.environ.get("SHERLOQ_ASSETS"), "local asset directories not supplied")
class TestActualDeclarations(unittest.TestCase):
    def test_local_contract(self):
        result = catalog.verify()
        self.assertEqual(result["dispatches"] + result["excludedRows"], result["rows"])
        self.assertEqual(result["nativeParameterRows"], 477)
        self.assertEqual(result["selectorRows"], 336)
        self.assertEqual(result["gesturePositions"], 90)

    def test_resources_are_deduplicated(self):
        rows = [r for r in catalog.cases() if r["config"] in {"file.hex", "file.similarity"}]
        report = catalog.resources(rows + rows)
        self.assertEqual(report["counts"]["selected"], 1)
        self.assertEqual(report["counts"]["excluded"], 1)
        self.assertEqual(report["features"], ["core", "file.hex"])
        self.assertLess(report["uniqueChunksBytes"], report["filesBytes"])
        self.assertEqual(report["excluded"], ["file.similarity"])
        self.assertTrue(report["complete"])
        self.assertFalse(any(report["gaps"].values()))
        self.assertEqual(report["counts"]["declaredPaths"], report["counts"]["resolvedPaths"])
        self.assertEqual(report, catalog.resources(rows))

        # Standalone graphs still expose a genuine limit of the manifest.
        graph = next(r for r in catalog.cases() if r["config"] == "m2.trufor-v3")
        outside = catalog.resources([graph])
        self.assertFalse(outside["complete"])
        self.assertEqual(outside["gaps"]["outsideManifest"], ["m2.trufor-v3"])
        self.assertEqual(outside["gaps"]["missingManifestEntries"], [])

    def test_tampering_is_not_silently_normalized(self):
        rows = [next(r for r in catalog.cases() if r["config"] == "clone-20")]
        rows[0]["params"]["regions"] = []
        with self.assertRaisesRegex(ValueError, "Changed dispatch parameters"):
            catalog._node("--verify-rows", rows)

    def test_scenario_evidence(self):
        roots = [Path(p) for p in os.environ["SHERLOQ_ASSETS"].split(os.pathsep)]
        for row in catalog.gaps():
            file = next(root / row["source"] for root in roots if (root / row["source"]).is_file())
            self.assertIn(row["symbol"], file.read_text(encoding="utf-8"), row["id"])


if __name__ == "__main__":
    unittest.main()
