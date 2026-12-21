"""Public vocabulary. Free text from a diagnostic never becomes report copy."""
AXIS = {
    "functional": "Fonctionnement", "scientific": "Validité scientifique",
    "acceleration": "Voie de calcul", "cleanup": "Libération des ressources",
    "memory": "Mémoire", "performance": "Temps de calcul", "recovery": "Reprise",
    "differential": "Accord entre voies", "reference": "Référence indépendante",
    "decoding": "Décodage de la mire",
}
STATUS = {
    "PASSED": "Validé", "PASSED_WITH_RECOVERY": "Validé après reprise",
    "PASSED_WITH_FALLBACK": "Validé avec repli", "FAILED_NUMERICAL": "Écart numérique",
    "FAILED_FUNCTIONAL": "Échec fonctionnel", "FAILED_CLEANUP": "Libération incomplète",
    "FAILED_ACCELERATION": "Voie non conforme", "FAILED_MEMORY": "Limite mémoire dépassée",
    "FAILED_PERFORMANCE": "Temps dépassé", "CRASHED": "Arrêt inattendu",
    "TIMEOUT": "Délai expiré", "HARNESS_ERROR": "Erreur du banc",
    "INCONCLUSIVE": "Sans conclusion", "INTERRUPTED": "Interrompu",
    "QUARANTINED": "Suspendu après échecs", "RESOURCE_MISSING": "Ressource absente",
    "UNSUPPORTED": "Non pris en charge", "NOT_IMPLEMENTED": "Non implémenté",
    "SKIPPED": "Écarté", "PENDING": "En attente", "NOT_ASSESSED": "Non évalué",
}
ROUTE = {"cpu": "CPU", "auto": "Automatique", "webgpu": "WebGPU",
         "mixed": "Mixte", "accelerated": "GPU seul ou mixte", "multiple": "Plusieurs voies", "unknown": "Indéterminée"}
