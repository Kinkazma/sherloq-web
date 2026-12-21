"""Validate the pinned public panel declarations without launching the product."""
import argparse
import os
from pathlib import Path
import sys
from unittest.mock import patch

from lab.codec import HEX, ROOT, atomic, decode, encode, file_sha, load, need, sha
from plans import catalog
from . import catalogue_dinolizer as panels

HERE = Path(__file__).resolve().parent

PIN = panels.PIN
TOOLS = ("m2.dinolizer", "m2.dinolizer-mini")
SOURCES = {1: "mire", 10: "charge10", 30: "charge30"}
# Empreintes des mires JPEG, sans ressource à charger pour compiler un plan.
CONTROLS = {
    1: "988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad",
    10: "b8cc6d7af4bcbbc47cbdbdb7a205e39b624cf1e184b024d7f3b895b8992a5c9d",
    30: "e5ba42ebc604505a40a6a32ac8a98e782523d37dd0f543f4aa1818e664ddc7ec",
}


def inventory(dependency=None):
    """Conserver les déclarations de lot distinctes du contrat du panneau."""
    if dependency is None:
        dependency = os.getenv("SQ_DINOLIZER_EDITION")
    if dependency is None:
        dependency=panels.registry().get("selected")
        need(isinstance(dependency,str) and HEX.fullmatch(dependency),"Aucune édition de référence")
    delta = panels.panel_catalogue(dependency)
    need(delta["base"] == file_sha(catalog.CATALOG), "Catalogue antérieur différent")
    baseline = catalog.inventory()
    extra = delta["addedDeclarations"]
    need([r["id"] for r in extra] == [] and
         [t for t in delta["tools"] if t["id"] not in TOOLS] == baseline["tools"],
         "L'ajout doit conserver les outils antérieurs")
    return delta


def declarations(expected, identity=None):
    from capture.candidate import local_inventory
    old = catalog.inventory()
    with local_inventory(expected=identity, work=HERE):
        actual = catalog.inventory()
        for key in ("tools", "counts", "gaps"):
            need(actual[key] == expected[key], "Déclarations divergentes " + key)
        need([r for r in actual["batch"] if r["id"] not in TOOLS] == old["batch"] and
             [r for r in actual["batch"] if r["id"] in TOOLS] == expected["addedDeclarations"],
             "Écart entre les recettes déclarées")
        return actual


def verify_sources(dependency=None):
    """Relire les seules déclarations des racines locales, sans ouvrir de modèle."""
    expected = inventory(dependency)
    actual = declarations(expected, expected["identity"]["sha256"])
    need(actual["identity"] == expected["identity"] and actual["sources"] == expected["sources"],
         "Manifeste ou sources différents de l'édition")
    return expected["identity"]


