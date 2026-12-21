"""Temporary, read-only transport of one standalone tool's missing assets.

The caller supplies the existing SHERLOQ_ASSETS roots and mounts the yielded
directory first. A hard-linked resource must never be edited by a consumer.
No inference, decoding of a graph or inspection of parameter values.
"""
from __future__ import annotations

from contextlib import contextmanager
import errno
import hashlib
import os
from pathlib import Path
import shutil
import tempfile

from ci.restore import WEB, File, assemble, chunk_name, source
from lab.codec import HEX, decode, file_sha, load, need, sha
from plans.catalog import inventory
from resources.assets import roots

V3, MINI = "m2.trufor-v3", "m2.trufor-mini2p"
MINI_BYTES = 264_912_034  # The Mini2P descriptor pins only the digest.
RESERVE = 16 * 1024**2
CONFIG = (1405, "e71a9850f3a1ac9384b8e5d56f76ccb065609ecfe3bf2274171cff9d7e3d197a")
NOISE = {
    "manifest": ("native-manifest.json", 316, "64fb275dbafcbbd66283d46a903173ad1fdc853a3afb907acb88958c2e362be7"),
    "program": ("native.program.json", 18372, "685198cf31a40791940ee1603e68b0a23d7fe3fb98fb8dffc487d124958059ef"),
    "weights": ("native.weights.f32", 1590020, "cd1bd5c4a6b759d539e85146577731e9eab4ac90098c7e7883cedb0200cddc56"),
}
WASM = "ort-wasm-simd-threaded.asyncify.wasm"
SHARED = "unified-engine/vendor/m3-ort/" + WASM
ORT = {
    "ort.webgpu.min.mjs": (66349, "3dffff71811bc13a3a3d9591c57ca5ee5735b8f5f3eaf789510b02bb040ae3a0"),
    "factory.asyncify.mjs": (359, "f407ef3bb115086865b70538adf474e2556238ffaca02bc63ee97b9fa3a1b927"),
    "ort-wasm-simd-threaded.asyncify.mjs": (53241, "157849582c42e6ae63ac551a4ec041bf6bf489ed7c277b228062ee8d7f9d5a3e"),
    WASM: (26781914, "39f9f0894d478800487ed9f7dbe92618498db320cf55c8e3d89adff8dce658da"),
}
# Reviewed entry points in the actual served tree. The 0.35 overlay changed
# several scripts since packaging. Never replace those scripts with older ones.
CLIENT = {
    MINI: {
        "tool-client.mjs": "911937b9fc7e5fd1b3849c6ec7d412eb22f5cf31527c91575d620195394f89f3",
        "worker.mjs": "5a625748f40a9b50be2c62a56a9923b1d353177e50d6226930d6ec25cee340d9",
        "hybrid.mjs": "dcd56118ccc14b70ad612ca57fca997b193ce1f393b607318bfdd17b224eb5ae",
        "runtime.mjs": "9f88f214fabaa9b05e36f37def5a9496da0f8f5f73ea222096a756641a088bb9",
    },
    V3: {
        "tool-client.mjs": "a62fa219b7e1f1cd4d51ad3df94897c9f72238a245ba70241bc54793365c6c3a",
        "worker.mjs": "9ab7f0c1ea057b7457baa8bf5ea980f798bccdd2eceaa01bfa31d5e9cac3713b",
        "hybrid.mjs": "5f7f74fd72d4a80c46ffd6e4a6d29d3ea670c8e5b3923b2a4a662ca0f0b67d1d",
        "runtime.mjs": "082d4fa87dc30005a867d850964bcbc2867211a66f0da81ddcd84c34c489dcea",
    },
}


def _directory(path):
    path = Path(path)
    need(not str(path).startswith(("//", "\\\\")) and not path.is_symlink() and path.is_dir(),
         "Expected an existing local directory")
    return path.resolve(strict=True)


def _entry(index, name, size, digest):
    spec = index["files"].get(name)
    need(isinstance(spec, dict) and not spec.get("localOnly") and type(size) is int and size > 0
         and type(spec.get("size")) is int and spec["size"] == size
         and isinstance(digest, str) and HEX.fullmatch(digest) and spec.get("sha256") == digest,
         "Package metadata mismatch for " + name)
    return spec


def _served(paths, name):
    # Inspect ancestors of the first matching client resource. Never follow
    # links to look for missing payloads in the original layers.
    path = next((p for base in paths if (p := source(base, name)) is not None), None)
    need(path, "Missing client resource " + name)
    return path


