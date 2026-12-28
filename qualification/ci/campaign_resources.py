"""Contain the browser process tree, leaving the transport alive on memory pressure."""
from contextlib import contextmanager
import os
from pathlib import Path
import platform
import secrets
import subprocess
import time
from ci.photo_link import require
from ci.gpu_host import visibility

ROOT=Path("/sys/fs/cgroup")


def amount(path):
    if not path.is_file():
        return None
    text=path.read_text().strip()
    return None if text=="max" else int(text)


def fields(path):
    return dict((k,int(v)) for k,v in (line.split() for line in path.read_text().splitlines())) if path.is_file() else {}


def capacity():
    mem=next(line for line in Path("/proc/meminfo").read_text().splitlines() if line.startswith("MemTotal:"))
    # This process remains outside the browser namespace. Sample once per job.
    return dict(gpuBeforeIsolation=visibility(),architecture=platform.machine(),
                cpuCount=os.cpu_count(),allowedCpus=len(os.sched_getaffinity(0)),
                memoryBytes=int(mem.split()[1])*1024,system=platform.freedesktop_os_release()["VERSION_ID"])


def snapshot(base):
    cpu=fields(base/"cpu.stat")
    mem=fields(base/"memory.events")
    quota=(base/"cpu.max").read_text().split() if (base/"cpu.max").is_file() else None
    return dict(memoryLimit=amount(base/"memory.max"),swapLimit=amount(base/"memory.swap.max"),
                cpuQuota=None if not quota or quota[0]=="max" else int(quota[0])/int(quota[1]),
                peakBytes=amount(base/"memory.peak"),currentBytes=amount(base/"memory.current"),
                cpuUsec=cpu.get("usage_usec"),throttledUsec=cpu.get("throttled_usec"),
                oom=mem.get("oom"),oomKills=mem.get("oom_kill"))


def elevated(*args):
    subprocess.run(["/usr/bin/sudo","-n",*map(str,args)],check=True,stdin=subprocess.DEVNULL,
                   stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)


class Meter:
    def __init__(self,row):
        self.row=row
        self.slim=row["arch"]=="slim"
        self.base=ROOT if self.slim else ROOT/("sherloq-"+secrets.token_hex(12))
        self.host=capacity()
        self.cores=sorted(os.sched_getaffinity(0))[:row["cpus"]]
        self.ram=row["memoryMiB"]*2**20 if row["memoryMiB"] else None
        if not self.slim:
            require(self.host["system"] == row["label"].split("-")[1])
            require(not row["cpus"] or len(self.cores)==row["cpus"])
        else:
            require(self.ram is None and row["cpus"] is None)

    def start(self):
        if not self.slim:
            settings={}
            if self.ram:
                settings.update({"memory.max":str(self.ram),"memory.swap.max":"0"})
            if self.row["cpus"]:
                if (self.base/"cpuset.cpus").exists():
                    settings["cpuset.cpus"]=",".join(map(str,self.cores))
                settings["cpu.max"]=f"{len(self.cores)*100000} 100000"
            for key,value in settings.items():
                elevated("/bin/sh","-ec",'printf "%s" "$1" > "$2"',"_",value,self.base/key)
        self.initial=snapshot(self.base)
        # Some kernels omit memory.peak. Never substitute memory.current for the peak.
        require(not self.ram or (self.initial["memoryLimit"]==self.ram and self.initial["swapLimit"]==0))
        require(not self.row["cpus"] or self.initial["cpuQuota"]==len(self.cores))
        self.begin=time.monotonic()

    def wrap(self,cmd):
        # Enter the cgroup before any helper or browser process can fork.
        require(not self.slim and cmd[:2]==["/usr/bin/sudo","-n"])
        return cmd[:2]+["/bin/sh","-ec",'echo $$ > "$1/cgroup.procs"; shift; exec "$@"',"_",
                        str(self.base),"/usr/bin/taskset","-c",",".join(map(str,self.cores))]+cmd[2:]

    def report(self):
        return dict(machine=self.row,host=self.host,scope="container" if self.slim else "browser-tree",
                    affinity=self.cores,start=self.initial,latest=snapshot(self.base),
                    elapsedMs=round((time.monotonic()-self.begin)*1000))


@contextmanager
def meter(row):
    session=Meter(row)
    if not session.slim:
        elevated("/bin/mkdir",session.base)
    try:
        session.start()
        yield session
    finally:
        if not session.slim:
            elevated("/bin/rmdir",session.base)
