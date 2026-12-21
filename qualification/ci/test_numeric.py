from copy import deepcopy
import unittest

from ci import numeric
from lab.codec import Invalid, encode, sha


def sample(i="x",c="x",r="x"):
    return dict(imported=sha(i),probes=dict(client=sha(c)),raw=sha(r),photo=1,
                importAgreesWithRaw=i==r,clientAgreesWithRaw=c==r,importAgreesWithClient=i==c,
                target="chromium",mode="cpu",withinGroupVariants=1,unexpected="private/path")


def check():
    return dict(measured=True,operation="inspection.histogram",agreesWithRaw=True,
                matches=["client","default","none"],scientific="PASSED",exportSha256=sha("export"),
                reason="private/path")


class Numeric(unittest.TestCase):
    def test_exact_three_way_partition(self):
        for abc, label in (("xxx","I=C=R"),("yxx","C=R"),("xyx","I=R"),("xxy","I=C"),("xyz","distinct")):
            self.assertEqual(numeric.relation(sample(*abc)),label)
        for k in ("importAgreesWithRaw","clientAgreesWithRaw","importAgreesWithClient"):
            for v in (1,False):
                with self.assertRaises(Invalid):
                    numeric.relation(dict(sample(),**{k:v}))

    def test_no_free_text_or_hidden_failure(self):
        case, test=sample(), check()
        x=numeric.row(case,test,"PASSED")
        self.assertNotIn(b"private",encode(x))
        self.assertEqual(x["pixels"],"I=C=R")
        self.assertRaises(Invalid,numeric.row,sample("y"),test,"PASSED")
        self.assertRaises(Invalid,numeric.row,case,dict(test,scientific="INCONCLUSIVE"),"PASSED")
        # A coincident histogram is possible with two unequal rasters.
        val=numeric.row(sample(*"xyz"),test,"FAILED_NUMERICAL")
        self.assertTrue(val["clientOutput"] and val["rawOutput"])
        self.assertEqual(val["status"],"FAILED_NUMERICAL")

    def test_incomplete_or_impossible_controls(self):
        for changes in (dict(measured=False),dict(agreesWithRaw=False),dict(operation="path"),
                        dict(matches=["client","client"]),dict(matches=[]),dict(exportSha256="broken")):
            self.assertRaises(Invalid,numeric.row,sample(),dict(check(),**changes),"FAILED_NUMERICAL")
        for changes in (dict(mode="auto"),dict(photo=True),dict(withinGroupVariants=2),dict(raw="path")):
            self.assertRaises(Invalid,numeric.row,dict(sample(),**changes),check(),"PASSED")

    def test_inconsistent_pixels_and_missing_rows(self):
        values=[numeric.row(dict(sample(),photo=i),dict(check(),operation=op),"PASSED")
                for i in range(1,5) for op in numeric.panel.METHODS]
        self.assertEqual(numeric.counts(values)["unstablePhotos"],[])
        values[-1]["rasters"]=sha("different")
        self.assertEqual(numeric.counts(values)["unstablePhotos"],[4])
        self.assertRaises(Invalid,numeric.counts,values[1:])
        self.assertRaises(Invalid,numeric.counts,values[1:]+values[-1:])

    def test_check_full_document(self):
        d={"cases":[numeric.row(sample(),check(),"PASSED")]}
        mod=deepcopy(d)
        numeric.confirm(mod,d)
        mod["cases"][0].update(detail="forged")
        self.assertRaises(Invalid,numeric.confirm,mod,d)
