"""Cross-profile checks from verified, wholly simulated browser receipts."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from lab.codec import ROOT, Invalid, encode, load, save, sha
from lab.report import merge
from lab.suite import execute, prepare
from ledger.clones import build, main
from tests.support import Factory, FakeClock, answer, make, raw, simulate
from tests.test_clones import simulated_outputs
from tests.test_reports import resigned


def key(n, variant="default"):
    return f"clone-{n}-{variant}-1mp"


def scenario(ids, *, jobs=1, repeat=1):
    p = raw(select={"cases":ids}, requirements={"axes":["functional", "cleanup"]}, repeat=repeat)
    p["limits"]["jobsPerSession"] = jobs
    return make(p)


def strip_supports(output):
    for p in output["clones"]["dense"]["passes"][:2]:
        for k in ("pixels", "source", "target", "outside", "hullSha256", "best"):
            del p[k]


class CloneLedger(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.samples = simulated_outputs()

    def setUp(self):
        manager = TemporaryDirectory(dir=ROOT / "tests")
        self.addCleanup(manager.cleanup)
        self.root = Path(manager.name)
        self.n = 0
        offline = patch("subprocess.Popen", side_effect=AssertionError)
        offline.start()
        self.addCleanup(offline.stop)

    def simulate(self, ids=None, *, plan=None, labels=None, change=None, fail=None,
                 jobs=1, repeat=1, folder=None, fixed_input=False, **kw):
        self.n += 1
        path = self.root / (folder or str(self.n))
        p = plan or scenario(ids, jobs=jobs, repeat=repeat)

        def steps(job, i):
            r = job["row"]
            case = r["id"]
            digest = sha("same") if fixed_input else sha([r["fixture"],r["variant"]])
            msg = answer(job, fingerprint=digest)
            mode = msg["result"]["results"][0]
            if case == fail:
                mode.update(functional="failed", error={"code":"PRIVATE"})
            elif r["config"].startswith("clone-"):
                sample = r["variant"] if r["config"]=="clone-19" and r["variant"]!="default" else case
                sample = (labels or {}).get(case, "all" if case == key(19) else sample)
                out = mode["outputs"][0]
                out.update(pixelSha256=sha(["pixels",digest]),
                           clones=deepcopy(self.samples[sample]["clones"]))
                if change:
                    change(case, out)
            return [(.02,msg)]
        simulate(path, plan=p, steps=steps, **kw)
        return load(path / "diagnostic.json")

    def test_six_edges_two_shared_charts_two_voting_families(self):
        keys = [key(n,v) for n in (0,4,5,6,14) for v in ("default","repeated")]
        doc = self.simulate(keys+[key(19),"file.hex-default-1mp"])
        report = build(doc)
        s = report["summary"]
        self.assertEqual((s["observations"],s["excludedRequests"],s["uniqueEncodedInputs"],
                          s["independentPhotographs"]), (11,1,2,0))
        self.assertEqual(s["comparisons"], {"AGREE":6})
        self.assertEqual(s["controls"]["measured"], {"observations":5, "alerts":5})
        advanced, = [v for v in report["observations"] if v["config"]=="clone-19"]
        self.assertEqual((advanced["peakMethodVotes"], len(advanced["passes"])), (2,11))
        self.assertEqual(advanced["branches"]["sift"]["groups"], 9)
        self.assertEqual(advanced["passes"][1]["groups"], 1)
        self.assertEqual(report, build([doc,doc]))
        self.assertEqual(report["sha256"],sha({k:v for k,v in report.items() if k!="sha256"}))

    def test_mirror_rotation_and_scale_are_one_source_series_not_four_base_comparisons(self):
        p = make(load(ROOT/"profiles"/"clone-transforms.json"))
        data = build(self.simulate(plan=p))
        self.assertEqual(data["summary"]["fixtures"], {k:1 for k in ("shift","rotate-90","scale-125","mirror-x")})
        self.assertFalse(data["comparisons"])
        for item in data["observations"]:
            self.assertEqual(item["branches"]["sift"]["best"]["maxTransformErrorPx"], 0)

    def test_same_hulls_can_hide_a_transform_change(self):
        doc = self.simulate([key(5),key(6),key(14),key(19)], labels={key(14):"drift"})
        data = build(doc)
        self.assertEqual(data["summary"]["comparisons"], {"AGREE":2, "DIFFER":2})
        for item in data["comparisons"]:
            self.assertEqual(item["changed"], ["best"] if item["branch"]=="sift" else [])

    def test_counts_only_in_historical_19_and_exclusive_inference(self):
        def old(case, out):
            if case==key(19):
                strip_supports(out)
        for label, scope, status in (("base","exclusive-family","AGREE"), ("all","counts-only","INCONCLUSIVE")):
            data = build(self.simulate([key(14),key(19)], labels={key(19):label}, change=old))
            edges = [c for c in data["comparisons"] if c["right"]=="clone-19"]
            self.assertEqual(len(edges), 2)
            for pair in edges:
                self.assertEqual((pair["rightBasis"], pair["status"]), (scope,status))
                self.assertEqual("hullSha256" in pair["unavailable"], label=="all")

    def test_repeated_pattern_empty_support_is_not_positive_evidence(self):
        labels = {key(i,"repeated"):"empty-control-"+str(i) for i in (5,6,14)}
        labels[key(4,"repeated")]="limited-control"
        doc = self.simulate([*labels,key(0,"repeated")],labels=labels,fail=key(0,"repeated"))
        data = build(doc)
        self.assertNotIn(b"PRIVATE",encode(data))
        self.assertEqual(data["summary"]["controls"], {
            "measured":{"observations":3,"alerts":0}, "limited":{"observations":1,"alerts":1}, "unknown":1})
        self.assertEqual(data["summary"]["observationsByStatus"]["technical-failure"],1)
        for pair in data["comparisons"]:
            self.assertEqual((pair["status"],pair["reasons"]),("INCONCLUSIVE",["empty-support"]))

    def test_missing_and_cached_passes_never_inherit_other_matches(self):
        for label in ("cache","large","missing"):
            with self.subTest(label=label):
                data = build(self.simulate([key(14),key(19)],labels={key(19):label}))
                self.assertTrue(all(c["status"]=="INCONCLUSIVE" for c in data["comparisons"]))
        missing = build(self.simulate([key(14),key(19)],labels={key(19):"none"}))
        for c in missing["comparisons"]:
            if c["right"]=="clone-19":
                self.assertEqual(c["status"],"DIFFER")
                self.assertIn("linked",c["changed"])

    def test_unverified_fields_are_not_published_or_credited(self):
        def extra(case,out):
            c=out["clones"]
            if case==key(4,"repeated"):
                c["branches"]["sparse"]["linked"]="PRIVATE"
                c["linkedEntriesHint"]="PRIVATE"
            if case==key(5,"repeated"):
                c["dense"]["reportedGpuJobs"]="PRIVATE"
                c["dense"]["passes"]=[{"turns":["PRIVATE"]}]
                c["branches"]["zernike"]["best"]={"balance":"PRIVATE"}
            if case==key(6):
                c["branches"]["sift"]["best"]["passId"]="PRIVATE"
        doc=self.simulate([key(4,"repeated"),key(5,"repeated"),key(14,"repeated"),key(6)],
                          labels={key(4,"repeated"):"limited-control"},change=extra)
        data=build(doc)
        self.assertNotIn(b"PRIVATE",encode(data))
        pair, = [c for c in data["comparisons"] if c["left"]=="clone-5"]
        self.assertIn("unknown-pass-route",pair["reasons"])

    def test_equal_footprints_do_not_mask_an_unverified_dispatch(self):
        def extra(case,out):
            if case==key(14):
                out["clones"]["dense"]["reportedGpuJobs"]=1
        data=build(self.simulate([key(5),key(6),key(14),key(19)],change=extra))
        self.assertEqual(data["summary"]["comparisons"],{"INCONCLUSIVE":4})
        for pair in data["comparisons"]:
            self.assertIn("unknown-pass-route",pair["reasons"])

    def test_separate_repetitions_do_not_inflate_the_source_population(self):
        data=build(self.simulate([key(5),key(6),key(14),key(19)],repeat=2))
        self.assertEqual(data["summary"]["uniqueEncodedInputs"],1)
        self.assertEqual(data["summary"]["comparisons"],{"AGREE":8})
        self.assertEqual({c["repetition"] for c in data["comparisons"]},{1,2})

    def test_control_cannot_silently_reuse_the_positive_fixture(self):
        cases = [key(i,variant) for i in [5,14] for variant in ["default","repeated"]]
        data=build(self.simulate(cases,fixed_input=True))
        self.assertEqual((data["summary"]["crossFixtureConflicts"],data["summary"]["uniqueEncodedInputs"]),(1,1))
        self.assertEqual(data["summary"]["controls"]["unknown"],2)
        self.assertEqual(data["summary"]["controls"]["measured"]["alerts"],0)
        self.assertTrue(all(c["status"]=="INCONCLUSIVE" for c in data["comparisons"]))
        self.assertTrue(all("duplicate-input-across-fixtures" in o["limits"] for o in data["observations"]))

    def test_two_complete_runs_preserve_the_disagreement_without_cartesian_pairs(self):
        ids=[key(5),key(6),key(14),key(19)]
        a = self.simulate(ids)
        b = self.simulate(ids, labels={key(14):"drift"})
        data = build([b,a])
        self.assertEqual(data, build([a,b,a,b]))
        self.assertEqual(data["summary"]["comparisons"], {"AGREE":6, "DIFFER":2})
        self.assertEqual(data["summary"]["conflictingComparisons"],2)
        self.assertEqual(data["summary"]["uniqueEncodedInputs"],1)

    def test_session_position_domain_and_decoded_pixels_are_alignment_requirements(self):
        for attr, reason in ((None,"different-position"),("pixelSha256","different-pixels"),
                             ("domainSha256","different-domain"), ("effectiveView","different-view")):
            def change(case,out):
                if case==key(5) and attr:
                    out[attr]=sha("other")
            with self.subTest(field=attr):
                data = build(self.simulate([key(5),key(14)],jobs=0 if attr is None else 1,change=change))
                edge, = [c for c in data["comparisons"] if c["left"]=="clone-5"]
                self.assertEqual(edge["status"],"INCONCLUSIVE")
                self.assertIn(reason,edge["reasons"])

    def test_duplicate_ambiguous_and_unbound_observations(self):
        a,b = self.simulate([key(5)]),self.simulate([key(14)])
        pair, = [c for c in build([a,b])["comparisons"] if c["left"]=="clone-5"]
        self.assertEqual((pair["status"],pair["reasons"]),("INCONCLUSIVE",["station-unverified"]))
        for doc in (a,b):
            doc["sessions"][0]["sample"]["relay"] = {"station":"a"*32, "lease":sha("lease")}
            resigned(doc)
        data = build([b,a])
        self.assertEqual(data,build([a,b]))
        pair, = [c for c in data["comparisons"] if c["left"]=="clone-5"]
        self.assertEqual((pair["status"],pair["stationEvidence"]),("AGREE","same-lease-station"))
        duplicate=self.simulate([key(5)])
        duplicate["sessions"][0]["sample"]["relay"]={"station":"a"*32,"lease":sha("another")}
        pair, = [c for c in build([a,b,resigned(duplicate)])["comparisons"] if c["left"]=="clone-5"]
        self.assertIn("ambiguous-repetitions",pair["reasons"])

    def test_merge_and_resumption_do_not_multiply_executions(self):
        plan = scenario([key(5),key(6),key(14),key(19)])
        start=self.simulate(plan=plan,folder="first",split=(1,2),max_jobs=1)
        first=self.simulate(plan=plan,folder="first",split=(1,2))
        second=self.simulate(plan=plan,split=(2,2))
        merged=merge([first,second])
        self.assertEqual(build(merged), build([start,second,first,merged]))
        self.assertEqual(build(merged)["summary"]["observations"],4)

    def test_virtual_suite_and_extracted_step_are_one_measurement(self):
        header, plans=prepare(dict(schema="sherloq.suite/1", name="clones-check",
                                   steps=[dict(id="extended", profile="clone-extended")]))
        def steps(job, i):
            msg = answer(job)
            msg["result"]["results"][0]["outputs"][0]["clones"] = deepcopy(self.samples["base"]["clones"])
            return [(.02,msg)]
        clock = FakeClock()
        execute(self.root, header, plans, clock=clock, launch=Factory(clock,steps=steps))
        suite = load(self.root / "suite.json")
        step = suite["reports"]["extended"]
        report = build([suite,step])
        self.assertEqual(report, build(step))
        self.assertEqual(report["summary"]["observationsByStatus"],{"measured":1})
        self.assertEqual(report["summary"]["comparisons"],{"INCONCLUSIVE":2})

    def test_reject_modified_documents_mixed_editions_and_no_overwrite(self):
        a=self.simulate([key(5)])
        b=deepcopy(a)
        b["plan"]["harness"]=sha("different")
        for docs in ([],[b],[a,resigned(deepcopy(b))]):
            with self.assertRaises(Invalid):
                build(docs)
        src,dest=self.root/"one.json",self.root/"summary.json"
        save(src,a)
        with redirect_stdout(StringIO()),redirect_stderr(StringIO()):
            self.assertEqual(main([str(src),"--out",str(dest)]),0)
            self.assertEqual(main([str(src),"--out",str(dest)]),2)
        self.assertEqual(load(dest),build(a))
        self.assertNotIn(str(self.root),str(load(dest)))


if __name__ == "__main__":
    unittest.main()
