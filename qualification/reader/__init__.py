"""Portable, offline HTML view of a verified SHERLOQ diagnostic."""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from string import Template
from tempfile import mkstemp
import json
import os

from lab.codec import load, need
from .model import project

HERE = Path(__file__).resolve().parent


def _digest(text):
    return b64encode(sha256(text.encode("utf-8")).digest()).decode("ascii")


def _script_data(model):
    # A non-executable script is still raw text to the HTML tokenizer.
    encoded = json.dumps(model, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    return encoded.translate({ord(c): f"\\u{ord(c):04x}" for c in "<>&\u2028\u2029"})


def render(doc):
    data = project(doc)
    css = (HERE / "view.css").read_text(encoding="utf-8")
    script = (HERE / "view.js").read_text(encoding="utf-8")
    template = Template((HERE / "view.html").read_text(encoding="utf-8"))
    decisions = {0: "Accepté", 1: "Incident technique", 2: "Résultats à examiner", 3: "Incomplet"}
    return template.substitute(css=css, script=script, css_hash=_digest(css), js_hash=_digest(script),
                               decision=decisions.get(data["stats"]["exitCode"], "En attente"),
                               payload=_script_data(data), **data["stats"])


def write_report(source, destination):
    """Validate first, then publish the whole HTML atomically without replacing a path."""
    target = Path(destination)
    need(target.suffix.lower() in (".html", ".htm"), "Expected HTML destination")
    if target.exists() or target.is_symlink():
        raise FileExistsError
    page = render(load(Path(source))).encode("utf-8")
    fd, staging = mkstemp(prefix=".reader-", dir=target.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(page)
            stream.flush()
            os.fsync(stream.fileno())
        # link fails if another writer created this name while we were rendering.
        os.link(staging, target)
    finally:
        Path(staging).unlink(missing_ok=True)
