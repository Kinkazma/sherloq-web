"""One explicit, immutable Web edition for every station and every part of a series.

Only a local CLI flag permits using the development mount. The order never
provides a path. Missing edition preserves the original 65-entry programme.
"""
from contextlib import contextmanager
import os

from lab.codec import HEX, need

# The catalogue itself is process-global. This scope is for one CLI invocation,
# just like edition.registered. Nested plan readers reuse the same catalogue.
_active = None


def pin(data):
    if "edition" not in data:
        return None
    key = data["edition"]
    need(isinstance(key, str) and HEX.fullmatch(key), "Use a registered Web edition SHA-256")
    return key


def settings(data):
    key = pin(data)
    return {} if key is None else {"edition": key}


def current(data):
    from .edition import dinolizer
    key = dinolizer.panels.registry()["selected"]
    need(pin(data) in (None,key), "This programme already names a different edition")
    return dict(data, edition=key)


@contextmanager
def scope(data, *, execute=False, installed=False):
    global _active
    key = pin(data)
    need(not installed or (execute and key), "A development mount requires an edition and a run")
    if _active:
        need(key == _active[0] and (not execute or _active[1]) and not installed,
             "Changed edition or execution scope")
        yield
        return
    if key is None:
        yield
        return
    from . import edition
    previous = {k:os.environ.get(k) for k in ("SHERLOQ_ASSETS","SHERLOQ_PLAYWRIGHT","SHERLOQ_MODEL_CHUNKS")}
    try:
        if installed:
            edition.installed(key)
        with edition.registered(key,execute=execute):
            _active=(key,execute)
            yield
    finally:
        _active=None
        if installed:
            for name, value in previous.items():
                if value is None:
                    os.environ.pop(name,None)
                else:
                    os.environ[name]=value
