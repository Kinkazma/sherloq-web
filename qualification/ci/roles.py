"""Two fixed CI populations. No arbitrary path, profile or sample can be substituted."""
from __future__ import annotations

import hashlib
import stat

from lab.codec import ROOT, decode, load, need, sha
from lab.plan import normalize

SMOKE, PHOTOS = ROLES = ("smoke", "photos-light")
MANIFEST = ROOT / "photos" / "inputs.json"
# Pin the canonical JSON as well as binding each plan to its actual input bytes.
# This lets a checkout normalize newlines without allowing a fifth or alternate file.
PACK = "5f0b7ec6d6c9ad1a2cd9606bc88cbfac509d36643dbd798fe668fc7233c37611"
CASES = {"file.digest-default-1mp": "jpeg-edit", "file.hex-default-1mp": "exif-jpeg",
         "metadata.structure-default-1mp": "exif-jpeg", "metadata.location-default-1mp": "exif-jpeg"}
NATIVE = ("file.digest", "file.hex")


def pack():
    for path, predicate in ((MANIFEST.parent, stat.S_ISDIR), (MANIFEST, stat.S_ISREG)):
        info = path.lstat()
        need(predicate(info.st_mode) and not getattr(info, "st_file_attributes", 0) &
             stat.FILE_ATTRIBUTE_REPARSE_POINT, "Invalid native manifest path")
    need(info.st_size <= 16 * 1024, "Oversized native manifest")
    raw = MANIFEST.read_bytes()
    doc = decode(raw)
    need(sha(doc) == PACK, "The native input pack is not approved for CI")
    return hashlib.sha256(raw).hexdigest(), doc["samples"]


def inputs(profile):
    need(profile in ROLES, "Unknown CI role")
    if profile == PHOTOS:
        pack()
        return MANIFEST
    return None


def labels(plan):
    """Check all assignments, then derive closed case labels from trusted constants."""
    role = plan.profile["name"]
    need(role in ROLES and plan.profile == normalize(load(ROOT / "profiles" / (role + ".json")))
         and plan.profile["target"] == "chromium" and all(
             j.modes == ("cpu",) and not j.blocked() and j.repetition == 1 for j in plan.jobs),
         "Expected the fixed Chromium CPU plan")
    if role == SMOKE:
        need(plan.header["inputs"] is None and len(plan.jobs) == len(CASES)
             and {j.row["id"]: j.row["fixture"] for j in plan.jobs} == CASES
             and all("sample" not in j.row and j.row["sizeMP"] == 1 for j in plan.jobs),
             "Expected synthetic CPU smoke")
        return {j.id: j.row["id"] for j in plan.jobs}

    manifest, samples = pack()
    need(plan.header["inputs"] == manifest and len(samples) == 4 and len(plan.jobs) == 8,
         "Expected the fixed native pack")
    expected = {(op, sample["id"]): (i, sample) for op in NATIVE
                for i, sample in enumerate(samples, 1)}
    result = {}
    for job in plan.jobs:
        row = job.row
        key = (row["config"], row.get("sample"))
        need(key in expected and job.id not in result, "Unknown or duplicate native task")
        i, sample = expected.pop(key)
        op = key[0]
        need(row["operation"] == op and row["id"] == op + "-default-native"
             and row["fixture"] == "photograph" and row["fixtureSource"] == "provided"
             and row["native"] == sample["native"] and row["sizeMP"] == sample["sizeMP"]
             and row["inputHashes"] == [sample["files"][0]["sha256"]]
             and not row.get("auxiliaryHashes"), "Native task does not match the fixed pack")
        result[job.id] = f"{op}-{i}"
    need(not expected, "Incomplete native plan")
    return result
