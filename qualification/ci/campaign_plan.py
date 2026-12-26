"""Translate a manual dispatch into the existing recording programme."""
import contextlib
from collections import Counter
import io
import re

from capture import __main__ as recorder
from capture.space import Space
from capture.station import declaration
from ci.campaign_admission import BudgetError, check_duration, opening_bytes, starts
from ci.photo_link import require, pack
from lab.codec import ROOT, decode, encode, sha, load
from lab import sweeps
from port import panels
from port.album import Album
from port.documents import Documents, ROUTES

BROWSERS = ("chromium", "firefox", "webkit")
FIELDS = ("suite", "browser", "sampling", "exports", "options", "assets")
DEFAULT = dict(suite="field-sample", browser="chromium", sampling="inherit",
               exports="inherit", options="{}", assets="core")
MULTI = {"ui-extra", "menu-tool", "field", "parameter-tool", "window"}
FLAGS = {"follow-result", "wait"}
SINGLE = set(("seed cycle slot stride station wave export-tools ui-count menu-count menu-window "
              "parameter-count download-kind gpu-launch timezone not-before until dense "
              "max-jobs max-seconds max-bytes max-space-mib min-free-mib expect-plan").split())


def settings(inputs):
    inputs = {"endpoint":"","fingerprint":"",**inputs}
    require(set(inputs) == {*FIELDS, "action", "endpoint", "fingerprint"})
    require(inputs["action"] in ("plan", "run"))
    if inputs["action"] == "run":
        require(re.fullmatch(r"[a-z][a-z0-9-]{8,60}[a-z0-9]", inputs["endpoint"]))
        require(re.fullmatch("[a-f0-9]{64}", inputs["fingerprint"]))
    else:
        require(inputs["endpoint"] == inputs["fingerprint"] == "")
    order = {key: inputs[key] for key in FIELDS}
    if order["suite"] == "private":
        require(inputs["action"] == "run" and order == dict(DEFAULT,suite="private",
                assets=order["assets"],browser=order["browser"]) and order["browser"] in BROWSERS)
    else:
        _,definition = parse(order)
        require(not definition or definition.get("schema") != recorder.selection.SCHEMA)
    return order


def parse(order):
    require(set(order) == set(FIELDS) and all(type(s) is str for s in order.values()))
    require(len(pack(order)) <= 40000 and order["browser"] in BROWSERS)
    require(re.fullmatch("[a-z][a-z0-9-]{0,59}", order["suite"]))
    require(order["sampling"] in ("inherit","sample","full"))
    require(order["exports"] in ("inherit","none","isolated","grouped","both","full"))
    extra = decode(order["options"].encode())
    require(type(extra) is dict and extra.keys() <= SINGLE | MULTI | FLAGS | {"definition"})
    args = ["--target=" + order["browser"]]
    for key in ("sampling","exports"):
        if order[key] != "inherit":
            args.append("--" + key + "=" + order[key])
    for key, value in extra.items():
        if key == "definition":
            continue
        if key in FLAGS:
            require(type(value) is bool)
            if value:
                args.append("--" + key)
            continue
        values = value if key in MULTI else [value]
        require(type(values) is list and 1 <= len(values) <= 512)
        for v in values:
            require(type(v) in (str,int) and re.fullmatch(r"[a-zA-Z0-9._+:/-]{1,160}", str(v)))
            args.append("--" + key + "=" + str(v))
    return args, extra.get("definition")


def policy_exclusions(obj):
    return Counter(job.row["sweepExclusion"] for plan in obj.plans.values()
                   for job in plan.jobs if "sweepExclusion" in job.row)


def minimum_budget(obj):
    """Lower bound for the first eligible step, not a budget for its result."""
    guard = Space(obj.root, stages=len(obj.steps))
    campaign = "0"*32
    header = encode(dict(plan=obj.header,campaign=campaign))
    initial = min((opening_bytes(obj,key,plan,campaign) for key,plan,_ in starts(obj)),default=0)
    return len(header)+len(encode(declaration(obj.plans)))+2+initial+guard.trailer+guard.admission


