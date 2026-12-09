"""Convert a local GTFS archive into the browser's schedule contract."""

import csv
import hashlib
import io
from collections import defaultdict
from datetime import UTC, date, datetime
from itertools import pairwise
from pathlib import Path
from typing import Any
from zipfile import ZipFile

SOURCE_URL = "https://www.bart.gov/dev/schedules/google_transit.zip"


def read_snapshot(path: Path) -> dict[str, Any]:
    """Read a fixed-time BART GTFS snapshot without contacting any service.

    Platform IDs and route/trip-specific transfer rules remain intact. Parent
    stations are display destinations; routing uses the individual platforms.
    """
    with ZipFile(path) as archive:
        if "frequencies.txt" in archive.namelist() and _rows(archive, "frequencies.txt"):
            raise ValueError("Frequency-based trips are unsupported; use a fixed-time BART feed")
        stations, stops = _read_stops(archive)
        routes = _rows(archive, "routes.txt")
        trips = _read_trips(archive, stops)
        calendar = _rows(archive, "calendar.txt", optional=True)
        exceptions = _rows(archive, "calendar_dates.txt", optional=True)
        transfers = _rows(archive, "transfers.txt", optional=True)
        agencies = _rows(archive, "agency.txt")
        _validate_services(trips, calendar, exceptions)
        _validate_transfers(transfers, stops, routes, trips)
    if not stations or not routes or not agencies:
        raise ValueError("The feed must contain stations, routes, and an agency")
    if {row["agency_timezone"] for row in agencies} != {"America/Los_Angeles"}:
        raise ValueError("Expected a BART feed in America/Los_Angeles")
    route_ids = {row["route_id"] for row in routes}
    if any(trip["route"] not in route_ids for trip in trips):
        raise ValueError("A trip references an unknown route")
    dates = [row[key] for row in calendar for key in ("start_date", "end_date")]
    dates.extend(row["date"] for row in exceptions if row["exception_type"] == "1")
    if not dates:
        raise ValueError("The feed has no service dates")
    # BART's feed_info dates can lag the actual calendar. Use the calendar.
    return {
        "schema": 1,
        "source": SOURCE_URL,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        "builtAt": datetime.now(UTC).isoformat(),
        "timezone": "America/Los_Angeles",
        "startDate": min(dates),
        "endDate": max(dates),
        "stations": stations,
        "stops": stops,
        "routes": {row["route_id"]: row for row in routes},
        "trips": trips,
        "calendar": calendar,
        "exceptions": exceptions,
        "transfers": transfers,
    }


def _rows(archive: ZipFile, name: str, *, optional: bool = False) -> list[dict[str, str]]:
    if name not in archive.namelist():
        if optional:
            return []
        raise ValueError(f"Missing GTFS table: {name}")
    with archive.open(name) as source:
        rows = list(csv.DictReader(io.TextIOWrapper(source, encoding="utf-8-sig")))
    if any(None in row or None in row.values() for row in rows):
        raise ValueError(f"Malformed CSV row in {name}")
    return rows


