"""Offline map of scientific work. Takes no observations and awards no passes."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from pathlib import Path
import re
import sys

from lab.codec import ROOT, encode, file_sha, load, need, sha
from lab.corpus import _family
from lab.plan import AUTO_WEBGPU, compile_plan
from . import catalog

HERE = Path(__file__).resolve().parent
CONTRACTS = HERE / "contracts.json"
SCOPES = ("property", "measurement", "outside", "unregistered", "review", "gesture", "external")
SCIENCE = ("oracles", "raster", "properties", "jpeg")


def _handlers():
    source = (ROOT / "science/oracles.mjs").read_text(encoding="utf-8")
    match = re.search(r"const handlers\s*=\s*new Map\(\[(.*?)\]\);", source, re.S)
    need(match, "Review the scientific dispatcher format")
    pattern = r"\[\s*'([\w.]+)'\s*,\s*(\w+)\s*\]"
    calls = re.findall(pattern, match[1])
    need(calls and len(dict(calls)) == len(calls) and not re.sub(pattern, "", match[1]).strip(" \t\r\n,"),
         "Ambiguous scientific dispatcher")
    return dict(calls)


def _coverage_key(rows, handlers, contracts):
    """Prevent a changed implementation or selector from silently inheriting a positive mapping."""
    selection = [{k: row[k] for k in ("id", "operation", "fixture", "fixtureSource", "sizeMP", "params")}
                 for row in rows if row["kind"] == "analysis" and row["operation"] in handlers]
    files = ["science/" + name + ".mjs" for name in SCIENCE] + ["browser/fixtures.mjs"]
    return sha({"selectors": selection,
                "rules": {op: [c.get("handler"), c.get("variants")] for op, c in contracts.items()},
                "implementations": {name: sha((ROOT / name).read_text(encoding="utf-8")) for name in files}})


def _scope(row, contracts, handlers, reviewed):
    if not row["runnable"]:
        return "external"
    if row["kind"] == "proxy":
        return "gesture"
    op = row["operation"]
    if op not in handlers:
        return "unregistered"
    contract = contracts[op]
    if not reviewed or contract.get("handler") != handlers[op]:
        return "review"
    if row.get("experiment",{}).get("family")=="pca" and row["fixture"]=="color-chart" and (
            row["variant"].endswith("-eq") and row["variant"][:-3] in contract["variants"]
            and row["params"].get("equalize") is True and row["fixtureSource"]=="synthetic"):
        return "property"
    if (row.get("experiment",{}).get("family")=="ela" and row["variant"]=="classic-linear"
            and row["fixture"]=="jpeg-edit" and row["params"].get("linear") is True
            and row["fixtureSource"]=="synthetic"):
        return "property"
    if row["variant"] not in contract["variants"] or row["fixtureSource"] != "synthetic":
        return "outside"
    return "measurement" if handlers[op] == "mask" else "property"


def _route(row):
    if not row["runnable"]:
        return "excluded"
    if row["kind"] == "proxy":
        return "ui"
    if row["gpuOnly"] or row["operation"] in AUTO_WEBGPU:
        return "gpuOnly"
    return "cpuOrGpu" if row["gpu"] else "cpu"


def assessability(plan,jobs):
    """Offline evidence budget. A known limitation never removes a requested case."""
    contracts=load(CONTRACTS)
    rules=contracts["operations"]
    handlers=_handlers()
    reviewed=_coverage_key(catalog.cases(),handlers,rules)==contracts.get("reviewedSelectorsSha256")
    scopes,concerns=Counter(),Counter()
    axes=set(plan.profile["requirements"]["axes"])
    unable=duplicates=0
    for j in jobs:
        if j.blocked():
            continue
        row=j.row
        scope=(_scope(row,rules,handlers,reviewed) if row["kind"] in ("analysis","proxy") else row["kind"])
        if row.get("sample"):
            scope="property" if (row["operation"] in ("file.digest","file.hex") or row.get("nativeControl")) and reviewed else "provided"
        scopes[scope]+=1
        gaps=[]
        if "scientific" in axes and scope!="property":
            gaps.append("no-reviewed-individual-property")
        if "decoding" in axes and not row.get("portableControl"):
            from lab.controls import photo_control
            if not (row.get("native") and photo_control(row["inputHashes"][0], *row["native"])):
                gaps.append("no-analytic-decoding-control")
        if row["kind"] in ("proxy","studio","views") and axes.intersection(("cleanup","acceleration","memory")):
            gaps.append("gesture-without-batch-receipts")
        if row["kind"] in ("batch","archive","residence") and "acceleration" in axes:
            gaps.append("batch-without-mode-proof")
        if row["operation"] in AUTO_WEBGPU:
            # lab.evidence.mode_verdict also requires acceleration evidence
            # for explicit GPU modes, even on a functional-only profile.
            if "auto" in j.modes and "acceleration" in axes:
                gaps.append("auto-webgpu-without-mode-proof")
            if set(j.modes).intersection(("webgpu","accelerated")):
                gaps.append("explicit-webgpu-without-mode-proof")
        route=_route(row)
        if (row["kind"]=="analysis" and
                (route=="cpu" and set(j.modes).intersection(("accelerated","webgpu","mixed"))
                 or route=="gpuOnly" and "cpu" in j.modes)):
            gaps.append("route-not-registered")
        if {"mixed","webgpu"}<=set(j.modes):
            gaps.append("incompatible-targets-if-route-is-stable")
        recipes=["webgpu" if (m in ("accelerated","mixed") or row.get("gpuOnly") and m=="auto") else m
                 for m in j.modes]
        duplicates+=len(recipes)-len(set(recipes))
        unable+=bool(gaps)
        concerns.update(gaps)
    return {"scope":"input-admitted-tasks-only","productOperationsExecuted":0,
            "reviewedSelectors":reviewed,"byIndividualOracle":dict(scopes),
            "tasksWithKnownLimits":unable,"concerns":dict(concerns),
            "repeatedProductRecipesPerTaskSummed":duplicates,
            "pcaPairs":sum(len(j.modes) for j in jobs if j.row.get("pcaPair") and
                                    j.row["variant"].endswith("-eq") and not j.blocked()),
            "elaPairs":sum(len(j.modes) for j in jobs if j.row.get("elaPair") and
                                    j.row["variant"].endswith("h1") and not j.blocked())}


def _counts(items):
    local = [r for r in items if r["scope"] != "external" and r["scope"] != "gesture"]
    scopes = Counter(r["scope"] for r in items)
    route = Counter(r["route"] for r in local)
    return {
        "configurations": len({r["config"] for r in items}),
        "recipes": len({r["catalogOperation"] for r in items}),
        "routed": len({r["operation"] for r in items}),
        "localRouted": len({r["operation"] for r in local}),
        "total": len(items), "analysis": len(local),
        "tiers": dict(Counter(r["tier"] for r in items)),
        "scope": {k: scopes[k] for k in SCOPES},
        "routes": {k: route[k] for k in ("cpu", "cpuOrGpu", "gpuOnly")},
        "sources": dict(Counter(r["fixtureSource"] for r in local)),
        "needs": dict(Counter(k for r in local for k in r["requires"] if k not in ("deprecated", "experimental"))),
        "blocked": sum(bool(r["blocker"]) for r in local),
        "bySize": dict(Counter(str(r["sizeMP"]) for r in local)),
    }


def _mapping(inv, extras):
    positions = {}
    for tool in inv["tools"]:
        for key in tool["batch"]:
            need(key not in positions, "A setting now belongs to multiple UI tools")
            positions[key] = (tool["family"], tool["id"])
    used = set()
    for item in inv["batch"]:
        key, op = item["id"], item["effectiveOperation"]
        if key not in positions:
            need(op in extras, "No family assigned to " + key)
            positions[key] = (extras[op], None)
            used.add(op)
    need(used == set(extras) and set(positions) == {s["id"] for s in inv["batch"]},
         "The additional family mapping needs review")
    return positions


def build():
    inv, rows = catalog.inventory(), catalog.cases()
    data = load(CONTRACTS)
    need(data["schema"] == "sherloq.science-program/1", "Unknown contract registry")
    contracts = data["operations"]
    positions = _mapping(inv, data["familyByAdditionalOperation"])
    handlers = _handlers()
    operations = {r["operation"] for r in rows}
    need(operations == set(contracts), "Reconcile the scientific programme with the routed operations")
    key = _coverage_key(rows, handlers, contracts)
    reviewed = key == data.get("reviewedSelectorsSha256")
    workload = compile_plan(load(ROOT / "profiles/coverage.json"), catalog=rows, inventory=inv)
    jobs = {job.row["id"]: job for job in workload.jobs}
    need(len(jobs) == len(workload.jobs) == len(rows) and set(jobs) == {r["id"] for r in rows},
         "The coverage profile no longer selects every case once")
    groups, cases, gestures = defaultdict(list), [], {}
    for row in rows:
        op = row["operation"]
        family = positions[row["config"]][0]
        item = {k: row[k] for k in ("id", "config", "catalogOperation", "operation", "variant", "tier",
                                    "sizeMP", "fixture", "fixtureSource", "requires")}
        job = jobs[row["id"]]
        reason = job.blocked()
        item.update(scope=_scope(row, contracts, handlers, reviewed), route=_route(row),
                    modes=list(job.modes),
                    blocker=reason[1] if reason else None)
        groups[family, op].append(item)
        cases.append(item)
        if item["scope"] == "gesture":
            g = gestures.setdefault(op, {"operation": op, **row["gesture"], "sizes": []})
            need(all(g[k] == v for k, v in row["gesture"].items()), "Gesture differs between sizes")
            g["sizes"].append(row["sizeMP"])
    configs = {r["id"]: r for r in inv["batch"]}
    families = []
    for family in dict.fromkeys(t["family"] for t in inv["tools"]):
        tools = [t["id"] for t in inv["tools"] if t["family"] == family]
        methods = []
        items = []
        for (name, op), requests in groups.items():
            if name != family:
                continue
            items.extend(requests)
            contract = contracts[op]
            config_ids = list(dict.fromkeys(r["config"] for r in requests))
            methods.append({
                "operation": op, "corpusFamily": _family(op),
                "configurations": [
                    {"id": c, "name": configs[c]["fr"], "tool": positions[c][1],
                     "status": configs[c]["status"], "experimental": configs[c].get("experimental", False)}
                    for c in config_ids],
                "counts": _counts(requests), "handler": handlers.get(op), "next": contract["next"],
                "property": contract.get("property") if reviewed and handlers.get(op) == contract.get("handler") else None,
                "applicableVariants": sorted({r["variant"] for r in requests
                                              if r["scope"] in ("property", "measurement")}),
                "fixtures": sorted({r["fixture"] for r in requests if r["fixture"] != "none"}),
            })
        families.append({"family": family, "tools": tools, "counts": _counts(items), "operations": methods})
    need(sum(f["counts"]["total"] for f in families) == len(rows), "Unaccounted family")
    by_id = {r["id"]: r for r in cases}
    profile = compile_plan(load(ROOT / "profiles/analytical.json"), catalog=rows, inventory=inv,
                           source=workload.header["harness"])
    known = {j.row["id"] for j in profile.jobs}
    properties = [r["id"] for r in cases if r["scope"] == "property" and r["sizeMP"] == 1]
    summary = _counts(cases)
    summary.update(uiEntries=len(inv["tools"]), families=len(families),
                   directlyMapped=sum(t is not None for _, t in positions.values()),
                   additional=sum(t is None for _, t in positions.values()),
                   registeredOperations=len(operations & set(handlers)),
                   propertyOperations=len({r["operation"] for r in cases if r["scope"] == "property"}),
                   measurementOperations=len({r["operation"] for r in cases if r["scope"] == "measurement"}),
                   experimental=sum(bool(r.get("experimental")) for r in configs.values()),
                   deprecated=sum(r["status"] == "deprecated" for r in configs.values()))
    report = {
        "schema": "sherloq.scientific-coverage/1", "productOperationsExecuted": 0,
        "identity": inv["identity"], "catalogue": inv["counts"], "profile": workload.fingerprint,
        "registrySha256": file_sha(CONTRACTS), "selectorsSha256": key, "selectorsReviewed": reviewed,
        "summary": summary, "families": families, "gestures": list(gestures.values()),
        "analytical": {"selection": len(known), "eligibleAt1MP": len(properties),
                       "additionalAt1MP": [item for item in properties if item not in known],
                       "needsReview": sorted(item for item in known if by_id[item]["scope"] != "property")},
        "batchScenarios": load(ROOT / "profiles/batch.json")["select"]["batchScenarios"],
        "exceptions": {k: inv["gaps"][k] for k in ("noBatch", "external", "defaultsWithoutPreset",
                                                     "variantWithoutPreset", "noFeature")},
        "scenarios": load(HERE / "scenarios.json"), "cases": cases,
    }
    report["sha256"] = sha(report)
    return report


def _codes(values):
    return ", ".join(f"`{v}`" for v in values) or "—"


def _line(*cells):
    return "| " + " | ".join(str(c).replace("|", "\\|") for c in cells) + " |"


def markdown(report):
    """Render a stand-alone planning document from the same data as the JSON command."""
    s = report["summary"]
    a = report["analytical"]
    scope = s["scope"]
    inv = report["identity"]
    lines = [
        f"# SHERLOQ Web {inv['version']} · Programme des contrôles scientifiques",
        "",
        f"**{s['analysis']} demandes d’analyse locale, {scope['gesture']} gestes et {scope['external']} exclusions.** "
        "Cette carte indique ce que le banc peut demander et quelles propriétés son code sait examiner. "
        "Elle ne contient aucun résultat d’exécution, aucune mesure matérielle et aucune attestation de conformité.",
        "",
        f"La navigation compte {s['uiEntries']} entrées dans {s['families']} familles. Le catalogue du lot définit "
        f"{s['configurations']} configurations pour {s['recipes']} identifiants d’opération. Le routage sépare les clones "
        f"denses des clones épars et conduit à {s['routed']} opérations, dont {s['localRouted']} locales. "
        f"La navigation rattache directement {s['directlyMapped']} configurations. Les {s['additional']} autres sont classées "
        "pour la lecture avec les retouches (segmentation, Forgeryscope) et le JPEG (énergie et biomes ELA). "
        "Le JSON garde la correspondance avec les familles techniques de l’audit des corpus.",
        "",
        "## Ordre de travail proposé",
        "",
    ]
    if scope["review"] or not report["selectorsReviewed"] or a["needsReview"]:
        lines += [
            f"**Correspondance à réexaminer.** {scope['review']} demandes attendent une nouvelle lecture des "
            "conditions de validation. Contrôler les sources et les réglages avant d’actualiser le registre.",
            "",
        ]
    else:
        lines += [
            f"- **Consolider les propriétés déjà calculables.** Le profil `analytical` sélectionne {a['selection']} "
            f"des {a['eligibleAt1MP']} demandes de 1 Mpx relevant d’un contrôle analytique. Les "
            f"{len(a['additionalAt1MP'])} autres sont exécutables avec [analytical-plus](qualification/profiles/analytical-plus.json). "
            "Les profils [analytical-10](qualification/profiles/analytical-10.json) et "
            "[analytical-30](qualification/profiles/analytical-30.json) reprennent chacun les 55 sélections à leur taille. "
            "Vérifier sur chaque cas qu’une erreur injectée invalide bien le résultat. Les relations "
            "[avant et après égalisation](qualification/profiles/ela-scale.json) sont comptées séparément.",
            "- **Traiter les zones où un rendu plausible peut cacher une erreur.** Comparer en priorité le résidu "
            "ELA avant affichage, les localisations de clones et les verdicts de TruFor. Séparer les témoins "
            "utilisés pour régler un seuil de ceux réservés à l’évaluation indépendante.",
        ]
    lines += [
        f"- **Préparer les entrées en parallèle.** Sans manifeste, {s['blocked']} demandes d’analyse restent "
        f"bloquées. {s['sources'].get('provided', 0)} attendent des fichiers et {s['needs'].get('median', 0)} séries synthétiques "
        "attendent le modèle médian. Plusieurs configurations réutilisent une même entrée. "
        "Compter les sources originales avant les recadrages, les variantes et les répétitions.",
        "- **Étendre ensuite les conditions d’exécution.** Conserver les mêmes octets, paramètres, annotations et "
        "repères. Comparer les tailles de tuile, le parallélisme, les transferts, le chargement à froid, "
        "les séries à chaud et le retour de la mémoire après déchargement. Les capacités se mesurent pour chaque cible.",
        "",
        "## Ce que les validateurs peuvent examiner",
        "",
        f"Les {s['total']} lignes du profil `coverage` regroupent {s['tiers']['core']} cas du socle et "
        f"{s['tiers']['extended']} cas étendus avant répétitions et choix des voies de calcul. "
        f"Les {s['analysis']} analyses locales se répartissent entre les catégories suivantes.",
        "",
        "| Catégorie | Demandes | Portée |",
        "| --- | ---: | --- |",
        _line("Propriété", scope["property"], f"Réglage et mire compatibles en principe avec un verdict ciblé "
              f"sur {s['propertyOperations']} opérations. Le format réel de sortie reste déterminant."),
        _line("Mesure", scope["measurement"], "Masque de clones observable si la géométrie convient. Le verdict "
              "reste indéterminé en l’absence de règle d’acceptation."),
        _line("Hors domaine", scope["outside"], "Un validateur existe pour l’opération. Cette entrée ou ce réglage "
              "sort du domaine établi."),
        _line("À construire", scope["unregistered"], "Aucun validateur propre à cette opération dans le registre du pilote."),
        _line("À relire", scope["review"], "Catégorie réservée aux changements de code ou de réglages à examiner."),
        "",
        "Le profil `coverage` exige des preuves scientifiques et d’accélération que certaines demandes ne peuvent "
        "pas encore fournir. Son rôle est de rendre ces lacunes visibles. Un contrôle fonctionnel, "
        "une comparaison entre voies ou une référence PNG externe peuvent apporter "
        "des preuves complémentaires. Aucune concordance entre deux rendus ne mesure à elle seule la qualité d’une détection.",
        "",
        "Les 18 gestes ne fournissent pas toutes les preuves de nettoyage, de calcul scientifique et d’accélération "
        "requises par ce profil. Employer [interaction](qualification/profiles/interaction.json) pour tester leur "
        "présentation à 1 Mpx. Pour ELA, examiner aussi le bilan des paires dans `summary.elaPairs`. "
        "Les tâches individuelles peuvent réussir alors que leur relation échoue.",
        "",
        "| Famille | Menu | Configurations | Opérations routées | Analyses | Gestes | Exclues | Propriété | Mesure | Hors domaine | À construire | À relire |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    families = report["families"]
    for f in families + [dict(family="**Ensemble**", counts=s)]:
        c = f["counts"]
        entries = len(f["tools"]) if "tools" in f else s["uiEntries"]
        lines.append(_line(f["family"], entries, c["configurations"], c["routed"], c["analysis"],
                           *(c["scope"][k] for k in ("gesture", "external", *SCOPES[:5]))))
    lines += [
        "", "## Entrées et voies déclarées", "",
        "Chaque cas est prévu à 1, 10 et 30 Mpx. Chaque colonne de voies classe les analyses locales par réglage. "
        "CPU seul signifie que le sélecteur n’annonce aucune voie WebGPU pour cette demande. "
        "Le choix automatique peut se replier. Une demande mixte utilise le sélecteur WebGPU et exige ensuite des preuves "
        "de travail utile sur CPU et GPU. Un adaptateur disponible ou une valeur en cache ne suffit pas.",
        "",
        "| Famille | Mires | Échantillons attendus | Bloquées sans manifeste | CPU seul | CPU ou WebGPU | WebGPU imposé |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for f in families + [dict(family="**Ensemble**", counts=s)]:
        c = f["counts"]
        lines.append(_line(f["family"], c["sources"].get("synthetic", 0), c["sources"].get("provided", 0),
                           c["blocked"], *(c["routes"][k] for k in ("cpu", "cpuOrGpu", "gpuOnly"))))
    lines += [
        "",
        "Les fichiers fournis couvrent photographie authentique, génération documentée, spécimen signé et photo de "
        "capteur. Joindre la base PRNU pour le capteur et le modèle médian pour la série correspondante. "
        "Pour une photo privée, fournir la seconde image de comparaison ou les deux rectangles d’EfficientLoFTR "
        "lorsque l’opération les exige. Une mire de copie décrit une translation. Les autres transformations restent à annoter.",
        "",
        "## Programme par opération",
        "",
        "Les deux nombres de chaque ligne indiquent les configurations puis les demandes d’analyse locale. "
        "Les codes des mires correspondent au champ `fixture`. Le tableau indique la portée maximale prévue pour "
        "les réglages retenus. Le JSON donne leurs noms dans `applicableVariants` et le classement de chaque demande dans `cases`.",
    ]
    for f in families:
        fixtures = sorted({v for m in f["operations"] for v in m["fixtures"]})
        lines += ["", "### " + f["family"], "", "Entrées prévues · " + _codes(fixtures) + ".", "",
                  "| Opération | Config. / analyses | Contrôle disponible | Prochaine vérification proposée |",
                  "| --- | ---: | --- | --- |"]
        for m in f["operations"]:
            c, op = m["counts"], m["operation"]
            n = c["scope"]["property"] + c["scope"]["measurement"]
            if c["scope"]["external"]:
                check = "Hors lot local."
            elif c["scope"]["review"]:
                check = "Domaine à relire."
            elif n:
                check = f"**{n} sur {c['analysis']}**. " + m["property"]
            else:
                check = "À construire."
            label = m["configurations"][0]["name"].removeprefix("⚠️ ") if c["configurations"] == 1 else {
                "ai.clones.segmentation": "Segmentation de clones", "ai.generation.detect": "Détection de génération",
                "tampering.copyMove.sparse": "Clones épars", "tampering.copyMove.dense": "Clones denses",
            }.get(op, "")
            lines.append(_line(f"{label} `{op}`", f"{c['configurations']} / {c['analysis']}", check, m["next"]))
    lines += [
        "",
        "## Précautions de programmation",
        "",
        "- **ELA classique.** Le socle croise deux positions de gain, deux états de linéarisation et deux états "
        "d’égalisation à chaque taille. Sur ces 24 demandes, les 12 sans égalisation relèvent du contrôle des niveaux. "
        "Le niveau par défaut et le témoin PNG ajoutent six demandes dans l’extension. Un résidu placé au mauvais "
        "endroit peut conserver des niveaux admissibles.",
        "- **Clones.** Les 16 configurations éparses et les six denses restent distinctes. Avant de retirer une branche "
        "simple au profit d’une combinaison, comparer paramètres, passes réellement effectuées, correspondances "
        "intermédiaires et fusion. Un même identifiant de recette ne démontre pas cette équivalence.",
        "- **Masques et décisions.** Mesurer par image et par pixel VP, FP, VN et FN au seuil fixé, puis rappel, "
        "taux de faux positifs, précision, exactitude, F1 et IoU. Rapporter les dénominateurs et chaque région "
        "entièrement manquée. Pour une grandeur normalisée, 0,001 est une tolérance à étudier. "
        "Les scores 0,4996 et 0,5004 franchissent le seuil 0,5 malgré cet écart admissible.",
        "- **Voies candidates.** Comparer d’abord la référence Web à une implémentation clairement identifiée. "
        "Une mesure PyTorch native peut servir de repère de performance. Un éventuel portage ExecuTorch ou WGSL "
        "demande une nouvelle qualification du calcul Web. Le présent inventaire ne constate aucun portage.",
        "",
        "## Gestes, lots et lacunes transversales",
        "",
        "| Outil | Champ | Positions de la commande | Signal recherché |",
        "| --- | --- | --- | --- |",
    ]
    for g in report["gestures"]:
        proof = {"inspection.magnifier": "Réglage local enregistré",
                 "inspection.sherloq7c": "Accusé de présentation de la dernière requête explicite"}.get(
                     g["operation"], "Aperçu calculé, présentation signalée, rendu final")
        lines.append(_line(_codes([g["operation"]]), _codes([g["field"]]), " → ".join(map(str, g["values"])), proof))
    ex = report["exceptions"]
    lines += [
        "",
        "Ces gestes sont synthétiques, en mode automatique. Les délais de calcul, de présentation signalée par "
        "l’application et du rendu final répondent à trois questions différentes. Le compositeur, l’écran et "
        "les gestes tactiles réels restent hors de ces observations. Ajouter une annulation et un changement "
        "de source pendant le geste afin de détecter un aperçu périmé.",
        "",
        "Le profil `batch` est distinct des demandes ci-dessus. Il propose " + _codes(report["batchScenarios"]) +
        " avec deux outils sur trois sources. Il contrôle la conservation des résultats partiels et le rejet d’un "
        "changement de plan. Étendre ces vérifications à une interruption du processus. Une reprise du superviseur "
        "et une reprise du lot applicatif ont chacune leurs propres preuves.",
        "",
        "- **Hors lot.** La vue `original` doit retrouver les coordonnées, le zoom et les octets après transformation. "
        "La recherche externe demeure exclue. Les deux anciennes configurations TruFor restent repérables dans la matrice. "
        f"Les {s['experimental']} configurations expérimentales ont un marqueur séparé.",
        "- **Identifiants sans préréglage direct.** " + _codes(ex["defaultsWithoutPreset"]) +
        ". Distinguer une migration de réglages, un outil préparatoire et une opération incluse dans un autre parcours.",
        "- **Profils sans bouton de lot dédié.** " + _codes(ex["variantWithoutPreset"]) +
        ". Les demandes étendues de Forgeryscope les appellent avec des panneaux explicites. Le choix automatique reste à contrôler.",
        "- **Formats et repères.** Ajouter 8 et 16 bits appariés, profil couleur, RAW, rotation EXIF, fichier tronqué, "
        "dimensions impaires et PDF avec extraction native. Vérifier les masques avant et après préparation des régions. "
        "Un changement de format ou de taille peut imposer d’étendre le pilote.",
        "- **Campagnes.** Distinguer fenêtre autorisée, budget de session, temps cumulé par tâche et sauvegarde des preuves. "
        "Conserver la première erreur, les replis, les empreintes et les écarts calculés en cours de traitement. "
        "Comparer d’abord des sessions répétables sur une même cible avant de généraliser aux autres matériels.",
        "",
        "## Reproduire et réviser",
        "",
        "Depuis la racine du banc, ces commandes consultent le catalogue, les profils et les sources des validateurs. "
        "Elles ne restaurent aucune ressource et ne lancent aucun essai du produit.",
        "",
        "```sh", "python3 -B -m plans.coverage", "python3 -B -m plans.coverage --markdown",
        "python3 -B -m unittest plans.test_coverage", "```",
        "",
        "Le programme rassemble les objectifs de laboratoire, d’adaptation, de portage, d’autonomie et de diagnostic. "
        "Les vérifications proposées sont des pistes à confronter aux méthodes effectivement présentes. "
        "Le [registre](qualification/plans/contracts.json) relie les réglages aux [contrôles scientifiques](qualification/science/README.md). "
        "Le [guide des corpus](qualification/plans/CORPUS.md) précise les conditions d’admission et la séparation des sources.",
        "",
        "Après modification du code scientifique ou des mires, relire les conditions et les contre-exemples avant de "
        "mettre à jour `reviewedSelectorsSha256` avec la nouvelle valeur de `selectorsSha256`. "
        "Cette précaution concerne la carte de travail uniquement.",
        "",
        f"Moteur `{inv['engineVersion']}` · inventaire `{inv['sha256']}`",
        "",
        f"Empreinte du rapport JSON · `{report['sha256']}`", "",
    ]
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--markdown", action="store_true", help="Render the private planning document")
    options = parser.parse_args(argv)
    result = build()
    sys.stdout.buffer.write(markdown(result).encode("utf-8") if options.markdown else encode(result) + b"\n")


if __name__ == "__main__":
    main()
