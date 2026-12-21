"""Offline-only checks of scalar bindings, missing historical measurements and deltas."""
from copy import deepcopy
import unittest
from unittest.mock import patch

from lab.codec import Invalid,sha
from port.panels import PAIRS_HASH,annotations
from .compare import compare
from .observations import admit
from .regions import inspect
from .test_compare import fixture,packet


def example(method="dda",station="a"):
    case=fixture()
    sample=next(iter(annotations(PAIRS_HASH).values()))
    config="ai.generation."+method
    shared=method not in ("spai","bfree")
    operation="ai.generation.detect" if shared else config
    native=[sample["width"],sample["height"]]
    params={"method":method} if shared else {}
    case["request"].update(sample=sample["id"],params=params,paramsSha256=sha(params),native=native,
                           operation=operation,catalogOperation=operation,config=config,inputHashes=[sample["sha256"]])
    mode=case["modes"][0]
    mode.update(actual="unknown",inputs=[sample["sha256"]])
    out=mode["output"]["outputs"][0]
    out.pop("score")
    item=dict(schema="sherloq.detector-scalars/1",method=method,score=.25,logit=-1.0986122886681098)
    primary=dict(exportIndex=0,role="result",ext="json",bytes=9983,hash=station*64,detector=item)
    other=dict(exportIndex=1,role="result",ext="json",bytes=460,hash="d"*64)
    out.update(inputSha256=sample["sha256"],width=native[0],height=native[1],params=params,
               operation=operation,catalogOperation=operation,modelRequired=True,modelSha256="b"*64,
               actual="unknown",provenance="cpu",files=[primary,other],fileCount=2)
    doc=packet(case,station)
    doc["stages"]["s"]["manifest"]["plan"]["inputs"]=PAIRS_HASH
    return doc,out


class DetectorScalars(unittest.TestCase):
    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_six_detectors_preserve_unknown_backend_and_compute_only_scalar_deltas(self,reads):
        for method in ("dda","gapl","community-forensics","prl","spai","bfree"):
            a,out=example(method)
            b,right=example(method,"b")
            right["files"][0]["detector"].update(score=.75,logit=1.0986122886681098)
            row=inspect(a)["rows"][0]
            self.assertEqual(row["actual"],"unknown")
            self.assertEqual(row["observation"]["detector"],dict(method=method,score=.25,logit=-1.0986122886681098))
            pair=compare(a,b)["rows"][0]["outputs"][0]
            self.assertEqual(pair["actual"],["unknown","unknown"])
            self.assertEqual(pair["detector"],dict(method=method,scores=[.25,.75],scoreDelta=.5,
                logits=[-1.0986122886681098,1.0986122886681098],logitDelta=2.1972245773362196))
            right["files"][0]["hash"]=out["files"][0]["hash"]
            self.assertEqual(compare(a,b)["rows"][0]["outputs"],[{"state":"inconsistent-detector-export"}])

    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_no_invented_scores_from_legacy_bytes_or_partial_reports(self,reads):
        old,left=example()
        new,right=example(station="b")
        left["files"][0].pop("detector")
        self.assertEqual(inspect(old)["rows"][0]["observation"]["detector"]["omitted"],"not-recorded")
        diff=compare(old,new)["rows"][0]["outputs"][0]["detector"]
        self.assertEqual(diff,dict(method="dda",omitted=["not-recorded",None]))
        right["files"][0]["detector"]=dict(schema="sherloq.detector-scalars/1",method="dda",omitted="unbound")
        self.assertEqual(inspect(new)["rows"][0]["observation"]["detector"]["omitted"],"unbound")
        right["partial"]=True
        self.assertEqual(compare(old,new)["positions"],{"missing-evidence":1})

    def test_identity_and_strict_scalar_schema(self):
        for change in (dict(method="gapl"),dict(score=True),dict(score=1.1),dict(logit=float("inf")),
                       dict(logit=None),dict(raw="redacted"),dict(omitted="unbound")):
            doc,out=example()
            out["files"][0]["detector"].update(change)
            row=doc["row"]
            with self.assertRaises(Invalid):
                admit(row["request"],row["modes"][0])
        for cause in ("wrong-export","model","config","oversize","wrong-file"):
            doc,out=example()
            row=doc["row"]
            if cause=="wrong-export":
                out["files"][1]["detector"]=deepcopy(out["files"][0]["detector"])
            if cause=="config":
                row["request"]["config"]="ai.generation.gapl"
            if cause=="model":
                out.update(modelRequired=False,modelSha256=None)
            if cause=="oversize":
                out["files"][0]["bytes"]=65537
            if cause=="wrong-file":
                out["files"][0]["role"]="scope"
            with self.assertRaises(Invalid):
                admit(row["request"],row["modes"][0])


if __name__=="__main__":
    unittest.main()
