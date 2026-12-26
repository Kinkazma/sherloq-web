"""Unprivileged Chromium runs with public fixtures only. No private inputs."""
from contextlib import contextmanager
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
from ci import photo_isolation as base
from ci.photo_link import require


def libraries(env,tmp):
    # The minimal image can lack Chromium's dynamic libraries. Extract only
    # missing dependencies from the signed OS archive into the disposable job.
    binary,=Path(env["PLAYWRIGHT_BROWSERS_PATH"]).glob("chromium_headless_shell-*/*/chrome-headless-shell")
    def missing():
        return b"not found" in subprocess.check_output(["ldd",binary],env=env)
    if not missing():
        return
    root=tmp/"packages"
    for folder in ("lists/partial","deb/partial","local"):
        (root/folder).mkdir(parents=True)
    release=platform.freedesktop_os_release()
    require(release["ID"]=="ubuntu" and release["VERSION_CODENAME"] in ("noble","resolute"))
    source=root/"ubuntu.list"
    source.write_text("deb [signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] "
                      "https://archive.ubuntu.com/ubuntu "+release["VERSION_CODENAME"]+" main universe\n")
    args=["apt-get","-o","Debug::NoLocking=true","-o",f"Dir::Etc::sourcelist={source}",
          "-o","Dir::Etc::sourceparts=-","-o",f"Dir::State::lists={root}/lists",
          "-o",f"Dir::Cache::archives={root}/deb","-o","Dir::Cache::pkgcache=",
          "-o","Dir::Cache::srcpkgcache=","-o","Acquire::Languages=none"]
    def run(cmd):
        subprocess.run(cmd,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
    run(args+["update"])
    run(args+["-y","--no-install-recommends","--download-only","install",
              "libnss3","libatk-bridge2.0-0t64","libxcomposite1","libxdamage1","libxrandr2","libxfixes3",
              "libgbm1","libxkbcommon0","libasound2t64","libpango-1.0-0","libcairo2","fonts-liberation"])
    for archive in (root/"deb").glob("*.deb"):
        run(["dpkg-deb","-x",archive,root/"local"])
    env["LD_LIBRARY_PATH"]=str(root/"local/usr/lib/x86_64-linux-gnu")
    require(not missing())


@contextmanager
def public_browser(env):
    # A separate, non-privileged path. Never used as fallback for VM failures.
    with tempfile.TemporaryDirectory() as home:
        clean=dict(env,HOME=home,TMPDIR=home,LANG="C.UTF-8",PATH=os.environ["PATH"])
        require(not any(k.startswith(("GITHUB_","ACTIONS_","RUNNER_")) for k in clean))
        script=Path(__file__).with_name("campaign_guest.py")
        with subprocess.Popen([sys.executable,"-IB",str(script),"--public"],env=clean,cwd=home,
                              stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
            try:
                require(base.record(proc)=={"kind":"public"})
                yield proc
            finally:
                base.stop(proc)
                proc.stdout.close()
