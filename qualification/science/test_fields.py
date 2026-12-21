"""Numerical cross-check of the JavaScript plane collector and Python reader.

Run python3 -B -m science.test_fields from qualification/ for the compact
JSON summary. Ratios compare the estimated RMSE to the direct distance on
the transmitted scalar values after conversion to each native type.
"""
from base64 import b64decode, b64encode
from hashlib import sha256
import json
from math import dist, sqrt
from pathlib import Path
from random import Random
from statistics import median
from struct import pack, pack_into, unpack
import subprocess
import unittest

from lab.codec import Invalid, decode as read_json, encode
from .compare import compare_output
from .distance import compare_files
from .fields import decode, NAMES, SCHEMA
from .observations import admit
from .test_compare import fixture


# One process for the full suite. stdin is a short JSON header then little-endian
# samples, never a file. Only compact measurements come back from JavaScript.
NODE="""
import {readFileSync} from 'node:fs';
import {createFieldTrace} from './field-trace.mjs';
import {planePriority} from './npz-traces.mjs';
const input=readFileSync(0), cut=input.indexOf(10);
const specs=JSON.parse(input.subarray(0,cut).toString('utf8')),traces={};
let start=cut+1;
for(const [id,shape] of specs){
  const trace=await createFieldTrace(shape),end=start+shape.bytes;
  for(let i=start;i<end;i+=53)trace.add(input.subarray(i,Math.min(end,i+53)));
  traces[id]=trace.finish();
  start=end;
}
if(start!==input.length)throw Error('Incorrect framing');
const wireBytes=Object.fromEntries(Object.entries(traces).map(([id,t])=>
  [id,Buffer.byteLength(JSON.stringify(t))]));
process.stdout.write(JSON.stringify({traces,planePriority,wireBytes}));
"""
KINDS={"<f4":"f","<f8":"d","|u1":"B"}


def collect():
    specs,hashes,exact=[], {}, {}
    data=bytearray()

    def add(key,kind,values,w=64,h=64):
        fmt=f"<{w*h}{KINDS[kind]}"
        chunk=pack(fmt,*values)
        specs.append([key,dict(name="map",width=w,height=h,dtype=kind,bytes=len(chunk))])
        hashes[key]=sha256(chunk).hexdigest()
        data.extend(chunk)
        return unpack(fmt,chunk)

    for kind in KINDS:
        level=128 if kind=="|u1" else 0
        scale=1 if kind=="|u1" else 1/4096
        base=add(kind,kind,[level]*4096)
        for i in range(16):
            seed=27301+len(exact)
            rng=Random(seed)
            values=(level+rng.randrange(-32,33)*scale for _ in base)
            candidate=add(str(seed),kind,values)
            exact[str(seed)]=(kind,dist(base,candidate)/sqrt(len(base)))
        if kind!="|u1":
            add("tiny"+kind,kind,[1e-8 if i==1234 else 0 for i in range(4096)])
            add("offset"+kind,kind,[.25]*4096)
            add("delta"+kind,kind,[.25+(1e-8 if i==1234 else 0) for i in range(4096)])
    add("shift","<f8",[1e-8 if i==1235 else 0 for i in range(4096)])
    add("across","<f8",[1e-8 if i==1250 else 0 for i in range(4096)])
    add("bad","<f4",[float("nan"),float("inf"),-float("inf")]+[0]*4093)
    add("small","<f8",[0]*4095,63,65)
    add("overflow","<f8",[1e200]+[0]*4095)
    add("underflow","<f8",[1e-200]*4096)
    add("uneven","|u1",[127]*(129*131),129,131)
    result=subprocess.run(["node","--input-type=module","-e",NODE],cwd=Path(__file__).parent,
                          input=encode(specs)+b"\n"+data,stdout=subprocess.PIPE,check=True)
    return json.loads(result.stdout),hashes,exact


def archive(*fields,tag="a"):
    # Synthetic envelope. Archive hashing is checked separately by the JS suite.
    return dict(ext="npz",role="result",hash=tag*64,bytes=2**20,exportIndex=0,
                planes=dict(schema=SCHEMA,fields=list(fields),eligible=len(fields),unselected=0))


def compare(a,b):
    pair,=compare_files(archive(a),archive(b,tag="b"))["fields"]
    return pair


def corrupted(field,index,value):
    raw=bytearray(b64decode(field["signature"]))
    pack_into("<d",raw,index*8,value)
    return dict(field,signature=b64encode(raw).decode())


