"""Verify standalone code against the selected edition and its real transport."""
from __future__ import annotations

from pathlib import Path
import subprocess

from lab.codec import HEX, ROOT, decode, encode, file_sha, need, sha
from resources.assets import locate
from . import addons, delivery


# These names describe the layout, not the contents. A different edition
# is accepted only if its own sealed manifest commits to the entire group.
_FLUX = """assembly banks collective decoder dense encoder fusion gpu key-slices
liaison-kv mlp plan product queue recovery residency resize route run sessions
statistics strip weights workspace""".split()
V3 = frozenset("trufor-v3/" + name for name in (
    "model.json", "channel333.mjs", "hybrid.mjs", "layernorm-bounds-fix.mjs",
    "ort/factory.tablet.mjs", "ort/file.mjs", "ort/ort-tablet.asyncify.mjs",
    "runtime.mjs", "tool-client.mjs", *("flux/" + part + ".mjs" for part in _FLUX)))
MAX_SCRIPT = 512 * 1024


def sealed(paths, expected):
    """No client list from a report, no graph reads, no foreign link traversal."""
    hashes = {}
    if not isinstance(expected, str) or not HEX.fullmatch(expected):
        return None
    for name in sorted(V3):
        file, _ = locate(paths, name)
        if not isinstance(file, Path) or file.stat().st_size > MAX_SCRIPT:
            return None
        hashes[name] = file_sha(file)
    return hashes if sha(hashes) == expected else None


def fragments(names):
    if not names:
        return {}
    # Only the actual server's fragment reader may select the local blocks.
    query = """import {readFileSync} from 'node:fs';
import {inspect} from './footprint/clients.mjs';
process.stdout.write(JSON.stringify(await inspect(JSON.parse(readFileSync(0,'utf8')))));"""
    reply = subprocess.run(["node", "--input-type=module", "-e", query], input=encode(sorted(names)),
                           cwd=ROOT, capture_output=True)
    need(reply.returncode == 0, "Cannot validate the segmented client route")
    observed = decode(reply.stdout)
    need(isinstance(observed, dict) and observed.keys() == names, "Unexpected client routes")
    return observed


def inspect(assets):
    spec, tools = {}, {}
    for key, scripts in addons.CLIENT.items():
        prefix = key.removeprefix("m2.") + "/"
        group = {prefix + name: (None, digest) for name, digest in scripts.items()}
        group.update({prefix + "ort/" + name: pair for name, pair in addons.ORT.items()})
        tools[key] = set(group)
        spec.update(group)
    pin = assets.manifest.get("privateCodeSha256")
    bound = sealed(assets.paths, pin) if pin is not None else None
    if pin is not None:
        tools[addons.V3].update(V3)
        spec.update({name: (None, bound.get(name) if bound else None) for name in V3})

    states, segmented = {}, set()
    for name, route in delivery.inspect(assets.paths, spec).items():
        state = delivery.assess(assets.paths, name, route, spec[name])
        if state == "typed":
            size, digest = spec[name]
            path, _ = locate(assets.paths, name)
            limit = MAX_SCRIPT if name in V3 and pin is not None else 64 * 1024
            if route["bytes"] > (size or limit):
                state = "oversized-client"
            elif route.get("segmented"):
                need(name.endswith("/" + addons.WASM), "Unexpected segmented runtime")
                segmented.add(name)
                state = "unverified-segment"
            elif not isinstance(path, Path):
                state = path
            elif path.stat().st_size != route["bytes"]:
                state = "wrong-size"
            elif digest is None:
                state = "unverified-bundle"
            elif bound and name in bound:
                state = "verified-client"
            elif file_sha(path) != digest:
                state = "wrong-digest"
            else:
                state = "verified-client"
        states[name] = state
    for name, digest in fragments(segmented).items():
        states[name] = "verified-segment" if digest == spec[name][1] else "wrong-digest"
    return tools, states
