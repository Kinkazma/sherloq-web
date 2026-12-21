"""Describe one optional local attachment by its digest. No file names enter the suite."""
from __future__ import annotations

import argparse
from pathlib import Path
import sys
from lab.codec import HEX, Invalid, encode, file_sha, need

CASES={
    "database":("noise.prnu",(".h5",".hdf5"),
                [f"sensor-{scene}-{field}-control" for scene in (1,2) for field in (53,71)]),
    "median":("various.median",(".json",".model"),
              ["lossless-control","lossless-median","coffee-control","coffee-median","cells-control","cells-median"])
}


def suite(key,digest):
    need(key in CASES and isinstance(digest,str) and HEX.fullmatch(digest),"Unknown attachment")
    op,_,ids=CASES[key]
    select=dict(nativePhotos=[op+"-default-1mp"],samples=["lab35-"+name for name in ids],
                nativeAuxiliary={key:digest})
    name="science-"+key
    profile=dict(schema="sherloq.profile/1",name=name,target="chromium",select=select,modes=["cpu"],
                 requirements=dict(axes=["functional","cleanup"]),
                 limits=dict(caseSeconds=180,startupSeconds=60,jobsPerSession=4,reserveSeconds=15))
    return dict(schema="sherloq.suite/1",name=name,steps=[dict(id=key,useInputs=True,profile=profile)])


def main():
    parser=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    options=parser.add_mutually_exclusive_group(required=True)
    for key in CASES:
        options.add_argument("--"+key,type=Path)
    args=vars(parser.parse_args())
    key,path=next((k,p) for k,p in args.items() if p)
    path=path.absolute()
    need(path.resolve()==path and path.is_file() and path.stat().st_size>0 and
         path.suffix.lower() in CASES[key][1],"Missing or unsupported local attachment")
    print(encode(suite(key,file_sha(path))).decode())


if __name__=="__main__":
    try:
        main()
    except (OSError, Invalid):
        sys.exit("Cannot bind this local attachment.")
