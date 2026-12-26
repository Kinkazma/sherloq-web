"""Manual, owner-only field campaign. Never send private diagnostics to the CI log."""
from contextlib import contextmanager
import hashlib
import time
import logging
import os
from pathlib import Path
import platform
import re
import resource
import shutil
import ssl
import sys
import tempfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ci import campaign_assets as assets, photo_setup
from ci.campaign_guest import BLOCK, MAX_INPUT, reserve
from ci.campaign_isolation import sandbox
from ci.campaign_plan import BudgetError, compile_order, settings, identity, materials, policy_exclusions
from ci.campaign_admission import timing_notice
from ci import campaign_fleet as fleet
from ci.campaign_resources import meter
from ci.campaign_slim import public_browser
from ci.photo_isolation import record, watch, verify_disconnect
from ci.photo_link import Channel, PATH, MAX_WIRE, require, pinned, pack
from ci.photos import token
from lab.codec import decode


def job(env):
    require(env["GITHUB_REPOSITORY"] == "Kinkazma/sherloq-web" and
            env["GITHUB_ACTOR"] == env["GITHUB_REPOSITORY_OWNER"] and env["GITHUB_REF"] == "refs/heads/main" and
            env["GITHUB_EVENT_NAME"] == "workflow_dispatch" and env["GITHUB_RUN_ATTEMPT"] == "1" and
            env["RUNNER_ENVIRONMENT"] == "github-hosted" and platform.system() == "Linux")
    data=decode(Path(env["GITHUB_EVENT_PATH"]).read_bytes())["inputs"]
    rows,inputs=fleet.split({"endpoint":"","fingerprint":"",**data})
    order=settings(inputs)
    fleet.check_dispatch(rows,order,inputs["action"])
    assets.groups(order["assets"])
    if env["CAMPAIGN_ACTION"]=="prepare":
        require(env["RUNNER_LABEL"]=="ubuntu-24.04" and env["RUNNER_ARCH"]=="X64" and
                platform.machine()=="x86_64")
        return rows,inputs,order,None
    require(inputs["action"]==env["CAMPAIGN_ACTION"]=="run")
    row,=[r for r in rows if r["slot"]==env["CAMPAIGN_SLOT"]]
    require(env["RUNNER_LABEL"]==row["label"])
    require((env["RUNNER_ARCH"],platform.machine())==
            (("ARM64","aarch64") if row["arch"]=="arm64" else ("X64","x86_64")))
    return rows,inputs,fleet.row_order(order,row),row


def preview(rows,order,tmp,index=None):
    fleet.notice(rows)
    matrix=[]
    cache={}
    if index is not None:
        assets.explicit(index,order["assets"])
    for row in rows:
        recipe=fleet.row_order(order,row)
        if row["arch"]=="slim":
            require(recipe["browser"]=="chromium")
        if recipe["suite"]!="private":
            key=pack(recipe)
            if key not in cache:
                args,obj=compile_order(recipe,tmp/row["slot"])
                decision=assets.plan(index,recipe["assets"],obj) if index is not None else None
                bound=dict(recipe,assets=decision.value) if decision else recipe
                require(len(pack(bound))<=40000)
                data=materials(obj)
                summary=("steps",len(obj.plans),"tasks",obj.header["total"],
                         "blocked",sum(bool(j.blocked()) for p in obj.plans.values() for j in p.jobs),
                         "inputs",len(data),"plan",obj.header["id"],"program",identity(bound,obj))
                if notice := timing_notice(args, obj, time.time()):
                    print("::warning::"+notice)
                if exclusions := policy_exclusions(obj):
                    summary += ("sweep exclusions", dict(exclusions))
                if decision:
                    estimate = assets.estimate(index, decision.value, reserve(args, obj) * 2**20)
                    summary+=("additional asset bytes",decision.deferred_bytes,
                              "estimated extra staging bytes",assets.extra_space(index,decision.value),
                              "estimated bytes after base checkout including reserves",estimate,
                              "unavailable assets",len(decision.unavailable))
                    if estimate > 14_000_000_000:
                        print("::warning::This plan exceeds a 14 GB disk even before the base checkout. "
                              "Select a catalogue slice or split the selection before dispatch.")
                    if decision.unavailable:
                        print("::warning::This plan needs unpublished assets. A run cannot proceed.")
                cache[key]=data,summary
            data,summary=cache[key]
            if row["arch"]=="slim":
                fleet.slim_check(recipe,data)
            print(row["slot"],row["label"],row["power"],"CPU",row["cpus"] or "max",
                  "MiB",row["memoryMiB"] or "max",*summary)
        matrix.append({"slot":row["slot"],"os":row["label"]})
    return {"include":matrix}


