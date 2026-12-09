# BART map: remaining work

The working prototype is complete. Finish the checks below before treating
the site as ready for routine use on a permanent host.

## Implemented

- Repository initialized from `python-template`, with locked tools, CI,
  read-only pre-commit checks, and a local Git history.
- Local GTFS snapshot import, including platforms, service calendars,
  exceptions, pickup/drop-off restrictions, and transfer rules.
- Next three departures and scheduled arrival times after boarding the
  selected train. Connection waits are included; the initial wait is excluded.
- All 50 stations, the revised BART-style schematic, station selection,
  zoom, fit, and scroll-to-pan controls.
- Pacific-time queries, automatic clock updates, a station picker, and a
  complete station index.
- Static-site output, a Caddy example, and build/hosting documentation.

At implementation commit `54bcb9a`, all 57 automated tests passed. The installed
wheel built the initial site successfully. The revised map was inspected in
the live narrow browser panel; zoom, fit, station selection, and departure
recalculation worked, and all 50 station labels were visible without button
overlaps exceeding two pixels. This is not a complete browser or device audit.

## 1. Verify representative journeys against BART

The existing tests prove internal routing behavior. Compare actual results
with BART's published schedules for the same service date and departure.

- Check a direct trip, a cross-line transfer, a trip requiring a reversal,
  and an unreachable destination after the last connection.
- Check weekday, weekend, holiday-exception, and overnight service.
- Check SFO/Millbrae, the OAK connector, and the eBART transfer. Confirm what
  the feed represents as a through trip and what requires changing trains.
- Review the two-minute fallback for transfers without an explicit GTFS rule.
  Keep that assumption visible in the documentation.
- Turn any discrepancies into focused regression cases before fixing them.

**Acceptance:** record the service date, selected departure, expected arrival,
source, and result for each case. Resolve every unexplained discrepancy.

**Files:** `src/bart_map/web/routing.js`, `tests/routing.test.js`, and a short
validation record under `docs/`.

## 2. Finish map usability and accessibility

- Inspect narrow phone, current side-panel, tablet, and full desktop widths,
  including light and dark appearance.
- Check every station name and time for overlap or clipping with long names,
  three-digit durations, transfer marks, and the selected-station highlight.
- Confirm station markers align with the drawn tracks at full size and zoom.
- Check touch selection, keyboard focus, station-index navigation, and panning.
  Preserve a usable station picker when the full-network overview is too small.
- Check zoom limits and fit after resizing. Keep the area being inspected in
  view when zooming rather than unexpectedly moving the map.
- Remove obsolete map styling left from the earlier simplified layout while
  making these changes.

**Acceptance:** the entire network is reachable without clipped controls;
station selection and departure selection work with mouse, touch, and keyboard;
labels are readable at an available zoom level. Record the tested browsers
and viewport sizes.

**Files:** `src/bart_map/web/map.js`, `styles.css`, `network.json`, and `index.html`.

## 3. Add browser regression coverage and finish error states

- Add browser smoke tests for loading the real built site, choosing a station,
  choosing another departure, and updating map times.
- Cover zoom/fit, the mobile picker, the station index, and bookmarked stations.
- Exercise a missing or malformed schedule, an expired snapshot, no upcoming
  departures, and a return from a fixed query time to **Now**.
- Ensure errors replace loading placeholders and leave a clear recovery action.
- Show snapshot coverage and freshness on narrow screens as well as desktop;
  the current narrow layout hides the header's snapshot status.
- Integrate browser tests through `just` and CI with locked tooling. Keep the
  production site free of external runtime dependencies.

**Acceptance:** browser tests detect broken selection/recalculation and failed
loading. Every empty or error state explains the condition and how to recover.
Run `just check package-check` after the changes.

**Files:** `src/bart_map/web/app.js`, `index.html`, `styles.css`, browser tests,
`justfile`, and `.github/workflows/ci.yml`.

## 4. Validate the snapshot replacement procedure

Manual replacement is already documented. Exercise the complete procedure
before relying on it operationally.

- Download a candidate ZIP explicitly and retain its retrieval date and hash.
- Build and validate it separately from the currently deployed site.
- Verify that calendar coverage, station completeness, and routing still pass.
- Check expired-date behavior and the failure for an unknown station layout.
- Deploy the complete output together and verify cache revalidation. Retain
  the prior output so a bad snapshot can be rolled back.
- Document the verified replacement and rollback commands for the chosen host.

**Acceptance:** a replacement appears in the browser without mixed old/new
assets, and restoring the previous build restores its schedule and map.

**Files:** `data/README.md`, `README.md`, and host-specific deployment instructions.

## 5. Deploy to the permanent host

Depends on steps 1–4. The current localhost preview is temporary.

- Establish the destination host, LAN-only or domain access, and existing
  web server/reverse proxy. These deployment inputs are not selected yet.
- Build `site/`, install it on that host, and configure static serving and
  cache revalidation. Configure HTTPS if using a domain.
- Open the deployed URL from a second device and check station/departure
  selection, asset paths, timezone behavior, and snapshot status.
- Record the destination, update command, rollback command, and log location.
- Select a remote repository destination if the code is to be published or
  backed up there; no Git remote is configured yet.

**Acceptance:** the permanent URL works from the intended devices and the
documented update and rollback procedures succeed.

## Scope boundary

Live predictions, service alerts, automatic snapshot downloads, and scheduled
refresh jobs are not part of this version. They require a separate scope decision.
