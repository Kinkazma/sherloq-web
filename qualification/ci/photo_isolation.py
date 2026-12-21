"""Start only the browser side in a throwaway Linux namespace, without inherited credentials."""
import os
from pathlib import Path
import shutil
import threading
from hashlib import sha256
import subprocess
from contextlib import contextmanager
from ci.photo_link import require,CONTROL,unpack
from ci.photo_inputs import STEPS

# The privileged setup has fixed arguments. No value becomes shell source.
ISOLATOR="268bb73ac8ffc13f2afa795289d0507e99d87738648e70354eedde510d7bffd6"
CHECKS=("namespace","loopback","system","devices","mounts","dependencies","interpreter",
        "identity","network","capabilities","readonly","temporary","driver","browser")


def stop(proc):
    if proc.poll() is None:
        try:proc.stdin.close()
        except BrokenPipeError:pass
        try:proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=4)


@contextmanager
def watch(proc,ws):
    # WebSocket keepalives run independently of the calculation. A long computation
    # with a live channel has no elapsed-time cutoff.
    finished=threading.Event()
    def observe():
        while not finished.wait(.5):
            if ws.state.name!="OPEN":
                stop(proc)
                return
    worker=threading.Thread(target=observe)
    worker.start()
    try:
        yield
    finally:
        finished.set()
        worker.join()


def record(proc):
    line=proc.stdout.readline(CONTROL+1)
    require(line.endswith(b"\n") and len(line)<=CONTROL)
    return unpack(line[:-1])


@contextmanager
def sandbox(assets,order):
    require((order in STEPS or order=="close-check") and os.getuid()!=0 and os.getgid()!=0)
    node=Path(shutil.which("node")).resolve(strict=True)
    setup=Path(__file__).with_name("photo_namespace.sh").read_bytes()
    require(sha256(setup).hexdigest()==ISOLATOR)
    modules=Path(assets["SHERLOQ_PLAYWRIGHT"]).parents[1]
    env={"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C.UTF-8"}
    cmd=["/usr/bin/sudo","-n","/usr/bin/unshare","--net","--ipc","--fork","--pid","--mount",
         "--mount-proc","--kill-child","--propagation","private","/bin/sh","-c",setup.decode(),"isolated",
         str(os.getuid()),str(os.getgid()),str(node),str(Path(__file__).resolve().parents[1]),
         str(modules),assets["PLAYWRIGHT_BROWSERS_PATH"],assets["SHERLOQ_ASSETS"],order]
    with subprocess.Popen(cmd,cwd="/",env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL,close_fds=True) as proc:
        try:
            # Only fixed labels from the empty control process can be exposed.
            for step in (CHECKS if order=="close-check" else CHECKS[:-2]):
                require(record(proc)=={"kind":"check","step":step})
                if order=="close-check":
                    print("Control-"+step,flush=True)
            require(record(proc)=={"kind":"isolated"})
            yield proc
        finally:
            stop(proc)
            try:proc.stdin.close()
            except BrokenPipeError:pass
            proc.stdout.close()


def verify_disconnect(assets):
    with sandbox(assets,"close-check") as proc:
        children={}
        for path in Path("/proc").glob("[0-9]*/stat"):
            try:parent=int(path.read_bytes().rsplit(b") ",1)[1].split()[1])
            except (OSError,ValueError,IndexError):continue
            children.setdefault(parent,[]).append(int(path.parent.name))
        family=[proc.pid]
        for parent in family:
            family.extend(children.get(parent,()))
        require(len(family)>=6)
        print("Control-processes",flush=True)
        stop(proc)
        require(proc.returncode==73)
        print("Control-exit",flush=True)
        require(not any((Path("/proc")/str(pid)).exists() for pid in family))
