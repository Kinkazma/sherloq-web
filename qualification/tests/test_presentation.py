from copy import deepcopy
from pathlib import Path
import tempfile
import unittest

from bench import bounded_matrix,read_profile
from lab.codec import ROOT,Invalid,load,sha
from lab.report import merge,verify
from tests.support import make,simulate,answer
from tests.test_reports import as_png,resigned


def receipt(job,n,edit):
    pair = job["row"]["variant"].endswith("h1")
    response = answer(job)
    m=response["result"]["results"][0]
    o=m["outputs"][0]
    if pair:
        o.update(science={"scope":"none","status":"INCONCLUSIVE","checks":[]})
    else:
        o["science"].update(scope="ela/jpeg-admissible-levels",checks=[
            {"id":"original-sha256","ok":True},{"id":"jpeg-quality","ok":True},
            {"id":"residual-codes","ok":True,"stats":{"samples":3000000,"invalid":0,
                                         "alphaChanged":0,"distinct":8,"admitted":16,"first":None}}])
    f=as_png("after" if pair else "before")
    proof={"schema":"sherloq.ela-pair/1","status":"measured","role":"equalized" if pair else "base",
           "width":1000,"height":1000,"pngSha256":f["hash"],"sampleSha256":f["sampleSha256"],
           "inputSha256":o["inputSha256"],"codecSha256":sha("jpeg"),"baseBackend":"cpu",
           "equalizationBackend":"cpu" if pair else None,"changedPixels":None if pair else 42,
           "rgbSha256":as_png("after")["sampleSha256"]}
    f.update(elaPair=proof)
    o.update(files=[f])
    if edit:
        edit(n,pair,o,proof)
    return [(.03,response)]


class Presentation(unittest.TestCase):
    def setUp(self):
        manager=tempfile.TemporaryDirectory(dir=ROOT/"tests")
        self.addCleanup(manager.cleanup)
        self.root=Path(manager.name)
        self.plan=make(profile=read_profile("ela"))

    def document(self,i=1,total=1,edit=None,cap=0):
        work=self.root/str(i)
        state,worker,code=simulate(work,plan=self.plan,split=(i,total),max_jobs=cap,
                                   steps=lambda j,n:receipt(j,n,edit))
        doc=load(work/"diagnostic.json")
        self.assertEqual(verify(doc)["exitCode"],code)
        return doc

    def test_pairs_survive_sharding_and_merge(self):
        doc=merge([self.document(i,4) for i in [3,2,1,4]])
        self.assertEqual(doc["summary"]["elaPairs"]["passed"],4)
        with self.assertRaises(Invalid):
            self.plan.split(5)
        with self.assertRaises(Invalid):
            bounded_matrix(self.plan,400,24)

    def test_interrupted_pair_is_pending(self):
        stats=self.document(cap=1)["summary"]
        self.assertEqual((stats["exitCode"],stats["elaPairs"]["pending"]),(3,4))
        self.assertEqual(self.document()["summary"]["exitCode"],0)

    def test_one_failed_pair_blocks_eight_successful_tasks(self):
        def mutate(n,pair,o,p):
            if n==1:
                p["rgbSha256"]=sha("changed")
        summary=self.document(edit=mutate)["summary"]
        self.assertEqual((summary["accepted"],summary["elaPairs"]["failed"],summary["exitCode"]),(8,1,2))

    def test_changed_codec_cannot_be_compared(self):
        def drift(n,pair,o,p):
            if pair:
                p["codecSha256"]=sha("other")
        s=self.document(edit=drift)["summary"]
        self.assertEqual((s["elaPairs"]["inconclusive"],s["exitCode"]),(4,2))

    def test_invalid_claims_and_missing_measurements_do_not_pass(self):
        base=self.document()
        for field in ("inputSha256","pngSha256","sampleSha256","rgbSha256","width","role","changedPixels"):
            d=deepcopy(base)
            proof=d["records"][1]["result"]["observation"]["results"][0]["outputs"][0]["files"][0]["elaPair"]
            proof[field]=sha("unrelated")
            with self.assertRaises(Invalid):
                verify(resigned(d))
        d=deepcopy(base)
        del d["records"][1]["result"]["observation"]["results"][0]["outputs"][0]["files"][0]["elaPair"]
        with self.assertRaises(Invalid):
            verify(resigned(d))

    def test_a_missing_partner_is_rejected_at_compile_time(self):
        profile=read_profile("ela")
        profile["select"]={"cases":["ela.classic-g20-l1-h0-1mp"]}
        with self.assertRaises(Invalid):
            make(profile=profile)

    def test_equalized_image_cannot_be_a_copy_when_projection_differs(self):
        def duplicate(n,pair,o,p):
            if not pair:
                # Opaque RGBA. RGB digest and decoded samples have different layouts.
                o["files"][0]["colorType"]=6
                o["files"][0]["hash"]=p["pngSha256"]=as_png("after")["hash"]
        self.assertEqual(self.document(edit=duplicate)["summary"]["elaPairs"]["failed"],4)

    def test_incomplete_base_oracle_is_inconclusive(self):
        def missing(n,pair,o,p):
            if not pair:
                o["science"]["checks"][-1]["stats"]["distinct"]=1
        self.assertEqual(self.document(edit=missing)["summary"]["elaPairs"]["inconclusive"],4)

    def test_change_count_and_rgb_hash_must_agree(self):
        doc=self.document()
        o=doc["records"][0]["result"]["observation"]["results"][0]["outputs"][0]
        f=o["files"][0]
        f["elaPair"]["rgbSha256"]=f["sampleSha256"]
        with self.assertRaisesRegex(Invalid,"should change"):
            verify(resigned(doc))
