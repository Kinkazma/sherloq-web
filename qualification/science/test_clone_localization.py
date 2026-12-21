"""Compact offline comparisons. No browser, images or product runs."""
import unittest
from unittest.mock import patch

from .compare import compare
from .series import summarize
from .test_compare import fixture, packet


SPARSE="tampering.copyMove.sparse"
DENSE="tampering.copyMove.dense"
SIFT=dict(state="observed",extraction="wasm",executions=1,workers=1,
          cpuPairs=20,gpuPairs=10,gpuCalls=1,readbackBytes=40)
BOX=dict(maximum=.9,threshold=.8,minimumPixels=32,positive=True,pixels=32,bbox=[20,30,8,7])


def clone(work=None,n=0,actual="unknown",**flags):
    signals={} if work is None else dict(cloneExecution=work)
    return dict(actual=actual,clones=dict(entries=n,**flags),declaration=dict(signals=signals))


def pair(op,left,right,limit=5):
    def sample(data,station):
        row=fixture()
        identity=dict(operation=op,catalogOperation=op,config=op)
        row["request"].update(identity)
        out=row["modes"][0]["output"]["outputs"][0]
        out["files"]=[dict(exportIndex=0,role="result",ext="json",hash="b"*64,bytes=70)]
        out.update(identity)
        out.update(data)
        if op.startswith("ai."):
            out.update(modelRequired=True,modelSha256="a"*64)
        return packet(row,station)
    with patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]]):
        result=compare(sample(left,"a"),sample(right,"b"))
    return result["rows"][0]["outputs"][0],summarize(result,limit)


class ReturnedWork(unittest.TestCase):
    def test_sift_pairs_and_final_entries_are_independent(self):
        cpu=dict(SIFT,cpuPairs=30,gpuPairs=0,gpuCalls=0,readbackBytes=0)
        out,s=pair(SPARSE,clone(cpu,actual="cpu"),clone(SIFT,actual="mixed"))
        self.assertEqual(out["cloneEntries"],[0,0])
        self.assertEqual(out["cloneExecution"],[cpu,SIFT])
        self.assertEqual(s["observations"],{"declared-route-changed":1,"clone-execution-changed":1})
        self.assertFalse(s["metricGaps"])

    def test_cache_retains_only_work_actually_repeated(self):
        dense=dict(state="observed",cpuFields=0,gpuFields=2,reusedFields=0,dispatches=34)
        partial=dict(state="cached",cpuFields=0,gpuFields=1,reusedFields=1,dispatches=17)
        for op,first,next_run in ((DENSE,dense,partial),(SPARSE,SIFT,dict(state="cached",stageHits=2)),
                                  (DENSE,dense,dict(state="cached",result=True))):
            out,s=pair(op,clone(first,8),clone(next_run,7))
            self.assertEqual(out["cloneExecution"][1],next_run)
            self.assertEqual(s["observations"],{"clone-execution-changed":1,"clone-entries-changed":1})
            self.assertFalse(s["metricGaps"])

    def test_historical_and_invalid_counters_are_gaps(self):
        out,s=pair(SPARSE,{},clone(SIFT))
        self.assertEqual(out["cloneEntries"],[None,0])
        self.assertEqual(out["cloneExecution"],[None,SIFT])
        self.assertEqual(s["metricGaps"],{"clone-execution-not-recorded":1,"clone-entries-not-recorded":1})
        for data in (dict(SIFT,readbackBytes=1),dict(SIFT,gpuCalls=False),dict(SIFT,workers=2**53),
                     dict(SIFT,extra="not forwarded"),dict(state="unknown",omitted="not forwarded")):
            out,s=pair(SPARSE,clone(data),clone(SIFT))
            self.assertEqual(s["metricGaps"],{"clone-execution-invalid-counts":1})
            self.assertEqual(set(out["cloneExecution"][0]),{"state","omitted"})
        for data in (clone(SIFT,reused=True),clone(SIFT,actual="cpu")):
            _,s=pair(SPARSE,data,clone(SIFT))
            self.assertEqual(s["metricGaps"],{"clone-execution-receipt-conflict":1})
        dense=dict(state="observed",cpuFields=0,gpuFields=2,reusedFields=0,dispatches=34)
        for data in (dict(dense,dispatches=0),dict(dense,reusedFields=1),dict(dense,cpuFields=4095)):
            _,s=pair(DENSE,clone(dense),clone(data))
            self.assertEqual(s["metricGaps"],{"clone-execution-invalid-counts":1})
        _,s=pair(DENSE,clone(dict(state="unknown",omitted="field-conflict")),clone())
        self.assertEqual(s["metricGaps"],{"clone-execution-field-conflict":1,"clone-execution-not-recorded":1})

    def test_localization_deltas_remain_counted_after_example_limit(self):
        one=dict(localization=BOX)
        two=dict(localization=dict(BOX,pixels=31,positive=False,bbox=[21,30,8,7],maximum=.89))
        out,s=pair("ai.localization.focal",one,two,limit=1)
        self.assertEqual(out["localization"]["pixelDelta"],-1)
        self.assertEqual(s["observations"],{"localization-"+k+"-changed":1
                         for k in ("pixels","maximum","positive","bbox")})
        self.assertEqual(s["examples"][0]["values"],[True,False])
        self.assertEqual(s["examplesOmitted"],3)

    def test_localization_missing_and_threshold_changes(self):
        one=dict(localization=BOX)
        for other in (one,{}):
            _,s=pair("ai.localization.adaifl",{},other)
            self.assertEqual(s["metricGaps"],{"localization-not-recorded":1})
        _,s=pair("ai.localization.adaifl",one,dict(localization=dict(BOX,threshold=.7,maximum=.8)))
        self.assertEqual(s["observations"],{"localization-different-thresholds":1})
