"""Small external GTFS inputs, independent of the production parser."""

import csv
import io
from collections.abc import Callable
from pathlib import Path
from typing import Any
from zipfile import ZipFile

import pytest

Tables = dict[str, list[dict[str, Any]]]


@pytest.fixture
def tables() -> Tables:
    return {
        "agency.txt": [{"agency_timezone": "America/Los_Angeles"}],
        "stops.txt": [
            {"stop_id": "A", "stop_name": "Alpha", "location_type": "1", "parent_station": ""},
            {"stop_id": "B", "stop_name": "Beta", "location_type": "1", "parent_station": ""},
            {"stop_id": "A1", "stop_name": "Alpha", "location_type": "0", "parent_station": "A"},
            {"stop_id": "B1", "stop_name": "Beta", "location_type": "0", "parent_station": "B"},
        ],
        "routes.txt": [{"route_id": "R", "route_short_name": "Red"}],
        "trips.txt": [{"trip_id": "T", "route_id": "R", "service_id": "S"}],
        "stop_times.txt": [
            {
                "trip_id": "T",
                "stop_id": "A1",
                "stop_sequence": "2",
                "arrival_time": "23:59:00",
                "departure_time": "23:59:30",
                "pickup_type": "0",
                "drop_off_type": "1",
            },
            {
                "trip_id": "T",
                "stop_id": "B1",
                "stop_sequence": "9",
                "arrival_time": "24:04:00",
                "departure_time": "24:04:00",
                "pickup_type": "1",
                "drop_off_type": "0",
            },
        ],
        "calendar.txt": [
            {
                "service_id": "S",
                "start_date": "20260101",
                "end_date": "20261231",
                **dict.fromkeys(
                    ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
                    "1",
                ),
            }
        ],
        "calendar_dates.txt": [{"service_id": "S", "date": "20261225", "exception_type": "2"}],
        "transfers.txt": [
            {
                "from_stop_id": "A1",
                "to_stop_id": "A1",
                "transfer_type": "2",
                "min_transfer_time": "30",
                "from_route_id": "R",
                "to_route_id": "R",
                "from_trip_id": "T",
                "to_trip_id": "T",
            }
        ],
    }


@pytest.fixture
def write_feed(tmp_path: Path) -> Callable[[Tables], Path]:
    def write(tables: Tables) -> Path:
        path = tmp_path / "feed.zip"
        with ZipFile(path, "w") as archive:
            for name, rows in tables.items():
                output = io.StringIO()
                fields = list(dict.fromkeys(key for row in rows for key in row)) or ["empty"]
                writer = csv.DictWriter(output, fieldnames=fields)
                writer.writeheader()
                writer.writerows(rows)
                archive.writestr(name, output.getvalue())
        return path

    return write
