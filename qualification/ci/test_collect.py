"""Verify selection as well as digest. No network, repository or browser is needed."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from bench import bounded_matrix, read_profile
from ci.collect import Execution, admitted, collect, main
from lab.codec import Invalid, ROOT, encode, load, save, sha
from lab.report import verify
from resources.assets import receipt
from tests.support import make, ready, simulate


class Collection(unittest.TestCase):
    def setUp(self):
        area = TemporaryDirectory(dir=ROOT/"ci")
        self.addCleanup(area.cleanup)
        self.work = Path(area.name)
        self.received = self.work/"received"
        self.received.mkdir()
        self.plan = make(profile=read_profile("smoke"))
        self.matrix = bounded_matrix(self.plan, 600, 4)
        self.assertEqual(len(self.matrix["include"]), 2)
        self.execution = Execution("123456789123456789", 1)
        self.version = receipt()["version"]

    def put(self, i, name=None, cap=0, version=None, origin=None, seal=True):
        directory = self.work/str(i)
        simulate(directory, plan=self.plan, split=(i, 2), max_jobs=cap,
                 initialization=lambda n: [(.01, ready(version=version or self.version))])
        document = load(directory/"diagnostic.json")
        admitted(document,self.plan,(i,2))
        path = self.received/self.execution.artifact(name or i)/"diagnostic.json"
        save(path,document)
        if seal:
            save(path.with_name("receipt.json"), (origin or self.execution).receipt(self.plan.fingerprint,document,i,2))
        return path

    def gather(self):
        return collect(self.received, self.plan, self.matrix, self.execution)

    def test_collection_contains_exact_originals(self):
        self.put(2)
        self.put(1)
        doc = admitted(self.gather(),self.plan)
        self.assertEqual(doc["summary"]["accepted"],4)
        self.assertEqual(doc["summary"]["exitCode"],0)
        self.assertEqual(verify(doc),doc["summary"])
        self.assertTrue(doc["ci"]["chromium"]["matchesTrace"])
        self.assertEqual(doc["ci"]["runId"], self.execution.run_id)
        self.assertEqual(doc["ci"]["attempt"], 1)
        self.assertEqual(len(doc["ci"]["receiptSha256"]), 2)
        with self.assertRaises(Invalid):
            admitted(doc,self.plan,(1,1))

    def test_missing_and_partial_are_different(self):
        self.put(1,cap=1)
        with self.assertRaises(Invalid):
            self.gather()
        self.put(2)
        doc = self.gather()
        self.assertEqual(doc["summary"]["exitCode"],3)
        self.assertEqual(doc["summary"]["pending"],1)

    def test_swapped_shards_fail(self):
        self.put(1,2)
        self.put(2,1)
        with self.assertRaises(Invalid):
            self.gather()

    def test_wrong_matrix_or_unrelated_profile_fails(self):
        p = self.put(1)
        self.put(2)
        self.matrix["include"][0]["seconds"]=1
        with self.assertRaises(Invalid):
            self.gather()
        with self.assertRaises(Invalid):
            admitted(load(p),make(),(1,2))
        with self.assertRaises(Invalid):
            admitted(load(p),self.plan,(1,1))

    def test_extra_file_or_edited_diagnostic_fails(self):
        p = self.put(1)
        self.put(2)
        (p.parent/"unrelated.json").write_text("{}")
        with self.assertRaises(Invalid):
            self.gather()
        (p.parent/"unrelated.json").rename(self.work/"other")
        d = load(p)
        d["summary"]["exitCode"] = 2
        save(p,d)
        with self.assertRaises(Invalid):
            self.gather()

    def test_receipt_must_match_even_after_folder_rename(self):
        p = self.put(1,origin=Execution("42", 1))
        other = self.put(2)
        for origin in (Execution("42", 1), Execution(self.execution.run_id, 2)):
            save(p.with_name("receipt.json"), origin.receipt(self.plan.fingerprint,load(p),1,2))
            with self.assertRaisesRegex(Invalid,"receipt"):
                self.gather()
        save(p.with_name("receipt.json"), self.execution.receipt(self.plan.fingerprint,load(other),1,2))
        with self.assertRaisesRegex(Invalid,"receipt"):
            self.gather()

    def test_missing_receipt_and_different_expected_attempt(self):
        self.put(1,seal=False)
        self.put(2)
        with self.assertRaises(Invalid):
            self.gather()
        with self.assertRaises(Invalid):
            collect(self.received,self.plan,self.matrix,Execution(self.execution.run_id,2))

    def test_collection_rechecks_aggregate_provenance(self):
        self.put(1)
        self.put(2)
        doc = self.gather()
        with self.assertRaises(Invalid):
            admitted(doc, self.plan, execution=Execution("42",1))
        doc["ci"]["chromium"]["observed"][0]["version"]="0.0.0.0"
        doc.pop("sha256")
        doc["sha256"]=sha(doc)
        with self.assertRaisesRegex(Invalid,"provenance"):
            admitted(doc,self.plan)

    def test_browser_drift_is_an_observation_and_never_a_silent_match(self):
        self.put(1,version="11.22.33.44")
        self.put(2,version="not-a-version")
        doc = self.gather()
        v = doc["ci"]["chromium"]
        self.assertEqual(doc["summary"]["exitCode"], 0)
        self.assertEqual(v["traceVersion"],self.version)
        self.assertFalse(v["matchesTrace"])
        self.assertEqual((v["mismatchedShards"],v["missingShards"]),([1],[2]))
        self.assertEqual(v["observed"], [{"index":1,"version":"11.22.33.44"},{"index":2,"version":None}])

    def test_execution_ids_are_safe_and_distinct(self):
        self.assertEqual(Execution("local-"+"a"*32,2).artifact(1), "smoke-local-"+"a"*32+"-2-1")
        for value in ("0","",None,"123/..","anything","*","local-x",42):
            with self.assertRaises(Invalid):
                Execution(value,1)
        for attempt in (0,-1,None,"1",False,1.0):
            with self.assertRaises(Invalid):
                Execution("123",attempt)

    def test_artifact_cli_with_simulated_documents_only(self):
        scope = ["--run-id",self.execution.run_id,"--attempt","1"]
        def cli(*args):
            with patch("ci.collect.compile_plan",return_value=self.plan), patch("ci.collect.emit") as emit, \
                    patch("sys.argv",["collect.py", *map(str,args)]):
                self.assertEqual(main(),0)
                return emit.call_args.args[0]
        for i in (1,2):
            path = self.put(i,seal=False)
            digest = sha(load(path))
            checked = cli(path,"--check","--shard",f"{i}/2",*scope,"--receipt")
            self.assertTrue(checked["chromium"]["matchesTrace"])
            self.assertEqual(sha(load(path)),digest)
            self.assertEqual(load(path.with_name("receipt.json"))["diagnosticSha256"],load(path)["sha256"])
        output = self.work/"collection.json"
        args = (self.received,"--matrix",encode(self.matrix).decode(),"--out",output)
        with self.assertRaises(Invalid):
            cli(*args)
        self.assertFalse(output.exists())
        self.assertEqual(cli(*args,*scope),verify(load(output)))
        self.assertEqual(cli(output,"--check",*scope)["chromium"],load(output)["ci"]["chromium"])
        with self.assertRaises(Invalid):
            cli(output,"--check","--run-id",self.execution.run_id,"--attempt",2)
