"""Inspect the actual page selection and synthetic boundary cases without a browser."""
from collections import Counter
import runpy
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from lab.codec import ROOT, sha
from lab.scenarios import TOOLS
from lab.suite import read_suite
from ledger import automation
from port.program import compile_program


class Automation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        guard = patch("subprocess.Popen", side_effect=AssertionError("Planning is local and offline"))
        guard.start()
        cls.addClassCleanup(guard.stop)
        cls.header, cls.plans = compile_program(read_suite("page-full"))
        cls.data = automation.make()

    def test_identity_matches_the_page_transport_and_export_selection(self):
        self.assertEqual(self.header["transport"]["schema"], "sherloq.page-program/1")
        self.assertEqual(self.data["pageSelection"], self.header["id"])
        self.assertEqual(self.data["archiveTools"], list(TOOLS))
        self.assertEqual(self.data["observationsUsed"], 0)
        self.assertEqual(self.data["sha256"], sha({k:v for k,v in self.data.items() if k != "sha256"}))

    def test_counts_are_by_menu_recipe_operation_and_distinct_path(self):
        stats = self.data["summary"]
        for key, group, field in (("menuStates","menu","state"), ("recipeStates","recipes","state"),
                                  ("operationChecks","operations","best")):
            self.assertEqual(stats[key], dict(Counter(r[field] for r in self.data[group].values())))
            self.assertEqual(stats[group], len(self.data[group]))
        panels = self.data["menu"]
        visible = {k for k,v in panels.items() if v["panel"]}
        distinct = {(k,p) for k,v in panels.items() for p in v["panel"]}
        self.assertEqual(stats["panelPaths"], len(distinct))
        self.assertEqual(stats["dedicatedPanels"], len(visible))
        self.assertEqual(stats["absentPanels"], len(panels) - len(visible))

    def test_removing_one_lesson_changes_paths_but_preserves_the_panel(self):
        reduced = {key:SimpleNamespace(jobs=[
            j for j in plan.jobs if j.row.get("params",{}).get("scenario") != "tutorial-ela"
        ]) for key,plan in self.plans.items()}
        with patch.object(automation, "compile_program", return_value=(self.header, reduced)):
            other = automation.make()
        self.assertIn("tutorial-ela", self.data["menu"]["ela.classic"]["panel"])
        self.assertNotIn("tutorial-ela", other["menu"]["ela.classic"]["panel"])
        self.assertEqual(other["summary"]["dedicatedPanels"], self.data["summary"]["dedicatedPanels"])
        self.assertEqual(other["summary"]["panelPaths"], self.data["summary"]["panelPaths"] - 1)

    def test_gestures_cannot_credit_a_missing_analysis(self):
        rows = [dict(config="x", operation="x", scope="gesture", id="gesture")]
        self.assertEqual(automation.rows_for("x",rows)["state"], "absent")
        rows.append(dict(config="x", operation="x", scope="external", id="excluded"))
        self.assertEqual(automation.rows_for("x",rows)["state"], "external")
        rows.append(dict(config="x", operation="x", scope="property", id="blocked", blocker="photo"))
        self.assertEqual(automation.rows_for("x",rows)["state"], "need-input")
        rows.append(dict(config="x", operation="x", scope="property", id="ok", blocker=None))
        r = automation.rows_for("x",rows)
        self.assertEqual((r["state"],r["admissibleInput"],r["analysis"]), ("mixed",1,2))

    @unittest.skipUnless((ROOT.parent/"etat-automatisation.py").is_file(), "Private report not installed")
    def test_text_follows_the_counts_and_the_fifth_tool_of_each_edition(self):
        with patch.object(sys, "path", sys.path.copy()):
            render = runpy.run_path(str(ROOT.parent/"etat-automatisation.py"))["presentation"]
        stats = dict(self.data["summary"], panelPaths=107)
        for tool,name in (("noise.planes","Plans de bits, bit 0"),("ela.bitrate","Analyse du dernier bit")):
            example = dict(self.data, summary=stats, archiveTools=[*self.data["archiveTools"][:4],tool])
            with patch.dict(render.__globals__, controls=lambda: 32):
                text = render(example)
            self.assertIn(f"107 parcours distincts concernent {stats['dedicatedPanels']} entrées", text)
            self.assertIn(f"cinquième outil du lot d’exports était {name} (`{tool}`)", text)


if __name__ == "__main__":
    unittest.main()
