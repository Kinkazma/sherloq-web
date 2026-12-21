"""Static client dependencies, including workers absent from the declarations.

Use the resolver from footprint.delivery. A served file is not proof of an
HTTP request, a valid module, a live code path or a successful computation.
Positions are one-based (UTF-16 columns). Direct new URL expressions are
syntactic candidates, including when URL is shadowed or no fetch follows.
"""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import os
from pathlib import Path
import subprocess
import sys

from lab.codec import ROOT, decode, encode, file_sha, need, sha
from resources.assets import Assets, locate, relative_name, roots
from . import delivery

READER = Path(__file__).with_suffix(".mjs")
MAX_BYTES = 32 * 1024**2


def _public(name):
    try:
        relative_name(name)
        name.encode("utf-8")
        return True
    except ValueError:
        return False


def _script(name):
    return name.lower().endswith((".js", ".mjs"))


def _discover(paths):
    """Scan only public names. Never descend through directory links."""
    names = set()
    skipped = Counter()
    for root in paths:
        todo = [root]
        while todo:
            folder = todo.pop()
            with os.scandir(folder) as entries:
                for item in entries:
                    name = Path(item.path).relative_to(root).as_posix()
                    if not _public(name) and name != "unified-engine/.build":
                        skipped["excludedNames"] += 1
                    elif item.is_dir(follow_symlinks=False):
                        todo.append(Path(item.path))
                    elif _script(name):
                        names.add(name)
                    elif item.is_symlink():
                        skipped["untraversedLinks"] += 1
    return names, dict(skipped)


def _reader(paths, requests):
    task = dict(roots=list(map(str, paths)), requests=requests)
    result = subprocess.run(["node", str(READER)], cwd=ROOT, input=encode(task), capture_output=True)
    need(result.returncode == 0, "Static reader unavailable. Node with bundled Acorn required")
    response = decode(result.stdout)
    need(set(response["modules"]) == {r["name"] for r in requests}, "Missing parse result")
    return response["parser"], response["modules"]


def _canonical(paths, path):
    for i, root in enumerate(paths):
        if path.is_relative_to(root):
            name = path.relative_to(root).as_posix()
            if _public(name) and _script(name):
                return dict(root=i, relative=name)
    return None


def _route(paths, name, projection, sources):
    file, layer = locate(paths, name)
    info = dict(**projection, layer=layer, pathSha256=hashlib.sha256(name.encode()).hexdigest(),
                declared=[key for key, names in sources.items() if name in names])
    if not isinstance(file, Path):
        return dict(info, state="missing" if file == "missing" else "refused", reason=file), None
    if projection["bytes"] is None or not projection["type"]:
        reason = "path" if projection["bytes"] is None else "mime"
        return dict(info, state="refused", reason=reason), None
    return dict(info, state="served"), file


def overview(assets):
    """Read each effective public JS source once, tracking incoming edges by URL.

    Only named .js/.mjs files are read. Other dependency targets receive the
    resolver's metadata only, even when a script references them directly.
    """
    paths = assets.paths
    features = assets.metadata("feature-catalog.json")["features"]
    sources = {"entry": set(assets.keys), "manifest": set(assets.files),
               "feature": {n for feature in features for n in feature["resources"]}}
    discovered, skipped = _discover(paths)
    declared = {n for names in sources.values() for n in names if _script(n)}
    need(all(map(_public, declared)), "Non-public script in declarations")
    batch = discovered | declared
    routes, modules, parser = {}, {}, None
    incoming, kinds, unresolved = Counter(), Counter(), Counter()
    while batch or parser is None:
        requests = []
        for name, projection in delivery.inspect(paths, batch).items():
            info, file = _route(paths, name, projection, sources)
            routes[name] = info
            if not file or not _script(name):
                continue
            target = _canonical(paths, file)
            if target and info["bytes"] <= MAX_BYTES:
                requests.append(dict(name=name, size=info["bytes"], **target))
            else:
                state = "size-limit" if target else "excluded-target"
                modules[name] = dict(state=state, references=[])
        version, parsed = _reader(paths, requests)
        need(parser is None or parser == version, "Different parsers in one inventory")
        parser = version
        modules.update(parsed)
        for owner, item in parsed.items():
            for ref in item["references"]:
                kinds[ref["kind"]] += 1
                if "target" in ref and not _public(ref["target"]):
                    del ref["target"]
                    ref["reason"] = "excluded"
                if "target" in ref:
                    incoming[ref["target"]] += 1
                else:
                    unresolved[ref["reason"]] += 1
        # A declared worker or a target through a safe in-tree alias may
        # introduce more scripts even when a directory scan did not see it.
        batch = set(incoming) - set(routes)
    for name, info in routes.items():
        info["incoming"] = incoming[name]
    summary = dict(scannedNames=len(discovered), declaredScripts=len(declared), skipped=skipped,
                   scripts=dict(Counter(m["state"] for m in modules.values())),
                   routes=dict(Counter(r["state"] for r in routes.values())),
                   kinds=dict(kinds), unresolved=dict(unresolved), referenced=len(incoming),
                   outsideManifest=len(set(incoming) - sources["manifest"]),
                   missing=sorted(n for n, r in routes.items() if r["state"] == "missing"),
                   refused=sorted(n for n, r in routes.items() if r["state"] == "refused"))
    body = dict(schema="sherloq.client-imports/1", build=assets.build["sha256"],
                sources={str(p.relative_to(ROOT)): file_sha(p) for p in
                         (Path(__file__), READER, ROOT/"footprint/delivery.py", ROOT/"browser/server.mjs")},
                parser=parser, maxScriptBytes=MAX_BYTES, summary=summary, routes=routes, modules=modules)
    return dict(body, sha256=sha(body))


def describe(doc, name):
    """Direct incoming edges only. Do not infer the tool which actually ran."""
    name = relative_name(name)
    need(name in doc["routes"], "Unknown import path")
    callers = [dict(source=owner, sha256=m["sha256"], **ref)
               for owner, m in sorted(doc["modules"].items()) for ref in m["references"]
               if ref.get("target") == name]
    return dict(inventory=doc["sha256"], name=name, route=doc["routes"][name], callers=callers)


def main(argv=None):
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    filters = cli.add_mutually_exclusive_group()
    filters.add_argument("--full", action="store_true", help="Include the graph of public names")
    filters.add_argument("--path", help="Show the resolver decision and direct callers")
    args = cli.parse_args(argv)
    doc = overview(Assets(roots()))
    if args.path is not None:
        doc = describe(doc, args.path)
    elif not args.full:
        doc = {k: doc[k] for k in ("schema", "build", "parser", "summary", "sha256")}
    print(encode(doc).decode())


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, TypeError, KeyError) as err:
        print("Static import inventory unavailable · " + type(err).__name__, file=sys.stderr)
        sys.exit(1)
