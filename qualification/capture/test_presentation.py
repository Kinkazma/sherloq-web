"""Return-only observations. Never start a browser or write a replay order."""
from pathlib import Path
import unittest
from unittest.mock import patch

from . import inbox,presentation,receive
from .test_fleet import example,streams
from .test_index import one,seal


def panel(view,**overrides):
    follow=dict(stop="output",bound=True,hasResult=True,view=view)
    follow.update(overrides)
    return dict(schema="sherloq.menu-panel/1",scenario="panel-m2.dinolizer",status="finished",follow=follow)


def flags(detail):
    return receive._output_flags(dict(witness=dict(measurement=detail)))


class PresentationTests(unittest.TestCase):
    def test_returned_steps_differ_from_clicks_to_recover_them(self):
        end=dict(documents=0,targetOpen=False)
        steps=("pause-position",*presentation.RESUMES,"finish-position")
        rows=[dict(step=k,facts=dict(commandedClicks=2 if k in (steps[0],steps[-1]) else 0)) for k in steps]
        rows.append(dict(step="closed-done",facts=end))
        doc=dict(schema="sherloq.interface-flow/1",scenario="lesson-resume",status="finished",rows=rows)
        self.assertFalse(flags(doc))
        for event in rows[1:4]:
            event["facts"]["commandedClicks"]=1
            self.assertEqual(list(presentation.signals(doc)),[(event["step"],"lesson-assisted")])
            event["facts"]["commandedClicks"]=0
        end["documents"]=1
        self.assertEqual(flags(doc),{"ui-close-unconfirmed","ui-documents-open"})
        doc["rows"]=[]
        self.assertEqual(flags(doc),{"ui-close-unconfirmed"})

    def test_region_close_survives_page_loss_but_is_never_counted_twice(self):
        sample=dict(bound=True,documents=0,refused=0,pendingCount=0)
        end=dict(step="closed",facts=sample)
        for scenario in presentation.REGIONS:
            doc=dict(schema="sherloq.interface-flow/1",scenario=scenario,status="finished",rows=[end])
            self.assertFalse(flags(doc))
            sample["pendingCount"]=2
            self.assertEqual(flags(doc),{"ui-close-unconfirmed","ui-close-pending"})
            pulse=dict(seq=7,requested="auto",phase="closed",progress=dict(observation=sample))
            mode=dict(previous=[],output=None,requested="auto",attempt=1)
            row=dict(request=dict(case="interaction."+scenario),modes=[mode],
                     attempts=[dict(attempt=1,pulses=[pulse])])
            self.assertEqual({k for _,_,k,_ in presentation.interrupted(row)},flags(doc))
            mode["output"]=dict(witness=dict(measurement=doc))
            self.assertFalse(list(presentation.interrupted(row)))
            sample["pendingCount"]=0

    def test_only_declared_result_views(self):
        old=panel(None)
        del old["follow"]["view"]
        for doc in (old,dict(schema="sherloq.menu-panel/1",scenario="menu-m2.dinolizer"),
                    panel(dict(state="captured")),panel(dict(state="no-view"),hasResult=False),
                    panel(dict(state="hidden"),bound=False),panel(dict(state="hidden"),stop="idle")):
            self.assertFalse(flags(doc)&presentation.CODES)
        for state in presentation.VIEW_STATES:
            marked=flags(panel(dict(state=state)))
            self.assertEqual(marked&presentation.CODES,{"panel-view-"+state})
            self.assertIn("panel-output",marked)
            self.assertNotIn("error",marked)
        for view in (None,dict(state="private data"),dict(state=[])):
            self.assertEqual(flags(panel(view))&presentation.CODES,{"panel-view-unconfirmed"})

    def test_closure_and_release_are_independent(self):
        for name,phase in (("pca-layout","finish"),("ela-radicalisation","close")):
            doc=dict(schema="sherloq."+name+"/1",status="excluded",facts=[])
            self.assertNotIn("ui-close-unconfirmed",flags(doc))
            doc.update(status="finished")
            self.assertIn("ui-close-unconfirmed",flags(doc))
            sample=dict(refused=0,pending=0,documents=0)
            doc["facts"].append(dict(step=phase,values=sample))
            self.assertFalse(flags(doc))
            for field,code in presentation.CLOSE_COUNTS:
                sample[field]=1
                self.assertEqual(flags(doc),{"ui-close-unconfirmed",code})
                sample[field]=False
                self.assertEqual(flags(doc),{"ui-close-unconfirmed"})
                sample[field]=0
            doc["releaseUnconfirmed"]=True
            self.assertEqual(flags(doc),{"ui-release-unconfirmed"})
        self.assertEqual(flags(dict(releaseUnconfirmed=True)),{"ui-release-unconfirmed"})

    def test_index_to_targeted_selection_in_memory(self):
        doc=example()
        answer=doc["stages"]["alpha"]["events"][3]["result"]["observation"]["results"][0]
        answer["witness"]=dict(measurement=panel(dict(state="capture-error")))
        sealed=seal(doc)
        line=one(sealed)
        code="panel-view-capture-error"
        self.assertEqual(line["signals"][code],1)
        self.assertIn(dict(stage="display",code=code),line["incidents"])
        files={"example.json.gz":sealed}
        with streams(files),patch.object(inbox,"discover",return_value=[Path("example.json.gz")]):
            found=inbox.search(files,flag=[code],phase="display",reason=code)
            self.assertEqual(found["matchingRows"],1)
            self.assertEqual(inbox.search(files,phase="cleanup",reason=code)["matchingRows"],0)
            row=found["rows"][0]
            self.assertEqual(row["matchedStops"][0]["source"],"presentation")
            original,stage,task=inbox.locate(files,row["ref"])
            self.assertEqual(stage,"alpha")
            self.assertEqual(task,sealed["stages"][stage]["requests"][0]["id"])
            self.assertEqual(original["sha256"],sealed["sha256"])

    def test_only_unreported_closure_milestones_survive_interruption(self):
        state=dict(documents=1,refused=1,pending=0)
        pulse=dict(seq=8,requested="auto",phase="close",progress=dict(observation=state))
        def attempt(n,pulses):
            return dict(attempt=n,pulses=pulses,diagnostics=[],status="INTERRUPTED",endSeq=10,
                        error=None,phase="close")
        mode=dict(previous=[],output=None,requested="auto",actual=None,attempt=1,seq=9)
        row=dict(request=dict(case="interaction.ela-radicalisation"),modes=[mode],
                 flags=[],attempts=[attempt(1,[pulse])],status="INTERRUPTED",error=None)
        def matches(**filters):
            return inbox._stops(row,"close","ui-close-refused",filters)[0]
        self.assertIn("ui-close-refused",receive._flags(row))
        self.assertEqual(matches()[0]["seq"],8)
        self.assertFalse(matches(actual="webgpu"))
        row["attempts"].append(attempt(2,[]))
        self.assertNotIn("ui-close-refused",receive._flags(row))
        self.assertIn("previous-ui-close-refused",receive._flags(row))
        self.assertFalse(matches())
        self.assertEqual(matches(history=True)[0]["source"],"milestone")
        mode["output"]=dict(functional="failed",error=dict(code="driver"))
        self.assertEqual(matches(history=True)[0]["source"],"milestone")
        mode["output"]=dict(witness=dict(measurement=dict(schema="sherloq.ela-radicalisation/1",
                              facts=[dict(step="close",values=state)])))
        self.assertEqual([x["source"] for x in matches(history=True)],["presentation"])

    def test_loss_before_or_after_compositor_has_different_evidence(self):
        def pulse(seq,phase,**values):
            return dict(seq=seq,requested="auto",phase=phase,progress=dict(observation=values))
        pulses=[pulse(10,"back")]
        mode=dict(previous=[],output=None,requested="auto",actual=None,attempt=1,seq=13)
        row=dict(request=dict(case="interaction.panel-m2.dinolizer"),modes=[mode],
                 flags=[],attempts=[dict(attempt=1,pulses=pulses,diagnostics=[],status="CRASHED",
                                         endSeq=14,error=None,phase="closed-click")],status="CRASHED",error=None)
        def markers():
            return set(receive._flags(row))&presentation.CODES
        self.assertFalse(markers())
        pulses.append(pulse(11,"panel-view",viewExpected=True))
        self.assertEqual(markers(),{"panel-view-unconfirmed"})
        pulses.append(pulse(12,"closed-click",viewState="capture-error"))
        self.assertEqual(markers(),{"panel-view-capture-error"})
        results,extra=inbox._stops(row,"display","panel-view-capture-error",{})
        self.assertEqual((len(results),extra,results[0]["seq"]),(1,0,12))
        mode["output"]=dict(witness=dict(measurement=panel(dict(state="capture-error"))))
        self.assertEqual([x["source"] for x in inbox._stops(row,"display","panel-view-capture-error",{})[0]],
                         ["presentation"])
        mode["output"]=None
        pulses[-1]=pulse(12,"closed-click",viewState="captured")
        self.assertFalse(markers())
        pulses[-1]=pulse(12,"closed-click",viewState="private data")
        self.assertEqual(markers(),{"panel-view-unconfirmed"})
        row["request"]["case"]="interaction.menu-m2.dinolizer"
        self.assertFalse(markers())
