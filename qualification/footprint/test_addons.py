"""Tiny invented byte sequences, no real model payload or browser."""
from __future__ import annotations

import errno
import hashlib
import os
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

from footprint import addons as a
from lab.codec import Invalid, encode, sha


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


class LayerTests(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent)
        self.addCleanup(area.cleanup)
        self.root = Path(area.name)
        self.work, self.package, self.client = (self.root / n for n in ("work","package","client"))
        self.work.mkdir()
        self.index = self.package / a.WEB / "__manifest.json"
        self.index.parent.mkdir(parents=True)
        self.manifest = dict(schema="sherloq.dependencies/1", files={}, chunks={})
        self.catalog = dict(standalone=[])
        small = {"program": ("native.program.json", b"first"), "weights": ("native.weights.f32", b"second")}
        aux = {k:dict(file=n, bytes=len(v), sha256=digest(v)) for k,(n,v) in small.items()}
        small = {"manifest": ("native-manifest.json", encode(aux)), **small}
        noise = {k:(n,len(v),digest(v)) for k,(n,v) in small.items()}
        cfg = b"stub"
        self.graphs = {}
        self.parts = {}
        for operation in (a.MINI, a.V3):
            folder = operation[3:]
            pieces = [operation.encode(), b"-end"]
            payload = self.graphs[operation] = b"".join(pieces)
            graph = digest(payload)
            model = dict(schema="sherloq." + folder + "/1", id=folder, operation=operation)
            if operation == a.MINI:
                model.update(graphSha256=graph)
            else:
                model.update(graph=dict(sha256=graph, bytes=len(payload), url="./graph/" + graph + ".onnx"),
                             noiseprint=dict(aux,url="./noiseprint/"))
            self.catalog["standalone"].append(dict(id=folder, operation=operation, descriptorSha256=sha(model),
                graphSha256=graph, graphBytes=len(payload) if operation == a.V3 else None))
            for name, raw in (("model.json",encode(model)), ("noiseprint-configuration.mjs",cfg)):
                relative = folder + "/" + name
                path = self.client / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(raw)
                self.manifest["files"][relative] = dict(size=len(raw),sha256=digest(raw))
            files = {"noiseprint/" + n:[v] for n,v in small.values()}
            files["graph/" + graph + ".onnx"] = pieces
            for name, blocks in files.items():
                raw = b"".join(blocks)
                self.manifest["files"][folder+"/"+name] = dict(size=len(raw),sha256=digest(raw),
                                                              chunks=list(map(digest,blocks)))
                for block in blocks:
                    h = digest(block)
                    part = self.package / a.chunk_name(h)
                    part.parent.mkdir(parents=True, exist_ok=True)
                    if not part.exists():
                        part.write_bytes(block)
                    self.parts[block] = part
                    self.manifest["chunks"][h] = len(block)
        self.index.write_bytes(encode(self.manifest))
        for mock in (patch.dict(os.environ,SHERLOQ_ASSETS=str(self.client)),
                     patch.object(a,"inventory",return_value=self.catalog),patch.object(a,"NOISE",noise),
                     patch.object(a,"CONFIG",(len(cfg),digest(cfg))),patch.object(a,"MINI_BYTES",len(self.graphs[a.MINI]))):
            mock.start()
            self.addCleanup(mock.stop)

    def runtime(self):
        extra, clients = {}, {}
        for operation, graph in self.graphs.items():
            prefix = operation[3:] + "/"
            clients[operation] = {}
            for name, body in {
                "tool-client.mjs": "'./worker.mjs'",
                "worker.mjs": "'./hybrid.mjs' './graph/" + digest(graph) + ".onnx'",
                "hybrid.mjs": "'./runtime.mjs' './noiseprint-worker.mjs'",
                "runtime.mjs": "'./ort/ort.webgpu.min.mjs' './ort/factory.asyncify.mjs' './ort/" + a.WASM + "'",
            }.items():
                (self.client / prefix / name).write_bytes(body.encode())
                clients[operation][name] = digest(body.encode())
            for name in a.ORT:
                body = b"'./ort-wasm-simd-threaded.asyncify.mjs'" if name == "factory.asyncify.mjs" else name.encode()
                target = prefix + "ort/" + name
                entry = dict(size=len(body), sha256=digest(body), chunks=[digest(body)])
                self.manifest["files"][target] = entry
                if name == a.WASM:
                    self.manifest["files"][a.SHARED] = dict(entry)
                    path = self.client / a.SHARED
                else:
                    path = self.package / "web/runtime-sources" / target
                path.parent.mkdir(parents=True,exist_ok=True)
                if not path.exists():
                    path.write_bytes(body)
                extra[name] = (len(body),digest(body))
        self.index.write_bytes(encode(self.manifest))
        for mock in (patch.object(a,"ORT",extra), patch.object(a,"CLIENT",clients)):
            mock.start()
            self.addCleanup(mock.stop)

    def stage(self, operation=a.MINI, *, include_ort=False):
        return a.layer(self.package, self.work, operation, include_ort=include_ort)

    def reject(self, operation=a.MINI, *, include_ort=False):
        with self.assertRaises((Invalid,OSError)), self.stage(operation,include_ort=include_ort):
            self.fail("unexpected admission")
        self.assertEqual(list(self.work.iterdir()), [])

    def test_one_graph_and_three_shared_links(self):
        for operation in (a.MINI,a.V3):
            with self.stage(operation) as (folder, proof):
                self.assertEqual(proof["schema"], "sherloq.standalone-layer/1")
                self.assertNotIn("runtime", proof)
                self.assertEqual({str(f.relative_to(folder)) for f in folder.rglob("*") if f.is_file()},
                                 set(proof["files"]))
                self.assertEqual(proof["sha256"],sha({k:v for k,v in proof.items() if k != "sha256"}))
                self.assertNotIn(str(self.root).encode(),encode(proof))
                self.assertEqual(proof["operation"],operation)
                self.assertEqual(proof["counters"]["files"],4)
                self.assertEqual(proof["counters"]["chunks"],5)
                self.assertEqual(proof["counters"]["writtenBytes"],len(self.graphs[operation]))
                self.assertEqual((folder / proof["graph"]).read_bytes(),self.graphs[operation])
                for name, entry in proof["files"].items():
                    self.assertTrue(name.startswith(operation[3:]+"/"))
                    self.assertEqual(digest((folder/name).read_bytes()),entry["sha256"])
                    if name != proof["graph"]:
                        self.assertEqual(entry["method"],"linked")
                        self.assertTrue((folder/name).samefile(self.package / a.chunk_name(entry["sha256"])))
            self.assertFalse(folder.exists())
            self.assertTrue(all(p.stat().st_nlink==1 for p in self.parts.values()))

    def test_cross_device_fallback_and_cleanup_after_caller_failure(self):
        with patch.object(a.os,"link",side_effect=OSError(errno.EXDEV,"separate")), self.assertRaisesRegex(RuntimeError,"caller"):
            with self.stage() as (folder, proof):
                self.assertEqual(proof["counters"]["linkedBytes"],0)
                self.assertEqual(proof["counters"]["writtenBytes"],proof["counters"]["bytes"])
                raise RuntimeError("caller")
        self.assertFalse(folder.exists())

    def test_rejects_mis_sized_or_corrupt_piece_and_changed_order(self):
        piece = self.parts[b"-end"]
        for wrong in (b"partial",b"same"):
            piece.write_bytes(wrong)
            self.reject()
        piece.write_bytes(b"-end")
        graph = next(k for k in self.manifest["files"] if k.startswith("trufor-mini2p/graph/"))
        self.manifest["files"][graph]["chunks"].reverse()
        self.index.write_bytes(encode(self.manifest))
        self.reject()
        with self.stage(a.V3) as (_,proof):
            self.assertEqual(proof["operation"],a.V3)

    def test_bad_client_unknown_tool_and_incompatible_auxiliary(self):
        self.reject("m2.trufor")
        (self.client/"trufor-mini2p/model.json").write_bytes(b"{}")
        self.reject()
        self.parts[b"first"].write_bytes(b"wrong")
        self.reject(a.V3)

    def test_no_link_in_chunk_source(self):
        part = self.parts[b"-end"]
        moved = self.root / "other"
        part.rename(moved)
        part.symlink_to(moved)
        self.reject()
        self.assertEqual(moved.read_bytes(),b"-end")

    def test_free_space_checked_before_first_write_and_on_link_refusal(self):
        free = a.RESERVE + len(self.graphs[a.MINI])
        with patch.object(a,"assemble") as stream:
            with patch.object(a.shutil,"disk_usage",return_value=SimpleNamespace(free=free-1)):
                self.reject()
            with patch.object(a.shutil,"disk_usage",return_value=SimpleNamespace(free=free)), \
                 patch.object(a.os,"link",side_effect=OSError(errno.EXDEV,"separate")):
                self.reject()
            stream.assert_not_called()

    def test_metadata_only_plan_and_modified_temporary_graph(self):
        with patch.object(a,"assemble",side_effect=AssertionError), patch.object(a.os,"link",side_effect=AssertionError):
            files, meta = a._plan(self.package,(self.client,),a.MINI,include_ort=False)
            self.assertEqual(files[-1].name,meta["graph"])
            self.assertEqual(list(self.work.iterdir()),[])
        with self.assertRaises(Invalid), self.stage() as (folder,proof):
            (folder/proof["graph"]).write_bytes(b"truncated")
        self.assertFalse(folder.exists())

    def test_selected_runtime_uses_three_modules_and_a_shared_regular_wasm(self):
        self.runtime()
        for op in (a.MINI, a.V3):
            with a.layer(self.package,self.work,op) as (directory,proof):
                self.assertEqual(proof["schema"],"sherloq.standalone-layer/2")
                self.assertEqual(proof["counters"]["files"],8)
                self.assertEqual(proof["counters"]["chunks"],5)
                self.assertEqual(proof["counters"]["writtenBytes"],len(self.graphs[op]))
                self.assertEqual(len(proof["runtime"]["chain"]),4)
                self.assertEqual(len(proof["runtime"]["sources"]),4)
                self.assertNotIn(str(self.root).encode(),encode(proof))
                for name, origin in proof["runtime"]["sources"].items():
                    self.assertTrue(name.startswith(op[3:]+"/ort/"))
                    self.assertEqual(proof["files"][name]["chunks"],[])
                    base=self.client if name.endswith(".wasm") else self.package
                    self.assertTrue((directory/name).samefile(base/origin["path"]))
            self.assertFalse(directory.exists())

    def test_wasm_corruption_and_import_drift_fail_before_graph_assembly(self):
        self.runtime()
        path=self.client/a.SHARED
        path.write_bytes(b"x"*path.stat().st_size)
        with patch.object(a,"assemble") as stream:
            self.reject(include_ort=True)
            stream.assert_not_called()
        path.write_bytes(a.WASM.encode())
        runtime=self.client/"trufor-mini2p/runtime.mjs"
        runtime.write_bytes(b"'./ort/unexpected.mjs'")
        self.reject(include_ort=True)
        a.CLIENT[a.MINI]["runtime.mjs"]=digest(runtime.read_bytes())
        self.reject(include_ort=True)
        with self.stage() as (_,proof):
            self.assertEqual(proof["counters"]["files"],4)

    def test_package_links_and_inconsistent_wasm_alias_are_refused(self):
        self.runtime()
        path=self.package/"web/runtime-sources/trufor-mini2p/ort/ort.webgpu.min.mjs"
        other=self.root/"untrusted"
        path.rename(other)
        path.symlink_to(other)
        self.reject(include_ort=True)
        self.manifest["files"][a.SHARED]["sha256"]="a"*64
        self.index.write_bytes(encode(self.manifest))
        self.reject(a.V3,include_ort=True)
        self.reject(a.V3,include_ort=1)


if __name__ == "__main__":
    unittest.main()
