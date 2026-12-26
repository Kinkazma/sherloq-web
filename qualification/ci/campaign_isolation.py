"""Use the pinned photo namespace, changing only the unprivileged entry point."""
from contextlib import contextmanager
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess

from ci import photo_isolation as base
from ci.photo_link import require


def setup():
    original = Path(base.__file__).with_name("photo_namespace.sh").read_bytes()
    require(sha256(original).hexdigest() == base.ISOLATOR)
    src = "/app/qualification/ci/photo_measure.py"
    require(original.decode().count(src) == 1)
    return original.decode().replace(src,"/app/qualification/ci/campaign_guest.py")


@contextmanager
def sandbox(assets,meter=None):
    require(os.getuid() != 0 and os.getgid() != 0)
    node = Path(shutil.which("node")).resolve(strict=True)
    env = {"PATH":"/usr/sbin:/usr/bin:/sbin:/bin","LANG":"C.UTF-8"}
    cmd = ["/usr/bin/sudo","-n","/usr/bin/unshare","--net","--ipc","--fork","--pid","--mount",
           "--mount-proc","--kill-child","--propagation","private","/bin/sh","-c",setup(),"isolated",
           str(os.getuid()),str(os.getgid()),str(node),str(Path(__file__).resolve().parents[1]),
           str(Path(assets["SHERLOQ_PLAYWRIGHT"]).parents[1]),assets["PLAYWRIGHT_BROWSERS_PATH"],
           assets["SHERLOQ_ASSETS"],"campaign"]
    if meter is not None:
        cmd = meter.wrap(cmd)
    with subprocess.Popen(cmd,cwd="/",env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL,close_fds=True) as proc:
        try:
            for step in base.CHECKS[:-2]:
                require(base.record(proc) == {"kind":"check","step":step})
            require(base.record(proc) == {"kind":"isolated"})
            yield proc
        finally:
            base.stop(proc)
            proc.stdout.close()
            try:
                proc.stdin.close()
            except BrokenPipeError:
                pass
