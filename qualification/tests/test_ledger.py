"""Observed coverage on virtual worker receipts only. No product, browser or image."""
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bench import read_profile
from lab.codec import Invalid, ROOT, encode, load, save, sha
from lab.plan import compile_plan
from lab.report import merge
from lab.runtime import Fault
from lab.suite import execute, prepare
from ledger import build
from ledger.__main__ import main
from tests.support import Factory, FakeClock, answer, inventory, make, raw, ready, simulate
from tests.test_reports import as_png, resigned
from tests.test_references import binding, receipt, CASE
from tests.test_presentation import receipt as ela_receipt


HEX = "file.hex-default-1mp"
DIGEST = "file.digest-default-1mp"


def fail(job, i):
    reply = answer(job)
    reply["result"]["results"][0].update(functional="failed",error={"code":"PRIVATE_REASON"})
    return [(.04,reply)]


class Ledger(unittest.TestCase):
    def setUp(self):
        manager = tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root = Path(manager.name)
        self.paths = 0
        offline = patch("subprocess.Popen", side_effect=AssertionError)
        offline.start()
        self.addCleanup(offline.stop)

    def sample(self, *, plan=None, **options):
        self.paths += 1
        folder = self.root/str(self.paths)
        plan = plan or make()
        options.setdefault("initialization",lambda index:[(.01,ready(target=plan.profile["target"],
                                                                       inputs=plan.header["inputs"]))])
        simulate(folder,plan=plan,**options)
        return folder/"diagnostic.json"

    def read(self, *files):
        doc = build(files)
        self.assertEqual(doc["sha256"],sha({k:v for k,v in doc.items() if k!="sha256"}))
        rows = {r["id"]:r for r in doc["cases"]}
        self.assertEqual((len(rows),len(doc["cases"]),doc["summary"]["total"]),(945,945,945))
        self.assertEqual(len(doc["families"]),11)
        for field in ("total","requested","accepted","requests","observedCalls","setbacks","scientific"):
            self.assertEqual(sum(f[field] for f in doc["families"].values()),doc["summary"][field])
        self.assertNotIn(b"PRIVATE",encode(doc))
        self.assertNotIn(str(self.root),str(doc))
        return doc,rows

    def test_denominators_repetitions_modes_and_distinct_scientific_evidence(self):
        doc,rows = self.read(self.sample(plan=make(repeat=3,modes=["cpu","auto"])))
        s = doc["summary"]
        self.assertEqual((s["requests"],s["attempts"],s["modeCalls"],s["observedCalls"]),(6,6,12,12))
        self.assertEqual((s["unrequested"],s["executed"],s["accepted"],s["scientific"]),(943,2,2,2))
        self.assertEqual(doc["targets"]["chromium"],s)
        self.assertEqual(rows[HEX]["state"],"accepted")
        self.assertEqual(rows["file.hex-default-30mp"]["state"],"unrequested")
        self.assertEqual(rows[HEX]["targets"]["chromium"]["statuses"],{"PASSED":3})
        self.assertEqual(rows["ela.classic-g20-l0-h1-1mp"]["scope"],"outside")
        self.assertEqual(doc["devices"][0]["modes"]["auto"]["observedRoutes"],{"cpu":6})
        self.assertEqual(doc["devices"][0]["modes"]["cpu"]["scientificCalls"],6)

    def test_conflict_across_targets_cannot_disappear(self):
        a = self.sample()
        b = self.sample(plan=make(target="firefox"),steps=fail)
        doc,rows = self.read(a,b)
        self.assertEqual(doc["targets"]["firefox"]["setbacks"],2)
        self.assertEqual(doc["targets"]["chromium"]["accepted"],2)
        self.assertEqual(doc["summary"]["conflicting"],2)
        self.assertEqual(rows[HEX]["state"],"conflicting")
        self.assertEqual(rows[HEX]["errors"],{"FAILED_FUNCTIONAL":1})
        self.assertEqual(rows[HEX]["targets"]["firefox"]["state"],"setback")
        self.assertEqual(len(doc["devices"]),2)
        self.assertEqual(build([b,a]),doc)

    def test_same_plan_and_device_still_have_distinct_executions(self):
        doc,rows = self.read(self.sample(),self.sample(steps=fail))
        self.assertEqual(len(doc["devices"]),1)
        self.assertEqual(doc["summary"]["conflicting"],2)
        self.assertEqual(rows[HEX]["targets"]["chromium"]["requests"],2)
        self.assertEqual(rows[DIGEST]["targets"]["chromium"]["state"],"conflicting")

    def test_failed_first_attempt_and_successful_retry_both_survive(self):
        def replay(job,i):
            return [(.2,Fault("CRASHED","opaque",retry=True))] if i==1 else [(.2,answer(job))]
        doc,_ = self.read(self.sample(steps=replay))
        s=doc["summary"]
        self.assertEqual((s["requests"],s["attempts"],s["modeCalls"],s["observedCalls"]),(2,3,2,2))
        self.assertEqual((s["accepted"],s["recoveredRequests"],s["setbacks"],s["conflicting"]),(2,1,1,1))

    def test_skipped_and_crashed_requests_are_not_inferred_executions(self):
        p=make(select={"configurations":["file.similarity"],"sizes":[1]})
        doc,rows = self.read(self.sample(plan=p))
        self.assertEqual(doc["summary"]["unexecuted"],1)
        self.assertEqual(doc["summary"]["attempts"],0)
        self.assertEqual(doc["devices"][0]["device"],None)
        self.assertEqual(rows[p.jobs[0].row["id"]]["scope"],"external")
        def crash(job,i):
            return [(.15,Fault("CRASHED","transport",retry=False))]
        doc,_=self.read(self.sample(steps=crash))
        self.assertEqual(doc["summary"]["attempted"],2)
        self.assertEqual(doc["summary"]["unexecuted"],2)
        self.assertEqual(doc["summary"]["setbacks"],2)

    def test_pending_and_unsupported_modes_are_not_observations(self):
        def skipped(job,i):
            message=answer(job)
            message["result"]["results"][0].update(functional="not-run",reason="unsupported",outputs=[])
            return [(.05,message)]
        doc,_=self.read(self.sample(steps=skipped,max_jobs=1))
        self.assertEqual((doc["summary"]["attempted"],doc["summary"]["observedCalls"]),(1,0))
        self.assertEqual(doc["summary"]["unexecuted"],2)
        doc,_=self.read(self.sample(),self.sample(steps=skipped))
        self.assertEqual(doc["summary"]["partial"],2)

    def test_shards_collection_and_copy_are_idempotent(self):
        a,b = [self.sample(split=(i,2)) for i in [1,2]]
        merged=self.root/"collection.json"
        save(merged,merge([load(a),load(b)]))
        doc,_=self.read(a,merged,b,merged)
        self.assertEqual(len(doc["fragments"]),2)
        self.assertEqual(doc["summary"]["attempts"],2)
        self.assertEqual(doc,build([merged]))
        self.assertEqual(doc,build([a,b]))

    def test_superseded_snapshot_is_not_double_counted(self):
        path=self.sample(max_jobs=1)
        snapshot=self.root/"pending.json"
        save(snapshot,load(path))
        simulate(path.parent,plan=make())
        final=build([path])
        self.assertEqual(build([snapshot,path]),final)
        self.assertEqual(build([path,snapshot]),final)
        self.assertEqual(final["summary"]["attempts"],2)

    def test_reused_attempt_or_inconsistent_snapshot_is_rejected(self):
        a,b = self.sample(),self.sample()
        document=load(b)
        first=load(a)
        document["records"][0]["attempts"][0]["attempt"]=first["records"][0]["attempts"][0]["attempt"]
        save(b,resigned(document))
        with self.assertRaisesRegex(Invalid,"reused"):
            build([a,b])
        first["summary"]["events"]+=1
        first["records"][0]["attempts"][0]["phase"]="changed"
        save(b,resigned(first))
        with self.assertRaisesRegex(Invalid,"Contradictory"):
            build([a,b])

    def test_suite_and_direct_step_are_one_fragment(self):
        header,plans=prepare({"schema":"sherloq.suite/1","name":"PRIVATE","steps":[
            {"id":"control","profile":raw()}]})
        clock=FakeClock()
        execute(self.root,header,plans,clock=clock,launch=Factory(clock))
        suite=self.root/"suite.json"
        step=self.root/"steps/control/diagnostic.json"
        doc,_=self.read(suite,step)
        self.assertEqual(doc,build([step]))
        self.assertEqual(doc["summary"]["requests"],2)

    def test_special_batches_are_outside_catalogue_totals(self):
        file=self.sample(plan=make(profile=read_profile("batch")),steps=fail)
        doc,_=self.read(file)
        self.assertEqual(doc["summary"]["requested"],0)
        self.assertEqual(doc["batch"]["summary"]["total"],3)
        self.assertEqual(doc["batch"]["summary"]["setbacks"],3)
        self.assertTrue(all(r["scope"]=="batch" for r in doc["batch"]["cases"]))

    def test_pair_failures_remain_distinct_from_individual_acceptance(self):
        def edit(n,eq,output,proof):
            if not eq:
                proof["rgbSha256"]=sha("different")
        plan=make(profile=read_profile("ela"))
        a=self.sample(plan=plan,steps=lambda j,i:ela_receipt(j,i,None))
        b=self.sample(plan=plan,steps=lambda j,i:ela_receipt(j,i,edit))
        doc,rows=self.read(a,b,a)
        p=doc["elaPairs"]
        self.assertEqual((p["selected"],p["passed"],p["failed"],len(p["groups"])),(8,4,4,4))
        self.assertEqual((p["distinct"],p["conflicting"]),(4,4))
        self.assertTrue(all(g["passed"]==g["failed"]==1 for g in p["groups"]))
        self.assertEqual((doc["summary"]["accepted"],doc["summary"]["scientific"]),(8,4))
        self.assertEqual(rows["ela.classic-g20-l0-h1-1mp"]["targets"]["chromium"]["scientificCalls"],0)

    def test_reference_counts_keep_private_fields_out_of_output(self):
        sample="PRIVATE_IMAGE"
        source=sha("sample")
        ref=binding(make(select={"cases":[CASE]}).jobs[0],source,sample=sample)
        ref["contract"]["referenceId"]="PRIVATE_REFERENCE"
        spec=dict(schema="sherloq.inputs/1",samples=[dict(id=sample,fixture="color-chart",sizeMP=1,
                  files=[dict(path="PRIVATE_NAME.png",sha256=source)])],references=[ref])
        manifest=self.root/"PRIVATE_manifest.json"
        save(manifest,spec)
        profile=read_profile("reference")
        profile["select"]["samples"]=[sample]
        plan=compile_plan(profile,input_path=manifest,source=sha("protocol-tests"))
        def step(job,i):
            message=answer(job,fingerprint=source)
            mode=message["result"]["results"][0]
            mode["expectedReferenceCount"]=1
            f=as_png()
            f["reference"]=receipt(ref["contract"],f)
            out=mode["outputs"][0]
            out["files"].append(f)
            out["science"]={"scope":"none","status":"INCONCLUSIVE","checks":[]}
            return [(.04,message)]
        doc,_=self.read(self.sample(plan=plan,steps=step))
        self.assertEqual(doc["references"],dict(requested=1,passed=1,failed=0,inconclusive=0))
        self.assertEqual((doc["summary"]["referenced"],doc["summary"]["scientific"]),(1,0))
        self.assertNotIn(source,str(doc))

    def test_missing_reference_is_an_unexecuted_request(self):
        plan=make(select={"cases":[CASE]},requirements={"axes":["functional","reference"]})
        doc,rows=self.read(self.sample(plan=plan))
        self.assertEqual(doc["references"],dict(requested=1,passed=0,failed=0,inconclusive=1))
        self.assertEqual(rows[CASE]["state"],"unexecuted")

    def test_corrupt_mixed_editions_and_unknown_case_are_rejected(self):
        first=self.sample()
        data=load(first)
        data["summary"]["accepted"]+=10
        broken=self.root/"broken.json"
        save(broken,resigned(data))
        with self.assertRaises(Invalid):
            build([first,broken])
        other=self.sample(plan=compile_plan(raw(),source=sha("different")))
        with self.assertRaisesRegex(Invalid,"bench editions"):
            build([first,other])
        item=dict(make().jobs[0].row,id="PRIVATE_other")
        fake=compile_plan(raw(select={"cases":[item["id"]]}),catalog=[item],
                          inventory=inventory(),source=sha("protocol-tests"))
        with self.assertRaisesRegex(Invalid,"Unknown catalogue entry"):
            build([self.sample(plan=fake)])

    def test_cli_writes_new_file_only(self):
        path=self.sample()
        out=self.root/"ledger.json"
        with redirect_stdout(StringIO()),redirect_stderr(StringIO()):
            self.assertEqual(main([str(path),"--out",str(out)]),0)
            self.assertEqual(main([str(path),"--out",str(out)]),2)
        self.assertEqual(load(out),build([path]))
