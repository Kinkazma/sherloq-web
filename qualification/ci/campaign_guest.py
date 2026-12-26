"""Private, unprivileged campaign recorder inside the disposable namespace."""
import hashlib

# The isolated Ubuntu 22.04 interpreter is Python 3.10.
if not hasattr(hashlib,"file_digest"):
    def file_digest(stream,algorithm):
        result=hashlib.new(algorithm)
        while chunk:=stream.read(1024*1024):
            result.update(chunk)
        return result
    hashlib.file_digest=file_digest
import io
import os
from pathlib import Path
import sys
import tempfile
import threading

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import port
from ci.campaign_stream import Journal, remaining
from ci.campaign_plan import compile_order, identity, materials
from ci.photo_link import require
from ci.photo_measure import Pipe, emit, confined, on_owner_exit

BLOCK = 32768
MAX_INPUT = 200*1024**2



def receive_inputs(source, expected, folder):
    total = 0
    inputs = {}
    for key, spec in expected.items():
        doc = source.read()
        size = doc["bytes"]
        require(set(doc) == {"bytes"} and type(size) is int and 0 < size <= MAX_INPUT-total)
        require(spec["size"] in (None, size))
        total += size
        path = folder/("source-"+str(len(inputs))+{"database":".h5","median":".json"}.get(key,".bin"))
        digest = hashlib.sha256()
        with path.open("xb") as f:
            remaining = size
            while remaining:
                chunk = source.recv(min(BLOCK,remaining))
                require(0 < len(chunk) <= min(BLOCK,remaining))
                digest.update(chunk)
                f.write(chunk)
                remaining -= len(chunk)
        require(digest.hexdigest() == spec["sha256"])
        inputs[key] = path
    return inputs


def attach(inputs):
    # Keep the original panel reader's shape, byte count and hash checks.
    # stdin remains dedicated to owner disconnect detection.
    if not inputs:
        return
    os.environ["SHERLOQ_PANEL_PIPE"] = "1"
    for key, var in port.panels.ATTACHMENTS.items():
        if key in inputs:
            os.environ[var] = str(inputs[key])
    def local(row,reader,writer,remaining,*,digest):
        remaining()
        with inputs[row["sample"]].open("rb") as f:
            return port.panels.from_pipe(row,f,io.BytesIO(),digest=digest)
    port.from_pipe = local


def reserve(args,obj):
    if args.min_free_mib is not None:
        return args.min_free_mib
    return max(p.profile["limits"]["minFreeMiB"] for p in obj.plans.values())


def check_dependency(detail):
    # The product has exhausted its retries and is waiting for someone to
    # click Resume. This isolated job has no such operator. A 404 alone,
    # a slow transfer, a GPU reservation or a heartbeat is not this signal.
    if (detail.get("phase")=="dependency-wait" and type(detail.get("pending")) is int
            and detail["pending"]>0):
        from lab.runtime import Fault
        raise Fault("HARNESS_ERROR","dependency-needs-resume",
                    "The isolated browser requested interactive recovery for a dependency")


def execute(args,obj,folder,write,send,*,public=False):
    journal = Journal(obj,write,send)
    class Streaming(obj.coordinator):
        def _progress(self,job,attempt,watch,detail,current):
            super()._progress(job,attempt,watch,detail,current)
            if "documentPart" in detail:
                journal.notify({"session":True})
            check_dependency(detail)

        def _clock_sample(self,watch,elapsed):
            super()._clock_sample(watch,elapsed)
            journal.notify({"session":True})
    obj.coordinator = Streaming
    try:
        # Standard VMs write in private tmpfs. The public recorder writes
        # to a disk-backed temporary directory and must keep its reserve.
        result = obj.execute(wait=args.wait,max_jobs=args.max_jobs,max_seconds=args.max_seconds,
            expected=args.expect_plan or obj.header["id"],notify=journal.notify,
            min_free_mib=reserve(args,obj) if public else 0,
            max_bytes=args.max_bytes or (args.max_space_mib and args.max_space_mib*2**20))
    except Exception:
        result = dict(exitCode=1)
    code = result["exitCode"]
    # A limit can stop a step before the recorder publishes its summary.
    # Only reread the committed events when the summary is unavailable.
    pending=result["pending"] if "pending" in result else remaining(obj)
    journal.close(code,obj.header["total"],pending)
    return code


def main():
    os.umask(0o077)
    public=sys.argv[1:]==["--public"]
    if public:
        from lab import runtime
        runtime.ENV_KEYS.add("LD_LIBRARY_PATH")
        require(not any(k.startswith(("GITHUB_","ACTIONS_","RUNNER_")) for k in os.environ))
    else:
        confined()
    emit(dict(kind="public" if public else "isolated"))
    with tempfile.TemporaryDirectory(dir=None if public else "/dev/shm") as home:
        os.chdir(home)
        os.environ.update(HOME=home,TMPDIR=home,XDG_CACHE_HOME=home,XDG_CONFIG_HOME=home,LANG="C.UTF-8")
        folder = Path(home)
        source = Pipe()
        order = source.read()
        require(not public or not {"album","documents"}.intersection(order))
        args,obj = compile_order(order,folder/"work")
        if public:
            from ci.campaign_fleet import slim_check
            slim_check(order,materials(obj))
        emit(dict(kind="plan",id=identity(order,obj),cpus=len(os.sched_getaffinity(0))))
        inputs = receive_inputs(source,materials(obj),folder)
        album=getattr(obj,"private_album",None)
        docs = getattr(obj,"private_documents",None)
        if album:
            album.install(folder,inputs)
        elif not docs:
            attach(inputs)
        threading.Thread(target=on_owner_exit,daemon=True).start()
        def send(data):
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
        if docs:
            with docs.bind(folder,inputs):
                return execute(args,obj,folder,emit,send)
        if album:
            with album.bind(folder):
                return execute(args,obj,folder,emit,send)
        return execute(args,obj,folder,emit,send,public=public)


if __name__ == "__main__":
    sys.exit(main())
