"""Plan or record against a registered Web edition, preserving the historical catalogue."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from lab.codec import HEX, ROOT, Invalid, encode, json_equal, need
from plans import catalog
from probes.menus import dinolizer
from resources.assets import scratch
from . import __main__ as collect
from .candidate import local_inventory


def declared(pin):
    """Offline reconstruction. The extracted snapshot must match every field on execution."""
    need(isinstance(pin,str) and HEX.fullmatch(pin),"Provide a registered manifest digest")
    current=dinolizer.inventory(pin)
    base=catalog.inventory()
    for key in ("tools","identity","sources","counts","gaps"):
        base[key]=current[key]
    order=[r["id"] for r in base["batch"]]
    position=order.index("ai.text.doctamper")+1
    base["batch"][position:position]=current["addedDeclarations"]
    v3,=[s for s in base["standalone"] if s["operation"]=="m2.trufor-v3"]
    v3["descriptorSha256"]=base["sources"]["trufor-v3/model.json"]["sha256"]
    need(len(base["batch"])==base["counts"]["batch"] and
         base["identity"]["dependency"]==pin,"Inconsistent edition")
    return base


@contextmanager
def registered(pin,*,execute=False):
    """Dedicated CLI process only. Neither scope writes to the registered originals."""
    expected=declared(pin)
    if execute:
        with local_inventory(expected=expected["identity"]["sha256"]) as proof:
            need(json_equal(expected,catalog.inventory()),"Unregistered change in local declarations")
            yield proof
    else:
        historical=catalog.CATALOG
        with tempfile.TemporaryDirectory(dir=scratch(),prefix=".plan-") as work:
            try:
                view=Path(work)/"catalog.json"
                view.write_bytes(encode(expected))
                catalog.CATALOG=view
                yield expected["identity"]
            finally:
                catalog.CATALOG=historical


def installed(pin):
    need(os.environ.get("SHERLOQ_ASSETS"),"Set SHERLOQ_ASSETS to the verified public asset tree")
    dinolizer.verify_sources(pin)


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("--edition",help="Registered dependency SHA-256, defaults to the selected edition")
    cli.add_argument("--installed",action="store_true",help="Verify the configured asset tree")
    cli.add_argument("command",choices=("identity","plan","run"))
    cli.add_argument("options",nargs=argparse.REMAINDER)
    args=cli.parse_args(argv)
    try:
        pin=args.edition or dinolizer.panels.registry()["selected"]
        if args.command=="identity":
            need(not args.options and not args.installed,"Identity reads only the registry")
            print(encode(declared(pin)["identity"]).decode())
            return 0
        if args.installed:
            need(args.command=="run","A plan does not require the product mount")
            installed(pin)
        with registered(pin,execute=args.command=="run"):
            return collect.main([args.command,*args.options])
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,subprocess.SubprocessError) as err:
        print(str(err) if isinstance(err,Invalid) else type(err).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
