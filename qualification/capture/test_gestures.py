"""Receipt-only action coverage. No browser, profile or case execution."""
from contextlib import redirect_stdout,redirect_stderr
from io import StringIO
import unittest
from unittest.mock import patch

from lab.codec import Invalid,decode
from . import gestures


class Gestures(unittest.TestCase):
    def setUp(self):
        self.decks=gestures.catalogue()
        self.key="colors.pca--equalization"
        self.cfg=self.decks["fields"][self.key]

    def item(self,*,stage="fields",key=None,changed=False,bound=True,after=True,result=True,value=None,closed=True):
        key=key or self.key
        cfg=self.decks["controls" if stage=="controls" else "fields"][key]
        scenario="parameter-"+(key if stage=="fields" else cfg["tool"])
        params=dict(cfg,scenario=scenario)
        if changed:
            params["before"]="different"
        req=dict(id="task",params=params,case="interaction."+scenario)
        if value is None:
            value=cfg["after"]
        values=dict(control=dict(present=True,value=value),hasResult=result)
        measurement=dict(schema="sherloq.panel-gesture/1",scenario=scenario if bound else "another",
                         facts=[dict(step="after" if after else "setup-1-after",values=values)])
        mode=dict(attempt="sample",output=dict(witness=dict(measurement=measurement)))
        doc=dict(campaign="example",sha256="a"*64,stages={stage:dict(events=[dict(sha256=x*64) for x in "ab"])})
        row=dict(request=req,attempts=[dict(attempt="sample",sequence=1,endSeq=2 if closed else None)],
                 modes=[mode] if closed else [])
        return doc,row

    def aggregate(self,items,*args):
        data={id(doc):row for doc,row in items}
        result=StringIO()
        with patch.object(gestures.inbox,"discover",return_value=[doc for doc,_ in items]),\
             patch.object(gestures.packet,"read",side_effect=lambda doc:doc),\
             patch.object(gestures.receive,"rows",side_effect=lambda doc,**kw:[data[id(doc)]]),\
             redirect_stdout(result):
            self.assertEqual(gestures.main(["local",*args]),0)
        return decode(result.getvalue().encode())

    def test_partial_prefix_and_duplicates_are_not_new_gestures(self):
        first=self.item(closed=False)
        last=self.item()
        for sequence in ([first,last,last],[last,first]):
            record=self.aggregate(sequence,"--list")
            self.assertEqual(record["attempts"],1)
            entry,=record["entries"]["fields"][self.key]
            self.assertEqual(entry["file"],sequence.index(last)+1)
            self.assertTrue(entry["readback"])
            self.assertEqual(record["totals"]["fields"]["unseen"],181)

    def test_an_old_recipe_stays_visible_without_filling_a_gap(self):
        old=self.item(changed=True)
        record=self.aggregate([old],"--unseen")
        self.assertIn(self.key,record["unseen"]["fields"])
        self.assertEqual(record["totals"]["fields"]["otherRecipeAttempts"],1)
        self.assertEqual(record["totals"]["fields"]["started"],0)
        self.assertNotIn("entries",record)

    def test_prerequisite_or_foreign_measurement_cannot_report_the_final_value(self):
        for row in (self.item(after=False),self.item(bound=False)):
            stats=self.aggregate([row])["totals"]["fields"]
            self.assertEqual((stats["started"],stats["after"],stats["readback"],stats["hasResult"]),(1,0,0,0))

    def test_retained_view_and_no_result_are_separate_from_readback(self):
        row=self.item(stage="controls",key="ai.localization.focal--tool-research-view",result=False)
        doc=self.aggregate([row],"--tool","ai.localization.focal")
        stats=doc["totals"]["controls"]
        self.assertEqual((stats["programmed"],stats["readback"],stats["hasResult"]),(19,1,0))
        self.assertEqual(len(doc["panel"]["controls"]),1)
        self.assertEqual(doc["panel"]["fields"],{})

    def test_conflicting_end_and_invalid_input_are_never_silent_duplicates(self):
        seen={}
        gestures.merge(seen,("id",("fields","key","start","first",{})))
        with self.assertRaises(Invalid):
            gestures.merge(seen,("id",("fields","key","start","second",{})))
        with redirect_stderr(StringIO()) as err:
            self.assertEqual(gestures.main(["missing-example.json.gz"]),1)
        self.assertNotIn("missing-example",err.getvalue())
