"""The application can finish successfully while a requirement is unproven."""
from copy import deepcopy
import math
import unittest

from lab.codec import Invalid, json_equal, sha
from lab.evidence import (assemble, classify, differential, mode_verdict, unmet_capabilities,
                          _verify_mode, validate_checkpoint,verify_elapsed)
from tests.support import raw, make, mode, ready, checkpoint
from tests.test_reports import as_png


def differential_case():
    row = make().jobs[0].row
    left, right = mode(row), mode(row, "mixed")
    a,b = as_png(),as_png()
    a["comparison"]={"status":"baseline","scientific":"INCONCLUSIVE"}
    b["comparison"]={"status":"identical-file", "role":"current", "referenceId":"abc", "candidateId":"def",
       "referenceSha256":a["hash"],"candidateSha256":b["hash"],"width":1000,"height":1000,
       "count":3000000, "colorType":2, "bitDepth":8, "changedPixels":0, "alphaChanged":0,
       "mae":0, "rmse":0, "maxAbs":0, "domain":"decoded-png-samples", "scientific":"INCONCLUSIVE",
       "contract":None, "referenceBackend":"cpu", "candidateBackend":"mixed", "sameBackend":False,
       "channels":3, "changedFraction":0, "bounds":None, "p95Abs":0, "p99Abs":0, "psnrDb":None, "ssim":1}
    left["outputs"][0]["files"]=[a]
    right["outputs"][0]["files"]=[b]
    return {"results":[left,right]}


def altered(file, pixels=3):
    file.update(hash=sha("changed"),sampleSha256=sha("other"))
    rms=(pixels/3000000)**.5
    file["comparison"].update(status="different",changedPixels=pixels,candidateSha256=file["hash"],maxAbs=1,
        bounds=[0,0,pixels,1], changedFraction=pixels/1000000, mae=pixels/3000000, rmse=rms,
        psnrDb=20*math.log10(255/rms), ssim=.999999, ssimMethod="8x8-box-population-colour",
        maxXY=[0,0],maxChannel=0)


