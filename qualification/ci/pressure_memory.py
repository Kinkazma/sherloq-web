"""Read proportional resident memory for the one owned driver tree on Linux."""
from pathlib import Path
from threading import Event, Thread


def kib(path,key):
    try:
        with path.open() as stream:
            for line in stream:
                if line.startswith(key+":"):
                    words=line.split()
                    if len(words)==3 and words[2]=="kB":
                        return int(words[1])*1024
    except (OSError,ValueError):
        pass
    return None


def usage(pid,proc=Path("/proc")):
    # Browser workers may be created from other threads or in their own session.
    # Walk PPIDs, not process names, and never include unrelated runner services.
    if not (proc/str(pid)/"status").exists():
        return {}
    children={}
    for path in proc.glob("[0-9]*/stat"):
        try:
            fields=path.read_bytes().rsplit(b") ",1)[1].split()
            children.setdefault(int(fields[1]),[]).append(int(path.parent.name))
        except (OSError,ValueError,IndexError):
            continue
    seen=set()
    todo=[pid]
    total=read=0
    while todo:
        current=todo.pop()
        if current in seen:
            continue
        seen.add(current)
        todo.extend(children.get(current,()))
        value=kib(proc/str(current)/"smaps_rollup","Pss")
        if value is not None:
            total+=value
            read+=1
    return dict(processes=len(seen),measured=read,pssBytes=total if read else None,
                availableBytes=kib(proc/"meminfo","MemAvailable"))


class Sampler:
    """One bounded summary. Null means unobservable, never zero."""
    def __init__(self,pid):
        self.pid=pid
        self.stop=Event()
        self.samples=0
        self.partial=0
        self.peak=None
        self.low=None

    def sample(self):
        x=usage(self.pid)
        if x:
            self.samples+=1
            if x["measured"]!=x["processes"]:
                self.partial+=1
            if x["pssBytes"] is not None and (not self.peak or x["pssBytes"]>self.peak["pssBytes"]):
                self.peak=x
            if x["availableBytes"] is not None:
                self.low=min(x["availableBytes"],self.low) if self.low is not None else x["availableBytes"]
        return x

    def run(self):
        while not self.stop.wait(.5):
            self.sample()

    def __enter__(self):
        self.before=self.sample()
        self.thread=Thread(target=self.run,daemon=True)
        self.thread.start()
        return self

    def __exit__(self,*_):
        self.stop.set()
        self.thread.join()
        after=self.sample()
        self.report=dict(samples=self.samples,partial=self.partial,peak=self.peak,before=self.before,
                         after=after,minAvailableBytes=self.low)
