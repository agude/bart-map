"""Command-line interface for bart-map."""

import argparse
from collections.abc import Sequence
from pathlib import Path
from zipfile import BadZipFile

from bart_map import __version__
from bart_map.build import build_site


def build_parser() -> argparse.ArgumentParser:
    """Build the argument parser for bart-map."""
    parser = argparse.ArgumentParser(
        prog="bart-map",
        description="Build a static BART map from a local GTFS schedule ZIP.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build", help="Generate a self-hostable website")
    build.add_argument("--feed", type=Path, required=True, help="Local BART GTFS ZIP")
    build.add_argument(
        "--output", type=Path, default=Path("site"), help="Output directory (default: site)"
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Run bart-map and return its exit status."""
    parser = build_parser()
    options = parser.parse_args(argv)
    try:
        build_site(options.feed, options.output)
    except (OSError, ValueError, KeyError, BadZipFile) as error:
        parser.exit(1, f"bart-map: {error}\n")
    print(f"Built {options.output.resolve()}")
    return 0
