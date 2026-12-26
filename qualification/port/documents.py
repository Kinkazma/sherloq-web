"""Original files for isolated UI runs. No input pathname travels on the wire."""
from base64 import b64decode, b64encode
from contextlib import contextmanager
from contextvars import ContextVar

from lab.codec import need
from port.album import EXTENSIONS as IMAGES, MAX_BYTES

BATCH = IMAGES | {"pdf"}
ROUTES = {"file-open": IMAGES, "file-batch": BATCH}
ACTIVE = ContextVar("campaign_files", default=None)


class Documents:
    def __init__(self, suite, rows):
        need(suite in ROUTES and type(rows) is list and 1 <= len(rows) <= 512,
             "Invalid original file selection")
        self.items, self.files = {}, {}
        seen = set()
        total = 0
        for index, row in enumerate(rows, 1):
            need(type(row) is list and len(row) == 3, "Invalid original file descriptor")
            token, size, ext = row
            need(type(ext) is str and ext in ROUTES[suite], "Unsupported original file route")
            need(type(token) is str and len(token) == 44, "Invalid original file digest")
            digest = b64decode(token, validate=True)
            need(len(digest) == 32 and b64encode(digest).decode() == token and digest not in seen,
                 "Invalid or duplicate original file")
            seen.add(digest)
            need(type(size) is int and 0 < size <= MAX_BYTES - total, "Invalid original file size")
            total += size
            key = f"document-{index:03d}"
            self.items[key] = dict(sha256=digest.hex(), size=size)
            self.files[key] = dict(self.items[key], ext=ext)
        self.scenarios = (["private-batch"] if suite == "file-batch" else
                          ["private-" + key for key in self.items])

    def definition(self):
        profile = dict(schema="sherloq.observer/1", name="interface", scenarios=self.scenarios)
        return dict(schema="sherloq.observers/1", name="private-files",
                    steps=[dict(id="files", profile=profile)])

    @contextmanager
    def bind(self, folder=None, inputs=None):
        need(ACTIVE.get() is None, "Nested private session")
        if folder is not None:
            need(set(self.items) == set(inputs) and folder.resolve(strict=True) == folder,
                 "Incomplete original file selection")
            for key, spec in self.files.items():
                source = inputs[key]
                dst = folder / (key + "." + spec["ext"])
                need(source.parent == folder and source.resolve(strict=True) == source and
                     source.is_file() and source.stat().st_nlink == 1 and source.stat().st_size == spec["size"] and
                     not dst.exists() and not dst.is_symlink(),
                     "Invalid original file staging")
                source.rename(dst)
                dst.chmod(0o400)
        token = ACTIVE.set((self, folder))
        try:
            yield
        finally:
            ACTIVE.reset(token)


def scenarios():
    current = ACTIVE.get()
    return current[0].scenarios if current else []


def staged(scenario):
    current = ACTIVE.get()
    need(current and current[1] and scenario in current[0].scenarios, "No private file session")
    docs, folder = current
    keys = docs.items if scenario == "private-batch" else [scenario.removeprefix("private-")]
    return dict(root=str(folder), files=[dict(docs.files[k], key=k) for k in keys])
