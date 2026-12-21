"""Protocol counterexamples only. No product, browser, image or network."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest

from lab.codec import Invalid, ROOT, encode, load, save, sha
from lab.report import merge
from lab.suite import prepare, execute
from ledger.dossier import Index, build, main, _pairs, _tokenize
from tests.support import raw, Factory, FakeClock, answer, simulate
from tests.test_analysis import trial
from tests.test_suite import sample


class Dossier(unittest.TestCase):
    def setUp(self):
        manager=tempfile.TemporaryDirectory(dir=ROOT/"ledger")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)

    def simulate(self, name="measures", **kwargs):
        simulate(self.root/name,**kwargs)
        return self.root/name/"diagnostic.json"

    def run_suite(self, **kwargs):
        def steps(job,i):
            def fault(results):
                results["results"][0].update(functional="failed",error={"code":"X"})
            return [(0.01,answer(job,changes=fault if i==1 else None))]
        clock=FakeClock()
        execute(self.root/"lot",*prepare(sample()),clock=clock,launch=Factory(clock,steps=steps),**kwargs)
        return self.root/"lot"/"suite.json"

    def invoke(self, *args):
        messages=StringIO()
        with redirect_stdout(messages),redirect_stderr(messages):
            return main(list(map(str,args)))

    def test_equal_requests_are_not_unique_photos_or_reused_jobs(self):
        first,second=self.simulate("a"),self.simulate("b")
        d=build(dict(a=first,b=second))
        self.assertEqual(d,build(dict(b=second,a=first)))
        self.assertEqual((d["summary"]["selected"],d["summary"]["attempts"]),(4,4))
        self.assertEqual(len(d["environments"]),1)
        self.assertNotIn(str(self.root),encode(d).decode())
        self.assertNotIn("screenshot",encode(d).decode())
        self.assertFalse(d["automaticSelection"])
        with self.assertRaisesRegex(Invalid,"Repeated"):
            build(dict(a=first,b=first))

    def test_pending_or_unissued_does_not_count_as_an_attempt(self):
        d=build({"held":self.simulate(max_jobs=1)})
        s=d["summary"]
        self.assertEqual((s["finished"],s["pending"],s["unreturnedModes"],s["exitCode"]),(1,1,1,3))
        pending=d["sources"]["held"]["reports"]["single"]["records"][1]
        self.assertFalse(pending["attempts"])
        self.assertFalse(pending["modes"][0]["observed"])
        self.assertNotIn("position",pending["modes"][0])

    def test_blocked_step_remains_in_the_denomination(self):
        path=self.run_suite()
        s=build({"work":path})["summary"]
        self.assertEqual((s["selected"],s["finished"],s["accepted"],s["pending"]),(6,4,3,2))
        self.assertEqual((s["unissuedSelection"],s["byStatus"]["BLOCKED"],s["exitCode"]),(2,2,2))
        part=self.root/"first.json"
        save(part,load(path)["reports"]["first"])
        with self.assertRaisesRegex(Invalid,"suite report"):
            build({"a":part})
        with self.assertRaisesRegex(Invalid,"campaign"):
            build({"a":path,"b":path})

    def test_two_independent_fragments_remain_partial_until_verified_merge(self):
        one,two=self.simulate("a",split=(1,2)),self.simulate("b",split=(2,2))
        d=build({"a":one})
        self.assertEqual(d["summary"]["sourceCodes"]["a"],0)
        self.assertEqual(d["summary"]["exitCode"],3)
        p=d["sources"]["a"]["reports"]["single"]["partition"]
        self.assertEqual((p["outsideSelection"],p["index"],p["total"],p["wholePlan"]),(1,1,2,2))
        d=build({"a":one,"b":two})
        self.assertEqual((len(d["summary"]["partialReports"]),d["summary"]["exitCode"]),(2,3))
        self.assertEqual(d["sources"]["b"]["reports"]["single"]["partition"]["assignment"],p["assignment"])
        path=self.root/"merged.json"
        save(path,merge([load(one),load(two)]))
        s=build({"m":path})["summary"]
        self.assertEqual((s["selected"],s["diagnostics"],s["exitCode"]),(2,2,0))
        with self.assertRaisesRegex(Invalid,"Repeated"):
            build({"a":one,"m":path})

    def test_paired_statistics_and_acceleration_assessment_are_explicit(self):
        document=trial()
        ix=Index()
        ix.add("paired",document)
        report=ix.finish()
        self.assertEqual(report["summary"]["screening"],{"RETEST_CANDIDATE":1})
        self.assertTrue(all(v["assessed"]=="PASSED" for v in report["routes"]))
        pair=report["sources"]["paired"]["reports"]["single"]["records"][0]["modes"][1]
        self.assertEqual(pair["axes"]["acceleration"],"PASSED")
        item=pair["outputs"][0]["comparisons"][0]
        self.assertEqual(item["kind"],"comparison")
        self.assertEqual(item["maxAbs"],0)

    def test_declared_acceleration_is_distinct_from_missing_evidence(self):
        def no_evidence(m,i):
            if m["requested"]=="mixed":
                m["outputs"][0]["evidence"]=[]
        ix=Index()
        ix.add("unsupported",trial(edit=no_evidence))
        doc=ix.finish()
        route=next(m for m in doc["routes"] if m["requested"]=="mixed")
        self.assertEqual((route["declared"],route["assessed"]),("proven","INCONCLUSIVE"))
        self.assertEqual(doc["summary"]["screening"],{"HOLD":1})

    def test_relationship_can_fail_even_when_both_members_pass(self):
        pair=dict(selected=1,failed=1,pending=0,passed=0,inconclusive=0,exitCode=2,
                  pairs=[dict(base="a",equalized="b",status="FAILED_NUMERICAL",sample="secret")])
        result=_pairs({"elaPairs":pair,"pcaPairs":pair})
        self.assertEqual(result["elaPairs"]["unresolved"][0]["status"],"FAILED_NUMERICAL")
        self.assertEqual(result["pcaPairs"]["failed"],1)
        self.assertNotIn(b"secret",encode(result))

    def test_private_sample_is_tokenized_for_screening(self):
        case={"sample":"private-group-7","case":"gradient"}
        item=_tokenize(case)
        self.assertEqual(item,{"sampleToken":sha("private-group-7"),"case":"gradient"})
        self.assertEqual(_tokenize(dict(case="ordinary",sample=None)),{"case":"ordinary"})

    def test_recomputed_totals_do_not_trust_external_file(self):
        file=self.simulate()
        out=self.root/"index.json"
        prefix=["--source",f"one={file}"]
        self.assertEqual(self.invoke(*prefix,"--out",out),0)
        self.assertEqual(self.invoke(*prefix,"--out",out),1)
        self.assertEqual(self.invoke(*prefix,"--check",out,"--require-pass"),0)
        self.assertEqual(self.invoke(*prefix,*prefix,"--check",out),1)
        self.assertEqual(self.invoke("--source",f"bad/label={file}","--check",out),1)
        rewritten=load(out)
        rewritten["summary"]["accepted"]=True
        rewritten["sha256"]=sha({k:v for k,v in rewritten.items() if k!="sha256"})
        save(out,rewritten)
        self.assertEqual(self.invoke(*prefix,"--check",out),1)

    def test_cli_partial_and_untrusted_source(self):
        file=self.simulate(split=(1,2))
        out=self.root/"index.json"
        prefix=["--source",f"one={file}"]
        self.assertEqual(self.invoke(*prefix,"--out",out,"--require-pass"),3)
        self.assertEqual(self.invoke(*prefix,"--check",out),0)
        record=load(file)
        record["summary"]["accepted"]=18
        record["sha256"]=sha({k:v for k,v in record.items() if k!="sha256"})
        save(file,record)
        self.assertEqual(self.invoke(*prefix,"--out",self.root/"invalid.json"),1)
        self.assertFalse((self.root/"invalid.json").exists())
