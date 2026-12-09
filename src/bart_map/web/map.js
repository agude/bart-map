/** Draw the approved schematic. The feed supplies names; network.json supplies layout. */
export function createMap(snapshot, network, onSelect) {
  const root = document.getElementById('app');
  const map = document.getElementById('network-map');
  const names = new Map(snapshot.stations.map(station => [station.id, station.name]));
  const positions = new Map(network.stations.map(station => [station[0], station]));
  const buttons = [];
  const marks = [];
  const picker = document.getElementById('station-picker');
  const transferStations = new Set(['MCAR', '19TH', '12TH', 'BALB', 'COLS', 'BAYF']);
  const trackRoot = document.getElementById('route-paths');

  for (const route of network.routes) {
    const points = route.stops.map(id => [positions.get(id)[1] + route.offset, positions.get(id)[2]]);
    if (route.id === 'blue') points.splice(3, 0, [700, 590]);
    trackRoot.append(svgElement('polyline', {
      points: points.map(point => point.join(',')).join(' '),
      class: 'bf-track', stroke: `var(--bf-${route.id})`,
    }));
  }
  for (const [id, x, y, side] of network.stations) {
    const transfer = transferStations.has(id);
    const mark = svgElement(transfer ? 'rect' : 'circle', transfer ?
      {x: x - 12, y: y - 4, width: 24, height: 8, rx: 4, class: 'bf-stop'} :
      {cx: x, cy: y, r: 4, class: 'bf-stop'});
    mark.addEventListener('click', () => onSelect(id));
    document.getElementById('stop-marks').append(mark);
    marks.push({id, mark});
    const button = stationButton(id, names.get(id), `bf-station bf-${side}`);
    button.style.left = x / 10 + '%';
    button.style.top = y / 9.3 + '%';
    if (side === 'above') button.style.maxWidth = (id === 'NCON' ? 100 : 92) + 'px';
    if (side === 'below') button.style.maxWidth = (id === 'BERY' ? 200 : 120) + 'px';
    document.getElementById('station-buttons').append(button);
  }
  for (const station of [...snapshot.stations].sort((a, b) => a.name.localeCompare(b.name))) {
    const option = document.createElement('option');
    option.value = station.id; option.textContent = station.name; picker.append(option);
    document.getElementById('station-list').append(stationButton(station.id, station.name, 'bf-list-station'));
  }
  picker.disabled = false;
  picker.addEventListener('change', () => onSelect(picker.value));
  const observer = new ResizeObserver(fitLabels);
  observer.observe(map);

  return {
    update(origin, times) {
      picker.value = origin;
      for (const {id, button, value} of buttons) {
        const time = times.get(id);
        const isOrigin = id === origin;
        value.textContent = isOrigin ? '●' : time ? time.minutes + (time.transfers ? '†' : '') : '—';
        button.setAttribute('aria-pressed', String(isOrigin));
        const description = isOrigin ? 'boarding station' : time ?
          `${time.minutes} minutes after boarding${time.transfers ? ', includes transfers' : ''}` :
          'no scheduled trip within six hours';
        button.setAttribute('aria-label', `${names.get(id)}, ${description}. Select as boarding station.`);
        button.title = `${names.get(id)}: ${description}`;
      }
      for (const {id, mark} of marks) mark.classList.toggle('bf-selected', id === origin);
      root.dataset.origin = origin;
      fitLabels();
    },
  };

  function stationButton(id, name, className) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = className;
    const label = document.createElement('span'); label.textContent = name;
    const value = document.createElement('span'); value.className = 'bf-time'; value.textContent = '—';
    button.append(label, value);
    button.addEventListener('click', () => onSelect(id));
    buttons.push({id, button, value});
    return button;
  }

  function fitLabels() {
    const width = map.clientWidth;
    for (const {id, button} of buttons) {
      if (!button.classList.contains('bf-station')) continue;
      const [, x, , side] = positions.get(id);
      if (side === 'left') button.style.maxWidth = Math.max(60, x / 1000 * width - 18) + 'px';
      if (side === 'right') button.style.maxWidth = Math.max(60, width - x / 1000 * width - 18) + 'px';
      if (side === 'above') button.style.maxWidth = Math.min(id === 'NCON' ? 100 : 92, width * 0.085) + 'px';
    }
  }
}

function svgElement(tag, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}
