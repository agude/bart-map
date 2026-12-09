/** Timetable routing. All timestamps are epoch milliseconds; GTFS times are seconds. */
export const HORIZON_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_TRANSFER_SECONDS = 120;

export function localInputValue(timestamp, timezone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(timestamp).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function parseLocalTime(value, timezone) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Choose a date and time.');
  const wallTime = Date.parse(value + ':00Z');
  let timestamp = wallTime;
  for (let iteration = 0; iteration < 3; iteration++) {
    const formatted = Date.parse(localInputValue(timestamp, timezone) + ':00Z');
    timestamp += wallTime - formatted;
  }
  if (!Number.isFinite(timestamp) || localInputValue(timestamp, timezone) !== value) {
    throw new Error('This local time does not exist. Choose a time after the daylight-saving change.');
  }
  return timestamp;
}

export function dateOffset(date, days) {
  const timestamp = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)) + days);
  return new Date(timestamp).toISOString().slice(0, 10).replaceAll('-', '');
}

export function activeServices(snapshot, date) {
  const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][
    new Date(dateOffset(date, 0).replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') + 'T12:00:00Z').getUTCDay()
  ];
  const active = new Set(snapshot.calendar.filter(row =>
    row.start_date <= date && date <= row.end_date && row[weekday] === '1'
  ).map(row => row.service_id));
  for (const exception of snapshot.exceptions) {
    if (exception.date !== date) continue;
    if (exception.exception_type === '1') active.add(exception.service_id);
    else active.delete(exception.service_id);
  }
  return active;
}

export function serviceDayStart(date, timezone) {
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  // GTFS defines times relative to local noon minus twelve hours, including DST days.
  return parseLocalTime(iso + 'T12:00', timezone) - 12 * 60 * 60 * 1000;
}

export function prepareSchedule(snapshot, timestamp) {
  const date = localInputValue(timestamp, snapshot.timezone).slice(0, 10).replaceAll('-', '');
  const connections = [];
  const departures = new Map(snapshot.stations.map(station => [station.id, []]));
  for (const offset of [-1, 0, 1]) {
    const serviceDate = dateOffset(date, offset);
    const active = activeServices(snapshot, serviceDate);
    const start = serviceDayStart(serviceDate, snapshot.timezone);
    for (const source of snapshot.trips) {
      if (!active.has(source.service)) continue;
      if (start + source.events.at(-1)[1] * 1000 < timestamp ||
          start + source.events[0][2] * 1000 > timestamp + 2 * HORIZON_MS) continue;
      const trip = {
        ...source, key: `${serviceDate}:${source.id}`,
        events: source.events.map(([stop, arrival, departure, pickup, dropoff]) => ({
          stop, station: snapshot.stops[stop].station,
          arrival: start + arrival * 1000, departure: start + departure * 1000, pickup, dropoff,
        })),
      };
      trip.events.slice(0, -1).forEach((event, index) => {
        const connection = {trip, index, from: event, to: trip.events[index + 1]};
        connections.push(connection);
        if (event.pickup) departures.get(event.station).push({trip, index, event});
      });
    }
  }
  connections.sort((a, b) => a.from.departure - b.from.departure || a.index - b.index);
  for (const values of departures.values()) {
    values.sort((a, b) => a.event.departure - b.event.departure || a.trip.key.localeCompare(b.trip.key));
  }
  return {connections, departures, timestamp};
}

export function nextDepartures(schedule, station, timestamp, limit = 3) {
  return (schedule.departures.get(station) ?? []).filter(departure =>
    departure.event.departure >= timestamp && departure.event.departure <= timestamp + HORIZON_MS
  ).slice(0, limit);
}

