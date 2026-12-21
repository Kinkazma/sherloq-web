"""Panel-level errors and driver failures are distinct observations at receipt."""
import unittest
from . import receive,inbox


def panel(*,step="closed",reason=None,old=None,new=None,end=None,value=0,after=1,events=1):
    return dict(witness=dict(measurement=dict(schema="sherloq.panel-gesture/1",step=step,reason=reason,
        status="failed" if reason else "finished",after=after,facts=[
            dict(step="before",values=dict(report=old or {})),
            dict(step="after",values=dict(report=new or {},control=dict(present=True,value=value),
                                          manual=False,hasResult=False,events=dict(change=events))),
            dict(step="closed",values=end or dict(sent=True,closed=True,present=False))])))


def stops(out,phase,reason,**options):
    mode=dict(previous=[],output=out,requested="auto",actual="unknown",seq=6)
    return inbox._stops(dict(modes=[mode],attempts=[],flags=[]),phase,reason,options)


class PanelFacts(unittest.TestCase):
    def test_driver_and_panel_filters_cannot_combine_different_reports(self):
        out=panel(old=dict(read="json",requested="webgpu",status="error",code="GPU_UNAVAILABLE",
                           route=dict(actual="unknown")),new=dict(read="json",status="ok",changed=False,
                           backend="webgpu",route=dict(actual="mixed")))
        row=dict(modes=[dict(previous=[],output=out,requested="auto",actual="unknown",seq=6)],attempts=[],flags=[])
        find=lambda *a,**kw:inbox._stops(row,*a,dict(actual="unknown"),**kw)[0]
        self.assertFalse(find(None,None,panel_requested="webgpu",panel_actual="mixed"))
        self.assertFalse(find("before",None,panel_actual="mixed"))
        self.assertFalse(find(None,"GPU_UNAVAILABLE",panel_actual="mixed"))
        self.assertEqual(find("after",None,panel_requested="none",panel_actual="mixed")[0]["panelRoute"],
            dict(requested=None,actual="mixed",backend="webgpu",changed=False))
        self.assertEqual(find(None,"GPU_UNAVAILABLE",panel_requested="webgpu")[0]["phase"],"before")
        out["witness"]["measurement"]["facts"][1]["values"]["report"]=dict(read="absent")
        self.assertFalse(find("after",None,panel_actual="none"))
    def test_setup_errors_belong_to_their_own_step(self):
        out=panel(reason="setup-unavailable")
        observed=out["witness"]["measurement"]
        observed["facts"]=[dict(step="setup-1-after",values=dict(report=dict(status="error",code="GPU_UNAVAILABLE")))]
        flags=receive._output_flags(out)
        self.assertTrue({"parameter-setup-error","ui-control-unavailable","parameter-setup-unavailable","error"}<=flags)
        self.assertFalse({"parameter-after-error","parameter-no-result"}&flags)
        self.assertEqual(stops(out,"after","GPU_UNAVAILABLE"),([],0))
        self.assertEqual(stops(out,"setup-1-after","GPU_UNAVAILABLE")[0][0]["source"],"panel")

    def test_click_and_change_events_and_json_scalar_types(self):
        out=panel(value=3,after=3.0,events=1)
        self.assertNotIn("parameter-difference",receive._output_flags(out))
        self.assertIn("parameter-difference",receive._output_flags(panel(value=True,after=1)))
        out=panel(value="histogram",after="histogram",events=0)
        observed=out["witness"]["measurement"]
        observed["widget"]="equalization"
        counts=observed["facts"][1]["values"]["events"]
        counts["click"]=1
        self.assertFalse({"parameter-no-click-event","parameter-no-change-event"}&receive._output_flags(out))
        counts["click"]=0
        self.assertIn("parameter-no-click-event",receive._output_flags(out))
        self.assertIn("ui-binding-lost",receive._output_flags(panel(reason="equalization-link")))

    def test_published_parameter_can_differ_from_the_field_read(self):
        flags=receive._output_flags(panel(value=2,after=2,new=dict(parameter=0,changed=True)))
        self.assertIn("parameter-report-difference",flags)
        self.assertFalse({"error","parameter-difference"}&flags)
        for value in (2,2.0,None):
            self.assertNotIn("parameter-report-difference",receive._output_flags(
                    panel(value=2,after=2,new=dict(parameter=value))))

    def test_driver_finish_with_distinct_codes(self):
        out=panel(old=dict(status="error",code="UNSUPPORTED_BACKEND",error=True),
                  new=dict(status="cancelled",code="CANCELLED"))
        flags=receive._output_flags(out)
        self.assertTrue({"parameter-after-cancelled","parameter-before-error","error",
                         "ui-report-error","parameter-no-result","parameter-difference"}<=flags)
        self.assertNotIn("parameter-after-error",flags)
        self.assertEqual(stops(out,"before","CANCELLED"),([],0))
        self.assertEqual(stops(out,"after","UNSUPPORTED_BACKEND"),([],0))
        self.assertEqual(stops(out,"closed","CANCELLED"),([],0))
        self.assertEqual(stops(out,"after","CANCELLED"),([dict(source="panel",seq=6,phase="after",
                         reason="CANCELLED",status="cancelled")],0))
        self.assertEqual(stops(out,"after","CANCELLED",actual="webgpu"),([],0))
        self.assertEqual(stops(out,None,"UNSUPPORTED_BACKEND")[0][0]["phase"],"before")

    def test_a_failure_after_the_gesture_retains_earlier_observations(self):
        out=panel(step="after-timeout",reason="wait",old=dict(code="NEURAL_EXECUTION"),
                  end=dict(sent=False,present=True),value=True,after=1,events=0)
        self.assertEqual(stops(out,None,"NEURAL_EXECUTION")[0][0]["phase"],"before")
        self.assertEqual(stops(out,"after-timeout","wait")[0][0]["source"],"observer")
        self.assertTrue({"error","ui-deadline","ui-close-unconfirmed","parameter-no-change-event",
                         "parameter-difference"}<=receive._output_flags(out))
        for end in (dict(sent=True,present=True,closed=True),dict(sent=True,present=False,closed=False)):
            self.assertIn("ui-close-unconfirmed",receive._output_flags(panel(end=end)))

    def test_repeated_codes_count_independent_declarations_and_exclude_free_text(self):
        code=dict(code="CANCELLED")
        two=stops(panel(old=code,new=code),None,"CANCELLED")
        self.assertEqual([x["phase"] for x in two[0]],["before","after"])
        self.assertEqual(stops(panel(new={"code":"private name"}),"after",None),([],0))
        out=panel(value=None,new=dict(changed=False,route=dict(reportedFallback=True)))
        flags=receive._output_flags(out)
        self.assertTrue({"parameter-value-unknown","parameter-same-report","reported-fallback"}<=flags)
        self.assertNotIn("parameter-difference",flags)
        self.assertNotIn("error",flags)
        for val in (0,False,"0"):
            self.assertNotIn("parameter-difference",receive._output_flags(panel(value=val,after=val)))
