"""Rebuild a candidate's catalogue privately and replay a fixed receiver selection.

Only SHERLOQ_ASSETS supplied by the local operator can select executable
product modules. A selection file is data, never a set of asset paths.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

from lab.codec import HEX,ROOT,Invalid,encode,load,need
from lab.runtime import worker_env
from plans import catalog
from resources.assets import scratch
from . import __main__ as collect,selection


@contextmanager
def local_inventory(*,expected=None,work=None):
    """Use only inside a dedicated CLI process. The original catalogue stays on disk."""
    need(expected is None or HEX.fullmatch(expected),"Invalid candidate fingerprint")
    paths=os.environ.get("SHERLOQ_ASSETS","").split(os.pathsep)
    need(all(Path(p).is_absolute() and Path(p).is_dir() for p in paths),
         "Set trusted local SHERLOQ_ASSETS directories")
    source=catalog.CATALOG
    baseline=catalog.inventory()
    with tempfile.TemporaryDirectory(dir=work or scratch(),prefix=".work-candidate-") as directory:
        script=Path(directory)/"extract.mjs"
        shutil.copyfile(ROOT/"plans"/script.name,script)
        result=subprocess.run(["node",str(script),"--write"],cwd=directory,env=worker_env(None),
                              stdin=subprocess.DEVNULL,capture_output=True,timeout=60)
        need(result.returncode==0,"Local candidate catalogue extraction failed")
        try:
            catalog.CATALOG=script.with_name("catalog.json")
            actual=catalog.inventory()
            identity=actual["identity"]["sha256"]
            need(expected is None or expected==identity,"Unexpected candidate build")
            # Leave changed methods visible. selection.bind verifies each
            # targeted job against the request in its originating return.
            files=set(baseline["sources"])|set(actual["sources"])
            changed=sorted(k for k in files if baseline["sources"].get(k)!=actual["sources"].get(k))
            yield dict(build=identity,baseline=baseline["identity"]["sha256"],
                       changedDirectFiles=changed,read=actual["identity"]["sourceCount"])
        finally:
            catalog.CATALOG=source


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    parser.add_argument("--expect-build")
    parser.add_argument("command",choices=["identity","plan","run"])
    parser.add_argument("options",nargs=argparse.REMAINDER)
    args=parser.parse_args(argv)
    try:
        if args.command=="identity":
            need(not args.options,"Identity needs no run order")
        else:
            call=collect.arguments([args.command,*args.options])
            path=Path(call.suite)
            need(path.is_file() and path.stat().st_size<=1024**2,"Use one local selection file")
            chosen=load(path)
            need(chosen.get("schema")==selection.SCHEMA and chosen.get("candidate") is True
                 and selection.digest(chosen)==chosen.get("sha256"),"Use a sealed candidate selection")
            if args.command=="run":
                need(args.expect_build,"Supply the candidate identity printed by identity")
        with local_inventory(expected=args.expect_build) as model:
            if args.command=="identity":
                print(encode(model).decode())
                return 0
            return collect.main([args.command,*args.options])
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,subprocess.SubprocessError) as exc:
        print(str(exc) if isinstance(exc,Invalid) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
