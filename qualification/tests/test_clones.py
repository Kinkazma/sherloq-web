"""Independent replay of clone counters exported by the JavaScript observer."""
from copy import deepcopy
from functools import lru_cache
import os
import subprocess
import unittest

from lab.clones import check
from lab.codec import Invalid, ROOT, decode
from tests.support import cases


# Only controlled in-memory doubles. Do not import node:test or a browser.
_RECEIPTS = """
import {webcrypto} from 'node:crypto';
import {observeClones} from './science/clones.mjs';
import {example,extendedExample,withReplay,chartExample} from './tests/clones-doubles.mjs';
if (!globalThis.crypto) globalThis.crypto=webcrypto;
const outputs={};
async function emit(name,ex) {
  const clones=await observeClones(ex);
  outputs[name]={id:ex.row.id,params:ex.row.params,width:ex.width,height:ex.height,clones};
}
for(const id of [0,4,5,6,14])for(const periodic of [false,true]){
  const ex=example(id,periodic);
  await emit(ex.row.id,ex);
}
await emit('all',extendedExample());
for(const variant of ['shift','mirror-x','rotate-90','scale-125']){
  await emit(variant,chartExample(variant));
  await emit(variant+'-reverse',chartExample(variant,{reverse:true}));
}
await emit('many',chartExample('scale-125',{ids:Array.from({length:11},(_,i)=>i)}));
await emit('large-shift',withReplay(chartExample('shift')));
await emit('limited-control',withReplay(example(4,true)));
for(const id of [5,6,14])await emit('empty-control-'+id,example(id,true,[]));
const drift=example(14);
drift.data.models[1].matrix[0][2]+=1.25;
await emit('drift',drift);
await emit('base',extendedExample([0,1]));
await emit('none',extendedExample([]));
await emit('large',withReplay(extendedExample()));
const cached=extendedExample([1,4,7]);
cached.run.metrics.cache.field=cached.run.metrics.cache.refilter=true;
cached.run.metrics.fieldExecutions[4].reusedField=true;
await emit('cache',cached);
const missing=extendedExample([4]);delete missing.data.dense_fields[4].pass;
await emit('missing',missing);
const empty=extendedExample([0]);empty.data.candidate_comparisons='0';
await emit('empty',empty);
const noVote=extendedExample([0]);noVote.run.positive=false;noVote.run.cloneMaximum=0;noVote.sync();
await emit('no-vote',noVote);
const gpu=extendedExample([1]);gpu.run.metrics.completedGpuJobs=1;
gpu.run.metrics.fieldExecutions[0].matching.backend='webgpu';
await emit('gpu',gpu);
process.stdout.write(JSON.stringify(outputs));
"""


