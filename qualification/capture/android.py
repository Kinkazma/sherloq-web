"""Opt-in scientific collection on a designated USB test device. No ADB on plan, pack or read."""
from argparse import ArgumentParser, Namespace
from contextlib import nullcontext
import os
import re
import subprocess
import sys

from lab.codec import ROOT, HEX, Invalid, file_sha, need
from lab.evidence import device_key
from lab.runtime import Fault, worker_env
from port import Peer, SCIENCE_HASH, PAIRS_HASH, design
from port.program import local_page
from .station import Collection

SCHEMA="sherloq.chrome-android-usb/1"
ABI=("arm64-v8a","armeabi-v7a","x86_64","x86")


def _check(ok,code):
    if not ok:
        raise Fault("HARNESS_ERROR",code)


def _adb(*args):
    try:
        # In particular, never accept an ADB server or serial from the ambient environment.
        p=subprocess.run(["adb",*args],env=worker_env(None),stdin=subprocess.DEVNULL,
                         stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=6,check=True)
        return p.stdout.decode("utf-8").strip()
    except (OSError,UnicodeError,subprocess.SubprocessError):
        raise Fault("HARNESS_ERROR","android-usb-operation-failed") from None


def _serial():
    selected=os.environ.get("SHERLOQ_ANDROID_USB","")
    _check(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}",selected) and
           not selected.lower().startswith("emulator-") and "._tcp" not in selected.lower(),
           "designate-one-usb-test-device")
    return selected


def connect(stack,port):
    """Keep the cleanup outside Node so worker failure also releases our mappings."""
    _check(type(port) is int and 1024<=port<=65535,"android-invalid-origin")
    serial=_serial()
    rows=[line.split() for line in _adb("devices","-l").splitlines() if line.strip()]
    _check(len(rows)==2 and rows[0]=="List of devices attached".split() and rows[1][:2]==[serial,"device"]
           and any(re.fullmatch(r"usb:\S+",v) for v in rows[1])
           and not any(re.match(r"(product|model|device):(sdk|generic|emulator|goldfish|ranchu|genymotion)",
                                v,re.I) for v in rows[1]),"android-usb-unconfirmed")

    def command(*args):
        return _adb("-s",serial,*args)

    def release(direction,src,dst):
        # Never remove a replacement mapping or use --remove-all.
        entries=[line.split() for line in command(direction,"--list").splitlines()]
        _check(any(len(e)==3 and e[1:]==[src,dst] and (direction=="reverse" or e[0]==serial)
                   for e in entries),"android-release-unconfirmed")
        command(direction,"--remove",src)

    arch=command("shell","getprop","ro.product.cpu.abi")
    _check(arch in ABI,"android-abi-unconfirmed")
    endpoint="tcp:"+str(port)
    command("reverse","--no-rebind",endpoint,endpoint)
    stack.callback(release,"reverse",endpoint,endpoint)
    socket="localabstract:chrome_devtools_remote"
    local=command("forward","--no-rebind","tcp:0",socket)
    _check(re.fullmatch("[1-9][0-9]{3,4}",local) and 1024<=int(local)<=65535,"android-forward-unconfirmed")
    stack.callback(release,"forward","tcp:"+local,socket)
    return dict(type="android-connect",port=int(local),arch=arch)


def _identity(d):
    return (isinstance(d,dict) and d.get("target")=="chrome" and d.get("platform")=="android" and
            d.get("arch") in ABI and isinstance(d.get("version"),str) and
            re.fullmatch(r"\d+\.\d+\.\d+\.\d+",d["version"]))


class UsbPeer(Peer):
    worker_args=("android-usb",)

    def __init__(self,target,drill,launch,journal,stack):
        self.stack,self.link=stack,None
        super().__init__(target,drill,launch,journal,stack)

    def _pull(self,remaining):
        event=super()._pull(remaining)
        if event["type"]=="android-bind":
            _check(not self.link and not self.handshake,"android-bind-replayed")
            self.link=connect(self.stack,event.get("port"))
            self.send(self.link,remaining)
            event=super()._pull(remaining)
        if event["type"]=="ready":
            _check(self.link and _identity(event) and event["arch"]==self.link["arch"],
                   "android-platform-unconfirmed")
        return event


