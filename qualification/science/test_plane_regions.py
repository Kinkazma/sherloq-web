"""Small scalar fixtures crossing the same JS to Python boundary as a device."""
from copy import deepcopy
import json
from pathlib import Path
import subprocess
import unittest

from lab.codec import Invalid
from port.panels import annotations
from .compare import compare_output
from .plane_regions import KEY, SCHEMA, OP, VARIANT, read, _binding
from .plane_metrics import measure, paired


# Unit probability over the copy, 0.5 over its source. Deliberately
# independent binary mask covering the source and ONE exterior pixel.
PROGRAM = """
import {createFieldTrace} from './field-trace.mjs';
import {regionReader} from './plane-regions.mjs';
const request={source:[90,64,178,152],target:[378,248,466,336],width:600,height:400,validate(){}};
const shapes=['map','mask','analyzed'].map(name=>({width:600,height:400,name,dtype:name==='map'?'<f4':'|u1'}));
const region=regionReader(request,new Map(shapes.map(s=>[s.name,s])),shapes,true);
const fields=[];
for(const shape of shapes){
  const trace=await createFieldTrace(shape,region.visitors[shape.name]);
  const row=shape.name==='map'?new Float32Array(600):new Uint8Array(600);
  for(let y=0;y<400;y++){
    row.fill(shape.name==='analyzed'?1:0);
    if(shape.name==='map'&&248<=y&&y<336)row.fill(1,378,466);
    if(shape.name==='mask'&&y===0)row[0]=1;
    if(shape.name!=='analyzed'&&64<=y&&y<152)row.fill(shape.name==='map'?.5:1,90,178);
    trace.add(new Uint8Array(row.buffer));
  }
  fields.push(trace.finish());
}
console.log(JSON.stringify({ext:'npz',role:'result',hash:'a'.repeat(64),bytes:1550000,
 planes:{schema:'sherloq.numeric-planes/1',fields,eligible:3,unselected:0},planeRegions:region.finish({})}));
"""


class PlaneRegions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        file=json.loads(subprocess.check_output(["node","--input-type=module","-e",PROGRAM],
                                                cwd=Path(__file__).parent))
        cls.base=dict(operation=OP,catalogOperation=OP,params={"variant":VARIANT},
                      inputSha256=annotations()["lab35-coffee-quarter"]["sha256"],
                      modelRequired=True,modelSha256="b"*64,width=600,height=400,
                      pixelSha256="c"*64,domainSha256="d"*64,fileCount=1,files=[file])

    def test_mask_and_float_are_independent(self):
        r=measure(self.base)
        self.assertEqual(r["truth"],"source-union-target")
        self.assertEqual(r["map"]["TP"],15488)
        self.assertEqual(r["map"]["iou"],1)
        self.assertEqual(r["mask"]["positive"],dict(outside=1,sourceOnly=7744,targetOnly=0,both=0))
        self.assertEqual([r["mask"][k] for k in ("TP","FP","TN","FN")],[7744,1,224511,7744])
        self.assertEqual(r["mask"]["recall"],.5)
        self.assertAlmostEqual(r["mask"]["precision"],7744/7745)
        self.assertEqual(measure(self.base,129)["map"]["TP"],7744)
        self.assertEqual(measure(self.base,256)["map"]["TP"],7744)
        self.assertEqual(measure(self.base,0)["map"]["FP"],224512)
        with self.assertRaises(Invalid):
            measure(self.base,257)

    def test_all_bound_annotations_and_controls_keep_their_own_geometry(self):
        copies=controls=0
        index=annotations()
        for sample in index.values():
            obs=dict(self.base,inputSha256=sample["sha256"],width=sample["width"],height=sample["height"])
            if "source" in sample:
                self.assertEqual(_binding(obs),(sample,sample))
                copies+=1
            elif sample["action"]=="control" and sample["id"].removesuffix("-control")+"-translate" in index:
                photo,pair=_binding(obs)
                self.assertEqual((photo,pair["control"],pair["action"]),(sample,sample["id"],"translate"))
                controls+=1
            else:
                with self.assertRaises(Invalid):
                    _binding(obs)
        self.assertEqual((copies,controls),(20,8))

    def test_control_has_no_positive_rectangle(self):
        r=measure(dict(self.base,inputSha256=annotations()["lab35-coffee-control"]["sha256"]))
        self.assertIsNone(r["mask"]["recall"])
        self.assertEqual(r["mask"]["FP"],7745)
        self.assertEqual(r["map"]["FP"],15488)

    def test_absence_omission_and_two_equal_summaries(self):
        a=deepcopy(self.base)
        a["files"][0].pop(KEY)
        self.assertIsNone(measure(a))
        self.assertIsNone(paired(a,a))
        self.assertEqual(paired(a,self.base)["observations"],["not-recorded","observed"])
        a["files"][0][KEY]=dict(schema=SCHEMA,omitted="partial")
        self.assertEqual(measure(a)["state"],"omitted")
        self.assertEqual(paired(a,self.base)["reasons"],["partial",None])
        pair=compare_output(self.base,self.base)[KEY]
        self.assertEqual(pair["mapTotalVariation"],dict(outside=0,sourceOnly=0,targetOnly=0,both=None))
        self.assertTrue(all(pair["identical"].values()))

    def test_disagreeing_histograms_require_different_map(self):
        b=deepcopy(self.base)
        file=b["files"][0]
        bins=file[KEY]["counts"]
        bins[1][2],bins[1][3]=bins[1][3],bins[1][2]
        bins[2][2],bins[2][3]=bins[2][3],bins[2][2]
        with self.assertRaises(Invalid):
            paired(self.base,b)
        file["planes"]["fields"][0]["sha256"]="f"*64
        with self.assertRaises(Invalid):
            paired(self.base,b)
        file["hash"]="0"*64
        self.assertEqual(paired(self.base,b)["mapTotalVariation"]["targetOnly"],1)

    def test_malformed_or_unbound_trace_never_counts_as_a_miss(self):
        for key,value in (("params",{}),("width",601),("operation","x"),("modelSha256",None),
                          ("inputSha256","f"*64),("files",self.base["files"]*2)):
            with self.subTest(key=key),self.assertRaises(Invalid):
                read(dict(self.base,**{key:value}))
        for key,value in (("schema","x"),("field","mask"),("target",[0,0,9,9]),("width",600.0),
                          ("analyzedOnes",239999),("counts",[]),("maskOnes",[0,7744,0,0]),
                          ("counts",[[0,224512,7744,7744,0]]),("maskOnes",[True,7744,0,0]),
                          ("counts",[[0,224512,0,0,0],[0,0,7744,7744,0]])):
            b=deepcopy(self.base)
            b["files"][0][KEY][key]=value
            with self.subTest(key=key),self.assertRaises(Invalid):
                read(b)
        for key,value in (("ext","json"),("role","mask"),("bytes",99),("planes",{})):
            b=deepcopy(self.base)
            b["files"][0][key]=value
            with self.subTest(key=key),self.assertRaises(Invalid):
                read(b)
