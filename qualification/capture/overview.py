"""Vue privée hors ligne. Fournir les mêmes retours dans le même ordre pour --check."""
from __future__ import annotations

import argparse
from base64 import b64encode
from collections import Counter
from hashlib import sha256
from pathlib import Path
import re
from string import Template

from lab.codec import Invalid, encode, need
from . import index, packet


HERE = Path(__file__).parent
LIMIT = 16 * 1024**2
NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,80}\.json(?:\.gz)?")
DEVICE = re.compile(r"con|aux|nul|prn|com[0-9]|lpt[0-9]", re.I)


def _label(path):
    name = Path(path).name
    if NAME.fullmatch(name) and ".." not in name and not DEVICE.fullmatch(name.split(".")[0]):
        return name
    return None


def _page(paths):
    # Keep index.entries as the only packet reader and the authority for relationships.
    paths = list(paths)
    need(paths, "Aucun retour à indexer")
    names = [_label(p) for p in paths]
    repeats = Counter(name.lower() for name in names if name)
    rows = []
    for name, entry in zip(names, index.entries(paths), strict=True):
        rows.append(dict(entry, file=name, ambiguous=bool(name and repeats[name.lower()] > 1)))
    raw = encode(rows)
    need(len(raw) <= LIMIT, "Fractionner la liste des retours")
    data = raw.decode().translate({ord(c):"\\u%04x" % ord(c) for c in "<>&\u2028\u2029"})

    def text(file):
        return (HERE / file).read_text(encoding="utf-8").strip()

    def digest(content):
        return b64encode(sha256(content.encode()).digest()).decode()

    css = text("viewer.css") + "\n" + text("overview.css")
    js = text("overview.js")
    body = Template(text("overview.html.in")).substitute(
        styles=css, script=js, jsHash=digest(js), cssHash=digest(css), entries=data).encode()
    need(len(body) <= LIMIT, "Fractionner la liste des retours")
    return body, sum(not row["verified"] for row in rows)


def render(paths) -> bytes:
    """Render the ordered, compact index. No packet data or parent paths in the document."""
    return _page(paths)[0]


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("files", metavar="FILE", nargs="+", type=Path)
    destination = cli.add_mutually_exclusive_group(required=True)
    destination.add_argument("--out", type=Path, help="Nouveau document autonome .html")
    destination.add_argument("--check", type=Path, help="Comparer au rendu intégral attendu")
    args = cli.parse_args(argv)
    try:
        target = args.out or args.check
        need(target.suffix.lower() == ".html" and not target.is_symlink(), "Destination .html attendue")
        if args.out:
            need(not target.exists(), "Choisir un nouveau document")
        body, unverified = _page(args.files)
        if args.check:
            need(target.is_file() and target.stat().st_size == len(body) and target.read_bytes() == body,
                 "Le document diffère du rendu attendu")
        else:
            packet.publish_new(target, body)
    except (Invalid, OSError) as exc:
        print(encode(dict(error=str(exc) if isinstance(exc, Invalid) else "Lecture ou écriture impossible")).decode())
        return 1
    # A refused packet has its own row. CLI success only attests rendering or byte equality.
    print(encode(dict(files=len(args.files), unverified=unverified, bytes=len(body),
                      sha256=sha256(body).hexdigest())).decode())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
