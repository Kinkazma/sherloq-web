"""Audit the fixed photographic controls without decoding a file or running a model."""
from __future__ import annotations

from collections import Counter, defaultdict
from pathlib import Path
import argparse

from lab.codec import ROOT, encode, file_sha, load, need, save, sha
from lab.controls import JPEG_PHOTO, photo_controls
from lab.oracles import PHOTO_SCOPES
from lab.suite import verify_bundle, BUNDLE
from lab.report import verify


def _rows(doc):
    if doc.get("schema")==BUNDLE:
        verify_bundle(doc)
        for stage in doc["plan"]["steps"]:
            if stage["id"] in doc["reports"]:
                yield doc["reports"][stage["id"]]
    else:
        verify(doc)
        yield doc


def _match(values,field,expected):
    return [k for k in ("client","default","none") if values.get(k) and
            expected is not None and values[k][field]==expected]


def _signature(data):
    return {k:data[k]["pixelSha256"] if data.get(k) else None for k in ("client","default","none")}


def _reference(row,observed):
    key=row["inputSha256"]
    control=photo_controls()[key]
    operation=row["operation"]
    field=PHOTO_SCOPES[operation][1]
    measured=observed.get("exportSha256")
    science=row["science"]
    return dict(operation=operation,scientific=science["status"],reason=science.get("reason"),
                measured=bool(measured),agreesWithRaw=measured==control[field] if measured else None,
                matches=_match(observed,field,measured),exportSha256=measured)


def build(doc):
    pack=ROOT/"photos/inputs.json"
    manifest=file_sha(pack)
    samples=load(pack)["samples"]
    by_file={r["files"][0]["sha256"]:i+1 for i,r in enumerate(samples)}
    groups=defaultdict(list)
    skipped=Counter()
    for data in _rows(doc):
        need(data["plan"]["inputs"]==manifest,"Not the registered photographic pack")
        for r in data["records"]:
            request=r["request"]
            result=r["result"] or {}
            if not request.get("nativeControl"):
                skipped["no-direct-probe"]+=1
                continue
            modes=result.get("observation",{}).get("results",[])
            if not modes:
                skipped["no-result"]+=1
            for mode in modes:
                if mode.get("functional")!="passed":
                    skipped["not-measured"]+=1
                    continue
                need(len(mode["outputs"])==1,"Expected a single photograph")
                output=mode["outputs"][0]
                key=output["inputSha256"]
                need(key in by_file,"Unknown photo")
                v=output["photo"]
                group=(data["plan"]["profile"]["target"],r["device"],by_file[key],mode["requested"])
                raw=photo_controls()[key]["pixelSha256"]
                sample=dict(digest=key,pixels=output["width"]*output["height"],raw=raw,
                            imported=output["pixelSha256"],probes=_signature(v),
                            importAgreesWithRaw=output["pixelSha256"]==raw,
                            clientAgreesWithRaw=v["client"]["pixelSha256"]==raw,
                            importAgreesWithClient=output["pixelSha256"]==v["client"]["pixelSha256"],
                            browserMatchesImport=_match(v,"pixelSha256",output["pixelSha256"]),
                            browserClientDifferences={k:(v.get(k) or {}).get("clientDifference")
                                                      for k in ("default","none")})
                if key==JPEG_PHOTO:
                    stripped=v["withoutICC"]
                    sample.update(withoutICC=dict(digest=stripped["inputSha256"],probes=_signature(stripped),
                                  matchesRaw=_match(stripped,"pixelSha256",raw)),
                                  profileEffectOnClient=v["clientProfileDifference"])
                groups[group].append((sample,_reference(output,v)))
    cases=[]
    consistency=defaultdict(set)
    for (target,device,photo,mode),measurements in sorted(groups.items()):
        # Do not silently use the first import if another operation saw different bytes.
        variants=defaultdict(list)
        for sample,op in measurements:
            variants[sha(sample)].append((sample,op))
            consistency[photo].add(sample["probes"]["client"])
        for items in variants.values():
            cases.append(dict(target=target,capability=device,photo=photo,mode=mode,
                              withinGroupVariants=len(variants),**items[0][0],
                              tests=[op for _,op in items]))
    total=[v for case in cases for v in case["tests"]]
    result=dict(schema="sherloq.photographic-contrasts/1",source=doc["sha256"],
                summary=dict(sourceExitCode=doc["summary"]["exitCode"],photoCount=len(consistency),
                    tests=len(total),measured=sum(v["measured"] for v in total),
                    rawOperatorMatches=sum(v["agreesWithRaw"] is True for v in total),
                    clientOperatorMatches=sum("client" in v["matches"] for v in total),
                    distinctClientSignaturesByPhoto={str(i):len(consistency[i]) for i in sorted(consistency)},
                    inconsistentGroups=sum(len({sha(v) for v,_ in values})>1 for values in groups.values()),
                    skipped=dict(skipped),productOperationsExecuted=0),cases=cases)
    return dict(result,sha256=sha(result))


if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__,allow_abbrev=False)
    cli.add_argument("diagnostic",type=Path)
    cli.add_argument("--out",type=Path)
    a=cli.parse_args()
    data=build(load(a.diagnostic))
    if a.out:
        need(not a.out.exists() and not a.out.is_symlink(),"Choose an unused path")
        save(a.out,data)
    print(encode(data["summary"] if a.out else data).decode())