def compile_order(order, root):
    album = Album(order["album"]) if "album" in order else None
    docs = Documents(order["suite"], order["documents"]) if "documents" in order else None
    require((order["suite"] in ROUTES) == bool(docs) and not (album and docs))
    args, custom = parse({k:v for k,v in order.items() if k not in ("album","documents")})
    if docs:
        require(order["sampling"] == order["exports"] == "inherit" and
                decode(order["options"].encode()).keys() <=
                {"max-jobs","max-seconds","max-space-mib","max-bytes","min-free-mib",
                 "expect-plan","not-before","until","window","timezone","wait","gpu-launch"})
        custom = docs.definition()
    if album:
        require(order["suite"]=="custom" and type(custom) is dict and custom.get("schema")=="sherloq.suite/1")
        require(len(custom["steps"])==1 and custom["steps"][0].get("useInputs") is True)
        profile=custom["steps"][0]["profile"]
        require(type(profile) is dict and type(profile.get("select")) is dict)
        selection = profile["select"]
        require(set(selection) == {"nativePhotos"} or
                (set(selection) == {"nativePhotos", "eligibleOnly"} and selection["eligibleOnly"] is True))
        profile["select"]["samples"]=list(album.items)
    name = order["suite"]
    replay = None
    source = "inline"
    base_slice = name in ("page-full-base","field-full-base")
    if name.startswith("profile-"):
        require(custom is None)
        label = name.removeprefix("profile-")
        parent, _, suffix = label.rpartition("-")
        sliced = parent in ("coverage","night") and suffix in sweeps.PARTS
        if sliced:
            label = parent
        file = ROOT/"profiles"/(label+".json")
        require(file.is_file() and file.resolve() == file)
        profile = load(file)
        use = "nativePhotos" in profile["select"]
        if sliced:
            require(profile["select"].get("publicSweep") == "all")
            profile["select"]["publicSweep"] = suffix
            if "overrides" in profile:
                profile["overrides"] = {k:v for k,v in profile["overrides"].items() if sweeps.part(k) == suffix}
        custom = dict(schema="sherloq.suite/1",name="profile",
                      steps=[dict(id="run",profile=profile if sliced else label,useInputs=use)])
    elif name == "custom":
        require(type(custom) is dict and custom.get("schema") in {
            "sherloq.suite/1","sherloq.observers/1","sherloq.recording-program/1",recorder.selection.SCHEMA})
        if custom["schema"] == recorder.selection.SCHEMA:
            replay, source, custom = custom, "targeted", None
    elif not docs:
        require(custom is None)
        source = ROOT/"suites"/((name.removesuffix("-base") if base_slice else name)+".json")
        require(source.is_file() and source.resolve() == source)
    with contextlib.redirect_stderr(io.StringIO()):
        try:
            opts = recorder.arguments(["run",str(source),"--out",str(root),*args])
        except SystemExit as exc:
            raise ValueError("Invalid campaign options") from exc
    opts.without_catalogue = base_slice
    private = album or docs
    with private.bind() if private else contextlib.nullcontext():
        obj = recorder.program(opts,replay=replay,definition=custom)
    if album:
        require(len(obj.plans)==1)
        obj.private_album=album
    if docs:
        require(list(obj.plans) == ["files"])
        jobs = obj.plans["files"].jobs
        require([j.row["params"]["scenario"] for j in jobs] == docs.scenarios and
                not any(j.blocked() for j in jobs))
        obj.private_documents = docs
        if order["suite"] == "file-open":
            # The private order binds the suffix for every numbered scenario.
            obj.plans["files"].failure_scopes = {
                "ui.private-" + key: ("file-open", spec["ext"]) for key, spec in docs.files.items()
            }
    require(all(p.profile["target"] == order["browser"] for p in obj.plans.values()))
    cap = opts.max_bytes or (opts.max_space_mib and opts.max_space_mib*2**20)
    if cap is not None and cap < (minimum := minimum_budget(obj)):
        raise BudgetError(f"Recording budget must allow at least {minimum} bytes to start")
    check_duration(opts, obj)
    return opts,obj


def materials(obj):
    # No path or filename comes from the network. Bind only the scheduled inputs.
    if docs := getattr(obj,"private_documents",None):
        return docs.items
    album=getattr(obj,"private_album",None)
    if album:
        plan,=obj.plans.values()
        require(plan.header["inputs"]==album.digest)
        used=set()
        for job in plan.jobs:
            row=job.row
            require(not job.blocked() and not row.get("auxiliaryHashes"))
            key=row["sample"]
            require(row["inputHashes"]==[album.items[key]["sha256"]])
            used.add(key)
        require(used==set(album.items))
        return album.items
    expected = {}
    for plan in obj.plans.values():
        manifest = plan.header.get("inputs")
        if manifest not in (panels.SCIENCE_HASH, panels.PAIRS_HASH):
            continue
        index = panels.annotations(manifest)
        for job in plan.jobs:
            if job.blocked():
                continue
            row = job.row
            item = index[row["sample"]]
            require(row["inputHashes"] == [item["sha256"]] and 0 < item["bytes"] <= 700000)
            expected[item["id"]] = dict(sha256=item["sha256"], size=item["bytes"])
            for key, digest in row.get("auxiliaryHashes",{}).items():
                require(key in panels.ATTACHMENTS and expected.get(key,{}).get("sha256",digest) == digest)
                expected[key] = dict(sha256=digest, size=None)
    return dict(sorted(expected.items()))


def identity(order,obj):
    return sha(dict(order=order,plan=obj.header["id"],materials=materials(obj)))
