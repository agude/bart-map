"""Schedule imports must preserve routing inputs and reject misleading feeds."""

import hashlib
from collections.abc import Callable
from pathlib import Path
from zipfile import ZipFile

import pytest
from conftest import Tables

from bart_map.feed import read_snapshot


def test_preserve_platforms_service_and_overnight_times(
    tables: Tables, write_feed: Callable[[Tables], Path]
) -> None:
    path = write_feed(tables)
    snapshot = read_snapshot(path)
    assert snapshot["stops"]["A1"]["station"] == "A"
    assert snapshot["trips"][0]["events"] == [
        ["A1", 86340, 86370, True, False],
        ["B1", 86640, 86640, False, True],
    ]
    assert snapshot["calendar"] == tables["calendar.txt"]
    assert snapshot["exceptions"] == tables["calendar_dates.txt"]
    assert snapshot["transfers"] == tables["transfers.txt"]
    assert snapshot["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()


def test_exception_only_feed_and_optional_transfers(
    tables: Tables, write_feed: Callable[[Tables], Path]
) -> None:
    del tables["calendar.txt"]
    del tables["transfers.txt"]
    tables["calendar_dates.txt"][0]["exception_type"] = "1"
    snapshot = read_snapshot(write_feed(tables))
    assert snapshot["startDate"] == snapshot["endDate"] == "20261225"
    assert snapshot["calendar"] == snapshot["transfers"] == []


def test_optional_exceptions_and_unused_entrance(
    tables: Tables, write_feed: Callable[[Tables], Path]
) -> None:
    del tables["calendar_dates.txt"]
    tables["stops.txt"].append(
        {"stop_id": "entrance", "stop_name": "Entrance", "location_type": "2"}
    )
    snapshot = read_snapshot(write_feed(tables))
    assert snapshot["exceptions"] == []
    assert "entrance" not in snapshot["stops"]


@pytest.mark.parametrize(
    ("table", "index", "field", "value", "message"),
    [
        ("agency.txt", 0, "agency_timezone", "UTC", "America/Los_Angeles"),
        ("stops.txt", 2, "parent_station", "missing", "parent station"),
        ("trips.txt", 0, "route_id", "missing", "unknown route"),
        ("trips.txt", 0, "service_id", "missing", "unknown service"),
        ("stop_times.txt", 0, "stop_id", "missing", "Unknown stop"),
        ("stop_times.txt", 0, "arrival_time", "bad", "Invalid GTFS time"),
        ("stop_times.txt", 0, "arrival_time", "48:00:00", "Invalid GTFS time"),
        ("stop_times.txt", 0, "arrival_time", "00:60:00", "Invalid GTFS time"),
        ("stop_times.txt", 0, "arrival_time", "00:00:60", "Invalid GTFS time"),
        ("stop_times.txt", 0, "arrival_time", "24:00:00", "Arrival follows"),
        ("stop_times.txt", 1, "arrival_time", "23:58:00", "must increase"),
        ("stop_times.txt", 0, "pickup_type", "2", "On-demand"),
        ("stop_times.txt", 0, "drop_off_type", "3", "On-demand"),
        ("stop_times.txt", 1, "stop_sequence", "2", "distinct stop sequences"),
        ("stop_times.txt", 0, "trip_id", "missing", "do not match"),
        ("calendar.txt", 0, "start_date", "20270101", "ends before"),
        ("calendar.txt", 0, "monday", "2", "weekday"),
        ("calendar_dates.txt", 0, "exception_type", "3", "add or remove"),
        ("transfers.txt", 0, "from_stop_id", "missing", "unknown stop"),
        ("transfers.txt", 0, "to_stop_id", "B1", "different stations"),
        ("transfers.txt", 0, "transfer_type", "4", "transfer type"),
        ("transfers.txt", 0, "min_transfer_time", "-1", "negative"),
        ("transfers.txt", 0, "to_route_id", "missing", "unknown route"),
        ("transfers.txt", 0, "from_trip_id", "missing", "unknown trip"),
    ],
)
def test_reject_invalid_routing_inputs(
    tables: Tables,
    write_feed: Callable[[Tables], Path],
    table: str,
    index: int,
    field: str,
    value: str,
    message: str,
) -> None:
    tables[table][index][field] = value
    with pytest.raises(ValueError, match=message):
        read_snapshot(write_feed(tables))


@pytest.mark.parametrize("table", ["stops.txt", "trips.txt"])
def test_reject_duplicate_ids(
    tables: Tables, write_feed: Callable[[Tables], Path], table: str
) -> None:
    tables[table].append(tables[table][0].copy())
    with pytest.raises(ValueError, match="Duplicate"):
        read_snapshot(write_feed(tables))


def test_reject_missing_and_malformed_tables(
    tables: Tables, write_feed: Callable[[Tables], Path]
) -> None:
    del tables["routes.txt"]
    with pytest.raises(ValueError, match="Missing GTFS table"):
        read_snapshot(write_feed(tables))
    path = write_feed(tables)
    with ZipFile(path, "a") as archive:
        archive.writestr("routes.txt", "route_id\n1,extra\n")
    with pytest.raises(ValueError, match="Malformed CSV"):
        read_snapshot(path)


def test_reject_empty_archive_and_empty_trips(
    tables: Tables, write_feed: Callable[[Tables], Path]
) -> None:
    path = write_feed({})
    with pytest.raises(ValueError, match="Missing GTFS table"):
        read_snapshot(path)
    tables["trips.txt"] = []
    tables["stop_times.txt"] = []
    with pytest.raises(ValueError, match="no trips"):
        read_snapshot(write_feed(tables))


def test_reject_incomplete_trip(tables: Tables, write_feed: Callable[[Tables], Path]) -> None:
    tables["stop_times.txt"].pop()
    with pytest.raises(ValueError, match="at least two"):
        read_snapshot(write_feed(tables))


def test_reject_frequency_service(tables: Tables, write_feed: Callable[[Tables], Path]) -> None:
    tables["frequencies.txt"] = [{"trip_id": "T", "headway_secs": "300"}]
    with pytest.raises(ValueError, match="Frequency-based"):
        read_snapshot(write_feed(tables))
