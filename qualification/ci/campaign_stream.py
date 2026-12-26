"""Append-only text journal. Each gzip member is independently recoverable."""
import gzip
import shutil
import hashlib
import zlib

from ci.photo_link import pack, require, unpack

CHUNK = 30*1024
WIRE = 32768


def paths(root,header):
    yield root/"plan.json"
    yield root/"orders.json"
    for step in header["steps"]:
        yield root/"steps"/step["id"]/"plan.json"
        yield root/"steps"/step["id"]/"events.jsonl"


def remaining(obj):
    """Count only exclusions and final ends, as in capture.packet.finish."""
    from lab.journal import MAX_EVENT
    pending=obj.header["total"]
    for path in paths(obj.root,obj.header):
        if path.name!="events.jsonl" or not path.exists():
            continue
        with path.open("rb") as stream:
            while line:=stream.readline(MAX_EVENT+1):
                require(len(line)<=MAX_EVENT and line.endswith(b"\n"))
                event=unpack(line[:-1])
                if event["kind"]=="skip" or event["kind"]=="end" and event["final"] is True:
                    pending-=1
    require(pending>=0)
    return pending


class Journal:
    def __init__(self,obj,write,send):
        self.files=list(paths(obj.root,obj.header))
        self.offsets=[0]*len(self.files)
        self.indices={step["id"]:i for i,step in enumerate(obj.header["steps"])}
        self.write,self.send=write,send
        self.digest=hashlib.sha256()
        self.total=self.parts=0
        self.active=None

    def flush(self,indices):
        for i in indices:
            path=self.files[i]
            if not path.exists():
                require(self.offsets[i]==0)
                continue
            require(path.is_file() and path.resolve()==path and path.stat().st_size>=self.offsets[i])
            if path.stat().st_size==self.offsets[i]:
                continue
            with path.open("rb") as f:
                f.seek(self.offsets[i])
                while block:=f.read(CHUNK):
                    meta=dict(slot=i,offset=self.offsets[i],length=len(block))
                    chunk=gzip.compress(pack(meta)+b"\n"+block,compresslevel=3,mtime=0)
                    require(len(chunk)<=WIRE)
                    self.write(dict(kind="part",bytes=len(chunk),part=self.parts))
                    self.send(chunk)
                    self.digest.update(chunk)
                    self.total+=len(chunk)
                    self.parts+=1
                    self.offsets[i]+=len(block)

    def notify(self,event):
        if "step" in event:
            if self.active is not None:
                self.flush((self.active,self.active+1))
            self.active=2+2*self.indices[event["step"]]
        if "case" in event or "step" in event or "session" in event:
            self.flush([0,1]+([] if self.active is None else [self.active,self.active+1]))

    def close(self,code,requested,pending):
        self.flush(range(len(self.files)))
        require(self.offsets[0] and self.offsets[1])
        self.write(dict(kind="receipt",bytes=self.total,parts=self.parts,code=code,
                        sha256=self.digest.hexdigest(),requested=requested,
                        pending=pending,settled=requested-pending))


def decode_part(data,*,allow_prefix=False):
    """Read one bounded, nameless gzip member and return any following bytes."""
    require(type(data) is bytes and 0<len(data)<=WIRE)
    header=b"\x1f\x8b\x08\x00\x00\x00\x00\x00"
    require(data[:len(header)]==header[:len(data)])
    decoder=zlib.decompressobj(zlib.MAX_WBITS+16)
    raw=decoder.decompress(data,CHUNK+256)
    require(len(raw)<=CHUNK+128 and not decoder.unconsumed_tail)
    if not decoder.eof and allow_prefix and len(data)<WIRE:
        return None
    require(decoder.eof)
    meta,body=raw.split(b"\n",1)
    info=unpack(meta)
    require(set(info)=={"slot","offset","length"} and all(type(n) is int and n>=0 for n in info.values()))
    require(0<len(body)==info["length"]<=CHUNK)
    return info["slot"],info["offset"],body,decoder.unused_data


def parts(stream,*,allow_prefix=False):
    """Yield the original member and its payload without decompressing it twice."""
    pending=stream.read(WIRE)
    while pending:
        part=decode_part(pending,allow_prefix=allow_prefix)
        if part is None:
            return
        slot,offset,body,tail=part
        yield pending[:len(pending)-len(tail)],slot,offset,body
        pending=tail+stream.read(WIRE-len(tail))


def restore(stream,root,header,*,allow_prefix=False):
    """Only operator-derived paths. Limit each expansion, never the number of parts."""
    files=list(paths(root,header))
    offsets=[0]*len(files)
    count=0
    for _,slot,offset,body in parts(stream,allow_prefix=allow_prefix):
        require(slot<len(files) and offset==offsets[slot])
        if count%32==0:
            require(shutil.disk_usage(root.parent).free > 128*1024**2)
        path=files[slot]
        path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        require(path.resolve()==path)
        with path.open("ab" if offsets[slot] else "xb") as f:
            require(f.tell()==offsets[slot])
            f.write(body)
        offsets[slot]+=len(body)
        count+=1
    return count
