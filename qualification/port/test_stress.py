import unittest

from lab.codec import Invalid, sha
from .calibration import scenario
from .stress import evidence


def mode():
    stats=dict(status="exact-pixels",width=6000,height=5000,count=90000000,
               alphaChanged=0,changedPixels=0,maxAbs=0,bounds=None)
    oracle=dict(status="PASSED",scope="inspection.adjust/rgb8-export-exact",
                checks=[dict(id="rgb8-and-alpha",ok=True,stats=stats)])
    img=dict(width=6000,height=5000,inputSha256=sha("chart"),
             files=[dict(ext="png",hash=sha("png"),bytes=1)],science=oracle)
    return dict(requested="auto",actual="cpu",functional="passed",outputs=[img])


class Calibration(unittest.TestCase):
    def test_scope_and_identity(self):
        plan=scenario(30,"after-commit")
        self.assertNotEqual(plan.fingerprint,scenario(30,"none").fingerprint)
        self.assertNotEqual(plan.fingerprint,scenario(10,"after-commit").fingerprint)
        self.assertRaises(Invalid,scenario,True,"none")
        self.assertRaises(Invalid,scenario,31,"none")
        self.assertRaises(Invalid,scenario,10,"silent")
        self.assertEqual(len(plan.jobs),1)
        self.assertIsNone(plan.header["inputs"])

    def test_exact_rgb_count_and_extent(self):
        x=mode()
        self.assertEqual(evidence(x,30)["pixels"],30000000)
        self.assertRaises(Invalid,evidence,x,10)
        for key,value in (("count",30000000),("maxAbs",1),("bounds",[1,0,2,1]),
                          ("changedPixels",1),("alphaChanged",1)):
            x=mode()
            x["outputs"][0]["science"]["checks"][0]["stats"][key]=value
            self.assertRaises(Invalid,evidence,x,30)

    def test_source_domain_and_duplicate_export(self):
        x=mode()
        x["outputs"][0]["files"]*=2
        self.assertRaises(ValueError,evidence,x,30)
        x=mode()
        x["outputs"][0]["science"]["scope"]="other"
        self.assertRaises(Invalid,evidence,x,30)
