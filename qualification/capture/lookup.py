"""Private, after receipt. Resolve hashed public asset names against a trusted local build."""
from __future__ import annotations

import argparse
from hashlib import sha256
import os
from pathlib import Path
import sys

from lab.codec import HEX,Invalid,encode,need
from resources.assets import locate,relative_name,roots
from . import packet
from .receive import http_signal,rows

REQUEST_CODES={
    "aborted":{"ERR_ABORTED","NS_BINDING_ABORTED","CANCELLED"},
    "request":{"unknown",
               *("ERR_"+v for v in ("FAILED BLOCKED_BY_CLIENT BLOCKED_BY_RESPONSE INTERNET_DISCONNECTED "
                "NETWORK_CHANGED CONNECTION_CLOSED CONNECTION_REFUSED CONNECTION_RESET HTTP_RESPONSE_CODE_FAILURE "
                "INSUFFICIENT_RESOURCES TIMED_OUT FILE_NOT_FOUND INVALID_RESPONSE").split()),
               *("NS_ERROR_"+v for v in "FAILURE NET_RESET NET_TIMEOUT CONNECTION_REFUSED DOM_BAD_URI".split())},
}

def _references(measurement,guard):
    trace=guard.get("trace")
    events=trace.get("events") if isinstance(trace,dict) else None
    if isinstance(events,list):
        for event in events:
            if not isinstance(event,dict):
                continue
            code=event.get("code")
            if http_signal(event) or (event.get("kind")=="manifest" and type(code) is int and 200<=code<300):
                yield event.get("assetPathSha256"),dict(kind="response",code=code)
            elif (event.get("kind") in ("aborted","request") and isinstance(code,str)
                  and code in REQUEST_CODES[event["kind"]]):
                detail=dict(kind=event["kind"],code=code)
                status=event.get("status")
                if type(status) is int and 100<=status<600:
                    detail["status"]=status
                yield event.get("assetPathSha256"),detail
    follow=measurement.get("follow")
    failure=follow.get("failure") if isinstance(follow,dict) else None
    chain=failure.get("chain") if isinstance(failure,dict) else None
    for level,cause in enumerate(chain[:3] if isinstance(chain,list) else []):
        frames=cause.get("frames") if isinstance(cause,dict) else None
        for frame in (frames[:3] if isinstance(frames,list) else []):
            if not isinstance(frame,dict):
                continue
            line,column=frame.get("line"),frame.get("column")
            if all(type(v) is int and 0<=v<10**8 for v in (line,column)):
                yield frame.get("assetPathSha256"),dict(kind="frame",cause=level,line=line,column=column)


def references(doc):
    for row in rows(doc):
        for mode in row["modes"]:
            for seen in [*mode["previous"],mode]:
                w=(seen.get("output") or {}).get("witness")
                if not isinstance(w,dict):
                    continue
                measurement,guard=w.get("measurement"),w.get("guard")
                for digest,entry in _references(measurement if isinstance(measurement,dict) else {},
                                                guard if isinstance(guard,dict) else {}):
                    if isinstance(digest,str) and HEX.fullmatch(digest):
                        yield dict(entry,task=row["request"]["id"],attempt=seen.get("attempt"),assetPathSha256=digest)


def public_tree(bases):
    # No URL, directory, glob or filename comes from the packet. Neither model
    # bytes nor source texts are opened. Ignore links to entire directory trees.
    for root in bases:
        for folder,dirs,files in os.walk(root,followlinks=False):
            def public(name):
                return not name.startswith((".","private-")) and name not in ("private","node_modules")
            dirs[:]=[d for d in dirs if public(d) and not (Path(folder)/d).is_symlink()]
            for item in files:
                if public(item):
                    name=(Path(folder)/item).relative_to(root).as_posix()
                    try:
                        yield relative_name(name)
                    except Invalid:
                        continue


def resolve(items,candidates,bases=()):
    missing={e["assetPathSha256"] for e in items}
    found={}
    for name in candidates:
        key=sha256(relative_name(name).encode()).hexdigest()
        if key in missing:
            info=dict(name=name)
            if bases:
                path,layer=locate(bases,name)
                info.update(resolution="present" if isinstance(path,Path) else path,layer=layer)
            found[key]=info
            missing.remove(key)
            if not missing:
                break
    return [dict(e,**found.get(e["assetPathSha256"],dict(name=None))) for e in items]


def main(argv=None):
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("file",type=Path)
    selection=cli.add_mutually_exclusive_group(required=True)
    selection.add_argument("--public",action="append",help="Match an explicit public relative name. Repeatable")
    selection.add_argument("--tree",action="store_true",help="Read names in local SHERLOQ_ASSETS directories")
    args=cli.parse_args(argv)
    try:
        doc=packet.read(args.file)
        items=list(references(doc))
        bases=roots() if args.tree else ()
        candidates=public_tree(bases) if bases else args.public
        values=resolve(items,candidates,bases) if items else []
        print(encode(dict(packet=doc["sha256"],references=values,
                          unresolved=sum(e["name"] is None for e in values))).decode())
        return 0
    except (ValueError,OSError,TypeError,KeyError,AttributeError) as e:
        print(str(e) if isinstance(e,Invalid) else "Cannot read local list",file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
