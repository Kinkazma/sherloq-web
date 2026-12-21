"""Synthetic summary fixtures only. Local hashes and sketch entries are stand-ins."""
from math import sqrt
import unittest

from lab.codec import Invalid,encode
from .distance import compare_files
from .proximity import cell_proximity


def summary(tag,levels,rgba=False):
    # 4 by 4 cells. For 65 by 65 the first row and column each span 17.
    w,c=(65,4) if rgba else (64,1)
    sizes=[c*(16+(rgba and i<4))*(16+(rgba and i%4==0)) for i in range(16)]
    sums=[v*n for v,n in zip(levels,sizes)]
    trace=dict(schema="sherloq.byte-trace/1",width=w,height=w,channels=c,gx=4,gy=4,
               sum=sums,energy=[s*v for s,v in zip(sums,levels)],local=list(levels),
               sketch=[sum(sums)%2]+[0]*127)
    return dict(ext="png",role="result",width=w,height=w,colorType=6 if rgba else 0,
                bitDepth=8,hash=tag*64,sampleSha256=tag*64,trace=trace)


class Proximity(unittest.TestCase):
    def test_local_change_and_direction(self):
        a=summary("a",[10]*16)
        b=summary("b",[14]+[10]*15)
        result=compare_files(a,b)
        self.assertEqual(result["distance"]["flaggedCells"],[0])
        p=result["proximity"]
        self.assertEqual((p["cells"],p["matchingCells"],p["samples"]),(16,15,4096))
        self.assertEqual((p["matchingCellFraction"],p["tokenJaccard"]),(15/16,15/17))
        self.assertEqual((p["meanRmse"],p["meanBias"]),(1,.25))
        self.assertEqual(compare_files(b,a)["proximity"]["meanBias"],-.25)
        self.assertEqual(p["constantMeans"],[True,False])
        self.assertIsNone(p["centeredMeanCosine"])

    def test_position_is_part_of_each_token(self):
        a=summary("a",[1,0]+[0]*14)
        b=summary("b",[0,1]+[0]*14)
        p=compare_files(a,b)["proximity"]
        self.assertEqual(p["tokenJaccard"],14/18)
        self.assertEqual((p["meanCosineSimilarity"],p["meanCosineDistance"]),(0,1))
        self.assertAlmostEqual(p["centeredMeanCosine"],-1/15)

    def test_unequal_cells_and_offset(self):
        a=summary("a",[1]+[0]*15,True)
        b=summary("b",[4]+[3]*15,True)
        p=compare_files(a,b)["proximity"]
        self.assertEqual((p["samples"],p["meanBias"],p["meanRmse"]),(65*65*4,3,3))
        self.assertEqual(p["centeredMeanCosine"],1)
        self.assertAlmostEqual(p["meanCosineSimilarity"],4*17/sqrt(16*17**2+9*(65**2-17**2)))
        q=compare_files(a,summary("c",[0]*16,True))["proximity"]
        self.assertAlmostEqual(q["meanRmse"],17/65)
        self.assertAlmostEqual(q["meanBias"],-(17/65)**2)

    def test_constants_zeros_and_identical_samples(self):
        zero=summary("a",[0]*16)
        p=compare_files(zero,dict(zero,hash="d"*64))["proximity"]
        self.assertEqual((p["tokenJaccard"],p["meanRmse"],p["zeroNorm"]),(1,0,[True,True]))
        for key in ("meanCosineSimilarity","meanCosineDistance","centeredMeanCosine"):
            self.assertIsNone(p[key])
        encode(p)
        q=compare_files(summary("b",[2]*16),summary("c",[3]*16))["proximity"]
        self.assertEqual((q["meanCosineSimilarity"],q["meanCosineDistance"],q["meanBias"]),(1,0,1))
        self.assertIsNone(q["centeredMeanCosine"])

    def test_equal_means_do_not_imply_equal_tokens_or_samples(self):
        a,b=(summary(tag,[10]*16) for tag in "ab")
        # A cell with mean 10 and nonzero variance can be permuted internally.
        for f in (a,b):
            f["trace"]["energy"][0]+=256
        result=compare_files(a,b)
        self.assertEqual(result["state"],"different-samples")
        self.assertEqual(result["proximity"]["tokenJaccard"],1)
        for key,delta in (("local",1),("energy",2)):
            b["trace"][key][0]+=delta
            p=compare_files(a,b)["proximity"]
            self.assertEqual((p["meanRmse"],p["matchingCells"]),(0,15))
            b["trace"][key][0]-=delta

    def test_missing_omitted_and_invalid(self):
        a=summary("a",[2]*16)
        b=summary("b",[3]*16)
        for other in (dict(b,trace=None),dict(a,trace=None),dict(b,width=32),dict(b,sampleSha256=None)):
            self.assertNotIn("proximity",compare_files(a,other))
        small=dict(a,width=32,trace=dict(omitted="small-raster"))
        self.assertNotIn("proximity",compare_files(small,small))
        with self.assertRaises(Invalid):
            compare_files(a,dict(b,trace={}))

    def test_signed_float_sums_and_very_small_changes(self):
        p=cell_proximity([.25,-.25],[-.25,.25],[2,2],[0,1],[1,0])
        self.assertEqual((p["meanCosineSimilarity"],p["meanCosineDistance"],p["centeredMeanCosine"]),(-1,2,-1))
        n=2**28
        q=cell_proximity([200*n+1,200*n],[200*n,200*n+1],[n,n],[0,1],[1,0])
        self.assertEqual(q["constantMeans"],[False,False])
        self.assertEqual(q["centeredMeanCosine"],-1)
        self.assertEqual(q["meanRmse"],1/n)
        self.assertGreater(q["meanCosineDistance"],0)
        for left,sizes in (([],[1]),([0],[0]),([float("nan")],[1])):
            with self.assertRaises(Invalid):
                cell_proximity(left,[0],sizes,[0],[0])


if __name__=="__main__":
    unittest.main()
