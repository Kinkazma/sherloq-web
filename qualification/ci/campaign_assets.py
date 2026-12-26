"""Reconstruct local runtime files and explicitly selected weight families."""
from pathlib import Path
from dataclasses import dataclass
from functools import lru_cache
import os
import re
import shutil
import subprocess

from ci import restore
from ci.photo_link import pack, require
from lab.codec import file_sha
from resources.admission import declared
from resources.assets import Assets, relative_name

MiB = 2**20
BROWSER_RESERVE = 1536 * MiB
BASE = ["/qualification/", "/"+restore.WEB+"/", "/web/runtime-sources/",
        "/web/engine-source/docs/", *["/"+p for p in restore.NPM]]
BATCH_IMPORTS = {"private-batch","batch-ui","batch-export","batch-resume"}


def groups(value):
    choices = value.split(",")
    require(1 <= len(choices) <= 512 and len(set(choices)) == len(choices))
    for name in choices:
        require(re.fullmatch(r"[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_.-]+)*",name))
        relative_name(name)
    return choices


class Inventory(Assets):
    @lru_cache(maxsize=3)
    def metadata(self,name):
        return super().metadata(name)


@lru_cache(maxsize=1)
def index(root):
    """Share one pinned inventory across slots. No model contents are read here."""
    assets = Inventory((root/restore.WEB,))
    available = {n for n,s in assets.files.items() if not s.get("localOnly")}
    core = assets.local | assets.keys.keys() | restore.selection((1,2)).names
    bases = (restore.WEB, "web/runtime-sources")
    present = set()
    if (root/".git").exists():
        # A sparse checkout still indexes the whole tree. Avoid fetching blobs.
        raw = subprocess.check_output(["git","ls-files","-z","--",*bases],cwd=root,
            env={"PATH":os.environ["PATH"],"GIT_NO_LAZY_FETCH":"1"},stderr=subprocess.DEVNULL)
        for path in raw.decode().split("\0"):
            for base in bases:
                if path.startswith(base+"/"):
                    present.add(path[len(base)+1:])
    else:
        present.update(name for name in available-assets.local if any((root/base/name).is_file() for base in bases))
    assets.core_chunks = (core & available) - present - assets.local
    core.update(present)
    assets.available = available
    assets.pending = available-core
    assets.features = {f["id"]:f for f in assets.metadata("feature-catalog.json")["features"]}
    return assets


def _interactions(tools,params):
    """Follow the initial panel and any calculation requested by its gesture."""
    scenario = params["scenario"]
    if scenario == "private-batch":
        return ("clone-0","clone-4")
    if scenario == "clone-controls":
        # interaction/clones.mjs switches to PatchMatch Zernike before Calculate.
        return ("clone-5",)
    if scenario in ("batch-ui","batch-export"):
        return ("inspection.sherloq7c",)
    if scenario.startswith(("menu-","panel-")):
        tool = scenario.partition("-")[2]
    else:
        tool = params.get("tool")
    # Menu and parameter probes load a source. Most panels calculate on open.
    # Only a follow-result or layer action can click a manual Calculate button.
    manual = {"ai.clones.d2prl","tampering.copyMove.sparse","analysis.clones","analysis.complete"}
    if tool in manual and not scenario.startswith("panel-") and params.get("widget") != "layer":
        return ()
    if tool == "tampering.copyMove.sparse":
        # The panel opens with Extended PatchMatch + Mirror, not all 22 methods.
        return ("clone-19",)
    return tools.get(tool,())


def _requests(assets,obj):
    """Map real execution and UI actions to the existing feature resolver."""
    recipes = {r["id"]:r for r in assets.catalog["batch"]}
    tools = {r["id"]:r["batch"] for r in assets.catalog["tools"]}
    seen = set()
    for plan in obj.plans.values():
        for job in plan.jobs:
            if job.blocked():
                continue
            row = job.row
            key = row["kind"],row["config"],pack(row["params"])
            if key in seen:
                continue
            seen.add(key)
            if row["kind"] != "interaction":
                yield row
                continue
            params = row["params"]
            for name in _interactions(tools,params):
                item = recipes[name]
                request = dict(config=name,operation=item["effectiveOperation"],
                               params=item.get("effectiveParams",item["params"]))
                yield request
                # The default OCR has already run when a field or its setup
                # switches engines. Display changes alone need no language pack.
                if name == "various.ocr":
                    for step in (*params.get("setup",()),params):
                        if step.get("field") == "algorithm":
                            yield dict(request,params=dict(request["params"],algorithm=step["after"]))


