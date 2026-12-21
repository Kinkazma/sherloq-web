"""Plan the public V3 diagnostic views on a single fixture."""
import argparse
import sys
from lab.codec import HEX, encode, need, sha
from . import catalogue_dinolizer as panels
from .dinolizer import CONTROLS, inventory

TOOL = "m2.trufor-v3"
MODEL = "trufor-v3/model.json"
def session(dependency, *, diagnostic):
    inv = inventory(dependency)
    sources, identity = inv["sources"], inv["identity"]
    code = sources[MODEL]["sha256"]
    need(diagnostic and HEX.fullmatch(code) and "app.js" in sources,"Unknown V3 presentation")
    items = [t for t in inv["tools"] if t["id"] == TOOL]
    need(len(items) == 1, "Panneau TruFor V3 manquant ou dupliqué")
    family = items[0]["family"]
    key = panels.order_key(identity, TOOL, family, "mire", 0)
    order = dict(tool=TOOL, family=family, source="mire", turn=0, i=0, key=key)
    views = ["map", "map_alternative"] + (["neuron333"] if diagnostic else [])
    return dict(variant="v3-333" if diagnostic else "v3-reference", modelDescriptor=code,
                options=["--installed"], arguments=["--selected", TOOL, "--source", "mire"],
                manifest=dict(edition=identity, orders=[order]),
                inputSha256=CONTROLS[1], width=1000, height=1000,
                viewJob=dict(row=dict(id="canal333" if diagnostic else "v3-reference",
                                      kind="views", config=TOOL, operation=TOOL, fixture="jpeg-edit", sizeMP=1,
                                      params=dict(scenario="trufor", views=views)),
                             modes=["auto"], attempt=1, timeout=None, collect=True))


def plan(current=None):
    if current is None:
        current = panels.registry()["selected"]
    sessions=[session(current,diagnostic=True)]
    result = dict(schema="sherloq.trufor-revisions/1", sessions=sessions)
    return dict(result, sha256=sha(result))


def main():
    cli = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    cli.add_argument("--edition", help="Empreinte de la révision avec canal 333, sinon édition sélectionnée")
    args = cli.parse_args()
    try:
        sys.stdout.buffer.write(encode(plan(args.edition)) + b"\n")
    except ValueError as error:
        cli.error(str(error))


if __name__ == "__main__":
    main()
