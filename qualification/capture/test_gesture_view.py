"""Receive gesture samples without assigning a verdict or rewriting evidence."""
from copy import deepcopy
import unittest
from .receive import _extra,_output_flags


def packet(before=None,after=None):
    points=[dict(step="change-request",values=dict(ms=10.4))]
    if before is not None:
        points.insert(0,dict(step="view-before",values=before))
    if after is not None:
        points.append(dict(step="view-after",values=after))
    return dict(witness=dict(measurement=dict(schema="sherloq.panel-gesture/1",facts=points),
                             guard={"closed":True}))


def sample(digest="a",height=722,**extra):
    return dict(state="sampled",area=[1205,height],source=[1205,height],kind="canvas",grid=[32,32],
                sha256=digest*64,nonzeroAlpha=540,**extra)


class Gestures(unittest.TestCase):
    def test_intermediate_paint_is_independent_of_report_and_final_sample(self):
        value=packet(sample(height=757,requests=dict(runs=1)),sample("b",ms=51.1,first=sample("c",ms=15),
                       firstDrawMs=1,requests=dict(runs=0,reads=0,failed=0,pending=0),draws=3,sameSurface=True))
        saved=deepcopy(value)
        self.assertEqual(_output_flags(value),{"parameter-view-reframed","parameter-first-view-different-samples"})
        result=_extra(value)["gestureView"]
        self.assertEqual(result["beforeRequests"],dict(runs=1))
        self.assertEqual(result["afterRequests"]["runs"],0)
        self.assertEqual(result["firstSampleMs"],15)
        self.assertEqual(result["requestToSampleMs"],40.7)
        self.assertEqual(value,saved)

    def test_same_samples_do_not_mean_an_error_or_a_second_inference(self):
        value=packet(sample(),sample(first=sample()))
        self.assertEqual(_output_flags(value),{"parameter-view-same-samples","parameter-first-view-same-samples"})
        self.assertNotIn("afterRequests",_extra(value)["gestureView"])

    def test_missing_inaccessible_and_different_are_distinct(self):
        for state in ("no-view","read-unavailable","hidden","no-result","source","clipped","read-pending"):
            value=packet(sample(),dict(state=state))
            self.assertEqual(_output_flags(value),{"parameter-view-after-"+state})
            self.assertNotIn("beforeToAfter",_extra(value)["gestureView"])
        self.assertEqual(_output_flags(packet(sample(),sample("b"))),{"parameter-view-different-samples"})
        waiting=packet(sample(),sample(first={"state":"no-result","ms":30}))
        self.assertIn("parameter-view-first-no-result",_output_flags(waiting))
        observed=_extra(waiting)["gestureView"]
        self.assertNotIn("firstSampleMs",observed)
        self.assertEqual(observed["firstObservationMs"],30)

    def test_no_invented_observation_for_old_or_unrecognised_values(self):
        for value in (packet(),packet(dict(state="future")),packet(None,dict(state="sampled"))):
            self.assertNotIn("gestureView",_extra(value))
            self.assertEqual(_output_flags(value),set())
        after=sample(first={"state":"future"},unknown="private",draws=True,requests={"runs":False,"x":1})
        original=packet(sample(),after)
        saved=deepcopy(original)
        view=_extra(original)["gestureView"]
        self.assertFalse({"first","draws","afterRequests"} & view.keys())
        self.assertNotIn("private",repr(view))
        self.assertEqual(original,saved)

    def test_malformed_or_ambiguous_measurements_do_not_claim_equality(self):
        for bad in (dict(sha256="b"*63),dict(grid=[16,16]),dict(area=[-1,2]),dict(source=[True,5])):
            value=packet(sample(),{**sample(),**bad})
            self.assertEqual(_output_flags(value),set())
        value=packet(sample(),sample())
        points=value["witness"]["measurement"]["facts"]
        points.append(points[-1])
        self.assertNotIn("gestureView",_extra(value))