PROOF = {
    "proven": "Attestée", "unknown": "Preuve insuffisante", "unchecked": "Non vérifiée",
    "mixed-target": "Mixte hors cible", "software": "Adaptateur logiciel",
    "fallback": "Repli", "failed": "Échec", "multiple": "Preuves variables",
}
BROWSER = {"webkit": "WebKit", "firefox": "Firefox", "chrome": "Chrome", "chromium": "Chromium"}
PAIR_ISSUE = {
    "encoded-inputs-changed": "Fichiers sources différents",
    "decoded-input-or-domain-changed": "Décodage ou domaine différent",
    "unverified-input-domain": "Domaine non vérifié",
    "annotations-changed": "Annotations différentes", "case-definition-changed": "Cas modifié",
    "decoded-raster-changed": "Pixels différents", "no-decoded-digest": "Empreinte de rendu absente",
    "raster-geometry-changed": "Format du rendu différent", "actual-route-changed": "Voie différente",
    "incomplete-mode": "Passage incomplet", "missing-mode": "Voie absente",
    "route-proof-lost": "Preuve de la voie absente", "requirements-changed": "Critères différents",
    "oracle-scope-changed": "Périmètre du contrôle différent", "oracle-proof-lost": "Contrôle non confirmé",
    "oracle-checks-changed": "Contrôles différents", "reference-contract-changed": "Référence différente",
    "new-case": "Cas ajouté", "missing-case": "Cas absent", "lost-success": "Succès perdu",
    "acceptance-changed": "Verdict favorable différent", "unresolved-baseline": "Référence sans succès établi",
    "candidate-not-accepted": "Étape examinée non acceptée", "baseline-not-accepted": "Étape de départ non acceptée",
    "model-changed": "Modèle différent", "model-unidentified": "Modèle non identifié",
    "structured-decision-changed": "Décision différente", "export-structure-changed": "Type de sortie différent",
    "median-slowdown": "Ralentissement médian", "unverified-structured-output": "Sortie non vérifiée",
}
BATCH = {
    "nominal": "Lot de trois images et deux outils",
    "error-resume": "Reprise après une erreur d’écriture simulée",
    "cancel-resume": "Reprise après annulation du lot",
}
EVENT = {
    "blocked-request": "Requête bloquée", "exception": "Exception du navigateur",
    "request": "Requête interrompue", "response": "Réponse en erreur", "crash": "Navigateur arrêté",
    "recovered-from-receipts": "Reprise sans réponse finale", "other": "Autre événement",
}
REASON = {
    "STORAGE_QUOTA": "Stockage temporaire insuffisant", "STORAGE_IO": "Stockage temporaire indisponible",
    "decoded-rgba-changed": "Pixels décodés différents de la mire attendue",
    "external-only": "Service externe hors périmètre", "sample-required": "Source locale requise",
    "reference-required": "Seconde source requise", "missing-reference": "Référence absente",
    "independent-reference-required": "Référence indépendante requise",
    "auxiliary-input-required": "Entrée complémentaire requise",
    "paired-regions-required": "Paire de régions requise",
    "no-eligible-mode": "Aucune voie admissible", "no-registered-gpu-path": "Voie GPU indisponible",
    "gpu-only": "Voie GPU requise", "no-verified-dispatch": "Opération GPU non vérifiée",
    "software-adapter": "Adaptateur logiciel", "unverified-adapter": "Adaptateur non vérifié",
    "ui-defaults-only": "Geste limité au mode automatique",
    "repeated-failure-on-same-configuration-and-modes": "Échecs répétés de cette configuration",
    "no-independent-oracle": "Contrôle indépendant absent", "retention-limit": "Limite de conservation",
    "unverified-model": "Modèle non identifié", "unavailable-reference": "Référence indisponible",
    "worker-eof": "Fin de liaison avec le pilote", "page-closed": "Page fermée",
    "broken-pipe": "Liaison rompue", "no-contact": "Pilote sans réponse",
    "no-progress": "Aucun nouveau reçu", "lost-supervisor": "Perte du superviseur",
    "case-deadline": "Durée du cas épuisée", "window-closed": "Créneau fermé",
    "signal": "Interruption demandée", "disk-guard": "Réserve de stockage atteinte",
    "invalid-evidence": "Preuves incohérentes", "stale-attempt": "Réponse périmée",
    "missing-final-ack": "Réponse finale absente", "capabilities": "Prérequis manquants",
    "preflight-mismatch": "Environnement différent", "startup-timeout": "Démarrage trop long",
    "worker-error": "Erreur du pilote", "cannot-start-worker": "Pilote indisponible",
    "EXIFTOOL_RUNTIME": "Interpréteur ExifTool indisponible", "TASK_MISMATCH": "Réglages différents",
    "TIMEOUT": "Délai expiré", "UI_CHECK": "Geste non confirmé",
    "MEMORY_LIMIT": "Budget mémoire atteint", "MISSING_OUTPUT": "Sortie manquante",
    "INVALID_OUTPUT": "Sortie invalide", "BATCH_CHECK": "Contrôle du lot en échec",
    "BATCH_CLEANUP": "Libération du lot en échec", "BATCH_TOOL_ERROR": "Erreur de méthode",
    "UNSUPPORTED_RUNTIME": "Environnement incompatible", "WORKER_FAILED": "Calcul interrompu",
}
STOP = {
    "priority-window": "Priorité donnée à un autre créneau",
    "outside-window": "Hors créneau", "waiting": "En attente du créneau",
    "startup-failed": "Démarrage impossible", "schedule-expired": "Calendrier expiré",
    "shutdown-failed": "Échec de la fermeture du pilote",
    "insufficient-session": "Session trop courte", "invocation-limit": "Durée disponible épuisée",
    "no-fitting-window": "Aucun créneau suffisant", "case-limit": "Nombre de tentatives atteint",
    "pause": "Pause demandée", "missing-capabilities": "Prérequis manquants",
    "disk-guard": REASON["disk-guard"], "window-closed": REASON["window-closed"],
    "signal": REASON["signal"],
}
EVIDENCE = {
    "usefulWork.cpu": "Calcul utile CPU", "usefulWork.webgpu": "Calcul utile GPU",
    "usefulWork.hybrid": "Calcul utile CPU et GPU", "cpu-result-and-provider": "Résultat et fournisseur CPU",
    "segmented-adjust": "Blocs de réglage CPU", "global-jpeg-scanlines-pool": "Codec JPEG CPU parallèle",
    "global-jpeg-scanlines": "Codec JPEG CPU séquentiel", "hardware-arithmetic": "Sonde arithmétique GPU",
    "committed-gpu-work-with-cpu": "Travail GPU avec étape CPU",
    "no-execution-receipt": "Exécution sans reçu", "cached-result-or-stage": "Résultat ou étape en cache",
    "target-not-met": "Cible non atteinte", "provider-fallback": "Repli du fournisseur",
    "unverified-useful-work": "Travail utile non vérifié", "unobserved-main-graph": "Graphe principal non observé",
    "conflicting-gpu-work": "Preuves GPU contradictoires", "conflicting-cpu-work": "Preuves CPU contradictoires",
    "software-adapter": "Adaptateur logiciel", "hardware-unconfirmed": "Matériel non confirmé",
    "unresolved-provider-executions": "Exécutions des fournisseurs indéterminées",
    "empty-provider-executions": "Aucune exécution attribuée au fournisseur",
    "contradictory-receipt": "Reçu contradictoire",
    "provider-count-without-cpu-role": "Rôle CPU non établi par le fournisseur",
    "gpu-work-without-cpu-role": "Travail GPU sans rôle CPU établi",
}
COUNTER = {
    "sourceReads": "Lectures", "blocks": "Blocs", "workerJobs": "Travaux délégués",
    "recompressions": "Recompressions", "sourcePasses": "Passages sur la source",
    "providerExecutions.webgpu": "Exécutions WebGPU", "providerExecutions.wasm": "Exécutions WASM",
    "rowsPerBlock": "Lignes par bloc", "rgbBytes": "Octets RVB",
}
SCOPE = {
    "none": "Sans contrôle indépendant", "encoded-bytes/sha256": "Empreinte SHA-256 du fichier",
    "encoded-bytes/sha1-sha256-sha384-sha512": "Empreintes SHA-1, SHA-256, SHA-384 et SHA-512 du fichier",
    "encoded-bytes/window": "Octets de la fenêtre hexadécimale",
    "exiftool/header-app1-orientation-gps": "En-tête APP1, orientation et GPS",
    "exif/thumbnail-bytes-dimensions": "Octets et dimensions de la vignette EXIF",
    "c2pa/unsigned-control": "Témoin C2PA non signé",
    "jpeg/dimensions-orientation-gps": "Dimensions, orientation et GPS du JPEG",
    "exif/gps": "Coordonnées GPS de la mire",
    "histogram/rgb-luma-counts-cumulative-unique": "Histogrammes RVB et luminance, cumuls et valeurs distinctes",
    "clones/export-mask-vs-annotation": "Masque de clones comparé à l’annotation",
    "gradient/krawetz-vertical-steps-rgb8": "Gradient de Krawetz sur bords verticaux",
    "gradient/sobel-vertical-step-directions": "Directions de Sobel sur bords verticaux",
    "jpeg/luminance-ac-histograms-and-votes": "Histogrammes des coefficients AC et votes",
    "jpeg/quantization-and-curve-consistency": "Tables de quantification et cohérence de la courbe JPEG",
    "jpeg/absent-exif": "Absence de bloc EXIF",
    "ela/lossless-png-zero-residual": "Résidu nul en PNG sans perte",
    "ela/jpeg-admissible-levels": "Niveaux admissibles du résidu JPEG",
}
for mode, label in (("crossprod", "produits croisés"), ("distance", "distances"), ("project", "projections")):
    SCOPE[f"pca/population-basis-and-{mode}-rgb8"] = "ACP sur mire RVB 8 bits, " + label
for op in ("colors.space", "colors.stats", "noise.planes", "noise.minmax", "inspection.adjust",
           "comparison.image", "ela.bitrate", "pixels.defects"):
    SCOPE[op + "/rgb8-json-exact"] = "Valeurs numériques exactes sur mire RVB 8 bits"
    SCOPE[op + "/rgb8-export-exact"] = "Rendu exact sur mire RVB 8 bits"
COMPARISON = {
    "identical-file": "Fichiers identiques", "exact-pixels": "Pixels identiques",
    "wrong-shape": "Dimensions différentes", "different-png-type": "Encodages différents",
    "different": "Pixels différents", "inconclusive": "Comparaison non concluante",
    "baseline": "Premier rendu de la série",
}
