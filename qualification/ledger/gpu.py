"""Locate the earliest observed obstacle. Reuses verification, never starts a browser."""
from __future__ import annotations

from collections import Counter
import re
from lab.codec import encode, load, need, sha
from lab.comparison import fragments, station
from lab.evidence import PASS, _acceleration, gpu_capable
from lab.plan import AUTO_WEBGPU
from lab.report import verify
from lab.suite import verify_bundle, BUNDLE

GPU={"accelerated","webgpu","mixed"}
HINTS={
 "no-context":"Vérifier le contexte sécurisé et l’exposition de l’API avant le moteur.",
 "not-exposed":"Relever l’API dans le même contexte et la même version du navigateur.",
 "adapter-null":"Rejouer le même binaire avec une seule variable de lancement et vérifier la politique GPU du navigateur.",
 "adapter-timeout":"Chronométrer la demande d’adaptateur seule dans une session neuve.",
 "adapter-rejected":"Examiner la catégorie de rejet de la demande d’adaptateur.",
 "adapter-missing":"Relever explicitement le résultat de la demande d’adaptateur, y compris null et les exceptions.",
 "software":"Comparer avec un adaptateur matériel identifié et un calcul relu.",
 "unidentified-adapter":"La nature de l’adaptateur reste indéterminée. Garder la preuve arithmétique séparée.",
 "device":"Vérifier la création d’un périphérique sur cet adaptateur.",
 "allocation":"Comparer les tailles de tampons et la limite exposée, puis réduire la taille du témoin.",
 "transfer":"Isoler l’écriture et la relecture du même tampon avant tout calcul.",
 "dispatch":"Vérifier compilation, soumission, achèvement et relecture arithmétique.",
 "no-proof":"Obtenir un reçu de travail utile et les compteurs d’exécution du fournisseur.",
 "not-registered":"Vérifier le routage de cette configuration précise dans le catalogue.",
 "manual-exclusion":"Conserver l’exclusion prévue par la recette, séparée des défauts matériels.",
 "fallback":"Identifier le premier repli dans les compteurs de l’opération et refaire la demande sur la même entrée.",
 "mixed-target":"Distinguer une cible GPU intégrale d’un calcul partagé avec le CPU.",
 "wrong-target":"Comparer le moteur demandé à la voie effective et à son reçu.",
 "failure":"Rejouer le même identifiant et isoler la première phase applicative en échec.",
 "memory":"Relever les allocations et la limite de politique mémoire au premier refus, puis diminuer la taille.",
 "storage":"Vérifier les écritures temporaires indépendamment de la mémoire GPU.",
 "lost":"Comparer le motif de perte du périphérique au résultat du premier calcul après réouverture.",
 "timeout":"Distinguer le délai du superviseur des erreurs de la file ou du périphérique.",
 "view-unavailable":"Vérifier les couches effectivement offertes par cette variante du modèle.",
 "not-observed":"Reprendre le journal et les prérequis. Aucune exécution de ce mode n’est attestée.",
 "incompatible":"Le témoin est disponible mais la demande a été refusée. Contrôler la voie retenue pour cette tâche.",
}
REASONS={"no-registered-gpu-path":"not-registered","gpu-only":"manual-exclusion",
         "software-adapter":"software","unverified-adapter":"unidentified-adapter",
         "view-unavailable":"view-unavailable"}
CODES={"MEMORY_LIMIT":"memory","GPU_OUT_OF_MEMORY":"memory","OUT_OF_MEMORY":"memory",
       "STORAGE_IO":"storage","STORAGE_QUOTA":"storage","DEVICE_LOST":"lost","GPU_DEVICE_LOST":"lost",
       "TIMEOUT":"timeout","no-contact":"timeout","case-deadline":"timeout"}
OBSTACLES={"contradictory-receipt","unresolved-provider-executions","empty-provider-executions",
           "conflicting-gpu-work","conflicting-cpu-work","unverified-useful-work","hardware-unconfirmed",
           "unverified-jpeg-stored-work","unverified-provider","no-execution-receipt","target-not-met",
           "provider-fallback","software-adapter","provider-count-without-cpu-role",
           "gpu-work-without-cpu-role","unobserved-main-graph","conflicting-jpeg-work"}


def capability(hw):
    if hw.get("secure") is False:
        return "no-context"
    if hw.get("webgpu") is False:
        return "not-exposed"
    if not hw.get("adapter"):
        return {"returned-null":"adapter-null","timeout":"adapter-timeout","rejected":"adapter-rejected"
                }.get(hw.get("adapterRequest"),"adapter-missing")
    if hw.get("software") is True or hw.get("fallback") is True:
        return "software"
    if not hw.get("arithmetic"):
        for e in hw.get("errors") or ():
            if e.get("stage") in ("device","allocation","transfer","dispatch"):
                return e["stage"]
        return "dispatch"
    if not gpu_capable(hw):
        return "unidentified-adapter"
    return "available"


