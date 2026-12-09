# BART / from here

A self-hosted BART map built from a downloaded schedule snapshot. Select a
station, choose one of its next three trains, and see the scheduled minutes
to every other station after boarding that train.

The original schematic follows the familiar network layout and includes all
50 stations, the six route colors, and the Pittsburg transfer platform.
The map follows the reference's rounded bends, parallel tracks, branch
positions, and schematic Bay shoreline. Station labels stay visible in
narrow panels. Use **+** and **−** to zoom, scroll the enlarged map to pan,
and select **Fit** to see the whole network. The mobile view also provides
a station picker and a complete station index.

## Run locally

Requires [uv](https://docs.astral.sh/uv/) 0.13 or newer and
[just](https://just.systems/). Python and the test-only Node runtime come
from the locked environment; npm is not required.

```sh
just sync
just hooks-install
just serve
```

Open <http://127.0.0.1:8000>. The server binds only to localhost.
Use `just serve 8080` for another port. A station can be bookmarked, for
example `http://127.0.0.1:8000/#MCAR`.

## Self-host

```sh
just site
```

Serve the contents of `site/` with any static HTTP server. There is no
application server, database, API key, CDN, or runtime request to BART.
Relative asset paths also work when hosted in a subdirectory. Opening
`index.html` directly as a local file does not work; use HTTP.

For Caddy, copy `site/` to `/srv/bart-map` and use
[deploy/Caddyfile](deploy/Caddyfile), which listens on port 8080. Configure
your domain and HTTPS in your existing web server or reverse proxy.

## Interpret the times

- The departure cards show how long you wait before boarding. Map numbers
  exclude that initial wait.
- Map numbers include scheduled riding time and waits for later trains.
  `†` means the journey changes trains. `—` means no scheduled journey is
  reachable within six hours of boarding.
- Routing must board the selected train first. Changing the departure
  recalculates every destination.
- Platform, route, and trip-specific GTFS transfer rules take precedence.
  Where no rule exists, allow two minutes to change trains. This is a
  planning assumption, not a measured walking time.
- The clock and date picker use Pacific time regardless of the browser's
  timezone. The default view updates every 30 seconds; choosing a date/time
  freezes the query until **Now** is selected.
- These are scheduled times, not live predictions. Delays, cancellations,
  and unscheduled closures are unavailable. Scheduled bus bridges in the
  feed can be used for journeys; the schematic shows the rail network.
- The eBART transfer platform is drawn for orientation. Through trips are
  represented as published in the feed; the app does not invent an extra
  transfer or wait where BART publishes a continuous trip.

## Replace the snapshot

The repository includes an unmodified GTFS ZIP downloaded on 2026-12-08.
Its provenance and license are in [data/README.md](data/README.md).
The builder reads local files and never downloads data.

Download a new snapshot explicitly:

```sh
curl --fail --location https://www.bart.gov/dev/schedules/google_transit.zip --output /tmp/bart-new.zip
just site /tmp/bart-new.zip
```

Deploy the entire rebuilt `site/` together. Configure your host to revalidate
`schedule.json` and the app assets rather than caching them indefinitely.
The page displays schedule coverage and warns when the chosen date is
outside it. Coverage comes from service calendars because BART's
`feed_info.txt` dates can lag those calendars.

The builder fails if the feed adds or removes a station relative to
`src/bart_map/web/network.json`. Update that schematic deliberately rather
than dropping unknown stations. The importer accepts fixed-time trips and
same-station transfers; unsupported frequency-based, on-demand, or
inter-station walking services fail explicitly.

## Development

Created with `python-template/scripts/init --no-publish`.
The Python package supports 3.11 and newer; `.python-version` selects 3.15.

```sh
just format        # Format Python and apply safe lint fixes.
just check         # Static checks, strict typing, Python and browser-routing tests.
just package-check # Build and install the wheel in an isolated environment.
```

`just test` builds the bundled real snapshot before testing routing from
every station. Small synthetic timetables guard transfer waits and
restrictions, service exceptions, overnight and DST times, selected-train
constraints, and same-timestamp connections. Generated timetables are also
checked against an exhaustive event-graph reference.

Browser code uses native modules in `src/bart_map/web/`. `routing.js` is
independent of the DOM; `map.js` renders the network; `app.js` coordinates
selection and the clock. No bundler or npm dependencies are needed.

## License

Project code and the original schematic: [CC0 1.0 Universal](LICENSE.md).
BART retains ownership of its schedule data, distributed under its
[Developer License Agreement](https://www.bart.gov/schedules/developers/developer-license-agreement).
This project is independent of BART and uses no official logo or map asset.
