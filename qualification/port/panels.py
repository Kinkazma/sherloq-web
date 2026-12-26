"""Bindings for pinned native input sets. Only scheduled samples are read."""
from base64 import b64encode
from hashlib import sha256
import os
import queue
import select
import threading
from lab.codec import ROOT, file_sha, load, need
from lab.suite import SAFE
from . import album

PANEL=ROOT/"photos"/"inputs.json"
PANEL_HASH="12d817136e67df6d7b57e6d3e013dd65359e8cb07b21017c4cf1fb1478d76589"
SCIENCE=PANEL.parent/"panels"/"inputs.json"
SCIENCE_HASH="d824b01fd566951cdbbccf00847d8c832af82755bb77caa1bc0c0f3982161fd4"
ANNOTATIONS_HASH="32a99f7bcf15345c2c86c0d74b6b83dab34939b35e04ada9afae7df2365ec237"
PAIRS=SCIENCE.with_name("paired-inputs.json")
PAIRS_HASH="40c3f4adc3293dda30f6b1fd3fbfba9a1b504080bd97a8388326bac6c7d4ca48"
PAIRS_LABELS="df10f80f36dd097bf95035a0317dc0b26bca219c4b0beeda6f5b8245d8f180ee"
REQUEST=b"SHERLOQ-PANEL-1 "
ATTACHMENTS={"database":"SHERLOQ_PANEL_DATABASE","median":"SHERLOQ_PANEL_MEDIAN"}


def local_attachment(binding,env):
    """Choose one local path. The worker verifies its bytes against the job's digest."""
    need(isinstance(binding,dict) and len(binding)==1 and set(binding)<=ATTACHMENTS.keys(),
         "Expected one registered attachment")
    key=ATTACHMENTS[next(iter(binding))]
    path=env.get(key,env.get("SHERLOQ_PANEL_AUXILIARY"))
    return path if path and os.path.isabs(path) else None


def binding(profile):
    if isinstance(profile,str):
        need(SAFE.fullmatch(profile),"Invalid profile name")
        profile=load(ROOT/"profiles"/(profile+".json"))
    need(isinstance(profile,dict) and isinstance(profile.get("select"),dict),"Expected a panel selection")
    ids=profile["select"].get("samples",[])
    need(isinstance(ids,list) and all(isinstance(s,str) for s in ids),"Invalid sample selection")
    if any(s.startswith("album-") for s in ids):
        digest=album.selected(ids)
        need(digest is not None,"No active album")
        return digest
    if any(s.startswith("lab35-mr-") for s in ids):
        need(all(s.startswith("lab35-mr-") for s in ids),"Choose one registered manifest per suite")
        return PAIRS_HASH
    if any(s.startswith("lab35-") for s in ids):
        need(all(s.startswith("lab35-") for s in ids),"Choose one registered manifest per suite")
        return SCIENCE_HASH
    return PANEL_HASH


def manifest(digest):
    if album.active(digest):
        return album.manifest(digest)
    if digest is None:
        return None
    need(digest in (PANEL_HASH,SCIENCE_HASH,PAIRS_HASH),"Unexpected panel")
    path={PANEL_HASH:PANEL,SCIENCE_HASH:SCIENCE,PAIRS_HASH:PAIRS}[digest]
    need(path.resolve()==path and path.is_file() and path.stat().st_size<16384 and
         file_sha(path)==digest,"Unexpected photographic panel")
    return path


def suite_manifest(raw):
    digests={binding(step.get("profile")) for step in raw["steps"] if step.get("useInputs")}
    need(len(digests)<=1,"Choose one registered manifest per suite")
    return manifest(next(iter(digests),None))


def annotations(digest=SCIENCE_HASH):
    need(digest in (SCIENCE_HASH,PAIRS_HASH),"Unknown annotations")
    name,checksum=("paired.json",PAIRS_LABELS) if digest==PAIRS_HASH else ("regions.json",ANNOTATIONS_HASH)
    path=SCIENCE.with_name(name)
    need(path.resolve()==path and path.stat().st_size<100_000 and file_sha(path)==checksum,
         "Unbound panel annotations")
    data=load(path)
    need(data["manifestSha256"]==digest,"Unbound panel version")
    return {entry["id"]:entry for entry in data["annotations"]}


def _receive(fd,size,remaining):
    """Keep campaign cancellation responsive even when the external sender stops."""
    remaining()
    if os.name=="posix":
        # A detached reader on a cancelled pipe could consume the next request.
        data=bytearray()
        try:
            while len(data)<size:
                remaining()
                if not select.select([fd],[],[],.25)[0]:
                    continue
                block=os.read(fd,size-len(data))
                if not block:
                    break
                data.extend(block)
            return data
        except BaseException:
            data[:]=bytes(len(data))
            raise
    # Windows select() can await sockets only.
    ready=queue.Queue(maxsize=1)
    def receive():
        try:
            data=bytearray()
            while len(data)<size:
                block=os.read(fd,size-len(data))
                if not block:
                    break
                data.extend(block)
            ready.put(data)
        except OSError:
            ready.put(None)
    threading.Thread(target=receive,daemon=True,name="panel-input").start()
    while True:
        remaining()
        try:
            return ready.get(timeout=.25)
        except queue.Empty:
            continue


def from_pipe(row,reader,writer,remaining=None,*,digest=SCIENCE_HASH):
    """Only the registered id is emitted. A pipe must return exactly the pinned bytes."""
    meta=annotations(digest).get(row.get("sample"))
    need(meta and row.get("inputHashes")==[meta["sha256"]] and
         row.get("native")==[meta["width"],meta["height"]] and
         0<meta["bytes"]<=700_000,"Unregistered input")
    writer.write(REQUEST+meta["id"].encode("ascii")+b"\n")
    writer.flush()
    data=_receive(reader.fileno(),meta["bytes"],remaining) if remaining else reader.read(meta["bytes"])
    try:
        need(data and len(data)==meta["bytes"] and sha256(data).hexdigest()==meta["sha256"],"Invalid panel stream")
        return b64encode(data).decode("ascii")
    finally:
        if isinstance(data,bytearray):
            data[:]=bytes(len(data))
            data.clear()
