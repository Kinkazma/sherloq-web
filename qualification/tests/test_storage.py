"""Narrowly scoped, opt-in recovery of one failed synthetic export."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from lab.codec import ROOT, Invalid, load, sha
from lab.report import verify
from tests.support import answer, make, raw, simulate
from tests.test_boundaries import resign


def scenario(attempts=2, retry=1, **kwargs):
    p = raw(**kwargs)
    if "select" not in kwargs:
        p["select"] = {"cases": ["file.hex-default-1mp"]}
    p["limits"].update(storageRetries=retry, attempts=attempts)
    return p


def failure(job):
    msg = answer(job)
    mode = msg["result"]["results"][0]
    output = mode["outputs"][0]
    output.pop("science")
    output.update(state="error", partial=False, files=[], error={"code": "STORAGE_QUOTA"})
    mode.update(functional="failed", numerical="unchecked", actual="unknown")
    return msg


class Storage(unittest.TestCase):
    def run_case(self, reply, *, directory=None, profile=None, **options):
        if directory is None:
            tmp = TemporaryDirectory(dir=ROOT/"tests")
            self.addCleanup(tmp.cleanup)
            directory = Path(tmp.name)
        p = profile or scenario()
        state, worker, code = simulate(directory, profile=p,
            steps=lambda j,i: [(0.8, reply(j,i))], **options)
        doc = load(state.path/"diagnostic.json")
        self.assertEqual(worker.launches, worker.closed)
        self.assertEqual(verify(doc)["exitCode"], code)
        return doc, worker, code

    def test_isolated_recovery_preserves_original_failure_and_budget(self):
        doc, worker, code = self.run_case(lambda j,i: (failure if i==1 else answer)(j))
        record = doc["records"][0]
        self.assertEqual((code,worker.launches,len(worker.jobs)),(0,2,2))
        self.assertEqual([j["timeout"] for j in worker.jobs],[20000,19200])
        self.assertEqual(record["result"]["status"],"PASSED_WITH_RECOVERY")
        first, second = record["attempts"]
        self.assertNotEqual(first["session"], second["session"])
        self.assertEqual(first["error"]["code"], "STORAGE_QUOTA")
        self.assertEqual(first["storageIncident"]["axes"]["cleanup"], "PASSED")
        self.assertEqual(record["spentSeconds"], 1.6)
        for action in ("same-session","unrelated","unclean","other-input","removed"):
            copy = deepcopy(doc)
            a,b = copy["records"][0]["attempts"]
            original = a["storageIncident"]["observation"]
            if action=="removed":
                del a["storageIncident"]
            elif action=="same-session":
                b["session"]=a["session"]
            elif action=="unrelated":
                a["storageIncident"]["error"]["code"]="OTHER"
            elif action=="unclean":
                original["results"][0]["lifecycle"]["failures"]=["cleanup"]
            else:
                original["inputs"]=[sha("changed")]
                original["results"][0]["outputs"][0]["inputSha256"]=sha("changed")
            with self.assertRaises(Invalid):
                verify(resign(copy))

    def test_incremental_resume_reports_the_first_fault(self):
        with TemporaryDirectory(dir=ROOT/"tests") as tmp:
            root = Path(tmp)
            one,_,code = self.run_case(lambda j,i:failure(j), directory=root,max_jobs=1)
            self.assertEqual((code,one["summary"]["pending"]), (3,1))
            two,w,code = self.run_case(lambda j,i:answer(j), directory=root)
            self.assertEqual((code,w.jobs[0]["timeout"]), (0,19200))
            self.assertEqual(two["records"][0]["attempts"][:1], one["records"][0]["attempts"])

    def test_new_context_even_after_other_work(self):
        doc,w,code=self.run_case(lambda j,i:(failure if i==1 else answer)(j),
            profile=scenario(select=raw()["select"]))
        self.assertEqual((code,w.launches,len(w.jobs)), (0,3,3))
        self.assertEqual(w.jobs[0]["row"]["id"],w.jobs[-1]["row"]["id"])

    def test_refuse_new_input_and_unbounded_repetition(self):
        _,w,code=self.run_case(lambda j,i:failure(j) if i==1 else answer(j,fingerprint=sha("changed")))
        self.assertEqual((code,len(w.jobs)),(1,2))
        doc,w,code=self.run_case(lambda j,i:failure(j),profile=scenario(attempts=5))
        self.assertEqual((code,len(w.jobs)), (2,2))
        self.assertEqual(doc["records"][0]["result"]["status"], "FAILED_FUNCTIONAL")
        for p in (scenario(attempts=1),scenario(retry=2),scenario(retry=True)):
            with self.assertRaises(Invalid):
                make(p)

    def test_no_retry_for_incomplete_or_ambiguous_evidence(self):
        for reason in ("off","multiple","partial","cleanup","exception","other","output","scientific"):
            def fault(j,i):
                msg=failure(j)
                mode=msg["result"]["results"][0]
                out=mode["outputs"][0]
                if reason=="partial":out["partial"]=True
                if reason=="cleanup":mode["lifecycle"]["failures"]=["cleanup"]
                if reason=="exception":msg["failures"]=[{"kind":"exception"}]
                if reason=="other":out["error"]["code"]="UNRELATED"
                if reason=="output":out["files"]=[{"bytes":42}]
                if reason=="scientific":out["science"]={"status":"FAILED_NUMERICAL"}
                return msg
            p=scenario(retry=0 if reason=="off" else 1, modes=["cpu","auto"] if reason=="multiple" else ["cpu"])
            _,w,code=self.run_case(fault, profile=p)
            self.assertEqual((code,len(w.jobs)),(2,1),reason)

