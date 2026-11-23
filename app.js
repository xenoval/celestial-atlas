'use strict';

const byId = id => document.getElementById(id);
const sky = byId('sky-map');
const mapContext = sky.getContext('2d');
const mapStage = byId('map-stage');
const detailFigure = byId('detail-figure');
const figureStage = byId('figure-stage');
const figureCanvas = byId('star-figure');
const figureContext = figureCanvas.getContext('2d');
const catalogGrid = byId('catalog-grid');
const search = byId('search');
const starList = byId('object-stars');
const locationDialog = byId('location-dialog');
const latitudeInput = byId('latitude');
const longitudeInput = byId('longitude');

const { clamp, polar, observerFrame, localFrame, separation, eveningMonth } = window.SkyMath || {};
const stars = [...(window.STAR_CATALOG || []), ...(window.FIGURE_STARS || [])];
const starsById = new Map(stars.map(star => [star[0], star]));
const starNames = window.STAR_NAMES || {};
const notes = window.CONSTELLATION_NOTES || {};
const months = 'Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'.split(' ');
const seasons = { all: 'Все', winter: 'Дек–фев', spring: 'Мар–май', summer: 'Июн–авг', autumn: 'Сен–ноя' };
const seasonByMonth = ['winter', 'spring', 'summer', 'autumn'];
const starForms = { one: 'звезду', few: 'звезды', many: 'звёзд', other: 'звезды' };
const starPlural = new Intl.PluralRules('ru');

const catalogData = eveningMonth && window.STAR_CATALOG?.length ? window.SKY_CONSTELLATIONS : null;
const constellations = (catalogData || []).map(object => {
  const figureIds = new Set(object.paths.flat());
  const allIds = [...new Set([...object.members, ...figureIds])];
  const list = allIds.map(id => starsById.get(id)).sort((a, b) => a[3] - b[3]);
  const month = eveningMonth(object.center[0]);
  return { ...object, list, figureIds, month, season: seasonByMonth[Math.floor((month + 1) / 3) % 4] };
});
const constellationsById = new Map(constellations.map(object => [object.id, object]));
const catalogOrder = [...constellations].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
const starOwners = new Map(constellations.flatMap(object => object.members.map(id => [id, object])));
const state = {
  selected: constellationsById.get('Cas'),
  selectedStar: null,
  mode: 'north',
  location: null,
  instant: null,
  zoom: 1,
  panX: 0,
  panY: 0,
  allStarLabels: false,
  season: 'all',
};

const mapButtons = new Map();
const catalogCards = new Map();
const seasonButtons = new Map();
const modeButtons = Array.from(document.querySelectorAll('[data-mode]'));
const maxZoom = 10;
const chartFont = '"Golos Text", system-ui, sans-serif';
let mapFrame = 0;
let schemeFrame = 0;
let locationRequest = 0;
let projection = null;

function starLabel(id) {
  const [name, designation] = starNames[id] ?? [];
  const owner = starOwners.get(id)?.id;
  return name || (designation && owner ? `${designation} ${owner}` : `HIP ${id}`);
}

function canvasSize(canvas, context) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}

function circle(context, x, y, radius) {
  context.moveTo(x + radius, y);
  context.arc(x, y, radius, 0, 2 * Math.PI);
}

function dot(context, x, y, radius, color) {
  context.beginPath();
  circle(context, x, y, radius);
  context.fillStyle = color;
  context.fill();
}

function starColor(index, alpha = 1) {
  const rgb = index > .85 ? '255, 207, 166'
    : index !== null && index < .3 ? '193, 219, 255' : '231, 237, 232';
  return `rgba(${rgb}, ${alpha})`;
}

function setProjection() {
  if (state.mode === 'live') {
    const { latitude, longitude } = state.location;
    projection = observerFrame(latitude, longitude, state.instant);
  } else {
    const pole = state.mode === 'north' ? 1 : -1;
    projection = (ra, dec) => polar(ra, dec, pole);
  }
}

function view() {
  const width = sky.clientWidth;
  const height = sky.clientHeight;
  const base = Math.max(1, Math.min(width, height) / 2 - 32);
  const radius = base * state.zoom;
  const x = width / 2 + state.panX;
  const y = height / 2 + state.panY;
  return { width, height, base, radius, x, y, point: (px, py) => [x + px * radius, y + py * radius] };
}

