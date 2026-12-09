/** Draw the approved schematic. The feed supplies names; network.json supplies layout. */
export function createMap(snapshot, network, onSelect) {
  const root = document.getElementById('app');
  const map = document.getElementById('network-map');
  const names = new Map(snapshot.stations.map(station => [station.id, station.name]));
  const buttons = [];
  const marks = [];
  const picker = document.getElementById('station-picker');
  const transferStations = new Set(['MCAR', '19TH', '12TH', 'BALB', 'COLS', 'BAYF']);
  const trackRoot = document.getElementById('route-paths');

  for (const route of network.routes) {
    trackRoot.append(svgElement('path', {d: route.path, class: 'bf-track-outline'}));
    trackRoot.append(svgElement('path', {
      d: route.path,
      class: 'bf-track', stroke: `var(--bf-${route.id})`,
    }));
  }
  for (const path of network.water) {
    document.getElementById('bay-shape').append(svgElement('path', {d: path, class: 'bf-water'}));
  }
  for (const [id, x, y, side, options = {}] of network.stations) {
    const transfer = transferStations.has(id);
    const mark = svgElement('g', {class: 'bf-stop'});
    if (transfer) {
      mark.append(svgElement('rect', {x: x - 16, y: y - 4, width: 32, height: 8, rx: 4}));
    } else {
      mark.append(svgElement('circle', {cx: x, cy: y, r: 3.5}));
    }
    mark.addEventListener('click', () => onSelect(id));
    document.getElementById('stop-marks').append(mark);
    marks.push({id, mark});
    const button = stationButton(id, names.get(id), `bf-station bf-${side}`);
    button.style.left = (x + (options.dx ?? 0)) / network.width * 100 + '%';
    button.style.top = (y + (options.dy ?? 0)) / network.height * 100 + '%';
    button.style.maxWidth = (options.width ?? (side === 'above' ? 90 : side === 'below' ? 120 : side === 'left' ? x - 20 : network.width - x - 20)) + 'px';
    document.getElementById('station-buttons').append(button);
  }
  for (const station of [...snapshot.stations].sort((a, b) => a.name.localeCompare(b.name))) {
    const option = document.createElement('option');
    option.value = station.id; option.textContent = station.name; picker.append(option);
    document.getElementById('station-list').append(stationButton(station.id, station.name, 'bf-list-station'));
  }
  picker.disabled = false;
  picker.addEventListener('change', () => onSelect(picker.value));
  configureZoom(map, network);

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

}

function configureZoom(map, network) {
  const viewport = document.getElementById('map-viewport');
  const sizer = document.getElementById('map-sizer');
  const readout = document.getElementById('map-zoom');
  let zoom = 1;
  map.style.width = network.width + 'px';
  map.style.height = network.height + 'px';
  function resize() {
    const fit = viewport.clientWidth / network.width;
    const scale = fit * zoom;
    map.style.transform = `scale(${scale})`;
    sizer.style.width = network.width * scale + 'px';
    sizer.style.height = network.height * scale + 'px';
    viewport.style.height = network.height * fit + 'px';
    readout.textContent = Math.round(scale * 100) + '%';
    document.getElementById('zoom-out').disabled = zoom <= 1;
    document.getElementById('zoom-in').disabled = zoom >= 4;
  }
  document.getElementById('zoom-in').onclick = () => { zoom = Math.min(4, zoom * 1.35); resize(); };
  document.getElementById('zoom-out').onclick = () => { zoom = Math.max(1, zoom / 1.35); resize(); };
  document.getElementById('zoom-fit').onclick = () => { zoom = 1; resize(); viewport.scrollTo(0, 0); };
  new ResizeObserver(resize).observe(viewport);
  resize();
}

function svgElement(tag, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}