def _existing(paths, index, name, digest, size=None):
    path = _served(paths, name)
    need(path.stat().st_size <= 64 * 1024, "Oversized client resource " + name)
    data = path.read_bytes()
    _entry(index, name, size if size is not None else len(data), digest)
    need((size is None or size == len(data)) and hashlib.sha256(data).hexdigest() == digest,
         "Client resource mismatch for " + name)
    return data, dict(path=name, bytes=len(data), sha256=digest)


def _file(package, index, name, size, digest):
    keys = _entry(index, name, size, digest).get("chunks")
    need(isinstance(keys, list) and 1 <= len(keys) <= 64 and (len(keys) != 1 or keys == [digest]),
         "Invalid chunk list for " + name)
    parts = []
    for key in keys:
        need(isinstance(key, str) and HEX.fullmatch(key), "Invalid chunk identity")
        count = index["chunks"].get(key)
        path = source(package, chunk_name(key))
        need(type(count) is int and 0 < count <= size and path and path.stat().st_size == count,
             "Missing or mis-sized chunk for " + name)
        parts.append((path, count, key))
    need(sum(n for _, n, _ in parts) == size, "Incomplete chunk map for " + name)
    return File(name, size, digest, tuple(parts), True)


def _runtime(package, paths, index, operation, prefix, graph):
    # These are file identities and import literals, not a JS interpreter or
    # a claim about whether any module actually ran.
    imports = {
        "tool-client.mjs": ["./worker.mjs"],
        "worker.mjs": ["./hybrid.mjs"] + (["./" + graph] if operation == MINI else []),
        "hybrid.mjs": ["./runtime.mjs", "./noiseprint-worker.mjs"],
        "runtime.mjs": ["./ort/ort.webgpu.min.mjs", "./ort/factory.asyncify.mjs", "./ort/" + WASM],
    }
    chain, sources, files = {}, {}, []
    for name, references in imports.items():
        path = _served(paths, prefix + name)
        need(path.stat().st_size <= 64 * 1024, "Oversized runtime client")
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        need(digest == CLIENT[operation][name] and all(("'" + ref + "'").encode() in raw for ref in references),
             "Unexpected runtime import chain for " + prefix + name)
        chain[prefix + name] = dict(bytes=len(raw), sha256=digest)
    for name, (size, digest) in ORT.items():
        target = prefix + "ort/" + name
        _entry(index, target, size, digest)
        if name == WASM:
            _entry(index, SHARED, size, digest)
            path = _served(paths, SHARED)
            sources[target] = dict(origin="assets", path=SHARED)
        else:
            relative = "web/runtime-sources/" + target
            path = source(package, relative)
            sources[target] = dict(origin="package", path=relative)
        need(path and path.stat().st_size == size, "Missing or mis-sized runtime source " + target)
        if name != WASM:
            need(file_sha(path) == digest, "Runtime module mismatch for " + target)
            if name == "factory.asyncify.mjs":
                need(b"'./ort-wasm-simd-threaded.asyncify.mjs'" in path.read_bytes(), "Unexpected factory import")
        # A regular source file is not a restored .bin chunk. The hard-link
        # or streaming path checks its complete SHA-256 before admission.
        files.append(File(target, size, digest, ((path, size, digest),), False))
    return files, dict(chain=chain, sources=sources)


