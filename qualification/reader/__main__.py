"""CLI for generating an offline reading copy."""
import argparse
from pathlib import Path
import sys
from . import write_report


def main(args=None):
    cli = argparse.ArgumentParser(description="Lire un diagnostic SHERLOQ vérifié hors ligne.")
    cli.add_argument("diagnostic", type=Path)
    cli.add_argument("--out", required=True, type=Path, help="Nouveau document HTML à créer")
    options = cli.parse_args(args)
    try:
        write_report(options.diagnostic, options.out)
    except FileExistsError:
        print("Destination déjà occupée. Aucun fichier remplacé.", file=sys.stderr)
    except OSError:
        print("Lecture ou création impossible. Vérifiez le dossier de destination.", file=sys.stderr)
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, ArithmeticError, RecursionError):
        print("Diagnostic ou destination HTML non valide. Aucun bilan créé.", file=sys.stderr)
    else:
        print("Bilan HTML créé.")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
