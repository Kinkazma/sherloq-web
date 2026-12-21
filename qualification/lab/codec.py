"""Small, deterministic documents. Never serialize a file handle or a raw array."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HEX = re.compile(r"[0-9a-f]{64}")
IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,119}")


class Invalid(ValueError):
    """Invalid specification, evidence or durable state."""


def need(test, message):
    if not test:
        raise Invalid(message)


def encode(value):
    return json.dumps(value, allow_nan=False, sort_keys=True, ensure_ascii=False,
                      separators=(",", ":")).encode("utf-8")


def sha(value):
    return hashlib.sha256(encode(value)).hexdigest()


def file_sha(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _unique(items):
    result = {}
    for key, value in items:
        need(key not in result, f"Duplicate JSON key {key!r}")
        result[key] = value
    return result


def _finite(value):
    number = float(value)
    need(math.isfinite(number), "Non-finite JSON value")
    return number


def decode(raw):
    return json.loads(raw, object_pairs_hook=_unique, parse_constant=_finite, parse_float=_finite)


def json_equal(a, b):
    """Same keys and numeric values as JSON in the browser. Never equate true with 1."""
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(json_equal(v, b[k]) for k, v in a.items())
    if isinstance(a, list):
        return isinstance(b, list) and len(a) == len(b) and all(json_equal(v, w) for v, w in zip(a, b))
    return a == b and (type(a) is bool) == (type(b) is bool)


def load(path):
    return decode(Path(path).read_bytes())


def atomic(path, content):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, staging = tempfile.mkstemp(prefix="." + path.name + "-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(staging, path)
        if os.name == "posix":
            directory = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        Path(staging).unlink(missing_ok=True)


def save(path, doc):
    atomic(path, encode(doc) + b"\n")


def iso(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def number(value, where, minimum=0, maximum=10**12, *, integer=False):
    types = (int,) if integer else (int, float)
    need(type(value) in types and minimum <= value <= maximum, f"Invalid {where}")
    return value


def fields(obj, allowed, where="fields"):
    need(isinstance(obj, dict), f"Object expected for {where}")
    unknown = set(obj) - set(allowed)
    need(not unknown, f"Unknown {where} {sorted(unknown)}")


def names(items, where, allowed=None):
    need(isinstance(items, list) and items and all(isinstance(s, str) and
         IDENTIFIER.fullmatch(s) for s in items), f"Invalid {where} list")
    need(len(set(items)) == len(items), f"Duplicate entries in {where}")
    if allowed is not None:
        unknown = set(items) - set(allowed)
        need(not unknown, f"Unknown {where} {sorted(unknown)}")
    return items
