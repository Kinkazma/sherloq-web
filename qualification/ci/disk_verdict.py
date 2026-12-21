"""Close disk evidence after measurement. Never project paths, free space or private telemetry."""
from pathlib import Path

from lab.codec import decode, encode, need, sha
from lab.evidence import is_hash


def _phases(scope):
    from footprint.phase import LOCAL, WORKFLOW
    need(scope in ("local-links","checkout"),"Unexpected disk scope")
    return LOCAL if scope=="local-links" else WORKFLOW


def policy(scope,budget,allowance):
    _phases(scope)
    need(type(budget) is int and 0<budget<=2**53-1 and is_hash(allowance),
         "Invalid disk policy")
    return sha(dict(schema="sherloq.disk-policy/1",scope=scope,budgetBytes=budget,allowanceSha256=allowance))


def verdict(scope,phase,decision,binding=None):
    phases=_phases(scope)
    need(phase in phases and decision in ("within-model","over-budget","missing"),
         "Unexpected disk decision")
    need(decision!="within-model" or phase==phases[-1],"Disk observation not complete")
    # Omission exists only to reopen historical receipts. Fresh projections always bind.
    need(binding is None or is_hash(binding),"Invalid disk policy digest")
    extra={} if binding is None else dict(policySha256=binding)
    return dict(scope=scope,phase=phase,decision=decision,measuredPeak=False,**extra,
                exitCode=0 if decision=="within-model" else 1)


def comparable(receipt,decision):
    """Rebuild historical receipts only for comparison with the actual disk readings."""
    if "disk" not in receipt or "policySha256" in receipt["disk"]:
        return decision
    return verdict(decision["scope"],decision["phase"],decision["decision"])


def closed(model,folder):
    """Read contiguous checkpoints, recalculate signed deltas and reject changes to the binding."""
    from ci.artifacts import regular
    from footprint.phase import sample
    scope=model["scope"]
    phases=_phases(scope)
    need(model["sha256"]==sha({k:v for k,v in model.items() if k!="sha256"}),"Bad disk contract")
    key=policy(scope,model["budgetBytes"],model["allowanceSha256"])
    regular(folder,True)
    items={p.name for p in folder.iterdir()}
    binding=folder/"model.json"
    need(binding.name in items and regular(binding).st_size<=16384 and binding.read_bytes()==encode(model)+b"\n",
         "Changed disk model or assignment")
    items.remove(binding.name)
    prior=[]
    for phase in phases:
        name=phase+".json"
        if name not in items:
            need(not items,"Missing intermediate disk observation")
            return verdict(scope,phase,"missing",key)
        items.remove(name)
        path=folder/name
        need(regular(path).st_size<=4096,"Oversized disk observation")
        raw=path.read_bytes()
        doc=sample(model,phase,decode(raw)["freeBytes"],prior)
        need(raw==encode(doc)+b"\n","Changed disk observation")
        prior.append(doc)
        if doc["exitCode"]:
            need(not items,"Unexpected observation after a failed disk check")
            return verdict(scope,phase,"over-budget",key)
    need(not items,"Unexpected disk evidence")
    return verdict(scope,phases[-1],"within-model",key)


def project(plan,run,shard,folder,allowances,budget,*,local=False):
    from ci.artifacts import assignments
    from footprint.phase import models
    expected=assignments(plan)[0]
    contract=models(plan,expected,run,Path(allowances),budget=budget,local=local)[shard]
    return closed(contract,Path(folder))


def attach(receipt,decision):
    """Preserve the compute verdict. A disk incident belongs to the runner."""
    need("disk" not in receipt and receipt["sha256"]==sha({k:v for k,v in receipt.items() if k!="sha256"}),
         "Expected an original compute receipt")
    value=verdict(decision["scope"],decision["phase"],decision["decision"],decision.get("policySha256"))
    need(encode(value)==encode(decision),"Invalid closed disk result")
    original=receipt["summary"]["exitCode"]
    result={k:v for k,v in receipt.items() if k!="sha256"}
    result.update(disk=value,computeExitCode=original,
                  summary=dict(receipt["summary"],exitCode=value["exitCode"] or original))
    return dict(result,sha256=sha(result))
