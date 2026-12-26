"""Translate a manual dispatch into the existing recording programme."""
import contextlib
import io
import re

from capture import __main__ as recorder
from capture.space import Space
from capture.station import declaration
from ci.photo_link import require, pack
from lab.codec import ROOT, decode, sha, load
from port import panels
from port.album import Album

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


class BudgetError(ValueError):
    """The recorder cannot admit a first step within the requested budget."""


def minimum_budget(obj):
    """Reserve both mandatory files and the recorder's own initial admission margin."""
    guard = Space(obj.root, stages=len(obj.steps))
    header = pack(dict(plan=obj.header,campaign="0"*32))
    return len(header)+len(pack(declaration(obj.plans)))+2+guard.trailer+guard.admission


def compile_order(order, root):
    album = Album(order["album"]) if "album" in order else None
    args, custom = parse({k:v for k,v in order.items() if k!="album"})
    if album:
        require(order["suite"]=="custom" and type(custom) is dict and custom.get("schema")=="sherloq.suite/1")
        require(len(custom["steps"])==1 and custom["steps"][0].get("useInputs") is True)
        profile=custom["steps"][0]["profile"]
        require(type(profile) is dict and set(profile["select"])=={"nativePhotos"})
        profile["select"]["samples"]=list(album.items)
    name = order["suite"]
    replay = None
    source = "inline"
    if name.startswith("profile-"):
        require(custom is None)
        label = name.removeprefix("profile-")
        file = ROOT/"profiles"/(label+".json")
        require(file.is_file() and file.resolve() == file)
        use = "nativePhotos" in load(file)["select"]
        custom = dict(schema="sherloq.suite/1",name="profile",
                      steps=[dict(id="run",profile=label,useInputs=use)])
    elif name == "custom":
        require(type(custom) is dict and custom.get("schema") in {
            "sherloq.suite/1","sherloq.observers/1","sherloq.recording-program/1",recorder.selection.SCHEMA})
        if custom["schema"] == recorder.selection.SCHEMA:
            replay, source, custom = custom, "targeted", None
    else:
        require(custom is None)
        source = ROOT/"suites"/(name+".json")
        require(source.is_file() and source.resolve() == source)
    with contextlib.redirect_stderr(io.StringIO()):
        try:
            opts = recorder.arguments(["run",str(source),"--out",str(root),*args])
        except SystemExit as exc:
            raise ValueError("Invalid campaign options") from exc
    with album.bind() if album else contextlib.nullcontext():
        obj = recorder.program(opts,replay=replay,definition=custom)
    if album:
        require(len(obj.plans)==1)
        obj.private_album=album
    require(all(p.profile["target"] == order["browser"] for p in obj.plans.values()))
    cap = opts.max_bytes or (opts.max_space_mib and opts.max_space_mib*2**20)
    if cap is not None and cap < (minimum := minimum_budget(obj)):
        raise BudgetError(f"Recording budget must allow at least {minimum} bytes to start")
    return opts,obj


def materials(obj):
    # No path or filename comes from the network. Bind only the scheduled inputs.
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
