"""Compact auxiliary observations and post-return deltas, no product required."""
from copy import deepcopy
import unittest

from lab.codec import Invalid
from .auxiliary_values import values,MEDIAN,PRNU
from .compare import compare_output
from .observations import admit
from .test_compare import fixture


def example(op,entries):
    case=fixture()
    job=case["request"]
    key="database" if op==PRNU else "median"
    job.update(operation=op,catalogOperation=op,config=op,requires=[key],auxiliaryHashes={key:"c"*64})
    out=case["modes"][0]["output"]["outputs"][0]
    out.pop("score")
    out.update(operation=op,catalogOperation=op,auxiliarySha256="c"*64,
               modelRequired=op==MEDIAN,modelSha256="f"*64 if op==MEDIAN else None)
    item=dict(schema="sherloq.auxiliary-values/1",operation=op,entries=entries)
    out["files"]=[dict(exportIndex=0,role="result",ext="json",bytes=1024,hash="a"*64,auxiliaryValues=item)]
    admit(job,case["modes"][0])
    return out


class NativeValues(unittest.TestCase):
    def test_compare_keys_not_ranks(self):
        left=example(PRNU,[dict(cameraKey="d"*64,score=.5),dict(cameraKey="e"*64,score=-.25)])
        right=deepcopy(left)
        f=right["files"][0]
        rows=f["auxiliaryValues"]["entries"]
        rows.reverse()
        rows[1]["score"]=-.5
        self.assertEqual(compare_output(left,right)["state"],"inconsistent-auxiliary-export")
        f["hash"]="b"*64
        result=compare_output(left,right)["auxiliaryValues"]["entries"]
        self.assertEqual((result[0]["ranks"],result[0]["scoreDelta"]),([1,2],-1))
        rows.pop()
        self.assertEqual(compare_output(left,right)["state"],"different-camera-set")
        right["auxiliarySha256"]="e"*64
        self.assertEqual(compare_output(left,right)["state"],"auxiliary")

    def test_missing_data_does_not_create_zero(self):
        left=example(MEDIAN,[dict(mean=.125,validBlocks=63)])
        right=example(MEDIAN,[dict(mean=.875,validBlocks=62)])
        f=right["files"][0]
        f["hash"]="b"*64
        row=lambda:compare_output(left,right)["auxiliaryValues"]["entries"][0]
        self.assertEqual(row()["meanDelta"],.75)
        self.assertEqual(row()["validBlocks"],[63,62])
        f["auxiliaryValues"]["entries"][0].update(mean=0,validBlocks=0)
        self.assertIsNone(row()["meanDelta"])
        del f["auxiliaryValues"]
        self.assertEqual(compare_output(left,right)["auxiliaryValues"]["omitted"],[None,"not-recorded"])

    def test_each_fragment_is_a_distinct_native_context(self):
        a,b=[0,0,20,20],[30,0,50,20]
        left=example(MEDIAN,[dict(mean=.5,validBlocks=1,bounds=k) for k in (a,b)])
        right=example(MEDIAN,[dict(mean=.5,validBlocks=1,bounds=k) for k in (b,a)])
        right["files"][0]["hash"]="c"*64
        self.assertEqual(compare_output(left,right)["auxiliaryValues"]["entries"][0]["bounds"],a)
        right["files"][0]["auxiliaryValues"]["entries"][1]["bounds"]=b
        with self.assertRaises(Invalid):values(right)

    def test_reject_private_extras_missing_bindings_and_invalid_shapes(self):
        sample=example(PRNU,[dict(cameraKey="d"*64,score=.25)])
        for updates in (dict(camera="private"),dict(score=float("inf")),dict(cameraKey=12)):
            out=deepcopy(sample)
            out["files"][0]["auxiliaryValues"]["entries"][0].update(updates)
            with self.assertRaises(Invalid):values(out)
        for key,value in (("role","mask"),("ext","png"),("exportIndex",1),("bytes",2**21)):
            out=deepcopy(sample)
            out["files"][0][key]=value
            with self.assertRaises(Invalid):values(out)
        sample["files"][0]["auxiliaryValues"].pop("entries")
        sample["files"][0]["auxiliaryValues"]["omitted"]="incomplete"
        self.assertEqual(values(sample)["omitted"],"incomplete")
