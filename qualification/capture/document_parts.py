"""Lossless bounded Batch observations. Only the receiver rebuilds the arrays."""
from lab.codec import need, json_equal


class DocumentParts:
    """The worker-side checker keeps counters, never a copy of the complete lot."""
    fields = ("records", "places", "runs", "views")
    limits = {"records": 2000, "runs": 4000, "views": 2000}

    def __init__(self, *, collect=False):
        self.parts = 0
        self.counts = {}
        self.expected = 0
        self.remaining = []  # One counter per image, independent of the number of pages.
        self.last = -1
        self.arrays = {} if collect else None

    def add(self, part):
        need(type(part) is dict and set(part)=={"index","field","offset","rows"}
             and type(part["index"]) is int and part["index"]==self.parts, "Unbound document part")
        field, rows = part["field"], part["rows"]
        need(field in self.fields and type(rows) is list and
             0<len(rows)<=(4096 if field=="places" else 256), "Bad document rows")
        rank = self.fields.index(field)
        need(rank>=self.last and type(part["offset"]) is int and
             part["offset"]==self.counts.get(field,0), "Unordered document part")
        count = part["offset"]+len(rows)
        if field=="places":
            need(count<=self.expected, "Too many document locations")
            for site in rows:
                need(type(site) is list and len(site)==4 and all(type(i) is int for i in site)
                     and 0<=site[0]<self.counts["records"], "Bad document location")
                need(self.remaining[site[0]]>0, "Extra location")
                self.remaining[site[0]]-=1
                if self.arrays is not None:
                    self.arrays["records"][site[0]]["places"].append(site[1:])
        else:
            need(count<=self.limits[field] and all(type(r) is dict for r in rows), "Bad document count")
            if field=="records":
                for r in rows:
                    need("places" not in r and type(r.get("placeCount")) is int and r["placeCount"]>=0,
                         "Missing document locations")
                    self.remaining.append(r["placeCount"])
                    self.expected+=r["placeCount"]
            if self.arrays is not None:
                self.arrays.setdefault(field,[]).extend(
                    (dict(r,places=[]) for r in rows) if field=="records" else rows)
        self.parts+=1
        self.last=rank
        self.counts[field]=count

    def finish(self, answer):
        meta=answer.get("documentParts")
        need(answer.get("scenario")=="private-batch" and answer.get("schema")=="sherloq.original-files/1"
             and type(meta) is dict and type(meta.get("counts")) is dict
             and type(answer.get("imported")) is dict and "records" not in answer["imported"]
             and self.parts and self.expected==self.counts.get("places",0), "Incomplete document parts")
        names=set(meta["counts"])
        need({"records","places"}<=names<=set(self.fields) and self.counts.keys()<=names and
             not ({"runs","views"} & answer.keys()) and
             json_equal(meta, dict(version=1,parts=self.parts,counts={k:self.counts.get(k,0) for k in names})),
             "Document parts do not match the final receipt")
        if self.arrays is None:
            return
        restored=dict(answer)
        del restored["documentParts"]
        records=self.arrays.get("records",[])
        for r in records:
            need(r.pop("placeCount")==len(r["places"]), "Missing document location")
        restored["imported"]=dict(answer["imported"],records=records)
        for k in ("runs","views"):
            if k in names:
                restored[k]=self.arrays.get(k,[])
        return restored
