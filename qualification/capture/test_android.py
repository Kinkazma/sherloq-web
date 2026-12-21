"""Synthetic USB, worker, output digests and time. No product, image, ADB or browser."""
from contextlib import ExitStack, redirect_stderr
from io import StringIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from lab.codec import Invalid, encode, sha
from lab.runtime import Fault, Process
from port.receipts import PROTOCOL
from probes.menus import catalogue_dinolizer as panels
from plans import catalog
from science.compare import compare
from tests.support import FakeClock, ready
from . import __main__ as cli, android, edition, packet
from .test_packet import reseal


class Android(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("subprocess.Popen",side_effect=AssertionError("No subprocess")))
        self.enterContext(patch.dict(os.environ,{"SHERLOQ_ANDROID_USB":"DEVICE123","SHERLOQ_PANEL_PIPE":"0"}))
        self.commands=[]
        self.devices="List of devices attached\nDEVICE123 device usb:1-1 model:test"
        self.enterContext(patch.object(android,"_adb",self.adb))

    def adb(self,*args):
        self.commands.append(args)
        if args==("devices","-l"):
            return self.devices
        self.assertEqual(args[:2],("-s","DEVICE123"))
        match args[2:]:
            case ("shell","getprop","ro.product.cpu.abi"):return "arm64-v8a"
            case ("reverse","--no-rebind","tcp:7123","tcp:7123"):return ""
            case ("forward","--no-rebind","tcp:0","localabstract:chrome_devtools_remote"):return "8321"
            case ("forward","--list"):return "DEVICE123 tcp:8321 localabstract:chrome_devtools_remote"
            case ("reverse","--list"):return "UsbFfs tcp:7123 tcp:7123"
            case ("forward","--remove","tcp:8321")|("reverse","--remove","tcp:7123"):return ""
            case _:self.fail("Unexpected device operation")

    def test_planning_is_offline_and_transport_is_bound(self):
        for suite in ("science-smoke","science-pairs"):
            args=cli.arguments(["plan",suite,"--target","chrome"])
            page=cli.program(args)
            phone=android.program(args)
            self.assertNotEqual(page.header["id"],phone.header["id"])
            self.assertEqual(page.header["steps"],phone.header["steps"])
            self.assertEqual(phone.header["transport"]["androidUsb"]["schema"],android.SCHEMA)
            args.expect_plan=page.header["id"]
            with self.assertRaises(Invalid):
                android.program(args)
        for args in (["page-full"],["science-smoke","--target","webkit"],["science-smoke","--gpu-launch","enabled"]):
            with self.assertRaises(Invalid):
                android.program(cli.arguments(["plan",*args]))
        self.assertEqual(self.commands,[])

    def test_reject_unbound_ambiguous_network_and_emulator(self):
        one=self.devices
        for listing in (one+"\nother device usb:2",one.replace("DEVICE123","OTHER"),
                        one.replace("usb:","wifi:"),one.replace("test","sdk_test"),one.replace("device ","offline ")):
            self.devices=listing
            with self.assertRaises(Fault),ExitStack() as stack:
                android.connect(stack,7123)
        for value in ("","emulator-5554","example:3333"):
            with patch.dict(os.environ,{"SHERLOQ_ANDROID_USB":value}),self.assertRaises(Fault),ExitStack() as stack:
                android.connect(stack,7123)
        self.assertEqual(self.commands,[("devices","-l")]*5)

    def test_registered_plans_preserve_catalogue_and_resolve_only_unique_prefixes(self):
        initial=catalog.CATALOG
        pin=panels.registry()["selected"]
        plans=[]
        with patch.object(cli,"emit",side_effect=plans.append),patch.object(edition,"installed") as mount:
            for value in (pin[:8],pin,"selected"):
                self.assertEqual(android.main(["--edition",value,"plan","science-smoke"]),0)
                self.assertEqual(catalog.CATALOG,initial)
            self.assertEqual(android.main(["plan","science-smoke"]),0)
            with redirect_stderr(StringIO()):
                self.assertEqual(android.main(["--installed","plan","science-smoke"]),1)
            mount.assert_not_called()
        self.assertEqual(plans[:3],[plans[0]]*3)
        self.assertEqual((plans[0]["edition"],plans[0]["total"],plans[0]["productCalls"]),(pin,4,0))
        self.assertEqual(plans[3]["plan"],plans[0]["plan"])
        ambiguous={pin[:8]+digit*56:{} for digit in "01"}
        with patch.object(panels,"registry",return_value={"editions":ambiguous}):
            for value in (pin[:8],"not-a-pin","0"*64):
                with self.assertRaises(Invalid):
                    android.resolve_edition(value)
        self.assertEqual(self.commands,[])

    def test_installed_dispatch_requests_fresh_verification_before_recording(self):
        pin=panels.registry()["selected"]
        # Stop at the API boundary. No local extraction, recording or worker.
        offline=edition.registered
        with patch.object(edition,"installed") as mount,patch.object(edition,"registered",
                side_effect=lambda pin,execute:offline(pin)) as registration, \
             patch.object(cli,"recording",return_value={}) as record,patch.object(cli,"emit"):
            self.assertEqual(android.main(["--edition",pin[:8],"--installed","run","science-smoke",
                                         "--out","not-created"]),0)
            mount.assert_called_once_with(pin)
            registration.assert_called_once_with(pin,execute=True)
            stage=record.call_args.args[1].plans["smoke"]
            self.assertEqual(stage.header["build"]["dependency"],pin)
            self.assertEqual(stage.profile["target"],"chrome")
        self.assertEqual(self.commands,[])

    def test_worker_failure_and_partial_binding_release_only_owned_mappings(self):
        with self.assertRaises(EOFError),ExitStack() as stack:
            android.connect(stack,7123)
            raise EOFError
        self.assertEqual([cmd[2:] for cmd in self.commands if "--remove" in cmd],
                         [("forward","--remove","tcp:8321"),("reverse","--remove","tcp:7123")])
        self.commands.clear()
        def partial(*args):
            if "forward" in args:raise Fault("HARNESS_ERROR","no-forward")
            return self.adb(*args)
        with patch.object(android,"_adb",partial),self.assertRaises(Fault),ExitStack() as stack:
            android.connect(stack,7123)
        self.assertEqual(self.commands[-1][2:],("reverse","--remove","tcp:7123"))

    def test_replaced_mapping_is_not_removed_or_counted_as_released(self):
        def replaced(*args):
            if args[2:]==("forward","--list"):return "DEVICE123 tcp:8321 tcp:9999"
            return self.adb(*args)
        with patch.object(android,"_adb",replaced),self.assertRaisesRegex(Fault,"release-unconfirmed"),ExitStack() as stack:
            android.connect(stack,7123)
        self.assertEqual([cmd[2:] for cmd in self.commands if "--remove" in cmd],[("reverse","--remove","tcp:7123")])

    def run_double(self,path,mobile):
        args=cli.arguments(["run","science-smoke","--target","chrome","--out",str(path)])
        obj=(android.program if mobile else cli.program)(args)
        obj.clock=FakeClock()
        def launch(peer,command,env):
            self.assertEqual(command[-1],"android-usb" if mobile else "none")
            self.assertNotIn("SHERLOQ_ANDROID_USB",env)
            peer.p=SimpleNamespace(returncode=0)
            greeting=dict(schema=PROTOCOL,session=uuid4().hex,page=uuid4().hex)
            peer.events=[ready(target="chrome",platform="android" if mobile else "darwin",
                               arch="arm64-v8a" if mobile else "arm64",version="139.0.7100.2",
                               inputs=android.SCIENCE_HASH,wire=greeting)]
            if mobile:peer.events.insert(0,dict(type="android-bind",port=7123))
        def send(peer,message,remaining):
            if message.get("type")=="android-connect":
                self.assertEqual(message,dict(type="android-connect",port=8321,arch="arm64-v8a"))
            elif message.get("type")=="commit":
                peer.events.append(dict(message,type="page-confirmed"))
            else:
                self.assertIs(message["collect"],True)
                self.assertIsNone(message["timeout"])
                row=message["row"]
                width,height=row["native"]
                file=dict(ext="png",hash=sha("encoded"),sampleSha256=sha("pixels"),role="result",
                          width=width,height=height,bitDepth=8,colorType=2)
                out=dict(state="done",partial=False,operation=row["operation"],params=row["params"],
                         catalogOperation=row["catalogOperation"],modelRequired=False,fileCount=1,files=[file],
                         inputSha256=row["inputHashes"][0],width=width,height=height,
                         pixelSha256=sha("decoded"),domainSha256=sha("domain"))
                result={k:row[k] for k in ("id","config","operation","fixture","sizeMP")}
                result.update(inputs=row["inputHashes"],results=[dict(requested="cpu",backend="cpu",
                              actual="unknown",functional="reported",outputs=[out])])
                wire=dict(session=peer.handshake["session"],serial=peer.last+1,attempt=message["attempt"],
                          kind="end",previousRetransmissions=0)
                peer.events.append(dict(type="result",attempt=message["attempt"],wire=wire,result=result))
        with patch.object(Process,"__init__",launch),patch.object(Process,"close",lambda p:None), \
             patch.object(Process,"receive",lambda p,r:p.events.pop(0)),patch.object(Process,"send",send):
            self.assertEqual(obj.execute()["exitCode"],0)
        doc=packet.collect(obj)
        with patch.object(android,"audit",wraps=android.audit) as check:
            packet.verify(doc)
            self.assertEqual(check.call_count,int(mobile))
        return doc

    def test_same_return_and_comparator_with_platform_audit(self):
        with TemporaryDirectory() as work:
            mac=self.run_double(Path(work)/"mac",False)
            phone=self.run_double(Path(work)/"phone",True)
        self.assertNotIn(b"DEVICE123",encode(phone))
        pairs=compare(mac,phone)
        self.assertEqual(pairs["positions"],{"paired":4})
        self.assertEqual(pairs["exports"],{"identical-samples":4})
        for row in pairs["rows"]:
            self.assertNotEqual(row["left"]["device"],row["right"]["device"])
        ev=next(e for e in phone["stages"]["smoke"]["events"] if e["kind"]=="session")
        ev["device"]["platform"]="darwin"
        with self.assertRaisesRegex(Invalid,"Android session"):
            android.audit(phone["plan"]["transport"]["androidUsb"],phone["stages"])
        reseal(phone)
        with self.assertRaises(Invalid):
            packet.verify(phone)
