"""Original files for isolated UI runs. No input pathname travels on the wire."""
from base64 import b64decode, b64encode
from contextlib import contextmanager
from contextvars import ContextVar
from re import fullmatch

from lab.codec import need
from port.album import EXTENSIONS as IMAGES, MAX_BYTES

BATCH = IMAGES | {"pdf"}
ROUTES = {"file-open": IMAGES, "file-batch": BATCH}
ACTIVE = ContextVar("campaign_files", default=None)


def _rectangles(rows, ext, targets):
    """One explicit, half-open pixel rectangle per unique imported image."""
    need(type(rows) is list and 0 < len(rows) <= 2000-len(targets) and
         (ext == "pdf" or len(rows) == 1), "Invalid private rectangle list")
    result = []
    for row in rows:
        need(type(row) is list and len(row) == 8, "Invalid private rectangle")
        page, pixels, width, height, x0, y0, x1, y1 = row
        need(all(type(v) is int and 0 <= v < 2**53
                 for v in (page, width, height, x0, y0, x1, y1)) and
             (page > 0 if ext == "pdf" else page == 0) and
             x0 < x1 <= width and y0 < y1 <= height and
             (x0, y0, x1, y1) != (0, 0, width, height), "Invalid private rectangle bounds")
        need(type(pixels) is str and fullmatch("[a-f0-9]{64}", pixels) and pixels not in targets,
             "Invalid or duplicate private pixel identity")
        targets.add(pixels)
        result.append(row.copy())
    return result


class Documents:
    def __init__(self, suite, rows):
        need(suite in ROUTES and type(rows) is list and 1 <= len(rows) <= 512,
             "Invalid original file selection")
        self.items, self.files = {}, {}
        seen, targets = set(), set()
        total = 0
        for index, row in enumerate(rows, 1):
            need(type(row) is list and (len(row) == 3 or suite == "file-batch" and len(row) == 4),
                 "Invalid original file descriptor")
            token, size, ext = row[:3]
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
            if len(row) == 4:
                self.files[key]["zones"] = _rectangles(row[3], ext, targets)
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