def _plan(package, paths, operation, *, include_ort=True):
    """Validate metadata and lengths only, without reading bulk chunks."""
    need(operation in (V3, MINI), "Unsupported standalone tool")
    need(type(include_ort) is bool, "Expected an explicit runtime switch")
    prefix = operation.removeprefix("m2.") + "/"
    records = [r for r in inventory()["standalone"] if r["operation"] == operation]
    need(len(records) == 1, "Ambiguous catalogue identity")
    model = records[0]
    manifest = source(package, WEB + "/__manifest.json")
    need(manifest and manifest.stat().st_size <= 8_000_000, "Missing package index")
    raw = manifest.read_bytes()
    index = decode(raw)
    need(index["schema"] == "sherloq.dependencies/1" and isinstance(index["files"], dict)
         and isinstance(index["chunks"], dict), "Incompatible package index")
    descriptor, desc = _existing(paths, index, prefix + "model.json", model["descriptorSha256"])
    _, config = _existing(paths, index, prefix + "noiseprint-configuration.mjs", CONFIG[1], CONFIG[0])
    data = decode(descriptor)
    need(data["operation"] == operation and data["id"] == model["id"]
         and data["schema"] == "sherloq." + prefix[:-1] + "/1", "Wrong standalone descriptor")
    digest = model["graphSha256"]
    need(isinstance(digest, str) and HEX.fullmatch(digest), "Invalid graph identity")
    graph = "graph/" + digest + ".onnx"
    size = model["graphBytes"]
    expected = {key:dict(file=name, bytes=n, sha256=h) for key,(name,n,h) in NOISE.items() if key != "manifest"}
    if operation == MINI:
        need(data["graphSha256"] == digest and size in (None, MINI_BYTES), "Mini2P graph mismatch")
        size = MINI_BYTES
    else:
        need(data["graph"] == dict(url="./" + graph, bytes=size, sha256=digest)
             and data["noiseprint"] == dict(expected, url="./noiseprint/"), "V3 descriptor mismatch")
    files = [_file(package, index, prefix + "noiseprint/" + name, n, h) for name,n,h in NOISE.values()]
    need(all(len(f.parts) == 1 for f in files), "Expected self-contained Noiseprint resources")
    small = files[0].parts[0][0]
    need(file_sha(small) == files[0].digest and load(small) == expected, "Wrong Noiseprint manifest")
    proof = dict(schema="sherloq.standalone-layer/1", operation=operation,
                 packageManifestSha256=hashlib.sha256(raw).hexdigest(),
                 descriptor=desc, configuration=config, graph=prefix + graph)
    if include_ort:
        extra, runtime = _runtime(package, paths, index, operation, prefix, graph)
        proof.update(schema="sherloq.standalone-layer/2", runtime=runtime)
        files.extend(extra)
    files.append(_file(package, index, prefix + graph, size, digest))
    return files, proof


def _link(file, dest):
    if len(file.parts) != 1:
        return False
    path = file.parts[0][0]
    try:
        os.link(path, dest, follow_symlinks=False)
    except OSError as exc:
        if exc.errno not in (errno.EXDEV, errno.ENOTSUP, errno.EPERM, errno.EMLINK, errno.ENOSYS):
            raise
        return False
    need(not dest.is_symlink() and dest.samefile(path) and dest.stat().st_size == file.size
         and file_sha(dest) == file.digest, "Linked resource mismatch for " + file.name)
    return True


def _state(path):
    info = path.lstat()
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


@contextmanager
def layer(package: Path, work: Path, operation: str, *, include_ort=True):
    """Yield (temporary root, relative proof) for a local, read-only run.

    include_ort=False reproduces the four-file first observation and its
    original receipt format, even when runtime sources are unavailable.
    """
    package, work, paths = _directory(package), _directory(work), roots()
    need(not any(work.is_relative_to(p) for p in (package / "web", package / "web-assets", *paths)),
         "Keep temporary files outside resource trees")
    files, proof = _plan(package, paths, operation, include_ort=include_ort)
    # A failure to link may require more space. Recheck before each write.
    necessary = sum(f.size for f in files if len(f.parts) > 1)
    need(shutil.disk_usage(work).free >= necessary + RESERVE, "Insufficient temporary space")
    with tempfile.TemporaryDirectory(dir=work, prefix=".standalone-") as name:
        folder = Path(name)
        entries, states = {}, {}
        written = linked = 0
        for file in files:
            dest = folder / file.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            if _link(file, dest):
                method = "linked"
                linked += file.size
            else:
                if len(file.parts) > 1:
                    necessary -= file.size
                need(shutil.disk_usage(folder).free >= necessary + file.size + RESERVE,
                     "Insufficient temporary space before assembly")
                with dest.open("xb") as stream:
                    assemble(stream, file)
                method = "assembled"
                written += file.size
            states[file.name] = _state(dest)
            entries[file.name] = dict(bytes=file.size, sha256=file.digest, method=method,
                chunks=[dict(bytes=n, sha256=h) for _,n,h in file.parts] if file.from_chunks else [])
        pieces = [h for f in files if f.from_chunks for _,_,h in f.parts]
        proof.update(files=entries, counters=dict(files=len(files), bytes=linked + written,
                     linkedBytes=linked, writtenBytes=written, chunks=len(pieces), distinctChunks=len(set(pieces))))
        proof["sha256"] = sha(proof)
        try:
            yield folder, proof
        finally:
            for path, state in states.items():
                need(source(folder, path) and _state(folder / path) == state,
                     "Resource changed during temporary use " + path)
