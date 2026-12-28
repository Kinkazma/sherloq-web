"""Bind the Mini 2P receipt to the final delivery modules, without loading a model."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re

OPERATION = "m2.trufor-mini2p"
DIRECTORY = "trufor-mini2p"
PRODUCER = DIRECTORY + "/hybrid.mjs"
DESCRIPTOR = DIRECTORY + "/model.json"
PRODUCT = "trufor-product/integration.json"
SHARED = tuple("unified-engine/src/" + name + ".js" for name in (
    "m2-worker-client", "m2-worker-host", "neural-graph-pool",
    "noiseprint-plus-surface", "trufor-neuron333", "m2-hybrid-fields",
))
# Mandatory modules are addressed by name, including in an assembly where
# the ort/ directory is a link. A partial runtime must never be rebound.
REQUIRED = frozenset(DIRECTORY + "/" + name + ".mjs" for name in (
    "hybrid", "layernorm-bounds-fix", "noiseprint-configuration",
    "noiseprint-plus-gpu", "noiseprint-worker", "runtime", "tool-client", "worker",
    "ort/factory.asyncify", "ort/ort-wasm-simd-threaded.asyncify", "ort/ort.webgpu.min",
))
IDENTITY = re.compile(
    rb'\bprovenance:\s*\{\s*truforMini2P:\{[^{}\n]*"codeIdentity":'
    rb'\{"schema":"sherloq\.useful-work-code/1","sha256":"([0-9a-f]{64})"\}\}'
)
HEX = re.compile(r"[0-9a-f]{64}")


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False) + "\n").encode()


def _composition(assets, integration, shell):
    assets = Path(assets)
    if shell is None:
        shell = (assets.parent / "wordpress/sherloq-browser/assets"
                 if assets.name == "runtime-sources" else assets)
    try:
        base = integration["models"][OPERATION]["baseCodeSha256"]
        if not isinstance(base, str) or not HEX.fullmatch(base):
            raise ValueError("Invalid Mini 2P base code identity")
        raw = (assets / PRODUCER).read_bytes()
        fields = list(IDENTITY.finditer(raw))
        if len(fields) != 1:
            raise ValueError("Expected one Mini 2P producer code identity")
        start, end = fields[0].span(1)
        # Only the self-reference is canonicalized. Manifest and chunk digests
        # always cover the complete delivered bytes, including the actual pin.
        parts = {"base": base, "tool-client.js": _sha((Path(shell) / "tool-client.js").read_bytes()),
                 PRODUCER: _sha(raw[:start] + base.encode() + raw[end:])}
        for name in SHARED:
            parts[name] = _sha((assets / name).read_bytes())
        # Path.rglob skips linked subdirectories on Python 3.11. The
        # same assembly must produce one identity with links or real files.
        modules = set()
        pending = [(assets / DIRECTORY, set())]
        while pending:
            directory, parents = pending.pop()
            real = directory.resolve()
            if real in parents:
                raise ValueError("Cyclic Mini 2P module path")
            for path in directory.iterdir():
                if path.is_dir():
                    pending.append((path, parents | {real}))
                elif path.suffix == '.mjs':
                    modules.add(path.relative_to(assets).as_posix())
        # Mini 2P imports the paged scheduler on phones. Include its
        # transitive runtime modules even when an asset directory is a link.
        if b'./etapes/mobile.mjs' in raw or (assets / DIRECTORY / 'etapes/mobile.mjs').is_file():
            modules.update(DIRECTORY + '/etapes/' + f + '.mjs'
                           for f in ('mobile', 'mobile-plan', 'pooled', 'weights'))
            modules.update(DIRECTORY + '/ort/' + f + '.mjs'
                           for f in ('factory.phone', 'file', 'ort-phone.asyncify'))
            modules.add('trufor-v3/geometry.mjs')
            # A directory walk cannot distinguish a missing module from a
            # deliberate omission. Require the complete shared runtime even
            # when rebinding an assembly whose inventory is not built yet.
            modules.update('trufor-v3/flux/' + f + '.mjs' for f in (
                'assembly', 'banks', 'collective', 'decoder', 'dense', 'encoder',
                'fusion', 'gpu', 'key-slices', 'liaison-kv', 'mlp', 'plan',
                'product', 'queue', 'recovery', 'residency', 'resize', 'route',
                'run', 'sessions', 'statistics', 'strip', 'weights', 'workspace',
            ))
            modules.update('trufor-v3/ort/' + f + '.mjs' for f in (
                'factory.asyncify', 'factory.tablet', 'file', 'ort-tablet.asyncify',
                'ort-wasm-simd-threaded.asyncify', 'ort.webgpu.min',
            ))
            for folder in ('flux', 'ort'):
                shared = assets / 'trufor-v3' / folder
                if not shared.is_dir():
                    raise ValueError('Missing shared TruFor runtime')
                modules.update(p.relative_to(assets).as_posix() for p in shared.glob('*.mjs'))
        for name in sorted(REQUIRED | modules):
            if name != PRODUCER:
                parts[name] = _sha((assets / name).read_bytes())
        return _sha(_canonical(parts)), raw, start, end
    except (OSError, KeyError, TypeError) as error:
        raise ValueError("Incomplete Mini 2P code composition") from error


def check_composition(assets: Path, integration: dict, *, shell=None):
    """Check the producer independently of its descriptor and product receipt."""
    code, raw, start, end = _composition(assets, integration, shell)
    try:
        model = json.loads((Path(assets) / DESCRIPTOR).read_bytes())
        if (raw[start:end] != code.encode()
                or model["codeIdentity"] != {"schema": "sherloq.useful-work-code/1", "sha256": code}
                or integration["models"][OPERATION]["codeIdentity"] != code):
            raise ValueError("Mini 2P code identity differs from the delivered modules")
    except (OSError, KeyError, TypeError) as error:
        raise ValueError("Incomplete Mini 2P identity receipt") from error


def bind_mini2p(assets: Path, *, shell=None):
    """Return three delivery payloads for a reviewed build. No files are written.

    Finish all module and shell adaptations first. Keep other products and
    qualified transport IDs unchanged. Run check_composition on the result.
    """
    assets = Path(assets)
    integration = json.loads((assets / PRODUCT).read_bytes())
    model = json.loads((assets / DESCRIPTOR).read_bytes())
    code, raw, start, end = _composition(assets, integration, shell)
    entry = integration["models"][OPERATION]
    if (model["operation"] != OPERATION or model["codeIdentity"]["schema"] != "sherloq.useful-work-code/1"
            or entry["graphSha256"] != model["graphSha256"] or entry["guardProfile"] != model["guardProfile"]
            or entry["productEntrySha256"] != _sha((assets / "trufor-product/tool-client.mjs").read_bytes())):
        raise ValueError("Unexpected Mini 2P integration inputs")
    model["codeIdentity"]["sha256"] = entry["codeIdentity"] = code
    entry["workspaceClientSha256"] = _sha((assets / DIRECTORY / "tool-client.mjs").read_bytes())
    keys = ("qualifiedTransportSha256", "workspaceClientSha256", "productEntrySha256", "codeIdentity")
    entry["transportSha256"] = _sha(_canonical({key: entry[key] for key in keys}))
    del integration["sha256"]
    integration["sha256"] = _sha(json.dumps(integration, separators=(",", ":"), ensure_ascii=False).encode())
    return {PRODUCER: raw[:start] + code.encode() + raw[end:], DESCRIPTOR: _canonical(model),
            PRODUCT: (json.dumps(integration, indent=2, ensure_ascii=False) + "\n").encode()}