function drawSkyGrid(context, size) {
  const { x, y, radius } = size;
  context.strokeStyle = '#655b462e';
  context.lineWidth = 1;
  context.font = `12px ${chartFont}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#a69f8f';

  for (const ring of [1 / 3, 2 / 3]) {
    context.beginPath();
    circle(context, x, y, radius * ring);
    context.stroke();
  }

  for (let angle = 0; angle < 360; angle += 30) {
    const [px, py] = size.point(Math.sin(angle * Math.PI / 180), -Math.cos(angle * Math.PI / 180));
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(px, py);
    context.stroke();
  }

  context.textAlign = 'left';
  for (const ring of [1 / 3, 2 / 3]) {
    const degree = Math.round(90 * (1 - ring));
    const sign = state.mode === 'north' ? '+' : state.mode === 'south' ? '−' : '';
    context.fillText(`${sign}${degree}°`, x + 6, y - radius * ring + 9);
  }
}

function drawRing(context, size) {
  context.strokeStyle = '#81725591';
  context.lineWidth = 1.2;
  context.beginPath();
  circle(context, size.x, size.y, size.radius);
  context.stroke();
  context.font = `600 12px ${chartFont}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#c1b9a9';
  const labels = state.mode === 'live' ? ['С', 'З', 'Ю', 'В']
    : state.mode === 'north' ? ['0ч', '18ч', '12ч', '6ч'] : ['0ч', '6ч', '12ч', '18ч'];
  const step = 1 + (size.width < 400 ? 13 : 16) / size.radius;
  [[0, -step], [step, 0], [0, step], [-step, 0]].forEach(([x, y], index) => {
    context.fillText(labels[index], ...size.point(x, y));
  });
}

function traceSkyLine(context, line, project, size) {
  let previous = null;
  for (const point of line) {
    const current = project(point);
    if (previous && (previous[2] <= 1 || current[2] <= 1)) {
      context.moveTo(...size.point(...previous));
      context.lineTo(...size.point(...current));
    }
    previous = current;
  }
}

