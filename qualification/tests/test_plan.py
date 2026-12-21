import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bench import bounded_matrix, fraction
from lab.calendar import Calendar, instant
from lab.codec import ROOT, Invalid, decode, load, save, sha
from lab.plan import compile_plan, normalize, inputs_index
from tests.support import raw, make


class Periods(unittest.TestCase):
    def window(self, a, b, days=None):
        interval = {"start": a, "end": b}
        if days:
            interval["days"] = days
        return Calendar({"timezone": "Europe/Paris", "windows": [interval]})

    def test_overnight_midnight_open_end_excluded(self):
        c = self.window("23:00", "07:00", ["mon"])
        s = c.next(instant("2026-12-15T00:30:00+01:00"))
        self.assertEqual(s.start, instant("2026-12-14T22:00:00Z"))
        self.assertEqual(s.end, instant("2026-12-15T06:00:00Z"))
        self.assertTrue(s.includes(s.start))
        self.assertFalse(s.includes(s.end))
        self.assertEqual(c.next(s.end).start, instant("2026-12-21T22:00:00Z"))

    def test_dst_actual_elapsed(self):
        c = self.window("00:00", "05:00")
        for t, hours in [("2026-03-29T00:00+01:00", 4), ("2026-10-25T00:00+02:00", 6)]:
            s = c.next(instant(t))
            self.assertEqual((s.end-s.start)/3600, hours)

    def test_nonexistent_and_ambiguous_time(self):
        march = instant("2026-03-29T00:00+01:00")
        self.assertEqual(self.window("02:30", "04:00").next(march).start, instant("2026-03-29T03:00+02:00"))
        self.assertEqual(self.window("00:00", "02:30").next(march).end, instant("2026-03-29T03:00+02:00"))
        october = instant("2026-10-25T00:00+02:00")
        self.assertEqual(self.window("02:30", "04:00").next(october).start, instant("2026-10-25T02:30+01:00"))
        self.assertEqual(self.window("01:00", "02:30").next(october).end, instant("2026-10-25T02:30+02:00"))
        self.assertEqual(self.window("02:10", "02:45").next(october).start, instant("2026-10-26T02:10+01:00"))

    def test_absolute_and_weekly_intersection(self):
        c = Calendar({"notBefore": "2026-12-15T00:45Z", "until": "2026-12-15T01:10Z",
                      "windows": [{"start": "00:00", "end": "01:00"}, {"start": "00:55", "end": "02:00"}]})
        t = instant("2026-12-15T00:36Z")
        self.assertEqual(c.next(t, 1500).end, instant("2026-12-15T01:10Z"))
        self.assertIsNone(c.next(t, 1501))
        self.assertIsNone(c.next(instant("2026-12-15T01:10Z")))

    def test_invalid_times_rejected(self):
        for c in [{"notBefore": "2026-12-16T00:00"}, {"windows": []},
                  {"windows": [{"start": "00:00", "end": "00:00"}]},
                  {"windows": [{"start": "01:00", "end": "25:00"}]},
                  {"timezone": "unknown/nowhere"}, {"Tz": "UTC"}]:
            with self.subTest(c=c), self.assertRaises(Invalid):
                Calendar(c)