def audit(marker,stages):
    """Recheck the recorded platform after return, without a phone or the original installation."""
    need(isinstance(marker,dict) and marker.get("schema")==SCHEMA and set(marker)=={"schema","owner","launcher"}
         and all(isinstance(marker[k],str) and HEX.fullmatch(marker[k]) for k in ("owner","launcher")),
         "Invalid Android transport")
    for stage in stages.values():
        plan=stage["manifest"]["plan"]
        need(plan["profile"]["target"]=="chrome" and not plan["profile"].get("gpuLaunch") and
             plan["inputs"] in (SCIENCE_HASH,PAIRS_HASH) and all(j["kind"]=="analysis" for j in stage["requests"]),
             "Android collection requires a scientific analysis")
        first=None
        for event in stage["events"]:
            if event["kind"]=="session":
                device=event.get("device",first)
                need(device and _identity(device) and device_key(device)==device["id"]==event["deviceId"],
                     "Android session identity differs")
                first=device
            elif event["kind"]=="startup-error" and "device" in event:
                device=event["device"]
                need(_identity(device) and device_key(device)==device["id"],"Android startup identity differs")


def program(args):
    from . import __main__ as cli
    need(args.command in ("plan","run","pack") and args.target in (None,"chrome") and
         args.gpu_launch in (None,"default"),"Use plan, run or pack with Android Chrome")
    obj=cli.program(Namespace(**{**vars(args),"target":"chrome","expect_plan":None}))
    need(type(obj) is Collection and all(p.header["inputs"] in (SCIENCE_HASH,PAIRS_HASH) and
         p.profile["target"]=="chrome" and not p.profile.get("gpuLaunch") and
         all(j.row["kind"]=="analysis" for j in p.jobs) for p in obj.plans.values()),
         "Use a registered scientific panel")
    obj.launch=lambda *a,**kw:local_page(*a,peer_type=UsbPeer,**kw)
    obj.header["transport"]["androidUsb"]=dict(schema=SCHEMA,owner=file_sha(ROOT/"port/android.mjs"),
                                               launcher=file_sha(ROOT/"capture/android.py"))
    obj.header["id"]=cli._id(obj.header)
    need(not args.expect_plan or obj.header["id"]==args.expect_plan,"Unexpected Android plan")
    return obj


def resolve_edition(value):
    from probes.menus import catalogue_dinolizer as panels
    registry=panels.registry()
    if value in (None,"selected"):
        value=registry["selected"]
        need(isinstance(value,str) and HEX.fullmatch(value),"Invalid selected edition")
    need(re.fullmatch("[0-9a-f]{1,64}",value),"Expected a hexadecimal dependency prefix")
    pins=set(registry["editions"])|{panels.historical()["identity"]["dependency"]}
    matches=[p for p in pins if HEX.fullmatch(p) and p.startswith(value)]
    need(len(matches)==1,"Unknown or ambiguous edition")
    return matches[0]


def main(argv=None):
    from . import __main__ as cli, edition
    options=ArgumentParser(add_help=False,allow_abbrev=False)
    options.add_argument("--edition")
    options.add_argument("--installed",action="store_true")
    select,rest=options.parse_known_args(argv)
    args=cli.arguments(rest)
    try:
        run=args.command=="run"
        need(not select.installed or run,"--installed is only for run")
        pin=resolve_edition(select.edition) if select.installed or select.edition is not None else None
        if run:
            _serial()
        if select.installed:
            edition.installed(pin)
        with edition.registered(pin,execute=run) if pin else nullcontext():
            obj=program(args)
            if args.command=="plan":
                result=design.describe(cli.suite.preview(obj.header,obj.plans,now=args.at),obj.plans)
                result.update(plan=obj.header["id"],transport=obj.header["transport"],productCalls=0,
                              edition=next(iter(obj.plans.values())).header["build"]["dependency"])
                if args.list:
                    result["requests"]={k:[j.request() for j in v.jobs] for k,v in obj.plans.items()}
            else:
                result=cli.recording(args,obj)
        cli.emit(result)
        return result.get("exitCode",0)
    except (OSError,ValueError,TypeError,KeyError,AttributeError,RuntimeError,subprocess.SubprocessError,Fault) as exc:
        print(str(exc) if isinstance(exc,(Invalid,Fault)) else type(exc).__name__,file=sys.stderr)
        return 1


if __name__=="__main__":
    sys.exit(main())
