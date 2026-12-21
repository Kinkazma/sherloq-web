"""Private preparation of a local build. Compare declarations, static imports and optional HTTP traces.

No browser, server, remote request, installation or inference. Only the trusted build supplies names.
An import candidate or a past request is never an instruction to fetch or run anything.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path
import sys

from capture import inbox, lookup, packet
from lab.codec import HEX, encode, need, sha
from resources.admission import declared
from resources.assets import Assets, relative_name, roots
from . import delivery, imports
from .clients import inspect as clients


def _digest(name):
    return sha256(relative_name(name).encode()).hexdigest()


def _tool(req, tools):
    params = req.get("params", {})
    name = params.get("tool")
    if isinstance(name, str) and name in tools:
        return name
    # Label only known requests. Never turn arbitrary packet strings into paths.
    for prefix in ("panel-", "menu-"):
        scenario = params.get("scenario", "")
        if isinstance(scenario, str) and scenario.startswith(prefix) and req["case"] == "interaction." + scenario:
            key = scenario[len(prefix):]
            return key if key in tools else None
    return None


def signals(doc, number, tools):
    """Count recorded HTTP error responses, not their duplicated progress markers or aborts."""
    groups = Counter((r["task"], r["attempt"], r["assetPathSha256"], r["code"])
                     for r in lookup.references(doc) if r["kind"] == "response" and 400 <= r["code"] <= 599)
    if not groups:
        return
    attempts = {}
    tasks = {}
    for step, stage in doc["stages"].items():
        for req in stage["requests"]:
            tasks[step, req["id"]] = req
        for event in stage["events"]:
            if event["kind"] == "start":
                key = event["job"], event["attempt"]
                need(key not in attempts, "Repeated start for a network trace")
                attempts[key] = step
    for (task, attempt, digest, code), count in groups.items():
        step = attempts.get((task, attempt))
        need(step is not None, "Network response not tied to a recorded attempt")
        ref = inbox.reference(doc, step, task)
        row = dict(file=number, ref=ref, attempt=attempt, count=count, code=code,
                   tool=_tool(tasks[step, task], tools))
        yield (doc["campaign"], step, task, attempt, digest, code), row


def receipts(sources, tools):
    seen = {}
    packets = []
    for number, path in enumerate(inbox.discover(sources), 1):
        doc = packet.read(path)
        packets.append(doc["sha256"])
        for identity, row in signals(doc, number, tools):
            old = seen.setdefault(identity, row)
            need((old["count"], old["tool"]) == (row["count"], row["tool"]), "Contradictory HTTP trace")
    events = defaultdict(list)
    for identity, row in seen.items():
        events[identity[-2]].append(row)
    return dict(files=len(packets), order=sha(packets)), events


def requirements(assets):
    """Use the same feature and operation matching rules as the existing packager."""
    base = {}
    recipes = {}
    for recipe in assets.catalog["batch"]:
        key = recipe["id"]
        need(key not in base, "Repeated batch recipe")
        request = dict(config=key, operation=recipe["effectiveOperation"],
                       params=recipe.get("effectiveParams", recipe["params"]))
        listed, standalone, _ = declared(assets, [request])
        base[key] = listed | set(standalone)
        recipes[key] = dict(external=recipe.get("external"), panels=[], declaredFiles=len(base[key]))
    panels = {}
    for tool in assets.catalog["tools"]:
        keys = set(tool["batch"]) & base.keys()
        panels[tool["id"]] = set().union(*(base[k] for k in keys))
        for key in keys:
            recipes[key]["panels"].append(tool["id"])
    return panels, recipes


def recipe_links(raw, recipes, missing, links):
    """Keep declarations for menu variants and batch-only operations without guessing UI ownership."""
    result = {}
    for group in raw.get("groups", {}).values():
        gaps = sorted(set(group["paths"]) & missing)
        local = [n for n in gaps if raw["observations"][n]["localOnly"]
                 and raw["observations"][n]["state"] == "missing"]
        for key in group["recipes"]:
            need(key in recipes and key not in result, "Invalid recipe group")
            result[key] = dict(recipes[key], declared=[links[n] for n in gaps],
                               missingLocal=[links[n] for n in local])
    need(result.keys() == recipes.keys(), "Incomplete recipe index")
    return result


def reachable(roots, edges):
    """Transitive syntactic candidates. Cycles do not change the result."""
    found = set(roots)
    todo = list(found & edges.keys())
    while todo:
        for path in edges[todo.pop()]:
            if path not in found:
                found.add(path)
                if path in edges:
                    todo.append(path)
    return found - roots


def compose(raw, graph, declared_names, needs, survey, events, client=None, *, recipes=None):
    need(raw["build"] == graph["build"] and raw["server"] == graph["sources"]["browser/server.mjs"],
         "Different inventory sources")
    need(set(needs) == set(raw["tools"]), "Tool list changed")
    # Keep one index entry per unresolved or exceptional path, regardless of how
    # many features, browser scripts, profiles or old traces mention the path.
    routes = graph["routes"]
    extra, current = client or ({}, {})
    all_names = set(declared_names) | set(routes) | set(current)
    hits = {_digest(n): n for n in all_names} if events else {}
    names = {name for name, row in raw["observations"].items() if row["state"] != "typed"}
    names.update(raw["special"])
    names.update(current)
    names.update(n for n, info in routes.items() if info["state"] != "served")
    names.update(hits[d] for d in events if d in hits)
    first = {}
    edges = {}
    for source, item in sorted(graph["modules"].items()):
        paths = set()
        for ref in item["references"]:
            name = ref.get("target")
            if name is None:
                continue
            paths.add(name)
            if name in names:
                first.setdefault(name, dict(source=source, line=ref["line"], column=ref["column"], kind=ref["kind"]))
        if paths:
            edges[source] = paths

    table = []
    links = {}
    observed = defaultdict(list)
    missing = set()
    special = set()
    def entry(name, digest):
        n = len(table) + 1
        detail = raw["observations"].get(name, raw["special"].get(name))
        route = routes.get(name)
        if name is None:
            state = "unmatched-path-hash"
        elif name in current:
            state = current[name]
        elif detail:
            state = detail["state"]
        elif route:
            state = route.get("reason") or route["state"]
        else:
            state = "declared-only"
        item = dict(id=n, name=name, state=state)
        if detail and "localOnly" in detail:
            item.update(localOnly=detail["localOnly"], expectedBytes=detail["expectedBytes"],
                        features=detail["features"])
        if name is not None:
            links[name] = n
            if name in raw["special"]:
                special.add(name)
            if state not in ("typed", "served", "verified-special", "verified-client", "verified-segment", "declared-only"):
                missing.add(name)
            if name in first:
                item.update(caller=first[name], references=route["incoming"])
        if digest in events:
            item.update(assetPathSha256=digest, observations=events[digest])
            for signal in events[digest]:
                if signal["tool"] in needs:
                    observed[signal["tool"]].append(n)
        table.append(item)

    for name in sorted(names):
        entry(name, _digest(name))
    for digest in sorted(set(events) - hits.keys()):
        need(HEX.fullmatch(digest), "Invalid public asset digest")
        entry(None, digest)

    def ids(values):
        return sorted(links[n] for n in values)
    batch = recipe_links(raw, recipes or {}, missing, links)
    tools = {}
    linked = set()
    for key, direct in sorted(needs.items()):
        local = extra.get(key, set())
        transitive = reachable(direct | local, edges)
        declared_gaps = direct & missing
        possible = transitive & missing
        linked.update(declared_gaps | possible | (local & missing))
        tools[key] = dict(declaredFiles=len(direct), declared=ids(declared_gaps), client=ids(local), imports=ids(possible),
                          special=ids(direct & special), observed=sorted(set(observed[key])))
    active = [v for v in tools.values() if v["declaredFiles"]]
    common = set.intersection(*(set(v["imports"]) for v in active)) if len(active) > 1 else set()
    for row in active:
        row["imports"] = sorted(set(row["imports"]) - common)
    counts = Counter()
    for group in events.values():
        for row in group:
            counts[str(row["code"])] += row["count"]
    local = {i for row in batch.values() for i in row["missingLocal"]}
    totals = dict(tools=len(tools), paths=len(all_names), unresolved=len(missing), unlinked=len(missing - linked),
                  recipes=len(batch), withoutPanel=sum(not r["panels"] for r in batch.values()),
                  nonExternal=sum(r["external"] is False for r in batch.values()),
                  missingLocal=len(local), recipesMissingLocal=sum(bool(r["missingLocal"]) for r in batch.values()),
                  toolsWithFiles=len(active), commonImports=len(common), clientFiles=len(current),
                  special=len(special), httpPaths=len(events), matchedNames=len(events.keys() & hits.keys()),
                  responses=sum(counts.values()), responsesByStatus=dict(sorted(counts.items())))
    return packet.seal(dict(schema="sherloq.resource-preflight/1", productCalls=0, build=raw["build"],
        delivery=raw["sha256"], imports=graph["sha256"], received=survey, totals=totals,
        commonImports=sorted(common), tools=tools, recipes=batch, resources=table))


def overview(assets, sources=(), *, raw=None, graph=None):
    if raw is None:
        raw = delivery.overview(assets)
    if graph is None:
        graph = imports.overview(assets)
    names = set(assets.files) | set(assets.keys) | set(raw["observations"]) | set(raw["missingFromManifest"])
    need(len(names) == raw["all"]["size"] and raw["build"] == assets.build["sha256"], "Resource inventory differs")
    survey, events = receipts(sources, raw["tools"])
    panels, recipes = requirements(assets)
    return compose(raw, graph, names, panels, survey, events, clients(assets), recipes=recipes)


def select(doc, tool=None, recipe=None):
    need(tool is None or recipe is None, "Select a panel or a recipe")
    report = {key: value for key, value in doc.items()
              if key not in ("tools", "recipes", "resources", "sha256", "commonImports")}
    report["inventory"] = doc["sha256"]
    report["scope"] = dict(totals="whole-inventory", state="inspected-installation",
                           observations="received-attempts", link="public-path-sha256")
    if recipe is not None:
        need(recipe in doc.get("recipes", {}), "Unknown recipe")
        item = doc["recipes"][recipe]
        report.update(recipe=recipe, links=item)
        chosen = set(item["declared"])
        report["resources"] = [row for row in doc["resources"] if row["id"] in chosen]
    elif tool is not None:
        need(tool in doc["tools"], "Unknown tool")
        item = doc["tools"][tool]
        report.update(tool=tool, links=item)
        chosen = set().union(*(item[k] for k in ("declared", "imports", "special", "observed", "client")))
        report["resources"] = [row for row in doc["resources"] if row["id"] in chosen]
        report["toolResponses"] = sum(signal["count"] for row in report["resources"]
                                      for signal in row.get("observations", []) if signal["tool"] == tool)
    else:
        report["resources"] = [row for row in doc["resources"] if row.get("observations")]
    return report


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    options = cli.add_mutually_exclusive_group()
    options.add_argument("--full", action="store_true", help="Include the numbered reference table and all tools")
    options.add_argument("--tool", help="Limit the reference table to this panel")
    options.add_argument("--recipe", help="Report declared resource gaps for one batch recipe")
    cli.add_argument("--reports", type=Path, nargs="+", help="Optional trusted local selection of received text packets")
    selection = cli.add_mutually_exclusive_group()
    selection.add_argument("--current", action="store_true", help="Use the selected registered catalogue")
    selection.add_argument("--edition", help="Use this registered dependency digest")
    cli.add_argument("--installed", action="store_true", help="Select the local development mount")
    args = cli.parse_args(argv)
    if args.current or args.edition is not None:
        from capture import edition
        pin = edition.dinolizer.panels.registry()["selected"] if args.current else args.edition
        with edition.registered(pin):
            if args.installed:
                edition.installed(pin)
            doc = overview(Assets(roots()), args.reports or ())
    elif args.installed:
        cli.error("--installed requires --current or --edition")
    else:
        doc = overview(Assets(roots()), args.reports or ())
    print(encode(doc if args.full else select(doc, args.tool, args.recipe)).decode())


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, TypeError, AttributeError, OSError, RuntimeError, ImportError):
        print("Cannot cross-reference the local asset inventories and selected traces", file=sys.stderr)
        sys.exit(1)