function drawMap() {
  mapFrame = 0;
  if (!mapContext || !projection) return;
  canvasSize(sky, mapContext);
  const context = mapContext;
  const size = view();
  context.clearRect(0, 0, size.width, size.height);
  const points = new Map(stars.map(([id, ra, dec]) => [id, projection(ra, dec)]));

  context.save();
  context.beginPath();
  circle(context, size.x, size.y, size.radius);
  context.clip();
  const background = context.createRadialGradient(size.x, size.y, 0, size.x, size.y, size.radius);
  background.addColorStop(0, '#1a1713');
  background.addColorStop(.65, '#11100e');
  background.addColorStop(1, '#0a0a0a');
  context.fillStyle = background;
  context.fillRect(0, 0, size.width, size.height);
  drawSkyGrid(context, size);

  for (const [id, , , magnitude, color] of stars) {
    const point = points.get(id);
    if (point[2] > 1 || (magnitude > 6 && state.zoom < 2)) continue;
    const [x, y] = size.point(...point);
    if (x < -8 || y < -8 || x > size.width + 8 || y > size.height + 8) continue;
    const brightness = clamp((6.2 - magnitude) / 6.2, .07, 1);
    const radius = .46 + brightness * 1.62;
    if (magnitude < 1.35) dot(context, x, y, radius * 2.7, starColor(color, .11));
    dot(context, x, y, radius, starColor(color, .27 + brightness * .73));
  }

  context.beginPath();
  context.strokeStyle = '#b1a38a68';
  context.lineWidth = 1;
  for (const object of constellations) {
    if (object === state.selected) continue;
    for (const path of object.paths) traceSkyLine(context, path, id => points.get(id), size);
  }
  context.stroke();

  context.beginPath();
  context.strokeStyle = '#d4af37';
  context.lineWidth = 1.5;
  for (const path of state.selected.paths) traceSkyLine(context, path, id => points.get(id), size);
  context.stroke();

  for (const id of state.selected.figureIds) {
    const point = points.get(id);
    if (point[2] <= 1) dot(context, ...size.point(...point), 2.7, '#efd5a1');
  }

  const selectedPoint = points.get(state.selectedStar);
  if (selectedPoint?.[2] <= 1) {
    context.strokeStyle = '#fff0c7';
    context.lineWidth = 1.5;
    context.beginPath();
    circle(context, ...size.point(...selectedPoint), 7);
    context.stroke();
  }
  context.restore();

  drawRing(context, size);
  placeMapLabels(size);
  byId('zoom-in').disabled = state.zoom >= maxZoom;
  byId('zoom-out').disabled = state.zoom <= 1;
  sky.classList.toggle('can-pan', state.zoom > 1);
  byId('zoom-level').textContent = `${state.zoom.toLocaleString('ru', { maximumFractionDigits: 1 })}×`;
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function placeMapLabels(size) {
  const occupied = [];
  const ordered = [...constellations].sort((a, b) => (b === state.selected) - (a === state.selected) || a.rank - b.rank);

  for (const object of ordered) {
    const button = mapButtons.get(object.id);
    const anchor = object.anchors.map(position => projection(...position)).find(point => point[2] <= .98);
    if (!anchor) {
      button.hidden = true;
      continue;
    }
    const [x, y] = size.point(...anchor);
    mapContext.font = `${object === state.selected ? 600 : 400} 13px ${chartFont}`;
    const width = mapContext.measureText(object.name).width + 12;
    const rect = { x: x - width / 2, y: y - 11, width, height: 22 };
    if (rect.x < 2 || rect.y < 2 || rect.x + width > size.width - 2 || rect.y + 22 > size.height - 2 ||
      occupied.some(other => overlaps(rect, other))) {
      button.hidden = true;
      continue;
    }

    occupied.push(rect);
    button.style.left = `${x}px`;
    button.style.top = `${y}px`;
    button.setAttribute('aria-pressed', String(object === state.selected));
    button.hidden = false;
  }
}

function requestMapDraw() {
  if (mapContext && !mapFrame) mapFrame = requestAnimationFrame(drawMap);
}

function resetView() {
  state.zoom = 1;
  state.panX = 0;
  state.panY = 0;
  requestMapDraw();
}

function setPan(x, y) {
  const limit = state.zoom > 1 ? view().radius : 0;
  state.panX = clamp(x, -limit, limit);
  state.panY = clamp(y, -limit, limit);
  requestMapDraw();
}

function changeZoom(factor, x = sky.clientWidth / 2, y = sky.clientHeight / 2) {
  const previous = state.zoom;
  state.zoom = clamp(previous * factor, 1, maxZoom);
  const ratio = state.zoom / previous;
  setPan((state.panX - x + sky.clientWidth / 2) * ratio + x - sky.clientWidth / 2,
    (state.panY - y + sky.clientHeight / 2) * ratio + y - sky.clientHeight / 2);
}

function visibleAnchor(object) {
  if (!projection) return null;
  for (const anchor of object.anchors) {
    if (projection(...anchor)[2] < 1) return anchor;
  }
  const star = object.list.find(([, ra, dec]) => projection(ra, dec)[2] < 1);
  return star?.slice(1, 3) || null;
}

function focusObject() {
  let anchor = visibleAnchor(state.selected);
  if (!anchor && state.mode !== 'live') {
    setMode(state.selected.center[1] < 0 ? 'south' : 'north');
    anchor = visibleAnchor(state.selected);
  }
  if (!anchor) return;

  const [x, y] = projection(...anchor);
  state.zoom = 3.2;
  const { radius } = view();
  setPan(-x * radius, -y * radius);
  mapStage.scrollIntoView({ block: 'nearest' });
}

function drawFigurePath(context, paths, position, color) {
  context.beginPath();
  context.lineJoin = 'round';
  context.lineWidth = 1.15;
  context.strokeStyle = color;
  for (const path of paths) {
    context.moveTo(...position(path[0]));
    for (const id of path.slice(1)) context.lineTo(...position(id));
  }
  context.stroke();
}

function figureCoordinates(object, width, height, margin, bounds = false) {
  const frame = localFrame(...object.center);
  const points = new Map(object.list.map(star => [star[0], frame(star[1], star[2])]));
  const outlines = bounds ? object.bounds.map(path => path.map(point => frame(...point))) : [];
  const extent = bounds ? [...points.values(), ...outlines.flat()] : [...object.figureIds].map(id => points.get(id));
  const minX = Math.min(...extent.map(point => point[0]));
  const minY = Math.min(...extent.map(point => point[1]));
  const spanX = Math.max(...extent.map(point => point[0])) - minX;
  const spanY = Math.max(...extent.map(point => point[1])) - minY;
  const scale = Math.min((width - margin * 2) / (spanX || 1), (height - margin * 2) / (spanY || 1));
  const place = ([x, y]) => [width / 2 + (x - minX - spanX / 2) * scale, height / 2 + (y - minY - spanY / 2) * scale];
  return { position: id => place(points.get(id)), outlines: outlines.map(path => path.map(place)) };
}

function drawPreview(canvas, object, active = false) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvasSize(canvas, context);
  if (!width || !height) return;
  context.clearRect(0, 0, width, height);
  const { position } = figureCoordinates(object, width, height, active ? 16 : 8);
  if (active) {
    context.strokeStyle = '#b3975f32';
    context.beginPath();
    circle(context, width / 2, height / 2, height * .35);
    circle(context, width / 2, height / 2, height * .46);
    context.stroke();
  }
  drawFigurePath(context, object.paths, position, active ? '#c9ad7a' : '#9a8661');
  for (const id of object.figureIds) dot(context, ...position(id), active ? 2.5 : 1.8, active ? '#f1d9a7' : '#eae6df');
}

