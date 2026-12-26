"""Validate the pinned public panel declarations without launching the product."""
import os

from lab.codec import HEX, file_sha, json_equal, need
from plans import catalog
from . import catalogue_dinolizer as panels

PIN = panels.PIN
TOOLS = ("m2.dinolizer", "m2.dinolizer-mini")
SOURCES = {1: "mire", 10: "charge10", 30: "charge30"}
# Empreintes des mires JPEG, sans ressource à charger pour compiler un plan.
CONTROLS = {
    1: "988caec6008e07951122ba27682129b5bc9f596b3efd506fede02116be92e3ad",
    10: "b8cc6d7af4bcbbc47cbdbdb7a205e39b624cf1e184b024d7f3b895b8992a5c9d",
    30: "e5ba42ebc604505a40a6a32ac8a98e782523d37dd0f543f4aa1818e664ddc7ec",
}


def published(dependency=None):
    """Check the complete public catalogue and its pinned panel projection together."""
    if dependency is None:
        dependency = os.getenv("SQ_DINOLIZER_EDITION")
    if dependency is None:
        dependency=panels.registry().get("selected")
    need(isinstance(dependency, str) and HEX.fullmatch(dependency), "Invalid edition digest")
    panel = panels.panel_catalogue(dependency)
    need(panel["base"] == file_sha(catalog.CATALOG), "Unexpected public catalogue digest")
    base = catalog.inventory()
    need(panel["addedDeclarations"] == [] and base["identity"]["dependency"] == dependency and
         all(json_equal(panel[key], base[key]) for key in ("identity", "tools", "counts", "sources", "gaps")),
         "Panel declarations do not match the published edition")
    tools = [(t["id"], t["batch"]) for t in base["tools"] if t["id"] in TOOLS]
    recipes = [(r["id"], r["operation"], r["effectiveOperation"]) for r in base["batch"] if r["id"] in TOOLS]
    need(tools == [(key, [key]) for key in TOOLS] and recipes == [(key, key, key) for key in TOOLS],
         "Unexpected DinoLizer panel or batch declaration")
    return base, panel


def inventory(dependency=None):
    return published(dependency)[1]


def verify_sources(dependency=None):
    """Relire les seules déclarations des racines locales, sans ouvrir de modèle."""
    from capture.candidate import local_inventory
    expected, _ = published(dependency)
    with local_inventory(expected=expected["identity"]["sha256"]):
        need(json_equal(catalog.inventory(), expected), "Local declarations differ from the published edition")
    return expected["identity"]