@contextmanager
def awaiting_challenge(connect,uri,fingerprint):
    """Retry only an explicit pre-admission wait from the pinned receiver."""
    until=time.monotonic()+240
    while time.monotonic()<until:
        with connect(uri,proxy=None,compression=None,ssl=ssl.create_default_context(),max_queue=4,
                     max_size=MAX_WIRE,open_timeout=15,close_timeout=4,user_agent_header=None) as ws:
            channel=Channel(ws,pinned(ws.recv(timeout=10),fingerprint))
            hello=channel.read()
            if hello != {"binding":True} or hello.get("binding") is not True:
                yield ws,channel,hello
                return
        time.sleep(.25)
    raise TimeoutError("The receiver did not confirm the launch")


def connect_job(channel,arch,oid,url,bearer,*,hello=None):
    if hello is None:
        hello = channel.read()
    require((oid is None or hello.get("order") == oid) and re.fullmatch("[a-f0-9]{64}",hello["challenge"]))
    oid = hello["order"]
    require(re.fullmatch("[a-f0-9]{64}",oid))
    audience = "shweb:"+oid+":"+arch+":"+hello["challenge"]
    channel.post(dict(arch=arch,token=token(url,bearer,audience)))
    require(channel.read() == {"admitted":True})
    channel.until = None
    return oid


def transfer(channel,proc,expected):
    total = 0
    for spec in expected.values():
        doc = channel.read()
        size = doc["bytes"]
        require(set(doc) == {"bytes"} and type(size) is int and 0 < size <= MAX_INPUT-total)
        require(spec["size"] in (None,size))
        total += size
        proc.stdin.write(pack(doc)+b"\n")
        digest = hashlib.sha256()
        while size:
            data = channel.recv(min(size,BLOCK))
            require(0 < len(data) <= min(size,BLOCK))
            digest.update(data)
            proc.stdin.write(len(data).to_bytes(4,"big")+data)
            size -= len(data)
        require(digest.hexdigest() == spec["sha256"])
    proc.stdin.flush()


def collect(channel,proc,resources=None):
    size = index = 0
    digest = hashlib.sha256()
    while True:
        doc = record(proc)
        if doc["kind"] == "part":
            n = doc["bytes"]
            require(doc == dict(kind="part",bytes=n,part=index) and type(n) is int and 0 < n <= BLOCK)
            data = proc.stdout.read(n)
            require(len(data) == n)
            channel.post(doc)
            channel.send(data)
            digest.update(data)
            size += n
            index += 1
            continue
        require(doc["kind"] == "receipt" and doc["code"] in (0,1,3))
        require(set(doc) == {"kind","bytes","parts","code","sha256","pending","settled","requested"})
        require(doc["bytes"] == size > 0 and doc["parts"] == index and digest.hexdigest() == doc["sha256"])
        require(all(type(doc[k]) is int and 0 <= doc[k] <= 100000 for k in ("requested","settled","pending")))
        require(doc["requested"] == doc["pending"]+doc["settled"])
        require(proc.stdout.read(1) == b"" and proc.wait() == doc["code"])
        if resources:
            doc["resources"]=resources.report()
        channel.post(doc)
        require(channel.read() == {"recorded":doc["sha256"]})
        return doc["code"]