def probe(data):
    h=data["hardware"]
    cdp=data.get("chromiumGPU") or {}
    stage=capability(h)
    stages={"adapter","device","allocation","transfer","dispatch","destroy","recovery-device",
            "recovery-adapter","recovery-dispatch","adapter-info","webgl","wasm-threads","wasm-simd"}
    # CDP and WebGL are corroborating information, never evidence of a WebGPU operation.
    features=cdp.get("features")
    return dict(target=data["target"],version=data["version"] if re.fullmatch(r"[0-9.]{1,48}",data["version"]) else None,
        launch=h.get("gpuLaunch","default"),enableGpuFlag=cdp.get("enableGpuFlag"),
        flagObserved=type(cdp.get("enableGpuFlag")) is bool,
        cdpStatus=features if features in ("enabled","disabled","unavailable_software","disabled_off",
            "disabled_software","unavailable_off","enabled_on","enabled_force","unavailable") else None,
        secure=h.get("secure"),isolated=h.get("isolated"),exposed=h.get("webgpu"),adapter=h.get("adapter"),
        software=h.get("software"),fallback=h.get("fallback"),arithmetic=h.get("arithmetic"),
        transferChecked=bool(h.get("transfer")),deviceReopened=(h.get("recovery") or {}).get("arithmetic"),
        initialStage=stage,probeErrors=[e.get("stage") for e in (h.get("errors") or ()) if e.get("stage") in stages],
        suggestion=HINTS.get(stage))


def classify(mode,hw):
    requested=mode["requested"]
    actual=mode.get("actual","unknown")
    if mode.get("functional")=="not-run":
        reason=mode.get("reason")
        if reason=="no-verified-dispatch":
            stage=capability(hw)
            return "incompatible" if stage=="available" else stage
        return REASONS.get(reason,"not-observed")
    if mode.get("functional")!="passed":
        codes=[(e.get("error") or {}).get("code") for e in (mode,*mode.get("outputs",[]))]
        return next((CODES[k] for k in codes if k in CODES),"failure")
    state=mode.get("acceleration")
    if state=="fallback":
        return "fallback"
    if state=="software":
        return "software"
    if state=="mixed-target" or requested=="webgpu" and actual=="mixed":
        return "mixed-target"
    if _acceleration(mode,hw)=="FAILED_ACCELERATION":
        return "wrong-target"
    if _acceleration(mode,hw)==PASS:
        if actual=="cpu":
            return "auto-cpu" if requested=="auto" else "cpu-control"
        return "mixed-verified" if actual=="mixed" else "webgpu-verified"
    if not mode.get("outputs") and requested not in GPU:
        return "scenario-no-route"
    if actual in ("mixed","webgpu") and capability(hw)!="available":
        return capability(hw)
    return "no-proof"


def _readings(meta,step,step_id,part):
    device=meta.get("device")
    if not device:
        return {}
    rows={}
    for i,session in enumerate(meta["sessions"],1):
        extra=session.get("sample") or {}
        hw={**device["hardware"],**{k:extra[k] for k in
            ("allocation","transfer","dispatch","errors","recovery") if k in extra}}
        data=dict(device,hardware=hw)
        if "chromiumGPU" in extra:
            data["chromiumGPU"]=extra["chromiumGPU"]
        if i>1:
            # A legacy document kept only the first survey for some fields.
            if "chromiumGPU" not in extra:
                data["chromiumGPU"]=None
            if "recovery" not in extra:
                hw.pop("recovery",None)
        label=f"{step}.{part}.{i}"
        rows[session["session"]]=(label,hw,dict(probe(data),device=device["id"],step=step,
             stepId=step_id,shard=part,session=i,deliberateDestroy=(hw.get("recovery") or {}).get("deliberate")))
    return rows


def _issuing_session(row,target):
    attempts=row["attempts"]
    obs=(row.get("result") or {}).get("observation",{})
    if target in obs.get("restoredModes",[]):
        return next((a["session"] for a in attempts[:-1] if target in a.get("receipts",{})),None)
    return attempts[-1]["session"] if attempts else None


def _steps(doc):
    if doc["schema"]!=BUNDLE:
        yield 1,None,doc
        return
    for i,spec in enumerate(doc["plan"]["steps"],1):
        if spec["id"] in doc["reports"]:
            yield i,spec["id"],doc["reports"][spec["id"]]


def _requests_gpu(request,target):
    # Auto can select a WebGPU-only recipe without proving execution.
    operation=request.get("operation")
    return (target in GPU or bool(request.get("gpuOnly")) or
            target=="auto" and isinstance(operation,str) and operation in AUTO_WEBGPU)