class Fields(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        result,cls.hashes,cls.exact=collect()
        cls.t=result["traces"]
        cls.names=result["planePriority"]
        cls.wire=result["wireBytes"]

    def test_wire_identity_layout_and_bounds(self):
        self.assertEqual(NAMES,set(self.names))
        self.assertEqual(self.hashes,{k:t["sha256"] for k,t in self.t.items()})
        for kind in KINDS:
            a=self.t[kind]
            row=compare(a,read_json(encode(a)))
            self.assertEqual((row["state"],row["rmse"]),("identical-plane",0))
            self.assertEqual(row["proximity"]["tokenJaccard"],1)
            self.assertNotIn("estimatedRmse",row)

    def test_source_labels_do_not_have_metric_distances(self):
        for kind in ("|u1","<u4"):
            field=dict(name="source_labels",dtype=kind,width=64,height=64,
                       sha256="d"*64,nonFinite=0,omitted="categorical")
            self.assertIsNone(decode(field))
            for other in (dict(field,signature=""),dict(field,dtype="<f4"),
                          dict(field,nonFinite=1),dict(field,omitted="small-plane")):
                with self.assertRaises(Invalid):
                    decode(other)
            row=compare(field,dict(field,sha256="e"*64))
            self.assertEqual(row["state"],"different-plane")
            self.assertFalse({"rmse","estimatedRmse","proximity"} & set(row))

    def test_clone_tables_are_not_scored_as_maps(self):
        for name,w,kind in (("points",7,"<f4"),("pairs",4,"<f8"),("root_result_points",7,"<f8")):
            row=dict(name=name,dtype=kind,width=w,height=1200,nonFinite=0,sha256="b"*64,omitted="table")
            self.assertIsNone(decode(row))
            self.assertEqual(compare(row,row)["state"],"identical-plane")
            self.assertNotIn("rmse",compare(row,row))
            with self.assertRaises(Invalid):
                decode(dict(row,width=w-1))

    def test_irregular_grid(self):
        v=decode(self.t["uneven"])
        self.assertEqual((v["grid"],sum(v["sizes"])),([8,8],129*131))
        self.assertEqual((v["sizes"][0],v["sizes"][-1]),(17*17,16*16))
        # Assign samples independently of the reader's ceil-based cell spans.
        counts=[0]*64
        words=[2166136261]*64
        for y in range(131):
            for x in range(129):
                cell=8*(8*y//131)+8*x//129
                counts[cell]+=1
                words[cell]=((words[cell]^127)*16777619)&0xffffffff
        self.assertEqual(v["sizes"],counts)
        self.assertEqual(v["tokens"],[(word,127*n,127**2*n) for word,n in zip(words,counts)])
        self.assertEqual(len(b64decode(self.t["uneven"]["signature"])),4352)

    def test_sub_byte_change_position_and_bias(self):
        for kind in ("<f4","<f8"):
            b=self.t["tiny"+kind]
            value=unpack("<f",pack("<f",1e-8))[0] if kind=="<f4" else 1e-8
            self.assertEqual(round(value*255),0)
            row=compare(self.t[kind],b)
            self.assertEqual(row["state"],"different-plane")
            self.assertEqual(row["flaggedCells"],[5])
            # Version 1 hashes position 1234 into these signed bins, in order.
            nonzero=[[(i,x) for i,x in enumerate(p) if x] for p in decode(b)["projections"]]
            self.assertEqual(nonzero,[[(10,value)],[(46,value)],[(30,-value)]])
            self.assertEqual(row["projectionRmses"],[value/64]*3)
            self.assertEqual(row["proximity"]["tokenJaccard"],15/17)
            self.assertEqual(row["proximity"]["meanBias"],value/4096)
        moved=compare(self.t["tiny<f8"],self.t["shift"])
        self.assertEqual(moved["flaggedCells"],[5])
        self.assertEqual(moved["proximity"]["meanRmse"],0)
        self.assertAlmostEqual(moved["estimatedRmse"],sqrt(2)*1e-8/64,delta=1e-24)
        across=compare(self.t["tiny<f8"],self.t["across"])
        self.assertEqual(across["flaggedCells"],[5,6])
        self.assertGreater(across["proximity"]["meanRmse"],0)
        p=compare(self.t["<f4"],self.t["offset<f4"])["proximity"]
        self.assertEqual((p["meanBias"],p["meanRmse"]),(.25,.25))
        self.assertIsNone(p["centeredMeanCosine"])
        # A perturbation below half a ULP can disappear before collection.
        self.assertEqual(round(.25*255),round((.25+1e-8)*255))
        self.assertEqual(compare(self.t["offset<f4"],self.t["delta<f4"])["rmse"],0)
        row=compare(self.t["offset<f8"],self.t["delta<f8"])
        self.assertEqual(row["flaggedCells"],[5])
        self.assertAlmostEqual(row["estimatedRmse"]*64,1e-8,delta=1e-15)

    def test_noise_estimates(self):
        ratios,sizes=[],[]
        for seed,(kind,truth) in self.exact.items():
            row=compare(self.t[kind],self.t[seed])
            self.assertEqual(median(row["projectionRmses"]),row["estimatedRmse"])
            ratios.append(row["estimatedRmse"]/truth)
            sizes.append(self.wire[seed])
        self.assertEqual(len(ratios),48)
        self.assertLess(max(sizes),6144)
        # Regression guard on these 48 fixed samples only, no accuracy guarantee.
        self.assertLess(max(abs(r-1) for r in ratios),.25)
        self.assertLess(median(abs(r-1) for r in ratios),.08)
        if __name__=="__main__":
            print(encode(dict(pairs=len(ratios),seeds=[27301,27348],samples=4096,
                              estimatedOverExact=[min(ratios),median(ratios),max(ratios)],
                              medianAbsoluteRelativeError=median(abs(r-1) for r in ratios),
                              fieldJsonBytes=[min(sizes),median(sizes),max(sizes)])).decode())

    def test_explicit_omissions(self):
        for key,reason in (("bad","non-finite"),("small","small-plane"),
                           ("overflow","overflow"),("underflow","underflow")):
            a=self.t[key]
            self.assertEqual(a["omitted"],reason)
            self.assertIsNone(decode(a))
            row=compare(a,a)
            self.assertEqual(row["omitted"],[reason,reason])
            self.assertFalse({"rmse","estimatedRmse","proximity"}&row.keys())
        self.assertEqual(compare(self.t["bad"],self.t["<f4"])["nonFinite"],[3,0])
        a=archive(self.t["<f4"])
        b=dict(a,planes=dict(schema=SCHEMA,omitted="mode-limit"))
        del a["planes"]
        self.assertEqual(compare_files(a,b)["planesOmitted"],["not-recorded","mode-limit"])

    def test_malformed_and_truncated_measurements(self):
        a=self.t["|u1"]
        signature=a["signature"]
        with self.assertRaises(json.JSONDecodeError):
            read_json(encode(a)[:-1])
        # Flip a spare bit in the last sextet. Same bytes, noncanonical encoding.
        alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
        alternate=signature[:-2]+alphabet[alphabet.index(signature[-2])+1]+"="
        self.assertEqual(b64decode(alternate),b64decode(signature))
        invalid=[dict(a,signature=signature[:-1]),dict(a,signature="!"+signature[1:]),
                 dict(a,signature=alternate),
                 dict(a,width=True),dict(a,dtype=">f8"),dict(a,name="private"),
                 dict(a,min=127.5),dict(a,max=128.5),dict(self.t["underflow"],dtype="<f4"),
                 dict(a,sha256="0"*63),dict(a,nonFinite=1),dict(a,extra=[]),
                 dict(self.t["bad"],omitted="small-plane"),corrupted(a,0,float("nan")),
                 corrupted(a,16,-1),corrupted(a,32,1e15),corrupted(a,0,1.5)]
        for i,field in enumerate(invalid):
            with self.subTest(case=i),self.assertRaises(Invalid):
                decode(field)
        f=archive(a)
        for bad in (archive(a,a),dict(f,bytes=4096),dict(f,planes=dict(f["planes"],eligible=0)),
                    archive(self.t["<f4"]),archive(dict(a,sha256="b"*64))):
            with self.assertRaises(Invalid):
                compare_files(f,bad)

    def test_byte_parity_and_projection_mass(self):
        a=self.t["27348"]
        v=decode(a)
        self.assertEqual(a["dtype"],"|u1")
        p=v["projections"][0]
        over=sum(v["sums"])-sum(map(abs,p[1:]))+2
        for case,field in (("energy",corrupted(a,16,v["tokens"][0][2]+1)),
                           ("signed-sum",corrupted(a,32,p[0]+1)),
                           ("mass",corrupted(a,32,over))):
            with self.subTest(case=case),self.assertRaises(Invalid):
                decode(field)

    def test_contract_precedes_numeric_comparison(self):
        a=self.t["|u1"]
        self.assertEqual(compare(a,self.t["<f4"])["state"],"different-layout")
        self.assertEqual(compare(a,self.t["uneven"])["state"],"different-layout")
        two=compare_files(archive(a),archive(dict(a,name="conf"),tag="b"))
        self.assertEqual([x["state"] for x in two["fields"]],["unpaired-plane"]*2)
        record=fixture()
        mode=record["modes"][0]
        out=mode["output"]["outputs"][0]
        out["files"]=[archive(a)]
        self.assertEqual(admit(record["request"],mode),[out])
        self.assertEqual(compare_output(out,out)["files"][0]["state"],"numeric-planes")
        broken=dict(out,files=[archive(dict(a,signature=""))])
        self.assertEqual(compare_output(out,broken)["files"][0]["state"],"inconsistent")
        for field,reason in (("domainSha256","domain"),("pixelSha256","decoded-input"),("modelSha256","model")):
            other={**out,field:"0"*64}
            self.assertEqual(compare_output(out,other),dict(state=reason))
        del out["domainSha256"]
        with self.assertRaisesRegex(Invalid,"unbound-domain"):
            admit(record["request"],mode)


if __name__=="__main__":
    unittest.main()
