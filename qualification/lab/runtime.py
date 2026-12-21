"""One disposable worker. The caller supplies the observation and cancellation policy."""
from __future__ import annotations

from contextlib import contextmanager, suppress, ExitStack
import os
from pathlib import Path
import queue
import signal
import subprocess
import threading
import time
import sys
import tempfile

from .codec import ROOT, Invalid, decode, encode, need
from .evidence import safe_message
from .startup import observation as startup_observation

MAX_MESSAGE = 2 * 1024**2
ENV_KEYS = {
    "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "USERPROFILE", "APPDATA",
    "LOCALAPPDATA", "HOME", "LANG", "LC_ALL", "TMP", "TEMP", "TMPDIR", "USER", "LOGNAME",
    "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY",
    "PLAYWRIGHT_BROWSERS_PATH", "SHERLOQ_PLAYWRIGHT", "SHERLOQ_ASSETS", "CHROME_PATH",
    "SHERLOQ_MODEL_CHUNKS"
}


class Fault(Exception):
    """A worker failure is local to this attempt. Journal errors never enter this path."""
    def __init__(self, status, code, detail="", *, retry=False, startup=None):
        super().__init__(detail or code)
        self.status, self.code, self.retry = status, code, retry
        self.detail = safe_message(detail)
        self.startup = startup

    def report(self, phase):
        error = {"code": self.code, "stage": phase, "detail": self.detail}
        if phase == "startup" and self.startup:
            error["startup"] = self.startup
        return {"status": self.status, "error": error}


class Clock:
    wall = staticmethod(time.time)
    monotonic = staticmethod(time.monotonic)
    wait = staticmethod(time.sleep)


class Stop:
    def __init__(self, path):
        self.path = Path(path) / "pause"
        self.signalled = False

    def request(self, *_):
        self.signalled = True

    def __call__(self):
        return self.signalled or self.path.exists()

    @contextmanager
    def signals(self):
        previous = {}
        try:
            for sig in (signal.SIGINT, signal.SIGTERM):
                previous[sig] = signal.signal(sig, self.request)
            yield
        finally:
            for sig, prior in previous.items():
                signal.signal(sig, prior)


class Watch:
    def __init__(self, clock, budget, contact, stall, cutoff):
        self.clock = clock
        self.began = self.contact = self.progress = clock.monotonic()
        self.budget = budget
        self.contact_limit = contact
        self.stall_limit = stall
        self.cutoff = cutoff
        self.phase = "dispatch"
        self.units = set()

    def elapsed(self):
        return round(max(0, self.clock.monotonic() - self.began), 6)

    def left(self):
        now = self.clock.monotonic()
        available = self.cutoff()
        if available <= 0:
            raise Fault("INTERRUPTED", "window-closed", retry=True)
        budget = self.budget - (now - self.began)
        if budget <= 0:
            raise Fault("TIMEOUT", "case-deadline")
        contact = self.contact_limit - (now - self.contact)
        if contact <= 0:
            raise Fault("TIMEOUT", "no-contact", retry=True)
        stall = self.stall_limit - (now - self.progress) if self.stall_limit else float("inf")
        if stall <= 0:
            raise Fault("TIMEOUT", "no-progress", retry=True)
        return min(available, budget, contact, stall)

    def touch(self, phase, receipt=None):
        self.left()
        self.contact = self.clock.monotonic()
        if phase != "heartbeat":
            self.phase = safe_message(phase)[:80]
        if receipt and receipt not in self.units:
            self.progress = self.contact
            self.units.add(receipt)


def worker_env(inputs):
    env = {k: v for k, v in os.environ.items() if k.upper() in ENV_KEYS}
    if inputs:
        env["SHERLOQ_INPUTS"] = str(inputs)
    return env


