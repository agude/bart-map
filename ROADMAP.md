# BART map

Build a static, self-hosted journey map from a local BART GTFS snapshot.
The approved design uses the familiar network layout, all stations, selectable
departures, and minutes after boarding at every destination.

1. Import and validate the schedule, preserving platforms, calendars, and transfer rules.
2. Calculate the next departures and earliest scheduled arrivals after boarding
   a selected train. Include connection waits; exclude the initial wait.
3. Render the complete schematic and a keyboard-accessible station index.
4. Verify routing edge cases, the real snapshot, packaging, and self-hosting commands.

Live predictions and automatic snapshot refresh are outside this version.
