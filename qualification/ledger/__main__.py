"""Write a new, compact local evidence ledger. Never overwrite an earlier edition."""
import argparse
from pathlib import Path
import sys

from lab.codec import Invalid, encode
from . import build


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    parser.add_argument("files",type=Path,nargs="+")
    parser.add_argument("--out",type=Path,required=True)
    args = parser.parse_args(argv)
    try:
        doc = build(args.files)
        payload = encode(doc)+b"\n"
        with args.out.open("xb") as stream:
            stream.write(payload)
    except Invalid as error:
        print(str(error),file=sys.stderr)
        return 2
    except OSError:
        print("Cannot create the ledger. Choose a new file in an existing writable directory.",file=sys.stderr)
        return 2
    print(encode(doc["summary"]).decode())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
