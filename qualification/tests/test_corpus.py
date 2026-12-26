"""Use only in-memory opaque byte strings. Never generate or decode photo content."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import stat
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import Invalid, ROOT, encode, load, sha
from lab.corpus import PROVENANCE, audit
from lab.plan import compile_plan
from tests.support import cases, inventory, make, raw


class Memory:
    """A virtual manifest tree. Files and interrupted reads exist only in this test."""
    def __init__(self, path="", data=None):
        self.path = path
        self.data = {} if data is None else data

    def __truediv__(self, part):
        return Memory("/".join(filter(None, (self.path, part))), self.data)

    @property
    def parent(self):
        return Memory(self.path.rpartition("/")[0], self.data)

    def resolve(self, strict):
        return self

    def is_file(self):
        return self.path in self.data

    def stat(self):
        if self.path not in self.data:
            raise FileNotFoundError(self.path)
        payload = self.data[self.path]
        mode = stat.S_IFLNK if payload is None else stat.S_IFREG
        return SimpleNamespace(st_mode=mode, st_size=len(payload or b""), st_mtime_ns=1, st_ino=2, st_dev=3)

    lstat = stat

    def read_bytes(self):
        return self.data[self.path]

    def open(self, mode):
        return BytesIO(self.read_bytes())


def memory_path(path):
    return path if isinstance(path, Memory) else Path(path)


def h(payload):
    return sha256(payload).hexdigest()


class Corpus(unittest.TestCase):
    def setUp(self):
        self.fs = Memory()
        self.manifest = self.fs/"manifest.json"
        self.study = self.fs/"study.json"
        self.entries = []
        self.doc = {"schema": "sherloq.inputs/1", "samples": self.entries}
        self.controls = ["ai.generation.dda-default-1mp"]
        for module in ("lab.plan.Path", "lab.corpus.Path"):
            p = patch(module, memory_path)
            p.start()
            self.addCleanup(p.stop)

    def file(self, path, payload=b"dummy"):
        self.fs.data[path] = payload
        return {"path": path, "sha256": h(payload)}

    def sample(self, fixture="photo", payload=b"dummy", **extra):
        key = "hidden-" + str(len(self.entries))
        value = {"id": key, "fixture": fixture, "sizeMP": 1,
                 "files": [self.file(key+".JPG", payload)], **extra}
        self.entries.append(value)
        return value

    def plan(self, case_ids=None, **options):
        self.fs.data[self.manifest.path] = encode(self.doc)
        spec = raw(select={"cases": case_ids or self.controls, "samples": [e["id"] for e in self.entries]},
                   **options)
        return compile_plan(spec, input_path=self.manifest, source=sha("unit"),
                            catalog=cases(), inventory=inventory())

    def declaration(self, i, role, **options):
        digest = self.entries[i]["files"][0]["sha256"]
        return {"sampleIndex": i, "fileIndex": 0, "sha256": digest, "origins": [digest],
                "width": 1000, "height": 1000, "bitDepth": 8, "role": role, "label": "negative",
                "evidenceSha256": sha(["evidence", i]), **options}

    def checked(self, plan, items, **changes):
        doc = {"schema": PROVENANCE, "manifestSha256": plan.header["inputs"], "items": items, **changes}
        self.fs.data[self.study.path] = encode(doc)
        return audit(plan, self.manifest, provenance=self.study)

    def test_inventory_and_synthetic_admission(self):
        def packaged(name):
            return audit(make(load(ROOT/"profiles"/(name+".json"))))
        with patch("subprocess.Popen", side_effect=AssertionError), patch("lab.corpus._measure", side_effect=AssertionError):
            data = packaged("coverage")
            self.assertEqual((data["exitCode"], data["productOperationsExecuted"], data["decoded"]), (2, 0, False))
            s = data["summary"]
            self.assertEqual((s["selected"], s["admitted"], s["blocked"], s["excluded"]), (957, 762, 192, 3))
            self.assertEqual(s["sources"], {"synthetic": 765, "missing": 189, "external": 3})
            self.assertEqual(s["blockers"]["median-required"], 3)
            self.assertEqual(s["blockers"]["database-required"], 3)
            for key in ("families", "fixtures"):
                self.assertEqual(sum(r["selected"] for r in data[key]), s["selected"])
                self.assertEqual({r["sizeMP"] for r in data[key]}, {1, 10, 30})
            self.assertEqual(packaged("smoke")["exitCode"], 0)
            self.assertEqual(packaged("series")["summary"]["admittedInputPositions"], 30)
            self.assertEqual(packaged("batch")["summary"]["admittedInputPositions"], 9)

    def test_excluded_only_is_not_a_pass(self):
        s = audit(make(select={"cases": ["file.similarity-default-1mp"]}))["summary"]
        self.assertEqual((s["exitCode"], s["excluded"], s["admitted"]), (2, 1, 0))

    def test_no_names_no_individual_digests_and_no_duplicate_reads(self):
        a = self.sample()
        self.sample()["files"] = a["files"]
        plan = self.plan(repeat=3)
        data = audit(plan, self.manifest)
        self.assertEqual(data, audit(plan, self.manifest))
        self.assertEqual(data["summary"]["admitted"], 6)
        self.assertEqual(data["summary"]["distinctAdmittedInputs"], 1)
        self.assertEqual(data["files"]["bindings"], {"input": 2})
        self.assertEqual((data["files"]["checkedPaths"], data["files"]["readBytes"]), (1, 5))
        self.assertNotIn(b"hidden", encode(data))
        self.assertNotIn(h(b"dummy").encode(), encode(data))
        digest = data.pop("sha256")
        self.assertEqual(sha(data), digest)

    def test_empty_missing_mismatched_and_linked_data(self):
        for payload in (b"zero", b"one", b"two", b"three"):
            self.sample(payload=payload)
        plan = self.plan()
        self.fs.data["hidden-0.JPG"] = b""
        self.fs.data["hidden-1.JPG"] = None
        self.fs.data["hidden-2.JPG"] = b"different"
        del self.fs.data["hidden-3.JPG"]
        data = audit(plan, self.manifest)
        self.assertEqual((data["exitCode"], data["summary"]["blocked"]), (2, 4))
        self.assertEqual([x["error"] for x in data["files"]["issues"]],
                         ["empty-file", "linked-input", "digest-mismatch", "missing-file"])
        self.assertNotIn(b"hidden", encode(data))

    def test_reject_manifest_drift(self):
        self.sample()
        plan = self.plan()
        self.fs.data[self.manifest.path] += b" "
        for inputs in (self.manifest, None):
            with self.assertRaises(Invalid):
                audit(plan, inputs)

    def test_changed_during_hash_or_inconsistent_bindings(self):
        first = self.sample()
        second = self.sample(payload=b"different")
        second["files"][0]["path"] = first["files"][0]["path"]
        plan = self.plan()
        data = audit(plan, self.manifest)
        self.assertEqual((data["files"]["verifiedPaths"], data["files"]["verifiedBindings"]), (0, 1))
        self.assertEqual(data["sampleBlockers"], [{"sampleIndex": 1, "blockers": ["invalid-input"]}])
        with patch.object(Memory, "open", return_value=BytesIO(b"grew-while-reading")):
            data = audit(plan, self.manifest)
        self.assertEqual(data["files"]["issues"][0]["error"], "changed-file")

    def test_portable_formats_even_for_unselected_entries(self):
        self.sample()
        unused = self.sample(fixture="generated", payload=b"other")
        del self.fs.data["hidden-1.JPG"]
        def selected_only():
            self.fs.data[self.manifest.path] = encode(self.doc)
            plan = compile_plan(raw(select={"cases": self.controls}), input_path=self.manifest,
                                source=sha("unit"), catalog=cases(), inventory=inventory())
            return audit(plan, self.manifest)
        valid = selected_only()
        self.assertEqual((valid["exitCode"], valid["summary"]["unusedSamples"]), (0, 1))
        for path in (".hidden/another.png", "hidden.svg", "hidden\r.png"):
            unused["files"][0]["path"] = path
            data = selected_only()
            self.assertEqual(data["summary"]["blockers"]["manifest-entry-refused"], 1)
            self.assertEqual(data["files"]["checkedPaths"], 1)

    def test_supplied_inputs_do_not_inherit_synthetic_auxiliaries(self):
        self.sample("prnu-test")
        self.sample("median-series")
        self.sample("aligned-edit")
        self.sample("copy-move")
        requested = ["noise.prnu-default-1mp", "various.median-default-1mp",
                     "comparison.image-default-1mp", "clone-20-default-1mp"]
        s = audit(self.plan(requested), self.manifest)["summary"]
        self.assertEqual(s["blockers"], {"database-required": 1, "median-required": 1,
                                        "reference-required": 1, "paired-regions-required": 1})
        self.entries[0]["database"] = self.file("sensitive.bin")
        self.entries[1]["median"] = self.file("sensitive.model")
        self.entries[2]["reference"] = self.file("sensitive.png")
        self.entries[3]["regions"] = [{"x0": a, "x1": a+10, "y0": 0, "y1": 10} for a in (0, 20)]
        s = audit(self.plan(requested), self.manifest)
        self.assertEqual((s["exitCode"], s["summary"]["admitted"]), (0, 4))
        self.assertNotIn(b"sensitive", encode(s))

    def test_png_reference_is_checked_separately(self):
        sample = self.sample("color-chart")
        ids = ["inspection.adjust-default-1mp"]
        req = {"axes": ["functional", "reference"]}
        self.assertEqual(audit(self.plan(ids, requirements=req), self.manifest)["exitCode"], 2)
        ref = self.file("hidden-proof.png", b"binary-token")
        contract = dict(type="png-exact", version="sherloq.png-exact/1", referenceId="secret-reference",
                        referenceRole="native", referenceSha256=ref["sha256"], operation="inspection.adjust",
                        variant="inspection.adjust", params={}, domain=sha("domain")+":0-1-result",
                        model=None, inputSha256=sample["files"][0]["sha256"], auxiliarySha256=None,
                        width=1000, height=1000, colorType=2, bitDepth=8,
                        provenance=dict(producer="secret", revision="1", backend="cpu", independent=True,
                                        evidenceSha256=sha("record")))
        self.doc["references"] = [dict(case=ids[0], sample=sample["id"], inputIndex=0, exportIndex=1,
                                       path=ref["path"], contract=contract)]
        plan = self.plan(ids, requirements=req)
        data = audit(plan, self.manifest)
        self.assertEqual((data["exitCode"], data["summary"]["selectedReferences"]), (0, 1))
        self.assertNotIn(b"secret", encode(data))
        self.fs.data[ref["path"]] += b"!"
        result = audit(plan, self.manifest)
        self.assertEqual(result["summary"]["blockers"], {"invalid-independent-reference": 1})

    def test_authentic_and_generated_controls_must_differ(self):
        self.sample()
        self.sample("generated")
        data = audit(self.plan(self.controls+["ai.generation.dda-generated-1mp"]), self.manifest)
        self.assertEqual(data["summary"]["blockers"], {"authentic-generated-conflict": 2})

    def test_distinct_origins_and_holdout_leakage(self):
        self.sample()
        self.sample(payload=b"different")
        plan = self.plan(repeat=2)
        a = self.declaration(0, "calibration")
        b = self.declaration(1, "validation", label="positive", annotationSha256=sha("mask"))
        data = self.checked(plan, [a, b])
        self.assertEqual((data["exitCode"], data["summary"]["annotatedPositives"]), (0, 1))
        self.assertEqual(data["summary"]["separation"], "disjoint-declarations")
        self.assertEqual(data["summary"]["roles"], {"calibration": 1, "validation": 1})
        for role in ("calibration", "exploration", "selection", "regression"):
            a["role"] = role
            b["origins"] = [a["sha256"], sha("another-source")]
            data = self.checked(plan, [a, b])
            self.assertEqual((data["exitCode"], data["summary"]["separation"]), (2, "overlap"))
            self.assertEqual(data["provenance"]["overlapByRole"][role], 1)
            self.assertEqual(data["provenance"]["overlapPositions"], 2)
        self.assertNotIn(b"hidden", encode(data))

    def test_overlap_with_unselected_reference_does_not_read_unselected_file(self):
        a = self.sample(payload=b"first")
        self.sample("aligned-edit", payload=b"other", reference=a["files"][0])
        self.fs.data[self.manifest.path] = encode(self.doc)
        plan = compile_plan(raw(select={"cases": self.controls}), input_path=self.manifest,
                            source=sha("unit"), catalog=cases(), inventory=inventory())
        data = self.checked(plan, [self.declaration(0, "validation"), self.declaration(1, "selection")])
        self.assertEqual(data["summary"]["separation"], "overlap")
        self.assertEqual(data["files"]["checkedPaths"], 1)
        self.assertEqual(data["provenance"]["overlapExamples"][1]["sampleIndex"], 1)

    def test_regions_against_documented_dimensions(self):
        self.sample("copy-move", regions=[{"x0": a, "x1": a+10, "y0": 0, "y1": 10} for a in (0, 995)])
        plan = self.plan(["clone-20-default-1mp"])
        data = self.checked(plan, [self.declaration(0, "validation")])
        self.assertEqual(data["summary"]["provenanceIssues"], {"regions-outside-declared-frame": 1})

    def test_incomplete_or_contradictory_evidence(self):
        self.sample()
        self.sample()
        plan = self.plan()
        a = self.declaration(0, "validation")
        b = self.declaration(1, "validation", height=999)
        self.assertEqual(self.checked(plan, [a])["summary"]["separation"], "incomplete")
        self.assertEqual(self.checked(plan, [a, b])["summary"]["provenanceIssues"],
                         {"declared-size-mismatch": 1, "conflicting-file-identity": 1})
        for bad in ([a, a], [dict(a, role="private-name")], [dict(a, origins=[])], [dict(a, sha256=sha(0))]):
            with self.assertRaises(Invalid):
                self.checked(plan, bad)
        with self.assertRaises(Invalid):
            self.checked(plan, [a], manifestSha256=sha(0))
