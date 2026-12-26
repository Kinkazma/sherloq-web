import unittest
from unittest.mock import patch
from . import trufor, dinolizer, catalogue_dinolizer as panels
from lab.codec import Invalid, file_sha, sha
from capture.edition import declared, registered
from plans import catalog

class PublicEdition(unittest.TestCase):
    def test_roundtrip(self):
        pin = panels.registry()["selected"]
        self.assertEqual(declared(pin),catalog.inventory())
        identity = panels.panel_catalogue(pin)["identity"]
        self.assertEqual(panels.panel_receipt(identity),panels.panel_receipt(identity["sha256"]))
        self.assertEqual(dinolizer.inventory()["tools"],catalog.inventory()["tools"])
        self.assertEqual(pin,identity["dependency"])
        with registered(pin) as bound:
            self.assertEqual(bound,identity)
            self.assertEqual(file_sha(catalog.CATALOG),panels.historical()["base"])
            self.assertEqual(declared(pin),catalog.inventory())

    def test_public_projection_cannot_change_or_append_declarations(self):
        pin = panels.registry()["selected"]
        for field in ("tools","identity","sources","gaps","counts","addedDeclarations"):
            altered = panels.historical()
            altered[field] = [{"id":"m2.dinolizer"}] if field=="addedDeclarations" else None
            with self.subTest(field=field), patch.object(panels,"panel_catalogue",return_value=altered), \
                    self.assertRaises(Invalid):
                declared(pin)

    def test_installed_catalogue_must_match_both_recipes_and_all_sources(self):
        pin = panels.registry()["selected"]
        expected = catalog.inventory()["identity"]
        for field in (None,"m2.dinolizer","m2.dinolizer-mini","sources","identity","standalone"):
            local = catalog.inventory()
            if field in dinolizer.TOOLS:
                row, = [r for r in local["batch"] if r["id"]==field]
                row["effectiveOperation"] = "m2.trufor"
            elif field=="sources":
                local[field]["app.js"]["sha256"] = "0"*64
            elif field=="identity":
                local[field]["dependency"] = "0"*64
            elif field=="standalone":
                local[field].pop()
            with self.subTest(change=field), patch("capture.candidate.local_inventory",
                    return_value=patch.object(catalog,"inventory",return_value=local)) as extract:
                if field is None:
                    self.assertEqual(dinolizer.verify_sources(pin),expected)
                else:
                    with self.assertRaises(Invalid):
                        dinolizer.verify_sources(pin)
                extract.assert_called_once_with(expected=expected["sha256"])

    def test_mismatch(self):
        with self.assertRaises(ValueError): panels.panel_catalogue("0"*64)
        with self.assertRaises(ValueError): panels.panel_receipt({**panels.historical()["identity"],"version":"0"})
        with self.assertRaises(ValueError): trufor.plan("0"*64)
    def test_diagnostic(self):
        p=trufor.plan()
        self.assertEqual(p.pop("sha256"),sha(p))
        row,=p["sessions"]
        self.assertIn("neuron333", row["viewJob"]["row"]["params"]["views"])
