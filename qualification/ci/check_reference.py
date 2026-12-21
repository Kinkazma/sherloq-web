"""Verify an identity and its one-channel counterexample with the real Web product."""
from pathlib import Path
import argparse
import hashlib
import json
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def check(bench, destination):
    with tempfile.TemporaryDirectory(dir=ROOT/"tests", prefix="ref-") as directory:
        work = Path(directory)
        subprocess.run(["node", str(ROOT/"tests/reference-probe.mjs"), directory], check=True)
        for scenario, code, status, changed in (("identity", 0, "PASSED", 0),
                                                 ("counterexample", 2, "FAILED_NUMERICAL", 1)):
            manifest = work/(scenario+".json")
            output = (destination or work)/scenario
            contract = json.loads(manifest.read_text())["references"][0]["contract"]
            proof = (work/(scenario+".proof.json")).read_bytes()
            if hashlib.sha256(proof).hexdigest() != contract["provenance"]["evidenceSha256"]:
                raise ValueError("Invalid fixture proof")
            if output.exists():
                raise ValueError("Choose a fresh output directory for this experiment")
            proc = subprocess.run([sys.executable, "-B", str(bench), "run", "reference", "--inputs", str(manifest),
                                   "--out", str(output), "--max-seconds", "300", "--quiet"],
                                  capture_output=True, timeout=330)
            if proc.returncode != code:
                raise ValueError(f"{scenario} unexpected return code {proc.returncode} " +
                                 (proc.stderr or proc.stdout)[-700:].decode(errors="replace"))
            path = output/"diagnostic.json"
            subprocess.run([sys.executable, "-B", str(bench), "verify", str(path)], check=True,
                           stdout=subprocess.DEVNULL)
            result = json.loads(path.read_bytes())["records"][0]["result"]
            report = result["observation"]["results"][0]["outputs"][0]["files"][1]["reference"]
            if (result["status"] != status or result["axes"]["reference"] != status or
                report["changedPixels"] != changed or report["maxAbs"] != changed or
                report["bounds"] != ([2, 32, 3, 33] if changed else None)):
                raise ValueError("Unrecognized one-pixel error")
            print(json.dumps({"scenario": scenario, "status": status, "changedPixels": changed,
                              "maxAbs": report["maxAbs"], "bounds": report["bounds"]}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bench", type=Path, default=ROOT/"bench.py")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    check(args.bench, args.out)
