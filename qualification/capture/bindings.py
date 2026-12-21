"""On receipt, compare the identifiers and input declarations without destroying any observations."""
from lab.codec import json_equal
from lab.evidence import source_for


def conflicts(row,events):
    req=row["request"]
    problems=[]
    for a in row["attempts"]:
        if "observation" not in a:
            continue
        observed=a["observation"]
        for field in ("id","config","operation","fixture","sizeMP"):
            key="case" if field=="id" else field
            if key in req and not json_equal(req[key],observed.get(field)):
                problems.append(dict(seq=a["endSeq"],field=field,comparedWith="request"))
        if req.get("inputHashes") and observed.get("inputs") and not json_equal(
                req["inputHashes"],observed["inputs"]):
            problems.append(dict(seq=a["endSeq"],field="inputs",comparedWith="request"))
        got=source_for(observed)
        for mode,seq in a.get("reported",{}).items():
            earlier=events[seq-1]
            if earlier["kind"]!="checkpoint":
                continue
            issued=source_for(earlier["checkpoint"])
            for field in sorted(issued.keys() | got.keys()):
                if not json_equal(issued.get(field),got.get(field)):
                    problems.append(dict(seq=a["endSeq"],field=field,comparedWith="checkpoint",
                                         mode=mode,receiptSeq=seq))
    return problems
