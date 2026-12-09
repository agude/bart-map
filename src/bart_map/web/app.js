import {createMap} from './map.js';
import {earliestArrivals, localInputValue, nextDepartures, parseLocalTime, prepareSchedule} from './routing.js';

const elements = Object.fromEntries([
  'origin-name', 'departures', 'departure-time', 'now', 'clock-mode',
  'selected-train', 'message', 'snapshot-status',
].map(id => [id, document.getElementById(id)]));

start().catch(error => showMessage(`Could not load the schedule: ${error.message}. Check that schedule.json and network.json are served alongside this page.`, true));

async function start() {
  const [snapshot, network] = await Promise.all(['schedule.json', 'network.json'].map(async path => {
    const response = await fetch(path, {cache: 'no-cache'});
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  }));
  if (snapshot.schema !== 1) throw new Error('Unsupported schedule format');
  const stationNames = new Map(snapshot.stations.map(station => [station.id, station.name]));
  let origin = stationNames.has(location.hash.slice(1)) ? location.hash.slice(1) : 'MCAR';
  let followingClock = true;
  let timestamp = Date.now();
  let selectedKey = null;
  const map = createMap(snapshot, network, id => {
    origin = id; selectedKey = null;
    history.replaceState(null, '', '#' + id);
    render();
  });
  let schedule = prepareSchedule(snapshot, timestamp);
  const clock = new Intl.DateTimeFormat('en-US', {timeZone: snapshot.timezone, hour: 'numeric', minute: '2-digit'});
  const prettyDate = date => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  elements['snapshot-status'].textContent = `Schedule ${prettyDate(snapshot.startDate)} → ${prettyDate(snapshot.endDate)}`;
  elements['snapshot-status'].title = `Built ${snapshot.builtAt}; source SHA-256 ${snapshot.sha256}`;
  elements['departure-time'].disabled = false;
  elements.now.disabled = false;
  elements['departure-time'].addEventListener('change', () => {
    try {
      timestamp = parseLocalTime(elements['departure-time'].value, snapshot.timezone);
      followingClock = false; selectedKey = null;
      schedule = prepareSchedule(snapshot, timestamp);
      render();
    } catch (error) { showMessage(error.message, true); }
  });
  elements.now.addEventListener('click', () => {
    followingClock = true; timestamp = Date.now(); selectedKey = null;
    schedule = prepareSchedule(snapshot, timestamp); render();
  });
  window.setInterval(() => {
    if (!followingClock) return;
    timestamp = Date.now(); schedule = prepareSchedule(snapshot, timestamp); render();
  }, 30000);
  render();

  function render() {
    elements['origin-name'].textContent = stationNames.get(origin);
    elements['departure-time'].value = localInputValue(timestamp, snapshot.timezone);
    elements['clock-mode'].textContent = followingClock ? 'Following the clock' : 'Viewing a fixed time';
    const trains = nextDepartures(schedule, origin, timestamp);
    const key = train => `${train.trip.key}:${train.index}`;
    const selected = trains.find(train => key(train) === selectedKey) ?? trains[0];
    selectedKey = selected ? key(selected) : null;
    const date = localInputValue(timestamp, snapshot.timezone).slice(0, 10).replaceAll('-', '');
    if (!trains.length && (date < snapshot.startDate || date > snapshot.endDate)) {
      showMessage('This time is outside the downloaded schedule. Rebuild with a newer BART snapshot or choose a date within its coverage.');
    } else if (!trains.length) {
      showMessage('No scheduled departures at this station in the next six hours. Choose another station or time.');
    } else showMessage('');
    elements.departures.replaceChildren();
    for (const train of trains) {
      const route = snapshot.routes[train.trip.route];
      const destination = stationNames.get(train.trip.events.at(-1).station);
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'bf-train';
      button.setAttribute('aria-pressed', String(key(train) === selectedKey));
      const title = document.createElement('strong'); title.textContent = destination;
      const wait = document.createElement('strong'); wait.className = 'bf-min';
      wait.textContent = Math.max(0, Math.ceil((train.event.departure - timestamp) / 60000)) + ' min';
      const line = document.createElement('small');
      line.textContent = route.route_short_name + ' · ' + clock.format(train.event.departure);
      const platform = snapshot.stops[train.event.stop].platform;
      const status = document.createElement('small');
      status.textContent = (key(train) === selectedKey ? '✓ ' : '') + (platform ? 'Platform ' + platform : 'Select');
      button.append(title, wait, line, status);
      button.addEventListener('click', () => { selectedKey = key(train); render(); });
      elements.departures.append(button);
    }
    if (!selected) {
      const empty = document.createElement('p'); empty.textContent = 'No upcoming trains';
      elements.departures.append(empty);
    }
    elements['selected-train'].textContent = selected ?
      `${snapshot.routes[selected.trip.route].route_short_name} → ${stationNames.get(selected.trip.events.at(-1).station)}` :
      'Choose another station or time';
    map.update(origin, selected ? earliestArrivals(snapshot, schedule, selected) : new Map());
  }
}

function showMessage(text, isError = false) {
  elements.message.textContent = text;
  elements.message.hidden = !text;
  elements.message.setAttribute('role', isError ? 'alert' : 'status');
}
