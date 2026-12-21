"""No external network in the measurement process. The only application channel is stdio."""
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import threading
import struct

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ci import pressure_session as driver,restore
from ci.photo_link import CONTROL,pack,require,unpack
from ci.photo_inputs import STEPS,receive


class Pipe:
    def read(self):
        message=sys.stdin.buffer.readline(CONTROL+1)
        require(message.endswith(b"\n") and len(message)<=CONTROL)
        return unpack(message[:-1])

    def recv(self,limit):
        size=int.from_bytes(sys.stdin.buffer.read(4),"big")
        require(0<size<=limit)
        data=sys.stdin.buffer.read(size)
        require(len(data)==size)
        return data


def emit(record):
    data=pack(record)
    require(len(data)<CONTROL)
    sys.stdout.buffer.write(data+b"\n")
    sys.stdout.buffer.flush()


def isolated_network():
    # Linux may create inactive tunnel devices when a networking module is loaded.
    # IFF_UP=1, IFF_LOOPBACK=8. Read flags, IPv4 routes and IPv6 routes independently.
    import fcntl
    up=[]
    names=socket.if_nameindex()
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as probe:
        for _,name in names:
            response=fcntl.ioctl(probe,0x8913,struct.pack("256s",name.encode()))
            flags=struct.unpack_from("H",response,16)[0]
            if flags&1:
                up.append(name)
                require(flags&8)
    require(up==["lo"])
    network=Path("/proc/net")
    require(all(line.split()[0]=="lo" for line in (network/"route").read_text().splitlines()[1:] if line.strip()))
    for key in ("ipv6_route","if_inet6"):
        if (network/key).exists():
            require(all(line.split()[-1]=="lo" for line in (network/key).read_text().splitlines() if line.strip()))


def check(step):
    emit(dict(kind="check",step=step))


def confined():
    check("interpreter")
    require(os.getpid()==1)
    require(os.getuid()==os.geteuid()!=0 and not os.getgroups())
    check("identity")
    isolated_network()
    check("network")
    status=dict(line.split(":",1) for line in Path("/proc/self/status").read_text().splitlines() if ":" in line)
    require(int(status["NoNewPrivs"])==1 and int(status["CapEff"],16)==int(status["CapBnd"],16)==0)
    require(not any(k.startswith(("GITHUB_","ACTIONS_","RUNNER_")) for k in os.environ))
    check("capabilities")
    require(not any(Path(p).exists() for p in ("/home","/root","/opt","/var","/.git")))
    for location in ("/app/assets","/app/bin/node","/app/qualification","/app/node_modules","/app/browser"):
        require(os.statvfs(location).f_flag & os.ST_RDONLY)
    check("readonly")
    for target in ("/dev/shm","/tmp","/run"):
        require(any(line.split()[1:3]==[target,"tmpfs"] for line in Path("/proc/self/mounts").read_text().splitlines()))
    check("temporary")


def measure(order,folder,rows,items,env,write):
    plan=restore.selection((1,2))
    home=str(folder)
    child=dict(env,HOME=home,TMPDIR=home,SHERLOQ_INPUTS=str(folder/"inputs.json"),
               XDG_CACHE_HOME=home,XDG_CONFIG_HOME=home,LANG="C.UTF-8")
    good=True
    with subprocess.Popen(["node",str(restore.ROOT/"browser/worker.mjs"),"chromium"],env=child,cwd=home,
          stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
        try:
            ready=driver.device(driver.event(proc),plan.build["dependency"])
            write(dict(kind="ready",**ready))
            require(not ready["failures"])
            for index,row in enumerate(rows):
                slots=STEPS[order][index][1]
                def observe(record):
                    if record["kind"]=="start":
                        record.pop("seeds",None)
                        record["slots"]=list(slots)
                    write(record)
                report=driver.execute(proc,row,index,order,observe)
                # Refuse to use another source as a silent replacement for a missing photo.
                good &= (report["functional"]=="reported" and report["cleanupError"] is None
                         and not report["diagnostics"]["failures"] and not report["failures"]
                         and [o["source"] for o in report["outputs"]]==[items[s]["sha256"] for s in slots]
                         and all(o["images"] and o["images"][0]["samples"] for o in report["outputs"]))
                for slot in slots:
                    if not any(slot in later for _,later in STEPS[order][index+1:]):
                        (folder/f"p{slot}.jpg").unlink()
        finally:
            proc.stdin.close()
            proc.stdout.close()
            rc=proc.wait()
    return bool(good and rc==0)


def on_owner_exit():
    # This process is PID 1 in its private namespace. The kernel reaps the
    # entire namespace on its exit, even if a browser has detached.
    os.read(0,1)
    os._exit(73)


def main():
    os.umask(0o077)
    confined()
    order=sys.argv[1]
    require(order in STEPS or order=="close-check")
    with tempfile.TemporaryDirectory(dir="/dev/shm") as tmp:
        folder=Path(tmp)
        env={k:os.environ[k] for k in ("PATH","SHERLOQ_PLAYWRIGHT","SHERLOQ_ASSETS","PLAYWRIGHT_BROWSERS_PATH")}
        if order=="close-check":
            check("driver")
            # Start the real browser without data and check shutdown before admission.
            env.update(HOME=tmp,TMPDIR=tmp,LANG="C.UTF-8")
            child=subprocess.Popen(["node",str(restore.ROOT/"browser/worker.mjs"),"chromium"],
                cwd=tmp,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
            require(driver.event(child).get("type")=="ready")
            check("browser")
            emit({"kind":"isolated"})
            on_owner_exit()
        emit({"kind":"isolated"})
        rows,items=receive(Pipe(),folder,order)
        threading.Thread(target=on_owner_exit,daemon=True).start()
        emit({"kind":"received"})
        ok=measure(order,folder,rows,items,env,emit)
    emit(dict(kind="closed",complete=ok))
    return 0 if ok else 1


if __name__=="__main__":
    sys.exit(main())
