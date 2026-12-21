"""Small offline checks for the fixed 10/30 MP order. No product calculation."""
from pathlib import Path
import hashlib
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ci import pressure,pressure_assets,pressure_memory,pressure_receipt,pressure_session,restore
from lab.codec import encode,load


class PressureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.plan=restore.selection((1,2))
        cls.env=dict(GITHUB_SHA="1"*40,GITHUB_RUN_ID="42",GITHUB_RUN_ATTEMPT="1",
            GITHUB_REPOSITORY="Kinkazma/sherloq-web",GITHUB_REF="refs/heads/main",
            GITHUB_EVENT_NAME="workflow_dispatch",ORDER=pressure.ORDER,
            RUNNER_ENVIRONMENT="github-hosted",RUNNER_OS="Linux")

    def test_orders(self):
        rows=pressure_session.requests()
        self.assertEqual(len(rows),8)
        self.assertEqual(rows[0],rows[-1])
        self.assertEqual([r["sizeMP"] for r in rows],[10,10,30,30,30,30,30,10])
        self.assertEqual(sum(r["sizeMP"]*len(r.get("series",[1])) for r in rows),240)
        self.assertEqual(rows[6]["fixture"],"noise-chart")
        self.assertEqual(len(set(rows[6]["series"])),3)
        self.assertEqual(len(pressure_assets.patterns(self.plan)),len(restore.patterns(self.plan))+16)

    def test_expected_hosts(self):
        identities=[]
        for (host,tag,machine),arch in pressure.HOSTS.items():
            env=dict(self.env,RUNNER_LABEL=host,RUNNER_ARCH=tag)
            info=pressure.identity(env,"Linux",machine,self.plan)
            self.assertEqual(info["architecture"],arch)
            identities.append(info["station"])
            for edit in (dict(GITHUB_REF="refs/tags/foo"),dict(ORDER="other"),
                         dict(RUNNER_ENVIRONMENT="self-hosted"),dict(RUNNER_ARCH="other")):
                with self.assertRaises(ValueError):
                    pressure.identity({**env,**edit},"Linux",machine,self.plan)
        self.assertEqual(len(set(identities)),2)

    def test_diagnostics(self):
        pin="7"*64
        plane=dict(ext="png",role="result",sampleSha256=pin,hash="8"*64,width=6000,height=5000)
        e=dict(type="result",failures=[dict(kind="request",file="DO-NOT-SEND",status=404)],
            result=dict(results=[dict(functional="reported",actual="DO-NOT-SEND",
            outputs=[dict(files=[plane],params={"a":"DO-NOT-SEND"},inputSha256=pin,
                error={"code":"DO-NOT-SEND","message":"DO-NOT-SEND"})])]))
        d=pressure_receipt.summarize(e)
        self.assertNotIn(b"DO-NOT-SEND",encode(d))
        self.assertEqual(d["outputs"][0]["images"][0]["samples"],pin)
        self.assertEqual(d["diagnostics"]["failures"],{"request-404":1})
        self.assertEqual(d["actual"],"unknown")

    def test_memory_tree(self):
        with tempfile.TemporaryDirectory() as path:
            p=Path(path)
            for pid,parent in ((41,1),(42,41),(43,42),(99,1)):
                d=p/str(pid)
                d.mkdir()
                (d/"stat").write_text(f"{pid} (test process) R {parent} 0")
                (d/"status").touch()
                if pid!=43:(d/"smaps_rollup").write_text("Pss: 2 kB\n")
            row=pressure_memory.usage(41,p)
            self.assertEqual((row["processes"],row["measured"],row["pssBytes"]),(3,2,4096))

    def test_partial(self):
        with tempfile.TemporaryDirectory() as path:
            j=pressure.Journal(Path(path))
            j.write(dict(kind="start",index=0))
            self.assertTrue(j.path.is_file())
            j.finish({},False)
            d=load(j.target/"summary.json")
            self.assertFalse(d["complete"])
            self.assertEqual(d["journalSha256"],hashlib.sha256(j.path.read_bytes()).hexdigest())


if __name__=="__main__":
    unittest.main()
