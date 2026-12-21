"""Generate reproducible test requests from the Web catalogue, without a browser.

These rows are neither execution receipts nor scientific reference results.
The core preserves existing case IDs. The extension adds distinct paths without
multiplying every knob by every other knob. Python 3.10+ and the standard library
are enough to plan. Verification and resource estimates also use Node locally.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from collections import Counter
from copy import deepcopy
from itertools import product
from pathlib import Path

HERE = Path(__file__).resolve().parent
CATALOG = HERE / "catalog.json"
SHAPES = {1: (1000, 1000), 10: (4000, 2500), 30: (6000, 5000)}
SIZES = tuple(SHAPES)
ARCHIVE_TOOLS = ["colors.pca","inspection.histogram","ela.classic","detail.gradient","ela.bitrate"]
SCALES = (20, 100)  # slider positions, not gain factors (linear vs square-root)
PAIR = ((80, 80, 280, 280), (470, 470, 670, 670))
PROXIES = {
    "ela.classic": [20, 40, 60, 80, 100],
    "detail.gradient": [0, 10, 20, 30, 40],
    "inspection.sherloq7c": [100, 75, 50, 25, 0],
    "inspection.magnifier": [20, 25, 30, 35, 40],
}
EXTRA_GESTURES = {
    "inspection.adjust": [0, 15, 30, 45, 60],
    "detail.echo": [2, 4, 6, 8, 10],
}
PROVIDED = frozenset({"photo", "generated", "prnu-test", "signed-c2pa"})
SYNTHETIC = frozenset((
    "color-chart noise-chart bit-ramp edges frequency-chart lighting-chart "
    "isolated-pixels stereogram cfa-chart contrast-edit resampled aligned-edit median-series "
    "copy-move repeated-pattern splice text-edit jpeg-edit jpeg-single jpeg-double jpeg-offset exif-jpeg"
).split())
FIXTURES = {
    "file.digest": "jpeg-edit", "file.hex": "exif-jpeg", "file.similarity": "none",
    "metadata.c2pa": "signed-c2pa", "inspection.magnifier": "color-chart",
    "inspection.adjust": "color-chart", "inspection.histogram": "color-chart",
    "inspection.sherloq7c": "jpeg-edit", "comparison.image": "aligned-edit",
    "detail.gradient": "color-chart", "detail.echo": "edges",
    "detail.wavelets": "noise-chart", "detail.frequency": "frequency-chart",
    "ela.bitrate": "bit-ramp", "noise.planes": "bit-ramp", "noise.prnu": "prnu-test",
    "noise.blocking": "jpeg-edit", "jpeg.quality": "jpeg-single",
    "jpeg.multiple": "jpeg-double", "jpeg.zero": "jpeg-offset",
    "tampering.contrast": "contrast-edit", "tampering.resampling": "resampled",
    "m2.cfa": "cfa-chart", "ai.text.doctamper": "text-edit", "various.ocr": "text-edit",
    "various.median": "median-series", "various.illuminant": "lighting-chart",
    "pixels.defects": "isolated-pixels", "various.stereogram": "stereogram",
    "composite": "jpeg-edit", "analysis.complete": "copy-move",
    "analysis.clones": "copy-move", "m2.forgeryscope": "copy-move",
}
PREFIXES = {
    "metadata.": "exif-jpeg", "colors.": "color-chart", "noise.": "noise-chart",
    "jpeg.": "jpeg-edit", "ela.": "jpeg-edit", "ai.generation.": "photo",
    "ai.localization.": "splice", "ai.sources.": "splice", "m2.": "splice",
    "ai.clones.": "copy-move", "tampering.copyMove.": "copy-move",
}

# A short statement of the intended control, not a claim that it is automated.
TARGETS = {
    "none": "Aucun envoi vers un service externe.",
    "exif-jpeg": "Octets, orientation, miniature et coordonnées fictives.",
    "jpeg-edit": "Identité des octets et position du déplacement avant encodage.",
    "signed-c2pa": "Signature vérifiable avec les éléments de confiance du corpus.",
    "color-chart": "Plages uniformes, bords et rampes connues par canal.",
    "noise-chart": "Amplitudes de bruit différentes sur les deux moitiés.",
    "bit-ramp": "Motifs périodiques et plans de bits connus.",
    "edges": "Position exacte des deux fronts et de leurs échos.",
    "frequency-chart": "Périodes de 4, 8, 16 et 32 pixels.",
    "lighting-chart": "Décalage opposé des canaux rouge et bleu.",
    "isolated-pixels": "Trois pixels isolés, dont deux aux coins.",
    "stereogram": "Période de 80 pixels et disparité de 8 dans la zone centrale.",
    "cfa-chart": "Mosaïque synthétique RGGB, vérifier les bords de tuiles.",
    "contrast-edit": "Zone de contraste local modifiée.",
    "resampled": "Zone interpolée avec facteur 1,25.",
    "aligned-edit": "Paire alignée, altération locale et zone inchangée.",
    "median-series": "Trois versions avec noyaux 1, 3 et 5, même région.",
    "copy-move": "Source et cible connues, relation spatiale et signal hors zone.",
    "repeated-pattern": "Répétition naturelle simulée, mesurer les faux signalements.",
    "splice": "Insertion synthétique locale et stabilité du score.",
    "text-edit": "Montant remplacé, localisation et contenu du texte.",
    "jpeg-single": "Un encodage, contrôler les tables et l'absence de double encodage.",
    "jpeg-double": "Deux encodages successifs sur grille alignée.",
    "jpeg-offset": "Décalage de grille de 3 et 5 pixels avant la seconde compression.",
    "photo": "Photographie authentique fournie et documentée.",
    "generated": "Génération documentée avec provenance indépendante du détecteur.",
    "prnu-test": "Source et base de capteurs documentées séparément.",
}


def inventory() -> dict:
    """Read an independent copy. Regeneration is always a separate operation."""
    data = json.loads(CATALOG.read_bytes())
    if data["schema"] != "sherloq.qualification.catalog/1":
        raise ValueError("Incompatible catalogue schema")
    entries = data["batch"]
    if not entries or len(entries) != data["counts"]["batch"]:
        raise ValueError("Incomplete catalogue")
    if len({r["id"] for r in entries}) != len(entries):
        raise ValueError("Duplicate configuration")
    if not re.fullmatch(r"[a-f0-9]{64}", data["identity"]["sha256"]):
        raise ValueError("Invalid source identity")
    if {r["id"] for r in entries if r["external"]} != {"file.similarity"}:
        raise ValueError("External-only configuration set changed")
    return data


def _fixture(op: str) -> str:
    if op in FIXTURES:
        return FIXTURES[op]
    for prefix, code in PREFIXES.items():
        if op.startswith(prefix):
            return code
    raise ValueError("Missing fixture for " + op)


def _provider(code: str) -> str:
    if code in SYNTHETIC:
        return "synthetic"
    if code in PROVIDED:
        return "provided"
    if code == "none":
        return "none"
    raise ValueError("Unknown input provider for " + code)


def _equalization(variants, name):
    methods = variants["equalization"]
    values = [method["value"] for method in methods]
    if name == "sherloq7c":
        values[next(i for i, method in enumerate(methods) if method["id"] == name)] = 50
        return dict(method=name, values=values, sherloq7c=variants["sherloq7cDefaults"])
    return dict(method=name, values=values)


def _core(op, p, variants):
    fixture = _fixture(op)
    if op == "ela.classic":
        for scale, linear, hist in product(SCALES, (False, True), (False, True)):
            q = dict(p, scale=scale, linear=linear)
            if hist:
                q["equalization"] = _equalization(variants, "histogram")
            yield f"g{scale}-l{int(linear)}-h{int(hist)}", fixture, q
    elif op == "ai.clones.d2prl":
        for side in variants["d2Sides"]:
            yield f"side{side}", fixture, dict(p, inputSide=side)
    elif op == "colors.pca":
        for mode, component in product(("distance", "project", "crossprod"), range(3)):
            yield f"{mode}-{component}", fixture, dict(p, mode=mode, component=component)
    else:
        yield "default", fixture, p
        if op == "inspection.adjust":
            yield "brightness", fixture, dict(p, brightness=20)
        elif op == "inspection.sherloq7c":
            yield "half", fixture, dict(p, revelation=50)
        elif op == "jpeg.multiple":
            yield "single", "jpeg-single", p
        elif op == "metadata.c2pa":
            yield "unsigned", "exif-jpeg", p
        elif op.startswith("ai.generation."):
            yield "generated", "generated", p
        elif fixture == "splice":
            yield "intact", "photo", p
        elif fixture == "copy-move":
            yield "repeated", "repeated-pattern", p
            yield "intact", "photo", p


# Probe scientifically distinct choices. Avoid an unchecked Cartesian product.
# These are explicit additional requests, never evidence for omitted settings.
ALTERNATIVES = {
    "file.digest": {"bytes": {"imageHashes": False}},
    "file.hex": {"interior": {"offset": 17, "length": 37}},
    "inspection.magnifier": {"equalize": {"mode": "equalize"}},
    "inspection.histogram": {f"ch{i}": {"channel": i} for i in range(3)},
    "inspection.sherloq7c": {"precision": {"computationMode": "precision"}},
    "comparison.image": {v: {"view": v} for v in ("difference", "ssim", "butter")},
    "detail.echo": {"gray": {"grayscale": True, "radius": 4}},
    "detail.wavelets": {
        "db4-hard": {"wavelet": "db4", "threshold": 15, "level": 2, "mode": "hard"},
        "bior-soft": {"wavelet": "bior2.2", "threshold": 15, "level": 2, "mode": "soft"},
    },
    "detail.frequency": {"high": {"filter": 1, "threshold": 5}},
    "colors.plots": {"xy": {"kind": "2d", "x": 0, "y": 2}},
    "colors.space": {s: {"space": s} for s in ("cmyk", "gray", "hsv", "hls", "ycrcb", "xyz", "lab", "luv")},
    "colors.stats": {"avg": {"mode": "avg"}, "max": {"mode": "max"}, "ties": {"inclusive": True}},
    "noise.separation": {f"mode{i}": {"mode": i} for i in (1, 2, 3, 4)},
    "noise.planes": {"msb": {"channel": 1, "bit": 7}, "filtered": {"channel": 3, "bit": 0, "filter": 1}},
    "noise.noisesniffer": {f"b{i}": {"blockSize": i, "view": "mask"} for i in (5, 7, 8)},
    "noise.blocking": {"odd": {"block": 7}},
    "ela.bitrate": {"fractional": {"removed": 0.5}, "two": {"removed": 2}},
    "jpeg.ghosts": {"phase": {"x": 3, "y": 5}},
    "jpeg.zero": {"votes": {"view": 1}, "no-missing": {"missing": False}},
    "tampering.contrast": {"histogram": {"mode": 0}, "channels": {"mode": 1}},
    "tampering.resampling": {"fourier": {"stage": "fourier"}, "kernel5": {"size": 5}},
    "m2.cfa": {"jpeg95": {"variant": "JPEG 95"}, "raw": {"variant": "Sans JPEG"}},
    "ai.sources.safire": {"dbscan": {"kind": "dbscan"}},
    "various.ocr": {"tesseract": {"algorithm": "tesseract", "psm": 6}},
    "various.illuminant": {"gray-world": {"method": 0}, "white-patch": {"method": 2}},
    "pixels.defects": {"mask": {"mode": 1}, "correction": {"mode": 2, "radius": 2}},
    "various.stereogram": {"disparity": {"mode": 2}},
}


def _extended(op, p, variants):
    fixture = _fixture(op)
    for name, updates in ALTERNATIVES.get(op, {}).items():
        yield name, fixture, dict(p, **updates)
    if op == "ela.classic":
        yield "default", fixture, p
        for method in variants["equalization"]:
            if method["id"] != "histogram":
                name = method["id"]
                yield "eq-" + name, fixture, dict(p, equalization=_equalization(variants, name))
        for codec in ["source", *variants["codecs"]]:
            yield "codec-" + codec, fixture, dict(p, recompression=dict(codec=codec, lossless=False))
        yield "lossless-png", "color-chart", dict(p, recompression=dict(codec="png", lossless=True))
    elif op == "detail.gradient":
        for gradient in variants["gradients"]:
            q = gradient["params"]
            if q != p:
                yield q["method"], fixture, q
        for view in ("angle", "coherence"):
            yield view, fixture, dict(p, view=view, luma="linear709")
    elif op == "m2.forgeryscope":
        for method in variants["neural"]:
            if method["operation"] != op or method["preset"]:
                continue
            profile = method["id"].removeprefix("forgeryscope-")
            label = "Microscopy" if profile == "microscopy" else "Blots"
            yield profile, fixture, dict(profile=profile, panels=[[label, 1, *box] for box in PAIR])
    elif op in {"metadata.location", "metadata.thumbnail", "metadata.exiftool"}:
        yield "no-exif", "jpeg-single", p
    elif op == "ai.clones.d2prl":
        yield "intact", "photo", p
        yield "repeated", "repeated-pattern", p


def _requirements(r):
    flags = [r["requires"]] if r.get("requires") else []
    if r.get("pairRequired"):
        flags.append("paired-regions")
    if r.get("experimental"):
        flags.append("experimental")
    if r["status"] == "deprecated":
        flags.append("deprecated")
    if r["external"]:
        flags.append("external-only")
    return flags


def _gpu(r, p, variants):
    # The individual-tool preference registry treats native Krawetz differently
    # from Sobel and from a field request. The live verifier checks every row.
    if r["operation"] == "detail.gradient":
        if p["view"] != "native":
            return True
        return next(v["gpu"] for v in variants["gradients"] if v["params"]["method"] == p["method"])
    return r["gpu"]


def _row(r, variants, tier, name, fixture, params, size, gesture=None):
    config, op = r["id"], r["effectiveOperation"]
    kind = "proxy" if gesture else "analysis"
    stem = f"proxy-{config}-{gesture['field']}" if gesture else f"{config}-{name}"
    row = dict(id=f"{stem}-{size}mp", config=config, operation=op, catalogOperation=r["operation"],
               name=r["fr"], kind=kind, tier=tier, variant=name, sizeMP=size, fixture=fixture,
               fixtureSource=_provider(fixture), params=deepcopy(params), requires=_requirements(r),
               target=TARGETS[fixture], runnable=not r["external"],
               backend=r["backend"] if not r["external"] else None,
               gpu=_gpu(r, params, variants), gpuOnly=r["gpuOnly"])
    if params.get("algorithm", "").endswith("Panels + Text"):
        # Whole original, no prepared selections and no automatic panel search.
        width, height = SHAPES[size]
        row["params"]["regions"] = [[[0, 0], [width-1, 0], [width-1, height-1], [0, height-1]]]
    if gesture:
        row["gesture"] = deepcopy(gesture)
        row["target"] = "Distinguer valeur demandée, aperçu présenté et résultat final."
    if r["external"]:
        row["skipReason"] = "external-only"
    return row


def cases() -> list[dict]:
    data = inventory()
    variants = data["variants"]
    rows = []
    for r in data["batch"]:
        op = r["effectiveOperation"]
        p = r.get("effectiveParams", r["params"])
        for tier, generate, gestures in (("core", _core, PROXIES), ("extended", _extended, EXTRA_GESTURES)):
            for name, fixture, params in generate(op, p, variants):
                rows.extend(_row(r, variants, tier, name, fixture, params, size) for size in SIZES)
            if op in gestures:
                policy = variants["gestures"][op]
                gesture = dict(field=policy["field"], values=gestures[op],
                               policy=policy["kind"], final=policy["final"])
                for size in SIZES:
                    rows.append(_row(r, variants, tier, "drag-" + policy["field"],
                                     _fixture(op), p, size, gesture))
    if len({row["id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate workload id")
    return rows


def summary(rows=None) -> dict:
    rows = cases() if rows is None else list(rows)
    def group(key):
        return dict(Counter(r[key] for r in rows))

    return dict(configurations=len({r["config"] for r in rows}), cases=len(rows),
                tier=group("tier"), kind=group("kind"), source=group("fixtureSource"),
                external=sum(not r["runnable"] for r in rows),
                providedOrModel=sum(r["fixtureSource"] == "provided" or
                                    bool({"database", "median"} & set(r["requires"])) for r in rows))


def _node(mode: str, rows, timeout=90) -> dict:
    payload = json.dumps(rows, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    result = subprocess.run(["node", str(HERE / "extract.mjs"), mode], input=payload,
                            capture_output=True, encoding="utf-8", timeout=timeout)
    if result.returncode:
        raise ValueError(result.stderr[:1600])
    return json.loads(result.stdout)


def gaps() -> list[dict]:
    """Non-batch work and higher-level scenarios. Never included in test counts."""
    data = inventory()
    notes = json.loads((HERE / "scenarios.json").read_bytes())
    for name in ("noBatch", "defaultsWithoutPreset", "external"):
        if set(data["gaps"][name]) != {n["id"] for n in notes if n["category"] == name}:
            raise ValueError("Update scenario notes for " + name)
    return notes


def resource_tasks(rows):
    """Resolve the product recipes. UI assets and PDF writers require a separate access trace."""
    recipes, requested = None, set()
    for row in rows:
        kind=row.get("kind")
        if kind not in ("batch","archive","studio","views","residence"):
            yield dict(config=row["config"], operation=row["operation"], params=row["params"])
            continue
        if kind=="batch":
            tools = row["params"].get("tools")
            if row.get("operation") != "batch.resume" or tools != ["file.digest", "file.hex"]:
                raise ValueError("Unknown batch resources")
        elif kind=="archive":
            if row.get("operation")!="batch.archive":
                raise ValueError("Unknown archive resources")
            tools=ARCHIVE_TOOLS
        else:
            tools=[row["config"]]
        if recipes is None:
            recipes = {r["id"]: r for r in inventory()["batch"]}
        for config in tools:
            recipe = recipes[config]
            params=deepcopy(recipe.get("effectiveParams", recipe["params"]))
            if kind=="archive" and config=="detail.gradient":
                name=row["params"]["gradient"]
                params.update(method=name, intensity=95 if name=="sobel" else 0,
                              kernelSize={"farid":5,"gaussian":9}.get(name,3),
                              border="omit" if name=="krawetz" else "reflect")
            if kind=="views" and row["params"]["scenario"]=="ela-synthesis":
                params["synthesis"]=True
            key=(config,json.dumps(params,sort_keys=True))
            if key in requested:
                continue
            requested.add(key)
            yield dict(config=config, operation=recipe["effectiveOperation"],params=params)


def resources(rows) -> dict:
    """Declared manifest envelope for selected rows. Reads metadata only."""
    return _node("--resources-rows", list(resource_tasks(rows)))


def verify() -> dict:
    """Compare snapshot and all generated requests to the trusted local build."""
    return _node("--verify-rows", cases())


if __name__ == "__main__":
    actions = {"summary": summary, "verify": verify, "gaps": gaps}
    command = sys.argv[1] if len(sys.argv) == 2 else "summary"
    if len(sys.argv) > 2 or command not in actions:
        raise SystemExit("usage: python3 -B -m plans.catalog [summary|verify|gaps]")
    print(json.dumps(actions[command](), ensure_ascii=False, indent=2))