def _action_features(obj):
    # Direct batch runners disable scientific filtering. These UI imports
    # enable it, but the preparation bundle has no task rule.
    for program in obj.plans.values():
        for job in program.jobs:
            if (not job.blocked() and job.row["kind"] == "interaction"
                    and job.row["params"]["scenario"] in BATCH_IMPORTS):
                return ("batch.scientific-preparation",)
    return ()


def _cover(pending,missing):
    # Collapse to the shortest prefixes which add no unrelated downloads.
    other = set()
    for name in pending-missing:
        parts = name.split("/")
        other.update("/".join(parts[:n]) for n in range(1,len(parts)+1))
    labels = set()
    for name in missing:
        parts = name.split("/")
        for n in range(1,len(parts)+1):
            prefix = "/".join(parts[:n])
            # The internal directory is allowed only as part of a deeper path.
            if prefix != "unified-engine/.build" and prefix not in other:
                labels.add(prefix)
                break
    return sorted(labels)


def explicit(assets,value):
    labels = groups(value)
    chosen = set()
    for label in labels:
        if label == "core":
            continue
        files = {f for f in assets.available if f==label or f.startswith(label+"/")}
        if not files:
            raise ValueError(f"Unknown or unavailable asset group: {label}")
        chosen.update(files)
    return chosen


@dataclass(frozen=True)
class Resolution:
    value: str
    deferred_bytes: int
    unavailable: tuple


def plan(assets,value,obj):
    """Resolve the job rows, excluding the offline distribution's generic core bundle."""
    chosen = explicit(assets,value)
    required_paths,standalone,_ = declared(assets,_requests(assets,obj),include_core=False,
                                           extra_features=_action_features(obj))
    required_paths.update(standalone)
    unavailable = tuple(sorted(required_paths - assets.available))
    missing = (required_paths & assets.pending) - chosen
    extra = _cover(assets.pending-chosen,missing) if missing else []
    result = ",".join([value,*extra])
    groups(result)
    deferred = missing | (chosen & assets.pending)
    return Resolution(result,sum(assets.files[n]["size"] for n in deferred),unavailable)


def staging_bytes(deferred):
    chunks={key:size for v in deferred.values() for key,size in v["chunks"]}
    return 2*sum(chunks.values()) + sum(v["bytes"] for v in deferred.values() if len(v["chunks"])>1)


def extra_space(assets,value):
    names=explicit(assets,value) & assets.pending
    return staging_bytes(assets.deferred(names))


def estimate(assets, value, reserve=0):
    """Space needed after the base checkout, including the browser allowance.

    Stage() checks the true set again from the files on the runner. This
    estimate cannot promise that an arbitrary machine has space for its OS,
    package-manager caches, browser dependencies or the initial checkout.
    """
    names = (explicit(assets, value) & assets.pending) | assets.core_chunks
    return staging_bytes(assets.deferred(names)) + BROWSER_RESERVE + reserve


def check_space(root, required_bytes):
    if shutil.disk_usage(root).free <= required_bytes:
        raise InsufficientSpace("Insufficient space to stage this selection")


class InsufficientSpace(ValueError):
    """No additional model downloads on a runner below its disk reserve."""


def resolve(assets,value,obj):
    resolution = plan(assets,value,obj)
    if resolution.unavailable:
        raise ValueError("Unavailable declared asset: "+resolution.unavailable[0])
    return resolution.value


def required(root, value):
    assets = Assets((root/restore.WEB,))
    selection = restore.selection((1,2))
    names = {n:(size,digest) for n,size,digest in restore.expected_assets(root,selection)}
    wanted = set(assets.local) | assets.keys.keys() | names.keys()
    available = {n for n,s in assets.files.items() if not s.get("localOnly")}
    for label in groups(value):
        if label == "core":
            continue
        additions = {n for n in available if n.startswith(label+"/") or n == label}
        require(additions)
        wanted.update(additions)
    # Include shipped modules, fonts and other shell resources. No untracked
    # local overlays, service configuration or private weights are required.
    shell = {}
    base = root/restore.WEB
    for p in base.rglob("*"):
        if not p.is_file():
            continue
        name = p.relative_to(base).as_posix()
        if name in assets.files or name in wanted:
            continue
        if p.suffix in (".mjs",".js",".css",".html",".json",".svg",".png",".woff2",".wasm",".webmanifest") and not name.startswith("_"):
            shell[name] = restore.source(root, restore.WEB+"/"+name)
    for name in sorted(available):
        if name in wanted or (root/"web/runtime-sources"/name).is_file() or (base/name).is_file():
            spec = assets.files[name]
            require(spec["sha256"] == assets.keys.get(name,spec["sha256"]))
            names[name] = spec["size"], spec["sha256"]
    for n in assets.keys.keys() - names.keys():
        names[n] = restore.source(root, restore.WEB+"/"+n).stat().st_size, assets.keys[n]
    require(wanted <= names.keys())
    files, missing = {}, {}
    runtime = root/"web/runtime-sources"
    require(runtime.resolve() == runtime and runtime.is_dir())
    for name,(size,digest) in names.items():
        path = restore.source(root,restore.WEB+"/"+name)
        if path is None:
            relative_name(name)
            path = restore.source(runtime,name)
        if path is None and name.startswith("unified-engine/docs/"):
            path = restore.source(root,"web/engine-source/"+name.removeprefix("unified-engine/"))
        if path is None:
            missing[name] = (size,digest)
        else:
            files[name] = restore.File(name,size,digest,((path,size,digest),),False)
    deferred = assets.deferred(missing)
    require(deferred.keys() == missing.keys())
    return files,shell,missing,deferred