def _read_stops(archive: ZipFile) -> tuple[list[dict[str, str]], dict[str, dict[str, str]]]:
    rows = _rows(archive, "stops.txt")
    if len({row["stop_id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate stop ID")
    stations = [
        {"id": row["stop_id"], "name": row["stop_name"]}
        for row in rows
        if row.get("location_type") == "1"
    ]
    station_ids = {row["id"] for row in stations}
    stops = {}
    for row in rows:
        if row.get("location_type", "0") not in ("", "0", "1"):
            continue
        parent = row.get("parent_station") or row["stop_id"]
        if parent not in station_ids:
            raise ValueError(f"Stop {row['stop_id']} has no known parent station")
        stops[row["stop_id"]] = {
            "station": parent,
            "platform": row.get("platform_code", ""),
        }
    return stations, stops


def _read_trips(archive: ZipFile, stops: dict[str, dict[str, str]]) -> list[dict[str, Any]]:
    rows = _rows(archive, "trips.txt")
    if len({row["trip_id"] for row in rows}) != len(rows):
        raise ValueError("Duplicate trip ID")
    events: dict[str, list[tuple[int, list[Any]]]] = defaultdict(list)
    for row in _rows(archive, "stop_times.txt"):
        if row["stop_id"] not in stops:
            raise ValueError(f"Unknown stop in stop_times: {row['stop_id']}")
        arrival = _seconds(row["arrival_time"])
        departure = _seconds(row["departure_time"])
        if arrival > departure:
            raise ValueError("Arrival follows departure at a stop")
        pickup, dropoff = row.get("pickup_type", ""), row.get("drop_off_type", "")
        if pickup not in ("", "0", "1") or dropoff not in ("", "0", "1"):
            raise ValueError("On-demand pickup/drop-off is unsupported")
        events[row["trip_id"]].append(
            (
                int(row["stop_sequence"]),
                [row["stop_id"], arrival, departure, pickup != "1", dropoff != "1"],
            )
        )
    if set(events) != {row["trip_id"] for row in rows}:
        raise ValueError("Trips and stop_times do not match")
    trips = []
    for row in rows:
        ordered = sorted(events[row["trip_id"]])
        if len(ordered) < 2 or len({sequence for sequence, _ in ordered}) != len(ordered):
            raise ValueError("A trip needs at least two distinct stop sequences")
        trip_events = [event for _, event in ordered]
        if any(previous[2] > following[1] for previous, following in pairwise(trip_events)):
            raise ValueError("Trip times must increase along the stop sequence")
        trips.append(
            {
                "id": row["trip_id"],
                "route": row["route_id"],
                "service": row["service_id"],
                "headsign": row.get("trip_headsign", ""),
                "events": trip_events,
            }
        )
    if not trips:
        raise ValueError("The feed has no trips")
    return trips


def _seconds(value: str) -> int:
    parts = value.split(":")
    if len(parts) != 3 or not all(part.isdigit() for part in parts):
        raise ValueError(f"Invalid GTFS time: {value!r}")
    hours, minutes, seconds = map(int, parts)
    if hours > 47 or minutes > 59 or seconds > 59:
        raise ValueError(f"Invalid GTFS time: {value!r}")
    return hours * 3600 + minutes * 60 + seconds


def _validate_services(
    trips: list[dict[str, Any]],
    calendar: list[dict[str, str]],
    exceptions: list[dict[str, str]],
) -> None:
    service_ids = {row["service_id"] for row in calendar + exceptions}
    if any(trip["service"] not in service_ids for trip in trips):
        raise ValueError("A trip references an unknown service calendar")
    for row in calendar:
        for key in ("start_date", "end_date"):
            datetime.strptime(row[key], "%Y%m%d")
        if row["start_date"] > row["end_date"]:
            raise ValueError("Service calendar ends before it starts")
        for day in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"):
            if row[day] not in ("0", "1"):
                raise ValueError("Calendar weekday must be 0 or 1")
    for row in exceptions:
        date.fromisoformat(f"{row['date'][:4]}-{row['date'][4:6]}-{row['date'][6:]}")
        if row["exception_type"] not in ("1", "2"):
            raise ValueError("Calendar exception must add or remove service")


def _validate_transfers(
    transfers: list[dict[str, str]],
    stops: dict[str, dict[str, str]],
    routes: list[dict[str, str]],
    trips: list[dict[str, Any]],
) -> None:
    route_ids = {row["route_id"] for row in routes}
    trip_ids = {trip["id"] for trip in trips}
    for row in transfers:
        if row["from_stop_id"] not in stops or row["to_stop_id"] not in stops:
            raise ValueError("Transfer references an unknown stop")
        if stops[row["from_stop_id"]]["station"] != stops[row["to_stop_id"]]["station"]:
            raise ValueError("Transfers between different stations are unsupported")
        if row["transfer_type"] not in ("0", "1", "2", "3"):
            raise ValueError("Unsupported transfer type")
        if int(row.get("min_transfer_time") or 0) < 0:
            raise ValueError("Transfer time cannot be negative")
        for side in ("from", "to"):
            if row.get(f"{side}_route_id") and row[f"{side}_route_id"] not in route_ids:
                raise ValueError("Transfer references an unknown route")
            if row.get(f"{side}_trip_id") and row[f"{side}_trip_id"] not in trip_ids:
                raise ValueError("Transfer references an unknown trip")