@lru_cache(maxsize=1)
def simulated_outputs():
    """Shared read-only doubles. Copy the selected records before mutating them."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("NODE_")}
    env["NODE_DISABLE_COMPILE_CACHE"] = "1"
    p = subprocess.run(["node", "--input-type=module", "--eval", _RECEIPTS],
                       cwd=ROOT, env=env, capture_output=True, timeout=30)
    if p.returncode:
        raise AssertionError(p.stderr.decode("utf-8", errors="replace")[:1300])
    return decode(p.stdout)


class CloneReceipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = {r["id"]: r for r in cases()}
        for variant in ("shift","mirror-x","rotate-90","scale-125"):
            key="clone-19-"+variant+"-1mp"
            cls.catalog[key]=dict(cls.catalog["clone-19-default-1mp"],id=key,variant=variant)
        cls.outputs = simulated_outputs()

    def verify(self, output):
        check(self.catalog[output["id"]], output)

    def test_existing_profiles_keep_their_own_branch_semantics(self):
        for config, count in ((0, 0), (4, 0), (5, 1), (6, 1), (14, 2)):
            for variant in ("default", "repeated"):
                key = f"clone-{config}-{variant}-1mp"
                with self.subTest(case=key):
                    output = self.outputs[key]
                    self.verify(output)
                    observed = output["clones"]
                    self.assertEqual(observed["status"], "measured")
                    self.assertEqual(observed["peakMethodVotes"], max(1, count))
                    self.assertEqual(observed.get("dense", {}).get("fields", 0), count)
                    self.assertNotIn("passes", observed.get("dense", {}))
                    self.assertEqual("alertWithoutPaste" in observed, variant == "repeated")

    def test_votes_and_fields_are_different_units(self):
        for key, linked, votes, gpu in (("base", 2, 2, 0), ("all", 11, 2, 0), ("gpu", 1, 1, 1)):
            with self.subTest(key=key):
                output = self.outputs[key]
                self.verify(output)
                observed = output["clones"]
                self.assertEqual(observed["status"], "measured")
                self.assertEqual(observed["peakMethodVotes"], votes)
                self.assertEqual(observed["linkedEntries"], linked)
                self.assertEqual(observed["dense"]["fields"], 11)
                self.assertEqual(observed["dense"]["reportedGpuJobs"], gpu)

    def test_incomplete_receipts_cannot_be_promoted(self):
        for key, reason in (("none", "no-linked-entry"), ("cache", "cache-observed"),
                            ("empty", "no-observable-comparisons"), ("no-vote", "entries-without-vote"),
                            ("large", "json-admission-limit"), ("missing", "missing-dense-pass")):
            with self.subTest(key=key):
                output = deepcopy(self.outputs[key])
                self.verify(output)
                observed = output["clones"]
                self.assertEqual(observed["status"], "inconclusive")
                self.assertEqual(observed.pop("reason"), reason)
                self.assertEqual("dense" in observed, key not in ("missing", "large"))
                observed["status"] = "measured"
                with self.assertRaises(Invalid):
                    self.verify(output)

    def test_wrong_profile_or_unobserved_control(self):
        valid = self.outputs["all"]
        for key in ("clone-14-default-1mp", "clone-19-repeated-1mp"):
            with self.subTest(case=key), self.assertRaises(Invalid):
                self.verify(dict(valid, id=key))
        with self.assertRaises(Invalid):
            self.verify(dict(valid, params=dict(valid["params"], flip=False)))

    def test_reject_contradictory_execution_group_owner_and_transform_counts(self):
        changes = [
            ("dense.fields", 10), ("dense.basePairs", 35),
            ("dense.passes.9.id", 8), ("dense.passes.1.stage", "extended"),
            ("dense.passes.4.targetPatch", 6), ("dense.passes.10.shift", 12),
            ("dense.passes.3.height", 1000), ("dense.passes.6.width", 976),
            ("dense.passes.6.reflection", False), ("dense.passes.0.reflection", 0),
            ("dense.passes.1.branch", "zernike"), ("dense.passes.3.quarterTurn", False),
            ("dense.passes.8.requireDetail", False), ("dense.passes.9.requireTransform", False),
            ("dense.passes.0.reportedGpu", True), ("dense.passes.5.reusedField", True),
            ("dense.passes.1.detailGroups", 1), ("dense.passes.7.detailGroups", 0),
            ("dense.passes.2.groups", 0), ("dense.passes.2.groupedPairs", 7),
            ("dense.passes.8.entries", 0), ("dense.passes.10.entryPairs", 3),
            ("dense.passes.0.linked", 0), ("dense.passes.3.turns", [1, 0, 0, 0]),
            ("dense.passes.3.turns", [0, True, 0, 0]), ("dense.passes.4.turns", [1, 1, 0, 0]),
            ("dense.passes.7.turns", [1, 0, 0, 0]), ("peakMethodVotes", 11),
            ("branches.sift.best.passId", 6),
        ]
        for path, replacement in changes:
            with self.subTest(path=path, value=replacement):
                output = deepcopy(self.outputs["all"])
                item = output["clones"]
                *parents, field = path.split(".")
                for step in parents:
                    item = item[int(step) if step.isdigit() else step]
                item[field] = replacement
                with self.assertRaises(Invalid):
                    self.verify(output)

    def test_partial_summaries_do_not_imply_passes(self):
        output = deepcopy(self.outputs["large"])
        output["clones"]["dense"] = self.outputs["all"]["clones"]["dense"]
        with self.assertRaises(Invalid):
            self.verify(output)

    def test_missing_field_never_escapes_as_a_lookup_error(self):
        for section in ((), ("dense",), ("dense", "passes", 3), ("branches", "sift"),
                        ("branches", "sift", "best")):
            def locate(output):
                value = output["clones"]
                for part in section:
                    value = value[part]
                return value
            for key in locate(self.outputs["all"]):
                with self.subTest(section=section, key=key):
                    output = deepcopy(self.outputs["all"])
                    del locate(output)[key]
                    with self.assertRaises(Invalid):
                        self.verify(output)

    def test_transformed_controls_and_ambiguous_mirror(self):
        for variant in ("shift", "mirror-x", "rotate-90", "scale-125"):
            for suffix in ("", "-reverse"):
                with self.subTest(variant=variant, direction=suffix):
                    output = self.outputs[variant+suffix]
                    self.verify(output)
                    c = output["clones"]
                    self.assertEqual((c["status"], c["fixture"]), ("measured", variant))
                    b = c["branches"]["sift"]
                    self.assertEqual(b["target"], 62500 if variant=="scale-125" else 40000)
                    self.assertEqual(b["best"]["maxTransformErrorPx"], 0)
                    self.assertEqual(b["best"]["direction"],
                                     "tie" if variant=="mirror-x" else "reverse" if suffix else "forward")
        for key in ("large-shift", "many"):
            self.verify(self.outputs[key])

    def test_reject_inconsistent_pass_geometry_or_source(self):
        for path, replacement in [
                ("branches.sift.best.passId", 6), ("dense.passes.4.best.direction", "invalid"),
                ("dense.passes.4.best.balance", .8), ("dense.passes.4.best.maxTransformErrorPx", -1),
                ("dense.passes.1.target", 63000), ("dense.passes.0.source", 0),
                ("dense.passes.1.hullSha256", "0"*64), ("points", 999999), ("fixture", "translation")]:
            with self.subTest(path=path):
                output=deepcopy(self.outputs["many"])
                item=output["clones"]
                *parents, field = path.split(".")
                for step in parents:
                    item=item[int(step) if step.isdigit() else step]
                item[field]=replacement
                with self.assertRaises(Invalid):
                    self.verify(output)

    def test_historical_extended_counts_do_not_invent_base_pass_supports(self):
        output = deepcopy(self.outputs["base"])
        for p in output["clones"]["dense"]["passes"][:2]:
            for key in ("best","source","target","pixels","outside","hullSha256"):
                del p[key]
        self.verify(output)
        output["clones"]["dense"]["passes"][0]["pixels"] = 0
        with self.assertRaises(Invalid):
            self.verify(output)


if __name__ == "__main__":
    unittest.main()
