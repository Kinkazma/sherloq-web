from copy import deepcopy
from unittest import TestCase
from unittest.mock import patch

from lab.codec import Invalid
from .compare import compare_output
from .observations import admit
from .test_compare import fixture
from .test_clone_localization import pair
from .regions import inspect, SCIENCE_HASH
from . import d2prl as d2


def record():
    row=fixture()
    req,mode=row["request"],row["modes"][0]
    out=mode["output"]["outputs"][0]
    for v in (req,out):
        v.update(operation=d2.OP,catalogOperation=d2.OP)
    req.update(config=d2.OP)
    tag=dict(schema=d2.SCHEMA,convention=d2.STRICT,marker="sherloq.d2prl-strict-projection/1",
             sourceSha256=out["inputSha256"],candidateFingerprint="4"*64,origin=[2,3],originalGrid=[100,100],
             width=3,height=2,sha256="2"*64,ones=0,nonBinary=0)
    field=dict(name="map",width=3,height=2,dtype="<f4",sha256="3"*64,nonFinite=0,omitted="small-plane")
    planes=dict(schema="sherloq.numeric-planes/1",fields=[field],eligible=5,unselected=5)
    file=dict(exportIndex=0,ext="npz",role="result",hash="1"*64,bytes=2048,planes=planes,d2prlCandidates=tag)
    out.update(modelRequired=True,modelSha256="a"*64,files=[file])
    return req,mode,out,file,tag


def compared(left,right):
    return compare_output(left,right)["files"][0][d2.KEY]


class D2prl(TestCase):
    def test_receipt_and_bulk_reader_use_same_marker(self):
        req,_,out,_,t=record()
        ctx=dict(sample="case")
        sample=dict(action="test",control="test",sha256=out["inputSha256"],width=100,height=100)
        with patch("science.regions.annotations",return_value={"case":sample}),\
             patch("science.regions.selected",return_value={1:(ctx,req,[out],dict(inputs=SCIENCE_HASH))}):
            report=inspect(dict(sha256="2"*64))
        self.assertEqual(report["rows"][0]["observation"][d2.KEY],[dict(t,exportIndex=0)])
        other=deepcopy(out)
        f=other["files"][0]
        f.update(hash="9"*64)
        f[d2.KEY].update(sha256="b"*64,ones=1)
        _,stats=pair(d2.OP,out,other)
        self.assertEqual(stats[d2.KEY],{"paired":1})
        self.assertEqual(stats["observations"],{"d2prl-candidates-changed":1})
        del f[d2.KEY]
        _,stats=pair(d2.OP,out,other)
        self.assertEqual(stats[d2.KEY],{"unknown":1})
        self.assertEqual(stats["metricGaps"],{"d2prl-candidates-unknown":1,"plane-small-plane":1})

    def test_only_same_membership_domain_is_comparable(self):
        req,mode,a,_,_=record()
        admit(req,mode)
        _,_,b,file,t=record()
        self.assertEqual(compared(a,b),dict(state="paired",conventions=[d2.STRICT]*2,samePlane=True,ones=[0,0]))
        file["hash"]="5"*64
        t.update(sha256="6"*64,ones=4)
        self.assertEqual(compared(a,b)["samePlane"],False)
        self.assertEqual(compared(a,b)["ones"],[0,4])
        for k,v in (("origin",[1,0]),("originalGrid",[99,99]),
                    ("candidateFingerprint","7"*64),("sourceSha256","8"*64)):
            other=deepcopy(b)
            other["files"][0][d2.KEY][k]=v
            self.assertEqual(compared(a,other)["state"],"different-domain")
            self.assertNotIn("samePlane",compared(a,other))
        t.update(nonBinary=1)
        self.assertEqual(compared(a,b)["state"],"non-binary")

    def test_placeholder_and_unknown_never_justify_an_admission_claim(self):
        _,_,a,_,_=record()
        req,mode,b,file,t=record()
        file["hash"]="5"*64
        for key in d2.DOMAIN:
            del t[key]
        t.update(convention=d2.LEGACY,marker="output-only-native-d2prl")
        admit(req,mode)
        self.assertEqual(compared(a,b)["state"],"different-conventions")
        self.assertEqual(compared(b,b)["state"],"placeholder")
        self.assertNotIn("ones",compared(a,b))
        self.assertNotIn("samePlane",compared(b,b))
        self.assertEqual(compare_output(a,b)["files"][0]["fields"][0]["state"],"identical-plane")
        t.pop("marker")
        t.update(convention="unknown",reason="markers")
        admit(req,mode)
        self.assertEqual(compared(a,b)["state"],"unknown")
        file[d2.KEY]=dict(schema=d2.SCHEMA,convention="unknown",reason="archive")
        admit(req,mode)
        del file[d2.KEY]
        admit(req,mode)
        self.assertEqual(compared(a,b)["reasons"],[None,"not-recorded"])

    def test_reject_invalid_bindings_and_inconsistencies(self):
        for delta in [dict(ones=True),dict(ones=7),dict(width=4),dict(origin=[98,99]),
                      dict(marker="other"),dict(raw="private"),dict(candidateFingerprint="bad")]:
            req,mode,_,_,tag=record()
            tag.update(delta)
            with self.subTest(delta=delta),self.assertRaises(Invalid):
                admit(req,mode)
        req,mode,b,file,tag=record()
        a=deepcopy(b)
        tag.update(ones=2)
        self.assertEqual(compare_output(a,b)["files"][0]["state"],"inconsistent")
        file["hash"]="7"*64
        self.assertEqual(compare_output(a,b)["files"][0]["state"],"inconsistent")
        for r in (req,b):
            r.update(operation="ai.clones.segmentation",catalogOperation="ai.clones.segmentation")
        with self.assertRaises(Invalid):
            admit(req,mode)
