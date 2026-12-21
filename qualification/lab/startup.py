"""Short facts emitted before the lab page completed its greeting."""
import hashlib
import re

from .codec import HEX, ROOT, need

MODULE = re.compile(r"[a-z][a-z0-9-]{0,62}\.mjs")
AREAS = ("browser", "science", "port")
STEPS = ("context", "import", "initialize", "hello")


def _digest(area, name):
    return hashlib.sha256(f"{area}/{name}".encode()).hexdigest()


def validate(value, *, wire=False):
    """Old journals have no startup field. Never require old modules on replay."""
    need(type(value) is dict and value and set(value) <= {"step", "http", "omitted"},
         "Invalid startup evidence")
    if "step" in value:
        need(value["step"] in STEPS, "Invalid startup step")
    if "omitted" in value:
        n = value["omitted"]
        need(type(n) is int and 0 < n < 2**53 and type(value.get("http")) is list
             and len(value["http"]) == 6, "Invalid startup overflow")
    if "http" not in value:
        return
    events = value["http"]
    need(type(events) is list and 0 < len(events) <= 6, "Invalid startup HTTP count")
    for item in events:
        need(type(item) is dict and {"status", "scope"} <= set(item)
             <= {"status", "scope", "nameSha256", "module"}
             and item["scope"] in ("hello", "lab", "asset")
             and type(item["status"]) is int and 400 <= item["status"] <= 599,
             "Invalid startup HTTP event")
        if "nameSha256" in item:
            digest = item["nameSha256"]
            need(item["scope"] == "lab" and type(digest) is str and HEX.fullmatch(digest),
                 "Invalid lab module identifier")
        if "module" in item:
            name = item["module"]
            need(not wire and type(name) is str and MODULE.fullmatch(name) and
                 any(_digest(area, name) == item.get("nameSha256") for area in AREAS),
                 "Unbound lab module")


def observation(value):
    """Only locally installed lab module names may be added to a peer's facts."""
    validate(value, wire=True)
    if "http" not in value:
        return dict(value)
    events = [dict(item) for item in value["http"]]
    pending = {item["nameSha256"] for item in events if "nameSha256" in item}
    if pending:
        known = {}
        for area in AREAS:
            folder = ROOT / area
            try:
                if folder.is_symlink():
                    continue
                for path in folder.glob("*.mjs"):
                    if not MODULE.fullmatch(path.name):
                        continue
                    digest = _digest(area, path.name)
                    if digest in pending and not path.is_symlink() and path.is_file():
                        known[digest] = path.name
            except OSError:
                continue  # Status and digest are still valid without a label.
        for item in events:
            if name := known.get(item.get("nameSha256")):
                item["module"] = name
    return dict(value, http=events)
