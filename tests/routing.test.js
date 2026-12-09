import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {activeServices, dateOffset, earliestArrivals, localInputValue, nextDepartures,
  parseLocalTime, prepareSchedule, serviceDayStart, transferSeconds} from '../src/bart_map/web/routing.js';

const DATE = '20261208';
const TZ = 'America/Los_Angeles';
const time = value => parseLocalTime('2026-12-08T' + value, TZ);
function trip(id, route, points) {
  return {id, route, service: 'S', headsign: '', events: points.map(([stop, minute, flags = {}]) =>
    [stop, 8 * 3600 + minute * 60, 8 * 3600 + minute * 60, flags.pickup !== false, flags.dropoff !== false])};
}
function fixture(trips, transfers = []) {
  return {
    timezone: TZ, stations: ['A', 'B', 'C', 'D', 'E'].map(id => ({id, name: id})),
    stops: Object.fromEntries(['A1', 'B1', 'B2', 'C1', 'D1', 'E1'].map(stop => [stop, {station: stop[0]}])),
    trips, transfers, exceptions: [], calendar: [{service_id: 'S', start_date: '20260101', end_date: '20261231',
      ...Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(day => [day, '1']))}],
  };
}
function journeys(snapshot, at = time('07:59'), station = 'A', choice = 0) {
  const schedule = prepareSchedule(snapshot, at);
  const selected = nextDepartures(schedule, station, at)[choice];
  assert.ok(selected, 'fixture has a selectable departure');
  return earliestArrivals(snapshot, schedule, selected);
}

test('include scheduled connection wait and exclude initial boarding wait', () => {
  const data = fixture([trip('first', 'R', [['A1', 0], ['B1', 5]]), trip('connection', 'G', [['B2', 10], ['C1', 18]])]);
  const result = journeys(data);
  assert.deepEqual(result.get('A'), {arrival: time('08:00'), minutes: 0, transfers: 0});
  assert.equal(result.get('B').minutes, 5);
  assert.equal(result.get('C').minutes, 18);
  assert.equal(result.get('C').transfers, 1);
  assert.equal(result.has('E'), false);
});

test('catch the selected train before considering other trains at the origin', () => {
  const data = fixture([
    trip('selected', 'R', [['A1', 0], ['B1', 5]]),
    trip('other', 'G', [['A1', 1], ['C1', 2]]),
  ]);
  const result = journeys(data);
  assert.equal(result.has('C'), false);
  assert.equal(journeys(data, time('07:59'), 'A', 1).get('C').minutes, 1);
});

test('miss a connection shorter than the platform change buffer', () => {
  const data = fixture([
    trip('first', 'R', [['A1', 0], ['B1', 5]]),
    trip('missed', 'G', [['B2', 6], ['C1', 8]]),
    trip('next', 'G', [['B2', 12], ['C1', 16]]),
  ]);
  assert.equal(journeys(data).get('C').minutes, 16);
});

test('honor explicit zero-time connections independent of connection ordering', () => {
  const data = fixture([
    trip('connecting', 'G', [['B2', 5], ['C1', 5]]),
    trip('selected', 'R', [['A1', 0], ['D1', 2], ['B1', 5]]),
    trip('second-connection', 'B', [['C1', 5], ['E1', 7]]),
  ], [
    {from_stop_id: 'B1', to_stop_id: 'B2', transfer_type: '2', min_transfer_time: '0'},
    {from_stop_id: 'C1', to_stop_id: 'C1', transfer_type: '2', min_transfer_time: '0'},
  ]);
  const result = journeys(data);
  assert.equal(result.get('C').minutes, 5);
  assert.equal(result.get('E').minutes, 7);
  assert.equal(result.get('E').transfers, 2);
});

