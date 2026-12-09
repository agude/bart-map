"""Tests for the bart-map command-line interface."""

import json
import runpy
import sys
from collections.abc import Callable
from pathlib import Path

import pytest
from conftest import Tables

from bart_map import __version__
from bart_map.build import build_site
from bart_map.cli import main

FEED = Path(__file__).parents[1] / "data" / "bart-2026-12-08.zip"


def test_real_snapshot_build(tmp_path: Path) -> None:
    output = tmp_path / "site"
    assert main(["build", "--feed", str(FEED), "--output", str(output)]) == 0
    snapshot = json.loads((output / "schedule.json").read_text())
    layout = json.loads((output / "network.json").read_text())
    assert len(snapshot["stations"]) == 50
    assert {station["id"] for station in snapshot["stations"]} == {
        station[0] for station in layout["stations"]
    }
    assert len(snapshot["trips"]) > 0
    assert all(
        (output / name).is_file()
        for name in ["index.html", "app.js", "routing.js", "map.js", "styles.css"]
    )
    assert snapshot["startDate"] <= "20261208" <= snapshot["endDate"]
    assert "<title>BART / from here</title>" in (output / "index.html").read_text()


def test_build_refuses_unknown_station_layout(
    tables: Tables, write_feed: Callable[[Tables], Path], tmp_path: Path
) -> None:
    with pytest.raises(ValueError, match="Station layout differs"):
        build_site(write_feed(tables), tmp_path / "out")
    assert not (tmp_path / "out").exists()


def test_refuse_output_containing_source(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="must not contain"):
        build_site(tmp_path / "feed.zip", tmp_path)


def test_report_bad_feed(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as result:
        main(["build", "--feed", str(tmp_path / "missing.zip")])
    assert result.value.code == 1
    assert "bart-map:" in capsys.readouterr().err


def test_version_flag_prints_version(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        main(["--version"])
    assert exit_info.value.code == 0
    assert capsys.readouterr().out == f"bart-map {__version__}\n"


def test_module_entry_point_runs_main(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "argv", ["bart-map", "--help"])
    with pytest.raises(SystemExit) as exit_info:
        runpy.run_module("bart_map", run_name="__main__")
    assert exit_info.value.code == 0