function chooseLabel(x, y, width, height, labelWidth, occupied) {
  const labelHeight = 24;
  const options = [
    [x + 7, y - 12], [x - labelWidth - 7, y - 12], [x - labelWidth / 2, y + 8],
    [x - labelWidth / 2, y - 32], [x + 12, y - 33], [x - labelWidth - 12, y + 11],
  ];
  function available(left, top) {
    const box = { x: left, y: top, width: labelWidth, height: labelHeight };
    return left >= 4 && top >= 4 && left + labelWidth <= width - 4 && top + labelHeight <= height - 4 &&
      occupied.every(other => !overlaps(box, other));
  }
  const near = options.find(([left, top]) => available(left, top));
  if (near) return near;

  let closest;
  let distance = Infinity;
  for (let top = 4; top + labelHeight <= height - 4; top += 25) {
    for (let left = 4; left + labelWidth <= width - 4; left += 16) {
      const length = (left + labelWidth / 2 - x) ** 2 + (top + 12 - y) ** 2;
      if (length < distance && available(left, top)) {
        closest = [left, top];
        distance = length;
      }
    }
  }
  return closest;
}

function requestSchemeDraw() {
  if (!schemeFrame) schemeFrame = requestAnimationFrame(drawScheme);
}

function drawScheme() {
  schemeFrame = 0;
  const object = state.selected;
  if (!figureContext || !object) return;

  const labelIds = state.allStarLabels ? object.list.map(([id]) => id) : [...object.figureIds];
  if (state.selectedStar && !labelIds.includes(state.selectedStar)) labelIds.unshift(state.selectedStar);
  const columns = Math.max(1, Math.floor(figureStage.clientWidth / 136));
  const minimumHeight = Math.max(400, Math.ceil(labelIds.length / columns) * 30 + 64);
  figureStage.style.minHeight = `${minimumHeight}px`;

  const context = figureContext;
  const { width, height } = canvasSize(figureCanvas, context);
  if (!width || !height) return;
  context.clearRect(0, 0, width, height);
  const { position, outlines } = figureCoordinates(object, width, height, width < 500 ? 38 : 68, true);
  context.setLineDash([4, 5]);
  context.strokeStyle = '#a38e685c';
  context.beginPath();
  for (const outline of outlines) {
    context.moveTo(...outline[0]);
    for (const point of outline.slice(1)) context.lineTo(...point);
  }
  context.stroke();
  context.setLineDash([]);
  drawFigurePath(context, object.paths, position, '#c3a777');

  for (const [id, , , magnitude, color] of object.list) {
    const active = id === state.selectedStar;
    const keyStar = object.figureIds.has(id);
    const [x, y] = position(id);
    const radius = active ? 4 : keyStar ? 2.65 : clamp(2.3 - .24 * magnitude, .85, 2.5);
    dot(context, x, y, radius, starColor(color, active || keyStar ? 1 : .61));
    if (active) {
      context.strokeStyle = '#ffe2a7';
      context.beginPath();
      circle(context, x, y, 8);
      context.stroke();
    }
  }

  const occupied = [];
  const labels = document.createDocumentFragment();
  context.font = `12px ${chartFont}`;
  context.lineWidth = .65;
  context.strokeStyle = '#b7a78391';

  for (const id of labelIds) {
    const [x, y] = position(id);
    const name = starLabel(id);
    const labelWidth = Math.min(136, Math.ceil(context.measureText(name).width + 13));
    const placement = chooseLabel(x, y, width, height, labelWidth, occupied);
    if (!placement) continue;
    const [left, top] = placement;
    occupied.push({ x: left, y: top, width: labelWidth, height: 24 });

    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(clamp(x, left, left + labelWidth), clamp(y, top, top + 24));
    context.stroke();

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'figure-label';
    button.dataset.star = id;
    button.textContent = name;
    button.title = name;
    button.style.cssText = `left:${left}px;top:${top}px;width:${labelWidth}px`;
    button.setAttribute('aria-pressed', String(id === state.selectedStar));
    labels.append(button);
  }

  const oldFocus = document.activeElement?.dataset.star;
  const hadFocus = byId('star-labels').contains(document.activeElement);
  byId('star-labels').replaceChildren(labels);
  if (hadFocus && oldFocus) byId('star-labels').querySelector(`[data-star="${oldFocus}"]`)?.focus({ preventScroll: true });
}

