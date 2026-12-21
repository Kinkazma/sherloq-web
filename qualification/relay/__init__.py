"""Local lease authority for simulated workers. No transport or process launcher."""
from __future__ import annotations

from contextlib import closing, contextmanager
from pathlib import Path
import re
import sqlite3
import time
from uuid import uuid4

from lab.codec import HEX, Invalid, decode, encode, sha
from lab.journal import State
from lab.report import SCHEMA, merge, verify


class Refused(Invalid):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _require(ok, code):
    if not ok:
        raise Refused(code)


def _binding(lease):
    return {"lease": lease["id"], "station": lease["station"]}


def _scope(plan, lease):
    _require(lease["plan"] == plan.fingerprint and
             lease["id"] == sha({k: v for k, v in lease.items() if k != "id"}), "invalid-lease")
    jobs, scope = plan.shard(lease["index"], lease["total"])
    _require(sha(scope) == lease["assignment"], "wrong-assignment")
    return jobs, scope


class LeasedState(State):
    """Bind the existing journal and every session before dispatching work."""
    def __init__(self, path, plan, lease, *, station, clock=time.time):
        _require(station == lease["station"], "wrong-station")
        jobs, scope = _scope(plan, lease)
        super().__init__(path, plan, scope, jobs, clock=clock)
        self.capability = lease["capability"]
        self.manifest["relay"] = _binding(lease)
        self.link = sha(self.manifest)

    def append(self, kind, **data):
        if kind == "session":
            _require(data["deviceId"] == self.capability, "wrong-capability")
            data["sample"] = dict(data.get("sample", {}), relay=self.manifest["relay"])
        super().append(kind, **data)


def _expires(lease, seen):
    return min(lease["deadlineMs"], seen + lease["contactMs"])


def _live(lease, seen, now):
    _require(now < lease["deadlineMs"], "expired")
    _require(now < seen + lease["contactMs"], "lost-contact")


def _receipt(plan, lease, doc):
    try:
        _require(doc.get("schema") == SCHEMA, "not-a-shard")
        summary = verify(doc)
        _require(encode(doc["plan"]) == encode(plan.header) and
                 encode(doc["partition"]) == encode(_scope(plan, lease)[1]), "wrong-assignment")
        _require(not summary["pending"] and doc["sessions"], "incomplete")
        _require(doc["device"]["id"] == lease["capability"], "wrong-capability")
        _require(all(s["sample"].get("relay") == _binding(lease) for s in doc["sessions"]), "wrong-session")
    except Refused:
        raise
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, ArithmeticError) as error:
        raise Refused("bad-diagnostic") from error
    return dict(_binding(lease), index=lease["index"], capability=lease["capability"],
                diagnosticSha256=doc["sha256"], exitCode=summary["exitCode"])