test('stay on the same train through zero dwell and no-pickup stops', () => {
  const data = fixture([trip('through', 'R', [['A1', 0], ['B1', 3, {pickup: false, dropoff: false}], ['C1', 6]])]);
  const result = journeys(data);
  assert.equal(result.has('B'), false);
  assert.equal(result.get('C').minutes, 6);
  assert.equal(result.get('C').transfers, 0);
  assert.deepEqual(nextDepartures(prepareSchedule(data, time('08:00')), 'B', time('08:00')), []);
});

test('do not ride backwards into an earlier portion of the selected train', () => {
  const data = fixture([trip('through', 'R', [['A1', 0], ['B1', 5], ['C1', 10]])]);
  const result = journeys(data, time('08:01'), 'B');
  assert.equal(result.has('A'), false);
  assert.equal(result.get('C').minutes, 5);
});

test('specific route/trip transfer rules override general rules', () => {
  const data = fixture([], [
    {from_stop_id: 'B', to_stop_id: 'B', transfer_type: '2', min_transfer_time: '240'},
    {from_stop_id: 'B1', to_stop_id: 'B2', transfer_type: '3', from_route_id: 'R', to_route_id: 'G'},
    {from_stop_id: 'B1', to_stop_id: 'B2', transfer_type: '2', min_transfer_time: '30', from_trip_id: 'first', to_trip_id: 'second'},
  ]);
  const arrival = {stop: 'B1', trip: {id: 'first', route: 'R'}};
  const departure = {event: {stop: 'B2', station: 'B'}, trip: {id: 'second', route: 'G'}};
  assert.equal(transferSeconds(data, arrival, departure), 30);
  departure.trip.id = 'other';
  assert.equal(transferSeconds(data, arrival, departure), Infinity);
  departure.trip.route = 'B';
  assert.equal(transferSeconds(data, arrival, departure), 240);
  departure.event = {stop: 'C1', station: 'C'};
  assert.equal(transferSeconds(data, arrival, departure), Infinity);
});

test('prohibited connections never become reachable', () => {
  const data = fixture([
    trip('first', 'R', [['A1', 0], ['B1', 5]]),
    trip('blocked', 'G', [['B2', 15], ['C1', 20]]),
  ], [{from_stop_id: 'B1', to_stop_id: 'B2', transfer_type: '3'}]);
  assert.equal(journeys(data).has('C'), false);
});

test('service exceptions add and remove service on the correct date', () => {
  const data = fixture([]);
  data.exceptions.push({service_id: 'S', date: DATE, exception_type: '2'});
  data.exceptions.push({service_id: 'holiday', date: DATE, exception_type: '1'});
  assert.deepEqual([...activeServices(data, DATE)], ['holiday']);
  assert.deepEqual([...activeServices(data, dateOffset(DATE, 1))], ['S']);
  assert.equal(activeServices(data, '20270101').size, 0);
});

test('previous service day trips after 24:00 remain available after midnight', () => {
  const data = fixture([trip('overnight', 'R', [['A1', 16 * 60 + 5], ['B1', 16 * 60 + 12]])]);
  const at = parseLocalTime('2026-12-09T00:01', TZ);
  const result = journeys(data, at);
  assert.equal(result.get('B').arrival, parseLocalTime('2026-12-09T00:12', TZ));
  assert.equal(result.get('B').minutes, 7);
});

test('next service day connections remain reachable across midnight', () => {
  const first = trip('late', 'R', [['A1', 15 * 60 + 55], ['B1', 16 * 60 + 1]]);
  const second = trip('early', 'G', [['B2', -8 * 60 + 6], ['C1', -8 * 60 + 15]]);
  const data = fixture([first, second]);
  const result = journeys(data, time('23:54'));
  assert.equal(result.get('C').arrival, parseLocalTime('2026-12-09T00:15', TZ));
  assert.equal(result.get('C').minutes, 20);
});

test('include connections beyond six hours from now for a later selected departure', () => {
  const data = fixture([
    trip('selected', 'R', [['A1', 5 * 60], ['B1', 5 * 60 + 10]]),
    trip('later', 'G', [['B2', 6 * 60 + 5], ['C1', 6 * 60 + 20]]),
  ]);
  assert.equal(journeys(data, time('08:00')).get('C').minutes, 80);
});

