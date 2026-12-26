"""Stable, disjoint slices of the two public catalogue sweeps."""
from .codec import need

PARTS = ("core", "clones", "localization", "maps", "models")
AUTOMATIC = ("analysis.clones", "analysis.complete")


def part(config):
    # Keep shared weights together. A new configuration stays visible in
    # the core slice until it needs a different placement.
    if config.startswith("clone-") or config in (*AUTOMATIC, "m2.forgeryscope", "ai.clones.d2prl"):
        return "clones"
    if config.startswith("m2.") or config == "jpeg.comprint":
        return "models"
    if config.startswith(("segmentation-", "ai.text.", "ai.sources.")):
        return "maps"
    if config.startswith("ai.localization.") or config == "composite":
        return "localization"
    return "core"


def exclusion(row):
    config = row["config"]
    if config in ("segmentation-selfdm-map", "segmentation-selfdm-proposal"):
        return "selfdm-assets-unavailable"
    if config == "ai.clones.d2prl":
        if row["sizeMP"] > 1:
            return "d2prl-high-resolution"
        if row["params"].get("inputSide", 448) > 448:
            return "d2prl-large-input-side"
    # Both automatic presets invoke D2PRL. Never change their parameters
    # and then claim to have exercised the full preset.
    if config in AUTOMATIC and row["sizeMP"] > 1:
        return "automatic-d2prl-high-resolution"


def select(rows, spec):
    """Keep excluded requests in the signed plan and return explicit skips."""
    sweep = spec["select"]["publicSweep"]
    marked = []
    for row in rows:
        if sweep != "all" and part(row["config"]) != sweep:
            continue
        reason = exclusion(row)
        if reason:
            need(row["config"] not in spec.get("overrides", {}),
                 "A targeted override conflicts with a public sweep exclusion")
            row = dict(row, sweepExclusion=reason)
        marked.append(row)
    need(marked, "Empty catalogue slice")
    return marked