class Process:
    def __init__(self, command, env=None, cwd=ROOT):
        try:
            self.p = subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.DEVNULL, start_new_session=os.name == "posix",
                                      creationflags=(subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0))
        except OSError as exc:
            raise Fault("HARNESS_ERROR", "cannot-start-worker", type(exc).__name__) from exc
        self.messages = queue.Queue(maxsize=64)
        self.closed = threading.Event()
        self.writer = None
        self.reader = threading.Thread(target=self._read, name="qualification-ndjson", daemon=True)
        self.reader.start()

    def _post(self, value):
        while not self.closed.is_set():
            try:
                self.messages.put(value, timeout=0.1)
                return
            except queue.Full:
                continue

    def _read(self):
        try:
            while not self.closed.is_set():
                raw = self.p.stdout.readline(MAX_MESSAGE+1)
                if not raw:
                    break
                if len(raw) > MAX_MESSAGE or not raw.endswith(b"\n"):
                    self._post(Fault("HARNESS_ERROR", "invalid-frame-size"))
                    return
                self._post(raw)
        except (ValueError, OSError):
            pass
        self._post(Fault("CRASHED", "worker-eof", retry=True))

    def receive(self, remaining):
        while True:
            try:
                raw = self.messages.get(timeout=max(0, min(0.25, remaining())))
            except queue.Empty:
                continue
            remaining()
            if isinstance(raw, Fault):
                raise raw
            try:
                message = decode(raw)
                need(isinstance(message, dict) and isinstance(message.get("type"), str), "Missing message type")
            except (TypeError, ValueError, RecursionError, UnicodeError) as exc:
                raise Fault("HARNESS_ERROR", "invalid-ndjson") from exc
            return message

    def send(self, body, remaining):
        remaining()
        raw = encode(body)+b"\n"
        if len(raw) > 1024**2:
            raise Fault("HARNESS_ERROR", "oversized-request")
        # A dead process can stop reading before Python has flushed the request.
        sent = threading.Event()
        failures = []
        def write():
            try:
                remaining()
                self.p.stdin.write(raw)
                self.p.stdin.flush()
            except Fault as exc:
                failures.append(exc)
            except (ValueError, OSError) as exc:
                failures.append(type(exc).__name__)
            finally:
                sent.set()
        writer = threading.Thread(target=write, name="qualification-send", daemon=True)
        self.writer = writer
        remaining()
        writer.start()
        while not sent.wait(max(0, min(0.25, remaining()))):
            pass
        if failures:
            if isinstance(failures[0], Fault):
                raise failures[0]
            raise Fault("CRASHED", "broken-pipe", failures[0], retry=True)
        remaining()

    def _signal(self, hard=False):
        if os.name == "posix":
            with suppress(ProcessLookupError):
                os.killpg(self.p.pid, signal.SIGKILL if hard else signal.SIGTERM)
        elif self.p.poll() is None:
            subprocess.run(["taskkill", "/PID", str(self.p.pid), "/T", "/F"], timeout=4,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

    @property
    def returncode(self):
        return self.p.returncode

    def close(self):
        self.closed.set()
        # The worker treats stdin EOF and SIGTERM as requests to close its own browser.
        # Avoid blocking on a write lock if the child has stopped draining its pipe.
        if not self.writer or not self.writer.is_alive():
            with suppress(OSError, ValueError):
                self.p.stdin.close()
        elif self.p.poll() is None:
            self._signal()
        try:
            self.p.wait(timeout=4.5)
        except subprocess.TimeoutExpired:
            self._signal(hard=True)
            self.p.wait(timeout=1)
        if os.name == "posix":
            self._signal(hard=True)
        if self.writer:
            self.writer.join(timeout=0.1)
        if not self.writer or not self.writer.is_alive():
            with suppress(OSError, ValueError):
                self.p.stdin.close()
        self.reader.join(timeout=0.25)
        if not self.reader.is_alive():
            self.p.stdout.close()


@contextmanager
def worker(target, inputs=None, *, gpu_launch=None):
    command = ["node", str(ROOT / "browser/worker.mjs"), target]
    env = worker_env(inputs)
    if gpu_launch is not None:
        if gpu_launch!="enabled" or target!="chromium":
            raise Fault("HARNESS_ERROR","invalid-launch-mode")
        env["SHERLOQ_LAUNCH_GPU"]="enabled"
    with ExitStack() as stack:
        if target == "firefox" and sys.platform == "darwin":
            # Firefox looks up the macOS home through CoreFoundation, separately
            # from HOME. Isolate both, keeping the shared Playwright binaries.
            env.setdefault("PLAYWRIGHT_BROWSERS_PATH", str(Path.home()/"Library/Caches/ms-playwright"))
            home = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix="sherloq-firefox-")))
            for name in ("Downloads", "Documents", "Desktop", "Music", "Movies", "Pictures",
                         "Library/Application Support", "Library/Caches", "Library/Preferences"):
                (home/name).mkdir(parents=True, exist_ok=True)
            env.update(HOME=str(home), CFFIXED_USER_HOME=str(home))
        process = Process(command, env=env)
        stack.callback(process.close)
        yield process


def unpack(message):
    if message.get("type") == "error":
        detail = message.get("message", "unclassified worker error")
        startup = None
        if "startup" in message and message.get("attempt") is None:
            # An optional observation cannot alter the original fault or retry.
            with suppress(Invalid):
                startup = startup_observation(message["startup"])
        for phase in ("startup","next","task","result","confirm"):
            marker="Page loop stopped "+phase
            if detail in (marker,marker+" after missed heartbeat",marker+" after missed progress",
                          marker+" after missed heartbeat and progress"):
                # The page observed termination of its main loop. A failed
                # delivery is not evidence of a browser crash. Only a 'next'
                # failure is known to precede the product call for this job.
                raise Fault("HARNESS_ERROR","page-loop-"+phase,detail,retry=phase=="next",
                            startup=startup if phase=="startup" else None)
        if any(s in str(detail).lower() for s in ("closed", "disconnected", "crash", "target destroyed")):
            raise Fault("CRASHED", "page-closed", detail, retry=True, startup=startup)
        raise Fault("HARNESS_ERROR", "worker-error", detail, startup=startup)
    return message


def expect_attempt(message, attempt):
    if message.get("attempt") != attempt:
        raise Fault("HARNESS_ERROR", "stale-attempt")
    return unpack(message)
