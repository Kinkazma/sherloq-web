"""Compare old and extended menu plans without a browser or model."""
import unittest
from .edition import registered,dinolizer
from .test_exports import plan,interface
from lab.codec import Invalid

class EditionMenu(unittest.TestCase):
    def test_portable_reruns_do_not_change_default_work(self):
        zones=["regions-session","regions-handles","regions-multiple"]
        extras=["pca-layout","ela-radicalisation","lesson-resume",*zones,"wp-frame"]
        with registered(dinolizer.panels.registry()["selected"]):
            self.assertEqual(interface(plan("observer-zones")),zones)
            self.assertEqual(interface(plan("observer-parcours")),["lesson-resume","regions-session","wp-frame"])
            baseline=interface(plan("field-sample","--exports","none"))
            self.assertTrue(set(extras).isdisjoint(baseline))
            args=[v for key in extras for v in ("--ui-extra",key)]
            self.assertEqual(interface(plan("field-sample","--exports","none",*args)),baseline+extras)
            for name in extras:
                self.assertEqual(interface(plan("observer-"+name)),[name])

    def test_order_and_scope(self):
        old=interface(plan("observer-menu"))
        self.assertEqual(len(old),65)
        with registered(dinolizer.panels.registry()["selected"]):
            expanded=interface(plan("observer-menu","--menu-count","65"))
            self.assertEqual([x for x in expanded if "dinolizer" not in x], old)
            panels=interface(plan("observer-menu","--follow-result"))
            self.assertEqual(len(panels),63)
            self.assertEqual(panels,["panel-"+x[5:] for x in expanded
                                     if x not in ("menu-original","menu-file.similarity")])
            direct=["--menu-tool","m2.trufor-mini2p","--menu-tool","m2.trufor-v3"]
            self.assertEqual(interface(plan("observer-menu",*direct)),
                             ["menu-m2.trufor-mini2p","menu-m2.trufor-v3"])
            with self.assertRaises(Invalid):
                plan("observer-menu","--menu-count","66","--follow-result")
        self.assertEqual(interface(plan("observer-menu")),old)
        with self.assertRaises(Invalid):
            plan("observer-menu","--menu-tool","m2.dinolizer")

    def test_mixed_draw_uses_the_same_population(self):
        with registered(dinolizer.panels.registry()["selected"]):
            opts=["--menu-count","7","--seed","125","--slot","1","--stride","3","--cycle","2"]
            mixed=interface(plan("field-sample","--exports","none","--ui-count","1",*opts))
            self.assertEqual(mixed[-7:],interface(plan("observer-menu",*opts)))
