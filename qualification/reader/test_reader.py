"""Reader checks use the simulated protocol. No browser engine or source image under test."""
from pathlib import Path
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from lab.codec import Invalid, ROOT, load, save, sha
from lab.report import merge
from lab.runtime import Fault
from lab.suite import bundle, execute, prepare
from tests.support import Factory, FakeClock, raw, answer, ready, simulate
from tests.test_evidence import differential_case, altered
from tests.test_presentation import receipt
from tests.test_reports import resigned
from reader import render, write_report, _script_data, _digest
from reader.model import project


PRIVATE = "/private/EXAMPLE-SECRET</script><script>window.injected=true</script>&"


def steps(job, index):
    message = answer(job)
    modes = message["result"]["results"]
    if index == 1:
        message["warnings"] = [{"kind": "request", "cause": "net::ERR_ABORTED", "file": PRIVATE}] * 2
        a, b = [m["outputs"][0]["files"] for m in differential_case()["results"]]
        altered(b[0])
        for mode, files, proof in zip(modes, (a, b), ("usefulWork.cpu", "usefulWork.hybrid")):
            mode["outputs"][0].update(files=files)
            mode["outputs"][0]["evidence"].append(PRIVATE)
    if index == 2:
        modes[0]["outputs"][0]["science"].update(status="FAILED_NUMERICAL", scope=PRIVATE,
            checks=[{"id": PRIVATE, "ok": False, "detail": PRIVATE}])
    return [(index / 100, message)]


