"""Reconcile recorded calls and reuse after transfer. No browser or models."""
import unittest
from unittest.mock import patch

from capture.calls import evidence
from capture.pair import _products
from .compare import compare
from .series import summarize
from .test_detectors import example


def recorded(method,left,right):
    a,out=example(method)
    b,other=example(method,"b")
    out.update(left)
    other.update(right)
    with patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]]):
        result=compare(a,b)
    return result["rows"][0]["outputs"][0],summarize(result,3)


def signals(**data):
    return dict(declaration=dict(signals=data))


def stages(**changes):
    data=dict(detectorSource="metrics.stages",resultReused=False,sessionRuns=4,
              wasmOnlyRuns=1,webgpuWithWasmRuns=3,modelCacheHit=True,inferenceMs=0)
    data.update(changes)
    return data


class ReturnedCalls(unittest.TestCase):
    def test_returned_sessions_are_separate_from_workers_and_grids(self):
        calls=dict(batchAdapterReused=True,sessionCreates=1,sessionReuses=1,priorSessionReuses=1,
                   workerCreates=0,workerReuses=1,inferences=1,rawGrids=2)
        def read(raw):
            item=dict(operation="ai.clones.segmentation",**signals(cloneExecution=raw))
            return _products(dict(outputs=[item]))[0]["cloneExecution"]
        self.assertEqual(read(dict(calls,secret="omit")),calls)
        head=dict(calls,sessionCreates=0,onnxScope="cpu-tail")
        self.assertEqual(read(head),head)
        for invalid in [dict(head,batchModelReused=True),dict(head,onnxScope="other"),
                        dict(calls,onnxScope="cpu-tail")]:
            self.assertEqual(read(invalid),dict(omitted="invalid-counts"))
        self.assertEqual(read(dict(resultReused=True)),dict(resultReused=True))
        for invalid in [dict(calls,sessionReuses=None),dict(calls,sessionCreates=True),
                        dict(calls,rawGrids=-1),dict(calls,batchModelReused=True),
                        dict(calls,priorSessionReuses=2),dict(calls,workerReuses=2),
                        dict(calls,resultReused=True),dict(inferences=0,batchModelReused=False)]:
            self.assertEqual(read(invalid),dict(omitted="invalid-counts"))

    def test_counts_survive_despite_unknown_route(self):
        for method,runs,dispatches in (("spai",5,6421),("bfree",1,408)):
            calls=dict(webgpu=runs,wasm=0,cpu=0,unknown=0,dispatches=dispatches,submissions=dispatches+1)
            more=dict(calls,wasm=1)
            left=signals(inferenceCallsByProvider=dict(calls,private="PRIVATE"))
            pair,report=recorded(method,left,signals(inferenceCallsByProvider=more))
            self.assertEqual(pair["actual"],["unknown","unknown"])
            self.assertNotIn("providerExecutions",pair)
            self.assertEqual(pair["inferenceCallsByProvider"],[calls,more])
            self.assertEqual(report["observations"],{"inference-calls-changed":1})
            self.assertEqual(_products(dict(outputs=[left]))[0]["inferenceCallsByProvider"],calls)

    def test_missing_counts_not_assumed_zero_and_optional_fields_stay_optional(self):
        calls=dict(webgpu=1,wasm=0,cpu=0,unknown=0)
        right=signals(inferenceCallsByProvider=calls)
        pair,report=recorded("spai",{},right)
        self.assertEqual(pair["inferenceCallsByProvider"],[None,calls])
        self.assertEqual(report["metricGaps"],{"inference-calls-not-recorded":1})
        _,report=recorded("bfree",right,signals(inferenceCallsByProvider=dict(calls,dispatches=0)))
        self.assertEqual(report["metricGaps"],{"inference-calls-partial":1})
        self.assertEqual(report["observations"],{})
        for delta in (dict(webgpu=True),dict(cpu=-1),dict(unknown=0.1),dict(wasm=2**53),
                      dict(webgpu=0),dict(submissions=2**53),dict(workerReuses="PRIVATE")):
            data=signals(inferenceCallsByProvider=dict(calls,**delta))
            self.assertEqual(evidence(data),dict(inferenceCallsByProvider=dict(omitted="invalid-counts")))

    def test_warm_model_is_not_result_reuse_or_a_physical_dispatch(self):
        for method in ("dda","gapl","community-forensics","prl"):
            warm=stages()
            cached=dict(detectorSource="cache.hit",resultReused=True,sessionRuns=0)
            left=dict(execution=warm,**signals(execution=warm))
            pair,report=recorded(method,left,signals(execution=cached))
            self.assertEqual(pair["detectorExecution"],[warm,cached])
            self.assertNotIn("inferenceCallsByProvider",pair)
            self.assertEqual(pair["actual"],["unknown","unknown"])
            self.assertEqual(report["observations"],{"detector-execution-changed":1})
            self.assertEqual(report["metricGaps"],{})
            _,report=recorded(method,left,dict(execution=stages(inferenceMs=123.5)))
            self.assertEqual(report["observations"],{})

    def test_legacy_or_conflicting_declarations_do_not_establish_a_route(self):
        for source in ("run.reused","image.reused"):
            reused=dict(detectorSource=source,sessionRuns=0,resultReused=True)
            pair,report=recorded("prl",dict(execution={}),dict(execution=reused))
            self.assertEqual(pair["detectorExecution"],[None,reused])
            self.assertEqual(report["metricGaps"],{"detector-execution-not-recorded":1})
        pair,report=recorded("dda",dict(execution=stages(),**signals(execution=reused)),
                             dict(execution=dict(detectorOmitted="stage-timing")))
        self.assertEqual(pair["detectorExecution"],[dict(detectorOmitted="conflict"),
                                                   dict(detectorOmitted="stage-timing")])
        self.assertEqual(report["metricGaps"],{"detector-execution-conflict":1,"detector-execution-stage-timing":1})
        self.assertEqual(report["observations"],{})

    def test_bounds_and_unknown_fields(self):
        def image(raw):
            return _products(dict(outputs=[dict(operation="ai.generation.detect",execution=raw)]))[0]["execution"]
        for raw in (stages(wasmOnlyRuns=2),stages(resultReused=0),stages(sessionRuns=33,wasmOnlyRuns=30),
                    stages(webgpuWithWasmRuns=True),stages(detectorSource="PRIVATE"),
                    dict(detectorOmitted="PRIVATE"),dict(detectorSource="cache.hit",resultReused=True,sessionRuns=1)):
            self.assertEqual(image(raw),dict(detectorOmitted="invalid-counts"))
        self.assertEqual(image(stages(extra="PRIVATE")),stages())
        self.assertEqual(image(dict(sessionRuns=1,sessionReused=False,loadMs=1.5,text="PRIVATE")),
                         dict(sessionRuns=1,sessionReused=False,loadMs=1.5))
