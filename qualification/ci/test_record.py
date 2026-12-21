"""Private CLI and restart contract with a simulated page, assets and free space."""
from contextlib import contextmanager, nullcontext, redirect_stderr, redirect_stdout
from functools import lru_cache, partial
import hashlib
from io import StringIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from capture import packet
from capture.station import Collection
from ci import record
from footprint import phase
from lab.codec import ROOT, Invalid, decode, encode, load, sha
from port.test_port import Loop
from tests.support import FakeClock


PRIVATE = "private-record-marker"
FREE = 49_876_543_210
STATION = "a"*32
FLAGS = ["--shard", "1/2", "--run-id", "1234", "--station", STATION]


class Recording(unittest.TestCase):
    def setUp(self):
        private = TemporaryDirectory(prefix=PRIVATE, dir=ROOT.parent)
        self.addCleanup(private.cleanup)
        self.root = Path(private.name).resolve()
        self.output = self.root/"recording"
        self.clock = FakeClock()
        self.launched = 0
        self.low = None
        self.assets = os.getenv("SHERLOQ_ASSETS")
        self.verify = lambda *_: sha(PRIVATE)
        self.checkpoint = phase.checkpoint
        for guard in (
            patch("subprocess.Popen", side_effect=AssertionError("No subprocess")),
            patch.object(record, "roots", return_value=()),
            patch.object(record, "subset", side_effect=lambda *_: nullcontext(self.root)),
            patch.object(record, "verify_files", side_effect=lambda *a: self.verify(*a)),
            patch.object(record, "Collection", partial(Collection, clock=self.clock, launch=self.launch)),
            patch.object(record, "prepare", lru_cache(maxsize=8)(record.prepare)),
            patch.object(phase, "checkpoint", self.measure),
        ):
            guard.start()
            self.addCleanup(guard.stop)

    @contextmanager
    def launch(self, state, *args, **kwargs):
        self.assertEqual(os.environ["SHERLOQ_ASSETS"], str(self.root))
        self.launched += 1
        wire = Loop(state, self.clock)
        wire.handshake.update(session=uuid4().hex, page=uuid4().hex)
        with wire(*args, **kwargs):
            yield wire

    def measure(self, folder, model, stage):
        free = 1 if self.low == stage else FREE
        with patch.object(phase.shutil, "disk_usage", return_value=SimpleNamespace(free=free)):
            return self.checkpoint(folder, model, stage)

    def part(self, n=1):
        return self.output/"passes"/f"{n:08d}"

    def cli(self, action, *options, code=0):
        args = [action, *FLAGS, "--out", str(self.output), *map(str, options)]
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            result = record.main(args)
        self.assertEqual(os.getenv("SHERLOQ_ASSETS"), self.assets)
        self.assertEqual(err.getvalue(), "")
        self.assertEqual(result, code, out.getvalue())
        data = decode(out.getvalue())
        self.assertEqual(data["exitCode"], code)
        self.assertTrue(all(type(v) is int for v in data.values()))
        self.assertTrue(data.keys() <= set(("index fractions requested exitCode candidatePaths modeledBytes "
                          "budgetBytes settled attempts events reportedModes pending sessions incompletePasses").split()))
        if code == 1:
            self.assertEqual(data, {"exitCode": 1})
        return data

    def test_plan_and_rejections_are_private(self):
        size = self.cli("plan")["modeledBytes"]
        self.assertEqual(self.cli("plan", "--budget-bytes", size)["requested"], 2)
        self.cli("plan", "--budget-bytes", size-1, code=3)
        for bad in (["--station", PRIVATE], ["--run-id", PRIVATE], ["--shard", "1/3"],
                    ["--resume"], ["--budget-bytes", 2**53], ["--unknown", PRIVATE]):
            self.cli("plan", *bad, code=1)
        self.assertFalse(self.output.exists())
        self.cli("run", "--budget-bytes", size-1, code=3)
        self.assertFalse(self.part().exists())
        self.assertEqual(self.launched, 0)

    def test_incident_only_on_failure_and_no_private_payload(self):
        path = self.root/"incident.json"
        flags = ["--incident-file", path]
        self.cli("plan", *flags)
        self.cli("run", "--budget-bytes", 1, *flags, code=3)
        self.assertFalse(path.exists())
        self.cli("run", "--station", PRIVATE, *flags, code=1)
        note = load(path)
        self.assertEqual(set(note), set("schema exitCode action phase exception errno source messageSha256".split()))
        self.assertEqual((note["schema"], note["exitCode"], note["phase"], note["action"], note["exception"]),
                         ("sherloq.record-incident/1", 1, "prepare", "run", "Invalid"))
        self.assertIsNone(note["errno"])
        self.assertRegex(note["messageSha256"], "^[a-f0-9]{64}$")
        self.assertGreater(note["source"]["line"], 0)
        self.assertNotEqual(note["source"]["file"], "lab/codec.py")
        self.assertTrue((ROOT/note["source"]["file"]).is_file())
        for token in (PRIVATE, str(ROOT), STATION):
            self.assertNotIn(token, path.read_text())
        self.assertLess(path.stat().st_size, 512)
        if os.name == "posix":
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.cli("check", *flags, code=1)
        self.assertEqual(load(path), note)
        bad = self.root/"options.json"
        self.cli("run", "--shard", PRIVATE, "--incident-file", bad, code=1)
        self.assertEqual(load(bad)["phase"], "options")
        self.assertEqual(self.launched, 0)

    def test_resource_error_keeps_errno_without_filename_and_resume_still_works(self):
        path = self.root/"issue.json"
        exc = FileNotFoundError(2, PRIVATE, str(self.root))
        with patch.object(record, "roots", side_effect=exc):
            self.cli("run", "--incident-file", path, code=1)
        note = load(path)
        self.assertEqual((note["phase"], note["exception"], note["errno"]), ("resources", "FileNotFoundError", 2))
        self.assertEqual(note["source"]["file"], "ci/record.py")
        self.assertIn("roots()", (ROOT/"ci/record.py").read_text().splitlines()[note["source"]["line"]-1])
        self.assertEqual(note["messageSha256"], hashlib.sha256(str(exc).encode()).hexdigest())
        self.assertNotIn(PRIVATE, path.read_text())
        self.assertEqual(self.launched, 0)
        self.assertTrue(self.part().exists())
        self.cli("run", "--incident-file", path, "--resume")
        self.cli("check")
        self.assertEqual(load(path), note)

    def test_incident_cannot_enter_campaign_or_source_or_replace_a_reference(self):
        self.cli("run", "--max-jobs", 1, code=3)
        reference = self.root/"reference.json"
        reference.write_bytes(b"untouched")
        link = self.root/"link.json"
        link.symlink_to(reference)
        alias = self.root/"alias"
        alias.symlink_to(self.root, target_is_directory=True)
        assets = self.root/"assets"
        assets.mkdir()
        with patch.object(packet, "publish_new") as publish:
            for dest in (self.output/"issue.json", self.part()/"issue.json", ROOT/"ci"/"issue.json",
                         alias/"issue.json", self.root/"absent"/"issue.json", link, reference):
                self.cli("plan", "--budget-bytes", 0, "--incident-file", dest, code=1)
            with patch.dict(os.environ, {"SHERLOQ_ASSETS":str(assets)}), patch.object(self,"assets",str(assets)):
                self.cli("plan", "--budget-bytes", 0, "--incident-file", assets/"issue.json", code=1)
            publish.assert_not_called()
        self.assertEqual(reference.read_bytes(), b"untouched")
        self.assertFalse((self.root/"absent").exists())
        self.cli("check", code=3)

    def test_incident_publication_failure_never_changes_the_exit_or_history(self):
        path = self.root/"incident.json"
        self.cli("run", "--max-jobs", 1, code=3)
        for exc in (PermissionError(PRIVATE), FileExistsError(PRIVATE)):
            with patch.object(packet, "publish_new", side_effect=exc) as publish:
                self.cli("check", "--run-id", "987", "--incident-file", path, code=1)
                self.assertEqual(publish.call_args.args[0], path)
            self.assertFalse(path.exists())
        self.cli("check", code=3)
        self.cli("run", "--resume")
        self.assertEqual(self.cli("check")["attempts"], 2)

    def test_incident_cannot_claim_a_missing_input_or_an_ancestor(self):
        parameters = self.root/"parameters.json"
        malformed = self.root/"malformed.json"
        issue = self.root/"new.json"
        sibling = self.root/"new-incident.json"
        self.output = issue/"recording"
        for path, spec, options in ((parameters, parameters, []), (malformed, malformed, ["--shard", "x"]),
                                    (issue, parameters, [])):
            with self.subTest(path=path, options=options):
                self.cli("plan", "--allowances", spec, "--incident-file", path, *options, code=1)
                self.assertFalse(path.exists())
        resource = self.root/"second.json"
        assets = os.pathsep.join(map(str, (self.root/"layer", resource/"assets")))
        with patch.dict(os.environ, {"SHERLOQ_ASSETS":assets}), patch.object(self,"assets",assets):
            self.cli("plan", "--allowances", parameters, "--incident-file", resource, code=1)
            self.assertFalse(resource.exists())
            self.cli("plan", "--allowances", parameters, "--incident-file", sibling, code=1)
            self.assertEqual(load(sibling)["phase"], "prepare")
        self.assertEqual(self.launched, 0)

    def test_receipt_write_error_after_audit_change_keeps_its_own_phase(self):
        incident = self.root/"incident.json"
        audits = iter((sha("before"),sha("after")))
        self.verify = lambda *_: next(audits)
        save = record._save
        def refuse(path, doc):
            if path.name == "receipt.json":
                self.assertEqual(doc["auditError"], "different")
                raise PermissionError(13, PRIVATE)
            save(path, doc)
        with patch.object(record, "_save", refuse):
            self.cli("run", "--incident-file", incident, code=1)
        self.assertFalse((self.part()/"receipt.json").exists())
        self.assertTrue((self.part()/"return.json.gz").is_file())
        note = load(incident)
        self.assertEqual((note["phase"], note["exception"], note["errno"]), ("receipt", "PermissionError", 13))
        self.assertNotIn(PRIVATE, incident.read_text())

    def test_explicit_cause_and_unexpected_failure_are_bounded(self):
        path = self.root/"wrapper.json"
        def absent():
            raise ValueError(PRIVATE) from PermissionError(13, PRIVATE)
        with patch.object(record, "roots", side_effect=absent):
            self.cli("run", "--incident-file", path, code=1)
        note = load(path)
        self.assertEqual((note["phase"],note["exception"],note["errno"]), ("resources","PermissionError",13))
        self.assertEqual(note["source"]["file"], "ci/record.py")
        self.assertNotIn(PRIVATE, path.read_text())
        path = self.root/"unexpected.json"
        custom = type(PRIVATE, (Exception,), {})
        with patch.object(record, "prepare", side_effect=custom(PRIVATE)):
            self.cli("plan", "--incident-file", path, code=1)
        self.assertEqual(load(path)["exception"], "Exception")
        self.assertNotIn(PRIVATE, path.read_text())
        self.assertEqual(self.launched, 0)

    def test_failure_to_open_creates_only_the_sibling_incident(self):
        path = self.root/"opening.json"
        self.output.write_bytes(b"reference")
        self.cli("run", "--incident-file", path, code=1)
        self.assertEqual(self.output.read_bytes(), b"reference")
        self.assertEqual(load(path)["phase"], "open")
        self.assertEqual(load(path)["exception"], "FileExistsError")
        self.assertEqual(self.launched, 0)

    def test_cumulative_receipt_reuses_confirmed_prefix_once(self):
        first = self.cli("run", "--max-jobs", 1, code=3)
        self.assertEqual((first["reportedModes"], first["pending"]), (1, 1))
        self.assertEqual(first, self.cli("check", code=3))
        path = self.part()/"return.json.gz"
        before = packet.read(path)
        final = self.cli("run", "--resume")
        self.assertEqual((final["reportedModes"], final["attempts"], final["pending"]), (2, 2, 0))
        self.assertEqual(self.cli("check"), final)
        self.assertEqual(self.cli("run"), final)
        self.assertEqual(self.launched, 2)
        self.assertFalse(self.part(3).exists())
        self.assertEqual(before, packet.read(path))
        after = packet.read(self.part(2)/"return.json.gz")
        events = before["stages"]["fragment"]["events"]
        self.assertEqual(events, after["stages"]["fragment"]["events"][:len(events)])
        self.assertEqual(load(self.part(2)/"receipt.json")["previous"], load(self.part()/"receipt.json")["sha256"])
        for option in (["--station", "b"*32], ["--attempt", 2], ["--shard", "2/2"]):
            self.cli("check", *option, code=1)

    def test_shortage_before_or_after_linking_requires_fresh_admission(self):
        for i, stage in enumerate(("before", "linked"), 1):
            self.low = stage
            self.cli("run", code=3)
            self.assertTrue((self.part(i)/"disk"/(stage+".json")).is_file())
            self.assertFalse((self.part(i)/"return.json.gz").exists())
            self.cli("check", code=1)
        self.assertEqual(self.launched, 0)
        self.low = None
        final = self.cli("run")
        self.assertEqual(final["incompletePasses"], 2)
        self.assertEqual(final, self.cli("check"))

    def test_interrupted_return_is_bound_to_the_next_receipt(self):
        self.low = "run"
        part = self.cli("run", "--max-jobs", 1, code=3)
        self.assertEqual(part["reportedModes"], 1)
        path = self.part()/"return.json.gz"
        reports = packet.read(path)
        disk = load(self.part()/"disk"/"run.json")
        self.assertEqual(disk["exitCode"], 2)
        self.assertFalse((self.part()/"receipt.json").exists())
        self.cli("check", code=1)
        self.low = None
        final = self.cli("run", "--resume")
        self.assertEqual((final["incompletePasses"], final["attempts"]), (1, 2))
        note = load(self.part(2)/"receipt.json")
        self.assertEqual(note["previous"], sha(dict(interrupted=1, previous=None, disk=disk["sha256"],
                          binding=note["binding"], packet=reports["sha256"])))
        self.assertEqual(reports, packet.read(path))
        # A final return cannot be passed off as the previous shorter prefix.
        path.write_bytes((self.part(2)/"return.json.gz").read_bytes())
        self.cli("check", code=1)
        self.cli("run", code=1)

    def test_disk_sequence_pending_or_tampered_cannot_look_complete(self):
        self.low = "released"
        out = self.cli("run", code=3)
        self.assertEqual(out["pending"], 0)
        self.assertEqual(out, self.cli("check", code=3))
        disk = self.part()/"disk"
        (disk/"linked.json").rename(self.root/"aside")
        self.cli("check", code=1)
        (self.root/"aside").rename(disk/"linked.json")
        sample = load(disk/"released.json")
        sample["headroomBytes"] = 1
        (disk/"released.json").write_bytes(encode(sample))
        self.cli("run", code=1)
        self.assertEqual(self.launched, 1)

    def test_interruption_after_packet_and_before_receipt_does_not_repeat_work(self):
        save = record._save
        def interrupted(path, doc):
            if path.name == "receipt.json":
                raise OSError(PRIVATE)
            save(path, doc)
        with patch.object(record, "_save", interrupted):
            self.cli("run", code=1)
        self.assertTrue((self.part()/"return.json.gz").is_file())
        self.assertFalse((self.part()/"receipt.json").exists())
        final = self.cli("run")
        self.assertEqual((final["attempts"], final["incompletePasses"], self.launched), (2, 1, 1))
        self.part(2).rename(self.part(3))
        self.cli("check", code=1)
        self.cli("run", code=1)

    def test_return_and_binding_crash_on_either_side_of_publication(self):
        publish = packet.publish_new
        for target in ("binding.json", "return.json.gz", "receipt.json"):
            for linked in (False, True):
                with self.subTest(target=target, linked=linked):
                    self.output = self.root/f"{target}-{linked}"
                    def interrupt(path, raw):
                        if path.name != target:
                            return publish(path, raw)
                        pending = path.parent/".return-1234ab_c"
                        pending.write_bytes(raw if linked else b"{")
                        if linked:
                            os.link(pending, path)
                        raise OSError(PRIVATE)
                    with patch.object(packet, "publish_new", interrupt):
                        self.cli("run", "--max-jobs", 1, code=1)
                    interrupted = target != "binding.json" and not (linked and target == "receipt.json")
                    folder = self.output if target == "binding.json" else self.part()
                    pending = folder/".return-1234ab_c"
                    if linked:
                        self.assertTrue(pending.samefile(folder/target))
                    else:
                        self.assertFalse((folder/target).exists())
                    final = self.cli("run")
                    self.assertEqual((final["incompletePasses"], final["attempts"]), (int(interrupted), 2))
                    self.assertEqual(self.cli("check"), final)
                    self.assertEqual(pending.stat().st_nlink, 1 + int(linked))
                    if not linked:
                        self.assertEqual(pending.read_bytes(), b"{")

    def test_disk_writer_crash_retains_only_the_published_prefix(self):
        write = phase._write_new
        for target, step in (("model", "empty"), ("model", "atomic"), ("before", "result"),
                             ("linked", "alias"), ("run", "atomic"), ("released", "alias")):
            with self.subTest(target=target, step=step):
                self.output = self.root/f"{target}-{step}"
                disk = self.part()/"disk"
                folder = disk/".bench-1234ab_c"
                def interrupt(path, data):
                    if path.stem != target:
                        return write(path, data)
                    folder.mkdir()
                    if step != "empty":
                        staged = folder/(".result-a1234bcd" if step == "atomic" else "result")
                        staged.write_bytes(b"{" if step == "atomic" else encode(data)+b"\n")
                        if step == "alias":
                            os.link(staged, path)
                    raise OSError(PRIVATE)
                with patch.object(phase, "_write_new", interrupt):
                    self.cli("run", code=1)
                self.assertEqual((disk/f"{target}.json").exists(), step == "alias")
                self.cli("check", code=1)
                final = self.cli("run")
                self.assertEqual((final["incompletePasses"], final["attempts"]), (1, 2))
                self.assertEqual(self.cli("check"), final)
                self.assertTrue(folder.is_dir())
                self.assertEqual((disk/f"{target}.json").exists(), step == "alias")

    def test_staging_is_neither_a_wildcard_nor_a_way_to_follow_links(self):
        for case in ("name", "extra", "symlink", "foreign", "third", "wrong-parent", "nested",
                     "disk-link", "wrong-alias", "before-rename"):
            with self.subTest(case=case):
                self.output = self.root/case
                with patch.object(packet, "finish", side_effect=OSError(PRIVATE)):
                    self.cli("run", "--max-jobs", 1, code=1)
                pending = self.part()/".return-ab_45678"
                foreign = self.output/"binding.json"
                if case == "name":
                    pending.with_name(".return-a-free-name").touch()
                elif case == "extra":
                    pending.touch()
                    pending.with_name(".return-abc45678").touch()
                elif case == "symlink":
                    pending.symlink_to(foreign)
                elif case == "foreign":
                    other = self.root/"outside"
                    other.write_bytes(b"{")
                    os.link(other, pending)
                elif case == "third":
                    file = self.part()/"return.json.gz"
                    packet.write(file, packet.recover(self.output/"work"))
                    os.link(file, pending)
                    os.link(file, self.root/"third-name")
                elif case == "wrong-parent":
                    (self.part()/"disk"/pending.name).touch()
                else:
                    folder = self.part()/"disk"/".bench-1234ab_c"
                    folder.mkdir()
                    if case == "nested":
                        (folder/"result").mkdir()
                    elif case == "disk-link":
                        (folder/"result").symlink_to(foreign)
                    elif case == "wrong-alias":
                        os.link(folder.parent/"before.json", folder/"result")
                    else:
                        os.link(folder.parent/"linked.json", folder/".result-abc45678")
                attempts = self.launched
                self.cli("run", code=1)
                self.assertEqual(self.launched, attempts)
                self.assertFalse(self.part(2).exists())

    def test_return_refusal_alone_preserves_the_pending_job_and_first_answer(self):
        with patch.object(packet, "write", side_effect=Invalid("Insufficient space to save the return")):
            data = self.cli("run", "--max-jobs", 1, code=3)
        self.assertEqual((data["attempts"], data["reportedModes"], data["pending"]), (1, 1, 1))
        self.assertFalse((self.part()/"return.json.gz").exists())
        first = packet.recover(self.output/"work")["stages"]["fragment"]["events"]
        final = self.cli("run")
        self.assertEqual((final["attempts"], final["incompletePasses"]), (2, 1))
        after = packet.read(self.part(2)/"return.json.gz")["stages"]["fragment"]["events"]
        self.assertEqual(first, after[:len(first)])

    def test_transport_failure_takes_precedence_over_simultaneous_storage_refusal(self):
        for stage in ("return", "run"):
            with self.subTest(stage=stage):
                self.output = self.root/stage
                self.low = stage
                refused = patch.object(packet, "write", side_effect=Invalid("Insufficient space to save the return"))
                with (patch("port.test_port.ready", return_value={"type": "ready", "target": "other"}),
                      refused if stage == "return" else nullcontext()):
                    issue = self.root/(stage+"-incident.json")
                    self.cli("run", "--incident-file", issue, code=1)
                incident = load(issue)
                self.assertEqual(incident["phase"], "execute")
                for key in ("exception", "errno", "source", "messageSha256"):
                    self.assertIsNone(incident[key])
                doc = packet.recover(self.output/"work")
                self.assertEqual(doc["stages"]["fragment"]["events"][-1]["reason"], "startup-failed")
                self.assertEqual((self.part()/"return.json.gz").is_file(), stage == "run")
                self.assertFalse((self.part()/"receipt.json").exists())
                if stage == "run":
                    self.assertEqual(load(self.part()/"disk"/"run.json")["exitCode"], 2)

    def test_asset_drift_is_terminal_even_if_the_next_probe_would_be_stable(self):
        before, report = sha("before"), {"exitCode": 1, "path": PRIVATE}
        for reason, outcome, expected in (("different", sha(PRIVATE), sha(PRIVATE)),
                ("changed", record.AssetChange(report), sha(report)), ("unavailable", OSError(PRIVATE), None)):
            with self.subTest(reason=reason):
                self.output = self.root/reason
                checks = iter((before, outcome))
                def verify(*_):
                    result = next(checks)
                    if isinstance(result, Exception):
                        raise result
                    return result
                self.verify = verify
                issue = self.root/(reason+"-incident.json")
                self.cli("run", "--incident-file", issue, code=1)
                incident = load(issue)
                self.assertEqual(incident["phase"], "assets-after")
                self.assertEqual(incident["exception"], type(outcome).__name__ if isinstance(outcome, Exception) else None)
                self.assertNotIn(PRIVATE, issue.read_text())
                path = self.part()/"receipt.json"
                refusal = load(path)
                self.assertEqual((refusal["assetsBefore"], refusal["assetsAfter"]), (before, expected))
                self.assertEqual(refusal["summary"]["exitCode"], 1)
                self.assertEqual(refusal["auditError"], reason)
                self.assertNotIn(PRIVATE, path.read_text())
                self.assertEqual(refusal["returnSha256"], packet.read(self.part()/"return.json.gz")["sha256"])
                self.verify = lambda *_: before
                self.cli("check", code=1)
                self.cli("run", "--resume", code=1)
                self.assertEqual(load(path), refusal)
                self.assertFalse(self.part(2).exists())
        self.assertEqual(self.launched, 3)

    def test_valid_return_cannot_fork_the_durable_journal_on_an_interrupted_pass(self):
        self.low = "run"
        self.cli("run", "--max-jobs", 1, code=3)
        path = self.part()/"return.json.gz"
        doc = packet.read(path)
        stage = doc["stages"]["fragment"]
        end = stage["events"][-1]
        self.assertEqual(end["kind"], "stop")
        end["reason"] = "window-closed"
        stage["head"] = end["sha256"] = record.selection.digest(end)
        doc["sha256"] = record.selection.digest(doc)
        self.assertEqual(packet.verify(doc)["pending"], 1)
        path.rename(self.root/"original.json.gz")
        packet.write(path, doc)
        self.low = None
        self.cli("run", code=1)
        self.assertFalse(self.part(2).exists())
        self.assertEqual(self.launched, 1)
