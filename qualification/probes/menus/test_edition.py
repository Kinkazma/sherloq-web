import unittest
from . import trufor, dinolizer, catalogue_dinolizer as panels
from lab.codec import sha
from capture.edition import declared
from plans import catalog

class PublicEdition(unittest.TestCase):
    def test_roundtrip(self):
        pin = panels.registry()["selected"]
        self.assertEqual(declared(pin),catalog.inventory())
        identity = panels.panel_catalogue(pin)["identity"]
        self.assertEqual(panels.panel_receipt(identity),panels.panel_receipt(identity["sha256"]))
        self.assertEqual(dinolizer.inventory()["tools"],catalog.inventory()["tools"])
    def test_mismatch(self):
        with self.assertRaises(ValueError): panels.panel_catalogue("0"*64)
        with self.assertRaises(ValueError): panels.panel_receipt({**panels.historical()["identity"],"version":"0"})
        with self.assertRaises(ValueError): trufor.plan("0"*64)
    def test_diagnostic(self):
        p=trufor.plan()
        self.assertEqual(p.pop("sha256"),sha(p))
        row,=p["sessions"]
        self.assertIn("neuron333", row["viewJob"]["row"]["params"]["views"])
