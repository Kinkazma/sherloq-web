"""Optional working-set limit for a recording, independent of all time limits.

Account for file contents under the private campaign directory plus the
requested return. Temporary browser profiles belong to the separate volume
reserve. The common scheduler calls these hooks under its exclusive lock.
"""
from __future__ import annotations

from pathlib import Path
import os
import shutil
import stat

from lab.codec import atomic,encode,need


class Full(Exception):
    """Stop before a write. The preceding journal prefix remains recoverable."""


def contents(folder):
    """Do not follow links out of the recording or open stored documents."""
    total=0
    with os.scandir(folder) as entries:
        for item in entries:
            info=item.stat(follow_symlinks=False)
            if stat.S_ISDIR(info.st_mode):
                total+=contents(item.path)
            elif stat.S_ISREG(info.st_mode):
                total+=info.st_size
            else:
                need(False,"Unexpected entry in recording")
    return total


class Space:
    def __init__(self,root,limit=None,floor=None,stages=1):
        need(limit is None or type(limit) is int and limit>0,"Invalid recording budget")
        need(floor is None or type(floor) is int and floor>=0,"Invalid free space reserve")
        self.root=Path(root)
        self.limit=limit
        self.floor=floor
        self.used=0
        # Keep room to record interruption, close, stop, and publish progress.
        # This is not the expected size of an answer or a promise to retain it.
        self.trailer=8192+1024*stages
        self.admission=8192
        self.active_bytes=0

    def start(self):
        if self.limit is not None:
            self.used=contents(self.root)
        # A second call may just read a finished recording and reuse the file.
        if not (self.root/"orders.json").exists() and (reason:=self.reason()):
            raise Full(reason)

    def has(self,count):
        return self.limit is None or self.used+count<=self.limit

    def disk(self,fallback=0,amount=0):
        minimum=fallback if self.floor is None else self.floor
        return not minimum or shutil.disk_usage(self.root).free>=minimum+amount

    def reason(self):
        if not self.has(self.trailer+self.admission):
            return "space-limit"
        if not self.disk():
            return "disk-guard"
        return None

    def put(self,path,doc,*,progress=False):
        data=encode(doc)+b"\n"
        need(not path.is_symlink(),"Unexpected output link")
        previous=path.stat().st_size if path.exists() else 0
        if previous==len(data) and path.read_bytes()==data:
            return
        if not self.has(len(data)+(0 if progress else self.trailer)):
            raise Full("space-limit")
        if not self.disk(amount=len(data)):
            raise Full("disk-guard")
        atomic(path,data)
        self.used+=len(data)-previous

    def admit_event(self,state,event,size):
        if self.limit is None and not self.floor:
            return
        kind=event["kind"]
        trailer=kind in ("closed","shutdown-error","stop","page-ack") or (
            kind=="end" and event.get("status")=="INTERRUPTED")
        amount=size+(0 if trailer else self.trailer)
        reason="space-limit" if not self.has(amount) else None if self.disk(amount=amount) else "disk-guard"
        if reason:
            if not trailer:
                # The event was never committed or acknowledged. Record its
                # size and fingerprint and leave the task pending for replay.
                if state.active:
                    error=dict(stage=event.get("phase",state.active["phase"]),code=reason,
                               omittedKind=kind,omittedBytes=size,omittedSha256=event["sha256"])
                    state.finish(dict(status="INTERRUPTED",error=error),
                                 event.get("elapsed",state.active["elapsed"]),error["stage"],False)
                state.append("stop",reason=reason)
            raise Full(reason)
        self.used+=size
        if kind=="start":
            self.active_bytes=0
        if kind in ("start","checkpoint","pulse","end"):
            self.active_bytes+=size
        if kind=="end":
            # Use the preceding measurement for the next admission only.
            self.admission=max(8192,self.active_bytes)

    def remaining(self):
        return None if self.limit is None else max(0,self.limit-contents(self.root))