class ReaderTests(unittest.TestCase):
    def test_all_axes_have_labels_in_contract_order(self):
        from lab.plan import AXES
        from reader.labels import AXIS
        self.assertEqual(tuple(AXIS),AXES)

    def setUp(self):
        area = tempfile.TemporaryDirectory(dir=ROOT / "reader")
        self.addCleanup(area.cleanup)
        self.root = Path(area.name)
        self.source = self.root / "diagnostic.json"
        self.output = self.root / "bilan.html"

    def generate(self, **kwargs):
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            simulate(Path(d), **kwargs)
            return load(Path(d) / "diagnostic.json")

    def mixed(self, repeat=1):
        return self.generate(profile=raw(repeat=repeat, modes=["cpu", "mixed"], alternate=False),
                             max_jobs=2 * repeat - 1 if repeat > 1 else None, steps=steps)

    def suite(self, *, empty=False):
        header, plans = prepare({"name": "private-suite", "schema": "sherloq.suite/1", "steps": [
            {"id": "private-a", "profile": raw()},
            {"id": "private-b", "target": "firefox", "profile": raw(), "compareWith": "private-a"},
            {"id": "private-c", "profile": raw(), "after": ["private-b"]}]})
        if empty:
            return bundle(header, {}, "a"*32)
        clock = FakeClock()
        def replies(job, n):
            msg = answer(job, fingerprint=sha("changed") if n == 4 else None)
            if n == 1:
                msg["warnings"] = [{"kind": "request", "cause": "net::ERR_ABORTED", "file": PRIVATE}]
            return [(.1, msg)]
        factory = Factory(clock, steps=replies, initialization=lambda n: [
            (.1, ready(target="firefox" if n == 2 else "chromium"))])
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            execute(Path(d), header, plans, clock=clock, launch=factory)
            return load(Path(d)/"suite.json")

    def test_suite_rechecks_every_stage_and_its_comparison(self):
        doc = self.suite()
        data = project(doc)
        a, b, c = data["steps"]
        self.assertEqual((a["target"], b["target"]), ("Chromium", "Firefox"))
        self.assertEqual((a["exitCode"], b["exitCode"], c["blocked"]), (0, 2, [2]))
        self.assertEqual((b["comparison"]["baseline"], b["comparison"]["paired"]), (1, 2))
        self.assertEqual(b["comparison"]["issues"], [("Fichiers sources différents", 1)])
        self.assertEqual(b["detail"]["stats"]["accepted"], 2)
        self.assertIsNone(c["detail"])
        self.assertEqual(data["stats"]["exitCode"], 2)
        page = render(doc)
        for token in ("private-", "EXAMPLE-SECRET", doc["summary"]["campaign"], sha("changed")):
            self.assertNotIn(token, page)
        doc["summary"]["comparisons"]["private-b"]["paired"] = 0
        with self.assertRaises(Invalid):
            render(resigned(doc))

    def test_unstarted_suite_does_not_invent_task_records(self):
        data = project(self.suite(empty=True))
        self.assertEqual(data["stats"]["pending"], 6)
        self.assertTrue(all(step["detail"] is None for step in data["steps"]))
        self.assertFalse(data["steps"][1]["comparison"]["complete"])

    def failed_pair(self):
        def mutate(n, pair, output, proof):
            if n == 1:
                proof["rgbSha256"] = sha("changed")
        return self.generate(profile=load(ROOT / "profiles" / "ela.json"),
                             steps=lambda job, n: receipt(job, n, mutate))

    def test_pair_verdict_is_independent_of_individual_successes(self):
        doc = self.failed_pair()
        data = project(doc)
        self.assertEqual((data["stats"]["accepted"], data["stats"]["exitCode"]), (8, 2))
        self.assertEqual(data["stats"]["ela"], dict(selected=4, passed=3, failed=1, inconclusive=0, pending=0, exitCode=2))
        linked = [row for row in data["records"] if "Paire ELA · Écart numérique" in row["issues"]]
        self.assertEqual(len(linked), 2)
        self.assertEqual({row["ela"][0]["base"] for row in linked}, {True, False})
        self.assertNotIn(sha("changed"), render(doc))

    def test_collection_and_partial_campaign(self):
        first = self.generate(split=(1, 2))
        joint = merge([first, self.generate(split=(2, 2))])
        self.assertEqual(project(first)["partition"], 1)
        self.assertIsNone(project(joint)["partition"])
        self.assertEqual([r["shard"] for r in project(joint)["records"]], [1, 2])
        self.assertEqual(project(joint)["stats"]["accepted"], 2)
        joint["shards"][0]["sha256"] = sha("edited")
        with self.assertRaises(Invalid):
            render(resigned(joint))
        part = project(self.generate(max_jobs=1))
        self.assertEqual(part["stats"]["finished"], 1)
        self.assertEqual(part["stats"]["pending"], 1)
        self.assertEqual(part["records"][1]["status"], "PENDING")
        self.assertIsNone(part["records"][1]["seconds"])

    def test_projection_redaction_and_independent_axes(self):
        doc = self.mixed()
        data = project(doc)
        row, other = data["records"]
        self.assertEqual(data["stats"]["finished"], 2)
        self.assertEqual(data["stats"]["accepted"], 1)
        self.assertEqual(row["axes"][7], "FAILED_NUMERICAL")  # Optional differential.
        self.assertEqual(other["axes"][1], "FAILED_NUMERICAL")  # Required science.
        self.assertEqual(row["warnings"], [("Requête annulée", 2)])
        photo = row["modes"][1]["images"][0]
        self.assertEqual(photo["differences"][0]["changedPixels"], 3)
        self.assertEqual(photo["proof"], ["Calcul utile CPU et GPU","Sonde arithmétique GPU"])
        self.assertIn("Accord entre voies · Écart numérique", row["issues"])
        self.assertEqual(row["modes"][0]["images"][0]["differences"], [])
        self.assertIn(PRIVATE, json.dumps(doc))
        page = render(doc)
        for token in ("EXAMPLE-SECRET", "window.injected", "inputSha256", "pixelSha256",
                      "protocol-tests", doc["device"]["id"], doc["sha256"], doc["records"][0]["request"]["id"]):
            self.assertNotIn(token, page)
        hostile = {"bad": PRIVATE + "\u2028\u2029"}
        escaped = _script_data(hostile)
        self.assertNotRegex(escaped, "[<>&\u2028\u2029]")
        self.assertEqual(json.loads(escaped), hostile)

    def test_embedded_content_is_closed(self):
        page = render(self.generate())
        self.assertIn("default-src 'none'", page)
        for tag in ("script", "style"):
            content, = re.findall(f"<{tag}>(.*?)</{tag}>", page, flags=re.DOTALL)
            self.assertIn(f"{tag}-src 'sha256-{_digest(content)}'", page)
        self.assertNotRegex(page, r"""<img|<iframe|\bsrc=|href="(?!#)|\burl\s*\(|innerHTML|\beval\(""")
        self.assertEqual(page.count("<script"), 2)

    def test_incomplete_start_and_recovery(self):
        stopped = project(self.generate(initialization=lambda _: [(20, ready())]))
        self.assertTrue(stopped["infra"])
        self.assertEqual(stopped["stats"]["finished"], 0)
        self.assertEqual(stopped["stats"]["pending"], 2)
        def crash_then_pass(job, i):
            return [(.1, Fault("CRASHED", "worker-eof", retry=True) if i == 1 else answer(job))]
        recovered = project(self.generate(steps=crash_then_pass))
        self.assertEqual(recovered["stats"]["recoveredJobs"], 1)
        row = recovered["records"][0]
        self.assertEqual(row["status"], "PASSED_WITH_RECOVERY")
        self.assertEqual(len(row["attempts"]), 2)
        self.assertIn("Tentative antérieure · Arrêt inattendu", row["issues"])

    def test_browser_exception_and_warning_stay_separate(self):
        def exception(job, i):
            msg = answer(job)
            msg.update(failures=[{"kind": "exception", "message": PRIVATE}],
                       warnings=[{"kind": "request", "cause": "net::ERR_ABORTED"}])
            return [(.01, msg)]
        row = project(self.generate(steps=exception))["records"][0]
        self.assertIn("Exception du navigateur", row["issues"])
        self.assertEqual(row["warnings"], [("Requête annulée", 1)])
        self.assertNotIn("EXAMPLE-SECRET", json.dumps(row))

    def test_no_overwrite_even_if_name_is_claimed_during_generation(self):
        save(self.source, self.generate())
        def race(data):
            self.output.write_text("original", encoding="utf-8")
            return render(data)
        with patch("reader.render", side_effect=race), self.assertRaises(FileExistsError):
            write_report(self.source, self.output)
        self.assertEqual(self.output.read_text(encoding="utf-8"), "original")
        self.assertFalse(list(self.root.glob(".reader-*")))

    def test_no_overwrite_of_a_broken_symbolic_link(self):
        save(self.source, self.generate())
        link = self.root / "link.html"
        try:
            link.symlink_to(self.root / "absent")
        except (OSError, NotImplementedError):
            self.skipTest("Creating a symlink is unavailable on this filesystem")
        with self.assertRaises(FileExistsError):
            write_report(self.source, link)
        self.assertFalse((self.root / "absent").exists())

    def test_cli_must_recheck_before_creating(self):
        doc = self.generate()
        def run():
            return subprocess.run([sys.executable, "-B", "-m", "reader", str(self.source),
                                   "--out", str(self.output)], cwd=ROOT, capture_output=True, timeout=15)
        doc["summary"]["accepted"] += 1
        save(self.source, resigned(doc))
        failed = run()
        self.assertNotEqual(failed.returncode, 0)
        self.assertNotIn(str(self.root).encode(), failed.stderr)
        self.assertFalse(self.output.exists())
        save(self.source, self.generate())
        self.assertEqual(run().returncode, 0)
        self.assertTrue(self.output.read_bytes().startswith(b"<!doctype html>"))
        self.assertNotEqual(run().returncode, 0)

    @unittest.skipUnless(os.environ.get("SHERLOQ_TEST_READER") == "1", "Optional offline DOM check")
    def test_dom(self):
        save(self.source, self.mixed(14))
        write_report(self.source, self.output)
        suite = self.root / "suite.html"
        empty = self.root / "empty.html"
        for path, is_empty in ((suite, False), (empty, True)):
            save(self.root / "suite.json", self.suite(empty=is_empty))
            write_report(self.root / "suite.json", path)
        ela = self.root / "ela.html"
        save(self.root / "ela.json", self.failed_pair())
        write_report(self.root / "ela.json", ela)
        subprocess.run(["node", "reader/dom-check.mjs", str(self.output), str(suite), str(empty), str(ela)], cwd=ROOT,
                       env={**os.environ, "TMPDIR": str(self.root)}, check=True, timeout=40)


if __name__ == "__main__":
    unittest.main()
