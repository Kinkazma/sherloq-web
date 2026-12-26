"""Only admit compatible model input sets. Implementation changes remain visible."""
from copy import deepcopy
from unittest.mock import patch
import unittest

from lab.codec import Invalid,sha
from plans.catalog import inventory
from .compare import compare, compare_output
from .observations import admit
from .test_compare import fixture, packet


def observation(operation):
    source={m['operation']:m for m in inventory()['standalone']}
    ident=source[operation]
    program,weights=source['m2.trufor-v3']['auxiliary']
    model=dict(schema='sherloq.standalone-model/1',id=ident['id'],graph=ident['graphSha256'],
               code='e'*64,weights=weights['sha256'],program=program['sha256'])
    item=fixture()
    mode=item['modes'][0]
    output=mode['output']['outputs'][0]
    for row in (item['request'],output):
        row.update(operation=operation,catalogOperation=operation)
    item['request']['config']=operation
    output.update(modelRequired=True,modelIdentity=model,
                  modelSha256=sha([model[k] for k in ('id','graph','weights','program')]),
                  providerExecutions=dict(observed=True,webgpu=4,wasm=0,unknown=0))
    return item['request'],mode,output


class Identity(unittest.TestCase):
    def test_identical_omissions_are_not_an_identified_model(self):
        for op in ('m2.dinolizer','m2.dinolizer-mini','m2.trufor-mini2p','m2.trufor-v3','m2.catnet','m2.rita',
                   'ai.localization.focal','analysis.complete','jpeg.comprint','various.median','various.ocr'):
            item=fixture()
            mode=item['modes'][0]
            out=mode['output']['outputs'][0]
            for obj in (item['request'],out):
                obj.update(operation=op,catalogOperation=op)
            with self.subTest(op=op),self.assertRaisesRegex(Invalid,'unverified-model'):
                admit(item['request'],mode)
            for missing in ({},{"modelRequired":False},{"modelRequired":True},{"modelSha256":"a"*64},
                            {"modelRequired":True,"modelSha256":"z"*64}):
                old=dict(out)
                del old["modelRequired"]
                old.update(missing)
                with self.subTest(op=op,values=missing):
                    self.assertEqual(compare_output(old,deepcopy(old))["state"],"unverified-model")

    def test_sparse_models_and_historical_non_model_results(self):
        out=fixture()["modes"][0]["output"]["outputs"][0]
        del out["modelRequired"]
        self.assertEqual(compare_output(out,deepcopy(out))["state"],"paired")
        for algorithm in ("EfficientLoFTR","XFeat","ALIKED rotation","SIFT + LightGlue"):
            candidate=dict(out,operation="tampering.copyMove.sparse",params={"algorithm":algorithm})
            with self.subTest(algorithm=algorithm):
                self.assertEqual(compare_output(candidate,deepcopy(candidate))["state"],"unverified-model")

    def test_standalone_digest_cannot_replace_the_recorded_identity(self):
        for op in ("m2.trufor-v3","m2.trufor-mini2p"):
            request,mode,out=observation(op)
            complete=deepcopy(out)
            del out["modelIdentity"]
            with self.subTest(op=op),self.assertRaisesRegex(Invalid,"invalid-model-identity"):
                admit(request,mode)
            for a,b in ((out,deepcopy(out)),(out,complete),(complete,out)):
                self.assertEqual(compare_output(a,b)["state"],"invalid-model-identity")

    def test_provider_counts_reject_non_measurements(self):
        for value in (True,{'observed':1},{'wasm':-1},{'webgpu':0.1},{'other':'text'}):
            item=fixture()
            mode=item['modes'][0]
            mode['output']['outputs'][0]['providerExecutions']=value
            with self.subTest(provider=value),self.assertRaisesRegex(Invalid,'invalid-provider-counts'):
                admit(item['request'],mode)

    def test_matched_inputs_with_code_and_provider_differences(self):
        for op in ('m2.trufor-v3','m2.trufor-mini2p'):
            request,mode,a=observation(op)
            b=deepcopy(a)
            b['modelIdentity']['code']='b'*64
            b['providerExecutions'].update(webgpu=1,wasm=3)
            result=compare_output(admit(request,mode)[0],b)
            self.assertEqual(result['state'],'paired')
            self.assertEqual(result['codeSha256'],['e'*64,'b'*64])
            self.assertEqual([x['wasm'] for x in result['providerExecutions']],[0,3])

    def test_bad_inputs_with_recomputed_hash(self):
        for op in ('m2.trufor-v3','m2.trufor-mini2p'):
            for key in ('id','graph','program','weights','swap','schema','code','extra'):
                request,mode,out=observation(op)
                model=out['modelIdentity']
                if key=='swap':
                    model['weights'],model['program']=model['program'],model['weights']
                else:
                    model[key]='bad' if key=='code' else 'b'*64
                out['modelSha256']=sha([model[k] for k in ('id','graph','weights','program')])
                with self.subTest(op=op,key=key),self.assertRaises(Invalid):
                    admit(request,mode)
                with self.subTest(op=op,key=key):
                    self.assertIn(compare_output(out,deepcopy(out))["state"],
                                  ("invalid-model-identity","unbound-model-identity"))