class Planning(unittest.TestCase):
    def test_embedded_profiles_never_launch_anything(self):
        with patch("subprocess.Popen", side_effect=AssertionError):
            for file in (ROOT / "profiles").glob("*.json"):
                spec = load(file)
                if "nativePhotos" in spec["select"]:
                    with self.assertRaises(Invalid):
                        compile_plan(spec, source=sha("fixed-tree"))
                    plan=compile_plan(spec, input_path=ROOT/"photos/inputs.json", source=sha("fixed-tree"))
                    self.assertGreater(len(plan.jobs),0)
                    continue
                if "samples" in spec["select"]:
                    with self.assertRaisesRegex(Invalid, "Unknown samples"):
                        compile_plan(spec, source=sha("fixed-tree"))
                    continue
                plan = compile_plan(spec, source=sha("fixed-tree"))
                self.assertEqual(plan.fingerprint, compile_plan(spec, source=sha("fixed-tree")).fingerprint)
                self.assertGreater(len(plan.jobs), 0)

    def test_reject_ambiguous_criteria(self):
        for profile in (raw(select={"sizes": [True]}), raw(modes=["cpu", "cpu"]),
                        raw(select={"cases": ["file.hex-default-1mp", "file.hex-interior-1mp"], "onePerConfig": True}),
                        raw(select={"cases": ["inspection.histogram-default-1mp"]}, series=[1, 2]),
                        raw(limits={"typo": 12}), raw(limits={"startupSeconds": 1, "caseSeconds": 2,
                        "reserveSeconds": 1, "stopAfterSeconds": 4}), raw(repeat=False),
                        raw(requirements={"axes": ["differential", "functional"]})):
            with self.subTest(profile=profile), self.assertRaises(Invalid):
                make(profile)
        for text in ('{"z":1,"z":2}', '1e500', 'NaN', 'Infinity'):
            with self.assertRaises(Invalid):
                decode(text)

    def test_eligibility_and_budget(self):
        plan = make(select={"tiers": ["core"], "sizes": [1], "configurations": ["m2.trufor-v3",
                    "file.hex", "file.similarity"], "eligibleOnly": True}, modes=["cpu", "auto", "webgpu", "mixed"],
                    overrides={"file.hex": {"caseSeconds": 4}})
        self.assertEqual(next(j.modes for j in plan.jobs if j.row["config"]=="file.hex"), ("cpu", "auto"))
        self.assertEqual(next(j.budget for j in plan.jobs if j.row["config"]=="file.hex"), 4)
        self.assertTrue(all("cpu" not in j.modes for j in plan.jobs if j.row["gpuOnly"]))
        self.assertEqual(next(j.blocked() for j in plan.jobs if j.row["config"]=="file.similarity"),
                         ("SKIPPED", "external-only"))

    def test_shards_are_complete_disjoint_balanced_and_repeatable(self):
        plan = make(select={"sizes": [1,10,30], "tiers": ["core"]}, repeat=2, modes=["cpu", "auto"])
        ids = set()
        for group in plan.split(9):
            current = {j.id for j in group}
            self.assertFalse(current.intersection(ids))
            self.assertEqual(len(current), len(group))
            ids.update(current)
            for i in range(0, len(group), 2):
                self.assertEqual(group[i].row["id"], group[i+1].row["id"])
                self.assertEqual(group[i].modes, tuple(reversed(group[i+1].modes)))
        self.assertEqual(ids, {j.id for j in plan.jobs})
        with self.assertRaises(Invalid):
            make(select={"cases":["file.hex-default-1mp","file.similarity-default-1mp"]}).split(2)

    def test_matrix_has_finite_bound(self):
        profile = load(ROOT/"profiles/smoke.json")
        result = bounded_matrix(make(profile), 540, 4)
        self.assertEqual([x["shard"] for x in result["include"]], ["1/2", "2/2"])
        self.assertTrue(all(x["reservedSeconds"] == 538 for x in result["include"]))
        self.assertEqual(len(bounded_matrix(make(profile), 360, 4)["include"]), 4)
        with self.assertRaises(Invalid):
            bounded_matrix(make(profile), 10, 4)

    def test_custom_regions_and_file_identities(self):
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as tmp:
            p = Path(tmp)/"inputs.json"
            entry = {"id":"photo-a","sizeMP":1,"fixture":"copy-move",
                     "files":[{"path":"test.jpg","sha256":sha("sample")}],
                     "regions":[{"x0":4,"y0":7,"x1":20,"y1":53},{"x0":60,"y0":64,"x1":82,"y1":103}]}
            doc = {"schema":"sherloq.inputs/1","samples":[entry]}
            save(p,doc)
            spec = raw(select={"cases":["clone-20-default-1mp"],"samples":["photo-a"]})
            job = compile_plan(spec, source=sha("tests"), input_path=p).jobs[0]
            self.assertIsNone(job.blocked())
            self.assertEqual(job.row["params"]["regions"][0], [[4,7],[19,7],[19,52],[4,52]])
            del entry["regions"]
            save(p,doc)
            other = compile_plan(spec, source=sha("tests"), input_path=p).jobs[0]
            self.assertNotEqual(job.id, other.id)
            self.assertEqual(other.blocked()[1], "paired-regions-required")
            for bad in ("/tmp/x.jpg","../x.jpg","a/../x.jpg","D:\\photo.jpg","a//x.jpg"):
                entry["files"][0]["path"] = bad
                save(p,doc)
                with self.assertRaises(Invalid):
                    inputs_index(p)