def selected_plan(selection,order,row,batch,tmp,index):
    selected=selection["recipe"]
    require(selection["row"]==row and selection["batch"]==batch)
    require(selected["browser"]==order["browser"])
    require(not {"album","documents"}.intersection(selected) or (row["arch"]!="slim" and order["suite"]=="private"))
    args,obj=compile_order(selected,tmp/"preview")
    expected_assets=assets.resolve(index,order["assets"],obj)
    require(selected["assets"]==expected_assets)
    require(order["suite"]=="private" or selected==dict(order,assets=expected_assets))
    oid=identity(selected,obj)
    require(selection["id"]==oid)
    needed=materials(obj)
    if row["arch"]=="slim":
        fleet.slim_check(selected,needed)
    return args,obj,oid,needed


def confirm(proc,order,oid):
    proc.stdin.write(pack(order)+b"\n")
    proc.stdin.flush()
    reply=record(proc)
    require(reply.get("kind")=="plan" and reply.get("id")==oid and type(reply.get("cpus")) is int)
    return reply["cpus"]


def main():
    logging.disable(logging.CRITICAL)
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    rows,inputs,order,row=job(os.environ)
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as folder:
        tmp=Path(folder)
        if row is None:
            matrix=preview(rows,order,tmp,assets.index(assets.restore.ROOT.parent))
            with open(os.environ["GITHUB_OUTPUT"],"a") as sink:
                print("matrix="+pack(matrix).decode(),file=sink)
            return 0
        slim=row["arch"]=="slim"
        fleet.notice([row])
        url=os.environ.pop("ACTIONS_ID_TOKEN_REQUEST_URL")
        bearer=os.environ.pop("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
        index=assets.index(assets.restore.ROOT.parent)
        assets.explicit(index,order["assets"])
        photo_setup.install_wire(tmp)
        from websockets.sync.client import connect
        print("Checking the assigned job and private connection",flush=True)
        uri="wss://"+inputs["endpoint"]+".trycloudflare.com"+PATH
        with awaiting_challenge(connect,uri,inputs["fingerprint"]) as (ws,channel,hello):
            batch=connect_job(channel,row["slot"],None,url,bearer,hello=hello)
            del url,bearer
            selection=channel.read()
            args,obj,oid,needed=selected_plan(selection,order,row,batch,tmp,index)
            selected=selection["recipe"]
            # The authenticated channel now has independent keepalives. Stage once,
            # without passing tokens, the private programme or its inputs to helpers.
            print("Preparing verified runtime",row["slot"],row["label"],row["power"],flush=True)
            floor=reserve(args,obj)*2**20
            env=assets.provision(tmp,order["browser"],selected["assets"],floor,slim)
            if not slim:
                verify_disconnect(env)
            require(shutil.disk_usage(tmp).free>=floor)
            print("Applying resource settings",flush=True)
            with meter(row) as resources:
                try:
                    with (public_browser(env) if slim else sandbox(env,resources)) as proc, watch(proc,ws):
                        cores=confirm(proc,selected,oid)
                        require(cores==len(resources.cores))
                        channel.post(dict(ready=oid,resources=resources.report(),inputs=fleet.fingerprints(needed.values())))
                        print("Recording the assigned tasks",flush=True)
                        transfer(channel,proc,needed)
                        return collect(channel,proc,resources)
                except Exception:
                    # An OOM inside the browser group must not erase the kernel counters.
                    channel.post(dict(kind="interrupted",resources=resources.report()))
                    raise


if __name__ == "__main__":
    try:
        rc = main()
    except assets.InsufficientSpace:
        print("::error::Insufficient disk space for the selected resources and reserve. Split the selection.",flush=True)
        rc = 1
    except (fleet.RoutingError, BudgetError) as error:
        if os.environ.get("CAMPAIGN_ACTION")=="prepare":
            print("::error::"+str(error),flush=True)
        rc = 1
    except Exception:
        rc = 1
    done="Plan compiled" if os.environ.get("CAMPAIGN_ACTION")=="prepare" else "Campaign closed"
    print({0:done,3:"Partial campaign recorded"}.get(rc,"Campaign interrupted"),flush=True)
    sys.exit(rc)
