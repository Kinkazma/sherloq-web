"""An incident replay is a new selection, never an edit or a second attempt of the original."""
from copy import deepcopy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bench import main,read_profile,_write_new
from lab.codec import ROOT,Invalid,load,save,sha
from lab.plan import compile_plan
from lab.replay import select,signature
from lab.report import merge,verify
from lab.suite import prepare,execute
from tests.support import raw,simulate,answer,FakeClock,Factory
from tests.test_presentation import receipt
from tests.test_reports import resigned


class Replay(unittest.TestCase):
    def setUp(self):
        manager=tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)
        self.original=compile_plan(raw(repeat=3,modes=["cpu","auto"],series=[20,21,22],
            schedule={"timezone":"Europe/Paris"},select={"cases":["file.digest-default-1mp"]}))
        def steps(job,n):
            msg=answer(job)
            result=msg["result"]
            result["inputs"] += [sha("next"),sha("last")]
            for m in result["results"]:
                for key in result["inputs"][1:]:
                    m["outputs"].append(dict(deepcopy(m["outputs"][0]),inputSha256=key))
                m["order"]=[0,1,2]
            if n==2:
                result["results"][0]["outputs"][0]["science"]["checks"][0]["ok"]=False
            return [(.04,msg)]
        self.steps=steps
        simulate(self.root/"first",plan=self.original,steps=steps)
        self.path=self.root/"first"/"diagnostic.json"
        self.doc=load(self.path)
        self.selected=self.doc["records"][1]["request"]
        self.assertEqual(verify(self.doc)["exitCode"],2)

    def test_preserve_even_order_series_and_identity_in_a_fresh_plan(self):
        replay=select(self.doc)
        repeated=compile_plan(replay)
        self.assertEqual(len(repeated.jobs),1)
        j=repeated.jobs[0]
        self.assertEqual((j.repetition,j.modes,j.row["series"]),(2,("auto","cpu"),[20,21,22]))
        self.assertNotEqual(j.id,self.selected["id"])
        self.assertEqual(signature(j.request()),signature(self.selected))
        self.assertEqual(self.original.profile,repeated.profile)
        self.assertEqual(repeated.header["replay"]["diagnostic"],self.doc["sha256"])
        state,worker,code=simulate(self.root/"second",plan=repeated,steps=self.steps)
        self.assertEqual((len(worker.jobs),code),(1,0))
        second=load(self.root/"second"/"diagnostic.json")
        self.assertEqual(verify(second)["accepted"],1)
        third=compile_plan(select(second,tasks=[j.id]))
        self.assertEqual(signature(third.jobs[0].request()),signature(j.request()))
        self.assertEqual(self.doc,load(self.path))

    def test_no_unknown_tasks_and_no_rewriting(self):
        for tasks in [[sha("absent")],[self.selected["id"]]*2]:
            with self.assertRaises(Invalid):
                select(self.doc,tasks=tasks)
        altered=deepcopy(self.doc)
        altered["records"][0]["result"]["status"]="TIMEOUT"
        with self.assertRaises(Invalid):
            select(altered)
        with self.assertRaises(Invalid):
            _write_new(self.path,{"unrelated":True})
        self.assertEqual(load(self.path),self.doc)

    def test_reject_stale_harness_target_or_manifest(self):
        file=select(self.doc)
        for kwargs in ({"source":sha("new")},{"target":"firefox"}):
            with self.assertRaises(Invalid):
                compile_plan(file,**kwargs)
        file["profile"]["limits"]["caseSeconds"]=1234
        with self.assertRaises(Invalid):
            compile_plan(file)
        with self.assertRaises(Invalid):
            compile_plan(resigned(file))

    def test_repetition_expansion_and_cli(self):
        out=self.root/"selection.json"
        with patch("bench.emit") as emit:
            self.assertEqual(main(["replay",str(self.path),"--out",str(out),"--all-repeats"]),0)
            self.assertEqual(emit.call_args.args[0]["productOperationsExecuted"],0)
            self.assertEqual(main(["plan",str(out)]),0)
            self.assertEqual(emit.call_args.args[0]["selected"],3)
        p=compile_plan(load(out))
        self.assertEqual([j.repetition for j in p.jobs],[1,2,3])

    def test_expand_ela_pairs_even_for_successful_controls(self):
        plan=compile_plan(read_profile("ela"))
        parts=[]
        for i in range(1,3):
            place=self.root/f"pair{i}"
            simulate(place,plan=plan,steps=lambda j,n:receipt(j,n,None),split=(i,2))
            parts.append(load(place/"diagnostic.json"))
        doc=merge(parts)
        with self.assertRaises(Invalid):
            select(doc)
        pair=doc["summary"]["elaPairs"]["pairs"][1]
        request=select(doc,tasks=[pair["equalized"]])
        p=compile_plan(request)
        self.assertEqual(len(p.jobs),2)
        self.assertEqual(p.jobs[0].affinity(),p.jobs[1].affinity())
        request["signatures"]=request["signatures"][:1]
        request["origin"]["requests"]=sha(request["signatures"])
        with self.assertRaisesRegex(Invalid,"paired ELA"):
            compile_plan(resigned(request))

    def test_suite_step_is_deliberate(self):
        header,plans=prepare({"schema":"sherloq.suite/1","name":"two",
              "steps":[{"id":"one","profile":raw()},{"id":"two","profile":raw(),"after":["one"]}]})
        clock=FakeClock()
        execute(self.root/"multi",header,plans,clock=clock,launch=Factory(clock))
        doc=load(self.root/"multi"/"suite.json")
        with self.assertRaises(Invalid):
            select(doc)
        r=doc["reports"]["two"]["records"][1]["request"]
        replay=select(doc,step="two",tasks=[r["id"]])
        self.assertEqual(signature(compile_plan(replay).jobs[0].request()),signature(r))
        self.assertEqual(replay["origin"]["source"],doc["sha256"])