export function transferSeconds(snapshot, arrival, departure) {
  const sourceStation = snapshot.stops[arrival.stop].station;
  const targetStation = departure.event.station;
  if (sourceStation !== targetStation) return Infinity;
  let specificity = -1;
  let duration = DEFAULT_TRANSFER_SECONDS;
  for (const rule of snapshot.transfers) {
    if (rule.from_stop_id !== arrival.stop && rule.from_stop_id !== sourceStation) continue;
    if (rule.to_stop_id !== departure.event.stop && rule.to_stop_id !== targetStation) continue;
    if (rule.from_route_id && rule.from_route_id !== arrival.trip.route) continue;
    if (rule.to_route_id && rule.to_route_id !== departure.trip.route) continue;
    if (rule.from_trip_id && rule.from_trip_id !== arrival.trip.id) continue;
    if (rule.to_trip_id && rule.to_trip_id !== departure.trip.id) continue;
    const score = (rule.from_trip_id ? 16 : 0) + (rule.to_trip_id ? 16 : 0) +
      (rule.from_route_id ? 4 : 0) + (rule.to_route_id ? 4 : 0) +
      (rule.from_stop_id === arrival.stop ? 1 : 0) + (rule.to_stop_id === departure.event.stop ? 1 : 0);
    if (score < specificity) continue;
    const seconds = rule.transfer_type === '3' ? Infinity :
      rule.transfer_type === '0' ? DEFAULT_TRANSFER_SECONDS : Number(rule.min_transfer_time || 0);
    duration = score === specificity ? Math.max(duration, seconds) : seconds;
    specificity = score;
  }
  return duration;
}

export function earliestArrivals(snapshot, schedule, selected) {
  const start = selected.event.departure;
  const end = start + HORIZON_MS;
  const arrivals = new Map();
  const labels = new Map();
  const boarded = new Map([[selected.trip.key, new Map([[selected.index, 0]])]]);
  arrivals.set(selected.event.station, {arrival: start, minutes: 0, transfers: 0});
  let index = 0;
  while (index < schedule.connections.length) {
    const time = schedule.connections[index].from.departure;
    let boundary = index + 1;
    while (boundary < schedule.connections.length && schedule.connections[boundary].from.departure === time) boundary++;
    if (time >= start && time <= end) {
      // Zero-minute timed transfers must work regardless of connection order in the feed.
      let changed;
      do {
        changed = false;
        for (const connection of schedule.connections.slice(index, boundary)) {
          changed = scanConnection(connection) || changed;
        }
      } while (changed);
    }
    index = boundary;
  }
  return arrivals;

  function scanConnection(connection) {
    const {trip, from, to} = connection;
    if (to.arrival > end) return false;
    const boardings = boarded.get(trip.key) ?? new Map();
    let count = Infinity;
    for (const [boardingIndex, transfers] of boardings) {
      if (boardingIndex <= connection.index) count = Math.min(count, transfers);
    }
    if (from.pickup) {
      const departure = {trip, event: from};
      for (const arrival of (labels.get(from.station) ?? new Map()).values()) {
        if (arrival.arrival + transferSeconds(snapshot, arrival, departure) * 1000 <= from.departure) {
          count = Math.min(count, arrival.transfers + 1);
        }
      }
    }
    if (!Number.isFinite(count)) return false;
    let changed = false;
    if (count < (boardings.get(connection.index) ?? Infinity)) {
      boardings.set(connection.index, count);
      boarded.set(trip.key, boardings);
      changed = true;
    }
    if (!to.dropoff) return changed;
    const label = {stop: to.stop, trip, arrival: to.arrival, transfers: count};
    const key = `${to.stop}:${trip.key}`;
    if (!labels.has(to.station)) labels.set(to.station, new Map());
    const stationLabels = labels.get(to.station);
    const prior = stationLabels.get(key);
    if (!prior || label.arrival < prior.arrival || label.arrival === prior.arrival && count < prior.transfers) {
      stationLabels.set(key, label);
      changed = true;
    }
    const best = arrivals.get(to.station);
    if (!best || to.arrival < best.arrival || to.arrival === best.arrival && count < best.transfers) {
      arrivals.set(to.station, {arrival: to.arrival, minutes: Math.ceil((to.arrival - start) / 60000), transfers: count});
    }
    return changed;
  }
}
