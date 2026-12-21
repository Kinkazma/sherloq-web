import copy
from itertools import product
import json
from math import sqrt
import subprocess
import unittest

from lab.codec import Invalid,ROOT
from .distance import bounds,compare_files


class Bounds(unittest.TestCase):
    def test_exact_energy_inside_integer_bounds(self):
        observations=list(product([0,1,7,128,255],repeat=3))
        for x,y in product(observations,repeat=2):
            lo,hi=bounds(3,sum(x),sum(v*v for v in x),sum(y),sum(v*v for v in y))
            exact=sum((a-b)**2 for a,b in zip(x,y))
            self.assertLessEqual(lo,exact)
            self.assertLessEqual(exact,hi)

    def test_sketch_never_hides_exact_change_and_interval_covers_every_fixture(self):
        count=0
        with subprocess.Popen(["node",str(ROOT/"science/tests/accuracy.mjs"),"--cases"],stdout=subprocess.PIPE) as runner:
            for line in runner.stdout:
                case=json.loads(line)
                result=compare_files(case["left"],case["right"])
                self.assertEqual(result["state"],"different-samples")
                measured=result["distance"]
                exact=sqrt(case["exact"]/measured["samples"])
                self.assertLessEqual(measured["rmseInterval"][0],exact)
                self.assertGreaterEqual(measured["rmseInterval"][1],exact)
                self.assertLessEqual(measured["minimumChangedPixels"],case["pixels"])
                self.assertEqual(measured["projectedEnergy"],case["estimate"])
                if case["kind"]=="collision":
                    self.assertEqual(measured["estimatedRmse"],0)
                    self.assertGreater(measured["rmseInterval"][0],0)
                    self.assertEqual(measured["flaggedCells"],[0])
                if case["kind"]=="alpha":
                    self.assertEqual(measured["estimatedRmse"],exact)
                    self.assertEqual(measured["minimumChangedPixels"],1)
                if case["kind"]=="level":
                    self.assertEqual(measured["rmseInterval"],[255,255])
                count+=1
            self.assertEqual(runner.wait(),0)
        self.assertEqual(count,99)

    def test_reencoded_legacy_missing_and_contradictory_evidence(self):
        a=dict(width=64,height=64,colorType=0,bitDepth=8,ext="png",role="result",hash="a"*64,sampleSha256="b"*64)
        self.assertEqual(compare_files(a,dict(a,hash="c"*64))["state"],"identical-samples")
        self.assertEqual(compare_files(a,dict(a,colorType=2))["state"],"different-layout")
        self.assertIsNone(compare_files(a,dict(a,hash="c"*64,sampleSha256="d"*64))["distance"])
        self.assertEqual(compare_files(a,dict(a,sampleSha256=None))["state"],"missing-samples")
        with self.assertRaises(Invalid):
            compare_files(a,dict(a,sampleSha256="c"*64))
        t=dict(schema="sherloq.byte-trace/1",width=64,height=64,channels=1,gx=4,gy=4,
               sum=[0]*16,energy=[0]*16,local=[0]*16,sketch=[0]*128)
        for key,bad in (("sketch",[0]*129),("sum",[-1]*16),("energy",[True]*16),("gx",1),
                        ("energy",[1]*16),("local",[2**32]*16),("sketch",[1]*128),("local",[1]*16)):
            with self.subTest(key=key),self.assertRaises(Invalid):
                compare_files(dict(a,trace=t),dict(a,trace={**copy.deepcopy(t),key:bad}))


if __name__=="__main__":
    unittest.main()
