"""Write a portable static website from the packaged assets and a local feed."""

import json
import shutil
from importlib.resources import files
from pathlib import Path

from bart_map.feed import read_snapshot


def build_site(feed: Path, output: Path) -> None:
    """Validate before writing; refuse output paths that would overwrite the feed."""
    if output.resolve() == feed.resolve() or output.resolve() in feed.resolve().parents:
        raise ValueError("Output must not contain the source feed")
    snapshot = read_snapshot(feed)
    assets = files("bart_map").joinpath("web")
    layout = json.loads(assets.joinpath("network.json").read_text(encoding="utf-8"))
    station_ids = {station["id"] for station in snapshot["stations"]}
    layout_ids = {station[0] for station in layout["stations"]}
    if station_ids != layout_ids:
        raise ValueError(
            f"Station layout differs from feed: missing {sorted(station_ids - layout_ids)}, "
            f"extra {sorted(layout_ids - station_ids)}. Update network.json."
        )
    served = {
        snapshot["stops"][event[0]]["station"]
        for trip in snapshot["trips"]
        for event in trip["events"]
    }
    for station in snapshot["stations"]:
        if station["id"] not in served:
            raise ValueError(f"Station has no scheduled trips: {station['id']}")
    output.mkdir(parents=True, exist_ok=True)
    for asset in assets.iterdir():
        if asset.is_file():
            with asset.open("rb") as source, (output / asset.name).open("wb") as destination:
                shutil.copyfileobj(source, destination)
    (output / "schedule.json").write_text(
        json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
    )