def stage(root, out, value, fetch=None, reserve=0):
    files,shell,missing,deferred = required(root,value)
    chunks = {key:size for v in deferred.values() for key,size in v["chunks"]}
    # Include checkout, Git objects and materialization of multi-part files.
    estimate = staging_bytes(deferred)
    if fetch:
        check_space(root, estimate + reserve)
        if chunks:
            fetch(BASE+["/"+restore.chunk_name(key) for key in sorted(chunks)])
        pending_assembly = sum(v["bytes"] for v in deferred.values() if len(v["chunks"]) > 1)
        check_space(root, pending_assembly + reserve)
    for n,(size,digest) in missing.items():
        files[n] = restore.resolve_file(root,n,size,digest,deferred)
    out.mkdir(mode=0o700)
    for name in sorted(shell.keys() | files.keys()):
        dest = out/name
        dest.parent.mkdir(parents=True,exist_ok=True)
        if name in shell:
            os.link(shell[name],dest)
            continue
        entry = files[name]
        if len(entry.parts) == 1:
            src,size,checksum = entry.parts[0]
            require(src.stat().st_size == size == entry.size and file_sha(src) == checksum == entry.digest)
            os.link(src,dest)
        else:
            if fetch:
                check_space(root, entry.size + reserve)
            with dest.open("xb") as f:
                restore.assemble(f,entry)
    if fetch:
        check_space(root, reserve)
    return len(files),len(shell),len(chunks)


def provision(tmp,browser,assets,reserve,slim=False):
    root = restore.ROOT.parent
    engine = root/"web/engine-source"
    home = tmp/"home"
    home.mkdir(mode=0o700)
    browsers = tmp/"browsers"
    env = dict(PATH=os.environ["PATH"],HOME=str(home),LANG="C.UTF-8",CI="true",
               PLAYWRIGHT_BROWSERS_PATH=str(browsers))
    def call(args,data=None):
        subprocess.run(args,cwd=root,env=env,input=data,stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL,check=True)
    def fetch(paths):
        call(["git","sparse-checkout","set","--no-cone","--stdin"],("\n".join(paths)+"\n").encode())
    require(tmp.stat().st_dev == root.stat().st_dev)
    check_space(root, estimate(index(root), assets, reserve))
    fetch(BASE)
    stage(root,tmp/"verified",assets,fetch,reserve+BROWSER_RESERVE)
    call(["npm","ci","--prefix",str(engine),"--ignore-scripts","--no-audit","--no-fund"])
    cli = ["node",str(engine/"node_modules/playwright/cli.js")]
    if browser != "chromium":
        call([*cli,"install-deps",browser,"chromium"])
        if browser == "webkit":
            call(["/usr/bin/sudo","-n","/usr/bin/apt-get","install","-y","--no-install-recommends",
                  "liblzo2-2","libgles2","libwebpmux3","libx264-dev","gsettings-desktop-schemas"])
        call([*cli,"install","chromium","--only-shell"])
    call([*cli,"install",browser]+(["--only-shell"] if slim else []))
    check_space(root, reserve)
    runtime = dict(SHERLOQ_ASSETS=str(tmp/"verified"),SHERLOQ_PLAYWRIGHT=str(engine/"node_modules/playwright/index.mjs"),
                PLAYWRIGHT_BROWSERS_PATH=str(browsers))
    if slim:
        from ci.campaign_slim import libraries
        libraries(env,tmp)
        if "LD_LIBRARY_PATH" in env:
            runtime["LD_LIBRARY_PATH"]=env["LD_LIBRARY_PATH"]
    return runtime