function updateStarSelection(id) {
  state.selectedStar = state.selectedStar === id ? null : id;
  for (const button of starList.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.star) === state.selectedStar));
  }
  const summary = byId('star-selection');
  summary.hidden = !state.selectedStar;
  if (state.selectedStar) {
    const [hip, , , magnitude] = starsById.get(state.selectedStar);
    summary.textContent = `${starLabel(hip)} · ${magnitude.toLocaleString('ru')}ᵐ · HIP ${hip}`;
  }
  requestSchemeDraw();
  requestMapDraw();
}

function updateVisibility() {
  const note = byId('visibility-note');
  const available = state.mode !== 'live' || Boolean(visibleAnchor(state.selected));
  byId('focus-object').disabled = !mapContext || !available;
  note.hidden = state.mode !== 'live' || available;
  note.textContent = 'Это созвездие сейчас ниже вашего горизонта.';
}

function renderDetails() {
  const object = state.selected;
  const info = notes[object.id] || {};
  const [brightest, second] = object.list.filter(([id]) => starOwners.get(id) === object);
  const [id, , , magnitude] = brightest;
  const brightestLabel = starLabel(id);
  const member = object.members.length;
  const scope = object.center[1] > 15 ? 'северной части неба'
    : object.center[1] < -15 ? 'южной части неба' : 'районе небесного экватора';

  byId('object-name').textContent = object.name;
  byId('object-latin').textContent = `${object.latin} · ${object.id}`;
  byId('observation-title').textContent = object.name;
  byId('object-season').textContent = `${months[object.month]}, около 22:00`;
  byId('object-description').textContent = info.description ||
    `Созвездие в ${scope}. На схеме пунктир отмечает его границы. Чтобы найти рисунок, начните с самой яркой звезды — ${brightestLabel}.`;

  const facts = [...(info.facts || [])];
  if (facts.length < 2) {
    facts.push([`Атлас показывает ${member} ${starForms[starPlural.select(member)]} в границах созвездия. Блеск самой яркой (${brightestLabel}) — ${magnitude.toLocaleString('ru')}ᵐ.`]);
  }
  if (!info.facts?.length && second) {
    facts.push([`Две самые яркие звезды списка разделяют ${separation(brightest, second).toLocaleString('ru', { maximumFractionDigits: 1 })}° на небе.`]);
  }
  const factList = byId('object-facts');
  factList.replaceChildren();
  for (const [text, ...sources] of facts) {
    const item = document.createElement('li');
    item.textContent = text;
    for (const [url, source] of sources) {
      const link = document.createElement('a');
      link.href = url;
      link.textContent = source;
      item.append(' ', link);
    }
    factList.append(item);
  }

  byId('star-count').textContent = String(object.list.length);
  byId('star-selection').hidden = true;
  starList.replaceChildren();
  for (const [starId, , , mag, color] of object.list) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const marker = document.createElement('span');
    const body = document.createElement('span');
    const meta = document.createElement('span');
    const brightness = document.createElement('span');
    const owner = starOwners.get(starId);

    button.type = 'button';
    button.dataset.star = starId;
    button.setAttribute('aria-pressed', 'false');
    marker.className = 'star-dot';
    marker.style.color = starColor(color);
    marker.style.background = 'currentColor';
    marker.setAttribute('aria-hidden', 'true');
    const name = starLabel(starId);
    body.className = 'star-row-name';
    body.textContent = name;
    meta.className = 'star-designation';
    meta.textContent = `${name.startsWith('HIP ') ? '' : `HIP ${starId}`}${owner !== object ? ` · ${owner.name}` : ''}`.replace(/^ · /, '');
    if (meta.textContent) body.append(meta);
    brightness.className = 'star-magnitude';
    brightness.textContent = `${mag.toLocaleString('ru')}ᵐ`;
    button.append(marker, body, brightness);
    item.append(button);
    starList.append(item);
  }

  byId('all-figure-labels').setAttribute('aria-pressed', String(state.allStarLabels));
  drawPreview(detailFigure, object, true);
  updateVisibility();
  requestSchemeDraw();
}

