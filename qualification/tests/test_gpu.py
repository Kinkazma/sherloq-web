"""Hardware and product receipts answer different questions."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from lab.codec import ROOT, Invalid, load, sha
from lab.evidence import _consistent_work, verify_launch
from lab.report import merge, verify
from lab.suite import BUNDLE
from ledger.gpu import analyze, capability, classify, _issuing_session, _steps, _join, _control, _requests_gpu
from probes.graphics import FLAGS,KEYS,summary
from tests.support import ready, mode, make, simulate
from tests.test_reports import resigned


def trials():
    flags=dict.fromkeys(FLAGS,False)
    p=[]
    for name in KEYS:
        enabled=name in ('enable','full','installed')
        s=flags.copy()
        s['enable-gpu']=name=='enable'
        s['enable-unsafe-swiftshader']=name!='no-software-opt-in'
        p.append(dict(name=name,version='1.0',flags=s,secure=True,isolated=True,
                      request='returned-adapter' if enabled else 'returned-null',api=True,
                      adapter=enabled,arithmetic=enabled,software=False if enabled else None,
                      fallback=False if enabled else None,secondary=True if enabled else None))
    return p+deepcopy(p[::-1])


class ProbeTests(unittest.TestCase):
    def test_launch_contrast_requires_both_surveys_and_equivalent_controls(self):
        readings=trials()
        survey=dict(summary=summary(readings),rows=readings)
        def mode(enabled):
            probe=dict(target="chromium",version="1.0",secure=True,isolated=True,
                enableGpuFlag=enabled,launch="enabled" if enabled else "default",
                arithmetic=enabled,software=False if enabled else None,fallback=False if enabled else None,
                adapter=enabled,exposed=True)
            return dict(probe=probe,request=sha("param"),control=sha("pixels"),accepted=enabled,
                        stage="mixed-verified" if enabled else "adapter-null")
        pair=dict(case="control",repetition=1,before=mode(False),after=mode(True),sameContext=True)
        linked=lambda a,b:_join([a],b)["summary"]["launchSensitive"]
        self.assertEqual(linked(pair,survey),1)
        for field,value in (("after.probe.target","chrome"),("before.probe.version","2.0"),
                            ("after.probe.enableGpuFlag",None),("after.probe.arithmetic",False),
                            ("after.control",None),("before.control",sha("other")),("sameContext",False),
                            ("after.request",sha("new")),("after.accepted",False),
                            ("after.stage","fallback"),("before.stage","no-proof")):
            copy=deepcopy(pair)
            cursor=copy
            for name in field.split(".")[:-1]:
                cursor=cursor[name]
            cursor[field.split(".")[-1]]=value
            self.assertEqual(linked(copy,survey),0)
        unstable=deepcopy(survey)
        unstable["rows"][-1]["version"]="2.0"
        unstable["summary"]=summary(unstable["rows"])
        self.assertEqual(linked(pair,unstable),0)

    def test_contrast_uses_decoded_samples_and_source_domain(self):
        output=dict(inputSha256=sha(1),pixelSha256=sha(2),domainSha256=sha(3),
                    files=[dict(role="result",ext="png",sampleSha256=sha(4),hash=sha(5))])
        m=dict(requested="cpu",functional="passed",actual="cpu",outputs=[output])
        row=dict(result=dict(observation=dict(results=[m])))
        value=_control(row)
        self.assertTrue(value)
        output["files"][0]["hash"]=sha("container")
        self.assertEqual(_control(row),value)
        output["domainSha256"]=sha("changed-domain")
        self.assertNotEqual(_control(row),value)
        output["modelRequired"]=True
        self.assertIsNone(_control(row))
        output.pop("modelRequired")
        output["files"][0].pop("sampleSha256")
        self.assertIsNone(_control(row))

    def test_change_one_variable_in_each_direction(self):
        rows=trials()
        self.assertEqual(summary(rows)['withinDefaultExecutable'],
                         {'enable':'different','no-software-opt-in':'unchanged'})
        for name,flag in [('enable','enable-gpu'),('no-software-opt-in','enable-unsafe-swiftshader')]:
            copy=deepcopy(rows)
            for x in copy:
                if x['name'] in ('default',name):
                    x['flags'][flag]=not x['flags'][flag]
            self.assertEqual(summary(copy)['withinDefaultExecutable'][name],'inconclusive')
        rows[-1]['version']='different'
        self.assertEqual(summary(rows)['byLaunch']['default'],'unstable')

    def test_counterfeit_hardware_and_boolean_integers_fail(self):
        for change in (dict(request='hardware-compute'),dict(api=1),dict(adapter=0),
                       dict(flags={'enable-gpu':True}),dict(secondary=True),dict(arithmetic=True),
                       dict(request='api-missing'),dict(software=False)):
            rows=trials()
            rows[0].update(change)
            with self.assertRaises(Invalid):
                summary(rows)
        rows=trials()
        rows[1]['flags']['ignore-gpu-blocklist']=True
        with self.assertRaises(Invalid):
            summary(rows)

    def test_adapter_request_is_not_dispatch(self):
        data=ready()
        hw=data['hardware']
        hw.update(secure=True,adapterRequest='returned-adapter',webgpu=True,gpuLaunch='enabled')
        data['chromiumGPU']={'enableGpuFlag':True}
        verify_launch(data,{'gpuLaunch':'enabled'})
        with self.assertRaises(Invalid):
            verify_launch(data,{})
        for flag in (1,False):
            with self.assertRaises(Invalid):
                verify_launch(dict(data,chromiumGPU={'enableGpuFlag':flag}),{'gpuLaunch':'enabled'})
        for step in ('device','allocation','transfer','dispatch'):
            self.assertEqual(capability(dict(hw,arithmetic=False,errors=[dict(stage=step)])),step)
        for value,expected in [('returned-null','adapter-null'),('timeout','adapter-timeout'),('rejected','adapter-rejected')]:
            self.assertEqual(capability(dict(hw,adapter=False,adapterRequest=value,arithmetic=False)),expected)
        with self.assertRaises(Invalid):
            verify_launch(dict(data,hardware=dict(hw,adapterRequest='returned-null')),{'gpuLaunch':'enabled'})

    def test_software_loss_and_auto_not_mistaken_for_bad_hardware(self):
        hw=ready()['hardware']
        self.assertEqual(capability(dict(hw,software=True)),'software')
        m=mode(make().jobs[0].row,'auto')
        self.assertEqual(classify(m,hw),'auto-cpu')
        for code,expected in [('GPU_DEVICE_LOST','lost'),('STORAGE_QUOTA','storage'),('MEMORY_LIMIT','memory')]:
            self.assertEqual(classify(dict(m,functional='failed',error={'code':code}),hw),expected)
        m.update(requested='webgpu',actual='mixed')
        self.assertEqual(classify(m,hw),'mixed-target')

    def test_dinolizer_auto_requests_gpu_without_proving_execution(self):
        for operation in ("m2.dinolizer","m2.dinolizer-mini"):
            request=dict(operation=operation,gpuOnly=False)
            for target in ("auto","webgpu","accelerated"):
                self.assertTrue(_requests_gpu(request,target))
                result=dict(requested=target,functional="passed",actual="unknown",outputs=[{}])
                self.assertEqual(classify(result,ready()["hardware"]),"no-proof")
            self.assertFalse(_requests_gpu(request,"cpu"))
        self.assertFalse(_requests_gpu({},"auto"))
        self.assertFalse(_requests_gpu({"operation":"file.digest"},"auto"))
        self.assertTrue(_requests_gpu({"gpuOnly":True},"auto"))
        self.assertTrue(_requests_gpu({},"webgpu"))

    def test_provider_counts_alone_do_not_mean_pure_gpu_or_a_known_cpu_role(self):
        out=dict(operation='detail.gradient',hardwareGPU=True,evidence=['hardware-arithmetic'],
                 providerExecutions=dict(observed=True,webgpu=1,wasm=0,unknown=0))
        for route in ('mixed','webgpu'):
            self.assertFalse(_consistent_work(out,route))
        out['evidence'].append('providerExecutions.webgpu=1')
        self.assertFalse(_consistent_work(out,'mixed'))
        for change in [dict(cpuRole=True),dict(operation='m2.trufor-v3'),
                       dict(providerExecutions=dict(out['providerExecutions'],wasm=1))]:
            self.assertTrue(_consistent_work(dict(out,**change),'mixed'))
            self.assertFalse(_consistent_work(dict(out,**change),'webgpu'))
        out.pop('providerExecutions')
        out['evidence']=['hardware-arithmetic','committed-gpu-work-with-cpu']
        self.assertTrue(_consistent_work(out,'mixed'))
        self.assertFalse(_consistent_work(dict(out,operation='other'),'mixed'))

    def test_original_step_order_and_prior_receipt_are_not_lost(self):
        doc=dict(schema=BUNDLE,plan=dict(steps=[dict(id='z'),dict(id='b'),dict(id='a')]),
                 reports={'a':1,'z':2})
        self.assertEqual(list(_steps(doc)),[(1,'z',2),(3,'a',1)])
        old=dict(session='a',receipts={'cpu':{}})
        r=dict(attempts=[old,dict(session='b')],result={'observation':{'restoredModes':['cpu']}})
        self.assertEqual(_issuing_session(r,'cpu'),'a')
        self.assertEqual(_issuing_session(r,'auto'),'b')
        old.pop('receipts')
        self.assertIsNone(_issuing_session(r,'cpu'))

    def test_second_dispatch_can_break_while_the_station_key_is_unchanged(self):
        def initial(i):
            data=ready(chromiumGPU={'enableGpuFlag':False})
            data['hardware']['recovery']=dict(arithmetic=i==1,reason='destroyed',deliberate=True)
            data['hardware']['errors']=[] if i==1 else [dict(stage='recovery-dispatch')]
            return [(.01,data)]
        with TemporaryDirectory(dir=ROOT/'tests') as d:
            simulate(Path(d),plan=make(limits=dict(jobsPerSession=1)),initialization=initial)
            doc=load(Path(d)/'diagnostic.json')
        result=analyze(doc)
        self.assertEqual(result['summary']['replacementArithmetic'],{'verified':1,'failed':1})
        self.assertEqual(len({m['device'] for m in result['modes']}),1)
        self.assertEqual({m['probe'] for m in result['modes']},{'1.1.1','1.1.2'})
        self.assertEqual(result['probes']['1.1.2']['probeErrors'],['recovery-dispatch'])
        doc['sessions'][1]['sample']['recovery']['arithmetic']=1
        with self.assertRaises(Invalid):
            verify(resigned(doc))

    def test_equivalent_device_keys_in_a_collection_leave_distinct_sessions(self):
        with TemporaryDirectory(dir=ROOT/'tests') as d:
            reports=[]
            for n in (1,2):
                directory=Path(d)/str(n)
                simulate(directory,plan=make(),split=(n,2))
                report=load(directory/'diagnostic.json')
                report['sessions'][0]['sample']['relay']=dict(station=str(n)*32,lease=sha(n))
                reports.append(resigned(report))
            x=analyze(merge(reports))
        self.assertEqual(set(x['probes']),{'1.1.1','1.2.1'})
        self.assertEqual({m['station'] for m in x['modes']},{'1'*32,'2'*32})
