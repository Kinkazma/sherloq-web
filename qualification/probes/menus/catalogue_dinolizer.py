"""Reconstituer un inventaire de panneaux épinglé, sans charger le produit."""
from hashlib import sha256
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
DELTA = HERE / "catalog-dinolizer.json"
PIN = "30169138ab642f34298ee24739f8302426630e7cea0e4e9644431c0fe502ef49"

def compact(value):
    # L'ordre de l'identité entre dans le condensat JavaScript des journaux.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def check(ok):
    if not ok:
        raise ValueError("Édition ou déclarations inconnues")


def historical():
    raw = DELTA.read_bytes()
    check(sha256(raw).hexdigest() == PIN)
    return json.loads(raw)


def registry():
    return dict(selected=historical()["identity"]["dependency"],base=PIN,editions={})


def panel_catalogue(pin=None):
    base = historical()
    check(pin is None or pin == base["identity"]["dependency"])
    return base


def panel_receipt(identity):
    base = historical()
    check(identity in (base["identity"], base["identity"]["sha256"]))
    return base


def order_key(identity, tool, family, source, turn):
    row = dict(tool=tool, family=family, turn=turn, source=source)
    return sha256(compact([identity["sha256"], row])).hexdigest()[:24]
