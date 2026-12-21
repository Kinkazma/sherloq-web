"""Authenticate the exact bytes handed to the offline TruFor readers."""
from __future__ import annotations

import hashlib
from io import BytesIO
import os
import re
import stat

# Independent whole-file identities. The frozen tensor checks still run after loading.
ORIGINAL = {
    275_168_069: '2845912ff57f33502abea6a2075eecacd093a553825515691598c04ca5e94c12',
}
MINI = {
    132_706_951: 'bd9fd0221c17e8c2e3fa518f2945178a660349c55b333a9680c15e7676fe1dc3',
    # rebuild_mini.py writing to a file object, verified with PyTorch 2.8 and 2.16.
    132_701_389: '6416eebf652d0bf186e47192c73e0bb137a3e92090019379b65785dbadf3bc62',
}


def _open(path, flags):
    return os.open(path, flags | getattr(os, 'O_NONBLOCK', 0) | getattr(os, 'O_BINARY', 0))


def verified_bytes(path, known, *, trusted_sha256=None):
    """Read once, bound the allocation and never reopen the name after verification."""
    if trusted_sha256 is not None and not re.fullmatch('[a-f0-9]{64}', trusted_sha256):
        raise ValueError('Expected an independently trusted lowercase SHA-256')
    # A custom CompactTruFor serialization can include the entire backbone.
    # An explicit pin never disables the bound. Unpinned files need an exact size.
    max_bytes = 2 * max(ORIGINAL)
    with open(path, 'rb', opener=_open) as stream:
        info = os.fstat(stream.fileno())
        size = info.st_size
        expected = known.get(size) if trusted_sha256 is None else trusted_sha256
        if not stat.S_ISREG(info.st_mode) or not 0 < size <= max_bytes or not expected:
            raise ValueError('Unrecognized file size or type before loading')
        data = stream.read(size + 1)
    if len(data) != size or hashlib.sha256(data).hexdigest() != expected:
        raise ValueError('File SHA-256 mismatch before loading')
    return data, expected


def load_verified(path, known, *, trusted_sha256=None):
    """Only callers with independent provenance may pin an alternate serialization."""
    data, digest = verified_bytes(path, known, trusted_sha256=trusted_sha256)
    import torch

    with BytesIO(data) as snapshot:
        return torch.load(snapshot, map_location='cpu', weights_only=True), digest


class _DigestWriter:
    def __init__(self, stream):
        self.stream = stream
        self.sha256 = hashlib.sha256()

    def write(self, data):
        written = self.stream.write(data)
        if written != len(data):
            raise OSError('Incomplete checkpoint write')
        self.sha256.update(data)
        return written

    def flush(self):
        self.stream.flush()


def save_with_digest(bundle, path, *, exclusive=False):
    """Return the identity of our own serialized bytes, without reopening path."""
    import torch

    with open(path, 'xb' if exclusive else 'wb') as stream:
        writer = _DigestWriter(stream)
        torch.save(bundle, writer)
        return writer.sha256.hexdigest()
