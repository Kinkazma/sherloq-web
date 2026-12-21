from copy import deepcopy
from unittest.mock import patch
import unittest

from lab.codec import Invalid,sha
from .compare import compare
from .observations import admit
from .regions import localize,presence


def fixture():
    h,p="c"*64,dict(bit=0)
    request=dict(id="q",case="native",sample="one",repetition=1,kind="analysis",operation="noise.planes",
                 catalogOperation="noise.planes",params=p,paramsSha256=sha(p),inputHashes=[h],config="noise.planes")
    f=dict(exportIndex=0,role="result",ext="png",width=100,height=100,colorType=2,
           bitDepth=8,hash="a"*64,sampleSha256="b"*64)
    out=dict(inputSha256=h,pixelSha256="d"*64,domainSha256="e"*64,width=100,height=100,params=p,
             partial=False,state="done",operation="noise.planes",catalogOperation="noise.planes",
             fileCount=1,modelRequired=False,files=[f],score=.5)
    mode=dict(requested="cpu",inputs=[h],actual="cpu",source="checkpoint",attempt="t",seq=3,
              output=dict(requested="cpu",outputs=[out]))
    return dict(stage="s",request=request,modes=[mode],status="RECORDED",flags=[],
                attempts=[dict(attempt="t",deviceId="v")])


def packet(row,station):
    plan=dict(build={"version":"Web"},profile=dict(target="chromium"),inputs="f"*64)
    return dict(sha256=station*64,campaign=station,plan=dict(collection=dict(station=station)),row=row,
                stages=dict(s=dict(manifest=dict(plan=plan))))


class Comparison(unittest.TestCase):
    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_returned_region_preserves_absence_zero_and_injected_counts(self,reads):
        from .regions import SCIENCE_HASH, annotations, inspect
        sample=annotations(SCIENCE_HASH)["lab35-camera-control"]
        row=fixture()
        op="ai.localization.adaifl"
        size=[sample["width"],sample["height"]]
        identity=dict(operation=op,catalogOperation=op)
        row["request"].update(identity,sample=sample["id"],native=size,inputHashes=[sample["sha256"]],config=op)
        row["modes"][0]["inputs"]=[sample["sha256"]]
        out=row["modes"][0]["output"]["outputs"][0]
        out.update(identity,inputSha256=sample["sha256"],width=size[0],height=size[1],
                   modelRequired=True,modelSha256="a"*64)
        doc=packet(row,"a")
        doc["stages"]["s"]["manifest"]["plan"]["inputs"]=SCIENCE_HASH
        def result():
            return inspect(doc)["rows"][0]
        self.assertNotIn("localization",result()["observation"])
        out["localization"]=dict(positive=False,maximum=.02,pixels=0,threshold=.8,minimumPixels=32)
        self.assertEqual(result()["observation"]["localization"],out["localization"])
        out["localization"].update(positive=True,maximum=.95,pixels=33,bbox=[101,55,9,7])
        self.assertEqual(result()["observation"]["localization"]["bbox"],[101,55,9,7])
        out["localization"].update(bbox=[101,55,1,1])
        self.assertIn("unavailable",result())

    def test_localization_counts_are_original_pixels(self):
        from .localization import paired
        one=dict(operation="ai.localization.focal",width=100,height=100,
                 localization=dict(threshold=.8,maximum=.9,minimumPixels=32,positive=True,
                                   pixels=32,bbox=[20,30,8,7]))
        two=dict(one,localization=dict(one["localization"],pixels=31,positive=False))
        self.assertEqual(paired(one,two)["pixelDelta"],-1)
        old={k:v for k,v in two.items() if k!="localization"}
        self.assertEqual(paired(old,two)["available"],[False,True])
        self.assertEqual(paired(one,dict(two,localization=dict(two["localization"],threshold=.7)))["state"],
                         "different-thresholds")
        for change in (dict(bbox=[90,30,12,4]),dict(bbox=[20,30,7,4]),dict(pixels=True),
                       dict(maximum=float("nan")),dict(positive=False),dict(maximum=.7),dict(threshold=1.1)):
            with self.subTest(change=change),self.assertRaises(Invalid):
                paired(dict(one,localization=dict(one["localization"],**change)),two)

    def test_unbound_results_are_never_admitted(self):
        for changes in (dict(state="error"),dict(partial=True),dict(inputSha256="0"*64),dict(fileCount=2),
                        dict(params={"bit":1}),dict(parameterMatch=False),dict(nonFiniteScore=["NaN"]),
                        dict(score=float("inf")),dict(score=True),dict(modelRequired=True),dict(domainSha256=None),
                        dict(error={"status":"missing"}),dict(readErrors=[{}]),dict(operation="other")):
            r=fixture()
            m=r["modes"][0]
            m["output"]["outputs"][0].update(changes)
            with self.subTest(delta=changes),self.assertRaises(Invalid):
                admit(r["request"],m)

    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_stations_and_decoding_drift_are_distinct(self,reads):
        a=packet(fixture(),"a")
        b=packet(fixture(),"b")
        with self.assertRaises(Invalid):
            compare(a,a)
        self.assertEqual(compare(a,b)["exports"],{"identical-samples":1})
        copy=deepcopy(a)
        copy["sha256"]="5"*64
        self.assertEqual(compare(a,copy)["positions"],{"same-attempt":1})
        b["row"]["modes"][0]["output"]["outputs"][0]["pixelSha256"]="8"*64
        r=compare(a,b)
        self.assertEqual(r["exports"],{})
        self.assertEqual(r["rows"][0]["outputs"],[{"state":"decoded-input"}])
        b["row"]["bindingConflicts"]=["drift"]
        self.assertEqual(compare(a,b)["positions"],{"missing-evidence":1})
        b["row"]["request"]["sample"]="other"
        self.assertEqual(compare(a,b)["positions"],{"unpaired":2})

    def test_clone_rectangles_are_unordered_and_missing_is_distinct_from_zero(self):
        a,b=[0,5,10,15],[50,60,60,70]
        truth=dict(source=a,target=b,width=100,height=100,action="translate")
        boxes=dict(schema="sherloq.clone-boxes/1",pairs=[[b,a]],invalid=0,omitted=0)
        self.assertEqual(localize(truth,dict(entries=1,boxes=boxes))["bestMinBoxIoU"],1)
        self.assertEqual(localize(truth,dict(entries=0,boxes=dict(boxes,pairs=[])))["state"],"observed")
        self.assertEqual(localize(truth,None)["state"],"missing-or-reused")
        self.assertEqual(localize(truth,dict(entries=2,boxes=dict(boxes,omitted=1)))["state"],"partial")
        with self.assertRaises(Invalid):
            localize(truth,dict(entries=2,boxes=boxes))

    def test_group_presence_counts_unknown_positions_separately(self):
        examples=dict(a=dict(action="control"),b=dict(action="translate",source=[1,1,3,3]))
        def image(name,n):
            return dict(stage="s",case="clone-4-default-native",mode="cpu",sample=name,repetition=1,
                        observation=dict(clones=dict(state="observed" if n is not None else "partial",entries=n)))
        counts=presence([image("a",0),image("b",None)],examples)["rows"][0]
        self.assertEqual((counts["TN"],counts["unknown"],counts["FN"]),(1,1,0))
        self.assertIsNone(counts["recall"])
        self.assertIsNone(counts["precision"])


if __name__=="__main__":
    unittest.main()
