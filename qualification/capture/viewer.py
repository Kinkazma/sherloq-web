"""An offline, private field notebook generated on receipt. Reads text only."""
from __future__ import annotations

import argparse
from base64 import b64encode
from hashlib import sha256
import os
from pathlib import Path
import re
from string import Template
from tempfile import mkstemp

from lab.codec import encode,need
from . import packet
from .receive import rows
from .measures import reading,sessions as observations

HERE=Path(__file__).resolve().parent


def payload(incoming):
    seen=set()
    files=set()
    result=[]
    for path in incoming:
        p=Path(path)
        doc=packet.read(p)
        tag=doc["campaign"]
        need(tag not in seen,"Use one return per campaign")
        seen.add(tag)
        name=p.name if re.fullmatch("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,96}",p.name) else "retour-"+str(len(result)+1)+".json"+(
            ".gz" if p.suffix==".gz" else "")
        need(name not in files,"Choose distinct safe return names")
        files.add(name)
        sessions={}
        steps=[]
        for entry in doc["plan"]["steps"]:
            key=entry["id"]
            stage=doc["stages"][key]
            spec=stage["manifest"]["plan"]
            incidents=[]
            series=observations(stage)
            sessions.update(series)
            for e in stage["events"]:
                if e["kind"] in ("startup-error","shutdown-error","stop"):
                    incidents.append(e)
            steps.append(dict(name=key,build=spec.get("build"),browser=spec["profile"]["target"],
                              harness=spec.get("harness"),sessions=list(series),
                              gpuLaunch=spec["profile"].get("gpuLaunch","default"),
                              requested=entry["jobs"],opened=stage["opened"],events=incidents,
                              targeted=spec.get("targeted"),tail=stage["unfinishedLine"],head=stage["head"]))
        selected=list(rows(doc))
        for row in selected:
            for mode in row["modes"]:
                mode["measurement"]=reading(mode)
        result.append(dict(file=name,renamed=name!=p.name,sha256=doc["sha256"],campaign=tag,
                     driver=doc["plan"].get("collection",{}).get("driver"),plan=doc["plan"]["id"],
                     uiDraw=doc["plan"].get("collection",{}).get("uiDraw"),
                     name=doc["plan"].get("name"),station=doc["plan"].get("collection",{}).get("station"),
                     sessions=sessions,steps=steps,tasks=selected))
    need(result,"Select a return to view")
    return result


def page(body):
    css=(HERE/"viewer.css").read_text(encoding="utf-8").strip()
    js=(HERE/"viewer.js").read_text(encoding="utf-8").strip()
    def digest(s):
        return b64encode(sha256(s.encode()).digest()).decode()
    data=encode(body).decode().translate({ord(c):"\\u%04x"%ord(c) for c in "<>&\u2028\u2029"})
    template=Template((HERE/"viewer.html.in").read_text(encoding="utf-8"))
    return template.substitute(script=js,styles=css,jsHash=digest(js),cssHash=digest(css),reports=data)


def write(target,body):
    target=Path(target)
    need(target.suffix.lower()==".html" and not target.exists() and not target.is_symlink(),
         "Choose a new .html file")
    encoded=page(body).encode()
    need(len(encoded)<=64*1024**2,"Open fewer files in each HTML report")
    fd,temporary=mkstemp(dir=target.parent,prefix=".work-")
    try:
        with os.fdopen(fd,"wb") as stream:
            stream.write(encoded)
            stream.flush()
            os.fsync(stream.fileno())
        os.link(temporary,target)
    finally:
        Path(temporary).unlink(missing_ok=True)
    return dict(bytes=len(encoded),sha256=sha256(encoded).hexdigest(),campaigns=len(body))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("files",type=Path,nargs="+")
    dest=cli.add_mutually_exclusive_group(required=True)
    dest.add_argument("--out",type=Path)
    dest.add_argument("--check",type=Path)
    args=cli.parse_args()
    content=payload(args.files)
    if args.check:
        need(args.check.read_bytes()==page(content).encode(),"Report and inputs differ")
        print("OK",len(content))
    else:
        print(encode(write(args.out,content)).decode())
