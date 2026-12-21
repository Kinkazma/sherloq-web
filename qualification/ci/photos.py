"""Manual private photographic order. No artifacts and no raw subprocess output in Actions."""
import json
import logging
import os
from pathlib import Path
import platform
import re
import resource
import ssl
import sys
import tempfile
import urllib.parse
import urllib.request

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ci.photo_link import Channel,PATH,MAX_WIRE,require,pinned,pack
from ci.photo_inputs import ARCHES,SIZES,STEPS,LIMIT,contents
from ci.photo_isolation import sandbox,record,watch,verify_disconnect
from ci.photo_setup import provision


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None


def token(url,bearer,audience):
    endpoint=urllib.parse.urlsplit(url)
    require(endpoint.scheme=="https" and endpoint.username is None and not endpoint.fragment
        and endpoint.port in (None,443) and re.fullmatch(r"[a-z0-9.-]+\.actions\.githubusercontent\.com",endpoint.hostname))
    require("audience" not in urllib.parse.parse_qs(endpoint.query))
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    req=urllib.request.Request(url+("&" if endpoint.query else "?")+urllib.parse.urlencode({"audience":audience}),
                      headers={"Authorization":"Bearer "+bearer})
    with opener.open(req,timeout=12) as result:
        require(result.status==200)
        value=json.loads(result.read(24576))["value"]
    require(type(value) is str and 100<=len(value)<=16384)
    return value


def settings(env):
    require(env["GITHUB_REPOSITORY"]=="Kinkazma/sherloq-web" and
            env["GITHUB_ACTOR"]==env["GITHUB_REPOSITORY_OWNER"] and env["GITHUB_REF"]=="refs/heads/main" and
            env["GITHUB_EVENT_NAME"]=="workflow_dispatch" and env["GITHUB_RUN_ATTEMPT"]=="1" and
            env["RUNNER_ENVIRONMENT"]=="github-hosted" and platform.system()=="Linux")
    arch=ARCHES[env["RUNNER_LABEL"]]
    require((arch,env["RUNNER_ARCH"],platform.machine()) in
            (("linux-x64","X64","x86_64"),("linux-arm64","ARM64","aarch64")))
    inputs=json.loads(Path(env["GITHUB_EVENT_PATH"]).read_bytes())["inputs"]
    require(set(inputs)=={"order","endpoint","fingerprint"} and inputs["order"] in SIZES)
    require(re.fullmatch(r"[a-z][a-z0-9-]{8,60}[a-z0-9]",inputs["endpoint"]) and
            re.fullmatch("[a-f0-9]{64}",inputs["fingerprint"]))
    return arch,inputs


def collect(channel,proc,order):
    for index in range(4):
        item=channel.read()
        raw=channel.recv(LIMIT)
        require(contents(order,index,raw)==item)
        proc.stdin.write(pack(item)+b"\n")
        proc.stdin.write(len(raw).to_bytes(4,"big"))
        proc.stdin.write(raw)
        proc.stdin.flush()
        del raw
    while True:
        doc=record(proc)
        require(doc["kind"] in {"received","ready","start","progress","result","closed"})
        if doc["kind"]=="closed":
            rc=proc.wait()
            doc["complete"]=doc.get("complete") is True and rc==0
            channel.post(doc)
            require(channel.read()=={"recorded":True})
            return doc["complete"]
        channel.post(doc)


def main():
    logging.disable(logging.CRITICAL)
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    arch,inputs=settings(os.environ)
    url=os.environ.pop("ACTIONS_ID_TOKEN_REQUEST_URL")
    bearer=os.environ.pop("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    order=inputs["order"]
    with tempfile.TemporaryDirectory(dir=os.environ["RUNNER_TEMP"]) as folder:
        print("Verifying dependencies",flush=True)
        assets=provision(Path(folder))
        from websockets.sync.client import connect
        print("Isolating the browser",flush=True)
        verify_disconnect(assets)
        print("Browser group exit verified",flush=True)
        with sandbox(assets,order) as proc:
            print("Connecting",flush=True)
            uri="wss://"+inputs["endpoint"]+".trycloudflare.com"+PATH
            with connect(uri,proxy=None,compression=None,ssl=ssl.create_default_context(),max_queue=4,
                         max_size=MAX_WIRE,open_timeout=15,close_timeout=4,user_agent_header=None) as ws:
                context=pinned(ws.recv(timeout=10),inputs["fingerprint"])
                channel=Channel(ws,context)
                hello=channel.read()
                require(hello.get("order")==order and re.fullmatch("[a-f0-9]{64}",hello["challenge"]))
                print("Verifying job identity",flush=True)
                audience="shweb:"+order+":"+arch+":"+hello["challenge"]
                channel.post(dict(arch=arch,token=token(url,bearer,audience)))
                del bearer,url
                require(channel.read()=={"admitted":True})
                channel.until=None
                print("Private session",flush=True)
                with watch(proc,ws):
                    return 0 if collect(channel,proc,order) else 1


if __name__=="__main__":
    try:
        outcome=main()
    except Exception:
        # Never route a server message, path, token, trace or a result to the Actions log.
        outcome=1
    print("Session closed" if not outcome else "Session interrupted",flush=True)
    sys.exit(outcome)
