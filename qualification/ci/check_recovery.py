"""Deliberately stop forwarding replies in this disposable local test only."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
sys.dont_write_bytecode = True

from lab.codec import encode, load, need, save, sha
from lab.journal import State
from lab.plan import compile_plan
from lab.report import publish, verify
from lab.runtime import Fault, worker
from lab.supervisor import Coordinator
from plans import catalog

FAULT = "synthetic-transport-cut-after-receipt"


class BreakOnce:
    """Deliver one real checkpoint, then simulate a lost connection at the next read."""
    def __init__(self):
        self.cut, self.armed = False, False
        self.requests = []

    @contextmanager
    def launch(self, target, inputs):
        with worker(target, inputs) as process:
            self.process = process
            yield self

    def send(self, message, remaining):
        self.requests.append({"case":message["row"]["id"],"modes":message["modes"]})
        self.process.send(message,remaining)

    def receive(self, remaining):
        if self.armed:
            self.cut, self.armed = True, False
            raise Fault("CRASHED",FAULT,retry=True)
        item = self.process.receive(remaining)
        if not self.cut and (item.get("detail") or {}).get("receipt") == "completed:cpu":
            self.armed = True
        return item


def check(root):
    profile=load(ROOT/"profiles/smoke.json")
    profile.update(name="synthetic-link-interruption",modes=["cpu","auto"],
                   select={"cases":["file.digest-default-1mp","file.hex-default-1mp"]})
    plan=compile_plan(profile)
    jobs,scope=plan.shard(1,1)
    need(len(jobs)==2 and not root.exists(), "Use a fresh destination")
    transport=BreakOnce()
    # Stop this first invocation at the interrupted attempt, close it entirely
    # and reconstruct the second coordinator exclusively from durable records.
    digests = []
    for limit,expected in ((1,3),(0,0)):
        with State(root,plan,scope,jobs).writer() as state:
            runner=Coordinator(state,catalog.inventory(),launch=transport.launch,publish=publish,
                               max_jobs=limit,max_seconds=300)
            code=runner.run()
            doc=load(root/"diagnostic.json")
            verify(doc)
            need(code == doc["summary"]["exitCode"] == expected, "Unexpected recovery status")
            if limit:
                need(transport.cut and not state.done and len(state.proofs)==1, "Missing first receipt")
                digests.append(sha(state.proofs[jobs[0].id]["cpu"]["output"]))
    recovered,ordinary = doc["records"]
    obs=recovered["result"]["observation"]
    need(len(recovered["attempts"])==2 and recovered["attempts"][0]["error"]["code"]==FAULT and
         recovered["result"]["status"]=="PASSED_WITH_RECOVERY" and
         recovered["result"]["axes"]["recovery"]=="PASSED" and
         recovered["result"]["axes"]["differential"]=="INCONCLUSIVE" and
         obs.get("restoredModes")==["cpu"] and obs.get("differentialGap") and
         sha(obs["results"][0])==digests[0], "Recovered evidence mismatch")
    need(len(ordinary["attempts"])==1 and ordinary["result"]["status"]=="PASSED",
         "An independent task did not finish")
    requests = transport.requests
    need([r["case"] for r in requests]==[jobs[n].row["id"] for n in (0,1,0)] and
         [r["modes"] for r in requests]==[["cpu","auto"],["cpu","auto"],["auto"]],
         "An acknowledged mode was unnecessarily requested again")
    result={"schema":"sherloq.recovery-control/1","simulatedFault":FAULT,
            "scope":"requests-and-receipts-only","requests":requests,"diagnostic":doc["sha256"],
            "acknowledgedOutputSha256":digests[0],"observed":doc["summary"]["byStatus"],
            "sessions":doc["summary"]["sessions"],"noDifferentialClaim":True}
    result["sha256"]=sha(result)
    save(root/"recovery.json",result)
    return result


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out",type=Path)
    args=parser.parse_args()
    if args.out:
        print(encode(check(args.out.resolve())).decode())
    else:
        with tempfile.TemporaryDirectory(dir=ROOT/"tests") as tmp:
            print(encode(check(Path(tmp)/"trial")).decode())