def analyze(doc):
    is_suite=doc["schema"]==BUNDLE
    verdict=verify_bundle(doc) if is_suite else verify(doc)
    reports=list(_steps(doc))
    probes,log={},[]
    for step,step_id,rep in reports:
        contexts={}
        for meta,rows in fragments(rep):
            part=meta.get("index") or rep["partition"]["index"]
            probes_by_session=_readings(meta,step,step_id,part)
            for label,_,reading in probes_by_session.values():
                probes[label]=reading
            post,binding,_=station(rep["plan"]["profile"],meta["sessions"])
            for row in rows:
                contexts[row["request"]["id"]]=(probes_by_session,post,binding)
        for r in rep["records"]:
            q=r["request"]
            context,post,binding=contexts[q["id"]]
            result=r["result"] or {}
            obs=result.get("observation",{})
            modes={m["requested"]:m for m in obs.get("results",[])}
            for target in q["modes"]:
                label,hardware,_=context.get(_issuing_session(r,target),(None,{},None))
                mode=modes.get(target)
                if mode is None:
                    code=(result.get("error") or {}).get("code")
                    stage=CODES.get(code,CODES.get(result.get("status"),"not-observed"))
                else:
                    stage=classify(mode,hardware)
                mode=mode or {}
                outputs=mode.get("outputs",[])
                actual=mode.get("actual")
                log.append(dict(step=step,stepId=step_id,probe=label,station=post,binding=binding,
                    restored=target in obs.get("restoredModes",[]),
                    task=q["id"],diagnostic=rep["sha256"],device=r["device"],
                    requested=target,attempts=len(r["attempts"]),requestedGPU=_requests_gpu(q,target),
                    recipe=mode.get("backend") if mode.get("backend") in ("auto","cpu","webgpu") else None,
                    ran=mode.get("functional") in ("failed","passed"),
                    observed=actual if actual in ("webgpu","mixed","cpu") else None,
                    taskStatus=result.get("status","PENDING"),taskNumerical=result.get("axes",{}).get("scientific"),
                    differential=result.get("axes",{}).get("differential"),
                    issueCodes=sorted({s for o in outputs for s in o.get("evidence",[]) if s in OBSTACLES}),
                    receiptCount=sum(bool(o.get("receipt")) for o in outputs),
                    providerCount=sum(bool(o.get("providerExecutions")) for o in outputs),stage=stage))
    tally=Counter(r["stage"] for r in log)
    reopen=Counter("unreported" if row["deviceReopened"] is None else
                   "verified" if row["deviceReopened"] is True else "failed" for row in probes.values())
    data=dict(schema="sherloq.gpu-diagnostic/1",source=doc["sha256"],probes=probes,
        summary=dict(sourceExitCode=verdict["exitCode"],reportedSteps=len(reports),
            sessions=len(probes),replacementArithmetic=dict(sorted(reopen.items())),
            unlinkedModes=sum(r["probe"] is None for r in log),
            modes=len(log),observedModes=sum(r["ran"] for r in log),
            requestedGPU=sum(r["requestedGPU"] for r in log),
            provenMixed=tally["mixed-verified"],provenGPU=tally["webgpu-verified"],
            byStage=dict(sorted(tally.items())),productOperationsExecuted=0),
        hints={k:HINTS[k] for k in tally if k in HINTS},modes=log)
    return dict(data,sha256=sha(data))


def _control(r):
    results=(r.get("result") or {}).get("observation",{}).get("results",[])
    cpus=[m for m in results if m["requested"]=="cpu" and m.get("functional")=="passed"
          and m.get("actual")=="cpu" and len(m.get("outputs",[]))==1]
    if len(cpus)!=1:
        return None
    o=cpus[0]["outputs"][0]
    png=[f.get("sampleSha256") for f in o["files"] if f["ext"]=="png" and f["role"]=="result"]
    if not png or not all(png) or o.get("modelRequired"):
        return None
    inputs=[o.get(k) for k in ("inputSha256","pixelSha256","domainSha256")]
    if not all(inputs):
        return None
    return sha([inputs,png])