function selectObject(object) {
  if (state.selected !== object) {
    state.selected = object;
    state.selectedStar = null;
    renderDetails();
  }
  requestMapDraw();
}

function updateLiveContext() {
  if (state.mode !== 'live') return;

  state.instant = new Date();
  setProjection();
  byId('live-clock').textContent = state.instant.toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
  byId('live-clock').title = 'Время по часовому поясу устройства';
  const { latitude, longitude } = state.location;
  const coord = value => Math.abs(value).toLocaleString('ru', { maximumFractionDigits: 4 });
  byId('live-coordinates').textContent = `${coord(latitude)}° ${latitude < 0 ? 'ю. ш.' : 'с. ш.'} · ${coord(longitude)}° ${longitude < 0 ? 'з. д.' : 'в. д.'}`;
  updateVisibility();
  requestMapDraw();
}

function setMode(mode, keepSelection = false) {
  state.mode = mode;
  if (mode === 'live') state.instant = new Date();
  setProjection();

  if (mode !== 'live' && !keepSelection && !visibleAnchor(state.selected)) {
    selectObject(constellationsById.get(mode === 'north' ? 'Cas' : 'Cru'));
  }

  for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  const live = mode === 'live';
  const reference = live ? 'Край круга — ваш горизонт' : 'Край круга — небесный экватор';
  const title = live ? 'Звёзды над вашим горизонтом' : mode === 'north' ? 'Северное полушарие' : 'Южное полушарие';
  byId('map-title').textContent = title;
  sky.setAttribute('aria-label', title);
  byId('map-reference').textContent = reference;
  byId('live-context').hidden = !live;
  byId('sky-note').textContent = live
    ? 'Центр карты — зенит, прямо над головой. Показаны звёзды над геометрическим горизонтом, в том числе днём.'
    : 'Месяц в карточке подсказывает, когда созвездие поднимается выше вечером, если его видно с вашей широты.';
  if (live) updateLiveContext();
  else updateVisibility();
  resetView();
}

function locationMessage(text) {
  const message = byId('location-message');
  message.textContent = text;
  message.hidden = !text;
}

function openLocation() {
  if (state.location) {
    latitudeInput.value = String(Number(state.location.latitude.toFixed(6)));
    longitudeInput.value = String(Number(state.location.longitude.toFixed(6)));
  }
  locationMessage('');
  locationDialog.showModal();
}

function applyLocation(latitude, longitude) {
  state.location = { latitude, longitude };
  locationDialog.close();
  setMode('live');
}

function locateAutomatically() {
  if (!navigator.geolocation || !window.isSecureContext) {
    locationMessage('Геолокация браузера недоступна. Введите широту и долготу вручную.');
    return;
  }

  const pending = ++locationRequest;
  byId('auto-location').disabled = true;
  locationMessage('Определяем местоположение…');

  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (pending !== locationRequest || !locationDialog.open) return;
    applyLocation(coords.latitude, coords.longitude);
  }, error => {
    if (pending !== locationRequest || !locationDialog.open) return;
    byId('auto-location').disabled = false;
    locationMessage(error.code === 1
      ? 'Браузер не предоставил геолокацию. Можно ввести координаты вручную.'
      : 'Не удалось определить местоположение. Повторите попытку или введите координаты вручную.');
  }, { timeout: 10000, maximumAge: 120000 });
}

