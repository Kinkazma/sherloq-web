"""Only fixture recordings. Nothing is downloaded or rendered."""
import unittest

from lab.codec import encode
from .test_pair import view


def batch(*facts,scenario="batch-export",**extra):
    data=dict(schema="sherloq."+scenario+"/1",scenario=scenario,status="finished",step="returned",
              facts=[dict(step=k,values=v) for k,v in facts])
    data.update(extra)
    return view(data)


class BatchPair(unittest.TestCase):
    def test_separate_preparation_result_export_and_return(self):
        facts=[
            ("configured",dict(fast=True,checked=1,side=256,chosen=True)),
            ("prepared",dict(elapsedMs=4158,scopeReady=True,panels=True,text=True,errors=0,images=1)),
            ("confirmed",dict(selected=1,excluded=0,launch=True,confirmed=True)),
            ("results",dict(runs=1,completed=True,failures=0,errors=0,elapsedMs=5640,noSignal=True)),
            ("individual",dict(visible=True,expanded=True,rowVisible=True,viewEnabled=True)),
            ("output",dict(ready=True,consistent=True,different=True,size=98901)),
            ("reopened",dict(sameStudy=True,sameImage=True,readyMessage=True,finished=False)),
            ("archive",dict(stage="read",bytes=355814,entries=8,crc=8,linked=True,png=True,released=True)),
            ("returned",dict(closed=True,same=True,width=256,height=256,size=98901))]
        for scenario in ("batch-ui","batch-export"):
            result=batch(*facts,scenario=scenario)
            obs=result["observed"]
            self.assertEqual(result["observedStep"],"returned")
            for step,values in facts:
                if step!="archive" or scenario=="batch-export":
                    self.assertEqual(obs[step],values)
            self.assertEqual("archive" in obs,scenario=="batch-export")

    def test_failed_or_interrupted_exports_never_imply_a_return(self):
        result=batch(("archive",dict(stage="member",crc=1,bytes=222,released=False)),status="failed",
                     step="archive",reason="export")
        obs=result["observed"]
        self.assertEqual(result["observationCode"],"export")
        self.assertEqual(obs["archive"],dict(stage="member",crc=1,bytes=222,released=False))
        self.assertNotIn("returned",obs)
        self.assertNotIn("results",obs)
        empty=batch(("prepared",dict(errors=2,busy=True)),scenario="batch-ui",step="prepared",
                    status="failed",reason="source")
        self.assertEqual(empty["observationCode"],"source")
        self.assertEqual(empty["observed"]["prepared"],dict(errors=2,busy=True))

    def test_no_private_strings_invalid_counts_duplicate_or_unbound_values(self):
        archive=("archive",dict(stage="PRIVATE",bytes=2**53,dispatches=True,crc=-1,released=True))
        raw=batch(archive,("results",dict(title="PRIVATE",runs=1,errors=True,failures="PRIVATE")),
                  ("returned",dict(name="PRIVATE",closed=1,same=True)),reason="PRIVATE")
        self.assertNotIn(b"PRIVATE",encode(raw))
        self.assertEqual(raw["observed"]["archive"],dict(released=True))
        self.assertEqual(raw["observed"]["results"],dict(runs=1))
        self.assertEqual(raw["observed"]["returned"],dict(same=True))
        for obs in (batch(archive,archive)["observed"],batch(archive,schema="sherloq.batch-ui/1")["observed"]):
            self.assertTrue(obs["factsLimited"])
            self.assertNotIn("archive",obs)
