"""Count supplementary photos once per destination and bind its local attachments."""
from lab.codec import need
from port.panels import ATTACHMENTS, PAIRS_HASH, SCIENCE_HASH, annotations


class Supply:
    def __init__(self):
        self.photos={}
        self.attachments={}
        self.digest=None
        self.index={}

    def add(self,plans):
        for plan in plans:
            digest=plan.header.get("inputs")
            if digest not in (SCIENCE_HASH,PAIRS_HASH):
                continue  # Synthetic inputs and the four bundled photos require no transfer.
            need(self.digest in (None,digest),"Use separate channels for personal pairs and controls")
            if self.digest is None:
                self.index=annotations(digest)
                self.digest=digest
            for job in plan.jobs:
                name=job.row.get("sample")
                if not name or job.blocked():
                    continue
                item=self.index.get(name)
                need(item and job.row["inputHashes"]==[item["sha256"]],"Outside the registered science panel")
                info=self.photos.setdefault(name,dict(name=name+"."+item["format"],sha256=item["sha256"],
                                                      bytes=item["bytes"],requests=0))
                info["requests"]+=1
                for role,key in (job.row.get("auxiliaryHashes") or {}).items():
                    need(role in ATTACHMENTS,"Unregistered local attachment")
                    entry=self.attachments.setdefault(role,dict(sha256=key,requests=0))
                    need(entry["sha256"]==key,"Separate orders are needed for different versions of one attachment")
                    entry["requests"]+=1

    def files(self):
        rows=list(self.photos.values())
        return dict(schema="sherloq.panel-files/1",files=rows,uniqueBytes=sum(row["bytes"] for row in rows),
                    peakEncodedBytes=max((row["bytes"] for row in rows),default=0))

    def report(self):
        return dict(**self.files(),manifest=self.digest,privatePairs=self.digest==PAIRS_HASH,
                    localAttachments=self.attachments)