function parseCoordinate(input, bound) {
  const text = input.value.trim().replace(',', '.').replace('−', '-');
  const value = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
  return Math.abs(value) <= bound ? value : null;
}

function bindLocation() {
  for (const button of modeButtons) {
    const mode = button.dataset.mode;
    button.addEventListener('click', () => {
      if (mode === 'live' && !state.location) openLocation();
      else setMode(mode);
    });
  }
  byId('edit-location').addEventListener('click', openLocation);
  byId('auto-location').addEventListener('click', locateAutomatically);
  byId('close-location').addEventListener('click', () => locationDialog.close());
  locationDialog.addEventListener('close', () => {
    locationRequest += 1;
    byId('auto-location').disabled = false;
  });
  byId('location-form').addEventListener('submit', event => {
    event.preventDefault();
    const latitude = parseCoordinate(latitudeInput, 90);
    const longitude = parseCoordinate(longitudeInput, 180);
    if (latitude === null || longitude === null) {
      locationMessage('Введите широту от −90 до 90° и долготу от −180 до 180°.');
      (latitude === null ? latitudeInput : longitudeInput).focus();
      return;
    }

    applyLocation(latitude, longitude);
  });
  setInterval(updateLiveContext, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateLiveContext();
  });
}

function segmentDistance(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const fraction = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - ax - fraction * dx, y - ay - fraction * dy);
}

function selectAt(x, y) {
  const size = view();
  if (Math.hypot(x - size.x, y - size.y) > size.radius) return;

  let nearest = null;
  let best = 10;
  for (const object of constellations) {
    for (const path of object.paths) {
      let previous = null;
      for (const id of path) {
        const [, ra, dec] = starsById.get(id);
        const point = projection(ra, dec);
        const screen = size.point(...point);
        const distance = previous && (previous.visible || point[2] <= 1)
          ? segmentDistance(x, y, previous.screen, screen)
          : point[2] <= 1 ? Math.hypot(screen[0] - x, screen[1] - y) : Infinity;

        if (distance < best) {
          nearest = object;
          best = distance;
        }
        previous = { screen, visible: point[2] <= 1 };
      }
    }
  }
  if (nearest) selectObject(nearest);
}

function bindMapInteractions() {
  let drag = null;
  sky.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;

    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      panX: state.panX, panY: state.panY, moved: false,
    };
    sky.setPointerCapture(event.pointerId);
  });
  sky.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;

    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;

    drag.moved = true;
    if (state.zoom > 1) {
      sky.classList.add('is-dragging');
      setPan(drag.panX + dx, drag.panY + dy);
    }
  });
  sky.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId || drag.moved) return;
    const rect = sky.getBoundingClientRect();
    selectAt(event.clientX - rect.left, event.clientY - rect.top);
  });
  sky.addEventListener('lostpointercapture', () => {
    drag = null;
    sky.classList.remove('is-dragging');
  });
  sky.addEventListener('wheel', event => {
    if (event.ctrlKey || (state.zoom <= 1 && event.deltaY > 0)) return;
    event.preventDefault();
    const rect = sky.getBoundingClientRect();
    changeZoom(event.deltaY < 0 ? 1.16 : 1 / 1.16, event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });

  const offsets = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] };
  sky.addEventListener('keydown', event => {
    const offset = offsets[event.key];
    if (offset && state.zoom > 1) {
      setPan(state.panX + offset[0], state.panY + offset[1]);
    } else if (event.key === '+' || event.key === '=') {
      changeZoom(1.4);
    } else if (event.key === '-' || event.key === '−') {
      changeZoom(1 / 1.4);
    } else if (event.key === 'Home') {
      resetView();
    } else {
      return;
    }
    event.preventDefault();
  });

  byId('zoom-in').addEventListener('click', () => changeZoom(1.4));
  byId('zoom-out').addEventListener('click', () => changeZoom(1 / 1.4));
  byId('reset-map').addEventListener('click', resetView);
  byId('focus-object').addEventListener('click', focusObject);
}