def _join(rows,reading):
    """Evidence about the same protocol and launch family, never an identity claim about a host."""
    state=reading["summary"]
    diff=state["withinDefaultExecutable"]
    values=state["byLaunch"]
    expected=values["default"]=="returned-null" and values["enable"]=="hardware-compute"
    matched=diff["enable"]=="different" and expected
    rows_by_name={row["name"]:row for row in reading["rows"]}
    trials=[]
    for pair in rows:
        a,b=pair["before"],pair["after"]
        def links(entry,launch):
            probe=entry.get("probe") or {}
            ref=rows_by_name[launch]
            return (probe.get("target")=="chromium" and probe.get("version")==ref.get("version")
                    and probe.get("secure") is True and probe.get("isolated") is True
                    and probe.get("launch")==("enabled" if launch=="enable" else "default")
                    and probe.get("enableGpuFlag") is (launch=="enable")
                    and all(key in ref and key in probe and probe[key]==ref[key] for key in
                            ("adapter","arithmetic","software","fallback"))
                    and probe.get("exposed") is True)
        same_control=bool(a["control"] and a["control"]==b["control"])
        same_settings=bool(pair["sameContext"] and a["request"]==b["request"])
        linked=matched and all((links(a,"default"),links(b,"enable")))
        route=b["stage"] in ("mixed-verified","webgpu-verified")
        status=("launch-sensitive" if linked and same_settings and same_control and
                a["stage"]=="adapter-null" and route and b["accepted"] else "not-established")
        trials.append(dict(case=pair["case"],repetition=pair["repetition"],status=status,
                            sameSettings=same_settings,sameCPUControl=same_control,compatibleSurvey=linked,
                            before=a["stage"],after=b["stage"],acceleratedTaskAccepted=b["accepted"]))
    n=sum(v["status"]=="launch-sensitive" for v in trials)
    return dict(pairs=trials,summary=dict(compared=len(trials),launchSensitive=n,unresolved=len(trials)-n,
            samePhysicalHostProven=False,initialArithmeticContrast=matched,
            removingSoftwareOption=diff["no-software-opt-in"],productOperationsExecuted=0))


def contrast(doc,survey):
    """Match the two Chromium arms of gpu-diagnosis, excluding installed Chrome."""
    from probes.graphics import verify as verify_probe
    verify_probe(survey)
    report=analyze(doc)
    need(doc["schema"]==BUNDLE and {"default","enabled"}<=doc["reports"].keys(),
         "Use the default and enabled steps of gpu-diagnosis")
    arms=[doc["reports"][k] for k in ("default","enabled")]
    modes={(m["diagnostic"],m["task"],m["requested"]):m for m in report["modes"]}
    contexts=[]
    arms_by_key=[]
    for arm in arms:
        d=arm.get("device") or {}
        p=arm["plan"]
        contexts.append(sha([p["build"],p["harness"],p["inputs"],{k:d.get(k) for k in
                       ("arch","platform","version","assets","target")},
                       {k:v for k,v in p["profile"].items() if k not in ("name","gpuLaunch")}]))
        items={}
        for r in arm["records"]:
            q=r["request"]
            key=q["case"],q["repetition"]
            need(key not in items and "accelerated" in q["modes"] and "cpu" in q["modes"],
                 "Need one paired CPU and accelerated request per case and repetition")
            def observed(mode):
                return modes[arm["sha256"],q["id"],mode]
            gpu=observed("accelerated")
            copy={k:v for k,v in q.items() if k not in ("id","gpuLaunch")}
            items[key]=dict(request=sha(copy),stage=gpu["stage"],probe=report["probes"].get(gpu["probe"]),
                control=_control(r) if observed("cpu")["stage"]=="cpu-control" else None,
                accepted=gpu["taskStatus"]==PASS and gpu["differential"]==PASS and gpu["taskNumerical"]==PASS)
        arms_by_key.append(items)
    a,b=arms_by_key
    need(a.keys()==b.keys() and a,"Both steps must cover the same requested population")
    rows=[dict(case=k[0],repetition=k[1],before=a[k],after=b[k],sameContext=contexts[0]==contexts[1])
          for k in sorted(a)]
    data=_join(rows,survey)
    data.update(schema="sherloq.gpu-contrast/1",suite=doc["sha256"],survey=survey["sha256"],
                routeStudy=report["sha256"])
    data["summary"].update(sourceExitCode=report["summary"]["sourceExitCode"])
    return dict(data,sha256=sha(data))


def main(argv=None):
    import argparse
    from pathlib import Path
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("diagnostic",type=Path)
    cli.add_argument("--probe",type=Path)
    cli.add_argument("--out",type=Path)
    cli.add_argument("--require-pass",action="store_true")
    a=cli.parse_args(argv)
    doc=load(a.diagnostic)
    data=contrast(doc,load(a.probe)) if a.probe else analyze(doc)
    if a.out:
        with a.out.open("xb") as file:
            file.write(encode(data)+b"\n")
    print(encode(data["summary"] if a.out else data).decode())
    return data["summary"]["sourceExitCode"] if a.require_pass else 0


if __name__=="__main__":
    import sys
    try:
        sys.exit(main())
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(type(exc).__name__,file=sys.stderr)
        sys.exit(1)