class Relay:
    """One local SQLite database. Its time and generation numbers are authoritative."""
    @classmethod
    def create(cls, path, plan, parts, *, clock=time.time):
        plan.split(parts)
        path = Path(path)
        path.mkdir(mode=0o700)
        with closing(sqlite3.connect(path / "relay.sqlite")) as db, db:
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE")
            db.execute("CREATE TABLE authority(run TEXT, plan TEXT, parts INTEGER, at INTEGER)")
            db.execute("INSERT INTO authority VALUES(?,?,?,?)",
                       (uuid4().hex, plan.fingerprint, parts, int(clock()*1000)))
            db.execute("""CREATE TABLE leases(
                idx INTEGER, generation INTEGER, ticket BLOB NOT NULL, seen INTEGER NOT NULL,
                receipt BLOB, document BLOB, PRIMARY KEY(idx,generation),
                CHECK((receipt IS NULL) = (document IS NULL)))""")
            db.execute("CREATE UNIQUE INDEX settled ON leases(idx) WHERE receipt IS NOT NULL")
        return cls(path, plan, clock=clock)

    def __init__(self, path, plan, *, clock=time.time, witness=None):
        self.uri = (Path(path) / "relay.sqlite").resolve().as_uri() + "?mode=rw"
        self.plan, self.clock = plan, clock
        with self._tx(witness) as (db, _):
            if witness is not None:
                _require(witness.get("run") == self.run, "wrong-run")
                for item in witness["leases"]:
                    row = db.execute("SELECT ticket,seen,receipt FROM leases WHERE idx=? AND generation=?",
                                     (item["index"], item["generation"])).fetchone()
                    _require(row and decode(row["ticket"])["id"] == item["lease"] and
                             row["seen"] >= item["seen"] and (not item["settled"] or
                             row["receipt"] == encode(item["settled"])), "regression")

    @contextmanager
    def _tx(self, witness=None):
        with closing(sqlite3.connect(self.uri, uri=True)) as db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE")
            run, fingerprint, parts, previous = db.execute("SELECT * FROM authority").fetchone()
            _require(fingerprint == self.plan.fingerprint, "wrong-plan")
            _require(run == getattr(self, "run", run), "wrong-run")
            _require(witness is None or previous >= witness["at"], "regression")
            self.run, self.parts = run, parts
            now = int(self.clock()*1000)
            _require(now >= previous, "clock-regressed")
            db.execute("UPDATE authority SET at=?", (now,))
            # A refused late delivery still advances the authority's time watermark.
            db.execute("SAVEPOINT action")
            try:
                yield db, now
            except Refused:
                db.execute("ROLLBACK TO action")
                db.commit()
                raise
            db.commit()

    def _current(self, db, index):
        _require(type(index) is int and 1 <= index <= self.parts, "wrong-index")
        return db.execute("SELECT * FROM leases WHERE idx=? ORDER BY generation DESC LIMIT 1",
                          (index,)).fetchone()

    def issue(self, index, *, station, capability, lease_seconds=600, contact_seconds=30):
        _require(isinstance(station, str) and re.fullmatch("[0-9a-f]{32}", station), "bad-station")
        _require(isinstance(capability, str) and HEX.fullmatch(capability), "bad-capability")
        _require(all(type(x) is int and x > 0 for x in (lease_seconds, contact_seconds)), "bad-duration")
        with self._tx() as (db, now):
            row = self._current(db, index)
            if row:
                _require(row["receipt"] is None, "already-settled")
                _require(now >= _expires(decode(row["ticket"]), row["seen"]), "busy")
            generation = row["generation"] + 1 if row else 1
            lease = dict(schema="sherloq.lease/1", run=self.run, plan=self.plan.fingerprint, index=index,
                         total=self.parts, assignment=sha(self.plan.shard(index, self.parts)[1]),
                         generation=generation, station=station, capability=capability, issuedMs=now,
                         deadlineMs=now + 1000*lease_seconds, contactMs=1000*contact_seconds)
            lease["id"] = sha(lease)
            db.execute("INSERT INTO leases VALUES(?,?,?,?,NULL,NULL)", (index, generation, encode(lease), now))
            return lease

    def _match(self, db, lease, station):
        row = self._current(db, lease["index"])
        _require(row and row["ticket"] == encode(lease), "stale-lease")
        _require(lease["station"] == station, "wrong-station")
        return row

    def heartbeat(self, lease, *, station):
        with self._tx() as (db, now):
            row = self._match(db, lease, station)
            _require(row["receipt"] is None, "already-settled")
            _live(lease, row["seen"], now)
            db.execute("UPDATE leases SET seen=? WHERE idx=? AND generation=?",
                       (now, row["idx"], row["generation"]))
            return _expires(lease, now)

    def submit(self, lease, diagnostic, *, station):
        # Validate a stable copy before taking the write lock and sampling arrival time.
        lease = decode(encode(lease))
        raw = encode(diagnostic)
        receipt = _receipt(self.plan, lease, decode(raw))
        with self._tx() as (db, now):
            row = self._match(db, lease, station)
            if row["receipt"] is not None:
                _require(row["receipt"] == encode(receipt) and row["document"] == raw, "conflict")
                return receipt
            _live(lease, row["seen"], now)
            db.execute("UPDATE leases SET receipt=?,document=? WHERE idx=? AND generation=?",
                       (encode(receipt), raw, row["idx"], row["generation"]))
            return receipt

    def witness(self):
        """A caller can hold this small checkpoint outside the database across a restart."""
        with self._tx() as (db, now):
            rows = db.execute("SELECT idx,generation,ticket,seen,receipt FROM leases ORDER BY idx,generation")
            return {"run": self.run, "at": now, "leases": [
                dict(index=i, generation=g, lease=decode(t)["id"], seen=s, settled=decode(r) if r else None)
                for i, g, t, s, r in rows]}

    def _checked(self, row, index):
        try:
            ticket = decode(row["ticket"])
            _require((ticket["run"], ticket["total"], ticket["index"], ticket["generation"]) ==
                     (self.run, self.parts, index, row["generation"]), "damaged-receipt")
            if row["receipt"] is None:
                _scope(self.plan, ticket)
                return ticket, None
            doc = decode(row["document"])
            _require(row["receipt"] == encode(_receipt(self.plan, ticket, doc)), "damaged-receipt")
            return ticket, doc
        except (ValueError, KeyError, TypeError, IndexError, AttributeError, ArithmeticError) as error:
            raise Refused("damaged-receipt") from error

    def inventory(self):
        """Snapshot only. A competing claim still has to pass issue() under the lock."""
        due, busy, settled = [], [], []
        with self._tx() as (db, now):
            for index in range(1, self.parts + 1):
                row = self._current(db, index)
                if row is None:
                    due.append(index)
                    continue
                ticket, doc = self._checked(row, index)
                if doc is not None:
                    settled.append(index)
                elif now < _expires(ticket, row["seen"]):
                    busy.append(index)
                else:
                    due.append(index)
        return dict(due=due, busy=busy, settled=settled)

    def collect(self):
        docs = []
        with self._tx() as (db, _):
            for index in range(1, self.parts + 1):
                row = self._current(db, index)
                _require(row and row["receipt"], "missing-shard")
                docs.append(self._checked(row, index)[1])
        return merge(docs)
