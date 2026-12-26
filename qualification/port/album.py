"""Ephemeral photo manifests for a single authenticated campaign."""
from base64 import b64decode, b64encode
import json
from contextlib import contextmanager
from contextvars import ContextVar
from hashlib import sha256
from pathlib import Path

from lab.codec import encode, file_sha, need, sha

ACTIVE = ContextVar("campaign_album", default=None)
EXTENSIONS = frozenset(json.loads(Path(__file__).with_name("image-extensions.json").read_text()))
MAX_BYTES = 200 * 1024**2


class Album:
    def __init__(self, rows):
        need(type(rows) is list and 1 <= len(rows) <= 512, "Invalid album size")
        self.items = {}
        samples = []
        seen = set()
        total = 0
        for i, row in enumerate(rows, 1):
            need(type(row) is list and len(row) == 5, "Invalid photo descriptor")
            token, size, w, h, ext = row
            need(type(token) is str and len(token)==44 and type(ext) is str and ext in EXTENSIONS,
                 "Invalid photo type")
            raw = b64decode(token, validate=True)
            need(len(raw)==32 and b64encode(raw).decode()==token and raw not in seen, "Invalid photo identity")
            seen.add(raw)
            need(type(size) is int and 0 < size <= MAX_BYTES-total, "Invalid photo size")
            total += size
            need(all(type(v) is int and 0 < v <= 65535 for v in (w,h)) and w*h <= 150_000_000,
                 "Invalid photo dimensions")
            key = f"album-{i:03d}"
            filename = key+"."+ext
            self.items[key] = dict(sha256=raw.hex(), size=size)
            samples.append(dict(id=key, fixture="photograph", native=[w,h], sizeMP=w*h/1_000_000,
                                files=[dict(path=filename, sha256=raw.hex())]))
        self.document = dict(schema="sherloq.inputs/1", samples=samples)
        self.digest = sha(self.document)

    @contextmanager
    def bind(self, folder=None):
        """Compile from bytes. Only the isolated browser needs a file."""
        need(ACTIVE.get() is None, "Nested private session")
        raw = encode(self.document)
        need(sha256(raw).hexdigest() == self.digest, "Private manifest changed")
        path = None
        try:
            if folder is not None:
                target = Path(folder).resolve(strict=True)/"album.json"
                with target.open("xb") as f:
                    path = target
                    f.write(raw)
            token = ACTIVE.set((self.digest, path if path is not None else raw, list(self.items)))
            try:
                yield
            finally:
                ACTIVE.reset(token)
        finally:
            if path is not None:
                path.unlink(missing_ok=True)

    def install(self, folder, inputs):
        need(set(inputs)==set(self.items), "Incomplete album")
        for sample in self.document["samples"]:
            source = inputs[sample["id"]]
            target = Path(folder)/sample["files"][0]["path"]
            need(source.parent==folder and source.resolve()==source and source.is_file() and
                 source.stat().st_nlink==1 and source.stat().st_size==self.items[sample["id"]]["size"] and
                 not target.exists() and not target.is_symlink(), "Invalid staged photo")
            source.rename(target)
            target.chmod(0o400)


def selected(ids):
    current = ACTIVE.get()
    if current is None:
        return None
    need(ids == current[2], "Selection differs from the private manifest")
    return current[0]


def active(digest):
    current = ACTIVE.get()
    return current is not None and current[0] == digest


def manifest(digest):
    need(active(digest), "Private manifest expired")
    path = ACTIVE.get()[1]
    if isinstance(path, bytes):
        return path
    need(path.resolve()==path and path.is_file() and file_sha(path)==digest, "Private manifest changed")
    return path
