"""Fixed paired CPU load order for the public Chromium qualification runner."""
from pathlib import Path
import hashlib
import os
import platform
import re
import shutil
import subprocess
import sys
import time

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ci import pressure_assets,pressure_session,restore
from lab.codec import encode,need,sha

HOSTS={("ubuntu-24.04","X64","x86_64"):"linux-x64",
       ("ubuntu-24.04-arm","ARM64","aarch64"):"linux-arm64"}
ORDER="pressure-10-30"
SCHEMA="sherloq.public-pressure/1"


def identity(env,system,machine,plan):
    arch=HOSTS.get((env["RUNNER_LABEL"],env["RUNNER_ARCH"],machine))
    need(arch and env["RUNNER_ENVIRONMENT"]=="github-hosted" and system==env["RUNNER_OS"]=="Linux" and
         env["GITHUB_REPOSITORY"]=="Kinkazma/sherloq-web" and env["GITHUB_REF"]=="refs/heads/main" and
         env["GITHUB_EVENT_NAME"]=="workflow_dispatch" and env["ORDER"]==ORDER,"Wrong runner")
    rev,run,attempt=(env["GITHUB_"+k] for k in ("SHA","RUN_ID","RUN_ATTEMPT"))
    need(re.fullmatch("[0-9a-f]{40}",rev) and all(re.fullmatch("[1-9][0-9]{0,20}",v)
         for v in (run,attempt)),"Run identity")
    need(all(re.fullmatch("[0-9a-f]{64}",plan.build[k]) for k in ("sha256","dependency")),"Build")
    return dict(schema=SCHEMA,order=ORDER,revision=rev,run=run,attempt=attempt,architecture=arch,
        station=sha([rev,run,attempt,ORDER,arch])[:32],catalogue=plan.build["sha256"],
        manifest=plan.build["dependency"],target="chromium",requested="cpu")


class Journal:
    # Only the numeric projections and constants constructed in this module and
    # pressure_session may enter the public directory. Never mirror raw stdout.
    def __init__(self,tmp):
        self.target=tmp/"pressure-approved"
        self.target.mkdir(mode=0o700)
        self.path=self.target/"events.jsonl"
        self.path.touch(mode=0o600,exist_ok=False)
        self.digest=hashlib.sha256()
        self.length=0
        self.start=time.monotonic()
        self.results=0

    def write(self,record):
        raw=encode(record)+b"\n"
        need(len(raw)<=49152 and self.length+len(raw)<=192*1024,"Receipt capacity")
        # A renderer loss, or a terminated driver, must leave the preceding steps available.
        with self.path.open("ab") as stream:
            need(stream.write(raw)==len(raw),"Journal write")
        self.digest.update(raw)
        self.length+=len(raw)
        self.results+=int(record["kind"]=="result")

    def finish(self,info,complete):
        summary=dict(info,complete=complete,casesRecorded=self.results,
                     durationMs=round(1000*(time.monotonic()-self.start)),
                     journalSha256=self.digest.hexdigest())
        with (self.target/"summary.json").open("xb") as stream:
            stream.write(encode(summary)+b"\n")


def main():
    plan=restore.selection((1,2))
    info=identity(os.environ,platform.system(),platform.machine(),plan)
    repo=restore.ROOT.parent
    tmp=Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
    assets=tmp/"pressure-assets"
    engine=repo/"web/engine-source"
    env=dict(PATH=os.environ["PATH"],HOME=os.environ["HOME"],LANG="C.UTF-8",CI="true",
             SHERLOQ_ASSETS=str(assets),SHERLOQ_PLAYWRIGHT=str(engine/"node_modules/playwright/index.mjs"),
             PLAYWRIGHT_BROWSERS_PATH=str(tmp/"pressure-browsers"),PYTHONDONTWRITEBYTECODE="1")
    journal=Journal(tmp)
    success=False
    def call(args,data=None):
        subprocess.run(args,cwd=repo,env=env,input=data,stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL,check=True)
    def stage(name,**numbers):
        nonlocal phase
        phase=name
        journal.write(dict(kind="stage",step=name,freeBytes=shutil.disk_usage(tmp).free,**numbers))
        print("Starting",name,flush=True)
    phase="plan"
    try:
        stage("plan")
        rows=pressure_session.requests()
        paths=pressure_assets.patterns(plan)
        need(all(re.fullmatch(r"/[a-zA-Z0-9._/-]+",n) and ".." not in n for n in paths),"Patterns")
        need(min(shutil.disk_usage(tmp).free,shutil.disk_usage(repo).free)>=8*1024**3,"Workspace")
        stage("checkout",patterns=len(paths))
        call(["git","sparse-checkout","set","--no-cone","--stdin"],
             ("/qualification/\n"+"\n".join(paths)+"\n").encode())
        stage("restore")
        base=restore.stage(plan,repo,assets)
        extra=pressure_assets.supplement(plan,repo,assets)
        stage("dependencies",files=base["files"]+len(pressure_assets.EXTRA),
              assetBytes=base["verifiedBytes"]+extra)
        call(["npm","ci","--prefix",str(engine),"--ignore-scripts","--no-audit","--no-fund"])
        stage("chromium")
        call(["node",str(engine/"node_modules/playwright/cli.js"),"install","chromium"])
        stage("session")
        success=pressure_session.run(restore.ROOT/"browser/worker.mjs",env,info,rows,journal.write)
    except Exception as exc:
        category=type(exc).__name__
        if category not in ("Invalid","FileNotFoundError","CalledProcessError","PermissionError",
                            "OSError","BrokenPipeError","EOFError","KeyError","TypeError","ValueError"):
            category="Other"
        journal.write(dict(kind="failure",step=phase,category=category,
                           exit=exc.returncode if isinstance(exc,subprocess.CalledProcessError) else None))
    finally:
        journal.finish(info,success)
    return 0 if success else 1


if __name__=="__main__":
    raise SystemExit(main())