class Evidence(unittest.TestCase):
    def setUp(self):
        self.plan = make()
        self.job = self.plan.jobs[0]
        self.hw = ready()["hardware"]
        self.requirements = self.plan.profile["requirements"]

    def check(self,m,**hw):
        return mode_verdict(m,{**self.hw,**hw},self.requirements)

    def test_strict_settings_and_tags(self):
        row = self.job.row
        m = mode(row)
        fingerprints = {"inputs":[sha(row["fixture"])]}
        _verify_mode(self.job,m,fingerprints)
        for changes in ({"params":dict(row["params"], extra=1)},{"operation":"another-task"},
                        {"files":[]},{"partial":True},{"height":500},{"inputSha256":sha("other")}):
            v=deepcopy(m)
            v["outputs"][0].update(changes)
            with self.assertRaises(Invalid):
                _verify_mode(self.job,v,fingerprints)
        self.assertTrue(json_equal({"k":[1.0,2]}, {"k":[1,2.0]}))
        self.assertFalse(json_equal({"k":[True]}, {"k":[1]}))

    def test_accelerated_accepts_only_observed_hardware_paths(self):
        for actual in ("webgpu","mixed","cpu"):
            candidate = mode(self.job.row,actual)
            candidate["requested"]="accelerated"
            self.assertEqual(self.check(candidate)["status"],
                             "FAILED_ACCELERATION" if actual=="cpu" else "PASSED")
            if actual != "cpu":
                self.assertEqual(self.check(candidate,software=True)["status"],"INCONCLUSIVE")
                candidate["outputs"][0].pop("hardwareGPU")
                self.assertEqual(mode_verdict(candidate, self.hw, {"axes":["functional"]})["status"],
                                 "INCONCLUSIVE")

    def test_gpu_capability_requires_a_real_calculation(self):
        m = mode(self.job.row,"webgpu")
        self.assertEqual(self.check(m)["status"],"PASSED")
        for drift in ({"software":True},{"fallback":True},{"adapter":False},{"arithmetic":False},
                      {"software":None}):
            self.assertNotEqual(self.check(m,**drift)["status"], "PASSED")
        m["outputs"][0]["evidence"]=[]
        self.assertEqual(self.check(m)["status"], "INCONCLUSIVE")

    def test_mixed_is_not_a_pure_gpu_run(self):
        m = mode(self.job.row,"mixed")
        m["requested"]="webgpu"
        self.assertEqual(self.check(m)["status"],"FAILED_ACCELERATION")

    def test_receipt_must_be_related_and_admissible(self):
        for change in ({"cache":"hit"},{"completedAfterAck":False},{"numericAdmissible":False},
                       {"actualCpuWork":False},{"operation":"other"},{"actualGpuWork":True}):
            m=mode(self.job.row)
            m["outputs"][0]["receipt"].update(change)
            self.assertEqual(self.check(m)["status"],"INCONCLUSIVE")
        for proof in (["bogus"],["usefulWork.cpu"],["hardware-arithmetic"]):
            m=mode(self.job.row)
            m["outputs"][0].update(evidence=proof,receipt=None)
            self.assertEqual(self.check(m)["status"],"INCONCLUSIVE")
        m=mode(self.job.row)
        m["outputs"][0]["providerExecutions"]={"observed":True,"webgpu":1,"wasm":0,"unknown":0}
        self.assertEqual(self.check(m)["status"],"INCONCLUSIVE")

    def test_scope_and_minimum_checks_must_match_the_operation(self):
        for change in ({"scope":"ela/jpeg-admissible-levels"},{"checks":[{"id":"bogus","ok":True}]}):
            m=mode(self.job.row)
            m["outputs"][0]["science"].update(change)
            self.assertEqual(self.check(m)["status"],"INCONCLUSIVE")

    def test_default_does_not_claim_hardware_from_request(self):
        m = mode(self.job.row,"cpu")
        m.update(acceleration="unknown",actual="unknown")
        v = mode_verdict(m,self.hw,{"axes":["functional"]})
        self.assertEqual(v["axes"]["functional"],"PASSED")
        self.assertEqual(v["status"],"INCONCLUSIVE")

    def test_capability_filter(self):
        req={"capabilities":["hardwareWebGPU","secure","wasmSIMD"],"minThreads":5,"minBufferMiB":129}
        self.assertEqual(unmet_capabilities({"hardware":self.hw},req),["wasmSIMD","minThreads","minBufferMiB"])

    def test_science_requires_an_explicit_scope_and_passing_checks(self):
        m = mode(self.job.row)
        for edit in ({"scope":"none"},{"checks":[]},{"status":"INCONCLUSIVE"}):
            trial=deepcopy(m)
            trial["outputs"][0]["science"].update(edit)
            self.assertEqual(self.check(trial)["status"],"INCONCLUSIVE")
        m["outputs"][0]["science"]["checks"][0]["ok"]=False
        self.assertEqual(mode_verdict(m,self.hw,{"axes":["functional"]})["status"],"FAILED_NUMERICAL")

    def test_cleanup_needs_all_receipts_and_no_artifacts(self):
        for value in (None,False):
            incomplete = mode(self.job.row)
            batch = incomplete["lifecycle"]["phases"]["cleaned"]["batch"]
            if value is None:
                batch.pop("studies")
            else:
                batch["studies"] = value
            self.assertEqual(self.check(incomplete)["status"],"INCONCLUSIVE")
        m = mode(self.job.row)
        m["lifecycle"]["cleanup"].pop()
        self.assertEqual(self.check(m)["status"],"INCONCLUSIVE")
        m["lifecycle"]["phases"]["cleaned"]["batch"]["artifacts"]["bytes"]=1
        self.assertEqual(self.check(m)["status"],"FAILED_CLEANUP")

    def test_memory_limit_is_not_a_zero_default(self):
        m = mode(self.job.row)
        req={"axes":["functional","memory"],"maxAccountedMiB":1}
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"INCONCLUSIVE")
        m["lifecycle"]["runs"]=[{"policy":{"peakAccountedBytes":2**20+1}}]
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"FAILED_MEMORY")
        m["lifecycle"]["runs"][0]["policy"]["peakAccountedBytes"]-=1
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"PASSED")

    def test_raw_cleanup_counters_cannot_be_hidden_by_an_empty_anomaly_list(self):
        for key in ("artifacts","owners","reservation"):
            m=mode(self.job.row)
            phases=m["lifecycle"]["phases"]
            phases["before"]={"registry":{"domains":{"cpu":{"pinnedBytes":1}}},"policy":{"activeReservationBytes":2}}
            if key=="artifacts":
                phases["cleaned"]["batch"]["artifacts"]["retainedResultBlobBytes"]=123
            elif key=="owners":
                phases["cleaned"]["registry"]={"domains":{"cpu":{"pinnedBytes":2}}}
            else:
                phases["cleaned"]["policy"]={"activeReservationBytes":3}
            self.assertEqual(self.check(m)["status"],"FAILED_CLEANUP")

    def test_preview_and_final_have_independent_budgets(self):
        m = {"requested":"auto", "functional":"passed", "outputs":[],
             "proxy":{"firstPresentationMs":130, "finalMs":3000}}
        req = {"axes":["functional","performance"], "maxFirstPreviewMs":200, "maxFinalRenderMs":2500}
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"FAILED_PERFORMANCE")
        m["proxy"]["finalMs"]=1000
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"PASSED")
        del m["proxy"]["firstPresentationMs"]
        self.assertEqual(mode_verdict(m,self.hw,req)["status"],"INCONCLUSIVE")

    def test_differential_proof_is_tied_to_domain_model_and_raster(self):
        base = differential_case()
        self.assertEqual(differential(base),"PASSED")
        for attrs in [{"domainSha256":sha("other")},{"modelRequired":True},{"modelSha256":sha("other")},
                      {"pixelSha256":None},{"params":{"a":1}}]:
            v = deepcopy(base)
            v["results"][1]["outputs"][0].update(attrs)
            self.assertEqual(differential(v),"INCONCLUSIVE")
        for attrs in [{"status":"different"},{"alphaChanged":1},{"candidateSha256":sha("stale")},
                      {"status":"wrong-shape"},{"width":None},{"referenceId":"def"},{"maxAbs":1}]:
            v = deepcopy(base)
            v["results"][1]["outputs"][0]["files"][0]["comparison"].update(attrs)
            self.assertEqual(differential(v),"INCONCLUSIVE")
        base["results"][1]["outputs"][0]["files"][0].pop("width")
        self.assertEqual(differential(base),"INCONCLUSIVE")

    def test_a_real_difference_survives_an_unavailable_third_route(self):
        evidence=differential_case()
        file=evidence["results"][1]["outputs"][0]["files"][0]
        altered(file,1)
        evidence["results"].append({"functional":"not-run","requested":"webgpu","reason":"software-adapter"})
        self.assertEqual(differential(evidence),"FAILED_NUMERICAL")
        checked = classify(evidence,[],{"hardware":self.hw}, {"axes":["functional","differential"]})
        self.assertEqual(checked["status"],"FAILED_NUMERICAL")

    def test_single_mode_never_claims_equivalence(self):
        v=differential_case()
        v["results"].pop()
        self.assertEqual(differential(v),"INCONCLUSIVE")

    def test_one_raster_missing_from_a_series(self):
        d = differential_case()
        for item in d["results"]:
            next_output = deepcopy(item["outputs"][0])
            next_output.update(files=[{"ext":"json", "role":"result", "bytes":20,
                                       "hash":sha(item["requested"])}])
            item["outputs"].append(next_output)
        self.assertEqual(differential(d),"INCONCLUSIVE")

    def test_backend_and_interval_cannot_contradict_recipe(self):
        row = self.job.row
        source = {"inputs":[sha(row["fixture"])]}
        for field in ("backend","requestedByEngine","duration"):
            m = mode(row)
            if field == "backend":
                m["backend"]="auto"
            elif field == "requestedByEngine":
                m["outputs"][0]["requestedByEngine"]="mixed"
            else:
                m["elapsedMs"]=1
            with self.assertRaises(Invalid):
                _verify_mode(self.job,m,source)

    def test_batch_input_is_counted_once(self):
        run={"elapsedMs":1750.5,"inputMs":50,"results":[{"requested":"cpu","elapsedMs":1700.5}]}
        verify_elapsed(run)
        run["results"][0]["elapsedMs"]=1750.5
        with self.assertRaisesRegex(Invalid,"sequential mode durations"):
            verify_elapsed(run)

    def test_portable_controls_pin_rgba_and_bytes_separately(self):
        from lab.controls import PORTABLE_INPUTS, rgba_identity
        from bench import read_profile
        for name in ("portable","portable-color"):
            plan = make(profile=read_profile(name))
            for job in plan.jobs:
                row = job.row
                digest = PORTABLE_INPUTS[row["jpegComponents"],row["fixture"]]
                m = mode(row,fingerprint=digest)
                m["outputs"][0].update(pixelSha256=rgba_identity(row["fixture"]))
                probes = [{"conversion":conversion,"status":"measured","pixels":1000000,
                           "pixelSha256":rgba_identity(row["fixture"]),"agreesWithProduct":True,
                           "changedPixels":0,"alphaChanged":0,"maxAbs":0,"mae":0,"rmse":0}
                          for conversion in ("default","none")]
                m["outputs"][0]["decodeProbes"]=probes
                with self.assertRaises(Invalid):
                    _verify_mode(job,m,{"inputs":[digest]})
                canvas = [{"conversion":v,"status":"unavailable"} for v in ("rgba-direct","rgba-bitmap")]
                m["outputs"][0]["canvasProbes"]=canvas
                _verify_mode(job,m,{"inputs":[digest]})
                probes[0]["flatBlocks"]=dict(blocks=15625,pairs=1750000,nonuniformBlocks=0,
                        unequalPairs=0,nonNeutralPixels=0,maxNeighborChange=0)
                canvas[0]=dict(probes[0],conversion="rgba-direct",flatBlocks=probes[0]["flatBlocks"].copy())
                _verify_mode(job,m,{"inputs":[digest]})
                probes[0]["flatBlocks"]["unequalPairs"]=1
                with self.assertRaises(Invalid):
                    _verify_mode(job,m,{"inputs":[digest]})
                probes[0].pop("flatBlocks")
                self.assertEqual(mode_verdict(m,self.hw,plan.profile["requirements"])["status"],"PASSED")
                m["outputs"][0].update(pixelSha256=sha("changed"))
                with self.assertRaises(Invalid):
                    _verify_mode(job,m,{"inputs":[digest]})
                for probe in probes+canvas[:1]:
                    probe["agreesWithProduct"]=False
                _verify_mode(job,m,{"inputs":[digest]})
                verdict=mode_verdict(m,self.hw,plan.profile["requirements"])
                self.assertEqual((verdict["axes"]["functional"],verdict["status"]),
                                 ("PASSED","FAILED_NUMERICAL"))
                with self.assertRaises(Invalid):
                    _verify_mode(job,m,{"inputs":[sha("changed")]})
                probes[0]["changedPixels"]=1
                with self.assertRaises(Invalid):
                    _verify_mode(job,m,{"inputs":[digest]})

    def test_unverifiable_second_mask_does_not_change_layout(self):
        v=differential_case()
        for m in v["results"]:
            m["outputs"][0]["files"].append({"ext":"png","role":"mask",
                "comparison":{"status":"inconclusive"}})
        self.assertEqual(differential(v),"INCONCLUSIVE")

    def test_difference_after_restart_still_counts(self):
        v=differential_case()
        f=v["results"][1]["outputs"][0]["files"][0]
        altered(f)
        prior=deepcopy(v["results"][0])
        prior["requested"]="auto"
        prior["outputs"][0]["files"][0].update(hash=sha("prior"))
        v["results"].insert(0,prior)
        v.update(restoredModes=["auto"],differentialGap="references-released-on-restart")
        self.assertEqual(differential(v),"FAILED_NUMERICAL")

    def test_bad_score_type_cannot_pass_as_a_number(self):
        for score in [True, ".5", [.2, .3], {}, float("inf")]:
            m=mode(self.job.row)
            m["outputs"][0]["score"]=score
            with self.assertRaises(Invalid):
                _verify_mode(self.job,m,{"inputs":[sha(self.job.row["fixture"])]})

    def test_clashing_receipt_is_not_replayed(self):
        job=self.job
        msg=checkpoint({"row":job.row,"modes":["cpu"],"attempt":"1"})
        data=msg["detail"]
        mode_name,ck = validate_checkpoint(job,data,{},job.modes)
        data["checkpoint"]["output"]["batchMs"]=42
        data["proof"]=sha("different")
        with self.assertRaises(Invalid):
            validate_checkpoint(job,data,{},job.modes)
