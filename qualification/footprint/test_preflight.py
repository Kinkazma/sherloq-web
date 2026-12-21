"""Small, network-free fixtures for the reporting side of the bench."""
import unittest
from unittest.mock import patch

from lab.codec import Invalid, encode
from . import preflight as pre


class Preparation(unittest.TestCase):
    def setUp(self):
        self.raw = dict(build="build", server="digest", sha256="d",
                        observations={"a.bin": {"state": "missing"}},
                        special={"w.py": {"state": "verified-special"}},
                        tools={"a": [], "b": [], "viewer": []})
        self.graph = dict(build="build", sha256="i", sources={"browser/server.mjs": "digest"},
                          modules={}, routes={})
        self.needs = {"a": {"core.js", "a.bin", "a.js", "w.py"}, "b": {"core.js"}, "viewer": set()}
        self.names = set.union(*self.needs.values())
        self.path = "from-worker.wasm"
        for owner, refs in {"a.js": ["nested.js"], "nested.js": ["a.js", self.path],
                            "core.js": ["shared.wasm"]}.items():
            self.graph["modules"][owner] = dict(references=[
                dict(kind="url", target=name, line=4, column=6) for name in refs] + [{"reason": "computed"}])
            self.graph["routes"][owner] = dict(state="served")
        self.graph["routes"].update({name: dict(state="missing", reason="missing", incoming=1)
                                     for name in (self.path, "shared.wasm", "unrelated.dat")})

    def report(self, events=None, client=None):
        return pre.compose(self.raw, self.graph, self.names, self.needs, {"files": 1}, events or {}, client)

    def test_explicit_and_imported_resources_have_distinct_scopes(self):
        doc = self.report()
        items = {row["name"]: row for row in doc["resources"]}
        panel = pre.select(doc, "a")
        self.assertEqual({row["name"] for row in panel["resources"]}, {"w.py", self.path, "a.bin"})
        self.assertEqual(panel["links"]["declared"], [items["a.bin"]["id"]])
        self.assertEqual(panel["links"]["imports"], [items[self.path]["id"]])
        self.assertEqual(panel["links"]["special"], [items["w.py"]["id"]])
        self.assertEqual(doc["commonImports"], [items["shared.wasm"]["id"]])
        self.assertEqual((doc["totals"]["unresolved"], doc["totals"]["unlinked"]), (4, 1))
        self.assertEqual(items[self.path]["caller"]["source"], "nested.js")
        self.assertFalse(pre.select(doc, "viewer")["resources"])
        with self.assertRaises(Invalid):
            pre.select(doc, "bad-tool")

    def test_runtime_contract_includes_an_unreferenced_file(self):
        doc = self.report(client=({"b": {"ort.mjs"}}, {"ort.mjs": "wrong-digest"}))
        row, = pre.select(doc, "b")["resources"]
        self.assertEqual((row["name"], row["state"]), ("ort.mjs", "wrong-digest"))
        self.assertEqual(doc["tools"]["b"]["client"], [row["id"]])

    def test_no_reread_of_the_past_as_current_or_inference_of_a_path(self):
        events = {pre._digest("w.py"): [dict(tool="b", code=404, count=3)],
                  "7" * 64: [dict(tool=None, code=503, count=1)]}
        doc = self.report(events)
        self.assertEqual(doc["totals"]["responsesByStatus"], {"404": 3, "503": 1})
        self.assertEqual(doc["totals"]["matchedNames"], 1)
        matched, unknown = pre.select(doc)["resources"]
        self.assertEqual(matched["state"], "verified-special")
        self.assertEqual(matched["observations"], events[pre._digest("w.py")])
        self.assertIsNone(unknown["name"])
        self.assertEqual(unknown["state"], "unmatched-path-hash")
        self.assertEqual(pre.select(doc, "b")["resources"], [matched])
        self.assertEqual(pre.select(doc, "a")["toolResponses"], 0)
        self.assertEqual(pre.select(doc, "b")["toolResponses"], 3)
        self.assertEqual(pre.select(doc, "b")["totals"]["responses"], 4)

    def test_inconsistent_sources_refused(self):
        self.graph["sources"]["browser/server.mjs"] = "different"
        with self.assertRaises(Invalid):
            self.report()

    def test_batch_only_variants_keep_one_reference_for_shared_imports(self):
        self.raw["groups"] = {"x": dict(recipes=["solo"], paths=["weights.bin"]),
                              "y": dict(recipes=["pair"], paths=["weights.bin", "a.bin"]),
                              "z": dict(recipes=["remote"], paths=[])}
        self.raw["observations"].update({
            "weights.bin": dict(state="missing", localOnly=True, features=["model.a"], expectedBytes=123),
            "a.bin": dict(state="wrong-size", localOnly=True, features=["a"], expectedBytes=5)})
        recipes = {k: dict(panels=[], external=k == "remote", declaredFiles=len(v["paths"]))
                   for v in self.raw["groups"].values() for k in v["recipes"]}
        doc = pre.compose(self.raw, self.graph, self.names | {"weights.bin"}, self.needs,
                          {}, {}, recipes=recipes)
        solo = pre.select(doc, recipe="solo")
        pair = pre.select(doc, recipe="pair")
        weight, = solo["resources"]
        self.assertEqual((weight["localOnly"], weight["expectedBytes"], weight["features"]),
                         (True, 123, ["model.a"]))
        self.assertIn(weight, pair["resources"])
        self.assertEqual(pair["links"]["missingLocal"], [weight["id"]])
        self.assertEqual(len(pair["links"]["declared"]), 2)
        self.assertEqual({k: doc["totals"][k] for k in
                          ("missingLocal", "recipesMissingLocal", "nonExternal", "withoutPanel", "recipes")},
                         dict(missingLocal=1, recipesMissingLocal=2, nonExternal=2, withoutPanel=3, recipes=3))
        self.assertTrue(pre.select(doc, recipe="remote")["links"]["external"])
        self.assertNotIn("recipes", pre.select(doc))
        self.assertNotIn(weight, pre.select(doc, "a")["resources"])
        with self.assertRaises(Invalid):
            pre.select(doc, recipe="../weights.bin")
        with self.assertRaises(Invalid):
            pre.select(doc, "a", recipe="pair")

    def test_recipe_assignment_follows_catalogue_even_for_a_shared_group(self):
        from types import SimpleNamespace
        assets = SimpleNamespace(catalog=dict(
            batch=[dict(id=k, effectiveOperation="op", params={}, external=False) for k in ("v", "w")],
            tools=[dict(id=k, batch=["v"]) for k in ("a", "b")]))
        with patch.object(pre, "declared", return_value=({"only.bin"}, {"other.py": {}}, {})):
            tools, recipes = pre.requirements(assets)
        self.assertEqual(tools, {k: {"only.bin", "other.py"} for k in ("a", "b")})
        group = dict(paths=[], recipes=["v", "w"])
        self.raw["groups"] = {"set-1": group}
        links = pre.recipe_links(self.raw, recipes, set(), {})
        self.assertEqual(links["v"]["panels"], ["a", "b"])
        self.assertEqual(links["w"]["panels"], [])
        self.assertEqual(links["w"]["declaredFiles"], 2)
        for bad in (["v"], ["v", "v", "w"], ["v", "unknown"]):
            group["recipes"] = bad
            with self.assertRaises(Invalid):
                pre.recipe_links(self.raw, recipes, set(), {})

    def test_one_attempt_retains_repeats_but_not_its_copy(self):
        event = dict(kind="start", attempt="a" * 32, job="f" * 64)
        req = dict(id=event["job"], params=dict(scenario="panel-a"), case="interaction.panel-a")
        doc = dict(sha256="b" * 64, campaign="c" * 32, stages={"menus": dict(events=[event], requests=[req])})
        item = dict(kind="response", task=req["id"], attempt=event["attempt"], assetPathSha256="8" * 64, code=404)
        with patch.object(pre.inbox, "discover", return_value=["a", "b"]), \
             patch.object(pre.packet, "read", return_value=doc), \
             patch.object(pre.lookup, "references", return_value=[item, item, dict(item, code=200), dict(item, kind="frame")]):
            stats, messages = pre.receipts(["fake"], self.needs)
        self.assertEqual(stats["files"], 2)
        row, = messages["8" * 64]
        self.assertEqual((row["file"], row["count"], row["tool"]), (1, 2, "a"))
        self.assertNotIn(b"fake", encode(messages))
        self.assertEqual(self.report(messages)["totals"]["responses"], 2)

    def test_an_http_signal_requires_a_start_in_the_right_task(self):
        doc = dict(stages={"menus": dict(events=[], requests=[])})
        item = dict(kind="response", task="f" * 64, attempt="a" * 32, assetPathSha256="8" * 64, code=500)
        with patch.object(pre.lookup, "references", return_value=[item]), self.assertRaises(Invalid):
            list(pre.signals(doc, 1, self.needs))

    def test_selection_rejects_an_invalid_name_from_the_build(self):
        self.names.add("../unknown")
        with self.assertRaises(Invalid):
            self.report({"0" * 64: [dict(tool=None, code=404, count=1)]})
