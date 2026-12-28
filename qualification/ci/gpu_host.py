"""Passive per-job counts. Active loader checks only in the separate input-free job."""
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys


def icd_state(env):
    for key in ("VK_DRIVER_FILES", "VK_ICD_FILENAMES", "VK_ADD_DRIVER_FILES"):
        if env.get(key):
            entries = env[key].split(os.pathsep)
            ok = 0
            for entry in entries:
                p = Path(entry)
                if entry and ((p.is_file() and p.suffix == ".json") or
                              (p.is_dir() and any(p.glob("*.json")))):
                    ok += 1
            return "present" if ok == len(entries) else "partial" if ok else "missing"
    return "default"


def classify(result):
    if result.returncode:
        return "failed"
    types = set(re.findall(r"deviceType\s*=\s*(?:VK_)?PHYSICAL_DEVICE_TYPE_([A-Z_]+)", result.stdout))
    if types & {"INTEGRATED_GPU", "DISCRETE_GPU"}:
        return "hardware-reported"
    if "VIRTUAL_GPU" in types:
        return "virtual"
    return "cpu-only" if types == {"CPU"} else "unknown"


def vulkan():
    executable = shutil.which("vulkaninfo")
    if not executable:
        return "not-installed"
    try:
        # Only interrogates the loader. No model or production job runs here.
        r = subprocess.run([executable, "--summary"], stdout=subprocess.PIPE,
                           stderr=subprocess.DEVNULL, text=True, errors="replace", timeout=15)
        return classify(r)
    except (OSError, subprocess.TimeoutExpired):
        return "unavailable"


def visibility(dev=Path("/dev"), pci=Path("/sys/bus/pci/devices")):
    """No device opens, subprocesses or driver calls in a campaign.

    An unobservable directory is different from an observable empty directory.
    A display controller (including a virtual framebuffer) does not prove compute.
    """
    try:
        cards = sum((p / "class").read_text().strip().startswith("0x03") for p in pci.iterdir())
    except (OSError, UnicodeError):
        cards = None
    counts = dict(render=0, nvidia=0, dxg=0)
    rw = 0
    complete = True
    for folder, pattern in ((dev, r"(?P<nvidia>nvidia[0-9]+)|(?P<dxg>dxg)"),
                            (dev / "dri", r"(?P<render>renderD[0-9]+)")):
        try:
            names = os.listdir(folder)
        except FileNotFoundError:
            if folder == dev:
                complete = False
            continue
        except OSError:
            complete = False
            continue
        for name in names:
            match = re.fullmatch(pattern, name)
            if not match:
                continue
            node = folder / name
            try:
                if stat.S_ISCHR(node.stat().st_mode):
                    counts[match.lastgroup] += 1
                    rw += int(os.access(node, os.R_OK | os.W_OK))
            except OSError:
                complete = False
    return dict(pciDisplayFunctions=cards, nodesComplete=complete, **counts,
                deviceNodes=sum(counts.values()), readableWritable=rw)


def host():
    import ctypes.util
    manifests = sum(1 for root in ("/usr/share", "/etc", "/usr/local/share")
                    for p in (Path(root) / "vulkan/icd.d").glob("*.json") if p.is_file())
    return dict(**visibility(), systemManifests=manifests,
                loader=bool(ctypes.util.find_library("vulkan")), icdOverride=icd_state(os.environ),
                vulkan=vulkan())


if __name__ == "__main__":
    print(json.dumps(host() if sys.platform == "linux" else {"platform": "other"}))