function buildStarInteractions() {
  for (const id of ['object-stars', 'star-labels']) {
    byId(id).addEventListener('click', event => {
      const button = event.target.closest('button[data-star]');
      if (!button) return;
      updateStarSelection(Number(button.dataset.star));
    });
  }
  byId('all-figure-labels').addEventListener('click', event => {
    state.allStarLabels = !state.allStarLabels;
    event.currentTarget.setAttribute('aria-pressed', String(state.allStarLabels));
    requestSchemeDraw();
  });
}

function searchForm(value) {
  return value.toLowerCase().trim().replaceAll('ё', 'е');
}

function updateCatalog() {
  const query = searchForm(search.value);
  let count = 0;
  for (const [object, { card, figure }] of catalogCards) {
    const matchesSeason = state.season === 'all' || state.season === object.season;
    const matchesSearch = searchForm(`${object.name} ${object.latin} ${object.id}`).includes(query);
    card.hidden = !matchesSeason || !matchesSearch;
    if (!card.hidden) {
      count += 1;
      drawPreview(figure, object);
    }
  }
  for (const [season, button] of seasonButtons) button.setAttribute('aria-pressed', String(season === state.season));
  byId('catalog-count').textContent = `Найдено: ${count} из ${constellations.length}`;
  byId('empty-results').hidden = count > 0;
}

function buildCatalog() {
  for (const [season, label] of Object.entries(seasons)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      state.season = season;
      updateCatalog();
    });
    seasonButtons.set(season, button);
    byId('season-filters').append(button);
  }

  for (const object of catalogOrder) {
    const card = document.createElement('button');
    const text = document.createElement('span');
    const title = document.createElement('strong');
    const latin = document.createElement('span');
    const figure = document.createElement('canvas');

    card.className = 'catalog-card';
    card.type = 'button';
    title.textContent = object.name;
    latin.className = 'catalog-latin';
    latin.textContent = `${object.latin} · ${months[object.month].toLowerCase()}`;
    figure.setAttribute('aria-hidden', 'true');
    text.append(title, latin);
    card.append(text, figure);

    card.addEventListener('click', () => {
      selectObject(object);
      if (mapContext && state.mode !== 'live' && !visibleAnchor(object)) {
        setMode(object.center[1] < 0 ? 'south' : 'north', true);
      }
      byId('object-details').scrollIntoView({ block: 'start' });
      byId('object-name').focus({ preventScroll: true });
    });

    catalogCards.set(object, { card, figure });
    catalogGrid.append(card);
  }

  search.addEventListener('input', updateCatalog);
  byId('clear-filters').addEventListener('click', () => {
    search.value = '';
    state.season = 'all';
    updateCatalog();
    search.focus();
  });
  updateCatalog();
}

function initialize() {
  const message = byId('map-message');
  if (!stars.length || !state.selected) {
    message.textContent = 'Не удалось загрузить данные карты. Обновите страницу.';
    return;
  }

  buildCatalog();
  buildStarInteractions();
  renderDetails();
  document.fonts.ready.then(() => {
    requestMapDraw();
    requestSchemeDraw();
  });
  new ResizeObserver(requestSchemeDraw).observe(figureStage);
  new ResizeObserver(() => drawPreview(detailFigure, state.selected, true)).observe(detailFigure);
  new ResizeObserver(updateCatalog).observe(catalogGrid);

  if (!mapContext) {
    message.textContent = 'Карта недоступна в этом браузере. Выберите созвездие в каталоге.';
    for (const button of document.querySelectorAll('.mode-bar button, .map-controls button, #focus-object')) {
      button.disabled = true;
    }
    return;
  }

  for (const object of constellations) {
    const button = document.createElement('button');
    button.className = 'map-label';
    button.type = 'button';
    button.textContent = object.name;
    button.hidden = true;
    button.addEventListener('click', () => selectObject(object));
    mapButtons.set(object.id, button);
    byId('map-labels').append(button);
  }

  bindMapInteractions();
  bindLocation();
  setMode('north');
  message.hidden = true;
  new ResizeObserver(() => {
    setPan(state.panX, state.panY);
    requestMapDraw();
  }).observe(mapStage);
}

initialize();
