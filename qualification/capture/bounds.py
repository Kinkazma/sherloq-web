"""Canonical CLI storage limits. Retain the supplied unit and an exact byte count."""
import argparse
import re


MAX_BYTES = 2**53 - 1
MAX_MIB = MAX_BYTES // 2**20


def _limit(raw, maximum, *, zero=False):
    if zero and raw == "0":
        return 0
    if isinstance(raw, str) and re.fullmatch(r"[1-9][0-9]{0,15}", raw):
        value = int(raw)
        if value <= maximum:
            return value
    raise argparse.ArgumentTypeError(f"Decimal integer from {0 if zero else 1} to {maximum} expected")


def bytes_limit(raw):
    return _limit(raw, MAX_BYTES)


def mib_limit(raw):
    return _limit(raw, MAX_MIB)


def mib_floor(raw):
    return _limit(raw, MAX_MIB, zero=True)