class DinoIdentity(unittest.TestCase):
    models={
        "m2.dinolizer":("4339b4eac9909ed772bc52fcfec8d77325a35320fdf89729a8a8885ef27394af",128,"FP32"),
        "m2.dinolizer-mini":("6cca13e40a5fb45c97d0422f817e761e4a75a0e88c7552c1a41433e0aff09735",256,"FP8 E4M3 / FP16 / FP32"),
    }

    def sample(self,op):
        item=fixture()
        request,mode=item["request"],item["modes"][0]
        mode.update(requested="auto",actual="unknown")
        mode["output"].update(requested="auto",acceleration="unchecked")
        out=mode["output"]["outputs"][0]
        out.pop("score")
        for row in (request,out):
            row.update(operation=op,catalogOperation=op,params={})
        request.update(config=op,paramsSha256=sha({}))
        weights,stride,precision=self.models[op]
        out.update(modelRequired=True,modelSha256=weights,dinolizer=dict(
            checkpoint="96cb26f2536919d67b75a5aff195b683a1d8590fe596e6f1260ab7950883e2a2",
            stride=stride,precision=precision,probabilitySha256="a"*64,dispatches=2,readbackBytes=4096))
        return request,mode,out

    def test_profiles_are_admitted_without_changing_measurements(self):
        for op in self.models:
            request,mode,out=self.sample(op)
            before=deepcopy(mode)
            self.assertEqual(admit(request,mode),[out])
            self.assertEqual(mode,before)
            self.assertEqual(compare_output(out,deepcopy(out))["state"],"paired")

    def test_map_digest_is_independent_of_rendered_files(self):
        for op in self.models:
            a=self.sample(op)[2]
            b=deepcopy(a)
            for same in (True,False):
                if not same:
                    b["dinolizer"]["probabilitySha256"]="b"*64
                paired=compare_output(a,b)
                self.assertEqual(paired["state"],"paired")
                self.assertEqual(paired["files"][0]["state"],"identical-samples")
                self.assertEqual(paired["modelSha256"],self.models[op][0])
                self.assertEqual(paired["dinolizer"],{"probabilitySha256Equal":same})
            b["dinolizer"]=deepcopy(a["dinolizer"])
            b["files"][0]["hash"]="c"*64
            self.assertTrue(compare_output(a,b)["dinolizer"]["probabilitySha256Equal"])

    def test_historical_map_gaps_do_not_imply_equality(self):
        for op in self.models:
            full=self.sample(op)[2]
            for field in ("dinolizer","probabilitySha256"):
                old=deepcopy(full)
                if field=="dinolizer":
                    del old[field]
                else:
                    del old["dinolizer"][field]
                for a,b,flags in ((old,old,[False,False]),(old,full,[False,True]),(full,old,[True,False])):
                    paired=compare_output(a,b)
                    self.assertEqual(paired["state"],"invalid-dinolizer-receipt")
                    self.assertEqual(paired["dinolizer"],{"probabilitySha256Available":flags})

    def test_backend_conflicts_at_each_recording_level(self):
        for op in self.models:
            for field in ("mode","result","output","declaration","signals","dispatches","observed","actualGpuWork"):
                request,mode,out=self.sample(op)
                route=out["declaration"]=dict(actual="webgpu",signals=dict(actualBackend="webgpu",
                    gpuExecution=dict(observed=True,actualGpuWork=True,dispatches=2)))
                result=mode["output"]
                out["actual"]="webgpu"
                self.assertEqual(admit(request,mode),[out])
                if field in ("mode","result","output","declaration"):
                    {"mode":mode,"result":result,"output":out,"declaration":route}[field]["actual"]="cpu"
                elif field=="signals":
                    route["signals"]["actualBackend"]="cpu"
                else:
                    route["signals"]["gpuExecution"][field]=3 if field=="dispatches" else False
                with self.subTest(op=op,field=field),self.assertRaisesRegex(Invalid,"dinolizer-backend-conflict"):
                    admit(request,mode)
                if field not in ("mode","result"):
                    self.assertEqual(compare_output(out,deepcopy(out))["state"],"dinolizer-backend-conflict")

    def test_requested_cpu_and_malformed_route_are_not_absence(self):
        for op in self.models:
            for field in ("requested","backend","requestedByEngine","declaration"):
                request,mode,out=self.sample(op)
                if field=="requested":
                    mode["requested"]=mode["output"]["requested"]="cpu"
                elif field=="backend":
                    mode["output"]["backend"]="cpu"
                else:
                    out[field]=[] if field=="declaration" else "cpu"
                with self.subTest(op=op,field=field),self.assertRaises(Invalid):
                    admit(request,mode)

    @patch("science.observations.rows",side_effect=lambda d,**k:[d["row"]])
    def test_packet_reports_the_side_missing_evidence(self,reads):
        for op in self.models:
            item=fixture()
            request,mode,out=self.sample(op)
            item.update(request=request,modes=[mode])
            left,right=packet(item,"a"),packet(deepcopy(item),"b")
            self.assertEqual(compare(left,right)["positions"],{"paired":1})
            mode["actual"]=out["actual"]="cpu"
            row,=compare(left,right)["rows"]
            self.assertEqual(row["state"],"missing-evidence")
            self.assertEqual(row["left"]["unavailable"],"dinolizer-backend-conflict")
            self.assertNotIn("unavailable",row["right"])
            mode["actual"]=out["actual"]="unknown"
            del out["dinolizer"]
            row,=compare(left,right)["rows"]
            self.assertEqual(row["left"]["unavailable"],"invalid-dinolizer-receipt")
            self.assertEqual(row["left"]["probabilitySha256Available"],[False])
            self.assertNotIn("unavailable",row["right"])

    def test_direct_comparison_cannot_pair_matching_omissions(self):
        for op in self.models:
            for key in ("modelSha256","modelRequired","dinolizer"):
                out=self.sample(op)[2]
                del out[key]
                with self.subTest(op=op,missing=key):
                    self.assertEqual(compare_output(out,deepcopy(out))["state"],
                                     "invalid-dinolizer-receipt" if key=="dinolizer" else "unverified-model")
            complete=self.sample(op)[2]
            old=deepcopy(complete)
            del old["dinolizer"]
            for a,b in ((complete,old),(old,complete)):
                self.assertEqual(compare_output(a,b)["state"],"invalid-dinolizer-receipt")

    def test_profile_swaps_and_missing_fields(self):
        for op in self.models:
            other,=set(self.models)-{op}
            alternate=self.sample(other)[2]
            for block in (None,"dinolizer"):
                fields=("modelSha256","modelRequired","dinolizer") if block is None else alternate[block]
                for key in fields:
                    request,mode,out=self.sample(op)
                    target=out[block] if block else out
                    del target[key]
                    with self.subTest(op=op,missing=key),self.assertRaises(Invalid):
                        admit(request,mode)
                    if key in ("modelSha256","dinolizer","stride","precision"):
                        target[key]=(alternate[block] if block else alternate)[key]
                        with self.subTest(op=op,swapped=key),self.assertRaises(Invalid):
                            admit(request,mode)

    def test_reject_invalid_telemetry_and_unrelated_operations(self):
        for op in self.models:
            changes=[("checkpoint","a"*64),("probabilitySha256","a"*63),("probabilitySha256","z"*64),
                     ("stride",float(self.models[op][1])),("extra",1)]
            changes.extend((key,bad) for key in ("dispatches","readbackBytes")
                           for bad in (True,0,-1,1.0,2**53,None))
            for key,bad in changes:
                request,mode,out=self.sample(op)
                out["dinolizer"][key]=bad
                with self.subTest(op=op,key=key,bad=bad),self.assertRaises(Invalid):
                    admit(request,mode)
            request,mode,out=self.sample(op)
            for row in (request,out):
                row.update(operation="m2.catnet",catalogOperation="m2.catnet")
            request["config"]="m2.catnet"
            with self.assertRaises(Invalid):
                admit(request,mode)