test('cut off journeys six hours after boarding', () => {
  const data = fixture([trip('long', 'R', [['A1', 0], ['B1', 360], ['C1', 361]])]);
  const result = journeys(data);
  assert.equal(result.get('B').minutes, 360);
  assert.equal(result.has('C'), false);
});

test('convert Pacific local times independently of the machine timezone', () => {
  assert.equal(time('08:00'), Date.parse('2026-12-08T16:00:00Z'));
  assert.equal(localInputValue(time('08:00'), TZ), '2026-12-08T08:00');
  assert.throws(() => parseLocalTime('invalid', TZ));
  assert.throws(() => parseLocalTime('2026-03-08T02:30', TZ));
  assert.equal(serviceDayStart('20260308', TZ), Date.parse('2026-03-08T07:00:00Z'));
});

test('branching and cycles do not hide a reachable station', () => {
  const data = fixture([
    trip('selected', 'R', [['A1', 0], ['B1', 5]]),
    trip('dead-end', 'G', [['B1', 8], ['C1', 10], ['B1', 12]]),
    trip('branch', 'B', [['B2', 9], ['D1', 11], ['E1', 13]]),
  ]);
  assert.equal(journeys(data).get('E').minutes, 13);
});

test('match an exhaustive event-graph reference on generated branching timetables', () => {
  let seed = 773;
  const random = maximum => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % maximum; };
  for (let sample = 0; sample < 50; sample++) {
    const trips = [trip('selected', 'R', [['A1', 0], ['B1', 5]])];
    for (let index = 0; index < 12; index++) {
      let minute = 5 + random(12);
      const points = [];
      for (let stop = 0; stop < 2 + random(4); stop++) {
        points.push([['A1', 'B1', 'C1', 'D1', 'E1'][random(5)], minute]);
        minute += 1 + random(8);
      }
      trips.push(trip('T' + index, 'route' + index, points));
    }
    const expected = new Map([['A', 0]]);
    const queue = [{trip: trips[0], index: 1}];
    const visited = new Set();
    while (queue.length) {
      const current = queue.shift();
      const key = current.trip.id + ':' + current.index;
      if (visited.has(key)) continue;
      visited.add(key);
      const event = current.trip.events[current.index];
      const station = event[0][0];
      const minute = (event[1] - 8 * 3600) / 60;
      expected.set(station, Math.min(expected.get(station) ?? Infinity, minute));
      if (current.index + 1 < current.trip.events.length) queue.push({trip: current.trip, index: current.index + 1});
      for (const candidate of trips) {
        candidate.events.slice(0, -1).forEach((boarding, index) => {
          if (boarding[0][0] === station && boarding[2] >= event[1] + 120) queue.push({trip: candidate, index: index + 1});
        });
      }
    }
    const actual = new Map([...journeys(fixture(trips))].map(([id, arrival]) => [id, arrival.minutes]));
    assert.deepEqual([...actual].sort(), [...expected].sort(), 'generated sample ' + sample);
  }
});

test('real snapshot routes from every station without inventing or omitting destinations', {timeout: 30000}, () => {
  const data = JSON.parse(fs.readFileSync(new URL('../site/schedule.json', import.meta.url)));
  const at = time('17:00');
  const schedule = prepareSchedule(data, at);
  assert.equal(data.stations.length, 50);
  for (const station of data.stations) {
    const train = nextDepartures(schedule, station.id, at)[0];
    assert.ok(train, station.name + ' has departures');
    const arrivals = earliestArrivals(data, schedule, train);
    assert.equal(arrivals.get(station.id).minutes, 0);
    assert.ok(arrivals.size > 1);
    for (const [id, arrival] of arrivals) {
      assert.ok(data.stations.some(candidate => candidate.id === id));
      assert.ok(arrival.minutes >= 0 && arrival.minutes <= 360);
    }
  }
});
